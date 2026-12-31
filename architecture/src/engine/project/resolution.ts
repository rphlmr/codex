import type {
  API,
  ModuleResolver,
  Program,
  RawCompilerOptions,
  ResolvedModule,
  Snapshot,
} from "typescript/sync";
import { isBuiltin } from "node:module";
import { dirname, extname, join, resolve } from "node:path";
import { createFileSystemLayer } from "typescript/fs";
import { ModuleKind } from "typescript/sync";

import type { Dependency, Phase, Source } from "../model/contract.ts";
import type { ImportRequest, Project, ResolvePhase, Workspace } from "./adapter.ts";
import { isDeclaration, isSource } from "../ownership/contract.ts";

function isLocal(specifier: string, options: RawCompilerOptions): boolean {
  if (isBuiltin(specifier)) {
    return false;
  }

  if (/^(?:\.|#|\/|@\/|file:|[a-z]:[\\/])/i.test(specifier)) {
    return true;
  }

  return Object.keys(options.paths ?? {}).some((pattern) => {
    const index = pattern.indexOf("*");

    return index === -1
      ? specifier === pattern
      : specifier.startsWith(pattern.slice(0, index)) &&
          specifier.endsWith(pattern.slice(index + 1));
  });
}

interface Compiler {
  readonly api: API;
  readonly runtime: Snapshot | undefined;
  readonly project: Project;
  readonly program: Program;
  readonly signal: AbortSignal | undefined;
  readonly options: RawCompilerOptions;
  readonly sources: ReadonlyMap<string, Source>;
  readonly resolver: ModuleResolver;
  readonly packageResolver: ModuleResolver;
  readonly lookupExport: ReturnType<typeof createExportLookup>;
}

type Condition = ModuleKind.CommonJS | ModuleKind.ESNext;
type Destination = Pick<Dependency, "target" | "resolution">;

interface ModuleLookup {
  readonly directory: string;
  readonly name: string;
  readonly condition: Condition;
  readonly snapshot: Snapshot | undefined;
}

interface Lookup extends ModuleLookup {
  readonly resolved: ResolvedModule | undefined;
  readonly resolver: ModuleResolver;
}

/** All importers in one program share a package's self-resolution, never their actual target. */
export function createExportLookup(resolver: ModuleResolver) {
  const views = new Map<Snapshot | undefined, Map<string, ResolvedModule | undefined>>();

  return function lookupExport({ name, directory, condition, snapshot }: ModuleLookup) {
    let cache = views.get(snapshot);
    if (!cache) {
      cache = new Map<string, ResolvedModule | undefined>();
      views.set(snapshot, cache);
    }

    // A missing export is a result too. Re-read it when the next scan creates a new resolver.
    const key = JSON.stringify([directory, name, condition]);
    if (!cache.has(key)) {
      const { resolvedModule } = resolver.resolveModuleName(name, directory, condition, {
        snapshot,
      });
      cache.set(key, resolvedModule);
    }
    return cache.get(key);
  };
}

function createSourceLookup({ api, project }: Compiler) {
  return function getImplementation({
    resolved,
    resolver,
    directory,
    name,
    condition,
    snapshot,
  }: Lookup) {
    const removed = new Set<string>();
    let result = resolved;

    while (result) {
      const file = result.resolvedFileName;
      const path = project.getCanonicalPath(file);

      if (!isDeclaration(path) || path.split("/").includes("node_modules") || removed.has(file)) {
        return path;
      }

      // A colocated declaration can win over the actual JS file. Keep the same import conditions.
      removed.add(file);
      const manifests = snapshot ? project.runtimeManifests : [];
      using fallback = api.createSnapshot({
        fileSystem: createFileSystemLayer(manifests, { removedPaths: [...removed] }),
      });
      const runtime = resolver.resolveModuleName(name, directory, condition, {
        snapshot: fallback,
      }).resolvedModule;

      if (!runtime) {
        return path;
      }

      result = runtime;
    }

    return null;
  };
}

/** Resolve local workspaces through their own exports, independently of aliases and installed symlinks. */
export function createResolver(compiler: Compiler, file: string) {
  const { project, sources, program, resolver, packageResolver, options } = compiler;
  const from = join(project.root, file);
  const directory = dirname(from);
  const workspace = sources.get(file)?.workspace;
  const getImplementation = createSourceLookup(compiler);

  function resolveAsset(name: string): Destination | null {
    if (!name.startsWith(".") || !extname(name) || isSource(name)) {
      return null;
    }

    return project.isFile(resolve(directory, name)) ? { resolution: "asset", target: null } : null;
  }

  function resolveExport({
    localPackage,
    name,
    condition,
    snapshot,
    actual,
  }: {
    localPackage: Workspace;
    name: string;
    condition: Condition;
    snapshot: Snapshot | undefined;
    actual: ResolvedModule | undefined;
  }): Destination {
    const folder = join(project.root, localPackage.directory);

    // Installed links can retain the original manifest. A local alias must resolve in the runtime view.
    const imported =
      snapshot && actual && !actual.isExternalLibraryImport
        ? resolver.resolveModuleName(name, directory, condition, { snapshot }).resolvedModule
        : actual;
    const target = imported ? project.getCanonicalPath(imported.resolvedFileName) : null;

    if (!localPackage.hasExports) {
      return { resolution: "undeclared", target };
    }

    const declared = compiler.lookupExport({
      name,
      directory: folder,
      condition,
      snapshot: undefined,
    });
    const exported = snapshot
      ? compiler.lookupExport({ name, directory: folder, condition, snapshot })
      : declared;

    // A failed self-reference can fall back to an installed link and read its original
    // types condition. Only the workspace's own runtime export can authorize this edge.
    if (snapshot && exported?.isExternalLibraryImport) {
      return { resolution: "undeclared", target };
    }

    const canonical = getImplementation({
      resolved: exported,
      resolver: packageResolver,
      directory: folder,
      name,
      condition,
      snapshot,
    });

    const exposedType =
      declared &&
      target &&
      (imported?.isExternalLibraryImport || isDeclaration(target)) &&
      target === project.getCanonicalPath(declared.resolvedFileName);

    if (!canonical || (target && target !== canonical && !exposedType)) {
      return { resolution: "undeclared", target: target ?? canonical };
    }

    const source = sources.get(canonical);

    if (!source || source.workspace !== localPackage.directory) {
      return { resolution: "outside", target: canonical };
    }

    return {
      resolution: source.workspace === workspace ? "source" : "package_export",
      target: canonical,
    };
  }

  // Ask TypeScript about each literal in its own file, including its import or require mode.
  function* readSite({ literal, mode, phase }: ImportRequest) {
    const name = literal.text;
    const actual =
      mode === "require"
        ? (yield* resolver.resolveModuleName.gen(name, directory, ModuleKind.CommonJS))
            .resolvedModule
        : yield* program.getResolvedModuleFromModuleSpecifier.gen(literal, from);
    const packageName = name.split("/", name.startsWith("@") ? 2 : 1).join("/");
    const localPackage = project.packages.get(packageName);
    const snapshot =
      phase === "runtime" && (localPackage || name.startsWith("#")) ? compiler.runtime : undefined;
    const needsMode = localPackage || snapshot || actual?.extension.startsWith(".d.");
    const condition =
      mode === "require" ||
      (needsMode &&
        (yield* program.getModeForUsageLocation.gen(from, literal)) === ModuleKind.CommonJS)
        ? ModuleKind.CommonJS
        : ModuleKind.ESNext;

    return function destination(requested: Phase): Destination {
      const view = requested === "runtime" ? snapshot : undefined;
      if (localPackage) {
        return resolveExport({ localPackage, name, condition, snapshot: view, actual });
      }

      const resolved = view
        ? resolver.resolveModuleName(name, directory, condition, { snapshot: view }).resolvedModule
        : actual;
      const target = getImplementation({
        resolved,
        resolver,
        directory,
        name,
        condition,
        snapshot: view,
      });

      if (target && sources.has(target)) {
        return { resolution: "source", target };
      }

      if (target) {
        if (target.split("/").includes("node_modules")) {
          return { resolution: "external", target: null };
        }

        if (requested === "runtime" && isDeclaration(target)) {
          return resolveAsset(name) ?? { resolution: "missing", target: null };
        }

        if (!isSource(target)) {
          return { resolution: "external", target: null };
        }

        return { resolution: "outside", target };
      }

      return (
        resolveAsset(name) ?? {
          resolution: isLocal(name, options) ? "missing" : "external",
          target: null,
        }
      );
    };
  }

  return function resolveImports(requests: readonly ImportRequest[]) {
    // Bound the variadic call even for generated files with thousands of imports.
    const batchSize = 256;
    const results: ResolvePhase[] = [];
    for (let start = 0; start < requests.length; start += batchSize) {
      compiler.signal?.throwIfAborted();
      const batch = requests.slice(start, start + batchSize);
      results.push(...compiler.api.batch(...batch.map(readSite)));
    }
    return results;
  };
}

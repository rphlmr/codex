import type { API, Diagnostic, RawCompilerOptions } from "typescript/sync";
import { join } from "node:path";
import { createFileSystemLayer } from "typescript/fs";
import { JsxEmit, ModuleKind } from "typescript/sync";

import type { Evidence, Source } from "../model/contract.ts";
import type { CheckedModule, Policy } from "../rules/contract.ts";
import type { Project } from "./adapter.ts";
import { getSyntaxRequest } from "../rules/check.public.ts";
import { createExportLookup, createResolver } from "./resolution.ts";
import { collectEvidence } from "./evidence.ts";
import { readModule } from "./imports.ts";

export function assertValid(diagnostics: readonly Diagnostic[]) {
  if (diagnostics.length) {
    const errors = diagnostics.map((diagnostic) => {
      const line = (diagnostic.startPosition?.line ?? 0) + 1;

      return `${diagnostic.fileName ?? "TypeScript"}:${line} TS${diagnostic.code} ${diagnostic.text}`;
    });

    throw new Error(errors.join("\n"));
  }
}

function readOptions(api: API, config: string | null): RawCompilerOptions {
  const parsed = config ? api.parseConfigFile(config) : null;

  if (parsed) {
    // The scanner supplies root files even when the config includes none.
    assertValid(parsed.errors.filter((error) => error.code !== 18003));
  }

  return {
    ...(parsed?.options ?? { module: ModuleKind.NodeNext, jsx: JsxEmit.Preserve }),
    allowJs: true,
    noEmit: true,
    types: [],
  };
}

interface ReadInput {
  readonly project: Project;
  readonly api: API;
  readonly sources: ReadonlyMap<string, Source>;
  readonly selected: ReadonlySet<string>;
  readonly rulesFor: Policy["rulesFor"];
  readonly signal: AbortSignal | undefined;
  readonly evidence: Evidence | undefined;
}

/** Use the nearest tsconfig for each importer, then join all edges into one project graph. */
export function readModules({
  project,
  api,
  sources,
  selected,
  rulesFor,
  signal,
  evidence,
}: ReadInput) {
  const grouped = new Map<string | null, string[]>();
  const modules = new Map<string, CheckedModule>();

  for (const { file, role } of sources.values()) {
    if (role !== "test") {
      const config = project.getConfig(file);
      const group = grouped.get(config) ?? [];
      group.push(file);
      grouped.set(config, group);
    }
  }

  using runtime = project.runtimeManifests.length
    ? api.createSnapshot({ fileSystem: createFileSystemLayer(project.runtimeManifests) })
    : undefined;

  for (const [config, files] of grouped) {
    signal?.throwIfAborted();
    const options = readOptions(api, config);
    const roots = files.map((file) => join(project.root, file));
    using program = api.createProgram(roots, options);
    using resolver = api.createModuleResolver(options);
    using packageResolver = api.createModuleResolver({
      ...options,
      paths: undefined,
      baseUrl: undefined,
      rootDirs: undefined,
      resolvePackageJsonExports: true,
    });

    assertValid(program.getSyntacticDiagnostics(roots));

    const compiler = {
      api,
      project,
      program,
      signal,
      sources,
      resolver,
      packageResolver,
      lookupExport: createExportLookup(packageResolver),
      options,
      runtime,
    };
    const checker = program.getProject().checker;

    for (const file of files) {
      signal?.throwIfAborted();
      const source = program.getSourceFile(join(project.root, file));

      if (!source) {
        throw new Error(
          `The TypeScript program omitted ${file}. Check extensions and module settings.`,
        );
      }

      const resolve = createResolver(compiler, file);
      const info = sources.get(file);
      const rules = selected.has(file) ? rulesFor(file) : undefined;
      const syntax = rules && info ? getSyntaxRequest(info, rules) : undefined;
      const facts = readModule({ file, source, checker, resolve, syntax });
      modules.set(file, facts);

      if (evidence) {
        collectEvidence({
          project,
          source,
          facts,
          evidence,
          checksLint: syntax?.comments === true,
        });
      }
    }
  }

  return modules;
}

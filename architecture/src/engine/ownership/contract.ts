import type {
  Conventions,
  Directories,
  ModuleConventions,
  ModuleFacts,
  Source,
} from "../model/contract.ts";

/** Module checks can classify a site, never alter the source or its dependencies. */
export interface ModuleCheck {
  readonly source: Source;
  readonly facts: ModuleFacts;
  readonly conventions: ModuleConventions;
}

/** Match a directory exactly, so similarly prefixed feature names stay independent. */
export function contains(directory: string, path: string): boolean {
  return directory === "" || path === directory || path.startsWith(`${directory}/`);
}

/** Project paths use forward slashes regardless of the host platform. */
export function parent(path: string): string {
  return path.slice(0, Math.max(0, path.lastIndexOf("/")));
}

/** Match a named public module in any implementation language supported by the scanner. */
export function isPublicModule(file: string): boolean {
  return /(?:^|\/)[^/]+\.public\.(?:[cm]?[jt]s|[jt]sx)$/.test(file);
}

/** Explicit contracts and named public modules introduce a feature even below another one. */
export function isEntry(file: string): boolean {
  return isPublicModule(file) || /(?:^|\/)contract\.(?:[cm]?[jt]s|[jt]sx)$/.test(file);
}

/** Declaration files may describe a colocated implementation. */
export function isDeclaration(file: string): boolean {
  return /\.d\.[cm]?ts$/.test(file);
}

/** Test code is indexed as a target only. */
export function isSource(file: string): boolean {
  return /\.(?:[cm]?[jt]s|[jt]sx)$/.test(file) && !isDeclaration(file);
}

/** Shared test helpers are scanned but cannot be imported from production. */
export function getRole(file: string, entry: (file: string) => boolean): Source["role"] {
  const segments = file.split("/");
  const name = segments.pop() ?? "";

  if (
    segments.some((part) =>
      /^(?:__tests__|tests?|testing|fixtures?|__fixtures__|test-fixtures?)$/.test(part),
    ) ||
    /\.(?:spec|test|fixture)\.|-fixture\.|(?:^|[.-])test-fixtures?(?:[.-]|$)/.test(name)
  ) {
    return "test";
  }

  if (/(?:^|-)test-support\.[cm]?[jt]sx?$/.test(name)) {
    return "support";
  }

  // A JavaScript policy can return a truthy value without explicitly granting access.
  return Object.is(entry(file), true) ? "entry" : "internal";
}

function getCollections(workspaces: ReadonlySet<string>) {
  const roots = new Set<string>();

  for (const workspace of ["", ...workspaces]) {
    const prefix = workspace ? `${workspace}/` : "";
    const source = `${prefix}src`;

    roots.add(workspace);
    roots.add(source);

    for (const group of ["features", "modules", "domains"]) {
      roots.add(`${prefix}${group}`);
      roots.add(`${source}/${group}`);
    }
  }

  return roots;
}

function getAncestors(file: string) {
  const directories: string[] = [];

  for (let folder = parent(file); folder; folder = parent(folder)) {
    directories.push(folder);
  }

  return directories;
}

function toDirectory(value: string) {
  const name = value
    .replaceAll("\\", "/")
    .replace(/^(?:\.\/)+/, "")
    .replace(/\/+$/, "");

  if (!name || name.split("/").some((part) => !part || part === "." || part === "..")) {
    throw new Error(
      `Invalid project directory "${value}". Use a path relative to the project root.`,
    );
  }

  return name;
}

function resolveDirectories(input: Directories | undefined, defaults: ReadonlySet<string>) {
  if (!input) {
    return defaults;
  }

  return "only" in input
    ? new Set(input.only.map(toDirectory))
    : new Set([...defaults, ...input.map(toDirectory)]);
}

interface Layout {
  readonly files: readonly string[];
  readonly workspaces: ReadonlySet<string>;
  readonly conventions: Conventions;
}

/** Establish all owners before looking at an import. Test entries cannot redefine production ownership. */
export function indexSources({
  files,
  workspaces,
  conventions,
}: Layout): ReadonlyMap<string, Source> {
  const entries = new Set<string>();
  const roles = new Map<string, Source["role"]>();

  for (const file of files) {
    const role = getRole(file, conventions.isPublicFile ?? isEntry);
    roles.set(file, role);

    if (role === "entry") {
      entries.add(parent(file));
    }
  }

  const roots = resolveDirectories(conventions.featuresIn, getCollections(workspaces));
  const wiring = conventions.wireServicesIn;
  const compositions = resolveDirectories(wiring, new Set());
  const includeDefault = !wiring || !("only" in wiring);
  const sources = new Map<string, Source>();

  for (const [file, role] of roles) {
    const ancestors = getAncestors(file);
    const workspace =
      ancestors.find((dir) => workspaces.has(dir)) ??
      (conventions.rootWorkspace === "container" ? null : "");
    const composition =
      ancestors.find(
        (dir) => compositions.has(dir) || (includeDefault && /(?:^|\/)src\/composition$/.test(dir)),
      ) ?? null;
    let inferred: string | null = null;

    for (const folder of ancestors) {
      if (roots.has(folder) || entries.has(folder) || roots.has(parent(folder))) {
        inferred = folder;
        break;
      }

      if (folder === workspace) {
        break;
      }
    }

    const owner = conventions.owner ? conventions.owner(file, inferred) : inferred;

    if (owner !== null && !owner.trim()) {
      throw new Error(
        `Empty owner for ${file}. Return a non-empty identifier or null for an unowned file.`,
      );
    }

    const usage = conventions.isTool?.(file) === true ? "tool" : "production";
    sources.set(file, Object.freeze({ file, owner, role, workspace, composition, usage }));
  }

  return sources;
}

/** Limit the report to affected paths without hiding incoming edges or dependencies outside the selection. */
export function selectSources(sources: ReadonlyMap<string, Source>, scope: readonly string[]) {
  const available = [...sources.values()]
    .filter((item) => item.role !== "test")
    .map((item) => item.file);

  if (available.length === 0) {
    throw new Error(
      "No implementation files found. Check the project root or add a source file such as src/catalog/contract.ts.",
    );
  }

  if (scope.length === 0) {
    return new Set(available);
  }

  const selected = new Set<string>();

  for (const prefix of scope) {
    const matches = available.filter((file) => contains(prefix, file));

    if (!matches.length) {
      throw new Error(`No implementation file matched "${prefix}".`);
    }

    for (const file of matches) {
      selected.add(file);
    }
  }

  return selected;
}

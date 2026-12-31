import assert from "node:assert/strict";
import {
  copyFileSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempDisposableSync,
  readFileSync,
  realpathSync,
  symlinkSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { z } from "zod";

import type { PortableModule } from "../definitions/portable.public.ts";
import { FileListSchema, PackageNameSchema, SourceFileSchema } from "../definitions/contract.ts";
import { parseDefinition } from "../engine/config/validation.public.ts";
import { FixturePathSchema, RootSchema, localFile, runNode, writeFile } from "./fixtures.ts";

const OptionsSchema = z.strictObject({
  root: RootSchema,
  entry: FixturePathSchema.pipe(SourceFileSchema),
  workspaces: z.array(FixturePathSchema).readonly().default([]),
  runtime: z.enum(["node", "tsx"]).exactOptional(),
});
type Options = z.input<typeof OptionsSchema>;

const compilerOptions = {
  target: "ES2024",
  module: "NodeNext",
  lib: ["ES2024", "DOM"],
  types: [],
  allowJs: true,
  checkJs: true,
  jsx: "preserve",
  strict: true,
  exactOptionalPropertyTypes: true,
  skipLibCheck: true,
  noEmit: true,
};

function stageConsumer(input: {
  root: string;
  directory: string;
  files: readonly string[];
  workspaces: readonly string[];
  dependencies: readonly string[];
  entry: string;
  runtime?: "node" | "tsx";
}) {
  const { root, directory, entry } = input;

  function copy(file: string, destination = file) {
    const target = join(directory, destination);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(localFile(root, file), target, constants.COPYFILE_EXCL);
  }

  function link(name: string, source: string) {
    const target = join(directory, "node_modules", name);
    mkdirSync(dirname(target), { recursive: true });
    symlinkSync(realpathSync(source), target, "junction");
  }

  for (const file of input.files) {
    copy(parseDefinition(FixturePathSchema, file));
  }

  const workspaceLinks = new Map<string, string>();

  // Finish all writes before creating links to installed dependencies.
  for (const folder of input.workspaces) {
    const manifest = `${folder}/package.json`;
    copy(manifest);
    const data: unknown = JSON.parse(readFileSync(join(directory, manifest), "utf8"));
    const { name } = parseDefinition(z.object({ name: PackageNameSchema }), data);

    if (workspaceLinks.has(name)) {
      throw new Error(`Duplicate consumer workspace "${name}".`);
    }

    workspaceLinks.set(name, join(directory, folder));
  }

  copy(entry, basename(entry));
  writeFile(join(directory, "package.json"), JSON.stringify({ type: "module", private: true }));
  writeFile(
    join(directory, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: { ...compilerOptions, allowImportingTsExtensions: input.runtime === "node" },
      files: [basename(entry)],
    }),
  );

  for (const [name, folder] of workspaceLinks) {
    link(name, folder);
  }

  for (const name of input.dependencies) {
    link(name, join(root, "node_modules", name));
  }
}

function checkParents(directory: string) {
  for (let folder = dirname(directory); ; folder = dirname(folder)) {
    if (existsSync(join(folder, "node_modules"))) {
      throw new Error(
        `A consumer could load undeclared packages from ${folder}. Choose a clean temporary directory.`,
      );
    }

    if (folder === dirname(folder)) {
      return;
    }
  }
}

/** Typecheck a trusted fixture against a fresh copy. Only a supplied runtime executes it. */
export function verifyConsumer(module: PortableModule, input: Options) {
  const options = parseDefinition(OptionsSchema, input);
  const files = parseDefinition(FileListSchema, module.files);
  const dependencies = parseDefinition(z.array(PackageNameSchema), module.dependencies);
  if (
    options.runtime === "node" &&
    [options.entry, ...files].some((file) => /\.[jt]sx$/.test(file))
  ) {
    throw new Error("Use runtime: 'tsx' to run a consumer with JSX files.");
  }
  const root = realpathSync(options.root);
  using folder = mkdtempDisposableSync(join(tmpdir(), "architecture-consumer-"));
  const directory = realpathSync(folder.path);
  checkParents(directory);
  const entry = basename(options.entry);
  stageConsumer({ ...options, root, directory, files, dependencies });

  const compiler = fileURLToPath(
    new URL("./bin/tsc", import.meta.resolve("typescript/package.json")),
  );
  const output = runNode({ root: directory, args: [compiler, "--listFiles", "--noEmit"] });
  const loaded = output
    .split(/\r?\n/u)
    .filter(Boolean)
    .map((file) => relative(directory, file).split(sep).join("/"))
    .filter((file) => file !== entry && !file.split("/").includes("node_modules"));

  assert.deepEqual(
    loaded.toSorted(),
    files.toSorted(),
    "The consumer must compile every declared source and no other application file.",
  );

  if (options.runtime) {
    const args = [join(directory, entry)];

    if (options.runtime === "tsx") {
      const loader = createRequire(join(root, "package.json")).resolve("tsx");
      args.unshift("--import", pathToFileURL(loader).href);
    }

    runNode({ root: directory, args: ["--no-global-search-paths", ...args] });
  }
}

/** Register a consumer test in node:test. Pass a portable module shared with the import rule. */
export function testConsumer(module: PortableModule, options: Options) {
  void test(`isolated consumer · ${options.entry}`, () => verifyConsumer(module, options));
}

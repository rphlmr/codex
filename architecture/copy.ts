import {
  copyFileSync,
  constants,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { parseArgs } from "node:util";

function getSources() {
  const root = join(import.meta.dirname, "src");
  const files: string[] = [];

  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    const file = relative(root, join(entry.parentPath, entry.name));

    if (entry.isSymbolicLink()) {
      throw new Error(`Unexpected symbolic link in the checker source at ${file}.`);
    }

    const example = dirname(file) === "examples";
    const isSource = file.endsWith(".ts") && (example || !file.endsWith(".test.ts"));
    const isGuide = [
      "README.md",
      "DECISIONS.md",
      "ADOPTION.md",
      "AUTHORING.md",
      "SELECTORS.md",
      "VERIFICATION.md",
    ].includes(file);

    if (entry.isFile() && (isSource || isGuide || file === "tsconfig.json")) {
      files.push(file);
    }
  }

  return { root, files };
}

// Keep the checker on its tested compiler even when the host still needs an older one.
function getLocalSetup() {
  const path = join(import.meta.dirname, "package-lock.json");

  if (!lstatSync(path).isFile()) {
    throw new Error("Expected a regular package-lock.json next to copy.ts.");
  }

  const lock = readFileSync(path, "utf8");
  const { engines, devDependencies } = JSON.parse(lock).packages[""];
  const manifest = { private: true, type: "module", engines, devDependencies };

  return {
    "package.json": `${JSON.stringify(manifest, null, 2)}\n`,
    "package-lock.json": lock,
    ".gitignore": "node_modules/\n",
  };
}

function copyArchitecture(project: string, isolate: boolean) {
  const root = realpathSync(project);
  const tools = join(root, "tools");
  const destination = join(tools, "architecture");
  const container = lstatSync(tools, { throwIfNoEntry: false });

  if (container && !container.isDirectory()) {
    throw new Error(
      `Expected a directory at ${tools}. Pick a project with a local tools directory.`,
    );
  }

  if (lstatSync(destination, { throwIfNoEntry: false })) {
    throw new Error(
      `${destination} already exists. Copy into a temporary project and review the diff.`,
    );
  }

  const source = getSources();
  const setup: Record<string, string> = isolate ? getLocalSetup() : {};

  if (!container) {
    mkdirSync(tools);
  }

  // Reserve the entire destination before copying. A concurrent run must never merge two policies.
  mkdirSync(destination);

  for (const file of source.files) {
    const target = join(destination, file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(source.root, file), target, constants.COPYFILE_EXCL);
  }

  for (const [file, text] of Object.entries(setup)) {
    writeFileSync(join(destination, file), text, { flag: "wx" });
  }

  const install = isolate
    ? "Install the application's dependencies as usual. Then run npm ci --prefix tools/architecture --ignore-scripts from the project root."
    : "Use an ESM project with TypeScript 7.1.2 and Zod 4.6.7.";

  console.log(`Copied ${source.files.length + Object.keys(setup).length} files to ${destination}.
Node 24.24+ required. ${install}
Start with tools/architecture/DECISIONS.md. You can test a boundary before writing app code.
With source files, run node tools/architecture/check.ts --discover from the project root.
Edit tools/architecture/project.ts and keep your tests beside it.
Before saving a baseline, use testAdoption to try a real fix and check that removing a rule breaks a test. See ADOPTION.md.`);
}

try {
  const { values, positionals } = parseArgs({
    options: { "isolate-deps": { type: "boolean" }, help: { type: "boolean", short: "h" } },
    allowPositionals: true,
  });
  const [project, ...extra] = positionals;
  const usage = "Usage: node copy.ts [--isolate-deps] PATH_TO_EXISTING_PROJECT";

  if (values.help) {
    console.log(
      `${usage}\nAdd --isolate-deps to keep the checker's pinned dev dependencies under tools/architecture.`,
    );
  } else if (!project || extra.length) {
    throw new Error(usage);
  } else {
    copyArchitecture(project, values["isolate-deps"] ?? false);
  }
} catch (cause) {
  console.error(cause instanceof Error ? cause.message : String(cause));
  process.exitCode = 2;
}

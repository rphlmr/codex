import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempDisposableSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const checkout = resolve(import.meta.dirname, "../..");
const checker = "tools/architecture/check.ts";
const policy = "tools/architecture/project.ts";

interface Command {
  readonly args: readonly string[];
  readonly exit?: number;
}

/** Run the copy helper in a real, independent application. Each test owns its folder and policy. */
export function makeConsumer() {
  const folder = mkdtempDisposableSync(join(tmpdir(), "architecture demo "));
  const root = join(folder.path, "storefront");

  function run({ args, exit = 0 }: Command) {
    const result = spawnSync(process.execPath, args, {
      cwd: root,
      encoding: "utf8",
      // An application running its own tests must start a fresh test runner.
      env: { ...process.env, NODE_TEST_CONTEXT: undefined },
    });

    if (result.error) {
      throw new Error(`Cannot run ${args[0]} in ${root}.`, { cause: result.error });
    }

    assert.equal(result.status, exit, `${args.join(" ")}\n${result.stdout}\n${result.stderr}`);

    return { stdout: result.stdout.trim(), stderr: result.stderr.trim() };
  }

  function runNpm(args: readonly string[]) {
    const npm = process.env.npm_execpath;

    if (!npm) {
      throw new Error("Run the independent application test with npm run test:copy.");
    }

    return run({ args: [npm, ...args] });
  }

  function copy(exit = 0, options: string[] = []) {
    return run({ args: [join(checkout, "copy.ts"), ...options, root], exit });
  }

  function check(args: readonly string[] = [], exit = 0) {
    return run({ args: [checker, ...args], exit });
  }

  function write(file: string, text: string) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }

  function read(file: string) {
    return readFileSync(join(root, file), "utf8");
  }

  function configure(text: string) {
    write(policy, text);
  }

  function copyExample() {
    cpSync(join(import.meta.dirname, "src"), join(root, "src"), { recursive: true });
  }

  function linkDependencies() {
    symlinkSync(join(checkout, "node_modules"), join(root, "node_modules"), "junction");
  }

  function installDependencies() {
    const lock = readFileSync(join(checkout, "package-lock.json"), "utf8");
    const { devDependencies } = JSON.parse(readFileSync(join(checkout, "package.json"), "utf8"));
    write("package.json", JSON.stringify({ type: "module", private: true, devDependencies }));
    write("package-lock.json", lock);
    runNpm(["ci", "--prefer-offline", "--ignore-scripts", "--no-audit", "--no-fund"]);
  }

  try {
    mkdirSync(root);
    write("package.json", JSON.stringify({ type: "module", private: true }));
  } catch (cause) {
    folder.remove();
    throw cause;
  }

  return {
    root,
    run,
    runNpm,
    copy,
    check,
    read,
    write,
    configure,
    copyExample,
    linkDependencies,
    installDependencies,
    [Symbol.dispose]: () => folder.remove(),
  };
}

/** A local checker with shared development dependencies for CLI tests. */
export function makeChecker() {
  const app = makeConsumer();

  try {
    app.copy();
    app.linkDependencies();

    return app;
  } catch (cause) {
    app[Symbol.dispose]();
    throw cause;
  }
}

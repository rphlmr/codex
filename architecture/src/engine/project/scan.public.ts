import * as fileSystem from "node:fs";
import { resolve } from "node:path";
import type { FileSystemCallbacks } from "typescript/fs";
import { serverFS } from "typescript/fs";
import { API } from "typescript/sync";

import type { Policy } from "../rules/contract.ts";
import type { ProjectInput } from "./adapter.ts";
import type { SourceEdit } from "./contract.ts";
import { indexSources, selectSources } from "../ownership/contract.ts";
import { readModules } from "./compiler.ts";
import { createProjectService } from "./service.ts";

const { readProject } = createProjectService({
  fileSystem,
  checkerDirectory: fileSystem.realpathSync(resolve(import.meta.dirname, "../..")),
});

/** Only change what this compiler instance reads. Config, workspaces and resolution stay on disk. */
function editSource(root: string, { file, apply }: SourceEdit) {
  const path = resolve(root, file);
  const text = apply(fileSystem.readFileSync(path, "utf8"));
  let read = false;
  const fs: FileSystemCallbacks = {
    fileExists: serverFS.useOS,
    directoryExists: serverFS.useOS,
    getAccessibleEntries: serverFS.useOS,
    realpath: serverFS.useOS,
    stat: serverFS.useOS,
    writeFile: serverFS.error,
    removeFile: serverFS.error,
    readFile(name) {
      if (resolve(name) !== path) {
        return serverFS.useOS;
      }

      read = true;
      return text;
    },
  };

  return { fs, wasRead: () => read };
}

/** Read a project without importing or executing its modules. The caller owns the reporting policy. */
export function scanProject(
  options: ProjectInput,
  configure: (files: readonly string[]) => Policy,
) {
  const project = readProject(options);
  const conventions = configure(Object.freeze(project.files));
  const sources = indexSources({
    files: project.files,
    workspaces: project.workspaces,
    conventions,
  });
  const selected = selectSources(sources, project.scope);

  options.signal?.throwIfAborted();

  const { edit } = options;
  if (edit && (!selected.has(edit.file) || sources.get(edit.file)?.role === "test")) {
    throw new Error(
      `Cannot edit ${edit.file}. Choose an implementation file in the project inventory.`,
    );
  }

  const change = edit && editSource(project.root, edit);
  using api = new API({ cwd: project.root, runExternalCode: false, fs: change?.fs });
  const modules = readModules({
    project,
    api,
    sources,
    selected,
    rulesFor: conventions.rulesFor,
    signal: options.signal,
    evidence: options.evidence,
  });

  if (change && !change.wasRead()) {
    throw new Error(`The compiler did not read the edited source ${edit?.file}.`);
  }

  return { sources, modules, selected, conventions };
}

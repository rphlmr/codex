import { hash } from "node:crypto";
import * as ts from "typescript/ast";

import type { Evidence, IssueCode, Location } from "../model/contract.ts";
import type { CheckedModule } from "../rules/contract.ts";
import type { Project } from "./adapter.ts";
import { getSubjectKey } from "../model/contract.ts";
import { readDirectives } from "./syntax.ts";

interface Collection {
  readonly project: Project;
  readonly evidence: Evidence;
  readonly facts: CheckedModule;
  readonly source: ts.SourceFile;
  readonly checksLint: boolean;
}

/** Read subjects while the compiler owns the source. Never copy source text into a baseline. */
export function collectEvidence({ project, evidence, facts, source, checksLint }: Collection) {
  function offset(site: Location) {
    return source.getPositionOfLineAndCharacter(site.line - 1, site.column - 1);
  }

  function identify(
    site: Location,
    { code, subject }: { code: IssueCode; subject: readonly unknown[] },
  ) {
    evidence.subjects.set(getSubjectKey(site, code), hash("sha256", JSON.stringify(subject)));
  }

  function expression(site: Location) {
    const start = offset(site);
    let node: ts.Node = ts.getTokenAtPosition(source, start);

    while (node.parent && !ts.isSourceFile(node.parent) && node.parent.getStart(source) === start) {
      if (ts.isCallExpression(node)) {
        break;
      }

      node = node.parent;
    }

    return node.getText(source).replaceAll("\r\n", "\n");
  }

  for (const dependency of facts.dependencies) {
    const output = project.getOutput(dependency);

    if (output) {
      evidence.outputs.set(dependency, output);
    }
  }

  for (const site of facts.computed) {
    identify(site, { code: "dynamic_import", subject: [site.kind, expression(site)] });
  }

  for (const site of facts.aliases) {
    if (site.bindings?.length) {
      continue;
    }

    const code =
      site.kind === "type"
        ? "public_type_alias"
        : site.kind === "list"
          ? "public_list"
          : "public_forward";
    identify(site, { code, subject: [site.kind, expression(site)] });
  }

  // The enabled check already reports every directive. Keep other comments out of the strict facts.
  if (!checksLint && evidence.discovery) {
    const sites = readDirectives(source, facts.file);
    evidence.discovery.uncheckedLint += sites.length;
    evidence.discovery.firstUnchecked ??= sites[0] ?? null;
  }

  if (!facts.syntax) {
    return;
  }

  for (const site of facts.syntax.comments) {
    const start = offset(site);
    const block = source.text.startsWith("/*", start);
    const end = source.text.indexOf(block ? "*/" : "\n", start);
    const directive = source.text
      .slice(start, end === -1 ? undefined : end)
      .trim()
      .replaceAll(/\s+/g, " ");
    identify(site, { code: "lint_disable", subject: [directive] });
  }

  for (const site of facts.syntax.signatures) {
    identify(site, {
      code: "max_parameters",
      subject: [site.name, site.count, site.context, site.interfaceName],
    });
  }

  for (const site of facts.syntax.globals) {
    identify(site, { code: "restricted_global", subject: [site.name] });
  }

  for (const site of facts.syntax.fields) {
    identify(site, { code: "explicit_members", subject: [site.name ?? expression(site)] });
  }
}

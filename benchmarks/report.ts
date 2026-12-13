import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { profiles, cases } from "./pilot.ts";
import type { Result } from "./collect.ts";

export function median(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
const escape = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const page = (
  title: string,
  body: string,
) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>
*{box-sizing:border-box}body{max-width:1060px;margin:auto;padding:4vw;background:#f4f6f7;color:#142e36;font:16px/1.5 system-ui}
header{color:#17665b;font-weight:700;letter-spacing:.14em;font-size:12px}
h1{font-size:clamp(28px,5vw,48px);letter-spacing:-.04em;margin:8px 0}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(265px,1fr));gap:16px}
article,details{padding:18px;border-radius:12px;background:white;margin:6px 0;border:1px solid #dfe7e7}
article{border-top:5px solid #147764}article+article{border-top-color:#5452c2}strong{font-size:32px;display:block}
h2{font-size:20px;margin:6px 0}summary{cursor:pointer;font-weight:600}pre{overflow:auto;font:13px/1.6 monospace;padding:14px;background:#102732;color:#e3f7fa;border-radius:8px}
small,p{color:#425b60}small{display:block}footer{margin-top:24px}
</style><header>CODEX / TYPESCRIPT PILOT</header><h1>${title}</h1>${body}</html>`;
const label = (r: { model: string; effort: string }) =>
  r.model === "gpt-6.2-sol" ? "Sol 6.2 Medium" : "Astra 6.3 Light";
export function report(dir: string, rows: Result[]) {
  const cloud = rows.every((r) => !r.usage);
  const note = cloud
    ? "Concurrent cloud agents. Time spans first command to final check, excluding startup and handoff. No token or credit telemetry."
    : "Sequential Codex CLI runs. Time includes startup, edits and checks. Standard credits are estimates, not measured Pro quota.";
  const cards = profiles
    .map((profile) => {
      const group = rows.filter((r) => r.model === profile.model);
      if (!group.length) return "";
      const ok = group.filter((r) => r.accepted).length;
      const cost = group.reduce((sum, r) => sum + (r.usage?.credits ?? 0), 0);
      return `<article><h2>${label(profile)}</h2><strong>${median(group.map((r) => r.seconds)).toFixed(2)} s</strong>Median duration · ${ok}/${group.length} accepted
 <small>${cloud ? "" : cost.toFixed(3) + " total credits · " + (ok ? (cost / ok).toFixed(3) : "n/a") + " per success"}</small></article>`;
    })
    .join("");
  const detail = rows
    .map((r) => {
      const u = r.usage;
      return `<details><summary>${r.task} · ${r.round} · ${label(r)} · ${r.seconds.toFixed(2)} s · ${r.accepted ? "PASS" : "FAIL"}</summary>
 <p>${r.score.toFixed(1)}/60 automatic · Core ${r.core}/4 · Edge ${r.edge}/3 · Typecheck ${r.typecheck} · Own tests ${r.regression} · Scope ${r.scope} · ${r.lines} changed lines</p>
 ${u ? `<p>${u.credits.toFixed(4)} credits · ${u.input} input (${u.cached} cached) · ${u.output} output (${u.reasoning ?? "?"} reasoning) · ${u.tools} tool items · ${u.failedCommands}/${u.commands} commands failed</p>` : ""}
 <pre>${escape(r.diff)}</pre></details>`;
    })
    .join("");
  writeFileSync(
    join(dir, "report.html"),
    page(
      "Sol vs Astra",
      `<section>${cards}</section><p>${note}</p><h2>${rows.length} attempts · expand for diffs</h2>${detail}<footer>Acceptance requires all 7 hidden checks, passing candidate tests, strict compilation and scoped changes. Manual review is separate.</footer>`,
    ),
  );
  const blind = rows
    .toSorted((a, b) => a.blind.localeCompare(b.blind))
    .map(
      (r) =>
        `<details><summary>${r.task} · ${r.blind}</summary><p>${escape(cases[r.task])}</p><pre>${escape(r.diff)}</pre></details>`,
    )
    .join("");
  writeFileSync(
    join(dir, "blind.html"),
    page(
      "Blind review",
      "<p>Maintainability /15 · conventions /10 · simplicity /10 · test relevance /5. Record scores by ID before opening results.</p>" +
        blind,
    ),
  );
}

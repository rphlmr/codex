import assert from "node:assert/strict";
import { join } from "node:path";
import { root, read } from "../pilot.ts";
import { put } from "./suite.mjs";

const folder = (name) => {
  assert(/^portable-[a-zA-Z0-9-]+$/.test(name));
  return join(root, "results", name);
};
const json = (...parts) => JSON.parse(read(join(...parts)));
const dir = folder(process.argv[2]);
const manifest = json(dir, "manifest.json");
const prior = manifest.priorName && folder(manifest.priorName);
if (prior) assert.equal(json(prior, "manifest.json").hash, manifest.priorHash);
const reviews = [];
const runs = manifest.sources.flatMap(({ key, title }) => {
  const review = join(dir, key, "review");
  const mapping = json(review, "key.json");
  const scores = json(review, "scores.json");
  const { usage, seconds } = json(review, "review.json");
  reviews.push({
    key,
    seconds,
    input: usage.input,
    cached: usage.cached,
    output: usage.output,
  });
  const current = manifest.schedule.filter((r) => r.task === key);
  const entries = prior
    ? [
        ...current.map((r) => ({ dir: prior, index: r.prior, round: 1 })),
        ...current.map((r, index) => ({ dir, index, round: 2 })),
      ]
    : current.map((r, index) => ({ dir, index, round: 1 }));
  assert.deepEqual(
    Object.values(mapping).sort(),
    entries.map((_, i) => i),
  );
  return entries.map((entry, i) => {
    const submission = join(entry.dir, key, String(entry.index));
    const { run } = json(submission, "run.json");
    const expected = current[i % current.length];
    assert.equal(run.task, key);
    assert.equal(run.model, expected.model);
    assert.equal(run.effort, expected.effort);
    assert.equal(run.round, entry.round);
    const { checks, pass, usage, seconds } = json(submission, "result.json");
    const id = Object.keys(mapping).find((k) => mapping[k] === i);
    const { points, critical, reason, fix } = scores[id];
    const score = points.reduce((a, b) => a + b, 0);
    return {
      key,
      title,
      profile: run.model + " " + run.effort,
      round: run.round,
      id,
      checks,
      score,
      critical,
      accepted: pass && !critical && score >= 80,
      seconds,
      credits: usage.credits,
      points,
      reason,
      fix,
    };
  });
});
assert.equal(runs.length, prior ? 48 : 36);
const profiles = [...new Set(runs.map((r) => r.profile))].sort();
const summary = profiles.flatMap((profile) =>
  (prior ? [1, 2, 0] : [1]).map((round) => {
    const rows = runs.filter(
      (r) => r.profile === profile && (!round || r.round === round),
    );
    const times = rows.map((r) => r.seconds).sort((a, b) => a - b);
    const total = rows.length;
    const accepted = rows.filter((r) => r.accepted).length;
    const credits = rows.reduce((s, r) => s + r.credits, 0);
    return {
      profile,
      round: round || "Both",
      accepted,
      total,
      mean: rows.reduce((s, r) => s + r.score, 0) / total,
      median: (times[total / 2 - 1] + times[total / 2]) / 2,
      credits,
      perAccepted: accepted ? credits / accepted : null,
    };
  }),
);
const method =
  "Synthetic tasks. Acceptance requires all mandatory checks, at least 80 points and no critical defect. Median CLI time excludes setup and grading. Estimated credits include failed attempts and exclude reviews.";
put(
  dir,
  "report.json",
  JSON.stringify(
    {
      method,
      cli: manifest.cli,
      node: manifest.node,
      rubric: manifest.rubric,
      judge: manifest.judge.model,
      summary,
      reviews,
      runs,
    },
    null,
    2,
  ),
);
const fields = [
  "key",
  "profile",
  "round",
  "id",
  "score",
  "critical",
  "accepted",
  "seconds",
  "credits",
];
put(
  dir,
  "runs.csv",
  [fields, ...runs.map((r) => fields.map((k) => r[k]))]
    .map((row) => row.join(","))
    .join("\n") + "\n",
);
const headers = [
  "Profile",
  "Round",
  "Accepted",
  "Mean / 100",
  "Median",
  "Credits",
  "Per success",
];
const table = summary.map((s) => [
  s.profile,
  s.round,
  s.accepted + "/" + s.total,
  s.mean.toFixed(1),
  s.median.toFixed(1) + " s",
  s.credits.toFixed(2),
  s.perAccepted?.toFixed(2) ?? "n/a",
]);
const caption = (r) =>
  r.profile +
  " · Round " +
  r.round +
  " · " +
  r.score +
  "/100 · " +
  (r.accepted ? "Accepted" : "Rejected") +
  " · " +
  r.seconds.toFixed(1) +
  " s · " +
  r.credits.toFixed(2) +
  " credits";
const tasks = manifest.sources.map(({ key, title }) => ({
  title,
  rows: runs
    .filter((r) => r.key === key)
    .sort((a, b) => a.profile.localeCompare(b.profile) || a.round - b.round),
}));
const escape = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const cells = (row, tag) =>
  row
    .map((value) => "<" + tag + ">" + escape(value) + "</" + tag + ">")
    .join("");
const markdown = [headers, headers.map(() => "---"), ...table]
  .map((row) => "| " + row.join(" | ") + " |")
  .join("\n");
put(
  dir,
  "report.md",
  [
    "# Portable benchmark",
    markdown,
    method,
    ...tasks.map(
      (t) =>
        "## " +
        t.title +
        "\n\n" +
        t.rows
          .map(
            (r) =>
              "**" +
              caption(r) +
              "**\n\n" +
              escape(r.reason) +
              "\n\n" +
              escape(r.fix),
          )
          .join("\n\n"),
    ),
  ].join("\n\n"),
);
put(
  dir,
  "report.html",
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Portable benchmark</title>
<style>body{font:16px/1.5 system-ui;color:#162721;background:#f7f9f8;max-width:1100px;margin:4% auto;padding:0 4%}table{width:100%;border-collapse:collapse;white-space:nowrap}td,th{padding:10px;text-align:right;font-variant-numeric:tabular-nums;border-bottom:1px solid #d5ded8}td:first-child,th:first-child{text-align:left}summary{cursor:pointer;padding:14px 0;font-weight:650}details{border-top:1px solid #bccfc7}article{padding:14px;background:white;margin:8px 0;overflow-wrap:anywhere}strong{color:#006041}.failed{color:#962e17}</style>
<h1>Portable benchmark</h1><p>${method}</p><div style="overflow:auto"><table><thead><tr>${cells(headers, "th")}</tr></thead><tbody>${table.map((row) => "<tr>" + cells(row, "td") + "</tr>").join("")}</tbody></table></div>
<h2>Blind reviews</h2>${tasks.map((t) => "<details><summary>" + escape(t.title) + "</summary>" + t.rows.map((r) => '<article><strong class="' + (r.accepted ? "" : "failed") + '">' + escape(caption(r)) + "</strong><p>" + escape(r.reason) + "</p>" + escape(r.fix) + "</article>").join("") + "</details>").join("")}</html>`,
);
console.table(summary);

import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { median } from "../report.ts";
import { models, schedule, type Row } from "./bench.ts";
import { tasks } from "./cases.ts";
const names = ["Sol 6.2 Medium", "Astra 6.3 Light", "Astra 6.3 Medium"];
const key = (r: (typeof models)[number]) => r.model + "/" + r.effort;
const label = (r: (typeof models)[number]) =>
  names[models.findIndex((m) => key(m) === key(r))];
const total = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const money = (n: number | null) => (n === null ? "n/a" : n.toFixed(2));
export function summarize(rows: Row[]) {
  return models.map((m) => {
    const group = rows.filter((r) => key(m) === key(r));
    const wins = group.filter((r) => r.accepted).length;
    const cost = total(group.map((r) => r.usage.credits));
    const time = median(group.map((r) => r.seconds));
    return {
      ...m,
      label: label(m),
      runs: group.length,
      accepted: wins,
      medianSeconds: time,
      credits: cost,
      creditsPerSuccess: wins ? cost / wins : null,
      cases: tasks.map((t) => {
        const subset = group.filter((r) => r.task === t.name);
        return {
          task: t.name,
          accepted: subset.filter((r) => r.accepted).length,
          medianSeconds: median(subset.map((r) => r.seconds)),
          credits: total(subset.map((r) => r.usage.credits)),
        };
      }),
    };
  });
}
export function card(summary: ReturnType<typeof summarize>, preview = false) {
  const lime = "#ccff70",
    muted = "#acb5bf";
  const text = (
    x: number,
    y: number,
    s: string,
    size: number,
    color = "#f7faf9",
    weight = 500,
    anchor = "start",
  ) =>
    `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}" fill="${color}">${s}</text>`;
  const line = (y: number) =>
    `<path d="M80 ${y}H1520" stroke="#394145" stroke-width="2"/>`;
  const longest = Math.max(...summary.map((m) => m.medianSeconds), 1);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" font-family="Arial, Helvetica, DejaVu Sans, sans-serif">
 <rect width="1600" height="900" fill="#101517"/>
 ${text(80, 84, "DRIZZLE RUN     /     CODEX BENCHMARK", 28, lime, 700)}
 ${text(1520, 84, preview ? "PREVIEW   /   NO RESULTS" : "18 RUNS     •     3 TASKS", 26, muted, 600, "end")}
 ${text(76, 190, "Sol vs Astra on real TypeScript changes", 65, "#fff", 700)}
 ${text(80, 249, "SQL attribution     /     Postgres command tags     /     XState publishing", 34, muted)}
 ${line(306)}
 ${text(80, 364, "MODEL + EFFORT", 25, muted, 700)}
 ${text(655, 364, "PASSED", 25, muted, 700, "end")}
 ${text(755, 364, "MEDIAN TIME", 25, muted, 700)}
 ${text(1520, 364, "CREDITS / PASS*", 25, muted, 700, "end")}
 ${summary
   .map((m, i) => {
     const y = 454 + 111 * i;
     return (
       text(80, y, m.label, 41, "#fff", 700) +
       text(
         655,
         y,
         preview ? "– / 6" : m.accepted + " / 6",
         40,
         lime,
         700,
         "end",
       ) +
       text(755, y, preview ? "–" : m.medianSeconds.toFixed(1) + " s", 38) +
       (preview
         ? ""
         : `<rect x="755" y="${y + 15}" width="${(325 * m.medianSeconds) / longest}" height="7" rx="3" fill="#8bbafc"/>`) +
       text(
         1518,
         y,
         preview ? "–" : money(m.creditsPerSuccess),
         40,
         "#fff",
         600,
         "end",
       ) +
       line(y + 43)
     );
   })
   .join("")}
 ${text(80, 788, "2 attempts per task and model. Pass = hidden checks + strict types + own tests + scope.", 28, muted)}
 ${text(80, 842, "* Estimated Standard credits including failures. Scoped PR replays #20, #14, #9.", 27, muted)}
 </svg>`;
  return new Resvg(svg).render().asPng();
}
export function publish(dir: string, rows: Row[], version: string) {
  if (
    rows.length !== schedule.length ||
    rows.some(
      (r, i) =>
        key(r) !== key(schedule[i]) ||
        r.task !== schedule[i].task ||
        r.round !== schedule[i].round ||
        !Number.isFinite(r.seconds) ||
        !Number.isFinite(r.usage.credits),
    )
  )
    throw Error("Incomplete or mismatched schedule");
  const report = {
    schema: 1,
    cli: version,
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    generatedAt: new Date().toISOString(),
    method:
      "Sequential, fresh snapshots, CLI wall time including startup. Standard credit estimates, not quota. Two trials per task per model.",
    sources: tasks.map(({ name, pr, fix }) => ({ name, pr, fix })),
    summary: summarize(rows),
    runs: rows.map(({ usage, ...r }) => {
      const { id, ...metrics } = usage;
      return { ...r, metrics };
    }),
  };
  const csv = [
    "model,effort,task,round,accepted,seconds,passed,total,typed,own,scope,input,cached,output,reasoning,credits,tools,failedCommands",
    ...rows.map((r) =>
      [
        r.model,
        r.effort,
        r.task,
        r.round,
        r.accepted,
        r.seconds,
        r.tests.passed,
        r.tests.total,
        r.typed,
        r.own,
        r.scope,
        r.usage.input,
        r.usage.cached,
        r.usage.output,
        r.usage.reasoning,
        r.usage.credits,
        r.usage.tools,
        r.usage.failedCommands,
      ].join(","),
    ),
  ];
  const md = [
    "# Drizzle Run · Codex benchmark",
    "",
    report.method,
    "",
    "| Model | Passed | Median | Est. credits | Credits / pass |",
    "|---|---:|---:|---:|---:|",
    ...report.summary.map(
      (m) =>
        `| ${m.label} | ${m.accepted}/6 | ${m.medianSeconds.toFixed(1)} s | ${money(m.credits)} | ${money(m.creditsPerSuccess)} |`,
    ),
    "",
    "| Case | Model | Round | Hidden | Types | Own tests | Scope | Accepted | Seconds | Est. credits |",
    "|---|---|---:|---:|---|---|---|---|---:|---:|",
    ...rows.map(
      (r) =>
        `| ${r.task} | ${label(r)} | ${r.round} | ${r.tests.passed}/${r.tests.total} | ${r.typed} | ${r.own} | ${r.scope} | ${r.accepted} | ${r.seconds.toFixed(1)} | ${r.usage.credits.toFixed(3)} |`,
    ),
  ];
  writeFileSync(join(dir, "report.json"), JSON.stringify(report, null, 2));
  writeFileSync(join(dir, "runs.csv"), csv.join("\n") + "\n");
  writeFileSync(join(dir, "report.md"), md.join("\n") + "\n");
  writeFileSync(join(dir, "twitter.png"), card(report.summary));
}

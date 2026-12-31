import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { makeRelays, relayLayout } from "../../../test/cycles/fixture.ts";
import { makeProject } from "../../../test/project/fixture.ts";

await describe("file and feature cycles", async () => {
  await it("should trace public type aliases through unowned modules in both modes", () => {
    using project = makeProject({
      ...makeRelays(),
      "src/features/sound/contract.ts": "export interface Wave<T> { data: T }",
    });

    for (const alias of [
      "Sound<T> = Wave<T>",
      "Sound<T = string> = Wave<T>",
      "Sound = Wave<string>",
    ]) {
      project.write(
        "shared/media.ts",
        `import type { Wave } from "../src/features/sound/contract.js"; export type ${alias};`,
      );
      for (const publicTypeAliases of ["allow", "forbid"] as const) {
        const { issues } = project.scan({
          ...relayLayout,
          publicTypeAliases,
          scope: ["shared/media.ts"],
        });
        assert.deepEqual(
          issues.map(({ code, phase, route }) => [code, phase, route]),
          [
            [
              "owner_cycle",
              "type",
              ["src/features/notes", "src/features/sound", "src/features/notes"],
            ],
          ],
        );
      }
    }
  });

  await it("should find a type cycle through disjoint files even if only a third file of that feature was requested", () => {
    using project = makeProject({ ...makeRelays(), "src/features/notes/other.ts": "" });

    const { issues } = project.scan({ ...relayLayout, scope: ["src/features/notes/other.ts"] });

    assert.equal(issues.length, 1);
    assert.equal(issues[0]?.code, "owner_cycle");
    assert.equal(issues[0]?.phase, "type");
    assert.deepEqual(issues[0]?.route, [
      "src/features/notes",
      "src/features/sound",
      "src/features/notes",
    ]);
    assert.equal(issues[0]?.target, "src/features/sound/contract.ts");
    assert.deepEqual(project.scan({ ...relayLayout, scope: ["src/features/video"] }).issues, []);
  });

  await it("should not duplicate a file cycle or confuse inline type specifiers with erased imports", () => {
    using project = makeProject({
      "src/left/contract.ts":
        'import { type Right } from "../right/contract.js"; export interface Left {}',
      "src/right/contract.ts": 'import "../left/contract.js"; export interface Right {}',
    });

    const runtime = project.scan();
    project.write(
      "src/left/contract.ts",
      'import type { Right } from "../right/contract.js"; export interface Left {}',
    );
    const erased = project.scan();

    assert.deepEqual(
      runtime.issues.map(({ code, phase }) => [code, phase]),
      [["file_cycle", "runtime"]],
    );
    assert.deepEqual(
      erased.issues.map(({ code, phase }) => [code, phase]),
      [["file_cycle", "type"]],
    );
  });

  await it("should separate overlapping runtime and type components and provide actual return paths", () => {
    using project = makeProject({
      "src/red/use.ts": 'import "../blue/contract.js";',
      "src/red/contract.ts": "export interface Red {}",
      "src/blue/run.ts": 'import "../red/contract.js";',
      "src/blue/look.ts": 'import type { Light } from "../green/contract.js";',
      "src/blue/contract.ts": "",
      "src/green/paint.ts": 'import "../red/contract.js";',
      "src/green/contract.ts": "export interface Light {}",
    });

    const { issues } = project.scan({ scope: ["src/blue"] });

    assert.deepEqual(
      issues.map((issue) => issue.route),
      [
        ["src/blue", "src/green", "src/red", "src/blue"],
        ["src/blue", "src/red", "src/blue"],
      ],
    );
  });

  await it("should follow default aliases through a single star without connecting unrelated exports", () => {
    using project = makeProject({
      ...makeRelays(),
      "shared/media.ts": 'export * from "./alias.js";',
      "shared/alias.ts": 'export { default as Sound } from "./sound.js"; export interface Quiet {}',
      "shared/sound.ts":
        'import { Sound as Loud } from "../src/features/sound/contract.js"; export default Loud;',
    });

    const { issues } = project.scan(relayLayout);
    project.write(
      "src/features/notes/use.ts",
      'import type { Quiet } from "../../../shared/media.js";',
    );

    assert.equal(issues[0]?.code, "owner_cycle");
    assert.deepEqual(project.scan(relayLayout).issues, []);
  });

  await it("should respect namespace shadowing, explicit members and ambiguous relay imports", () => {
    using project = makeProject(makeRelays());
    const caller = "src/features/notes/use.ts";
    const namespace = 'import type * as Media from "../../../shared/media.js";';

    project.write(
      caller,
      `${namespace} type Copy = Media.Film; function read(Media: { Sound: number }) {return Media.Sound}`,
    );
    assert.deepEqual(project.scan(relayLayout).issues, []);
    project.write(caller, `${namespace} type Copy = Media.Sound;`);
    assert.equal(project.scan(relayLayout).issues[0]?.code, "owner_cycle");
    project.write(caller, 'import * as Bag from "../../../shared/media.js"; use(Bag);');
    assert.equal(project.scan(relayLayout).issues[0]?.code, "ambiguous_owner");
    project.write(caller, makeRelays()[caller]);
    project.write(
      "shared/media.ts",
      'export * from "../src/features/sound/contract.js"; export * from "other";',
    );
    assert.equal(project.scan(relayLayout).issues[0]?.code, "ambiguous_owner");
  });

  await it("should terminate on recursive re-exports and direct self imports", () => {
    using project = makeProject({
      "src/features/page/query.ts": 'import type { Doc } from "../../../shared/a.js";',
      "shared/a.ts": 'export { Doc } from "./b.js";',
      "shared/b.ts": 'export { Doc } from "./a.js";',
      "shared/c.ts": 'import "./c.js";',
    });

    assert.deepEqual(project.scan({ ...relayLayout, scope: ["src/features"] }).issues, []);
    assert.deepEqual(
      project.scan(relayLayout).issues.map((issue) => issue.code),
      ["file_cycle", "file_cycle"],
    );
  });
});

await describe("re-export provenance", async () => {
  await it("should follow only the selected CommonJS property through a renamed destructured binding", () => {
    using project = makeProject({
      "src/features/notes/use.ts": 'import { play } from "../../../shared/media.cjs";',
      "src/features/notes/contract.ts": "export interface Note {}",
      "src/features/sound/contract.cjs": "exports.sound = () => 1;",
      "src/features/sound/list.ts": 'import type { Note } from "../notes/contract.ts";',
      "shared/media.cjs": [
        'const { sound: audio } = require("../src/features/sound/contract.cjs");',
        "module.exports = { play: audio, local() { return 1; } };",
      ].join("\n"),
    });

    const report = project.scan({ ...relayLayout, scope: ["shared/media.cjs"] });

    assert.deepEqual(
      report.issues.map(({ code, phase }) => [code, phase]),
      [["owner_cycle", "type"]],
    );
    project.write(
      "src/features/notes/use.ts",
      'import { local } from "../../../shared/media.cjs";',
    );
    assert.deepEqual(project.scan(relayLayout).issues, []);
  });

  await it("should include a transitively selected relay and follow local names before a named export", () => {
    using project = makeProject({
      ...makeRelays(),
      "shared/media.ts": 'export * from "./display.js";',
      "shared/display.ts": [
        'import { Sound as audio } from "../src/features/sound/contract.js";',
        "const copy = audio;",
        "export { copy as Sound };",
      ].join("\n"),
    });

    for (const scope of [[], ["shared/display.ts"], ["shared/media.ts"]]) {
      const { issues } = project.scan({ ...relayLayout, scope });

      assert.equal(issues[0]?.code, "owner_cycle");
      assert.equal(issues[0]?.target, "src/features/sound/contract.ts");
    }
  });

  await it("should ask for a precise dependency when a namespace is re-exported by an owner", () => {
    using project = makeProject({
      ...makeRelays(),
      "src/features/notes/use.ts":
        'import * as media from "../../../shared/media.js"; export {media};',
    });

    assert.equal(project.scan(relayLayout).issues[0]?.code, "ambiguous_owner");
  });
});

await describe("targeted forwarding", async () => {
  await it("should detect each selected relay when two aliases converge on one member", () => {
    using project = makeProject({
      ...makeRelays(),
      "src/features/notes/use.ts": 'import type { A, B } from "../../../shared/media.js";',
      "shared/media.ts":
        'export { Sound as A } from "./one.js"; export { Sound as B } from "./two.js";',
      "shared/one.ts": 'export { Sound } from "../src/features/sound/contract.js";',
      "shared/two.ts": 'export { Sound } from "../src/features/sound/contract.js";',
    });

    for (const relay of ["shared/one.ts", "shared/two.ts"]) {
      const { issues } = project.scan({ ...relayLayout, scope: [relay] });

      assert.equal(issues[0]?.code, "owner_cycle");
      assert.ok(issues[0].message.includes(relay));
    }
  });
});

await describe("cycle evidence", async () => {
  await it("should start a type cycle at the selected file even if its own import runs at runtime", () => {
    using project = makeProject({
      "index.ts": 'export * from "./model.js"; export * from "./load.js";',
      "model.ts": 'import type { Row } from "./index.js";',
      "load.ts": 'export const load = () => import("./model.js");',
    });

    const { issues } = project.scan({ scope: ["load.ts"] });

    assert.equal(issues.length, 1);
    assert.equal(issues[0]?.file, "load.ts");
    assert.equal(issues[0]?.phase, "type");
    assert.deepEqual(issues[0]?.route, ["load.ts", "model.ts", "index.ts", "load.ts"]);
  });

  await it("should show the erased edge even when a selected runtime loop overlaps a larger type loop", () => {
    using project = makeProject({
      "src/graph/a.ts": 'import "./b.js";',
      "src/graph/b.ts": 'import "./a.js"; import type { C } from "./c.js";',
      "src/graph/c.ts": 'import "./a.js"; export interface C {}',
    });

    const { issues } = project.scan({ scope: ["src/graph/a.ts"] });

    assert.deepEqual(issues.find(({ phase }) => phase === "runtime")?.route, [
      "src/graph/a.ts",
      "src/graph/b.ts",
      "src/graph/a.ts",
    ]);
    assert.deepEqual(issues.find(({ phase }) => phase === "type")?.route, [
      "src/graph/b.ts",
      "src/graph/c.ts",
      "src/graph/a.ts",
      "src/graph/b.ts",
    ]);
  });

  await it("should report ambiguous exports through a selected intermediate relay", () => {
    using project = makeProject({
      ...makeRelays(),
      "shared/media.ts": 'export { Sound } from "./bridge.js";',
      "shared/bridge.ts": 'export { Sound } from "./all.js";',
      "shared/all.ts": 'export * from "../src/features/sound/contract.js"; export * from "other";',
    });

    const { issues } = project.scan({ ...relayLayout, scope: ["shared/bridge.ts"] });

    assert.equal(issues[0]?.code, "ambiguous_owner");
    assert.equal(issues[0]?.target, "shared/all.ts");
  });
});

import { project } from "./index.ts";
import test from "node:test";
import assert from "node:assert/strict";
const event = (seq, kind, target, account = "a") => ({
  account,
  seq,
  kind,
  target,
});
const start = event(2, "activated", "s1"),
  lock = event(3, "locked", "ignored");
test("core unordered replay", () =>
  assert.deepEqual(project([lock, start]).get("a"), {
    target: "s1",
    locked: true,
    seq: 3,
  }));
test("core reactivation", () =>
  assert.deepEqual(
    project([start, lock, event(4, "activated", "s2")]).get("a"),
    { target: "s2", locked: false, seq: 4 },
  ));
test("core accounts", () =>
  assert.deepEqual(
    project([
      event(1, "locked"),
      event(2, "activated", "b1", "b"),
      event(3, "unlocked", undefined, "c"),
    ]),
    new Map([["b", { target: "b1", seq: 2, locked: false }]]),
  ));
test("core invalid activation", () => {
  for (const t of [" ", "", undefined])
    assert.throws(() => project([event(1, "activated", t), start]));
});
test("edge duplicate and redundant transitions", () => {
  const data = Object.freeze(
    [start, { ...start }, lock, event(4, "unlocked"), event(5, "unlocked")].map(
      Object.freeze,
    ),
  );
  assert.deepEqual(project(data).get("a"), {
    target: "s1",
    locked: false,
    seq: 5,
  });
});
test("edge conflicting targets", () =>
  assert.throws(() => project([lock, { ...lock, target: "other" }])));
test("edge conflicting event kinds", () =>
  assert.throws(() => project([start, { ...start, kind: "locked" }])));

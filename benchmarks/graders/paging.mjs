import { page } from "./index.ts";
import test from "node:test";
import assert from "node:assert/strict";
const row = (id, createdAt = 1) => ({ id, createdAt });
const rows = [
  row("b"),
  row("a"),
  row("d", 2),
  row("c"),
  { ...row("x", 3), hidden: true },
];
test("core visible order", () =>
  assert.deepEqual(
    page([...rows], 5).items.map((x) => x.id),
    ["d", "a", "b", "c"],
  ));
test("core cross a tie", () =>
  assert.deepEqual(page([...rows], 2, row("a")), {
    items: [row("b"), row("c")],
    next: null,
  }));
test("core cursor shape", () => {
  const first = { ...row("d", 2), extra: 1 };
  assert.deepEqual(page([row("a"), first], 1), {
    items: [first],
    next: row("d", 2),
  });
});
test("core removed anchor", () =>
  assert.deepEqual(page([...rows], 1, row("aa")), {
    items: [row("b")],
    next: row("b"),
  }));
test("edge frozen input and code units", () => {
  const data = Object.freeze(
    ["a", "Z", "_"].map((id) => Object.freeze(row(id))),
  );
  assert.deepEqual(
    page(data, 3).items.map((x) => x.id),
    ["Z", "_", "a"],
  );
});
test("edge hidden tail", () =>
  assert.deepEqual(page([row("a"), { ...row("b"), hidden: true }], 1), {
    items: [row("a")],
    next: null,
  }));
test("edge empty result", () =>
  assert.deepEqual(page([...rows], 2, row("z")), { items: [], next: null }));

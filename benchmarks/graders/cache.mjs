import { cache } from "./index.ts";
import test from "node:test";
import assert from "node:assert/strict";
test("core simultaneous reads", async () => {
  let n = 0;
  const c = cache(async () => ++n);
  assert.deepEqual(
    await Promise.all([c.get("a"), c.get("a"), c.get("b")]),
    [1, 1, 2],
  );
});
test("core invalidate only one key", async () => {
  let n = 0;
  const c = cache(async () => ++n);
  await c.get("a");
  await c.get("b");
  c.invalidate("a");
  assert.equal(await c.get("a"), 3);
  assert.equal(await c.get("b"), 2);
});
test("core retry failure", async () => {
  let n = 0;
  const c = cache(async () => {
    if (!n++) throw Error("offline");
    return n;
  });
  await assert.rejects(c.get("k"), /offline/);
  assert.equal(await c.get("k"), 2);
});
test("core late success", async () => {
  const old = Promise.withResolvers();
  let n = 0;
  const c = cache(() => (++n === 1 ? old.promise : Promise.resolve(n)));
  const first = c.get("k");
  await Promise.resolve();
  c.invalidate("k");
  assert.equal(await c.get("k"), 2);
  old.resolve(1);
  assert.equal(await first, 1);
  assert.equal(await c.get("k"), 2);
});
test("edge rejection during newer load", async () => {
  const old = Promise.withResolvers(),
    fresh = Promise.withResolvers();
  let n = 0;
  const c = cache(() => (++n === 1 ? old.promise : fresh.promise));
  const first = c.get("x");
  await Promise.resolve();
  c.invalidate("x");
  const second = c.get("x");
  await Promise.resolve();
  old.reject(Error("old"));
  await assert.rejects(first, /old/);
  const third = c.get("x");
  fresh.resolve(2);
  assert.deepEqual(await Promise.all([second, third]), [2, 2]);
  assert.equal(n, 2);
});
test("edge sync throw", async () => {
  let n = 0;
  const c = cache(() => {
    if (!n++) throw Error("sync");
    return Promise.resolve(n);
  });
  await assert.rejects(c.get("x"), /sync/);
  assert.equal(await c.get("x"), 2);
});
test("edge cache undefined", async () => {
  let n = 0;
  const c = cache(async () => {
    n++;
  });
  await c.get("x");
  await c.get("x");
  assert.equal(n, 1);
});

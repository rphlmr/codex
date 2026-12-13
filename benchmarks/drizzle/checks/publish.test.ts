import { it, expect, vi } from "vitest";
import { createActor, waitFor } from "xstate";
import { sharePublishMachine } from "./apps/drizzle-run/src/share/publish-machine";
const link = { id: "abc", updatedAt: "now" };
const old = {
  linkId: "abc",
  description: "old",
  publishedAt: "past",
  publishedDigest: "old",
};
const listed = { ...old, listing: { topic: "bug-repros", description: "old" } };
async function start(existing?, withRecording = false) {
  const list = vi.fn(async () => {}),
    save = vi.fn(async () => {}),
    record = vi.fn(async () => {});
  const create = vi.fn(async () => link),
    push = vi.fn(async () => link);
  const actor = createActor(sharePublishMachine, {
    input: {
      services: {
        community: { listShareInCommunity: list },
        playgrounds: { publishPlaygroundSnapshot: create, pushChanges: push },
        recordedRuns: { recordRun: record },
      },
      links: { shareLink: async () => existing, saveShareLink: save },
      projectId: "p",
      idempotencyKey: "key",
      snapshot: { id: "s" },
      error: "",
      startView: "link",
      recording: withRecording ? { id: "r" } : undefined,
    },
  }).start();
  const send = (type: string, data = {}) => actor.send({ type, ...data });
  const until = (v) => waitFor(actor, (s) => s.matches(v), { timeout: 500 });
  await until(existing ? "sharing" : "ready");
  function publish() {
    send("consent.change", { consent: true });
    send("share.publish");
  }
  return {
    actor,
    send,
    publish,
    list,
    save,
    record,
    push,
    create,
    until,
    done: () => until({ published: "done" }),
  };
}
it("lists new shares and saves trimmed metadata", async () => {
  const x = await start();
  expect(x.actor.getSnapshot().context).toMatchObject({
    visibility: "community",
    topic: "playground",
  });
  x.send("topic.change", { topic: "bug-repros" });
  x.send("description.change", { description: "  repro  " });
  x.publish();
  await x.done();
  expect(x.list).toHaveBeenCalledWith({
    linkId: "abc",
    choice: { topic: "bug-repros", description: "repro" },
    signal: expect.any(AbortSignal),
  });
  expect(x.save.mock.calls[0][1].listing).toEqual({
    topic: "bug-repros",
    description: "repro",
  });
});
it("respects link only", async () => {
  const x = await start();
  x.send("visibility.change", { visibility: "link" });
  x.publish();
  await x.done();
  expect(x.list).not.toHaveBeenCalled();
  expect(x.save.mock.calls[0][1].listing).toBeUndefined();
});
it("keeps a refreshed listing on push without relisting", async () => {
  const x = await start(old);
  x.send("link.change", { record: listed });
  x.send("push.open");
  x.publish();
  await x.done();
  expect(x.list).not.toHaveBeenCalled();
  expect(x.save.mock.calls[0][1].listing).toEqual(listed.listing);
});
it("refreshes the original topic", async () => {
  const x = await start(listed);
  x.send("push.open");
  x.send("topic.change", { topic: "playground" });
  x.send("description.change", { description: "  " });
  x.publish();
  await x.done();
  expect(x.list.mock.calls[0][0].choice).toEqual({
    topic: "bug-repros",
    description: "",
  });
  expect(x.save.mock.calls[0][1].listing).toStrictEqual({
    topic: "bug-repros",
  });
});
it("retains listing on partial failure, retries only recording", async () => {
  const x = await start(listed, true);
  x.list.mockRejectedValueOnce(Error("offline"));
  x.record.mockRejectedValueOnce(Error("upload"));
  x.send("push.open");
  x.send("description.change", { description: "new" });
  x.publish();
  await x.until({ published: "failed" });
  x.send("recording.retry");
  await x.done();
  expect(x.actor.getSnapshot().context.result).toMatchObject({
    linkSaved: true,
    listingError: "offline",
    record: { listing: listed.listing },
  });
  expect(x.record).toHaveBeenCalledTimes(2);
  expect(x.push).toHaveBeenCalledTimes(1);
  expect(x.list).toHaveBeenCalledTimes(1);
});
it("requires consent and freezes choices on retry", async () => {
  const x = await start();
  x.send("share.publish");
  expect(x.create).not.toHaveBeenCalled();
  x.create.mockRejectedValueOnce(Error("retry"));
  x.publish();
  await x.until("failed");
  expect(x.list).not.toHaveBeenCalled();
  x.send("visibility.change", { visibility: "link" });
  x.send("share.publish");
  await x.done();
  expect(x.list).toHaveBeenCalledTimes(1);
});
it("keeps an unlisted push private to the link", async () => {
  const x = await start(old);
  x.send("push.open");
  x.send("visibility.change", { visibility: "community" });
  x.send("description.change", { description: "updated" });
  x.publish();
  await x.done();
  expect(x.list).not.toHaveBeenCalled();
  expect(x.save.mock.calls[0][1].listing).toBeUndefined();
});
it("does not roll back publication if saving locally fails", async () => {
  const x = await start();
  x.save.mockRejectedValueOnce(Error("full"));
  x.publish();
  await x.done();
  expect(x.actor.getSnapshot().context.result).toMatchObject({
    linkSaved: false,
    record: { listing: { topic: "playground" } },
  });
});

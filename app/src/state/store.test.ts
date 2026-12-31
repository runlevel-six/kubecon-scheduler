import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScheduleFile, Session, StarRecord } from "../../../shared/types.ts";

// The store runs against fake browser storage and a fake server whose star sync answers on demand.

const session = (id: string): Session => ({
  id,
  title: `T${id}`,
  start: "2027-03-16T10:00:00+01:00",
  end: "2027-03-16T10:30:00+01:00",
  location: { path: ["Level 0", "A1"], venue: "Level 0", room: "A1" },
  speakers: [],
  abstract: "",
  facets: {},
  links: [],
});
const schedule = (eventId: string, ids: string[]): ScheduleFile => ({
  schemaVersion: 1,
  event: { id: eventId, name: eventId, timeZone: "Europe/Madrid", sourceUrl: "" },
  scrapedAt: "2027-03-01T00:00:00Z",
  sourceHash: eventId,
  facets: [],
  sessions: ids.map(session),
});
const star = (id: string): StarRecord => {
  const s = session(id);
  return { id, starred: true, updatedAt: "2027-03-01T10:00:00.000Z", snapshot: { title: s.title, start: s.start, end: s.end, room: "A1" } };
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const OLD = schedule("old-event", ["1", "2"]);
const NEW = schedule("new-event", ["7", "8"]);

let storage: Map<string, string>;
let served: ScheduleFile;
let puts: { event: string; ids: string[]; answer: (r: Response) => void }[];
let store: typeof import("./store.ts");
const stored = (key: string) => JSON.parse(storage.get(key) ?? "null");

beforeEach(async () => {
  storage = new Map();
  puts = [];
  served = OLD;
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
  });
  vi.stubGlobal("location", { search: "", pathname: "/", hash: "" });
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    if (url === "schedule.json") return Promise.resolve(json(served));
    const { records } = JSON.parse(String(init?.body)) as { records: StarRecord[] };
    return new Promise<Response>((answer) => {
      puts.push({ event: new URL(url, "http://x/").searchParams.get("event")!, ids: records.map((r) => r.id), answer });
    });
  });
  storage.set("stars:old-event", JSON.stringify([star("1")]));
  storage.set("sync:old-event", JSON.stringify({ user: "alice", lastSync: "old", dirty: true }));
  storage.set("stars:new-event", JSON.stringify([star("7")]));
  storage.set("sync:new-event", JSON.stringify({ user: "alice", lastSync: "new" }));
  vi.resetModules();
  store = await import("./store.ts");
  await store.refreshSchedule();
});
afterEach(() => vi.unstubAllGlobals());

describe("event changeover", () => {
  it("loads the new event's stars and sync metadata, and keeps the old event's stored", async () => {
    expect(store.getState().sync.meta).toEqual({ user: "alice", lastSync: "old", dirty: true });
    served = NEW;
    await store.refreshSchedule();
    expect(Object.keys(store.getState().stars)).toEqual(["7"]);
    expect(store.getState().sync.meta).toEqual({ user: "alice", lastSync: "new" });
    expect(stored("stars:old-event")).toEqual([star("1")]);
    expect(stored("sync:old-event")).toEqual({ user: "alice", lastSync: "old", dirty: true });
  });

  it.each([
    ["success", () => json({ records: [star("1"), star("2")], user: "alice" })],
    ["failure", () => json({ error: "boom" }, 500)],
  ])("discards an in-flight sync's %s for the old event, then syncs the new one", async (_name, oldAnswer) => {
    const done = store.syncNow();
    expect(puts.map((p) => [p.event, p.ids])).toEqual([["old-event", ["1"]]]);

    served = NEW;
    await store.refreshSchedule();
    puts[0].answer(oldAnswer());
    await vi.waitFor(() => expect(puts).toHaveLength(2));

    // Nothing of the old event leaked into the new one, in memory, in storage or on the wire.
    expect(puts[1]).toMatchObject({ event: "new-event", ids: ["7"] });
    expect(Object.keys(store.getState().stars)).toEqual(["7"]);
    expect(store.getState().sync.state).toBe("syncing");
    expect(stored("stars:new-event")).toEqual([star("7")]);
    expect(stored("stars:old-event")).toEqual([star("1")]);
    expect(stored("sync:old-event").dirty).toBe(true);

    puts[1].answer(json({ records: [star("7"), star("8")], user: "alice" }));
    await done;
    expect(puts).toHaveLength(2);
    expect(Object.keys(store.getState().stars).sort()).toEqual(["7", "8"]);
    expect(store.getState().sync).toMatchObject({ state: "idle", meta: { user: "alice", dirty: false } });
    expect(stored("stars:old-event")).toEqual([star("1")]);
  });

  it("still merges the answer when the event did not change", async () => {
    const done = store.syncNow();
    puts[0].answer(json({ records: [star("2")], user: "alice" }));
    await done;
    expect(Object.keys(store.getState().stars).sort()).toEqual(["1", "2"]);
    expect(puts).toHaveLength(1);
  });
});

import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EventConfig } from "../../shared/types.ts";
import { parseSessionize, type SzAll } from "../src/parse.ts";
import { cfg as cfg2026 } from "./load.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const fixturePath = "scraper/fixtures/sessionize-2027-small.json";
const cfg = JSON.parse(readFileSync(join(root, "events/kccnceu2027.json"), "utf8")) as EventConfig;
const load = () => JSON.parse(readFileSync(join(root, fixturePath), "utf8")) as SzAll;
const parse = (data = load(), c = cfg) => parseSessionize(data, c, { hash: "h", now: new Date("2027-03-01T00:00:00Z") });

afterEach(() => vi.restoreAllMocks());

describe("2027 event file", () => {
  it("identifies the event and keeps every 2026 colour", () => {
    expect(cfg).toMatchObject({ id: "kccnceu2027", timeZone: "Europe/Madrid", sessionizeApiCode: "themdqlg" });
    expect(cfg.dates).toEqual(["2027-03-14", "2027-03-15", "2027-03-16", "2027-03-17", "2027-03-18"]);
    expect(cfg.colors).toMatchObject(cfg2026.colors);
  });
});

describe("2027-shaped feed", () => {
  const schedule = parse();
  const session = (id: string) => schedule.sessions.find((s) => s.id === id)!;
  const facet = (key: string) => schedule.facets.find((f) => f.key === key);

  it("gives March sessions the Madrid winter offset", () => {
    expect(session("2700001").start).toBe("2027-03-16T11:00:00+01:00");
    expect(session("2700001").end).toBe("2027-03-16T11:30:00+01:00");
  });

  it("exposes the configured facets in order, with labels and colours", () => {
    expect(schedule.facets.slice(0, 5).map((f) => [f.key, f.label])).toEqual([
      ["all-sessions", "Category"],
      ["audience-level", "Audience level"],
      ["cncf-projects", "Project"],
      ["subtopic", "Tags"],
      ["end-user-programming", "End User Programming"],
    ]);
    expect(facet("all-sessions")!.values.find((v) => v.name === "Agentic AI")).toEqual({ name: "Agentic AI", slug: "agentic-ai", color: "#0073ff" });
    expect(session("2700001").facets).toMatchObject({
      "all-sessions": ["agentic-ai"],
      "audience-level": ["any-level"],
      subtopic: ["cloud-native-university"],
      "end-user-programming": ["end-user-talk"],
    });
  });

  it("uses Speaker Company Override when it has an answer", () => {
    expect(session("2700001").speakers).toEqual([
      { name: "Ada Example", title: "Engineer", company: "New Company" },
      { name: "Ben Example", company: "Plain Company" },
    ]);
  });

  it("still accepts the older Company Override question", () => {
    const data = load();
    data.questions.find((q) => q.question === "Speaker Company Override")!.question = "Company Override";
    expect(parse(data).sessions.find((s) => s.id === "2700001")!.speakers[0].company).toBe("New Company");
  });

  it("turns a Documentation answer into a Docs link", () => {
    expect(session("2700001").links).toEqual([{ label: "Docs", url: "https://example.com/docs" }]);
  });

  it("labels the venue facet Area, or Venue by default", () => {
    expect(facet("venue")!.label).toBe("Area");
    expect(facet("venue")!.values.map((v) => v.name).sort()).toEqual(["Hall 8.1", "Level 0", "North Access 0", "Upper Floor"]);
    expect(session("2700001").location).toEqual({ path: ["Level 0", "Hall 8.0", "A1"], venue: "Level 0", level: "Level 0", room: "A1" });
    const { venueLabel: _v, ...plain } = cfg;
    expect(parse(load(), plain).facets.find((f) => f.key === "venue")!.label).toBe("Venue");
  });

  it("emits one value per slug, matching sessions tagged with either item", () => {
    expect(facet("cncf-projects")!.values).toEqual([
      { name: "metal3-io", slug: "metal3-io" },
      { name: "Kubernetes", slug: "kubernetes" },
    ]);
    expect(session("2700002").facets["cncf-projects"]).toEqual(["metal3-io"]);
    expect(session("2700003").facets["cncf-projects"]).toEqual(["metal3-io"]);
  });

  it("warns about a configured facet group the feed doesn't have, and only then", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    parse();
    expect(warn).not.toHaveBeenCalled();
    const data = load();
    data.categories.find((c) => c.title === "Subtopic")!.title = "SubTopic";
    expect(parse(data).facets.some((f) => f.key === "subtopic")).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('"Subtopic"');
  });
});

describe("default event", () => {
  it("the CLI and the server use the 2027 event when EVENT_CONFIG is unset", async () => {
    const dir = mkdtempSync(join(tmpdir(), "kubecon-scheduler-default-"));
    const { EVENT_CONFIG: _e, ...env } = process.env;
    const out = join(dir, "seed.json");
    try {
      execFileSync(process.execPath, ["scraper/src/cli.ts", out, "--fixture", fixturePath], { cwd: root, env });
      expect(JSON.parse(readFileSync(out, "utf8")).event.id).toBe("kccnceu2027");

      // The server only loads a seed made for its own event.
      const child = spawn(process.execPath, ["server/src/main.ts"], {
        cwd: root,
        env: { ...env, PORT: "0", SCRAPE: "off", DATA_DIR: join(dir, "data"), STATIC_DIR: dir, SEED_SCHEDULE: out, AUTH: "token", DEV_USER: "" },
      });
      const log = await new Promise<string>((resolve) => {
        let text = "";
        const add = (b: Buffer) => {
          text += b;
          if (text.includes("listening on")) child.kill();
        };
        child.stdout.on("data", add);
        child.stderr.on("data", add);
        child.on("close", () => resolve(text));
      });
      expect(log).toContain("schedule: loaded 4 sessions");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20_000);
});

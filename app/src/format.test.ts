import { describe, expect, it } from "vitest";
import type { FacetDef, Session, Speaker } from "../../shared/types.ts";
import { chipStyle, dayTime, facetLookup, fullWhen, speakerSummary, timeRange } from "./format.ts";

const DEN = "America/Denver";
const AMS = "Europe/Amsterdam";

function sess(speakers: Speaker[], extra: Partial<Session> = {}): Session {
  return {
    id: "1",
    title: "Session 1",
    start: "2026-11-11T10:00:00-07:00",
    end: "2026-11-11T10:30:00-07:00",
    location: { path: ["Salt Palace", "Level 1", "Hall DE"], venue: "Salt Palace", level: "Level 1", room: "Hall DE" },
    speakers,
    abstract: "",
    facets: {},
    links: [],
    ...extra,
  };
}

describe("timeRange", () => {
  it("formats start and end in the event zone", () => {
    expect(timeRange("2026-11-11T10:00:00-07:00", "2026-11-11T10:30:00-07:00", DEN)).toBe("10:00 AM – 10:30 AM");
  });

  it("crosses the AM/PM boundary", () => {
    expect(timeRange("2026-11-11T11:30:00-07:00", "2026-11-11T13:05:00-07:00", DEN)).toBe("11:30 AM – 1:05 PM");
  });

  it("renders midnight as 12 AM and noon as 12 PM", () => {
    expect(timeRange("2026-11-11T00:00:00-07:00", "2026-11-11T12:00:00-07:00", DEN)).toBe("12:00 AM – 12:00 PM");
  });

  it("uses venue time, not the offset the ISO string was written in", () => {
    expect(timeRange("2026-11-11T17:00:00Z", "2026-11-11T18:15:00Z", DEN)).toBe("10:00 AM – 11:15 AM");
    expect(timeRange("2026-03-23T08:00:00Z", "2026-03-23T08:30:00Z", AMS)).toBe("9:00 AM – 9:30 AM");
  });

  it("handles a session running past local midnight", () => {
    expect(timeRange("2026-11-11T23:30:00-07:00", "2026-11-12T00:30:00-07:00", DEN)).toBe("11:30 PM – 12:30 AM");
  });

  it("throws on empty input (current behaviour)", () => {
    expect(() => timeRange("", "", DEN)).toThrow();
  });
});

describe("dayTime", () => {
  it("formats day and time in the event zone", () => {
    expect(dayTime("2026-11-11T10:00:00-07:00", DEN)).toBe("Wed Nov 11 · 10:00 AM");
  });

  it("uses the event-local date when it differs from the UTC date (zone behind UTC)", () => {
    // 2026-11-12T03:00Z is still Wed evening in Denver.
    expect(dayTime("2026-11-12T03:00:00Z", DEN)).toBe("Wed Nov 11 · 8:00 PM");
  });

  it("uses the event-local date when it differs from the UTC date (zone ahead of UTC)", () => {
    // 2026-03-23T23:30Z is already Tue in Amsterdam (CET, +01:00).
    expect(dayTime("2026-03-23T23:30:00Z", AMS)).toBe("Tue Mar 24 · 12:30 AM");
  });

  it("rolls over to the next day exactly at local midnight", () => {
    expect(dayTime("2026-11-11T23:59:00-07:00", DEN)).toBe("Wed Nov 11 · 11:59 PM");
    expect(dayTime("2026-11-12T00:00:00-07:00", DEN)).toBe("Thu Nov 12 · 12:00 AM");
  });

  it("throws on empty input (current behaviour)", () => {
    expect(() => dayTime("", DEN)).toThrow();
  });
});

describe("fullWhen", () => {
  it("combines day, time range and zone abbreviation", () => {
    expect(fullWhen({ start: "2026-11-11T10:00:00-07:00", end: "2026-11-11T10:30:00-07:00" }, DEN)).toBe(
      "Wed Nov 11 · 10:00 AM – 10:30 AM MST",
    );
  });

  it("labels the day by the start, even when the session ends after midnight", () => {
    expect(fullWhen({ start: "2026-11-11T23:00:00-07:00", end: "2026-11-12T01:00:00-07:00" }, DEN)).toBe(
      "Wed Nov 11 · 11:00 PM – 1:00 AM MST",
    );
  });

  it("follows the DST change (MDT before, MST after 2026-11-01 02:00)", () => {
    // 07:00Z on Nov 1 is 1:00 AM MDT; 09:00Z is 2:00 AM MST.
    expect(fullWhen({ start: "2026-11-01T07:00:00Z", end: "2026-11-01T07:30:00Z" }, DEN)).toBe(
      "Sun Nov 1 · 1:00 AM – 1:30 AM MDT",
    );
    expect(fullWhen({ start: "2026-11-01T09:00:00Z", end: "2026-11-01T09:30:00Z" }, DEN)).toBe(
      "Sun Nov 1 · 2:00 AM – 2:30 AM MST",
    );
  });

  it("uses the venue date and zone for a zone ahead of UTC", () => {
    expect(fullWhen({ start: "2026-03-23T23:30:00Z", end: "2026-03-24T00:00:00Z" }, AMS)).toMatch(
      /^Tue Mar 24 · 12:30 AM – 1:00 AM (GMT\+1|CET)$/,
    );
  });

  it("throws on empty input (current behaviour)", () => {
    expect(() => fullWhen({ start: "", end: "" }, DEN)).toThrow();
  });
});

describe("speakerSummary", () => {
  it("returns an empty string when there are no speakers", () => {
    expect(speakerSummary(sess([]))).toBe("");
  });

  it("shows name and company for a single speaker", () => {
    expect(speakerSummary(sess([{ name: "Ada Lovelace", company: "Analytical" }]))).toBe("Ada Lovelace, Analytical");
  });

  it("omits a missing or empty company", () => {
    expect(speakerSummary(sess([{ name: "Ada Lovelace" }]))).toBe("Ada Lovelace");
    expect(speakerSummary(sess([{ name: "Ada Lovelace", company: "" }]))).toBe("Ada Lovelace");
  });

  it("appends +N for additional speakers", () => {
    const two = [{ name: "A", company: "X" }, { name: "B" }];
    expect(speakerSummary(sess(two))).toBe("A, X +1");
    expect(speakerSummary(sess([...two, { name: "C" }, { name: "D" }]))).toBe("A, X +3");
  });

  it("prefers the speakerLine override", () => {
    expect(speakerSummary(sess([{ name: "A" }, { name: "B" }], { speakerLine: "Panel of Maintainers" }))).toBe(
      "Panel of Maintainers",
    );
    expect(speakerSummary(sess([], { speakerLine: "TBA" }))).toBe("TBA");
  });

  it("ignores an empty speakerLine override", () => {
    expect(speakerSummary(sess([{ name: "A" }], { speakerLine: "" }))).toBe("A");
  });
});

describe("facetLookup", () => {
  const facets: FacetDef[] = [
    {
      key: "cat",
      label: "Category",
      values: [
        { name: "Security", slug: "security", color: "#c00" },
        { name: "Platform", slug: "platform" },
      ],
    },
    { key: "lvl", label: "Level", values: [{ name: "Advanced", slug: "advanced" }] },
  ];
  const f = facetLookup(facets);

  it("resolves value names", () => {
    expect(f.name("cat", "security")).toBe("Security");
    expect(f.name("lvl", "advanced")).toBe("Advanced");
  });

  it("falls back to the slug for unknown keys or values", () => {
    expect(f.name("cat", "nope")).toBe("nope");
    expect(f.name("nope", "security")).toBe("security");
    expect(f.name("cat", "")).toBe("");
  });

  it("resolves colours, undefined when absent or unknown", () => {
    expect(f.color("cat", "security")).toBe("#c00");
    expect(f.color("cat", "platform")).toBeUndefined();
    expect(f.color("cat", "nope")).toBeUndefined();
    expect(f.color("nope", "security")).toBeUndefined();
  });

  it("returns facet definitions by key", () => {
    expect(f.def("cat")).toBe(facets[0]);
    expect(f.def("lvl")?.label).toBe("Level");
    expect(f.def("nope")).toBeUndefined();
  });

  it("works with an empty facet list", () => {
    const e = facetLookup([]);
    expect(e.name("cat", "security")).toBe("security");
    expect(e.color("cat", "security")).toBeUndefined();
    expect(e.def("cat")).toBeUndefined();
  });
});

describe("chipStyle", () => {
  it("sets the --chip custom property", () => {
    expect(chipStyle("#c00")).toEqual({ "--chip": "#c00" });
  });

  it("returns undefined without a colour", () => {
    expect(chipStyle(undefined)).toBeUndefined();
    expect(chipStyle("")).toBeUndefined();
  });
});

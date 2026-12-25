import { describe, expect, it } from "vitest";
import { isSyntheticPoi, preschoolPois } from "./assembleConcierge";
import { liveCities } from "./cities";
import { loadPreschools, loadSchools } from "./staticData";

describe("made-up places", () => {
  it("recognises the seed scripts' rows and leaves real ones alone", () => {
    expect(isSyntheticPoi({ source: "synthetic-v1", gf_status: "dedicated" })).toBe(true);
    expect(isSyntheticPoi({ source: "osm" })).toBe(false);
    expect(isSyntheticPoi(null)).toBe(false);
  });
});

describe("Ministry of Education files", () => {
  const cities = liveCities().filter((c) => c.country !== "US");

  it.each(cities.map((c) => [c.id, c] as const))("%s has located schools and preschools near the city", (_id, city) => {
    const schools = loadSchools(city);
    const preschools = loadPreschools(city);
    expect(schools.length).toBeGreaterThan(5);
    expect(preschools.length).toBeGreaterThan(50);
    expect(new Set(schools.map((s) => s.semel)).size).toBe(schools.length);
    // Every point within ~15 km of the city centre: catches a bad grid conversion.
    for (const p of [...schools, ...preschools]) {
      expect(Math.abs((p.lon as number) - city.center[0])).toBeLessThan(0.16);
      expect(Math.abs((p.lat as number) - city.center[1])).toBeLessThan(0.14);
    }
  });
});

describe("preschoolPois", () => {
  it("folds kindergartens at one address into a single point", () => {
    const at = { kind: "gan" as const, lon: 35, lat: 31.9 };
    const out = preschoolPois([1, 2, 3, 4].map((n) => ({ ...at, semel: n, name: `גן ${n}` })));
    expect(out).toHaveLength(1);
    expect(out[0].name_he).toBe("גן 1, גן 2, גן 3 ועוד 1");
  });
});

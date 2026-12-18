import { describe, expect, it } from "vitest";
import {
  GeoImportRowError,
  buildGeoReferencePlan,
  limitAlternateNames,
  parseAdmin1Line,
  parseCities500Fields,
  parseCountryBoundary,
} from "./geoReferenceImport";

function city(overrides: string[] = []): string[] {
  const fields = [
    "5506956",
    "Las Vegas",
    "Las Vegas",
    "Las Vegas,Vegas,LV,Las Vegas",
    "36.17497",
    "-115.13722",
    "P",
    "PPL",
    "US",
    "",
    "NV",
    "",
    "",
    "",
    "641903",
    "",
    "",
    "America/Los_Angeles",
    "2026-01-01",
  ];
  overrides.forEach((value, index) => {
    fields[index] = value;
  });
  return fields;
}

describe("geo reference import planner", () => {
  it("keeps a populated place and caps alternate names", () => {
    const row = parseCities500Fields(city());
    expect(row.geonameId).toBe(5506956);
    expect(row.countryCode).toBe("US");
    expect(row.timezone).toBe("America/Los_Angeles");
    expect(row.longitude).toBeCloseTo(-115.13722);
    expect(row.alternateNames).toEqual(["Las Vegas", "Vegas", "LV"]);
  });

  it("rejects a non-place, a bad coordinate, and a bad timezone", () => {
    const notAPlace = city();
    notAPlace[6] = "H";
    const badLatitude = city();
    badLatitude[4] = "95";
    const badZone = city();
    badZone[17] = "NotAZone";
    expect(() => parseCities500Fields(notAPlace)).toThrow(GeoImportRowError);
    expect(() => parseCities500Fields(badLatitude)).toThrow(GeoImportRowError);
    expect(() => parseCities500Fields(badZone)).toThrow(/IANA timezone/);
  });

  it("parses an admin1 code and a multipolygon, and rejects a broken ring", () => {
    expect(parseAdmin1Line("US.NV\tNevada\tNevada\t5509151")).toMatchObject({
      countryCode: "US",
      admin1Code: "NV",
      name: "Nevada",
    });
    expect(
      parseCountryBoundary({
        isoA2: "us",
        name: "United States",
        wkt: "MULTIPOLYGON(((-1 -1,-1 1,1 1,1 -1,-1 -1)),((2 2,2 3,3 3,3 2,2 2)))",
      }).isoA2
    ).toBe("US");
    expect(() =>
      parseCountryBoundary({
        isoA2: "ET",
        name: "Ethiopia",
        wkt: "POLYGON((0 0,1 0,1 1)",
      })
    ).toThrow(GeoImportRowError);
  });

  it("is idempotent by geoname id and synthesizes a missing admin1 row", () => {
    const first = city();
    const later = city(["5506956", "Las Vegas"]);
    later[1] = "Las Vegas Updated";
    const addis = city([
      "344979",
      "Addis Ababa",
      "Addis Ababa",
      "",
      "9.02497",
      "38.74689",
      "P",
      "PPLA",
      "ET",
      "",
      "AA",
      "",
      "",
      "",
      "2757729",
      "",
      "",
      "Africa/Addis_Ababa",
      "2026-01-01",
    ]);
    const plan = buildGeoReferencePlan(
      [first, later, addis],
      ["US.NV\tNevada\tNevada\t1"]
    );
    expect(plan.duplicateCityIds).toEqual([5506956]);
    expect(plan.places).toHaveLength(2);
    expect(plan.places.find((place) => place.geonameId === 5506956)?.name).toBe(
      "Las Vegas Updated"
    );
    expect(plan.places.find((place) => place.geonameId === 5506956)?.admin1Name).toBe(
      "Nevada"
    );
    const addisRegion = plan.regions.find((region) => region.countryCode === "ET");
    expect(addisRegion).toMatchObject({ admin1Code: "AA", name: "AA" });
  });

  it("drops over-long and duplicate alternate names", () => {
    expect(limitAlternateNames("Alpha, alpha, " + "b".repeat(41) + ",Beta")).toEqual([
      "Alpha",
      "Beta",
    ]);
  });
});

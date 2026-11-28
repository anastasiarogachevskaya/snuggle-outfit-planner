// @ts-expect-error bun:test is provided by the bun test runner
import { describe, expect, it } from "bun:test";
import type { Recommendation, RecommendInput } from "../../recommend";
import { recommend } from "../../recommend";
import { normalizeOutingContext } from "../../outing-context";
import { toddlerRulesApply } from "../../feature-flags";
import type { GarmentDetails } from "../../garment-details";
import type { WardrobeSlug } from "../../wardrobe-catalog";
import {
  assessToddlerOutfit,
  EMPTY_TODDLER_OUTFIT,
  toddlerOutfitChoices,
  type ToddlerActualOutfit,
} from "../toddler-outfit-check";

const ALL = new Set<WardrobeSlug>([
  "long_sleeve_bodysuit",
  "short_sleeve_bodysuit",
  "long_sleeve_top",
  "romper",
  "pajamas",
  "pants",
  "shorts",
  "wool_leggings",
  "sweater",
  "fleece_overall",
  "winter_overall",
  "light_overall",
  "rain_overall",
  "waterproof_jacket",
  "rain_pants",
  "snow_pants",
  "jacket",
  "thin_hat",
  "warm_hat",
  "cotton_socks",
  "wool_socks",
  "mittens",
  "everyday_shoes",
  "rain_boots",
  "winter_boots",
  "footmuff",
  "rain_cover",
  "blanket",
]);

function makeRec(overrides: Partial<RecommendInput> = {}): Recommendation {
  const input: RecommendInput = {
    feelsLikeC: 12,
    tempPref: 3,
    situation: "walk",
    ageMonths: 24,
    owned: ALL,
    isRaining: true,
    outing: normalizeOutingContext({
      situation: "walk",
      transportMode: "none",
      movement: "walking",
      ground: "dry",
    }),
    ...overrides,
  };
  return recommend(input);
}

function actualFrom(rec: Recommendation): ToddlerActualOutfit {
  const actual: ToddlerActualOutfit = {
    ...EMPTY_TODDLER_OUTFIT,
    outer: rec.babyClothing
      .filter((layer) => layer.slot === "outer" && layer.slug !== "diaper_only")
      .map((layer) => layer.slug as WardrobeSlug),
    transportExtras: rec.transportExtras.map((item) => item.slug),
  };
  for (const layer of rec.babyClothing) {
    if (layer.slug === "diaper_only") continue;
    if (layer.slot === "base") {
      if (layer.slug === "romper" || layer.slug === "pajamas") actual.onePiece = layer.slug;
      else actual.base = layer.slug;
    } else if (layer.slot === "bottom") actual.bottom = layer.slug as WardrobeSlug;
    else if (layer.slot === "mid") actual.mid = layer.slug as WardrobeSlug;
  }
  for (const accessory of rec.accessories) {
    if (["thin_hat", "warm_hat", "sun_hat", "balaclava"].includes(accessory.slug))
      actual.hat = accessory.slug;
    else if (["cotton_socks", "wool_socks"].includes(accessory.slug)) actual.socks = accessory.slug;
    else if (accessory.slug === "mittens") actual.mittens = true;
  }
  if (rec.footwear?.selected) actual.footwear = rec.footwear.selected;
  return actual;
}

const details = (
  entries: [WardrobeSlug, Partial<GarmentDetails>][],
): ReadonlyMap<WardrobeSlug, Partial<GarmentDetails>> => new Map(entries);
const enabled = toddlerRulesApply(24);
const gatedIt = enabled ? it : it.skip;

describe("T24 role-aware toddler outfit checking", () => {
  gatedIt("keeps a recommended outfit's footwear, rain shell, socks and protection", () => {
    const garmentDetails = details([["rain_overall", { waterproof: "yes" }]]);
    const rec = makeRec({ garmentDetails });
    const assessment = assessToddlerOutfit(rec, actualFrom(rec), {
      owned: ALL,
      details: garmentDetails,
      ageMonths: 24,
    })!;
    expect(assessment.actualSlugs.filter((slug) => slug === "rain_overall")).toHaveLength(1);
    expect(assessment.actualSlugs).toContain("everyday_shoes");
    expect(assessment.actualSlugs).toContain("cotton_socks");
    expect(assessment.coverageGaps).toEqual([]);
    expect(assessment.rain?.gaps).toEqual([]);
    expect(assessment.warmth.unassessedRain).toEqual(["rain_overall"]);
    expect(assessment.warmth.verdict).toBe("just_right");
    expect(assessment.limitations.join(" ")).toContain("Footwear warmth");
  });

  gatedIt("keeps rain pants separate from everyday trousers and one-piece garments once", () => {
    const garmentDetails = details([
      ["waterproof_jacket", { waterproof: "yes" }],
      ["rain_pants", { waterproof: "yes" }],
    ]);
    const wardrobe = new Set(ALL);
    wardrobe.delete("rain_overall");
    const rec = makeRec({ owned: wardrobe, garmentDetails });
    const actual = actualFrom(rec);
    expect(actual.bottom).toBe("pants");
    expect(actual.outer).toEqual(expect.arrayContaining(["waterproof_jacket", "rain_pants"]));
    const assessment = assessToddlerOutfit(rec, actual, {
      owned: wardrobe,
      details: garmentDetails,
      ageMonths: 24,
    })!;
    expect(assessment.actualSlugs.filter((slug) => slug === "rain_pants")).toHaveLength(1);
    expect(assessment.actualSlugs).toContain("pants");
    expect(assessment.coverageGaps).toEqual([]);
    const choices = toddlerOutfitChoices({
      owned: wardrobe,
      details: garmentDetails,
      ageMonths: 24,
    });
    expect(choices.bottom).toContain("pants");
    expect(choices.bottom).not.toContain("rain_pants");
    expect(choices.outer).toContain("rain_pants");
  });

  gatedIt("lets one romper satisfy everyday upper- and lower-body coverage once", () => {
    const rec = makeRec({ feelsLikeC: 22, isRaining: false });
    const actual = actualFrom(rec);
    expect(actual.onePiece).toBe("romper");
    const assessment = assessToddlerOutfit(rec, actual, { owned: ALL, ageMonths: 24 })!;
    expect(assessment.actualSlugs.filter((slug) => slug === "romper")).toHaveLength(1);
    expect(assessment.coverageGaps.filter((gap) => gap.role === "everyday")).toEqual([]);
  });

  gatedIt("respects thermal-only wool leggings without adding thermal controls", () => {
    const garmentDetails = details([["wool_leggings", { leggings_use: "thermal_base" }]]);
    const choices = toddlerOutfitChoices({ owned: ALL, details: garmentDetails, ageMonths: 24 });
    expect(choices.bottom).not.toContain("wool_leggings");
    expect(choices.bottom).toContain("pants");
    expect((Object.values(choices) as WardrobeSlug[][]).flat()).not.toContain("thermal_bottom");

    const rec = makeRec({ isRaining: false, garmentDetails });
    const actual = { ...actualFrom(rec), bottom: "wool_leggings" as const };
    const assessment = assessToddlerOutfit(rec, actual, {
      owned: ALL,
      details: garmentDetails,
      ageMonths: 24,
    })!;
    expect(
      assessment.coverageGaps.some((gap) => gap.role === "everyday" && gap.area === "lower_body"),
    ).toBe(true);
  });

  gatedIt("keeps missing footwear unresolved even when clothing warmth is assessed", () => {
    const rec = makeRec({ isRaining: false });
    const actual = { ...actualFrom(rec), footwear: "none" as const };
    const assessment = assessToddlerOutfit(rec, actual, { owned: ALL, ageMonths: 24 })!;
    expect(assessment.footwear?.selected).toBeNull();
    expect(assessment.footwear?.gaps[0]).toMatchObject({ kind: "missing_footwear" });
    expect(assessment.limitations.join(" ")).toContain("Footwear warmth");
  });

  gatedIt("preserves unknown and known-no waterproofing for clothing and footwear", () => {
    const wet = normalizeOutingContext({
      situation: "walk",
      transportMode: "none",
      movement: "walking",
      ground: "wet",
    });
    for (const answer of ["unknown", "no"] as const) {
      const garmentDetails = details([
        ["rain_overall", { waterproof: answer }],
        ["rain_boots", { waterproof: answer }],
      ]);
      const wardrobe = new Set(ALL);
      for (const slug of [
        "light_overall",
        "waterproof_jacket",
        "rain_pants",
        "snow_pants",
      ] as const)
        wardrobe.delete(slug);
      if (answer === "no") {
        wardrobe.delete("everyday_shoes");
        wardrobe.delete("winter_boots");
      }
      const rec = makeRec({ owned: wardrobe, outing: wet, garmentDetails });
      const assessment = assessToddlerOutfit(rec, actualFrom(rec), {
        owned: wardrobe,
        details: garmentDetails,
        ageMonths: 24,
      })!;
      const status = answer === "no" ? "unmet" : "unconfirmed";
      expect(assessment.rain?.areas.every((area) => area.status === status)).toBe(true);
      expect(assessment.footwear?.waterproof).toBe(status);
      expect(assessment.rain?.gaps.length).toBeGreaterThan(0);
      expect(assessment.footwear?.gaps.length).toBe(1);
    }
  });

  gatedIt("flags unsupported rain-shell stacking over warm outerwear", () => {
    const garmentDetails = details([["rain_overall", { waterproof: "yes" }]]);
    const rec = makeRec({ feelsLikeC: 2, garmentDetails });
    const actual = actualFrom(rec);
    expect(actual.outer).toContain("winter_overall");
    actual.outer = [...actual.outer, "rain_overall"];
    const assessment = assessToddlerOutfit(rec, actual, {
      owned: ALL,
      details: garmentDetails,
      ageMonths: 24,
    })!;
    expect(assessment.rain?.unsupported).toContainEqual({
      shell: "rain_overall",
      warmLayer: "winter_overall",
      areas: ["upper_body", "lower_body"],
    });
    expect(assessment.warmth.unassessedRain).toContain("rain_overall");
  });

  gatedIt("never treats unavailable input as usable owned choices or coverage", () => {
    const wardrobe = new Set(ALL);
    wardrobe.delete("rain_overall");
    wardrobe.delete("everyday_shoes");
    wardrobe.delete("rain_boots");
    wardrobe.delete("winter_boots");
    for (const slug of ["light_overall", "waterproof_jacket", "rain_pants", "snow_pants"] as const)
      wardrobe.delete(slug);
    const setAside = new Map<WardrobeSlug, "outgrown" | "temporarily_unavailable">([
      ["rain_overall", "outgrown"],
      ["everyday_shoes", "temporarily_unavailable"],
    ]);
    const rec = makeRec({ owned: wardrobe, setAside });
    const actual = {
      ...actualFrom(rec),
      outer: [...actualFrom(rec).outer, "rain_overall" as const],
    };
    const assessment = assessToddlerOutfit(rec, actual, {
      owned: wardrobe,
      setAside,
      ageMonths: 24,
    })!;
    expect(assessment.actualSlugs).not.toContain("rain_overall");
    expect(assessment.actualSlugs).not.toContain("everyday_shoes");
    expect(assessment.footwear?.selected).toBeNull();
    const choices = toddlerOutfitChoices({ owned: wardrobe, ageMonths: 24 });
    expect(choices.outer).not.toContain("rain_overall");
    expect(choices.footwear).toEqual([]);
    expect(assessment.referenceMissing.some((garment) => garment.setAside === "outgrown")).toBe(
      true,
    );
  });

  gatedIt("keeps transport separate and never adds packed clothing to worn warmth", () => {
    const rec = makeRec({
      feelsLikeC: 2,
      isRaining: false,
      outing: normalizeOutingContext({
        situation: "walk",
        transportMode: "sitting-stroller",
        movement: "mixed",
        ground: "dry",
      }),
      transportMode: "sitting-stroller",
    });
    const actual = actualFrom(rec);
    const before = assessToddlerOutfit(rec, actual, { owned: ALL, ageMonths: 24 })!;
    const packedRec: Recommendation = {
      ...rec,
      outingPreparation: {
        departureAt: null,
        returnAt: null,
        coverage: "complete",
        evaluated: [],
        changes: [],
        packing: [
          {
            slug: "winter_overall",
            label: "Winter overall",
            category: "clothing",
            availability: "available",
            protection: null,
            reasons: ["colder"],
            periods: [],
          },
        ],
        protection: [],
        spareSuggestion: null,
        notes: [],
      },
    };
    const after = assessToddlerOutfit(packedRec, actual, { owned: ALL, ageMonths: 24 })!;
    expect(after.warmth.actualClo).toBe(before.warmth.actualClo);
    expect(after.actualSlugs).toEqual(before.actualSlugs);
    expect(after.limitations.join(" ")).toContain("packed clothing adds no worn warmth");
    expect(after.limitations.join(" ")).toContain("while riding");
  });
});

describe("T24 gates", () => {
  it("preserves infant, unknown-age and switch-off behavior", () => {
    const rec = makeRec();
    const actual = actualFrom(rec);
    for (const ageMonths of [8, null, 36])
      expect(assessToddlerOutfit(rec, actual, { owned: ALL, ageMonths }, true)).toBeNull();
    expect(assessToddlerOutfit(rec, actual, { owned: ALL, ageMonths: 24 }, false)).toBeNull();
  });
});

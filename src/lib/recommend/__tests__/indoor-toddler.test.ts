// @ts-expect-error bun:test is provided by the bun test runner
import { describe, expect, it } from "bun:test";
import { recommend, type RecommendInput } from "../../recommend";
import { toddlerSupportEnabled } from "../../feature-flags";
import type { ChildPreferences } from "../../child-preferences";
import { resolveEligibleWardrobe } from "../../wardrobe-eligibility";
import type { WardrobeSlug } from "../../wardrobe-catalog";

const own = (...slugs: WardrobeSlug[]) => new Set<WardrobeSlug>(slugs);
const toddlerIt = toddlerSupportEnabled() ? it : it.skip;

function indoor(
  roomTempC: number,
  owned: Set<WardrobeSlug>,
  childPreferences: Partial<ChildPreferences>,
  ageMonths: number | null = 20,
) {
  return recommend({
    feelsLikeC: 20,
    tempPref: 3,
    situation: "home",
    homeActivity: "playing",
    roomTempC,
    ageMonths,
    owned,
    childPreferences,
  });
}

function slugs(rec: ReturnType<typeof recommend>) {
  return rec.babyClothing.map((layer) => layer.slug);
}

const STYLES: ChildPreferences["clothing_style"][] = ["bodysuits", "tops", "both"];
const LIGHT_WARDROBE = own("short_sleeve_bodysuit", "short_sleeve_top", "shorts");

describe("T21 indoor toddler nappy use", () => {
  toddlerIt("Yes keeps diaper only at the existing very-warm-room threshold for every style", () => {
    for (const clothing_style of STYLES) {
      const rec = indoor(28, LIGHT_WARDROBE, { clothing_style, nappy_use: "yes" });
      expect(slugs(rec)).toEqual(["diaper_only"]);
      expect(rec.missing).toEqual([]);
      expect(rec.safetyAdvice.join(" ")).toContain("only a diaper");
    }
  });

  toddlerIt("No and Not sure use a complete lightweight outfit for every style", () => {
    for (const nappy_use of ["no", "unknown"] as const)
      for (const clothing_style of STYLES) {
        const rec = indoor(28, LIGHT_WARDROBE, { clothing_style, nappy_use });
        expect(slugs(rec)).not.toContain("diaper_only");
        expect(slugs(rec)).toContain("shorts");
        expect(slugs(rec)).toContain(
          clothing_style === "tops" ? "short_sleeve_top" : "short_sleeve_bodysuit",
        );
        expect(rec.missing).toEqual([]);
        expect(rec.safetyAdvice.join(" ")).not.toContain("only a diaper");
      }
  });

  toddlerIt("easy toilet access favors a top without changing the nappy answer", () => {
    const rec = indoor(28, LIGHT_WARDROBE, {
      clothing_style: "both",
      nappy_use: "no",
      easy_toilet_access: true,
    });
    expect(slugs(rec)).toEqual(["short_sleeve_top", "shorts"]);
  });

  toddlerIt("preserves the warm-room top-plus-shorts alternative", () => {
    const rec = indoor(27, LIGHT_WARDROBE, { clothing_style: "tops", nappy_use: "unknown" });
    expect(slugs(rec)).toEqual(["short_sleeve_top", "shorts"]);
    expect(rec.missing).toEqual([]);
  });

  toddlerIt("a complete one-piece beats separates with missing bottoms and gets no duplicate", () => {
    for (const clothing_style of STYLES) {
      const rec = indoor(29, own("romper", "short_sleeve_top"), {
        clothing_style,
        nappy_use: "no",
        easy_toilet_access: true,
      });
      expect(slugs(rec)).toEqual(["romper"]);
      expect(rec.missing).toEqual([]);
    }
  });

  toddlerIt("genuinely missing lightweight garments stay visible without sample fallbacks", () => {
    const topOnly = indoor(28, own("short_sleeve_top"), {
      clothing_style: "tops",
      nappy_use: "unknown",
    });
    expect(slugs(topOnly)).toEqual(["short_sleeve_top", "shorts"]);
    expect(topOnly.missing).toEqual(["shorts"]);

    const empty = indoor(28, own(), { clothing_style: "bodysuits", nappy_use: "no" });
    expect(slugs(empty)).toEqual(["short_sleeve_bodysuit", "shorts"]);
    expect(empty.missing).toEqual(["short_sleeve_bodysuit", "shorts"]);
  });

  toddlerIt("unavailable owned clothing is never used to complete the outfit", () => {
    for (const availability of ["outgrown", "temporarily_unavailable"] as const) {
      const wardrobe = resolveEligibleWardrobe(
        [
          { slug: "short_sleeve_top", owned: true, availability },
          { slug: "short_sleeve_bodysuit", owned: true },
          { slug: "shorts", owned: true },
        ],
        { availabilityFilter: true },
      );
      const rec = indoor(28, wardrobe.eligible, {
        clothing_style: "tops",
        nappy_use: "no",
      });
      expect(slugs(rec)).toEqual(["short_sleeve_bodysuit", "shorts"]);
      expect(rec.missing).toEqual([]);
    }
  });

  toddlerIt("thermal-only wool leggings never become everyday indoor bottoms", () => {
    const wardrobe = resolveEligibleWardrobe(
      [
        { slug: "long_sleeve_bodysuit", owned: true },
        { slug: "wool_leggings", owned: true, leggings_use: "thermal_base" },
        { slug: "pants", owned: true },
        { slug: "sweater", owned: true },
      ],
      { availabilityFilter: true },
    );
    const rec = recommend({
      feelsLikeC: 20,
      tempPref: 3,
      situation: "home",
      homeActivity: "playing",
      roomTempC: 17,
      ageMonths: 20,
      owned: wardrobe.eligible,
      garmentDetails: wardrobe.details,
      childPreferences: { nappy_use: "no" },
    });
    expect(slugs(rec)).toContain("pants");
    expect(slugs(rec)).not.toContain("wool_leggings");
    expect(rec.babyClothing.some((layer) => layer.slot === "thermal")).toBe(false);
  });
});

describe("T21 boundaries and compatibility", () => {
  it("sleep, outdoor and car recommendations do not read nappy use", () => {
    const owned = own(
      "short_sleeve_bodysuit",
      "long_sleeve_bodysuit",
      "pants",
      "pajamas",
      "fleece_overall",
      "winter_overall",
      "warm_hat",
      "wool_socks",
      "mittens",
    );
    const cases: Partial<RecommendInput>[] = [
      { situation: "home", homeActivity: "sleeping", roomTempC: 29 },
      { situation: "walk", transportMode: "sitting-stroller", feelsLikeC: 5 },
      { situation: "car", feelsLikeC: 5 },
    ];
    for (const extra of cases) {
      const base: RecommendInput = {
        feelsLikeC: 5,
        tempPref: 3,
        situation: "home",
        ageMonths: 20,
        owned,
        ...extra,
      };
      const yes = recommend({ ...base, childPreferences: { nappy_use: "yes" } });
      for (const nappy_use of ["no", "unknown"] as const)
        expect(recommend({ ...base, childPreferences: { nappy_use } })).toEqual(yes);
    }
  });

  it("infants, unknown ages and out-of-range ages keep the legacy diaper-only branch", () => {
    for (const ageMonths of [8, 11, 36, null]) {
      const rec = indoor(29, LIGHT_WARDROBE, { clothing_style: "tops", nappy_use: "no" }, ageMonths);
      expect(slugs(rec)).toEqual(["diaper_only"]);
    }
    if (!toddlerSupportEnabled()) {
      expect(slugs(indoor(29, LIGHT_WARDROBE, { nappy_use: "no" }, 20))).toEqual(["diaper_only"]);
    }
  });

  toddlerIt("both toddler age boundaries use the indoor rule", () => {
    for (const ageMonths of [12, 35]) {
      const rec = indoor(28, LIGHT_WARDROBE, { clothing_style: "tops", nappy_use: "no" }, ageMonths);
      expect(slugs(rec)).toEqual(["short_sleeve_top", "shorts"]);
    }
  });

  toddlerIt("recommendation never modifies preferences, wardrobe or garment details", () => {
    const preferences = Object.freeze({
      clothing_style: "tops" as const,
      nappy_use: "no" as const,
      easy_toilet_access: true,
    });
    const owned = own("short_sleeve_top", "shorts");
    const before = [...owned];
    const rec = indoor(28, owned, preferences);
    expect(slugs(rec)).toEqual(["short_sleeve_top", "shorts"]);
    expect(preferences).toEqual({
      clothing_style: "tops",
      nappy_use: "no",
      easy_toilet_access: true,
    });
    expect([...owned]).toEqual(before);
  });
});

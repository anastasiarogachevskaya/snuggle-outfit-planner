// @ts-expect-error bun:test is provided by the bun test runner
import { describe, expect, it } from "bun:test";
import { recommend, type RecommendInput } from "../../recommend";
import { toddlerSupportEnabled } from "../../feature-flags";
import type { ChildPreferences } from "../../child-preferences";
import type { GarmentDetails } from "../../garment-details";
import { createGuestProfile, withGuestGarmentDetails } from "../../guest-profile";
import {
  guestWardrobeRows,
  missingItemNote,
  resolveEligibleWardrobe,
  type WardrobeItemRow,
} from "../../wardrobe-eligibility";
import type { WardrobeSlug } from "../../wardrobe-catalog";

const own = (...slugs: WardrobeSlug[]) => new Set<WardrobeSlug>(slugs);
const toddlerIt = toddlerSupportEnabled() ? it : it.skip;
const SHAPES: GarmentDetails["sleepwear_shape"][] = ["unknown", "one_piece", "two_piece"];
const FEET: GarmentDetails["foot_coverage"][] = ["unknown", "footed", "footless"];

function toddlerSleep(
  owned: Set<WardrobeSlug>,
  footCoverage?: GarmentDetails["foot_coverage"],
  roomTempC = 16,
  ageMonths: number | null = 20,
  childPreferences?: Partial<ChildPreferences>,
) {
  return recommend({
    feelsLikeC: 20,
    tempPref: 3,
    situation: "home",
    homeActivity: "sleeping",
    roomTempC,
    ageMonths,
    owned,
    ...(footCoverage
      ? { garmentDetails: new Map([["pajamas", { foot_coverage: footCoverage }]]) }
      : {}),
    ...(childPreferences ? { childPreferences } : {}),
  });
}

function clothing(rec: ReturnType<typeof recommend>) {
  return rec.babyClothing.map((layer) => layer.slug);
}

describe("T22 toddler pajama shape and foot coverage", () => {
  toddlerIt("covers every shape and foot answer without duplicating pajamas or adding bottoms", () => {
    for (const sleepwear_shape of SHAPES)
      for (const foot_coverage of FEET) {
        const owned = own("pajamas", "long_sleeve_top", "pants", "cotton_socks", "wool_socks");
        const rec = recommend({
          feelsLikeC: 20,
          tempPref: 3,
          situation: "home",
          homeActivity: "sleeping",
          roomTempC: 16,
          ageMonths: 20,
          owned,
          garmentDetails: new Map([["pajamas", { sleepwear_shape, foot_coverage }]]),
          childPreferences: { clothing_style: "tops", easy_toilet_access: true },
        });
        expect(clothing(rec)).toEqual(["pajamas"]);
        expect(rec.babyClothing.filter((layer) => layer.slug === "pajamas")).toHaveLength(1);
        expect(rec.babyClothing.some((layer) => layer.slot === "bottom")).toBe(false);
        expect(rec.accessories.map((item) => item.slug)).toEqual(
          foot_coverage === "footed" ? [] : ["cotton_socks"],
        );
        expect(rec.sleepAccessories).toEqual([]);
        expect(rec.missingHelpfulItems.map((item) => item.slug)).toEqual(["sleep_sack_25"]);
        if (foot_coverage === "unknown") {
          expect(rec.babyClothing[0]?.label).not.toMatch(/footed|footless/i);
        }
      }
  });

  toddlerIt("does not let footed pajamas suppress socks when those pajamas are not worn", () => {
    const owned = own("short_sleeve_bodysuit", "pajamas", "cotton_socks");
    const rec = toddlerSleep(owned, "footed", 28);
    expect(clothing(rec)).toEqual(["diaper_only"]);
    expect(rec.accessories).toEqual([]);
    // The existing warm-room rule already asks for no socks; foot coverage
    // neither changes that rule nor adds a coverage claim to the outfit.
    expect(rec.babyClothing.some((layer) => layer.slug === "pajamas")).toBe(false);
  });

  toddlerIt("keeps sleep sacks after birthdays and never selects a toddler swaddle", () => {
    for (const ageMonths of [12, 35]) {
      const rec = toddlerSleep(own("pajamas", "sleep_sack_10", "swaddle"), "footless", 21, ageMonths);
      expect(clothing(rec)).toEqual(["pajamas"]);
      expect(rec.sleepAccessories.map((item) => item.slug)).toEqual(["sleep_sack_10"]);
      expect(rec.missingHelpfulItems).toEqual([]);
      expect([...rec.babyClothing, ...rec.sleepAccessories].some((item) => item.slug === "swaddle")).toBe(false);
    }
  });

  toddlerIt("clothing style and toilet access never replace pajamas with daytime separates", () => {
    const owned = own("pajamas", "sleep_sack_10", "long_sleeve_top", "pants");
    const baseline = toddlerSleep(owned, "unknown", 21);
    for (const clothing_style of ["bodysuits", "tops", "both"] as const)
      for (const easy_toilet_access of [false, true]) {
        const rec = toddlerSleep(owned, "unknown", 21, 20, {
          clothing_style,
          easy_toilet_access,
          nappy_use: "no",
        });
        expect(rec).toEqual(baseline);
        expect(clothing(rec)).toEqual(["pajamas"]);
      }
  });

  toddlerIt("shape and generic insulation never change the existing TOG choice", () => {
    const owned = own("pajamas", "sleep_sack_10", "sleep_sack_25");
    const baseline = toddlerSleep(owned, "footless", 21);
    for (const sleepwear_shape of SHAPES) {
      const rec = recommend({
        feelsLikeC: 20,
        tempPref: 3,
        situation: "home",
        homeActivity: "sleeping",
        roomTempC: 21,
        ageMonths: 20,
        owned,
        garmentDetails: new Map([
          ["pajamas", { sleepwear_shape, foot_coverage: "footless", insulation: "insulated" }],
        ]),
      });
      expect(rec.sleepAccessories).toEqual(baseline.sleepAccessories);
      expect(rec.reason).toBe(baseline.reason);
      expect(rec.effectiveTempC).toBe(baseline.effectiveTempC);
    }
  });

  toddlerIt("footless and unknown coverage add no socks outside the existing cold-room rule", () => {
    for (const footCoverage of ["unknown", "footless"] as const) {
      const rec = toddlerSleep(own("pajamas", "sleep_sack_10", "cotton_socks"), footCoverage, 21);
      expect(rec.sleepAccessories.map((item) => item.slug)).toEqual(["sleep_sack_10"]);
      expect(rec.accessories).toEqual([]);
    }
  });

  toddlerIt("an unavailable toddler sleep sack is set aside and returns when restored", () => {
    for (const availability of ["outgrown", "temporarily_unavailable"] as const) {
      const rows: WardrobeItemRow[] = [
        { slug: "pajamas", owned: true },
        { slug: "sleep_sack_10", owned: true },
        { slug: "sleep_sack_25", owned: true, availability },
      ];
      const wardrobe = resolveEligibleWardrobe(rows, { availabilityFilter: true });
      const rec = recommend({
        feelsLikeC: 20,
        tempPref: 3,
        situation: "home",
        homeActivity: "sleeping",
        roomTempC: 18,
        ageMonths: 20,
        owned: wardrobe.eligible,
        setAside: wardrobe.setAside,
        garmentDetails: wardrobe.details,
      });
      expect(rec.sleepAccessories.map((item) => item.slug)).toEqual(["sleep_sack_10"]);
      expect(rec.missingHelpfulItems.map((item) => item.slug)).toEqual(["sleep_sack_25"]);
      expect(missingItemNote("sleep_sack_25", wardrobe.setAside)).toBe(
        availability === "outgrown"
          ? "Marked outgrown in your wardrobe"
          : "Marked unavailable in your wardrobe",
      );

      const restored = resolveEligibleWardrobe(
        rows.map((row) => (row.slug === "sleep_sack_25" ? { ...row, availability: "available" } : row)),
        { availabilityFilter: true },
      );
      const after = recommend({
        feelsLikeC: 20,
        tempPref: 3,
        situation: "home",
        homeActivity: "sleeping",
        roomTempC: 18,
        ageMonths: 20,
        owned: restored.eligible,
        garmentDetails: restored.details,
      });
      expect(after.sleepAccessories.map((item) => item.slug)).toEqual(["sleep_sack_25"]);
      expect(after.missingHelpfulItems).toEqual([]);
    }
  });
});

describe("T22 eligible sleepwear and preserved records", () => {
  toddlerIt("set-aside pajamas keep their reason and cannot suppress socks", () => {
    for (const availability of ["outgrown", "temporarily_unavailable"] as const) {
      const rows: WardrobeItemRow[] = [
        { slug: "pajamas", owned: true, availability, foot_coverage: "footed" },
        { slug: "sleep_sack_10", owned: true },
        { slug: "cotton_socks", owned: true },
      ];
      const before = rows.map((row) => ({ ...row }));
      const wardrobe = resolveEligibleWardrobe(rows, { availabilityFilter: true });
      const rec = recommend({
        feelsLikeC: 20,
        tempPref: 3,
        situation: "home",
        homeActivity: "sleeping",
        roomTempC: 16,
        ageMonths: 20,
        owned: wardrobe.eligible,
        setAside: wardrobe.setAside,
        garmentDetails: wardrobe.details,
      });
      expect(clothing(rec)).toEqual(["pajamas"]);
      expect(rec.missing).toContain("pajamas");
      expect(missingItemNote("pajamas", wardrobe.setAside)).toBe(
        availability === "outgrown"
          ? "Marked outgrown in your wardrobe"
          : "Marked unavailable in your wardrobe",
      );
      expect(rec.accessories.map((item) => item.slug)).toEqual(["cotton_socks"]);
      expect(rows).toEqual(before);
    }
  });

  toddlerIt("unticking and re-adding pajamas preserves both saved answers and restores coverage", () => {
    let profile = withGuestGarmentDetails(createGuestProfile("1y+"), "pajamas", {
      sleepwear_shape: "two_piece",
      foot_coverage: "footed",
    });
    profile = { ...profile, wardrobe: ["pajamas", "sleep_sack_10", "cotton_socks"] };
    const removed = { ...profile, wardrobe: profile.wardrobe.filter((slug) => slug !== "pajamas") };
    const removedWardrobe = resolveEligibleWardrobe(guestWardrobeRows(removed), {
      availabilityFilter: true,
    });
    const missing = recommend({
      feelsLikeC: 20,
      tempPref: 3,
      situation: "home",
      homeActivity: "sleeping",
      roomTempC: 16,
      ageMonths: 20,
      owned: removedWardrobe.eligible,
      garmentDetails: removedWardrobe.details,
    });
    expect(missing.missing).toContain("pajamas");
    expect(missing.accessories.map((item) => item.slug)).toEqual(["cotton_socks"]);
    expect(removed.wardrobeDetails?.pajamas).toEqual({
      sleepwear_shape: "two_piece",
      foot_coverage: "footed",
    });

    const restored = { ...removed, wardrobe: [...removed.wardrobe, "pajamas" as const] };
    const restoredWardrobe = resolveEligibleWardrobe(guestWardrobeRows(restored), {
      availabilityFilter: true,
    });
    const rec = recommend({
      feelsLikeC: 20,
      tempPref: 3,
      situation: "home",
      homeActivity: "sleeping",
      roomTempC: 16,
      ageMonths: 20,
      owned: restoredWardrobe.eligible,
      garmentDetails: restoredWardrobe.details,
    });
    expect(clothing(rec)).toEqual(["pajamas"]);
    expect(rec.missing).not.toContain("pajamas");
    expect(rec.accessories).toEqual([]);
    expect(restored.wardrobeDetails?.pajamas).toEqual({
      sleepwear_shape: "two_piece",
      foot_coverage: "footed",
    });
  });
});

describe("T22 rollout and legacy compatibility", () => {
  it("infant, unknown-age and out-of-range sleep outputs ignore pajama details", () => {
    for (const ageMonths of [8, 11, 36, null]) {
      const rec = toddlerSleep(own("pajamas", "cotton_socks"), "footed", 16, ageMonths);
      expect(clothing(rec)).toEqual(["pajamas"]);
      expect(rec.accessories.map((item) => item.slug)).toEqual(["cotton_socks"]);
    }
    if (!toddlerSupportEnabled()) {
      const rec = toddlerSleep(own("pajamas", "cotton_socks"), "footed", 16, 20);
      expect(rec.accessories.map((item) => item.slug)).toEqual(["cotton_socks"]);
    }
  });

  it("awake, outdoor and car outputs do not read pajama shape or foot coverage", () => {
    const owned = own("pajamas", "long_sleeve_bodysuit", "pants", "winter_overall", "warm_hat", "wool_socks", "mittens");
    const cases: Partial<RecommendInput>[] = [
      { situation: "home", homeActivity: "playing", roomTempC: 21 },
      { situation: "walk", transportMode: "pram", feelsLikeC: -5 },
      { situation: "car", feelsLikeC: -5 },
    ];
    for (const extra of cases) {
      const input: RecommendInput = {
        feelsLikeC: -5,
        tempPref: 3,
        situation: "home",
        ageMonths: 20,
        owned,
        ...extra,
      };
      const baseline = recommend(input);
      const withDetails = recommend({
        ...input,
        garmentDetails: new Map([
          ["pajamas", { sleepwear_shape: "two_piece", foot_coverage: "footed" }],
        ]),
      });
      expect(withDetails).toEqual(baseline);
    }
  });
});

// @ts-expect-error bun:test is provided by the bun test runner
import { describe, expect, it } from "bun:test";
import {
  FOOTWEAR_NOT_JUDGED,
  footwearWarmthText,
  selectWalkingFootwear,
  walkingFootwearApplies,
  WALKING_FOOTWEAR_SLUGS,
} from "../footwear";
import { recommend, type RecommendInput } from "../../recommend";
import { toddlerSupportEnabled } from "../../feature-flags";
import {
  normalizeOutingContext,
  outingEngineFields,
  type OutingInput,
} from "../../outing-context";
import { protectionNeeds } from "../outfit-result-view";
import { clothingNeedsFromRecommendation, withClothingNeeds } from "../../clothing-needs";
import type { GarmentDetails } from "../../garment-details";
import { resolveEligibleWardrobe, type WardrobeItemRow } from "../../wardrobe-eligibility";
import type { WardrobeSlug } from "../../wardrobe-catalog";

const own = (...s: WardrobeSlug[]) => new Set<WardrobeSlug>(s);
const wp = (entries: [WardrobeSlug, GarmentDetails["waterproof"]][]) =>
  new Map<WardrobeSlug, Partial<GarmentDetails>>(entries.map(([s, w]) => [s, { waterproof: w }]));
const outing = (o: Omit<OutingInput, "situation">) =>
  normalizeOutingContext({ situation: "walk", ...o });
const FOOT = new Set<string>(WALKING_FOOTWEAR_SLUGS);
const footwearIn = (slugs: string[]) => slugs.filter((s) => FOOT.has(s) || s === "booties");

describe("when the walking-footwear path applies (gate on)", () => {
  const at = (o: Omit<OutingInput, "situation">, ageMonths: number | null = 20) =>
    walkingFootwearApplies({ situation: "walk", ageMonths, outing: outing(o) }, true);

  it("gentle walking, active play and mixed movement apply", () => {
    expect(at({ movement: "walking", transportMode: "none" })).toBe("walking");
    expect(at({ movement: "active" })).toBe("active");
    expect(at({ movement: "mixed" })).toBe("mixed");
  });

  it("mixed movement with a stroller or carrier still needs walking footwear", () => {
    expect(at({ movement: "mixed", transportMode: "sitting-stroller" })).toBe("mixed");
    expect(at({ movement: "mixed", transportMode: "carrier" })).toBe("mixed");
  });

  it("seated, unknown movement and no-transport-only walks never apply", () => {
    expect(at({ movement: "seated" })).toBeNull();
    expect(at({})).toBeNull();
    // "No transport" is not walking.
    expect(at({ transportMode: "none" })).toBeNull();
    // A seat without a stated movement keeps its seated meaning.
    expect(at({ transportMode: "pram" })).toBeNull();
  });

  it("is never inferred from age: infants, 36+ months and unknown age don't apply", () => {
    expect(at({ movement: "walking" }, 8)).toBeNull();
    expect(at({ movement: "walking" }, 36)).toBeNull();
    expect(at({ movement: "walking" }, null)).toBeNull();
    expect(at({ movement: "walking" }, 12)).toBe("walking");
    expect(at({ movement: "walking" }, 35)).toBe("walking");
  });

  it("home and car never apply, and the switch off never applies", () => {
    const o = outing({ movement: "walking" });
    expect(walkingFootwearApplies({ situation: "home", ageMonths: 20, outing: o }, true)).toBeNull();
    expect(walkingFootwearApplies({ situation: "car", ageMonths: 20, outing: o }, true)).toBeNull();
    expect(walkingFootwearApplies({ situation: "walk", ageMonths: 20, outing: o }, false)).toBeNull();
  });
});

describe("selection by ground", () => {
  const all = own("everyday_shoes", "rain_boots", "winter_boots");

  it("dry ground: walking shoes, waterproofing not assessed", () => {
    const f = selectWalkingFootwear({ movement: "walking", ground: "dry", owned: all });
    expect(f.selected).toBe("everyday_shoes");
    expect(f.waterproofRequired).toBe(false);
    expect(f.waterproof).toBe("not_assessed");
    expect(f.notes).toEqual([]);
  });

  it("unknown ground: walking shoes, and says waterproofing wasn't considered", () => {
    const f = selectWalkingFootwear({ movement: "active", owned: all });
    expect(f.ground).toBe("unknown");
    expect(f.selected).toBe("everyday_shoes");
    expect(f.waterproof).toBe("not_assessed");
    expect(f.notes.join(" ")).toContain("waterproofing wasn't considered");
  });

  it("wet ground: rain boots by type, but never claimed waterproof unless stated", () => {
    const f = selectWalkingFootwear({ movement: "walking", ground: "wet", owned: all });
    expect(f.selected).toBe("rain_boots");
    expect(f.protection?.waterproof).toBe("unknown");
    expect(f.waterproof).toBe("unconfirmed");
    expect(f.notes.join(" ")).toContain("aren't confirmed as waterproof");
  });

  it("wet ground: stated-waterproof footwear comes before unconfirmed rain boots", () => {
    const f = selectWalkingFootwear({
      movement: "walking",
      ground: "wet",
      owned: all,
      details: wp([["everyday_shoes", "yes"]]),
    });
    expect(f.selected).toBe("everyday_shoes");
    expect(f.waterproof).toBe("confirmed");
    expect(f.notes).toEqual([]);
  });

  it("wet ground: confirmed rain boots are confirmed", () => {
    const f = selectWalkingFootwear({
      movement: "mixed",
      ground: "wet",
      owned: all,
      details: wp([["rain_boots", "yes"]]),
    });
    expect(f.selected).toBe("rain_boots");
    expect(f.waterproof).toBe("confirmed");
  });

  it("wet ground: stated not waterproof goes last and, if only choice, is said so", () => {
    const ranked = selectWalkingFootwear({
      movement: "walking",
      ground: "wet",
      owned: own("rain_boots", "everyday_shoes"),
      details: wp([["rain_boots", "no"]]),
    });
    expect(ranked.selected).toBe("everyday_shoes");
    const only = selectWalkingFootwear({
      movement: "walking",
      ground: "wet",
      owned: own("everyday_shoes"),
      details: wp([["everyday_shoes", "no"]]),
    });
    expect(only.selected).toBe("everyday_shoes");
    expect(only.waterproof).toBe("unmet");
    expect(only.notes.join(" ")).toContain("marked not waterproof");
  });

  it("snowy ground: winter boots by type, protection kept unknown, warmth uncertainty explicit", () => {
    const f = selectWalkingFootwear({ movement: "active", ground: "snow", owned: all });
    expect(f.selected).toBe("winter_boots");
    expect(f.protection).toEqual({ waterproof: "unknown", insulation: "unknown" });
    expect(f.waterproof).toBe("unconfirmed");
    const text = f.notes.join(" ");
    expect(text).toContain("aren't confirmed as waterproof");
    expect(f.warmth.status).toBe("not_assessed");
    expect(footwearWarmthText(f)).toContain("doesn't yet judge how warm");
  });

  it("stated insulation is carried as stated, never inferred", () => {
    const f = selectWalkingFootwear({
      movement: "walking",
      ground: "snow",
      owned: all,
      details: new Map([["winter_boots", { insulation: "insulated", waterproof: "yes" }]]),
    });
    expect(f.protection).toEqual({ waterproof: "yes", insulation: "insulated" });
    expect(f.waterproof).toBe("confirmed");
  });
});

describe("missing footwear", () => {
  it("empty wardrobe: names the footwear the ground needs, never booties or socks", () => {
    for (const [ground, slug] of [
      ["dry", "everyday_shoes"],
      ["wet", "rain_boots"],
      ["snow", "winter_boots"],
      [undefined, "everyday_shoes"],
    ] as const) {
      const f = selectWalkingFootwear({ movement: "walking", ground, owned: own() });
      expect(f.selected).toBeNull();
      expect(f.missingSlug).toBe(slug);
      expect(f.unusable.every((u) => u.reason === "not_owned")).toBe(true);
    }
  });

  it("booties don't satisfy the need and are named as not used", () => {
    const f = selectWalkingFootwear({ movement: "walking", ground: "dry", owned: own("booties") });
    expect(f.selected).toBeNull();
    expect(f.missingSlug).toBe("everyday_shoes");
    expect(f.notes.join(" ")).toContain("Booties aren't walking footwear");
  });

  it("outgrown, unavailable and unowned are told apart", () => {
    const rows: WardrobeItemRow[] = [
      { slug: "everyday_shoes", owned: true, availability: "outgrown" },
      { slug: "rain_boots", owned: true, availability: "temporarily_unavailable" },
    ];
    const w = resolveEligibleWardrobe(rows, { availabilityFilter: true });
    const f = selectWalkingFootwear({
      movement: "walking",
      ground: "dry",
      owned: w.eligible,
      setAside: w.setAside,
    });
    expect(f.selected).toBeNull();
    expect(f.unusable).toEqual([
      { slug: "everyday_shoes", reason: "outgrown" },
      { slug: "winter_boots", reason: "not_owned" },
      { slug: "rain_boots", reason: "temporarily_unavailable" },
    ]);
    const text = f.notes.join(" ");
    expect(text).toContain("walking shoes are marked outgrown");
    expect(text).toContain("rain boots are marked temporarily unavailable");
  });

  it("an unavailable preferred item is skipped for an available one", () => {
    const w = resolveEligibleWardrobe(
      [
        { slug: "rain_boots", owned: true, availability: "outgrown" },
        { slug: "everyday_shoes", owned: true },
      ],
      { availabilityFilter: true },
    );
    const f = selectWalkingFootwear({
      movement: "walking",
      ground: "wet",
      owned: w.eligible,
      setAside: w.setAside,
    });
    expect(f.selected).toBe("everyday_shoes");
    expect(f.unusable).toContainEqual({ slug: "rain_boots", reason: "outgrown" });
  });
});

// recommend() follows the build's toddler switch, like the other toddler
// suites; run with VITE_TODDLER_ROLLOUT=public to exercise the "on" state.
describe("recommend(): Today and assistant share this path", () => {
  const on = toddlerSupportEnabled();
  const wardrobe = own(
    "long_sleeve_bodysuit",
    "pants",
    "sweater",
    "cotton_socks",
    "wool_socks",
    "thin_hat",
    "everyday_shoes",
    "rain_boots",
    "booties",
    "stroller",
    "blanket",
  );
  const run = (o: Omit<OutingInput, "situation">, extra: Partial<RecommendInput> = {}) =>
    recommend({
      feelsLikeC: 10,
      tempPref: 3,
      owned: wardrobe,
      ageMonths: 24,
      ...outingEngineFields(outing(o)),
      ...extra,
    } as RecommendInput);

  it("walking: one footwear item, separate from socks; booties never added", () => {
    const r = run({ movement: "walking", ground: "dry" });
    const accs = r.accessories.map((a) => a.slug);
    if (!on) {
      expect(r.footwear).toBeUndefined();
      expect(footwearIn(accs)).toEqual([]);
      return;
    }
    expect(footwearIn(accs)).toEqual(["everyday_shoes"]);
    // Existing sock rule unchanged: same socks as the same walk without movement.
    const socks = (slugs: string[]) => slugs.filter((x) => x.endsWith("_socks"));
    const plain = run({ transportMode: "none", ground: "dry" }).accessories.map((a) => a.slug);
    expect(socks(accs)).toEqual(socks(plain));
    expect(socks(accs)).toHaveLength(1);
    expect(r.babyClothing.some((l) => FOOT.has(l.slug))).toBe(false);
    expect(r.footwear?.selected).toBe("everyday_shoes");
  });

  it("mixed with a stroller keeps stroller extras and adds footwear", () => {
    const seated = run({ transportMode: "sitting-stroller" });
    const mixed = run({ movement: "mixed", transportMode: "sitting-stroller", ground: "wet" });
    expect(mixed.transportExtras).toEqual(seated.transportExtras);
    // Worn rain shells for wet ground (T15) may be added; nothing else changes.
    const rain = new Set<string>(mixed.rainProtection?.added ?? []);
    expect(mixed.babyClothing.filter((l) => !rain.has(l.slug))).toEqual(seated.babyClothing);
    if (!on) return expect(mixed).toEqual(seated);
    expect(footwearIn(mixed.accessories.map((a) => a.slug))).toEqual(["rain_boots"]);
    expect(mixed.notes.join(" ")).toContain("aren't confirmed as waterproof");
  });

  it("seated and unknown movement are unchanged from the legacy output", () => {
    const legacy = recommend({
      feelsLikeC: 10,
      tempPref: 3,
      owned: wardrobe,
      ageMonths: 24,
      situation: "walk",
      transportMode: "pram",
    });
    expect(run({ transportMode: "pram" })).toEqual(legacy);
    expect(run({ movement: "seated", transportMode: "pram" }).footwear).toBeUndefined();
    const noMovement = run({ transportMode: "none" });
    expect(noMovement.footwear).toBeUndefined();
    expect(footwearIn(noMovement.accessories.map((a) => a.slug))).toEqual([]);
  });

  it("empty wardrobe: the missing footwear is in missing, once, with its reason", () => {
    const r = run({ movement: "active", ground: "snow" }, { owned: own() });
    if (!on) return expect(r.footwear).toBeUndefined();
    expect(footwearIn(r.accessories.map((a) => a.slug))).toEqual(["winter_boots"]);
    expect(r.missing.filter((s) => FOOT.has(s))).toEqual(["winter_boots"]);
    expect(r.notes.join(" ")).toContain("needs walking footwear");
  });

  it("infants and home/car outings never get footwear", () => {
    expect(run({ movement: "walking" }, { ageMonths: 8 }).footwear).toBeUndefined();
    const home = recommend({
      feelsLikeC: 10,
      tempPref: 3,
      owned: wardrobe,
      ageMonths: 24,
      situation: "home",
      roomTempC: 21,
    });
    expect(home.footwear).toBeUndefined();
    const car = recommend({
      feelsLikeC: 10,
      tempPref: 3,
      owned: wardrobe,
      ageMonths: 24,
      ...outingEngineFields(normalizeOutingContext({ situation: "car", movement: "walking" })),
    });
    expect(car.footwear).toBeUndefined();
  });

  it("clothing-needs adapters round-trip a footwear outfit and keep footwear apart from socks", () => {
    const r = run({ movement: "walking", ground: "wet" });
    const needs = clothingNeedsFromRecommendation(r);
    expect(withClothingNeeds(r, needs)).toEqual(r);
    if (!on) return;
    const roles = needs.worn.filter((g) => g.coverage.includes("feet")).map((g) => g.role);
    expect(roles.filter((x) => x === "footwear")).toHaveLength(1);
    expect(roles).toContain("socks");
  });
});

// T14A — an owned pair never makes an unmet or uncertain waterproofing need
// look resolved, and protection never changes ownership.
describe("T14A: available footwear vs satisfied protection", () => {
  const pick = (
    owned: Set<WardrobeSlug>,
    details: [WardrobeSlug, GarmentDetails["waterproof"]][] = [],
    ground: "wet" | "snow" = "wet",
  ) => selectWalkingFootwear({ movement: "walking", ground, owned, details: wp(details) });

  it("waterproof yes: requirement confirmed, no gap", () => {
    for (const ground of ["wet", "snow"] as const) {
      const f = pick(own("rain_boots"), [["rain_boots", "yes"]], ground);
      expect(f.selected).toBe("rain_boots");
      expect(f.waterproof).toBe("confirmed");
      expect(f.waterproofingMet).toBe(true);
      expect(f.gaps).toEqual([]);
    }
  });

  it("waterproof unknown: owned pair kept, requirement unconfirmed, never satisfied", () => {
    for (const ground of ["wet", "snow"] as const) {
      const f = pick(own("rain_boots"), [], ground);
      expect(f.selected).toBe("rain_boots");
      expect(f.missingSlug).toBeNull();
      expect(f.unusable.some((u) => u.slug === "rain_boots")).toBe(false);
      expect(f.waterproof).toBe("unconfirmed");
      expect(f.waterproofingMet).toBe(false);
      expect(f.gaps).toEqual([{ kind: "waterproofing", status: "unconfirmed", slug: "rain_boots" }]);
    }
  });

  it("waterproof no: owned pair kept, requirement unmet, never satisfied", () => {
    for (const ground of ["wet", "snow"] as const) {
      const f = pick(own("everyday_shoes"), [["everyday_shoes", "no"]], ground);
      expect(f.selected).toBe("everyday_shoes");
      expect(f.missingSlug).toBeNull();
      expect(f.waterproof).toBe("unmet");
      expect(f.waterproofingMet).toBe(false);
      expect(f.gaps).toEqual([{ kind: "waterproofing", status: "unmet", slug: "everyday_shoes" }]);
      expect(f.notes.join(" ")).toContain("still needs waterproof footwear");
    }
  });

  it("competing pairs keep waterproof-first ordering: yes, then unknown, then no", () => {
    const all = own("everyday_shoes", "rain_boots", "winter_boots");
    expect(
      pick(all, [
        ["rain_boots", "no"],
        ["winter_boots", "unknown"],
        ["everyday_shoes", "yes"],
      ]).selected,
    ).toBe("everyday_shoes");
    // Two unknowns: type order (wet: rain boots before winter boots).
    const unknowns = pick(all, [["everyday_shoes", "no"]]);
    expect(unknowns.selected).toBe("rain_boots");
    expect(unknowns.waterproof).toBe("unconfirmed");
    // All stated no: still one owned pair, by type order, with the need unmet.
    const allNo = pick(all, [
      ["everyday_shoes", "no"],
      ["rain_boots", "no"],
      ["winter_boots", "no"],
    ]);
    expect(allNo.selected).toBe("rain_boots");
    expect(allNo.waterproof).toBe("unmet");
    expect(allNo.gaps).toHaveLength(1);
    // Snow type order with equal tiers.
    expect(pick(all, [], "snow").selected).toBe("winter_boots");
  });

  it("no eligible pair: missing garment, waterproofing unmet, reasons kept apart", () => {
    const w = resolveEligibleWardrobe(
      [
        { slug: "rain_boots", owned: true, availability: "outgrown", waterproof: "yes" },
        { slug: "winter_boots", owned: true, availability: "temporarily_unavailable" },
      ],
      { availabilityFilter: true },
    );
    const f = selectWalkingFootwear({
      movement: "walking",
      ground: "wet",
      owned: w.eligible,
      setAside: w.setAside,
      details: w.details,
    });
    expect(f.selected).toBeNull();
    expect(f.missingSlug).toBe("rain_boots");
    expect(f.waterproof).toBe("unmet");
    expect(f.waterproofingMet).toBe(false);
    // A set-aside pair's stated "yes" never counts.
    expect(f.protection).toBeNull();
    expect(f.gaps).toEqual([{ kind: "missing_footwear", slug: "rain_boots", waterproofRequired: true }]);
    expect(f.unusable).toEqual([
      { slug: "rain_boots", reason: "outgrown" },
      { slug: "winter_boots", reason: "temporarily_unavailable" },
      { slug: "everyday_shoes", reason: "not_owned" },
    ]);
  });

  it("restoring a pair to Available brings it back with its saved protection", () => {
    const rows = (availability: string): WardrobeItemRow[] => [
      { slug: "rain_boots", owned: true, availability, waterproof: "yes" },
      { slug: "everyday_shoes", owned: true, waterproof: "unknown" },
    ];
    const at = (availability: string) => {
      const w = resolveEligibleWardrobe(rows(availability), { availabilityFilter: true });
      return selectWalkingFootwear({
        movement: "walking",
        ground: "wet",
        owned: w.eligible,
        setAside: w.setAside,
        details: w.details,
      });
    };
    const away = at("temporarily_unavailable");
    expect(away.selected).toBe("everyday_shoes");
    expect(away.waterproof).toBe("unconfirmed");
    expect(away.unusable).toContainEqual({ slug: "rain_boots", reason: "temporarily_unavailable" });
    const back = at("available");
    expect(back.selected).toBe("rain_boots");
    expect(back.waterproof).toBe("confirmed");
    expect(back.gaps).toEqual([]);
    expect(back.unusable.some((u) => u.slug === "rain_boots")).toBe(false);
  });

  it("a waterproof yes never claims insulation, grip or overall suitability", () => {
    const f = pick(own("winter_boots"), [["winter_boots", "yes"]], "snow");
    expect(f.waterproof).toBe("confirmed");
    expect(f.protection?.insulation).toBe("unknown");
    expect(f.notJudged).toEqual(FOOTWEAR_NOT_JUDGED);
    expect([...f.notJudged]).toEqual(["insulation", "grip", "overall_suitability"]);
    expect(footwearWarmthText(f)).toContain("doesn't yet judge how warm");
  });

  it("dry and unstated ground keep the stable fallback order with no protection gap", () => {
    const all = own("everyday_shoes", "rain_boots", "winter_boots");
    const noShoes = own("rain_boots", "winter_boots");
    for (const ground of ["dry", undefined] as const) {
      const f = selectWalkingFootwear({ movement: "walking", ground, owned: all });
      expect(f.selected).toBe("everyday_shoes");
      expect(f.waterproofingMet).toBeNull();
      expect(f.gaps).toEqual([]);
      expect(selectWalkingFootwear({ movement: "walking", ground, owned: noShoes }).selected).toBe(
        "winter_boots",
      );
    }
  });

  describe("shared recommendation output", () => {
    const on = toddlerSupportEnabled();
    const base = own("long_sleeve_bodysuit", "pants", "sweater", "cotton_socks", "thin_hat");
    const run = (
      owned: Set<WardrobeSlug>,
      details: [WardrobeSlug, GarmentDetails["waterproof"]][] = [],
    ) =>
      recommend({
        feelsLikeC: 10,
        tempPref: 3,
        owned,
        ageMonths: 24,
        garmentDetails: wp(details),
        ...outingEngineFields(outing({ movement: "walking", ground: "wet" })),
      } as RecommendInput);

    it("an owned fallback stays owned, listed once, with its protection gap visible", () => {
      const r = run(new Set([...base, "everyday_shoes"]), [["everyday_shoes", "no"]]);
      if (!on) return expect(r.footwear).toBeUndefined();
      expect(footwearIn(r.accessories.map((a) => a.slug))).toEqual(["everyday_shoes"]);
      expect(r.missing.filter((s) => FOOT.has(s))).toEqual([]);
      expect(r.footwear?.waterproofingMet).toBe(false);
      expect(r.footwear?.gaps).toEqual([
        { kind: "waterproofing", status: "unmet", slug: "everyday_shoes" },
      ]);
      expect(r.notes.join(" ")).toContain("marked not waterproof");
    });

    it("an unknown fallback stays owned with an unconfirmed gap", () => {
      const r = run(new Set([...base, "rain_boots"]));
      if (!on) return expect(r.footwear).toBeUndefined();
      expect(footwearIn(r.accessories.map((a) => a.slug))).toEqual(["rain_boots"]);
      expect(r.missing.filter((s) => FOOT.has(s))).toEqual([]);
      expect(r.footwear?.waterproof).toBe("unconfirmed");
      expect(r.footwear?.waterproofingMet).toBe(false);
    });

    it("no eligible pair: one missing footwear item, and the need stays unmet", () => {
      const r = run(base);
      if (!on) return expect(r.footwear).toBeUndefined();
      expect(footwearIn(r.accessories.map((a) => a.slug))).toEqual(["rain_boots"]);
      expect(r.missing.filter((s) => FOOT.has(s))).toEqual(["rain_boots"]);
      expect(r.footwear?.waterproofingMet).toBe(false);
    });
  });
});

describe("T28A: footwear warmth is always unassessed", () => {
  const GROUNDS = ["dry", "wet", "snow", undefined] as const;
  const all = own("everyday_shoes", "rain_boots", "winter_boots");
  // Wording that would amount to a warmth verdict on a pair.
  const VERDICT = /warm enough|too cold for|warmer than|is warm\b|are warm\b|not warm/i;

  it("every ground and every owned combination reports warmth as not assessed", () => {
    const sets = [
      all,
      own("everyday_shoes"),
      own("winter_boots"),
      own("rain_boots"),
      own("everyday_shoes", "winter_boots"),
      own(),
    ];
    for (const ground of GROUNDS)
      for (const owned of sets)
        for (const movement of ["walking", "active", "mixed"] as const) {
          const f = selectWalkingFootwear({ movement, ground, owned });
          expect(f.warmth.status).toBe("not_assessed");
          const text = footwearWarmthText(f);
          expect(text).toContain("Footwear warmth: not assessed");
          expect(text).not.toMatch(VERDICT);
          // Warmth stays apart from the waterproofing result and its gaps.
          expect(f.gaps.every((g) => g.kind !== ("warmth" as string))).toBe(true);
        }
  });

  it("the type order is reported as a fixed order, never a warmth choice", () => {
    const dry = selectWalkingFootwear({ movement: "walking", ground: "dry", owned: all });
    expect(dry.selected).toBe("everyday_shoes");
    expect(dry.warmth.selectionBasis).toBe("fixed_type_order");
    expect(dry.warmth.alternatives).toEqual(["winter_boots", "rain_boots"]);
    const text = footwearWarmthText(dry);
    expect(text).toContain("weren't chosen for warmth");
    expect(text).toContain("winter boots");
    expect(text).toContain("choose the pair that keeps feet warm");

    const unknown = selectWalkingFootwear({ movement: "walking", owned: all });
    expect(unknown.warmth).toEqual(dry.warmth);

    const wet = selectWalkingFootwear({ movement: "walking", ground: "wet", owned: all });
    expect(wet.warmth.selectionBasis).toBe("stated_waterproofing_then_type_order");
    const snow = selectWalkingFootwear({ movement: "walking", ground: "snow", owned: all });
    expect(snow.selected).toBe("winter_boots");
    expect(snow.warmth.selectionBasis).toBe("stated_waterproofing_then_type_order");
    expect(footwearWarmthText(snow)).toContain("weren't chosen for warmth");
  });

  it("a single pair asks the parent to check it; no pair still says not assessed", () => {
    const one = selectWalkingFootwear({ movement: "active", ground: "dry", owned: own("winter_boots") });
    expect(one.warmth.alternatives).toEqual([]);
    expect(footwearWarmthText(one)).toContain("Check your winter boots keep feet warm.");
    const none = selectWalkingFootwear({ movement: "active", ground: "dry", owned: own() });
    expect(none.warmth).toEqual({
      status: "not_assessed",
      selectionBasis: "none_available",
      alternatives: [],
      statedInsulation: null,
    });
  });

  it("unavailable and outgrown pairs are never offered as alternatives", () => {
    const f = selectWalkingFootwear({
      movement: "walking",
      ground: "dry",
      owned: own("everyday_shoes"),
      setAside: new Map<WardrobeSlug, "outgrown" | "temporarily_unavailable">([
        ["winter_boots", "temporarily_unavailable"],
        ["rain_boots", "outgrown"],
      ]),
    });
    expect(f.selected).toBe("everyday_shoes");
    expect(f.warmth.alternatives).toEqual([]);
    expect(footwearWarmthText(f)).not.toContain("winter boots");
    expect(f.unusable).toEqual([
      { slug: "winter_boots", reason: "temporarily_unavailable" },
      { slug: "rain_boots", reason: "outgrown" },
    ]);
  });

  it("stated insulation is repeated as stated and never changes the pick or becomes a verdict", () => {
    for (const insulation of ["insulated", "light", "uninsulated", "unknown"] as const) {
      const details = new Map<WardrobeSlug, Partial<GarmentDetails>>([
        ["winter_boots", { insulation: "insulated" }],
        ["everyday_shoes", { insulation }],
      ]);
      const f = selectWalkingFootwear({ movement: "walking", ground: "dry", owned: all, details });
      // Insulated winter boots never jump the order: no rule says they should.
      expect(f.selected).toBe("everyday_shoes");
      expect(f.warmth.status).toBe("not_assessed");
      expect(f.warmth.statedInsulation).toBe(insulation);
      expect(f.protection?.insulation).toBe(insulation);
      const text = footwearWarmthText(f);
      expect(text).not.toMatch(VERDICT);
      if (insulation === "unknown") expect(text).not.toContain("You marked");
      else expect(text).toContain("hasn't judged whether that suits this temperature");
    }
  });

  it("waterproofing results and gaps are unchanged by the warmth limitation", () => {
    const yes = selectWalkingFootwear({
      movement: "walking",
      ground: "wet",
      owned: own("rain_boots"),
      details: wp([["rain_boots", "yes"]]),
    });
    expect(yes.waterproof).toBe("confirmed");
    expect(yes.waterproofingMet).toBe(true);
    expect(yes.gaps).toEqual([]);
    expect(yes.warmth.status).toBe("not_assessed");
    const no = selectWalkingFootwear({
      movement: "walking",
      ground: "snow",
      owned: own("everyday_shoes"),
      details: wp([["everyday_shoes", "no"]]),
    });
    expect(no.gaps).toEqual([{ kind: "waterproofing", status: "unmet", slug: "everyday_shoes" }]);
    expect(no.warmth.status).toBe("not_assessed");
  });

  describe("shared recommendation output", () => {
    const on = toddlerSupportEnabled();
    const base = own("long_sleeve_bodysuit", "pants", "sweater", "winter_overall", "wool_socks", "warm_hat");
    const run = (o: Omit<OutingInput, "situation">, ageMonths = 24, extra: WardrobeSlug[] = ["everyday_shoes", "winter_boots"]) =>
      recommend({
        // The T28 case: 10°F, walking, shoes and winter boots both owned.
        feelsLikeC: -12,
        tempPref: 3,
        owned: new Set([...base, ...extra]),
        ageMonths,
        ...outingEngineFields(outing(o)),
      } as RecommendInput);

    it("T28 case: 10°F walk with shoes and winter boots says warmth was not assessed", () => {
      if (!on) return expect(run({ movement: "walking" })?.footwear).toBeUndefined();
      for (const ground of GROUNDS) {
        const r = run({ movement: "walking", transportMode: "none", ...(ground ? { ground } : {}) })!;
        expect(r.footwear?.warmth.status).toBe("not_assessed");
        const open = protectionNeeds(r, "F");
        const line = open.find((t) => t.startsWith("Footwear warmth: not assessed"));
        expect(line).toBeDefined();
        expect(line).not.toMatch(VERDICT);
        if (ground === "snow") expect(r.footwear?.selected).toBe("winter_boots");
        else if (ground !== "wet") {
          expect(r.footwear?.selected).toBe("everyday_shoes");
          expect(line).toContain("you also have winter boots");
        }
        // Footwear is still listed exactly once.
        expect(footwearIn(r.accessories.map((a) => a.slug)).length).toBe(1);
      }
    });

    it("no usable pair: the missing-footwear gap and the warmth limitation both stay", () => {
      if (!on) return;
      const r = run({ movement: "active", ground: "dry" }, 24, [])!;
      expect(r.footwear?.gaps[0]?.kind).toBe("missing_footwear");
      expect(protectionNeeds(r, "C").some((t) => t.startsWith("Footwear warmth: not assessed"))).toBe(true);
    });

    it("infants, seated outings and unstated movement get no footwear and no warmth line", () => {
      for (const r of [
        run({ movement: "walking" }, 8),
        run({ movement: "seated", transportMode: "sitting-stroller" }),
        run({ transportMode: "sitting-stroller" }),
        run({ movement: "walking" }, 36),
      ]) {
        expect(r?.footwear).toBeUndefined();
        expect(protectionNeeds(r!, "C").some((t) => t.includes("Footwear warmth"))).toBe(false);
      }
    });
  });
});

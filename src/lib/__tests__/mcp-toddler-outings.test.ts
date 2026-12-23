// @ts-expect-error bun:test is provided by the bun test runner
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { toddlerRulesApply } from "@/lib/feature-flags";
import { recommend } from "@/lib/recommend";
import { outingEngineFields } from "@/lib/outing-context";
import { todayOutingContext } from "@/lib/today-outing";
import { resolveOutingWeather } from "@/lib/outing-weather";
import { outingEndOffset } from "@/lib/outing-duration";
import {
  feelsLikeAtMinutesFromNow,
  isRainingCode,
  weatherAtMinutesFromNow,
  type Weather,
} from "@/lib/weather";
import { resolveEligibleWardrobe } from "@/lib/wardrobe-eligibility";
import { normalizeChildPreferences } from "@/lib/child-preferences";
import {
  assistantExplanation,
  buildAssistantRecommendation,
  outfitRecommendationInput,
  type OutfitRecommendationInput,
} from "@/lib/mcp/outfit-recommendation";
import { protectionNeeds } from "@/lib/recommend/outfit-result-view";

const REF = "2026-11-26T10:00:00Z";
function forecast(hours = 4, code = 61): Weather {
  return {
    tempC: 12,
    feelsLikeC: 11,
    code,
    condition: "Rain",
    windKph: 5,
    asOfIso: REF,
    fetchedAtIso: REF,
    hourlyTimeIso: Array.from({ length: hours }, (_, i) =>
      new Date(Date.parse(REF) + i * 3_600_000).toISOString(),
    ),
    hourlyTempC: Array.from({ length: hours }, () => 12),
    hourlyFeelsLikeC: Array.from({ length: hours }, (_, i) => 11 - i),
    hourlyCode: Array.from({ length: hours }, () => code),
    hourlyWindKph: Array.from({ length: hours }, () => 5),
    hourlyRainMm: Array.from({ length: hours }, () => (code === 61 ? 1 : 0)),
    hourlyShowersMm: Array.from({ length: hours }, () => 0),
  };
}

const row = (slug: string, extra: Record<string, unknown> = {}) => ({
  baby_id: "a",
  slug,
  owned: true,
  ...extra,
});
const WARDROBE = [
  row("long_sleeve_bodysuit"),
  row("long_sleeve_top"),
  row("pants"),
  row("fleece_layer"),
  row("jacket"),
  row("waterproof_jacket", { waterproof: "unknown" }),
  row("rain_pants", { availability: "temporarily_unavailable" }),
  row("rain_boots", { waterproof: "yes" }),
  row("warm_hat"),
  row("wool_socks"),
  row("footmuff"),
];
const baby = {
  temperature_pref: 3,
  clothing_style: "both",
  nappy_use: "yes",
  easy_toilet_access: false,
};

/** Mirrors the Today screen's recommend() call (components/today-screen/index.tsx). */
function today(input: OutfitRecommendationInput, ageMonths: number, weather: Weather) {
  const wardrobe = resolveEligibleWardrobe(WARDROBE as never);
  const duration = input.duration_min ?? 30;
  const leaveIn = input.leave_in_min ?? 0;
  const planningAhead = leaveIn > 0;
  const dep = planningAhead ? weatherAtMinutesFromNow(weather, leaveIn, REF)! : weather;
  const walk = input.situation === "walk";
  const outing = todayOutingContext(
    {
      situation: input.situation,
      transportMode:
        input.transport_mode && input.transport_mode !== "none"
          ? input.transport_mode
          : "sitting-stroller",
      toddlerTransport: input.transport_mode,
      movement: input.movement,
      activity: input.activity,
      ground: input.ground,
    },
    ageMonths,
  );
  return recommend({
    feelsLikeC: dep.feelsLikeC,
    tempPref: 3,
    ...outingEngineFields(outing),
    isRaining: walk ? isRainingCode(dep.code) : undefined,
    durationMin: duration,
    owned: wardrobe.eligible,
    setAside: wardrobe.setAside,
    childPreferences: normalizeChildPreferences(baby),
    garmentDetails: wardrobe.details,
    outingWeather: walk ? resolveOutingWeather(weather, duration, leaveIn, REF) : undefined,
    ageMonths,
    uvIndex: dep.uvIndex,
    cloudCoverPct: dep.cloudCoverPct,
    feelsLikeAtEndC: walk
      ? (feelsLikeAtMinutesFromNow(weather, outingEndOffset(duration, leaveIn), REF) ?? undefined)
      : undefined,
  });
}

function assistant(input: OutfitRecommendationInput, ageMonths: number, weather: Weather | null) {
  return buildAssistantRecommendation({
    input,
    baby,
    ageMonths,
    wardrobe: resolveEligibleWardrobe(WARDROBE as never),
    weather,
    reference: REF,
  });
}

const CASES: OutfitRecommendationInput[] = [
  { baby_id: "a", situation: "walk", transport_mode: "none", movement: "walking", duration_min: 105 },
  { baby_id: "a", situation: "walk", transport_mode: "sitting-stroller", movement: "mixed", duration_min: 90 },
  { baby_id: "a", situation: "walk", transport_mode: "carrier", movement: "mixed", ground: "wet", duration_min: 60, leave_in_min: 30 },
  { baby_id: "a", situation: "walk", transport_mode: "none", movement: "active", activity: "wet_play", ground: "wet" },
  { baby_id: "a", situation: "walk", transport_mode: "sitting-stroller", duration_min: 45 },
];

describe("T25 assistant matches Today for identical inputs", () => {
  for (const age of [12, 20, 35])
    for (const [i, input] of CASES.entries())
      it(`case ${i} at ${age} months`, () => {
        // Switch off, Today can't state "no transport" and keeps its own
        // default duration; legacy assistant behaviour is covered elsewhere.
        if (!toddlerRulesApply(age) && (input.transport_mode === "none" || !input.duration_min))
          return;
        for (const w of [forecast(4), forecast(2)]) {
          const a = assistant(input, age, w)!;
          expect(a.rec).toEqual(today(input, age, w));
        }
      });

  it("keeps 105, 1440, 1441 and longer outings exact with bounded coverage in both paths", () => {
    if (!toddlerRulesApply(20)) return;
    for (const duration_min of [105, 1440, 1441, 1_000_000]) {
      const input: OutfitRecommendationInput = {
        ...CASES[0]!,
        duration_min,
      };
      const weather = forecast(4);
      const built = assistant(input, 20, weather)!;
      expect(built.rec).toEqual(today(input, 20, weather));
      const resolved = built.outingWeather!;
      expect(Date.parse(resolved.return!) - Date.parse(resolved.departure!)).toBe(
        duration_min * 60_000,
      );
      expect(resolved.intervals.length).toBeLessThanOrEqual(weather.hourlyTimeIso.length);
      expect(resolved.coverage).toBe(duration_min <= 180 ? "complete" : "partial");
    }
  });

  it("does not activate toddler rules for infants, older children or with the switch off", () => {
    for (const age of [8, 11, 36]) {
      const a = assistant(CASES[0]!, age, forecast(4))!;
      expect(a.toddler).toBe(false);
      expect(a.outing.movement).toBeUndefined();
      expect(a.rec.footwear).toBeUndefined();
      expect(a.rec.outingPreparation).toBeUndefined();
    }
    if (!toddlerRulesApply(20)) {
      const a = assistant(CASES[3]!, 20, forecast(4))!;
      expect(a.outing.ground).toBeUndefined();
      expect(a.rec.footwear).toBeUndefined();
    }
  });
});

describe("T25 structured assistant summary", () => {
  it("keeps unavailable, unknown-protection and partial-forecast needs open", () => {
    if (!toddlerRulesApply(20)) return;
    const a = assistant({ ...CASES[2]!, duration_min: 240 }, 20, forecast(2))!;
    const s = a.summary;
    // Set-aside rain pants are never worn or packed.
    expect(s.wear_now.map((w) => w.slug)).not.toContain("rain_pants");
    expect(s.take_along.map((t) => t.slug)).not.toContain("rain_pants");
    // Unknown waterproofing stays unconfirmed; the forecast is partial.
    expect(s.still_open.some((t) => /isn't confirmed waterproof/.test(t))).toBe(true);
    expect(s.still_open.some((t) => /^Forecast:/.test(t))).toBe(true);
    expect(s.forecast_coverage).not.toBe("complete");
    expect(s.fully_assessed).toBe(false);
    expect(assistantExplanation(s)).toContain("not fully assessed");
    // Mixed riding: equipment is separate from clothing, riding warmth unassessed.
    expect(s.wear_now.map((w) => w.slug)).not.toContain("footmuff");
    expect(s.still_open.some((t) => /Riding warmth|Carrying warmth/.test(t))).toBe(true);
  });

  it("packed items are never listed as worn", () => {
    for (const input of CASES) {
      const s = assistant(input, 20, forecast(4))!.summary;
      const worn = new Set(s.wear_now.map((w) => w.slug));
      for (const t of s.take_along) expect(worn.has(t.slug)).toBe(false);
      for (const t of s.transport_equipment) expect(worn.has(t.slug)).toBe(false);
    }
  });
});

describe("T25 input validation", () => {
  const schema = z.object(outfitRecommendationInput).strict();
  const base = { baby_id: "a", situation: "walk" };
  it("accepts exact positive safe whole minutes without an assistant-only ceiling", () => {
    for (const duration_min of [105, 1440, 1441, 1_000_000]) {
      const parsed = schema.safeParse({ ...base, duration_min });
      expect(parsed.success).toBe(true);
      if (parsed.success) expect(parsed.data.duration_min).toBe(duration_min);
    }
    expect(schema.safeParse({ ...base, transport_mode: "pram" }).success).toBe(true);
    expect(schema.safeParse({ baby_id: "a", situation: "home", room_temp_c: 21 }).success).toBe(true);
  });
  it("rejects invalid explicit values", () => {
    for (const duration_min of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      0,
      -10,
      12.5,
      Number.MAX_SAFE_INTEGER + 1,
    ])
      expect(schema.safeParse({ ...base, duration_min }).success).toBe(false);
    for (const bad of [
      { movement: "running" },
      { transport_mode: "bike" },
      { ground: "mud" },
      { activity: "home" },
      { situation: "outdoor" },
    ])
      expect(schema.safeParse({ ...base, ...bad }).success).toBe(false);
  });
});

describe("T28A: assistant and Today report unassessed footwear warmth alike", () => {
  const COLD: Weather = { ...forecast(4, 3), feelsLikeC: -12, tempC: -10, hourlyFeelsLikeC: [-12, -12, -12, -12], hourlyTempC: [-10, -10, -10, -10] };
  const rows = [
    ...WARDROBE.filter((r) => r.slug !== "rain_boots"),
    row("everyday_shoes"),
    row("winter_boots", { insulation: "insulated" }),
    row("winter_overall"),
  ];
  const build = (input: OutfitRecommendationInput, ageMonths = 20) =>
    buildAssistantRecommendation({
      input,
      baby,
      ageMonths,
      wardrobe: resolveEligibleWardrobe(rows as never),
      weather: COLD,
      reference: REF,
    })!;

  it("10°F walk: structured result, still-open list and explanation all say not assessed", () => {
    if (!toddlerRulesApply(20)) return;
    for (const ground of [undefined, "dry", "wet", "snow"] as const) {
      const a = build({ baby_id: "a", situation: "walk", transport_mode: "none", movement: "walking", ...(ground ? { ground } : {}) });
      const s = a.summary;
      expect(s.footwear?.warmth).toBe("not_assessed");
      expect(s.footwear?.selected).toBe(a.rec.footwear?.selected ?? null);
      const line = s.still_open.find((t) => t.startsWith("Footwear warmth: not assessed"));
      expect(line).toBeDefined();
      expect(s.fully_assessed).toBe(false);
      const text = assistantExplanation(s);
      expect(text).toContain("Footwear warmth: not assessed");
      expect(text).toContain("not fully assessed");
      expect(text).not.toMatch(/warm enough/i);
      // Same sentence Today shows for the same result (Celsius wording).
      expect(protectionNeeds(a.rec, "C")).toContain(line!);
      if (ground === undefined || ground === "dry") {
        expect(s.footwear?.selected).toBe("everyday_shoes");
        expect(s.footwear?.selection_basis).toBe("fixed_type_order");
        expect(s.footwear?.other_available_pairs).toEqual(["winter_boots"]);
        expect(s.footwear?.stated_insulation).toBe("unknown");
      }
    }
  });

  it("infants and seated outings carry no footwear block", () => {
    expect(build({ baby_id: "a", situation: "walk", transport_mode: "none", movement: "walking" }, 8).summary.footwear).toBeNull();
    expect(build({ baby_id: "a", situation: "walk", transport_mode: "sitting-stroller", movement: "seated" }).summary.footwear).toBeNull();
  });
});

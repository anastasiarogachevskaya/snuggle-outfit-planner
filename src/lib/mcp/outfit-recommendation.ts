import { z } from "zod";
import { toddlerRulesApply } from "@/lib/feature-flags";
import { recommend, type HomeActivity, type Recommendation } from "@/lib/recommend";
import {
  GROUND_CONDITIONS,
  OUTDOOR_ACTIVITIES,
  OUTING_MOVEMENTS,
  OUTING_TRANSPORTS,
  outingEngineFields,
} from "@/lib/outing-context";
import { todayOutingContext } from "@/lib/today-outing";
import {
  resolveOutingWeather,
  weatherCoverageMessage,
  type OutingWeather,
} from "@/lib/outing-weather";
import { durationMinutesSchema, outingEndOffset } from "@/lib/outing-duration";
import {
  feelsLikeAtMinutesFromNow,
  isRainingCode,
  weatherAtMinutesFromNow,
  type Weather,
} from "@/lib/weather";
import type { EligibleWardrobe } from "@/lib/wardrobe-eligibility";
import { normalizeChildPreferences } from "@/lib/child-preferences";
import { preparedOutfitView, protectionNeeds } from "@/lib/recommend/outfit-result-view";
import { unassessedWarmth } from "@/lib/recommend/warmth";
import { localizeClothingText } from "@/lib/clothing-text";

/**
 * Assistant input schema. Enumerations come from the shared outing model so
 * the tool and Today accept exactly the same values; invalid explicit values
 * are rejected by validation instead of being guessed.
 */
export const outfitRecommendationInput = {
  baby_id: z.string().min(1).describe("Baby profile id from list_babies."),
  situation: z
    .enum(["home", "walk", "car"])
    .describe("Where the child will be (legacy field; 'walk' means any outdoor outing)."),
  room_temp_c: z.number().optional().describe("Room temperature in Celsius, for situation=home."),
  home_activity: z.enum(["playing", "sleeping"]).optional().describe("For situation=home."),
  transport_mode: z
    .enum(OUTING_TRANSPORTS)
    .optional()
    .describe("Transport for situation=walk; 'none' for a stated outing without transport."),
  movement: z
    .enum(OUTING_MOVEMENTS)
    .optional()
    .describe("Stated movement (toddlers 12–35 months); never inferred from age or transport."),
  activity: z
    .enum(OUTDOOR_ACTIVITIES)
    .optional()
    .describe("Optional outdoor activity (toddlers); unrelated to `situation`, never implies ground or rain."),
  ground: z
    .enum(GROUND_CONDITIONS)
    .optional()
    .describe("Stated ground condition (toddlers); never inferred from activity or rain."),
  duration_min: durationMinutesSchema
    .optional()
    .describe("Planned time outside as a positive safe whole number of minutes, without a ceiling."),
  leave_in_min: z.number().int().min(0).optional().describe("Departure delay in minutes."),
  feels_like_c: z
    .number()
    .optional()
    .describe("Override the outdoor feels-like temperature instead of fetching live weather."),
};

type Schema = typeof outfitRecommendationInput;
export type OutfitRecommendationInput = z.infer<z.ZodObject<Schema>>;

export type AssistantBaby = {
  temperature_pref: number;
  clothing_style?: string | null;
  nappy_use?: string | null;
  easy_toilet_access?: boolean | null;
};

const name = (slug: string, label?: string) => localizeClothingText(label ?? slug, "C");

/** Faithful, parent-facing groups built only from the shared result. */
export function assistantOutfitSummary(rec: Recommendation, toddler: boolean) {
  const view = toddler ? preparedOutfitView(rec, "C") : null;
  const prep = rec.outingPreparation;
  const unresolvedNow = protectionNeeds(rec, "C");
  const stillOpen = view?.openNeeds ?? [
    ...unresolvedNow,
    ...unassessedWarmth(rec).map(
      (slug) => `Unassessed warmth: Layerly doesn't know how much warmth ${name(slug)} adds.`,
    ),
  ];
  const wear = [...rec.babyClothing, ...rec.accessories]
    .filter((x) => !(rec.missing as string[]).includes(x.slug))
    .map((x) => ({ slug: x.slug, label: x.label }));
  return {
    wear_now: wear,
    take_along: (view?.availablePacking ?? []).map((p) => ({
      slug: p.slug,
      label: p.label,
      category: p.category,
      protection: p.protection ?? null,
    })),
    later_changes: (prep?.changes ?? []).map((c) => ({
      kind: c.kind,
      role: c.role,
      from: c.from?.slug ?? null,
      to: c.to?.slug ?? null,
      reasons: c.reasons,
    })),
    transport_equipment: rec.transportExtras.map((x) => ({ slug: x.slug, label: x.label })),
    // Needed but not usable (unowned or set aside); never presented as worn.
    missing_items: [
      ...[...rec.babyClothing, ...rec.accessories]
        .filter((x) => (rec.missing as string[]).includes(x.slug))
        .map((x) => ({ slug: x.slug, label: x.label, needed_for: "outfit" as const })),
      ...rec.missingHelpfulItems.map((x) => ({
        slug: x.slug,
        label: x.label,
        needed_for: "helpful" as const,
      })),
    ],
    unresolved_later_needs: (view?.unresolvedPacking ?? []).map((p) => ({
      slug: p.slug,
      availability: p.availability,
    })),
    // Walking footwear: ownership, waterproofing and warmth stay separate.
    // Warmth is never assessed; the pick follows a fixed order, not temperature.
    footwear: rec.footwear
      ? {
          selected: rec.footwear.selected,
          missing: rec.footwear.missingSlug,
          ground: rec.footwear.ground,
          waterproofing: rec.footwear.waterproof,
          warmth: rec.footwear.warmth.status,
          selection_basis: rec.footwear.warmth.selectionBasis,
          other_available_pairs: rec.footwear.warmth.alternatives,
          stated_insulation: rec.footwear.warmth.statedInsulation,
        }
      : null,
    still_open: stillOpen,
    forecast_coverage: prep?.coverage ?? null,
    fully_assessed: stillOpen.length === 0 && rec.missing.length === 0,
  };
}

export type AssistantSummary = ReturnType<typeof assistantOutfitSummary>;

/** Plain-language explanation that never claims more than the summary. */
export function assistantExplanation(s: AssistantSummary): string {
  const lines = [`Wear now: ${s.wear_now.map((w) => w.label).join(", ") || "nothing listed"}.`];
  if (s.take_along.length) lines.push(`Take along (packed, not worn): ${s.take_along.map((t) => t.label).join(", ")}.`);
  if (s.transport_equipment.length)
    lines.push(`For the ride (equipment, not clothing): ${s.transport_equipment.map((t) => t.label).join(", ")}.`);
  if (s.missing_items.length) lines.push(`Not available to use: ${s.missing_items.map((m) => m.label).join(", ")}.`);
  if (s.still_open.length) lines.push(`Still open: ${s.still_open.join(" ")}`);
  lines.push(
    s.fully_assessed
      ? "No open needs were found for the assessed conditions."
      : "This outfit is not fully assessed; see the open items above.",
  );
  return lines.join("\n");
}

/**
 * Pure assistant recommendation, mirroring Today's recommend() call with the
 * same outing normalization (incl. the toddler control gate), weather windows
 * and eligible wardrobe. Performs no I/O.
 */
export function buildAssistantRecommendation(args: {
  input: OutfitRecommendationInput;
  baby: AssistantBaby;
  ageMonths: number | null;
  wardrobe: EligibleWardrobe;
  weather: Weather | null;
  reference?: string;
}) {
  const { input, baby, ageMonths, wardrobe, weather, reference } = args;
  const walk = input.situation === "walk";
  const toddler = toddlerRulesApply(ageMonths);
  const leaveIn = input.leave_in_min ?? 0;
  const duration = input.duration_min ?? 30;
  const outingWeather: OutingWeather | null =
    weather && walk ? resolveOutingWeather(weather, duration, leaveIn, reference) : null;
  const departure =
    weather && walk && leaveIn > 0 ? weatherAtMinutesFromNow(weather, leaveIn, reference) : weather;
  const feelsLikeC = input.feels_like_c ?? departure?.feelsLikeC;
  if (input.situation !== "home" && feelsLikeC === undefined) return null;

  // Same gate as Today: toddler-only answers are dropped outside 12–35 months
  // or with the switch off, so they can never activate toddler rules.
  const outing = todayOutingContext(
    {
      situation: input.situation,
      // Legacy calls (incl. "none") keep their previous transport normalization.
      transportMode: input.transport_mode,
      toddlerTransport: input.transport_mode,
      movement: input.movement,
      activity: input.activity,
      ground: input.ground,
    } as Parameters<typeof todayOutingContext>[0],
    ageMonths,
  );

  const rec = recommend({
    feelsLikeC: feelsLikeC ?? 20,
    tempPref: baby.temperature_pref,
    ...outingEngineFields(outing),
    roomTempC: input.room_temp_c,
    isRaining: walk && departure ? isRainingCode(departure.code) : undefined,
    // Legacy infant/switch-off calls keep their previous undefined duration.
    durationMin: toddler ? duration : input.duration_min,
    outingWeather: outingWeather ?? undefined,
    owned: wardrobe.eligible,
    setAside: wardrobe.setAside,
    childPreferences: normalizeChildPreferences(baby),
    garmentDetails: wardrobe.details,
    homeActivity: input.home_activity as HomeActivity | undefined,
    ageMonths,
    uvIndex: departure?.uvIndex,
    cloudCoverPct: departure?.cloudCoverPct,
    feelsLikeAtEndC:
      walk && weather && input.feels_like_c === undefined
        ? (feelsLikeAtMinutesFromNow(weather, outingEndOffset(duration, leaveIn), reference) ??
          undefined)
        : undefined,
  });
  return {
    rec,
    outing,
    outingWeather,
    departure,
    toddler,
    summary: assistantOutfitSummary(rec, toddler),
  };
}

import type { HomeActivity, Recommendation, Situation, TransportMode } from "./recommend";
import {
  GROUND_CONDITIONS,
  OUTDOOR_ACTIVITIES,
  OUTING_MOVEMENTS,
  OUTING_TRANSPORTS,
  type GroundCondition,
  type OutdoorActivity,
  type OutingContext,
  type OutingMovement,
  type OutingTransport,
} from "./outing-context";
import { isDurationMinutes } from "./outing-duration";
import type { OutingWeather } from "./outing-weather";
import type { Weather } from "./weather";

/**
 * What a comfort rating referred to (T26). A rating is review material only:
 * nothing here feeds recommendations, warmth thresholds or child preferences.
 *
 * Two kinds of information are kept apart:
 *  - `suggested`: what Layerly proposed (to wear, to take along, for the ride).
 *  - `confirmed`: what the parent told us was actually worn or packed. The
 *    rating flow doesn't ask, so both stay null (unknown) — a suggestion is
 *    never recorded as worn or packed.
 * Anything not stated is null and is never derived from age, transport,
 * rainfall or an older record's situation.
 */
export const FEEDBACK_CONTEXT_VERSION = 1;

export type FeedbackRating = "cold" | "comfortable" | "warm";

export type SuggestedItem = { slug: string; label: string; using_label?: string };
export type SuggestedWear = SuggestedItem & {
  role: "clothing" | "accessory" | "sleep";
  slot?: string;
};
export type SuggestedPacking = SuggestedItem & {
  category: string;
  /** "available", or why the item can't actually be packed. */
  availability: string;
};
export type SuggestedTransport = SuggestedItem & { when: "departure" | "later" };

export type SavedFeedbackContext = {
  version: number;
  outing: {
    situation: Situation | null;
    /** Only a movement the parent stated; a seat-implied one stays null. */
    movement: OutingMovement | null;
    activity: OutdoorActivity | null;
    ground: GroundCondition | null;
    transport: OutingTransport | null;
  };
  /** Exact minutes as chosen (never a preset); null at home or when unknown. */
  duration_min: number | null;
  /** Forecast coverage for the whole outing; null when none was resolved. */
  forecast: {
    coverage: OutingWeather["coverage"];
    departure_at: string | null;
    return_at: string | null;
    feels_like_range_c: [number, number] | null;
    temperature_range_c: [number, number] | null;
    rain_periods: number;
    gaps: { start: string | null; end: string | null; reason: string }[];
  } | null;
  suggested: {
    wear: SuggestedWear[];
    /** Later additions the parent owns and could pack. */
    take_along: SuggestedPacking[];
    /** Later needs that can't be packed (not owned or set aside). */
    unavailable_later: SuggestedPacking[];
    transport_equipment: SuggestedTransport[];
    /** Worn items the outfit asks for that aren't in the eligible wardrobe. */
    missing: string[];
  } | null;
  /** A change the parent made to the suggestion in the app; null when none. */
  adjusted: { bottom: string } | null;
  /** Parent-confirmed facts. null = unknown; the rating flow doesn't ask. */
  confirmed: { worn: string[] | null; packed: string[] | null };
};

/** Everything Today knows at the moment the parent rates the outfit. */
export type FeedbackSource = {
  situation: Situation;
  homeActivity: HomeActivity;
  transportMode: TransportMode;
  duration: number;
  roomTemp: number;
  ageMonths: number | null;
  weather: Weather;
  rec: Recommendation;
  /** Shared normalized outing (same one the recommendation used). */
  outing?: OutingContext;
  outingWeather?: OutingWeather | null;
  /** A bottom the parent applied from the comparison, if any. */
  adjustedBottom?: string | null;
};

const item = (i: { slug: string; label: string; usingLabel?: string }): SuggestedItem => ({
  slug: i.slug,
  label: i.label,
  ...(i.usingLabel ? { using_label: i.usingLabel } : {}),
});

export function buildFeedbackContext(src: FeedbackSource): SavedFeedbackContext {
  const { rec } = src;
  const walk = src.situation === "walk";
  // Outdoor answers kept in the UI must not leak into home or car ratings.
  const outing = walk ? src.outing : undefined;
  const prep = rec.outingPreparation;
  const packing = (prep?.packing ?? []).map((p) => ({
    ...item(p),
    category: p.category,
    availability: p.availability,
  }));
  const ow = walk ? (src.outingWeather ?? null) : null;

  return {
    version: FEEDBACK_CONTEXT_VERSION,
    outing: {
      situation: src.situation,
      movement: outing?.movementSource === "stated" ? (outing.movement ?? null) : null,
      activity: outing?.activity ?? null,
      ground: outing?.ground ?? null,
      transport: outing ? (outing.transport ?? null) : null,
    },
    duration_min: src.situation !== "home" && isDurationMinutes(src.duration) ? src.duration : null,
    forecast: ow
      ? {
          coverage: ow.coverage,
          departure_at: ow.departure,
          return_at: ow.return,
          feels_like_range_c: ow.summary.feelsLikeRangeC,
          temperature_range_c: ow.summary.temperatureRangeC,
          rain_periods: ow.summary.rainPeriods.length,
          gaps: ow.gaps.map((g) => ({ start: g.start, end: g.end, reason: g.reason })),
        }
      : null,
    suggested: {
      wear: [
        ...rec.babyClothing.map((l) => ({ ...item(l), role: "clothing" as const, slot: l.slot })),
        ...rec.accessories.map((a) => ({ ...item(a), role: "accessory" as const })),
        ...rec.sleepAccessories.map((a) => ({ ...item(a), role: "sleep" as const })),
      ],
      take_along: packing.filter(
        (p) => p.category !== "transport" && p.availability === "available",
      ),
      unavailable_later: packing.filter(
        (p) => p.category !== "transport" && p.availability !== "available",
      ),
      transport_equipment: [
        ...rec.transportExtras.map((a) => ({ ...item(a), when: "departure" as const })),
        ...packing
          .filter((p) => p.category === "transport")
          .map(({ slug, label, using_label }) => ({
            slug,
            label,
            ...(using_label ? { using_label } : {}),
            when: "later" as const,
          })),
      ],
      missing: [...rec.missing],
    },
    adjusted: src.adjustedBottom ? { bottom: src.adjustedBottom } : null,
    confirmed: { worn: null, packed: null },
  };
}

const UNKNOWN_CONTEXT: SavedFeedbackContext = {
  version: 0,
  outing: { situation: null, movement: null, activity: null, ground: null, transport: null },
  duration_min: null,
  forecast: null,
  suggested: null,
  adjusted: null,
  confirmed: { worn: null, packed: null },
};

const pick = <T extends string>(allowed: readonly T[], v: unknown): T | null =>
  typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : null;
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const strings = (v: unknown): string[] | null =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : null;
const SITUATIONS = ["home", "walk", "car"] as const;

const RATINGS: Record<string, FeedbackRating> = {
  cold: "cold",
  too_cold: "cold",
  comfortable: "comfortable",
  just_right: "comfortable",
  warm: "warm",
  too_warm: "warm",
};
/** Ratings saved by Today ("cold") and by the assistant ("too_cold") read alike. */
export function normalizeFeedbackRating(raw: unknown): FeedbackRating | null {
  return typeof raw === "string" ? (RATINGS[raw] ?? null) : null;
}

/**
 * Reads one saved rating — a database row or a phone-kept entry's details —
 * old or new. Fields an older record never stored come back null (unknown):
 * movement, activity and ground are not guessed from the situation, transport
 * or age, and recommended clothing is never reported as worn.
 */
export function readFeedbackContext(row: unknown): SavedFeedbackContext {
  const r = obj(row);
  const saved = obj(r["feedback_details"]);
  const o = obj(saved["outing"]);
  const hasSaved = typeof saved["version"] === "number";
  const duration = hasSaved ? saved["duration_min"] : r["duration_min"];
  const confirmed = obj(saved["confirmed"]);
  const adjusted = obj(saved["adjusted"]);
  const bottom = adjusted["bottom"];
  return {
    ...UNKNOWN_CONTEXT,
    version: hasSaved ? (saved["version"] as number) : 0,
    outing: {
      situation: pick(SITUATIONS, o["situation"] ?? r["situation"] ?? r["activity"]),
      movement: pick(OUTING_MOVEMENTS, o["movement"]),
      activity: pick(OUTDOOR_ACTIVITIES, o["activity"]),
      ground: pick(GROUND_CONDITIONS, o["ground"]),
      transport: pick(OUTING_TRANSPORTS, o["transport"] ?? r["transport_mode"]),
    },
    duration_min: isDurationMinutes(duration) ? duration : null,
    forecast: hasSaved ? ((saved["forecast"] as SavedFeedbackContext["forecast"]) ?? null) : null,
    suggested: hasSaved
      ? ((saved["suggested"] as SavedFeedbackContext["suggested"]) ?? null)
      : null,
    adjusted: typeof bottom === "string" ? { bottom } : null,
    confirmed: { worn: strings(confirmed["worn"]), packed: strings(confirmed["packed"]) },
  };
}

/** The feedback columns shared by the phone-kept entry and the account row. */
export type FeedbackDetails = {
  situation: string;
  activity: string;
  home_activity: string | null;
  transport_mode: string | null;
  duration_min: number | null;
  room_temp_c: number | null;
  temp_c: number | null;
  feels_like_c: number | null;
  weather_condition: string | null;
  uv_index: number | null;
  wind_kph: number | null;
  baby_age_months: number | null;
  temperature_pref: number | null;
  recommendation: unknown;
  recommended_clothing: unknown;
  recommended_transport_extras: unknown;
  feedback_details: SavedFeedbackContext | null;
};

/** One builder for both save paths, so they can't record different things. */
export function feedbackDetailsFrom(src: FeedbackSource, temperaturePref: number): FeedbackDetails {
  const home = src.situation === "home";
  const { rec } = src;
  return {
    situation: src.situation,
    activity: src.situation,
    home_activity: home ? src.homeActivity : null,
    transport_mode: src.situation === "walk" ? src.transportMode : null,
    duration_min: home ? null : src.duration,
    room_temp_c: home ? src.roomTemp : null,
    temp_c: src.weather.tempC,
    feels_like_c: src.weather.feelsLikeC,
    weather_condition: src.weather.condition,
    uv_index: src.weather.uvIndex ?? null,
    wind_kph: src.weather.windKph,
    baby_age_months: src.ageMonths,
    temperature_pref: temperaturePref,
    recommendation: rec,
    recommended_clothing: [...rec.babyClothing, ...rec.accessories, ...rec.sleepAccessories],
    recommended_transport_extras: rec.transportExtras,
    feedback_details: buildFeedbackContext(src),
  };
}

const DETAIL_KEYS: (keyof FeedbackDetails)[] = [
  "situation",
  "activity",
  "home_activity",
  "transport_mode",
  "duration_min",
  "room_temp_c",
  "temp_c",
  "feels_like_c",
  "weather_condition",
  "uv_index",
  "wind_kph",
  "baby_age_months",
  "temperature_pref",
  "recommendation",
  "recommended_clothing",
  "recommended_transport_extras",
  "feedback_details",
];

export type FeedbackInsertRow = FeedbackDetails & {
  baby_id: string;
  rating: string;
  created_at?: string;
};

/**
 * A row for one child. Only known feedback columns are copied, so stored
 * details can never carry a different `baby_id` (or any other column) along.
 */
export function feedbackRow(
  babyId: string,
  rating: string,
  details: Partial<FeedbackDetails> & { situation: string },
  createdAt?: string,
): FeedbackInsertRow {
  const row: Record<string, unknown> = {};
  for (const k of DETAIL_KEYS) row[k] = details[k] ?? null;
  row["activity"] = details.activity ?? details.situation;
  return {
    ...(row as FeedbackDetails),
    baby_id: babyId,
    rating,
    ...(createdAt ? { created_at: createdAt } : {}),
  };
}

/**
 * Phone-kept ratings moved into a new account. Entries without recorded
 * conditions aren't moved (as before); older entries keep their unknowns.
 */
export function guestFeedbackRows(
  babyId: string,
  entries: readonly {
    rating: string;
    createdAt: string;
    details?: (Partial<FeedbackDetails> & { situation: string }) | undefined;
  }[],
): FeedbackInsertRow[] {
  return entries.flatMap((f) =>
    f.details && typeof f.details.situation === "string"
      ? [feedbackRow(babyId, f.rating, f.details, f.createdAt)]
      : [],
  );
}

// @ts-expect-error bun:test is provided by the bun test runner
import { describe, expect, it } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { recommend } from "@/lib/recommend";
import { toddlerSupportEnabled } from "@/lib/feature-flags";
import { outingEngineFields } from "@/lib/outing-context";
import { resolveOutingWeather } from "@/lib/outing-weather";
import { todayOutingContext, type TodayOutingAnswers } from "@/lib/today-outing";
import { resolveEligibleWardrobe } from "@/lib/wardrobe-eligibility";
import type { Weather } from "@/lib/weather";
import {
  FEEDBACK_CONTEXT_VERSION,
  buildFeedbackContext,
  feedbackDetailsFrom,
  feedbackRow,
  guestFeedbackRows,
  normalizeFeedbackRating,
  readFeedbackContext,
  type FeedbackSource,
} from "@/lib/feedback-context";
import { saveSignedInFeedback, transferGuestFeedback } from "@/lib/feedback-save";
import { upgradeGuestProfile, type GuestFeedbackEntry } from "@/lib/guest-profile";

const START = "2026-11-26T10:00:00Z";
function weather(): Weather {
  return {
    tempC: 10,
    feelsLikeC: 10,
    code: 0,
    condition: "Clear",
    windKph: 5,
    asOfIso: START,
    fetchedAtIso: START,
    sourceTimezone: "Europe/Helsinki",
    hourlyTimeIso: [0, 1, 2, 3].map((i) =>
      new Date(Date.parse(START) + i * 3_600_000).toISOString(),
    ),
    hourlyTempC: [10, 9, 9, 9],
    hourlyFeelsLikeC: [10, 9, 9, 9],
    hourlyCode: [0, 61, 61, 0],
    hourlyWindKph: [5, 5, 5, 5],
    hourlyGustKph: [5, 5, 5, 5],
    hourlyRainMm: [0, 2, 2, 0],
    hourlyShowersMm: [0, 0, 0, 0],
  };
}

const SLUGS = [
  "bodysuit_long",
  "leggings",
  "sweater",
  "jacket",
  "socks",
  "everyday_shoes",
  "rain_boots",
  "rain_overall",
  "footmuff",
];

/** Builds what Today hands to the feedback save, through the shared paths. */
function source(
  a: TodayOutingAnswers,
  ageMonths: number,
  opts: { duration?: number; enabled?: boolean; slugs?: string[] } = {},
): FeedbackSource {
  const w = resolveEligibleWardrobe(
    (opts.slugs ?? SLUGS).map((slug) => ({ slug, owned: true, availability: "available" })),
    { availabilityFilter: true },
  );
  const duration = opts.duration ?? 30;
  const outing = todayOutingContext(a, ageMonths, opts.enabled ?? true);
  const wx = weather();
  const outingWeather =
    a.situation === "walk" ? resolveOutingWeather(wx, duration, 0, START) : null;
  const rec = recommend({
    feelsLikeC: wx.feelsLikeC,
    tempPref: 0,
    ...outingEngineFields(outing),
    isRaining: a.situation === "walk" ? false : undefined,
    roomTempC: a.situation === "home" ? 21 : undefined,
    durationMin: a.situation === "home" ? undefined : duration,
    owned: w.eligible,
    setAside: w.setAside,
    garmentDetails: w.details,
    outingWeather: outingWeather ?? undefined,
    homeActivity: a.situation === "home" ? "playing" : undefined,
    ageMonths,
  });
  return {
    situation: a.situation,
    homeActivity: "playing",
    transportMode: a.transportMode,
    duration,
    roomTemp: 21,
    ageMonths,
    weather: wx,
    rec,
    outing,
    outingWeather,
  };
}
const walk = (x: Partial<TodayOutingAnswers> = {}): TodayOutingAnswers => ({
  situation: "walk",
  transportMode: "sitting-stroller",
  ...x,
});
const engineIt = toddlerSupportEnabled() ? it : it.skip;

describe("T26 saved outing context", () => {
  it("keeps stated answers, exact custom duration and forecast coverage", () => {
    const src = source(
      walk({
        toddlerTransport: "none",
        movement: "walking",
        activity: "playground",
        ground: "wet",
      }),
      20,
      { duration: 105 },
    );
    const c = buildFeedbackContext(src);
    expect(c.version).toBe(FEEDBACK_CONTEXT_VERSION);
    expect(c.outing).toEqual({
      situation: "walk",
      movement: "walking",
      activity: "playground",
      ground: "wet",
      transport: "none",
    });
    expect(c.duration_min).toBe(105);
    expect(c.forecast?.coverage).toBe("complete");
    expect(c.forecast?.departure_at).toBe(new Date(START).toISOString());
    expect(c.forecast?.rain_periods).toBeGreaterThan(0);
    expect(feedbackDetailsFrom(src, 3).duration_min).toBe(105);
  });

  it("reports partial coverage for an outing longer than the forecast, duration unchanged", () => {
    const c = buildFeedbackContext(source(walk(), 8, { duration: 1441 }));
    expect(c.duration_min).toBe(1441);
    expect(c.forecast?.coverage).toBe("partial");
    expect(c.forecast?.gaps.length).toBeGreaterThan(0);
  });

  it("leaves unstated answers unknown: no movement from a seat, age or situation", () => {
    for (const age of [8, 20, 40]) {
      const c = buildFeedbackContext(source(walk(), age));
      expect(c.outing.movement).toBeNull(); // the stroller is saved, not a guessed movement
      expect(c.outing.activity).toBeNull();
      expect(c.outing.ground).toBeNull();
      expect(c.outing.transport).toBe("sitting-stroller");
    }
  });

  it("ignores toddler answers for infants and with the switch off", () => {
    const answers = walk({ movement: "active", activity: "wet_play", ground: "snow" });
    for (const s of [source(answers, 8), source(answers, 20, { enabled: false })]) {
      const c = buildFeedbackContext(s);
      expect([c.outing.movement, c.outing.activity, c.outing.ground]).toEqual([null, null, null]);
    }
  });

  it("drops retained outdoor answers and forecast for home and car", () => {
    for (const situation of ["home", "car"] as const) {
      const src = source({ ...walk({ movement: "walking", ground: "wet" }), situation }, 20);
      // Today keeps the outdoor answers in state; the save must not use them.
      src.outing = todayOutingContext(walk({ movement: "walking", ground: "wet" }), 20, true);
      src.outingWeather = resolveOutingWeather(weather(), 30, 0, START);
      const c = buildFeedbackContext(src);
      expect(c.outing).toEqual({
        situation,
        movement: null,
        activity: null,
        ground: null,
        transport: null,
      });
      expect(c.forecast).toBeNull();
      expect(c.duration_min).toBe(situation === "home" ? null : 30);
    }
  });

  it("records suggestions only; worn and packed stay unknown", () => {
    const src = source(walk(), 8);
    const c = buildFeedbackContext(src);
    expect(c.suggested?.wear.length).toBeGreaterThan(0);
    expect(c.confirmed).toEqual({ worn: null, packed: null });
    expect(c.adjusted).toBeNull();
    expect(buildFeedbackContext({ ...src, adjustedBottom: "leggings" }).adjusted).toEqual({
      bottom: "leggings",
    });
    // Reading it back never turns suggestions into confirmed facts.
    const back = readFeedbackContext(JSON.parse(JSON.stringify(feedbackDetailsFrom(src, 3))));
    expect(back.confirmed).toEqual({ worn: null, packed: null });
    expect(back.suggested?.wear).toEqual(c.suggested?.wear);
  });

  it("keeps worn clothing, take-along items and transport equipment apart", () => {
    const c = buildFeedbackContext(source(walk(), 8));
    const wear = new Set(c.suggested?.wear.map((i) => i.slug));
    for (const t of c.suggested?.transport_equipment ?? []) expect(wear.has(t.slug)).toBe(false);
    expect(c.suggested?.take_along).toEqual([]); // infants get no packing list
  });

  engineIt(
    "toddler walk: later rain gear is take-along, not worn; stroller extras separate",
    () => {
      const c = buildFeedbackContext(source(walk({ movement: "mixed" }), 20, { duration: 150 }));
      const s = c.suggested!;
      const wear = s.wear.map((i) => i.slug);
      expect(wear).toContain("everyday_shoes");
      expect(s.take_along.length).toBeGreaterThan(0);
      for (const p of s.take_along) {
        expect(p.availability).toBe("available");
        expect(p.category).not.toBe("transport");
      }
      for (const t of s.transport_equipment) expect(wear).not.toContain(t.slug);
      expect(c.outing.movement).toBe("mixed");
      expect(c.outing.transport).toBe("sitting-stroller");
    },
  );

  engineIt("later needs the parent can't pack are not listed as take-along", () => {
    const c = buildFeedbackContext(
      source(walk({ movement: "walking", toddlerTransport: "none" }), 20, {
        duration: 150,
        slugs: SLUGS.filter((s) => !s.startsWith("rain_")),
      }),
    );
    expect(c.suggested!.take_along.every((p) => p.availability === "available")).toBe(true);
    expect(c.suggested!.unavailable_later.length).toBeGreaterThan(0);
  });
});

describe("T26 reading old and new feedback", () => {
  const oldRow = {
    id: "f1",
    baby_id: "baby-a",
    rating: "cold",
    situation: "walk",
    activity: "walk",
    transport_mode: "sitting-stroller",
    duration_min: 60,
    baby_age_months: 20,
    recommended_clothing: [{ slot: "base", slug: "bodysuit_long", label: "Long-sleeve bodysuit" }],
    feedback_details: null,
  };

  it("old rows keep what they stored and nothing more", () => {
    const c = readFeedbackContext(oldRow);
    expect(c.version).toBe(0);
    expect(c.outing).toEqual({
      situation: "walk",
      movement: null, // not "seated" from the stroller, not "walking" from age 20 months
      activity: null, // the old `activity: "walk"` column is the situation, not an activity
      ground: null,
      transport: "sitting-stroller",
    });
    expect(c.duration_min).toBe(60);
    expect(c.forecast).toBeNull();
    expect(c.suggested).toBeNull();
    expect(c.confirmed).toEqual({ worn: null, packed: null });
  });

  it("assistant-logged and minimal rows read without errors", () => {
    const c = readFeedbackContext({ rating: "too_cold", situation: "home" });
    expect(c.outing.situation).toBe("home");
    expect(c.duration_min).toBeNull();
    expect(readFeedbackContext(null).outing.situation).toBeNull();
    expect(
      readFeedbackContext({ feedback_details: "garbage", duration_min: 1.5 }).duration_min,
    ).toBeNull();
  });

  it("reads both rating vocabularies", () => {
    expect(
      ["cold", "too_cold", "comfortable", "just_right", "warm", "too_warm", "x", null].map(
        normalizeFeedbackRating,
      ),
    ).toEqual(["cold", "cold", "comfortable", "comfortable", "warm", "warm", null, null]);
  });

  it("a new record round-trips through JSON", () => {
    const src = source(
      walk({ toddlerTransport: "carrier", movement: "mixed", ground: "dry" }),
      20,
      {
        duration: 105,
      },
    );
    const built = buildFeedbackContext(src);
    const back = readFeedbackContext(JSON.parse(JSON.stringify(feedbackDetailsFrom(src, 3))));
    expect(back).toEqual(JSON.parse(JSON.stringify(built)));
  });
});

type Inserted = Record<string, unknown>;
function fakeClient(opts: { ownBabies: string[]; fail?: string }) {
  const inserted: Inserted[] = [];
  const client = {
    from(table: string) {
      return {
        async insert(rows: Inserted | Inserted[]) {
          if (table !== "feedback") throw new Error("unexpected table " + table);
          if (opts.fail) return { error: { message: opts.fail } };
          const list = Array.isArray(rows) ? rows : [rows];
          // Same rule as the table's access policy: the child must be the caller's.
          if (list.some((r) => !opts.ownBabies.includes(r["baby_id"] as string)))
            return { error: { message: "new row violates row-level security policy" } };
          inserted.push(...list);
          return { error: null };
        },
      };
    },
  };
  return { client: client as unknown as SupabaseClient<Database>, inserted };
}

describe("T26 signed-in save and account transfer", () => {
  const baby = { id: "baby-a", temperature_pref: 4 };

  it("saves the rating with context for the given child only", async () => {
    const { client, inserted } = fakeClient({ ownBabies: ["baby-a"] });
    const src = source(walk(), 8, { duration: 105 });
    await saveSignedInFeedback(client, baby, "warm", src);
    expect(inserted).toHaveLength(1);
    const row = inserted[0]!;
    expect(row["baby_id"]).toBe("baby-a");
    expect(row["rating"]).toBe("warm");
    expect(row["duration_min"]).toBe(105);
    expect(row["temperature_pref"]).toBe(4);
    expect((row["feedback_details"] as { duration_min: number }).duration_min).toBe(105);
    // Legacy columns are unchanged from before T26.
    expect(row["recommended_clothing"]).toEqual([
      ...src.rec.babyClothing,
      ...src.rec.accessories,
      ...src.rec.sleepAccessories,
    ]);
    expect(row["recommended_transport_extras"]).toEqual(src.rec.transportExtras);
  });

  it("a rating for someone else's child is rejected and nothing is saved", async () => {
    const { client, inserted } = fakeClient({ ownBabies: ["baby-a"] });
    await expect(
      saveSignedInFeedback(
        client,
        { id: "baby-b", temperature_pref: 3 },
        "cold",
        source(walk(), 8),
      ),
    ).rejects.toThrow(/row-level security/);
    expect(inserted).toHaveLength(0);
  });

  it("stored details can't redirect a row to another child or add columns", () => {
    const hostile = {
      situation: "walk",
      baby_id: "baby-b",
      id: "x",
      rating: "warm",
      user_id: "u",
    } as unknown as { situation: string };
    const row = feedbackRow("baby-a", "cold", hostile) as unknown as Record<string, unknown>;
    expect(row["baby_id"]).toBe("baby-a");
    expect(row["rating"]).toBe("cold");
    expect("id" in row || "user_id" in row).toBe(false);
  });

  it("moves old and new phone-kept ratings, keeping unknowns unknown", async () => {
    const src = source(walk({ toddlerTransport: "none", movement: "walking" }), 20, {
      duration: 105,
    });
    const oldEntry = {
      rating: "cold",
      createdAt: "2026-10-01T08:00:00.000Z",
      // Shape written before T26: no `activity`, no `feedback_details`.
      details: {
        situation: "walk",
        home_activity: null,
        transport_mode: "carrier",
        duration_min: 60,
        room_temp_c: null,
        temp_c: 4,
        feels_like_c: 2,
        weather_condition: "Cloudy",
        uv_index: null,
        wind_kph: 10,
        baby_age_months: 9,
        temperature_pref: 3,
        recommendation: { babyClothing: [] },
        recommended_clothing: [],
        recommended_transport_extras: [],
      },
    } as unknown as GuestFeedbackEntry;
    const newEntry: GuestFeedbackEntry = {
      rating: "comfortable",
      createdAt: "2026-12-23T09:00:00.000Z",
      details: feedbackDetailsFrom(src, 3),
    };
    const noDetails: GuestFeedbackEntry = { rating: "warm", createdAt: "2026-09-01T08:00:00.000Z" };

    // The stored-profile upgrade leaves every entry as it was.
    const stored = { dob: "2025-04-01", name: "A", feedback: [oldEntry, newEntry, noDetails] };
    const up = upgradeGuestProfile(JSON.parse(JSON.stringify(stored)))!;
    expect(up.profile.feedback).toEqual(JSON.parse(JSON.stringify(stored.feedback)));

    const { client, inserted } = fakeClient({ ownBabies: ["baby-a"] });
    expect(await transferGuestFeedback(client, "baby-a", up.profile.feedback)).toBe(2);
    expect(inserted.map((r) => r["baby_id"])).toEqual(["baby-a", "baby-a"]);
    const [o, n] = inserted as [Inserted, Inserted];
    expect(o["created_at"]).toBe("2026-10-01T08:00:00.000Z");
    expect(o["activity"]).toBe("walk");
    expect(o["transport_mode"]).toBe("carrier");
    expect(o["feedback_details"]).toBeNull();
    expect(readFeedbackContext(o).outing.movement).toBeNull();
    expect(readFeedbackContext(o).suggested).toBeNull();

    expect(n["duration_min"]).toBe(105);
    const read = readFeedbackContext(n);
    expect(read.outing.movement).toBe("walking");
    expect(read.outing.transport).toBe("none");
    expect(read.duration_min).toBe(105);
    expect(read.confirmed).toEqual({ worn: null, packed: null });
  });

  it("nothing to move means no write; a failed write is reported", async () => {
    const ok = fakeClient({ ownBabies: ["baby-a"] });
    expect(await transferGuestFeedback(ok.client, "baby-a", [])).toBe(0);
    expect(guestFeedbackRows("baby-a", [{ rating: "warm", createdAt: "x" }])).toEqual([]);
    const bad = fakeClient({ ownBabies: ["baby-a"], fail: "offline" });
    await expect(saveSignedInFeedback(bad.client, baby, "cold", source(walk(), 8))).rejects.toThrow(
      "offline",
    );
  });
});

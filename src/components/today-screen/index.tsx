import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  fetchWeather,
  feelsLikeAtMinutesFromNow,
  isRainingCode,
  weatherAtMinutesFromNow,
} from "@/lib/weather";
import { recommend, type Situation, type TransportMode, type HomeActivity } from "@/lib/recommend";
import { type WardrobeSlug } from "@/lib/wardrobe-catalog";
import { ageInMonths, stageFromMonths } from "@/lib/baby-age";
import { ageSupportNotice } from "@/lib/age-choice";
import { childNameInSentence, childWording } from "@/lib/child-wording";
import {
  readWardrobeReviewDismissed,
  shouldOfferWardrobeReview,
  writeWardrobeReviewDismissed,
} from "@/lib/wardrobe-review-prompt";
import { WardrobeReviewPrompt } from "./wardrobe-review-prompt";
import { SiteFooter } from "@/components/site-footer";
import { selectionHaptic, lightHaptic } from "@/lib/haptics";
import { WeatherSummary } from "./weather-summary";
import { ActivityPicker } from "./activity-picker";
import { OutfitResult } from "./outfit-result";
import type { FeedbackSource } from "@/lib/feedback-context";
import { FeedbackPanel } from "./feedback-panel";
import { CheckOutfitPanel } from "./check-outfit-panel";
import { ToddlerOutfitPanel } from "./toddler-outfit-panel";
import { applyBottomChoice } from "@/lib/recommend/compare-bottoms";
import {
  outingEngineFields,
  type GroundCondition,
  type OutdoorActivity,
  type OutingMovement,
  type OutingTransport,
} from "@/lib/outing-context";
import {
  outingAnswersKey,
  parseStoredOutingAnswers,
  todayOutingContext,
  todayOutingControlsShown,
} from "@/lib/today-outing";
import type { SetAsideReason } from "@/lib/wardrobe-eligibility";
import type { ChildPreferences } from "@/lib/child-preferences";
import type { GarmentDetails } from "@/lib/garment-details";
import { everydayTopRules } from "@/lib/recommend/everyday-tops";
import { everydayBottomRules } from "@/lib/recommend/thermal-layers";
import { outingEndOffset } from "@/lib/outing-duration";
import { resolveOutingWeather, weatherCoverageMessage } from "@/lib/outing-weather";

/** Fires a selection haptic only when the value actually changes. */
function change<T>(current: T, next: T, set: (v: T) => void) {
  if (current === next) return;
  selectionHaptic();
  set(next);
}

export type TodayBaby = {
  id: string;
  name: string;
  dob: string | null;
  temperature_pref: number;
  latitude: number | null;
  longitude: number | null;
  location_label: string | null;
};

export type FeedbackContext = FeedbackSource;

export function TodayScreen({
  baby,
  owned,
  setAside,
  details,
  preferences,
  guest = false,
  sampleWardrobe = false,
  feedbackPending = false,
  confirmation = null,
  onFeedback,
  onOpenProfile,
  onOpenWardrobe,
  secondaryAction,
}: {
  baby: TodayBaby;
  /** Eligible wardrobe: owned and (when filtering applies) available. */
  owned: Set<WardrobeSlug>;
  /** Owned items the parent marked unavailable — shown as such, never used. */
  setAside?: ReadonlyMap<WardrobeSlug, SetAsideReason>;
  /** Saved garment details (eligible wardrobe); read only by toddler rules. */
  details?: ReadonlyMap<WardrobeSlug, Partial<GarmentDetails>>;
  /** Saved child preferences; read only by the gated toddler outfit rules. */
  preferences?: ChildPreferences;
  guest?: boolean;
  /** The outfit uses Layerly's sample wardrobe, not the parent's clothes. */
  sampleWardrobe?: boolean;
  feedbackPending?: boolean;
  confirmation?: null | "cold" | "comfortable" | "warm";
  onFeedback: (rating: "cold" | "comfortable" | "warm", ctx: FeedbackContext | null) => void;
  onOpenProfile: () => void;
  onOpenWardrobe: () => void;
  secondaryAction: { label: string; onClick: () => void };
}) {
  const weatherQ = useQuery({
    queryKey: ["weather", baby.latitude, baby.longitude],
    enabled: baby.latitude != null && baby.longitude != null,
    staleTime: 5 * 60_000,
    queryFn: () => {
      if (baby.latitude == null || baby.longitude == null) throw new Error("Location required");
      return fetchWeather(baby.latitude, baby.longitude);
    },
  });

  const [situation, setSituation] = useState<Situation>("walk");
  const babyId = baby.id;
  const [roomTemp, setRoomTemp] = useState(21);
  const [loadedRoomBaby, setLoadedRoomBaby] = useState<string | null>(null);
  useEffect(() => {
    if (!babyId || typeof window === "undefined") return;
    const stored = window.localStorage.getItem(`layerly:roomTemp:${babyId}`);
    const n = stored ? Number(stored) : NaN;
    setRoomTemp(Number.isFinite(n) ? n : 21);
    setLoadedRoomBaby(babyId);
  }, [babyId]);
  useEffect(() => {
    if (!babyId || loadedRoomBaby !== babyId || typeof window === "undefined") return;
    window.localStorage.setItem(`layerly:roomTemp:${babyId}`, String(roomTemp));
  }, [babyId, roomTemp, loadedRoomBaby]);

  const ageMonths = ageInMonths(baby.dob);
  const wording = childWording(ageMonths);
  const nameInSentence = childNameInSentence(baby.name, wording);
  const ageNotice = ageSupportNotice(stageFromMonths(ageMonths));
  // Null until the saved dismissal has been read, so the prompt never flashes.
  const [reviewDismissed, setReviewDismissed] = useState<boolean | null>(null);
  useEffect(() => {
    if (!babyId) return;
    setReviewDismissed(readWardrobeReviewDismissed(babyId));
  }, [babyId]);
  const offerWardrobeReview =
    reviewDismissed !== null &&
    shouldOfferWardrobeReview({
      ageMonths,
      canEditWardrobe: !guest,
      sampleWardrobe,
      dismissed: reviewDismissed,
    });
  const dismissWardrobeReview = () => {
    writeWardrobeReviewDismissed(babyId);
    setReviewDismissed(true);
  };
  const pramAllowed = ageMonths === null || ageMonths <= 6;

  const [transportMode, setTransportMode] = useState<TransportMode>("sitting-stroller");
  useEffect(() => {
    if (!pramAllowed && transportMode === "pram") setTransportMode("sitting-stroller");
    if (ageMonths !== null && ageMonths < 4 && transportMode === "sitting-stroller") {
      setTransportMode("pram");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ageMonths]);

  const [duration, setDuration] = useState<number>(30);
  const [homeActivity, setHomeActivity] = useState<HomeActivity>("playing");
  const [checkingOutfit, setCheckingOutfit] = useState(false);
  // The warmth model doesn't apply to sleep, so drop out of the checker if
  // the parent switches activity while it's open.
  useEffect(() => {
    if (situation === "home" && homeActivity === "sleeping") setCheckingOutfit(false);
  }, [situation, homeActivity]);

  // Planning ahead only applies outdoors; home uses the room thermometer.
  const [leaveIn, setLeaveIn] = useState(0);
  // Departure clock is distinct from forecast freshness, including cached weather.
  const [planningReference, setPlanningReference] = useState<string | undefined>(undefined);
  useEffect(() => {
    const update = () => setPlanningReference(new Date().toISOString());
    update();
    const timer = window.setInterval(update, 60_000);
    return () => window.clearInterval(timer);
  }, [leaveIn, duration, situation, weatherQ.data]);
  const planningAhead = situation === "walk" && leaveIn > 0;
  const weather = useMemo(
    () =>
      weatherQ.data && planningAhead
        ? weatherAtMinutesFromNow(weatherQ.data, leaveIn, planningReference)
        : weatherQ.data,
    [weatherQ.data, planningAhead, leaveIn, planningReference],
  );

  const outingWeather = useMemo(
    () =>
      situation === "walk" && weatherQ.data
        ? resolveOutingWeather(weatherQ.data, duration, leaveIn, planningReference)
        : null,
    [weatherQ.data, situation, duration, leaveIn, planningReference],
  );
  const coverageMessage = outingWeather ? weatherCoverageMessage(outingWeather) : null;

  const isRaining = weather ? isRainingCode(weather.code) : false;

  // Toddler outing answers (T17). Kept while the parent switches to home/car
  // so they come back on return; the shared normalizer drops them there.
  const outingControls = todayOutingControlsShown(ageMonths);
  const [movement, setMovement] = useState<OutingMovement | undefined>(undefined);
  const [toddlerTransport, setToddlerTransport] = useState<OutingTransport | undefined>(undefined);
  const [activity, setActivity] = useState<OutdoorActivity | undefined>(undefined);
  const [ground, setGround] = useState<GroundCondition | undefined>(undefined);
  // Kept for the session so a trip to Wardrobe or Profile doesn't reset them (T17A).
  const [loadedOutingBaby, setLoadedOutingBaby] = useState<string | null>(null);
  useEffect(() => {
    if (!babyId || typeof window === "undefined") return;
    const saved = parseStoredOutingAnswers(window.sessionStorage.getItem(outingAnswersKey(babyId)));
    setMovement(saved.movement);
    setToddlerTransport(saved.toddlerTransport);
    setActivity(saved.activity);
    setGround(saved.ground);
    setDuration(saved.duration ?? 30);
    setLoadedOutingBaby(babyId);
  }, [babyId]);
  useEffect(() => {
    if (!babyId || loadedOutingBaby !== babyId || typeof window === "undefined") return;
    window.sessionStorage.setItem(
      outingAnswersKey(babyId),
      JSON.stringify({ movement, toddlerTransport, activity, ground, duration }),
    );
  }, [babyId, loadedOutingBaby, movement, toddlerTransport, activity, ground, duration]);

  // Shared outing context (same normalization as the assistant tool).
  const outing = useMemo(
    () =>
      todayOutingContext(
        { situation, transportMode, toddlerTransport, movement, activity, ground },
        ageMonths,
      ),
    [situation, transportMode, toddlerTransport, movement, activity, ground, ageMonths],
  );

  // Primitive deps: callers rebuild the preferences object on every render.
  const clothingStyle = preferences?.clothing_style ?? "both";
  const nappyUse = preferences?.nappy_use ?? "unknown";
  const easyToiletAccess = preferences?.easy_toilet_access ?? false;
  const stylePrefs = useMemo(
    () => ({
      clothing_style: clothingStyle,
      nappy_use: nappyUse,
      easy_toilet_access: easyToiletAccess,
    }),
    [clothingStyle, nappyUse, easyToiletAccess],
  );

  const rec = useMemo(() => {
    if (!weather) return null;
    return recommend({
      feelsLikeC: weather.feelsLikeC,
      tempPref: baby.temperature_pref,
      ...outingEngineFields(outing),
      roomTempC: situation === "home" ? roomTemp : undefined,
      isRaining: situation === "walk" ? isRaining : undefined,
      durationMin: situation === "home" ? undefined : duration,
      owned,
      setAside,
      childPreferences: stylePrefs,
      garmentDetails: details,
      outingWeather: situation === "walk" ? (outingWeather ?? undefined) : undefined,
      homeActivity: situation === "home" ? homeActivity : undefined,
      ageMonths,
      uvIndex: weather.uvIndex,
      cloudCoverPct: weather.cloudCoverPct,
      feelsLikeAtEndC:
        situation === "walk"
          ? (feelsLikeAtMinutesFromNow(
              weatherQ.data ?? weather,
              outingEndOffset(duration, planningAhead ? leaveIn : 0),
              planningReference,
            ) ?? undefined)
          : undefined,
    });
  }, [
    baby.temperature_pref,
    weather,
    weatherQ.data,
    planningAhead,
    planningReference,
    leaveIn,
    situation,
    outing,
    roomTemp,
    isRaining,
    duration,
    owned,
    setAside,
    stylePrefs,
    details,
    outingWeather,
    homeActivity,
    ageMonths,
  ]);

  // A bottom the parent applied from the comparison. Cleared whenever the
  // situation changes, since the outfit behind it is no longer the same.
  const [appliedBottom, setAppliedBottom] = useState<WardrobeSlug | null>(null);
  useEffect(() => {
    setAppliedBottom(null);
  }, [situation, homeActivity, transportMode, outing, duration, roomTemp]);

  // Same age, sleep state and garment details recommend() was given, so a
  // compared bottom follows the outfit's own everyday-bottoms eligibility.
  const sleeping = situation === "home" && homeActivity === "sleeping";
  const bottomRules = useMemo(
    () => everydayBottomRules({ ageMonths, sleeping, details }),
    [ageMonths, sleeping, details],
  );

  const displayedRec = useMemo(() => {
    if (!rec || !appliedBottom) return rec;
    return applyBottomChoice(rec, appliedBottom, owned, bottomRules);
  }, [rec, appliedBottom, owned, bottomRules]);

  const feedbackCtx: FeedbackContext | null =
    weather && rec
      ? {
          situation,
          homeActivity,
          transportMode,
          duration,
          roomTemp,
          ageMonths,
          weather: weather,
          rec,
          outing,
          outingWeather,
          adjustedBottom: appliedBottom,
        }
      : null;

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-canvas font-sans text-ink pb-16">
      <div className="mx-auto w-full max-w-md min-w-0 px-6 py-6">
        <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 mb-8">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-widest text-primary/60">
              Current location
            </p>
            <h2 className="truncate text-lg font-serif font-semibold">
              {baby.location_label ?? "Somewhere"}
            </h2>
          </div>
          <button
            onClick={onOpenProfile}
            className="size-10 shrink-0 rounded-full bg-primary/10 flex items-center justify-center border border-primary/20 text-primary font-serif font-semibold"
          >
            {baby.name.charAt(0).toUpperCase()}
          </button>
        </header>

        {guest && (
          <p className="mb-6 rounded-2xl border border-primary/15 bg-primary/5 px-4 py-3 text-xs text-ink/70">
            You're trying Layerly without an account. Nothing is saved yet.
          </p>
        )}
        {sampleWardrobe && (
          <p className="mb-6 rounded-2xl border border-black/10 bg-surface px-4 py-3 text-xs text-ink/70">
            <span className="font-semibold">Sample wardrobe.</span> Outfits use common basics, not
            your own clothes{guest ? "" : " — set up your wardrobe to use what you have"}.
          </p>
        )}
        {ageNotice && (
          <p
            role="note"
            className="mb-6 rounded-2xl border border-black/10 bg-surface px-4 py-3 text-xs text-ink/70"
          >
            {ageNotice}
          </p>
        )}
        {offerWardrobeReview && (
          <WardrobeReviewPrompt
            childName={nameInSentence}
            onReview={() => {
              dismissWardrobeReview();
              onOpenWardrobe();
            }}
            onDismiss={dismissWardrobeReview}
          />
        )}

        <section className="mb-6">
          <WeatherSummary
            weather={weather ?? undefined}
            forecastUnavailable={planningAhead && weather === null}
            forecastSource={weatherQ.data}
            requestedDeparture={outingWeather?.departure ?? undefined}
            isLoading={weatherQ.isLoading}
            isError={weatherQ.isError}
            hasLocation={baby.latitude != null && baby.longitude != null}
            onRetry={() => weatherQ.refetch()}
            onOpenProfile={onOpenProfile}
            profileLabel={`${wording.noun} profile`}
            timeSelector={
              situation === "walk" && weatherQ.data
                ? { value: leaveIn, onChange: setLeaveIn }
                : undefined
            }
          />
        </section>

        <ActivityPicker
          situation={situation}
          onSituationChange={(s) => change(situation, s, setSituation)}
          pramAllowed={pramAllowed}
          transportMode={transportMode}
          onTransportModeChange={(m) => change(transportMode, m, setTransportMode)}
          duration={duration}
          onDurationChange={(d) => change(duration, d, setDuration)}
          homeActivity={homeActivity}
          onHomeActivityChange={(a) => change(homeActivity, a, setHomeActivity)}
          roomTemp={roomTemp}
          onRoomTempChange={setRoomTemp}
          childNoun={wording.noun === "child" ? nameInSentence : "baby"}
          toddlerOuting={
            outingControls
              ? {
                  movement,
                  onMovementChange: (v) => change(movement, v, setMovement),
                  transport: toddlerTransport ?? transportMode,
                  onTransportChange: (v) => {
                    if (v !== "none") change(transportMode, v, setTransportMode);
                    change(toddlerTransport, v, setToddlerTransport);
                  },
                  activity,
                  onActivityChange: (v) => change(activity, v, setActivity),
                  ground,
                  onGroundChange: (v) => change(ground, v, setGround),
                }
              : undefined
          }
        />

        {coverageMessage && (
          <p role="status" className="mb-6 text-sm text-ink/70">
            {coverageMessage}
          </p>
        )}

        {/* The warmth-comparison model is clo-based and doesn't apply to
            TOG-rated sleep sacks, so this replaces the recommendation card
            only while awake — during sleep there's nothing to check. */}
        {rec && checkingOutfit ? (
          bottomRules && displayedRec ? (
            <ToddlerOutfitPanel
              rec={displayedRec}
              owned={owned}
              setAside={setAside}
              details={details}
              ageMonths={ageMonths}
              weather={weather ?? undefined}
              onBack={() => setCheckingOutfit(false)}
            />
          ) : (
            <CheckOutfitPanel
              rec={rec}
              owned={owned}
              setAside={setAside}
              weather={weather ?? undefined}
              onBack={() => setCheckingOutfit(false)}
              everydayTops={everydayTopRules({ ageMonths }) !== null}
            />
          )
        ) : (
          rec &&
          displayedRec && (
            <>
              <OutfitResult
                rec={displayedRec}
                owned={owned}
                setAside={setAside}
                onOpenWardrobe={onOpenWardrobe}
                clothingLabel={wording.noun === "child" ? "Clothing" : "Baby clothing"}
              />
              {/* Compare bottoms (BottomsPreview) hidden for now — owner is rethinking it. */}
            </>
          )
        )}

        {rec && !checkingOutfit && !(situation === "home" && homeActivity === "sleeping") && (
          <button
            onClick={() => {
              lightHaptic();
              setCheckingOutfit(true);
            }}
            className="group relative mb-6 w-full text-left"
          >
            <div className="absolute -inset-1 rounded-3xl bg-gradient-to-r from-primary/10 to-accent/10 blur-md opacity-60" />
            <div className="relative flex items-center justify-between rounded-2xl bg-surface p-5 shadow-sm ring-1 ring-ink/5 transition-transform duration-150 active:scale-[0.98]">
              <div className="flex flex-col">
                <span className="text-base font-semibold text-ink">Layer up</span>
                <span className="mt-0.5 text-sm text-ink/60">Build your own outfit for today</span>
              </div>
              <div className="relative flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M8 4 4.5 6 3 11l3 1v7h12v-7l3-1-1.5-5L16 4l-2 1.5a3 3 0 0 1-4 0Z" />
                  <path d="m9 13 2 2 4-4" />
                </svg>
                <span className="absolute -top-1 -right-1 size-3 rounded-full bg-accent ring-2 ring-surface" />
              </div>
            </div>
          </button>
        )}

        {/* Nothing to rate when no outfit could be worked out, and the
            subjective "how did it feel" question doesn't apply while the
            parent is busy answering the objective outfit check instead. */}
        {rec && !checkingOutfit && !planningAhead && (
          <FeedbackPanel
            babyName={nameInSentence}
            feedbackPending={feedbackPending}
            confirmation={confirmation}
            onFeedback={(rating) => onFeedback(rating, feedbackCtx)}
          />
        )}

        <footer className="mt-10 grid grid-cols-3 items-center gap-2 border-t border-black/5 pt-6 text-sm">
          <button onClick={onOpenWardrobe} className="text-left text-primary font-medium">
            Wardrobe →
          </button>
          <button onClick={onOpenProfile} className="text-center text-ink/60">
            {wording.Noun} profile
          </button>
          <button onClick={secondaryAction.onClick} className="text-right text-ink/40">
            {secondaryAction.label}
          </button>
        </footer>

        <SiteFooter className="mt-10" />
      </div>
    </div>
  );
}

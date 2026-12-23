import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { toddlerRulesApply, toddlerSupportEnabled } from "@/lib/feature-flags";
import { ageInMonths } from "@/lib/baby-age";
import {
  applyLocalProfileEdit,
  clearGuestProfile,
  GUEST_DEFAULT_WARDROBE,
  createGuestProfile,
  createLocalProfile,
  dobFromAgeBand,
  useGuestProfile,
  writeGuestProfile,
  guestPreferences,
  type GuestAgeBand,
  type GuestFeedbackEntry,
  type GuestProfile,
  guestGarmentDetails,
  withGuestGarmentDetails,
} from "@/lib/guest-profile";
import { GarmentDetailsButton, GarmentDetailsDialog } from "@/components/garment-details-dialog";
import { availabilityBadge, type GarmentDetails } from "@/lib/garment-details";
import { feedbackDetailsFrom } from "@/lib/feedback-context";
import { WardrobeSetup } from "@/components/wardrobe-setup";
import {
  availabilityFilteringEnabled,
  guestWardrobeRows,
  hasDetailQuestions,
  resolveEligibleWardrobe,
} from "@/lib/wardrobe-eligibility";
import {
  getCurrentLocation,
  locationErrorMessage,
  canOpenAppSettings,
  openAppSettings,
  shouldOfferAppSettings,
  type LocationFailureStatus,
} from "@/lib/location-service";

import { TodayScreen } from "@/components/today-screen";
import { SavePromptSheet, type SavePromptKind } from "@/components/save-prompt-sheet";
import { CitySearch } from "@/components/city-search";
import { reverseGeocodeLabel } from "@/lib/reverse-geocode";
import { WARDROBE_CATALOG, type WardrobeSlug } from "@/lib/wardrobe-catalog";
import { ClothingIcon } from "@/components/icons";
import { SiteFooter } from "@/components/site-footer";
import { lightHaptic, successHaptic, warningHaptic } from "@/lib/haptics";
import { useLocationPermissionRecovery } from "@/hooks/use-location-permission-recovery";
import { logEvent } from "@/lib/analytics";
import { isIOSApp } from "@/lib/platform";
import { TempUnitToggle, useTempUnit } from "@/hooks/use-temp-unit";
import { localizeClothingText } from "@/lib/clothing-text";
import { TemperaturePreference } from "@/components/temperature-preference";
import { ChildPreferencesFields } from "@/components/child-preferences-fields";
import { compactChildPreferences } from "@/lib/child-preferences";
import {
  ageChoiceOptions,
  guestProfileAge,
  legacyAgeChoiceOptions,
  withAgeChoice,
} from "@/lib/age-choice";
import { childWording, preAgeWording, type ChildWording } from "@/lib/child-wording";

export const Route = createFileRoute("/try")({
  head: () => ({
    meta: [
      { title: "Try Layerly — no account needed" },
      {
        name: "description",
        content:
          "Pick your baby's age, share your location, and get a full outfit recommendation for today. No registration required.",
      },
      { property: "og:title", content: "Try Layerly — no account needed" },
      {
        property: "og:description",
        content:
          "Pick your baby's age, share your location, and get a full outfit recommendation for today. No registration required.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { property: "og:url", content: "https://layerly.online/try" },
    ],
    links: [{ rel: "canonical", href: "https://layerly.online/try" }],
  }),
  component: TryPage,
});

type Step =
  | "age"
  | "baby"
  | "location"
  | "wardrobe-setup"
  | "today"
  | "profile"
  | "wardrobe"
  | "account";

function TryPage() {
  const navigate = useNavigate();
  const { profile, loaded, setProfile, update } = useGuestProfile();
  // Null until the saved profile has been read, so a returning parent never
  // sees the first setup question flash before Today appears.
  const [step, setStepState] = useState<Step | null>(null);
  const setStep = setStepState as (next: Step) => void;
  const [localFirst, setLocalFirst] = useState(false);
  const [prompt, setPrompt] = useState<SavePromptKind>(null);
  const [confirmation, setConfirmation] = useState<null | "cold" | "comfortable" | "warm">(null);

  // Platform and stored profile are both only knowable in the browser, so the
  // opening step is decided once, after hydration, from the two together.
  useEffect(() => {
    if (!loaded) return;
    const ios = isIOSApp();
    setLocalFirst(ios);

    // `?step=wardrobe` opens the wardrobe setup straight away, with no sign-up
    // and no baby/location questions first — handy for demos and testing.
    const wantsWardrobe =
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("step") === "wardrobe";
    if (wantsWardrobe) {
      if (!profile) {
        const p = createLocalProfile("Baby", dobFromAgeBand("3-6m"));
        writeGuestProfile(p);
        setProfile(p);
      }
      return setStep("wardrobe-setup");
    }

    if (!profile) return setStep(ios ? "baby" : "age");
    // An old "1+ years" trial profile is kept whole, but its age is too vague
    // to use as a toddler age: ask for a closer age group first.
    if (!ios && guestProfileAge(profile).needsChoice) return setStep("age");
    if (ios) {
      if (profile.setupComplete || profile.onboardingStep === "complete") return setStep("today");
      if (profile.onboardingStep === "location") return setStep("location");
      if (profile.onboardingStep === "wardrobe") return setStep("wardrobe-setup");
      // Profiles saved by an older app release contain an age-band-derived
      // birthday, not answers supplied by the parent. Start them at Baby.
      return setStep("baby");
    }
    setStep(profile.latitude == null ? "location" : "today");
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (step === "today") logEvent("try_recommendation_viewed");
  }, [step]);

  // The phone-kept wardrobe goes through the same eligibility rule as the
  // signed-in one. Depends on the details too, so an availability-only edit
  // (same slugs, same ownership) still changes the outfit. An empty
  // wardrobe stays empty — the sample is only used for the web trial.
  const profileWardrobe = profile?.wardrobe;
  const profileDetails = profile?.wardrobeDetails;
  const localWardrobe = useMemo(
    () =>
      resolveEligibleWardrobe(
        guestWardrobeRows({ wardrobe: profileWardrobe ?? [], wardrobeDetails: profileDetails }),
      ),
    [profileWardrobe, profileDetails],
  );
  const sampleTrialWardrobe = useMemo(() => new Set(GUEST_DEFAULT_WARDROBE), []);

  if (!loaded || step === null) return <div className="min-h-screen bg-canvas" />;

  if (step === "baby") {
    return (
      <BabyStep
        onDone={(name, dob, temperaturePref) => {
          logEvent("try_age_selected", { input: "date_of_birth" });
          const p = createLocalProfile(name, dob, temperaturePref);
          writeGuestProfile(p);
          setProfile(p);
          setStep("location");
        }}
      />
    );
  }

  if (step === "wardrobe-setup" && profile) {
    const finish = (wardrobe?: WardrobeSlug[]) => {
      update({
        setupComplete: true,
        onboardingStep: "complete",
        ...(wardrobe ? { wardrobe, wardrobeSample: false } : {}),
      });
      if (wardrobe) {
        logEvent("wardrobe_saved", { items: wardrobe.length });
        successHaptic();
        toast.success("Saved on this device");
      }
      setStep("today");
    };
    const toddler = toddlerRulesApply(ageInMonths(profile.dob));
    // A toddler's setup never starts from the app's sample basics; skipping
    // leaves the stored wardrobe exactly as it was.
    const startFromSample = toddler && profile.wardrobeSample === true;
    return (
      <WardrobeSetup
        audience={toddler ? "toddler" : "infant"}
        clothingStyle={guestPreferences(profile).clothing_style}
        initialSelected={startFromSample ? [] : profile.wardrobe}
        // Only the app's own sample counts as "new"; a parent's empty wardrobe stays empty.
        starterBasics={startFromSample ? false : profile.wardrobeSample === true}
        onSave={(slugs) => finish(slugs)}
        onSkip={() => finish()}
      />
    );
  }

  if (step === "age") {
    const toddlerOn = toddlerSupportEnabled();
    // Only an existing "1+ years" profile is asked again; it keeps everything else.
    const legacy = profile && guestProfileAge(profile).needsChoice ? profile : null;
    const options = legacy ? legacyAgeChoiceOptions() : ageChoiceOptions();
    return (
      <Shell
        title={legacy ? "How old is your child now?" : `How old is your ${preAgeWording().noun}?`}
        subtitle={
          legacy
            ? "You picked \u201c1+ years\u201d before. Choose the closer age group \u2014 everything else stays as it is."
            : "This shapes the layers we suggest."
        }
      >
        <div className="space-y-3">
          {options.map((o) => {
            const comingSoon = o.comingSoon && !toddlerOn;
            return (
              <button
                key={o.id}
                disabled={comingSoon}
                onClick={() => {
                  logEvent("try_age_selected", { age_band: o.id });
                  if (legacy) {
                    const next = withAgeChoice(legacy, o.id as GuestAgeBand);
                    writeGuestProfile(next);
                    setProfile(next);
                    setStep(next.latitude == null ? "location" : "today");
                    return;
                  }
                  const p = createGuestProfile(o.id as GuestAgeBand);
                  writeGuestProfile(p);
                  setProfile(p);
                  setStep("location");
                }}
                className="flex w-full items-center justify-between rounded-2xl border border-black/5 bg-surface px-5 py-4 text-left text-ink disabled:opacity-40"
              >
                <span className="font-medium">{o.label}</span>
                <span className="text-xs text-ink/40">{comingSoon ? "Coming soon" : "→"}</span>
              </button>
            );
          })}
        </div>
        {toddlerOn && (
          <p className="mt-6 text-center text-xs text-ink/50">
            Layerly doesn't cover children aged 3 and over yet.
          </p>
        )}
        <p className="mt-6 text-center text-xs text-ink/40">
          Nothing is saved to an account. You can create one later.
        </p>
      </Shell>
    );
  }

  if (step === "location") {
    const setupPending = localFirst && !profile?.setupComplete;
    return (
      <LocationStep
        onSkip={
          setupPending
            ? () => {
                update({ onboardingStep: "wardrobe" });
                setStep("wardrobe-setup");
              }
            : undefined
        }
        onDone={(lat, lon, label, method) => {
          logEvent("try_location_set", { method });
          update({
            latitude: lat,
            longitude: lon,
            locationLabel: label,
            ...(setupPending ? { onboardingStep: "wardrobe" as const } : {}),
          });
          setStep(setupPending ? "wardrobe-setup" : "today");
        }}
      />
    );
  }

  if (!profile) return <div className="min-h-screen bg-canvas" />;

  if (localFirst && step === "profile") {
    return (
      <LocalProfile
        profile={profile}
        onSave={(patch) => {
          const next = applyLocalProfileEdit(profile, patch);
          if (!writeGuestProfile(next)) return false;
          setProfile(next);
          setStep("today");
          return true;
        }}
        onBack={() => setStep("today")}
        onOpenWardrobe={() => setStep("wardrobe")}
        onOpenAccount={() => setStep("account")}
        onReset={() => {
          clearGuestProfile();
          setProfile(null);
          setConfirmation(null);
          setStep("baby");
          toast.success("Local profile reset");
        }}
      />
    );
  }

  if (localFirst && step === "account") {
    return (
      <LocalAccount
        wording={childWording(ageInMonths(profile.dob))}
        onBack={() => setStep("profile")}
        onCreateAccount={() => {
          logEvent("try_create_account_clicked");
          navigate({ to: "/auth" });
        }}
      />
    );
  }

  if (localFirst && step === "wardrobe") {
    return (
      <LocalWardrobe
        owned={new Set(profile.wardrobe)}
        detailsFor={(slug) => guestGarmentDetails(profile, slug)}
        onSaveDetails={async (slug, patch) => {
          const next = withGuestGarmentDetails(profile, slug, patch);
          if (!writeGuestProfile(next)) throw new Error("This device couldn't save");
          setProfile(next);
        }}
        onChange={(wardrobe) => update({ wardrobe, wardrobeSample: false })}
        onBack={() => setStep("today")}
      />
    );
  }

  return (
    <>
      <TodayScreen
        guest={!localFirst}
        sampleWardrobe={!localFirst || profile.wardrobeSample === true}
        baby={{
          id: "guest",
          name: profile.name,
          dob: profile.dob,
          temperature_pref: profile.temperaturePref,
          latitude: profile.latitude,
          longitude: profile.longitude,
          location_label: profile.locationLabel,
        }}
        owned={localFirst ? localWardrobe.eligible : sampleTrialWardrobe}
        setAside={localFirst ? localWardrobe.setAside : undefined}
        details={localFirst ? localWardrobe.details : undefined}
        preferences={guestPreferences(profile)}
        confirmation={confirmation}
        onFeedback={(rating, ctx) => {
          logEvent("try_feedback_submitted", { rating });
          setConfirmation(rating);
          if (localFirst) {
            const entry: GuestFeedbackEntry = {
              rating,
              createdAt: new Date().toISOString(),
              // Keep the conditions the rating referred to, so it survives the
              // move into a real account (review-only; it never changes advice).
              ...(ctx ? { details: feedbackDetailsFrom(ctx, profile.temperaturePref) } : {}),
            };
            update({ feedback: [...profile.feedback, entry] });
          } else {
            setPrompt("feedback");
          }
        }}
        onOpenProfile={() => {
          lightHaptic();
          if (localFirst) setStep("profile");
          else setPrompt("profile");
        }}
        onOpenWardrobe={() => {
          lightHaptic();
          if (localFirst) setStep("wardrobe");
          else setPrompt("wardrobe");
        }}
        secondaryAction={{
          label: "Create account",
          onClick: () => {
            if (localFirst) {
              setStep("account");
              return;
            }
            logEvent("try_create_account_clicked");
            navigate({ to: "/auth" });
          },
        }}
      />
      <SavePromptSheet
        kind={prompt}
        wording={childWording(ageInMonths(profile.dob))}
        onClose={() => setPrompt(null)}
      />
    </>
  );
}

function BabyStep({
  onDone,
}: {
  onDone: (name: string, dob: string, temperaturePref: number) => void;
}) {
  const [name, setName] = useState("");
  const [dob, setDob] = useState("");
  const [temperaturePref, setTemperaturePref] = useState(3);
  const today = new Date().toISOString().slice(0, 10);
  // No age is known yet, so the toddler preview uses the neutral word.
  const wording = preAgeWording();

  return (
    <Shell
      title={`Tell us about your ${wording.noun}`}
      subtitle="This shapes the layers we suggest."
    >
      <form
        className="space-y-6"
        onSubmit={(event) => {
          event.preventDefault();
          successHaptic();
          onDone(name, dob, temperaturePref);
        }}
      >
        <label className="block">
          <span className="mb-2 block text-xs font-medium uppercase tracking-widest text-primary/70">
            Name
          </span>
          <input
            className="w-full rounded-xl border border-ink/10 bg-surface px-4 py-3 text-base text-ink outline-none transition-colors placeholder:text-ink/35 focus:border-primary/60 focus:ring-2 focus:ring-primary/10"
            required
            autoCapitalize="words"
            autoComplete="given-name"
            enterKeyHint="next"
            placeholder="Leo"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="block">
          <span className="mb-2 block text-xs font-medium uppercase tracking-widest text-primary/70">
            Date of birth
          </span>
          <input
            type="date"
            className="block min-h-12 w-full appearance-none rounded-xl border border-ink/10 bg-surface px-4 py-3 text-base text-ink outline-none transition-colors focus:border-primary/60 focus:ring-2 focus:ring-primary/10"
            required
            max={today}
            value={dob}
            onChange={(e) => setDob(e.target.value)}
          />
        </label>
        <TemperaturePreference
          value={temperaturePref}
          onChange={setTemperaturePref}
          noun={wording.noun}
        />
        <button className="w-full rounded-2xl bg-primary py-4 font-medium text-primary-foreground shadow-md shadow-primary/20">
          Continue
        </button>
      </form>
      <p className="mt-6 text-center text-xs text-ink/40">
        No email or password needed. Everything stays on this device.
      </p>
    </Shell>
  );
}

function LocalAccount({
  wording,
  onBack,
  onCreateAccount,
}: {
  wording: ChildWording;
  onBack: () => void;
  onCreateAccount: () => void;
}) {
  return (
    <div className="min-h-screen bg-canvas font-sans text-ink">
      <div className="mx-auto max-w-md px-6 py-8">
        <button onClick={onBack} className="text-sm text-ink/60">
          ← Profile
        </button>
        <h1 className="mt-6 font-serif text-3xl font-semibold">Create an account</h1>
        <p className="mt-4 text-sm leading-relaxed text-ink/70">
          Right now your {wording.possessive} profile, wardrobe and comfort ratings live only on
          this iPhone, and disappear if you delete the app. Creating an account backs them up and
          lets you open Layerly on another device. Everything you've already filled in comes with
          you.
        </p>
        <button
          onClick={onCreateAccount}
          className="mt-8 w-full rounded-2xl bg-primary py-4 font-medium text-primary-foreground shadow-md shadow-primary/20"
        >
          Create an account
        </button>
      </div>
    </div>
  );
}

function LocationStep({
  onDone,
  onSkip,
}: {
  onDone: (lat: number, lon: number, label: string | null, method: "gps" | "city") => void;
  onSkip?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState("");
  const [failure, setFailure] = useState<LocationFailureStatus | null>(null);
  const gpsFailed = failure !== null;

  useLocationPermissionRecovery(
    gpsFailed,
    useCallback(() => setFailure(null), []),
  );

  const useGps = async () => {
    lightHaptic();
    setBusy(true);
    setFailure(null);
    // Explicit tap: always force a fresh GPS read, never a cached position.
    const res = await getCurrentLocation({ force: true });

    if (res.status !== "success") {
      setBusy(false);
      setFailure(res.status);
      warningHaptic();
      toast.error(locationErrorMessage(res.status));
      return;
    }
    const label = await reverseGeocodeLabel(res.latitude, res.longitude);
    setBusy(false);
    successHaptic();
    onDone(res.latitude, res.longitude, label, "gps");
  };

  return (
    <Shell title="Where are you?" subtitle="We use it only to read today's weather.">
      <button
        onClick={useGps}
        disabled={busy}
        className="w-full rounded-2xl bg-primary py-4 font-medium text-primary-foreground shadow-md shadow-primary/20 disabled:opacity-60"
      >
        {busy ? "Locating…" : "Use my current location"}
      </button>
      <div className="my-6 text-center text-xs uppercase tracking-widest text-ink/30">or</div>
      {failure && (
        <div className="mb-3 rounded-2xl border border-black/10 bg-surface p-3">
          <p className="text-sm text-ink/70">{locationErrorMessage(failure)}</p>
          {canOpenAppSettings() && shouldOfferAppSettings(failure) && (
            <button
              type="button"
              onClick={() => void openAppSettings()}
              className="mt-2 text-xs font-medium text-primary"
            >
              Open Settings
            </button>
          )}
          <p className="mt-2 text-xs text-ink/50">No problem — search for your city instead.</p>
        </div>
      )}

      <CitySearch
        value={manual}
        onChange={setManual}
        autoFocus={gpsFailed}
        placeholder="Start typing a city"
        onSelect={(place) => onDone(place.latitude, place.longitude, place.label, "city")}
      />
      {onSkip && (
        <button onClick={onSkip} className="mt-6 w-full text-center text-sm text-ink/50">
          Skip for now
        </button>
      )}
      <p className="mt-6 text-center text-xs text-ink/40">Not sure? You can change this later.</p>
    </Shell>
  );
}

function LocalProfile({
  profile,
  onSave,
  onBack,
  onOpenWardrobe,
  onOpenAccount,
  onReset,
}: {
  profile: GuestProfile;
  onSave: (patch: Partial<GuestProfile>) => boolean;
  onBack: () => void;
  onOpenWardrobe: () => void;
  onOpenAccount: () => void;
  onReset: () => void;
}) {
  const [name, setName] = useState(profile.name);
  const [dob, setDob] = useState(profile.dob);
  const [temperaturePref, setTemperaturePref] = useState(profile.temperaturePref);
  const [locationLabel, setLocationLabel] = useState(profile.locationLabel ?? "");
  const [latitude, setLatitude] = useState(profile.latitude);
  const [longitude, setLongitude] = useState(profile.longitude);
  const [prefs, setPrefs] = useState(() => guestPreferences(profile));
  const [saveFailed, setSaveFailed] = useState(false);
  const showPrefs = toddlerSupportEnabled();
  // Follows the date being edited, so the wording matches the age on screen.
  const wording = childWording(ageInMonths(dob));
  const [confirmReset, setConfirmReset] = useState(false);
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="min-h-screen bg-canvas font-sans text-ink">
      <form
        className="mx-auto max-w-md px-6 py-8"
        onSubmit={(event) => {
          event.preventDefault();
          const ok = onSave({
            name: name.trim(),
            dob,
            temperaturePref,
            locationLabel,
            latitude,
            longitude,
            // Hidden controls leave the saved preferences exactly as they were.
            ...(showPrefs ? { preferences: compactChildPreferences(prefs) } : {}),
          });
          setSaveFailed(!ok);
          if (!ok) {
            warningHaptic();
            toast.error("Couldn't save on this device");
            return;
          }
          successHaptic();
          toast.success("Saved on this device");
        }}
      >
        <button type="button" onClick={onBack} className="text-sm text-ink/60">
          ← Today
        </button>
        <h1 className="mt-6 font-serif text-3xl font-semibold">{wording.Noun} profile</h1>
        <div className="mt-8 space-y-6">
          <label className="block">
            <span className="mb-2 block text-xs font-medium uppercase tracking-widest text-primary/70">
              Name
            </span>
            <input
              className="w-full rounded-xl border border-ink/10 bg-surface px-4 py-3 text-base text-ink outline-none transition-colors placeholder:text-ink/35 focus:border-primary/60 focus:ring-2 focus:ring-primary/10"
              required
              autoComplete="given-name"
              autoCapitalize="words"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="block">
            <span className="mb-2 block text-xs font-medium uppercase tracking-widest text-primary/70">
              Date of birth
            </span>
            <input
              type="date"
              className="block min-h-12 w-full appearance-none rounded-xl border border-ink/10 bg-surface px-4 py-3 text-base text-ink outline-none transition-colors focus:border-primary/60 focus:ring-2 focus:ring-primary/10"
              required
              max={today}
              value={dob}
              onChange={(e) => setDob(e.target.value)}
            />
          </label>
          <TemperaturePreference
            value={temperaturePref}
            onChange={setTemperaturePref}
            noun={wording.noun}
          />
          {showPrefs && <ChildPreferencesFields value={prefs} onChange={setPrefs} />}
          <div>
            <p className="mb-2 text-sm font-medium">Location</p>
            <CitySearch
              value={locationLabel}
              onChange={setLocationLabel}
              inputClassName="input w-full"
              placeholder="Start typing a city"
              onSelect={(place) => {
                setLocationLabel(place.label);
                setLatitude(place.latitude);
                setLongitude(place.longitude);
              }}
            />
          </div>
        </div>
        {saveFailed && (
          <p
            role="alert"
            className="mt-8 rounded-xl border border-destructive/25 bg-surface p-3 text-sm text-destructive"
          >
            This device couldn't save your changes. Your edits are still here — please try again.
          </p>
        )}
        <button className="mt-8 w-full rounded-2xl bg-primary py-4 font-medium text-primary-foreground shadow-md shadow-primary/20">
          Save
        </button>
        <p className="mt-3 text-center text-xs text-ink/40">Saved privately on this device.</p>

        <div className="mt-8 space-y-2">
          <TempUnitToggle />
          <button
            type="button"
            onClick={onOpenWardrobe}
            className="w-full rounded-2xl border border-black/5 bg-surface px-5 py-4 text-left"
          >
            <p className="font-medium">Wardrobe</p>
            <p className="mt-1 text-xs text-ink/50">What's in the drawer right now.</p>
          </button>
          <button
            type="button"
            onClick={onOpenAccount}
            className="w-full rounded-2xl border border-black/5 bg-surface px-5 py-4 text-left"
          >
            <p className="font-medium">Create an account</p>
            <p className="mt-1 text-xs text-ink/50">Back everything up and use other devices.</p>
          </button>
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="w-full rounded-2xl border border-destructive/25 bg-surface px-5 py-4 text-left text-destructive"
          >
            <p className="font-medium">Reset local profile</p>
            <p className="mt-1 text-xs text-destructive/70">
              Erase this device's data and start setup again.
            </p>
          </button>
        </div>
      </form>
      {confirmReset && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/30 px-4 pb-[calc(var(--safe-area-bottom)+1rem)] sm:items-center">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="reset-title"
            className="w-full max-w-sm rounded-2xl bg-surface p-5 shadow-xl"
          >
            <h2 id="reset-title" className="font-serif text-2xl font-semibold">
              Reset local profile?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-ink/60">
              This permanently erases the {wording.noun} profile, wardrobe and comfort ratings saved
              on this iPhone.
            </p>
            <div className="mt-6 flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="flex-1 rounded-xl border border-ink/10 px-4 py-3 text-sm font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onReset}
                className="flex-1 rounded-xl bg-destructive px-4 py-3 text-sm font-medium text-destructive-foreground"
              >
                Reset
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function LocalWardrobe({
  owned,
  detailsFor,
  onSaveDetails,
  onChange,
  onBack,
}: {
  owned: Set<WardrobeSlug>;
  detailsFor: (slug: WardrobeSlug) => GarmentDetails;
  onSaveDetails: (slug: WardrobeSlug, patch: Partial<GarmentDetails>) => Promise<void>;
  onChange: (owned: WardrobeSlug[]) => void;
  onBack: () => void;
}) {
  const [unit] = useTempUnit();
  const groups = Array.from(new Set(WARDROBE_CATALOG.map((item) => item.group)));
  const [editing, setEditing] = useState<{ slug: WardrobeSlug; label: string } | null>(null);
  return (
    <div className="min-h-screen bg-canvas font-sans text-ink">
      <div className="mx-auto max-w-md px-6 py-8">
        <button onClick={onBack} className="text-sm text-ink/60">
          ← Today
        </button>
        <h1 className="mt-6 font-serif text-3xl font-semibold">Wardrobe</h1>
        <p className="mt-2 text-sm text-ink/60">
          Tick everything you own. Changes are saved on this device.
        </p>
        <div className="mt-8 space-y-8">
          {groups.map((group) => (
            <section key={group}>
              <p className="mb-3 text-xs font-medium uppercase tracking-widest text-primary/60">
                {group}
              </p>
              <div className="space-y-2">
                {WARDROBE_CATALOG.filter((item) => item.group === group).map((item) => {
                  const selected = owned.has(item.slug);
                  const label = localizeClothingText(item.label, unit);
                  return (
                    <div key={item.slug} className="flex min-w-0 items-center gap-2">
                      <button
                        aria-pressed={selected}
                        onClick={() => {
                          const next = new Set(owned);
                          if (selected) next.delete(item.slug);
                          else next.add(item.slug);
                          onChange([...next]);
                          lightHaptic();
                        }}
                        className={`flex min-w-0 flex-1 items-center gap-3 rounded-2xl border p-3 text-left ${selected ? "border-primary/30 bg-surface" : "border-black/5 opacity-60"}`}
                      >
                        <span
                          className={`flex size-6 items-center justify-center rounded-full text-xs ${selected ? "bg-primary text-primary-foreground" : "border border-black/10 bg-white"}`}
                        >
                          {selected ? "✓" : ""}
                        </span>
                        <span className={selected ? "text-primary" : "text-ink/50"}>
                          <ClothingIcon slug={item.slug} size={22} />
                        </span>
                        <span className="min-w-0 text-sm font-medium">{label}</span>
                      </button>
                      {selected && hasDetailQuestions(item.slug) && (
                        <GarmentDetailsButton
                          label={label}
                          badge={availabilityBadge(
                            detailsFor(item.slug).availability,
                            availabilityFilteringEnabled(),
                          )}
                          onClick={() => setEditing({ slug: item.slug, label })}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
        {editing && (
          <GarmentDetailsDialog
            open
            slug={editing.slug}
            label={editing.label}
            details={detailsFor(editing.slug)}
            onOpenChange={(o) => !o && setEditing(null)}
            onSave={(patch) => onSaveDetails(editing.slug, patch)}
          />
        )}
      </div>
    </div>
  );
}

function Shell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-canvas font-sans text-ink">
      <div className="mx-auto w-full max-w-md px-6 py-10">
        <header className="mb-10 flex items-center justify-between">
          <Link to="/" className="font-serif text-lg font-semibold">
            Layerly
          </Link>
          <Link to="/auth" className="text-sm font-medium text-primary">
            Sign in
          </Link>
        </header>
        <h1 className="mb-2 font-serif text-3xl font-semibold">{title}</h1>
        <p className="mb-8 leading-relaxed text-ink/60">{subtitle}</p>
        {children}

        <SiteFooter className="mt-14" />
      </div>
    </div>
  );
}

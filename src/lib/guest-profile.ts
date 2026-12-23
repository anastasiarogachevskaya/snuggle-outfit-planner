import {
  compactChildPreferences,
  normalizeChildPreferences,
  type ChildPreferences,
} from "@/lib/child-preferences";
import type { FeedbackDetails } from "@/lib/feedback-context";
import { useCallback, useEffect, useState } from "react";
import type { WardrobeSlug } from "@/lib/wardrobe-catalog";
import {
  compactGarmentDetails,
  normalizeGarmentDetails,
  type GarmentDetails,
} from "@/lib/garment-details";

export const GUEST_STORAGE_KEY = "layerly:guest";

/**
 * "1y+" is the legacy "1+ years" trial choice: kept readable so old profiles
 * load, but too vague to treat as a precise age (see age-choice.ts).
 */
export type GuestAgeBand = "newborn" | "1-3m" | "3-6m" | "6-12m" | "1y+" | "12-23m" | "24-35m";
export const LEGACY_ONE_PLUS_BAND: GuestAgeBand = "1y+";
export type LocalOnboardingStep = "baby" | "location" | "wardrobe" | "complete";

/**
 * A comfort rating tapped before the parent has an account. `details` keeps the
 * weather and recommendation the rating referred to, so the rating can be moved
 * into the saved profile once they sign up. Review material only (T26).
 */
export type GuestFeedbackEntry = {
  rating: "cold" | "comfortable" | "warm";
  createdAt: string;
  /** Missing `feedback_details` (older entries) means unknown, never inferred. */
  details?: FeedbackDetails;
};

export type GuestProfile = {
  /** Only the quick web trial picks an age band; the app asks for a real date. */
  ageBand?: GuestAgeBand;
  /** True once the on-device setup (baby, location, wardrobe) has been finished. */
  setupComplete?: boolean;
  /** Current iPhone setup screen, so interrupted setup resumes in the right place. */
  onboardingStep?: LocalOnboardingStep;
  dob: string; // ISO date — picked directly, or derived from the age band midpoint
  name: string;
  temperaturePref: number;
  latitude: number | null;
  longitude: number | null;
  locationLabel: string | null;
  wardrobe: WardrobeSlug[];
  /**
   * True while `wardrobe` is still the app's sample of common basics rather
   * than clothes the parent chose. Missing = parent's own (older profiles).
   */
  wardrobeSample?: boolean;
  /** Stored-format version; see upgradeGuestProfile. Missing = v1. */
  version?: number;
  /** Optional garment details (v2). Only non-default fields are stored. */
  wardrobeDetails?: Partial<Record<WardrobeSlug, Partial<GarmentDetails>>>;
  /** Optional child preferences (v3). Only non-default fields are stored. */
  preferences?: Partial<ChildPreferences>;
  feedback: GuestFeedbackEntry[];
  createdAt: string;
};

export const GUEST_PROFILE_VERSION = 3;

export type GuestAgeOption = {
  id: GuestAgeBand;
  label: string;
  months: number;
  comingSoon?: boolean;
};

/** The original trial choices, unchanged while the toddler switch is off. */
export const GUEST_AGE_OPTIONS: GuestAgeOption[] = [
  { id: "newborn", label: "Newborn (0–1 month)", months: 0.5 },
  { id: "1-3m", label: "1–3 months", months: 2 },
  { id: "3-6m", label: "3–6 months", months: 4.5 },
  { id: "6-12m", label: "6–12 months", months: 9 },
  { id: "1y+", label: "1+ years", months: 15, comingSoon: true },
];

/** Toddler age groups (completed months), offered only behind the toddler switch. */
export const TODDLER_AGE_OPTIONS: GuestAgeOption[] = [
  { id: "12-23m", label: "12–23 months", months: 18 },
  { id: "24-35m", label: "24–35 months", months: 30 },
];

/** A realistic starter wardrobe so guests get useful recommendations instantly. */
export const GUEST_DEFAULT_WARDROBE: WardrobeSlug[] = [
  "short_sleeve_bodysuit",
  "long_sleeve_bodysuit",
  "pants",
  "sweater",
  "cotton_socks",
  "thin_hat",
  "warm_hat",
  "fleece_overall",
  "winter_overall",
  "stroller",
  "blanket",
  "pajamas",
];

export function dobFromAgeBand(band: GuestAgeBand): string {
  const months =
    [...GUEST_AGE_OPTIONS, ...TODDLER_AGE_OPTIONS].find((o) => o.id === band)?.months ?? 3;
  const d = new Date();
  d.setDate(d.getDate() - Math.round(months * 30.44));
  return d.toISOString().slice(0, 10);
}

export function createGuestProfile(band: GuestAgeBand): GuestProfile {
  return {
    ageBand: band,
    dob: dobFromAgeBand(band),
    name: "Baby",
    temperaturePref: 3,
    latitude: null,
    longitude: null,
    locationLabel: null,
    version: GUEST_PROFILE_VERSION,
    wardrobeDetails: {},
    preferences: {},
    wardrobe: [...GUEST_DEFAULT_WARDROBE],
    wardrobeSample: true,
    feedback: [],
    createdAt: new Date().toISOString(),
  };
}

/**
 * Apply the profile screen's edits. Everything not in the edit — wardrobe,
 * garment details, ratings, the sample marker — is kept. When the parent
 * changes the date of birth it becomes their exact answer, so the trial's
 * age-group marker is dropped; an unchanged date keeps it.
 */
export function applyLocalProfileEdit(
  profile: GuestProfile,
  edit: Partial<GuestProfile>,
): GuestProfile {
  const next = { ...profile, ...edit };
  if (edit.dob !== undefined && edit.dob !== profile.dob) delete next.ageBand;
  return next;
}

/**
 * A profile started from the app's own setup, where the parent types the
 * baby's name and picks a real date of birth instead of an age band.
 */
export function createLocalProfile(name: string, dob: string, temperaturePref = 3): GuestProfile {
  return {
    setupComplete: false,
    onboardingStep: "location",
    dob,
    name: name.trim() || "Baby",
    temperaturePref,
    latitude: null,
    longitude: null,
    locationLabel: null,
    version: GUEST_PROFILE_VERSION,
    wardrobeDetails: {},
    preferences: {},
    wardrobe: [...GUEST_DEFAULT_WARDROBE],
    wardrobeSample: true,
    feedback: [],
    createdAt: new Date().toISOString(),
  };
}

/**
 * Versioned, repeatable upgrade of a stored profile. Running it on an
 * already-current profile returns it unchanged (changed: false). Every
 * existing field — ownership, feedback, name, dob, location — is kept.
 */
export function upgradeGuestProfile(
  input: unknown,
): { profile: GuestProfile; changed: boolean } | null {
  if (!input || typeof input !== "object") return null;
  const parsed = input as Partial<GuestProfile> & Record<string, unknown>;
  if (!parsed.dob) return null;
  let changed = false;
  // Profiles created by older versions used the starter wardrobe without
  // storing it explicitly. Preserve that choice instead of unticking everything.
  const wardrobe = Array.isArray(parsed.wardrobe)
    ? (parsed.wardrobe.filter((slug) => typeof slug === "string") as WardrobeSlug[])
    : [...GUEST_DEFAULT_WARDROBE];
  if (!Array.isArray(parsed.wardrobe) || wardrobe.length !== parsed.wardrobe.length) changed = true;
  const feedback = Array.isArray(parsed.feedback) ? parsed.feedback : [];
  if (!Array.isArray(parsed.feedback)) changed = true;

  // v2: optional garment details keyed by slug; missing = unknown / available.
  const rawDetails =
    parsed.wardrobeDetails && typeof parsed.wardrobeDetails === "object"
      ? parsed.wardrobeDetails
      : {};
  const wardrobeDetails: Partial<Record<WardrobeSlug, Partial<GarmentDetails>>> = {};
  for (const [slug, d] of Object.entries(rawDetails)) {
    const compact = compactGarmentDetails(normalizeGarmentDetails(d));
    if (Object.keys(compact).length) wardrobeDetails[slug as WardrobeSlug] = compact;
  }
  if (JSON.stringify(wardrobeDetails) !== JSON.stringify(parsed.wardrobeDetails ?? {}))
    changed = true;
  // v3: optional child preferences; missing = both / unknown / no.
  const preferences = compactChildPreferences(normalizeChildPreferences(parsed.preferences));
  if (JSON.stringify(preferences) !== JSON.stringify(parsed.preferences ?? {})) changed = true;
  if (parsed.version !== GUEST_PROFILE_VERSION) changed = true;

  return {
    profile: {
      ...(parsed as GuestProfile),
      version: GUEST_PROFILE_VERSION,
      wardrobe,
      wardrobeDetails,
      preferences,
      feedback,
    },
    changed,
  };
}

/** Details for one slug, filled with defaults when the parent hasn't said. */
export function guestGarmentDetails(profile: GuestProfile, slug: WardrobeSlug): GarmentDetails {
  return normalizeGarmentDetails(profile.wardrobeDetails?.[slug]);
}

/** Preferences filled with defaults when the parent hasn't said. */
export function guestPreferences(profile: GuestProfile): ChildPreferences {
  return normalizeChildPreferences(profile.preferences);
}

export function readGuestProfile(): GuestProfile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return null;
    const upgraded = upgradeGuestProfile(JSON.parse(raw));
    if (!upgraded) return null;
    if (upgraded.changed) writeGuestProfile(upgraded.profile);
    return upgraded.profile;
  } catch {
    return null;
  }
}

/** Returns false when the device refused the write (e.g. storage full). */
export function writeGuestProfile(profile: GuestProfile): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(profile));
    return true;
  } catch {
    // Safari private mode throws on write. The guest trial is deliberately
    // throwaway, so losing it is survivable — crashing the first tap of the
    // funnel into the root error boundary is not.
    return false;
  }
}

export function clearGuestProfile() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(GUEST_STORAGE_KEY);
    // The wardrobe-review dismissal belongs to the erased profile.
    window.localStorage.removeItem("layerly:wardrobeReviewDismissed:guest");
  } catch {
    /* nothing to clear if storage is unavailable */
  }
}

/** Hydration-safe access to the guest profile. */
export function useGuestProfile() {
  const [profile, setProfile] = useState<GuestProfile | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setProfile(readGuestProfile());
    setLoaded(true);
  }, []);

  const update = useCallback((patch: Partial<GuestProfile>) => {
    setProfile((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      writeGuestProfile(next);
      return next;
    });
  }, []);

  return { profile, loaded, setProfile, update };
}

/**
 * Apply a parent's detail edits for one slug. Other slugs, ownership and
 * untouched fields are kept; a slug back at all defaults is dropped from storage.
 */
export function withGuestGarmentDetails(
  profile: GuestProfile,
  slug: WardrobeSlug,
  patch: Partial<GarmentDetails>,
): GuestProfile {
  const merged = { ...guestGarmentDetails(profile, slug), ...patch };
  const compact = compactGarmentDetails(normalizeGarmentDetails(merged));
  const wardrobeDetails = { ...(profile.wardrobeDetails ?? {}) };
  if (Object.keys(compact).length) wardrobeDetails[slug] = compact;
  else delete wardrobeDetails[slug];
  return { ...profile, wardrobeDetails };
}

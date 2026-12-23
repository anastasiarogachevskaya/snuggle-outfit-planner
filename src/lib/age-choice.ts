import { completedMonths, stageFromMonths, type ChildStage } from "@/lib/baby-age";
import { TODDLER_MAX_MONTHS, toddlerSupportEnabled } from "@/lib/feature-flags";
import {
  GUEST_AGE_OPTIONS,
  LEGACY_ONE_PLUS_BAND,
  TODDLER_AGE_OPTIONS,
  dobFromAgeBand,
  type GuestAgeBand,
  type GuestAgeOption,
  type GuestProfile,
} from "@/lib/guest-profile";

/**
 * Age choices and how precisely a phone-kept profile's age is known (T27).
 *
 * - "exact": the parent entered a birthday (no age group stored).
 * - "group": the trial's age group; the stored date is only that group's midpoint.
 * - "legacy": the old "1+ years" choice — could be any age from 12 months up,
 *   so it is never shown or used as a precise toddler age once the switch is on.
 * - "unknown": no usable birthday.
 *
 * The stage always comes from the shared completed-month helper.
 */
export type AgePrecision = "exact" | "group" | "legacy" | "unknown";

export type ProfileAge = {
  months: number | null;
  stage: ChildStage;
  precision: AgePrecision;
  /** The parent should pick a closer age group before outfits are shown. */
  needsChoice: boolean;
};

/** Age choices offered on the trial's first screen. Switch off = the original list. */
export function ageChoiceOptions(enabled = toddlerSupportEnabled()): GuestAgeOption[] {
  if (!enabled) return GUEST_AGE_OPTIONS;
  return [
    ...GUEST_AGE_OPTIONS.filter((o) => o.id !== LEGACY_ONE_PLUS_BAND).map((o) =>
      o.id === "6-12m" ? { ...o, label: "6–11 months" } : o,
    ),
    ...TODDLER_AGE_OPTIONS,
  ];
}

/** Choices that can replace the legacy "1+ years" answer. */
export function legacyAgeChoiceOptions(): GuestAgeOption[] {
  return TODDLER_AGE_OPTIONS;
}

export function guestProfileAge(
  profile: Pick<GuestProfile, "ageBand" | "dob">,
  reference: string | Date = new Date(),
  enabled = toddlerSupportEnabled(),
): ProfileAge {
  if (enabled && profile.ageBand === LEGACY_ONE_PLUS_BAND)
    return { months: null, stage: "unknown", precision: "legacy", needsChoice: true };
  const months = completedMonths(profile.dob, reference);
  const stage = stageFromMonths(months);
  if (profile.ageBand === LEGACY_ONE_PLUS_BAND)
    return { months, stage, precision: "legacy", needsChoice: enabled };
  if (months == null) return { months, stage, precision: "unknown", needsChoice: false };
  return { months, stage, precision: profile.ageBand ? "group" : "exact", needsChoice: false };
}

/**
 * Apply an age-group choice to an existing profile. Only the age group and
 * its midpoint date change; the wardrobe (and its sample marker), garment
 * details, preferences and ratings are kept as they are. A birthday the
 * parent entered is exact and is never replaced by a guessed date.
 */
export function withAgeChoice(profile: GuestProfile, band: GuestAgeBand): GuestProfile {
  if (profile.ageBand === undefined) return profile;
  return { ...profile, ageBand: band, dob: dobFromAgeBand(band) };
}

/**
 * A short notice for ages the toddler guidance does not cover, so an unknown
 * or older age is never passed off as a supported one. Null when nothing
 * needs saying, and always null while the switch is off.
 */
export function ageSupportNotice(
  stage: ChildStage,
  enabled = toddlerSupportEnabled(),
): string | null {
  if (!enabled) return null;
  if (stage === "child_36_plus")
    return `Layerly's guidance covers children up to ${TODDLER_MAX_MONTHS} months for now, so these suggestions aren't tailored to an older child.`;
  if (stage === "unknown")
    return "No date of birth is saved, so these suggestions aren't matched to an age. You can add it in the profile.";
  return null;
}

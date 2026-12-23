// @ts-expect-error bun:test is provided by the bun test runner
import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import {
  GUEST_AGE_OPTIONS,
  GUEST_STORAGE_KEY,
  TODDLER_AGE_OPTIONS,
  applyLocalProfileEdit,
  clearGuestProfile,
  createGuestProfile,
  createLocalProfile,
  dobFromAgeBand,
  readGuestProfile,
  upgradeGuestProfile,
  writeGuestProfile,
  type GuestProfile,
} from "../guest-profile";
import {
  ageChoiceOptions,
  ageSupportNotice,
  guestProfileAge,
  legacyAgeChoiceOptions,
  withAgeChoice,
} from "../age-choice";
import { childStage, completedMonths, stageFromMonths } from "../baby-age";
import { childNameInSentence, childWording, preAgeWording } from "../child-wording";
import { toddlerRulesApply } from "../feature-flags";
import {
  readWardrobeReviewDismissed,
  shouldOfferWardrobeReview,
  wardrobeReviewKey,
  writeWardrobeReviewDismissed,
} from "../wardrobe-review-prompt";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
  } as unknown as Storage;
}

const originalWindow = (globalThis as { window?: unknown }).window;
beforeEach(() => {
  (globalThis as { window?: unknown }).window = { localStorage: memoryStorage() };
});
afterEach(() => {
  if (originalWindow === undefined) delete (globalThis as { window?: unknown }).window;
  else (globalThis as { window?: unknown }).window = originalWindow;
});

const DOB = "2024-06-15";
const review = (ageMonths: number | null, enabled: boolean, over: object = {}) =>
  shouldOfferWardrobeReview(
    { ageMonths, canEditWardrobe: true, sampleWardrobe: false, dismissed: false, ...over },
    enabled,
  );

/** An old trial profile saved with the "1+ years" choice and real parent data. */
function legacyStored(): Record<string, unknown> {
  return {
    ageBand: "1y+",
    dob: "2025-03-01",
    name: "Baby",
    temperaturePref: 4,
    latitude: 59.3,
    longitude: 18.1,
    locationLabel: "Stockholm",
    wardrobe: ["pants", "sweater", "rain_boots"],
    wardrobeSample: false,
    version: 3,
    wardrobeDetails: { rain_boots: { waterproof: "yes" } },
    preferences: { clothing_style: "tops", nappy_use: "no" },
    feedback: [{ rating: "cold", createdAt: "2026-01-02T08:00:00.000Z" }],
    createdAt: "2026-01-01T08:00:00.000Z",
  };
}

describe("T27 birthday boundaries", () => {
  const cases: [string, number, string, boolean][] = [
    ["2025-06-14", 11, "infant", false],
    ["2025-06-15", 12, "toddler_12_23", true],
    ["2026-06-14", 23, "toddler_12_23", true],
    ["2026-06-15", 24, "toddler_24_35", true],
    ["2027-06-14", 35, "toddler_24_35", true],
    ["2027-06-15", 36, "child_36_plus", false],
  ];
  for (const [reference, months, stage, toddler] of cases) {
    it(`${reference}: ${months} completed months is ${stage}`, () => {
      expect(completedMonths(DOB, reference)).toBe(months);
      expect(childStage(DOB, reference)).toBe(stage as ReturnType<typeof childStage>);
      expect(toddlerRulesApply(months, true)).toBe(toddler);
      // The review prompt is offered only inside the supported toddler range.
      expect(review(months, true)).toBe(toddler);
      // "child" starts on the first birthday; infants keep "baby".
      expect(childWording(months, true).noun).toBe(months >= 12 ? "child" : "baby");
      // Only an age past the supported range gets the "not covered" notice.
      expect(ageSupportNotice(stageFromMonths(months), true) !== null).toBe(months >= 36);
    });
    it(`${reference}: switch off keeps the original wording, no notice and no prompt`, () => {
      expect(childWording(months, false).noun).toBe("baby");
      expect(ageSupportNotice(stageFromMonths(months), false)).toBeNull();
      expect(review(months, false)).toBe(false);
      expect(toddlerRulesApply(months, false)).toBe(false);
    });
  }

  it("uses the exact birthday for an exact profile, never a group", () => {
    const profile = createLocalProfile("Leo", DOB);
    const age = guestProfileAge(profile, "2026-06-15", true);
    expect(age).toEqual({
      months: 24,
      stage: "toddler_24_35",
      precision: "exact",
      needsChoice: false,
    });
  });
});

describe("T27 age choices", () => {
  it("keeps the original choices while the switch is off", () => {
    expect(ageChoiceOptions(false)).toEqual(GUEST_AGE_OPTIONS);
    expect(ageChoiceOptions(false).map((o) => o.label)).toEqual([
      "Newborn (0–1 month)",
      "1–3 months",
      "3–6 months",
      "6–12 months",
      "1+ years",
    ]);
    expect(ageChoiceOptions(false).at(-1)?.comingSoon).toBe(true);
    expect(preAgeWording(false).noun).toBe("baby");
  });

  it("offers 12–23 and 24–35 months instead of '1+ years' when enabled", () => {
    const labels = ageChoiceOptions(true).map((o) => o.label);
    expect(labels).toEqual([
      "Newborn (0–1 month)",
      "1–3 months",
      "3–6 months",
      "6–11 months",
      "12–23 months",
      "24–35 months",
    ]);
    expect(ageChoiceOptions(true).some((o) => o.comingSoon)).toBe(false);
    const { label: _enabledLabel, ...enabledSix } = ageChoiceOptions(true).find(
      (o) => o.id === "6-12m",
    )!;
    const { label: _legacyLabel, ...legacySix } = GUEST_AGE_OPTIONS.find(
      (o) => o.id === "6-12m",
    )!;
    expect(enabledSix).toEqual(legacySix);
    expect(GUEST_AGE_OPTIONS.find((o) => o.id === "6-12m")?.label).toBe("6–12 months");
    expect(legacyAgeChoiceOptions()).toEqual(TODDLER_AGE_OPTIONS);
    expect(preAgeWording(true).noun).toBe("child");
  });

  it("each toddler choice lands inside its own age group and never past 35 months", () => {
    expect(childStage(dobFromAgeBand("12-23m"))).toBe("toddler_12_23");
    expect(childStage(dobFromAgeBand("24-35m"))).toBe("toddler_24_35");
    const p = createGuestProfile("24-35m");
    expect(guestProfileAge(p, new Date(), true).precision).toBe("group");
    expect(p.wardrobeSample).toBe(true);
  });
});

describe("T27 legacy '1+ years' profiles", () => {
  it("loads an old profile whole and marks its age as imprecise", () => {
    const stored = legacyStored();
    const upgraded = upgradeGuestProfile(stored);
    expect(upgraded).not.toBeNull();
    expect(upgraded!.profile).toEqual(stored as unknown as GuestProfile);
    const age = guestProfileAge(upgraded!.profile, "2026-06-15", true);
    expect(age.precision).toBe("legacy");
    expect(age.needsChoice).toBe(true);
    expect(age.months).toBeNull();
    expect(age.stage).toBe("unknown");
    expect(toddlerRulesApply(age.months, true)).toBe(false);
    // Switch off: nothing is asked and the profile works as before.
    const disabled = guestProfileAge(upgraded!.profile, "2026-06-15", false);
    expect(disabled.needsChoice).toBe(false);
    expect(disabled.months).toBe(completedMonths(upgraded!.profile.dob, "2026-06-15"));
  });

  it("choosing an age group changes only the age and keeps everything else", () => {
    const before = upgradeGuestProfile(legacyStored())!.profile;
    const after = withAgeChoice(before, "24-35m");
    const { ageBand, dob, ...rest } = after;
    const { ageBand: _oldBand, dob: _oldDob, ...restBefore } = before;
    expect(rest).toEqual(restBefore);
    expect(ageBand).toBe("24-35m");
    expect(dob).toBe(dobFromAgeBand("24-35m"));
    const age = guestProfileAge(after, new Date(), true);
    expect(age.stage).toBe("toddler_24_35");
    expect(age.precision).toBe("group");
    expect(age.needsChoice).toBe(false);
    // The input is not mutated.
    expect(before.ageBand).toBe("1y+");
  });

  it("survives a stored round trip through the choice", () => {
    window.localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(legacyStored()));
    const read = readGuestProfile()!;
    writeGuestProfile(withAgeChoice(read, "12-23m"));
    const again = readGuestProfile()!;
    expect(again.ageBand).toBe("12-23m");
    expect(again.wardrobe).toEqual(["pants", "sweater", "rain_boots"]);
    expect(again.wardrobeDetails).toEqual({ rain_boots: { waterproof: "yes" } });
    expect(again.preferences).toEqual({ clothing_style: "tops", nappy_use: "no" });
    expect(again.feedback).toEqual([{ rating: "cold", createdAt: "2026-01-02T08:00:00.000Z" }]);
    expect(again.name).toBe("Baby");
    expect(again.wardrobeSample).toBe(false);
  });

  it("never replaces a birthday the parent entered with a guessed date", () => {
    const exact = createLocalProfile("Leo", "2024-01-10");
    expect(withAgeChoice(exact, "12-23m")).toBe(exact);
    expect(withAgeChoice(exact, "24-35m").dob).toBe("2024-01-10");
  });

  it("keeps a sample wardrobe marked as a sample, never as the parent's own", () => {
    const sample = { ...createGuestProfile("1y+") };
    expect(sample.wardrobeSample).toBe(true);
    const after = withAgeChoice(sample, "12-23m");
    expect(after.wardrobeSample).toBe(true);
    expect(after.wardrobe).toEqual(sample.wardrobe);
    // The sample notice already covers it, so no extra review prompt.
    expect(review(18, true, { sampleWardrobe: true })).toBe(false);
  });
});

describe("T27 unknown age", () => {
  for (const dob of ["", "not-a-date", "2999-01-01"]) {
    it(`"${dob}" stays unknown and is never given a stage`, () => {
      const age = guestProfileAge({ dob }, "2026-06-15", true);
      expect(age).toEqual({
        months: null,
        stage: "unknown",
        precision: "unknown",
        needsChoice: false,
      });
      expect(childWording(age.months, true).noun).toBe("baby");
      expect(review(age.months, true)).toBe(false);
      expect(ageSupportNotice(age.stage, true)).toContain("No date of birth");
      expect(ageSupportNotice(age.stage, false)).toBeNull();
    });
  }
});

describe("T27 opening and saving an existing profile", () => {
  const existing = (): GuestProfile => ({
    ...(legacyStored() as unknown as GuestProfile),
    ageBand: "12-23m",
  });

  it("keeps wardrobe, garment details, preferences and ratings on save", () => {
    const before = existing();
    const after = applyLocalProfileEdit(before, {
      name: "Mila",
      dob: before.dob,
      temperaturePref: 2,
    });
    expect(after.wardrobe).toEqual(before.wardrobe);
    expect(after.wardrobeDetails).toEqual(before.wardrobeDetails);
    expect(after.preferences).toEqual(before.preferences);
    expect(after.feedback).toEqual(before.feedback);
    expect(after.wardrobeSample).toBe(false);
    expect(after.name).toBe("Mila");
    // Date untouched: the age group stays an age group.
    expect(after.ageBand).toBe("12-23m");
  });

  it("a date of birth the parent types becomes exact", () => {
    const after = applyLocalProfileEdit(existing(), { dob: "2024-02-03" });
    expect(after.ageBand).toBeUndefined();
    expect(after.dob).toBe("2024-02-03");
    expect(guestProfileAge(after, "2026-06-15", true).precision).toBe("exact");
  });

  it("is unchanged by opening (read) and saving the same values", () => {
    const stored = existing();
    window.localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(stored));
    const read = readGuestProfile()!;
    writeGuestProfile(
      applyLocalProfileEdit(read, {
        name: read.name,
        dob: read.dob,
        temperaturePref: read.temperaturePref,
      }),
    );
    expect(readGuestProfile()).toEqual(stored);
  });
});

describe("T27 wardrobe review prompt", () => {
  it("is offered only where the parent can edit clothes and hasn't dismissed it", () => {
    expect(review(18, true)).toBe(true);
    expect(review(30, true)).toBe(true);
    expect(review(18, true, { canEditWardrobe: false })).toBe(false);
    expect(review(18, true, { dismissed: true })).toBe(false);
    expect(review(8, true)).toBe(false);
    expect(review(40, true)).toBe(false);
  });

  it("remembers a dismissal per child and forgets it with the local profile", () => {
    expect(readWardrobeReviewDismissed("guest")).toBe(false);
    writeWardrobeReviewDismissed("guest");
    writeWardrobeReviewDismissed("child-a");
    expect(readWardrobeReviewDismissed("guest")).toBe(true);
    expect(readWardrobeReviewDismissed("child-b")).toBe(false);
    expect(window.localStorage.getItem(wardrobeReviewKey("child-a"))).toBe("1");
    clearGuestProfile();
    expect(readWardrobeReviewDismissed("guest")).toBe(false);
    expect(readWardrobeReviewDismissed("child-a")).toBe(true);
  });
});

describe("T27 names in sentences", () => {
  it("uses the child's name, and 'your child' for the placeholder only when older", () => {
    expect(childNameInSentence("Leo", childWording(20, true))).toBe("Leo");
    expect(childNameInSentence("Baby", childWording(20, true))).toBe("your child");
    expect(childNameInSentence("Baby", childWording(8, true))).toBe("Baby");
    expect(childNameInSentence("Baby", childWording(20, false))).toBe("Baby");
  });
});

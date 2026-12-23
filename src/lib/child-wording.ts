import { TODDLER_MIN_MONTHS, toddlerSupportEnabled } from "@/lib/feature-flags";

/**
 * Visible wording for the child (T27). "baby" is the original wording and is
 * kept for infants, unknown ages and whenever the toddler switch is off;
 * "child" is used only behind the switch, from the first birthday on.
 * Display only — it never changes stored names or data.
 */
export type ChildWording = {
  noun: "baby" | "child";
  Noun: "Baby" | "Child";
  possessive: "baby's" | "child's";
};

export const BABY_WORDING: ChildWording = { noun: "baby", Noun: "Baby", possessive: "baby's" };
export const CHILD_WORDING: ChildWording = { noun: "child", Noun: "Child", possessive: "child's" };

export function childWording(
  ageMonths: number | null | undefined,
  enabled = toddlerSupportEnabled(),
): ChildWording {
  return enabled && ageMonths != null && ageMonths >= TODDLER_MIN_MONTHS
    ? CHILD_WORDING
    : BABY_WORDING;
}

/** Wording for screens shown before any age is known (age question, first setup). */
export function preAgeWording(enabled = toddlerSupportEnabled()): ChildWording {
  return enabled ? CHILD_WORDING : BABY_WORDING;
}

/** The app's placeholder name when the parent never typed one. */
export const PLACEHOLDER_NAME = "Baby";

/** Name to use inside a sentence: the placeholder becomes "your child" for older children. */
export function childNameInSentence(name: string, wording: ChildWording): string {
  const trimmed = name.trim();
  if (wording.noun === "child" && (trimmed === "" || trimmed === PLACEHOLDER_NAME))
    return "your child";
  return trimmed || PLACEHOLDER_NAME;
}

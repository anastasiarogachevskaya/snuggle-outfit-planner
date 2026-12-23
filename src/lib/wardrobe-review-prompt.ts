import { toddlerRulesApply, toddlerSupportEnabled } from "@/lib/feature-flags";

/**
 * Dismissible "review your child's clothes" prompt on Today (T27). It only
 * points the parent at the wardrobe; it never ticks, unticks or adds items.
 * The dismissal is kept on the device per child, like the room temperature.
 */
export function wardrobeReviewKey(childId: string): string {
  return `layerly:wardrobeReviewDismissed:${childId}`;
}

export function shouldOfferWardrobeReview(
  input: {
    ageMonths: number | null | undefined;
    /** The parent can open and edit a wardrobe from here (not the sign-up trial). */
    canEditWardrobe: boolean;
    /** The sample-wardrobe notice already asks the parent to set up their own clothes. */
    sampleWardrobe: boolean;
    dismissed: boolean;
  },
  enabled = toddlerSupportEnabled(),
): boolean {
  return (
    toddlerRulesApply(input.ageMonths, enabled) &&
    input.canEditWardrobe &&
    !input.sampleWardrobe &&
    !input.dismissed
  );
}

export function readWardrobeReviewDismissed(childId: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(wardrobeReviewKey(childId)) === "1";
  } catch {
    return false;
  }
}

export function writeWardrobeReviewDismissed(childId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(wardrobeReviewKey(childId), "1");
  } catch {
    /* the prompt simply shows again next time */
  }
}

export function clearWardrobeReviewDismissed(childId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(wardrobeReviewKey(childId));
  } catch {
    /* nothing to clear */
  }
}

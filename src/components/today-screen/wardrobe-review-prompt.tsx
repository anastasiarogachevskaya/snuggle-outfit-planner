import { lightHaptic } from "@/lib/haptics";

/**
 * Dismissible invitation to look over a toddler's clothes (T27). Opening the
 * wardrobe or dismissing both hide it for good; neither changes any clothes.
 */
export function WardrobeReviewPrompt({
  childName,
  onReview,
  onDismiss,
}: {
  /** Name as it reads inside a sentence, e.g. "Leo" or "your child". */
  childName: string;
  onReview: () => void;
  onDismiss: () => void;
}) {
  return (
    <section
      aria-labelledby="wardrobe-review-title"
      className="mb-6 rounded-2xl border border-primary/15 bg-primary/5 px-4 py-4"
    >
      <h2 id="wardrobe-review-title" className="text-sm font-semibold text-ink">
        Review {childName}'s clothes
      </h2>
      <p className="mt-1 text-xs leading-relaxed text-ink/70">
        Toddlers often wear different things than babies. Check that the wardrobe matches what{" "}
        {childName} has now. Nothing is added, unticked or removed for you.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            lightHaptic();
            onReview();
          }}
          className="min-h-11 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground"
        >
          Review clothes
        </button>
        <button
          type="button"
          onClick={() => {
            lightHaptic();
            onDismiss();
          }}
          className="min-h-11 rounded-xl border border-ink/10 bg-surface px-4 text-sm font-medium text-ink/70"
        >
          Not now
        </button>
      </div>
    </section>
  );
}

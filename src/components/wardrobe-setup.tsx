import { useEffect, useState } from "react";
import {
  WARDROBE_STEPS,
  QUICK_SETUP_OWNED,
  warmthTagClasses,
  type WardrobeItem,
  type WardrobeSlug,
  type WardrobeWarmth,
} from "@/lib/wardrobe-catalog";
import { selectionHaptic } from "@/lib/haptics";
import { ClothingIcon } from "@/components/icons";
import { logEvent } from "@/lib/analytics";
import { useTempUnit } from "@/hooks/use-temp-unit";
import { localizeClothingText } from "@/lib/clothing-text";
import {
  planWardrobeSetup,
  toddlerSuggestions,
  type PlannedStep,
  type SetupAudience,
} from "@/lib/wardrobe-setup-plan";
import type { ChildPreferences } from "@/lib/child-preferences";

/**
 * The quick / detailed wardrobe setup UI, shared by the signed-in onboarding
 * and the local-first (no account) setup on iPhone so both flows stay
 * identical. Persistence is the caller's job.
 */
export type WardrobeSetupMode = "chooser" | "quick" | "detailed";

export function WardrobeSetup({
  initialSelected,
  starterBasics,
  saving = false,
  audience = "infant",
  clothingStyle = "both",
  onSave,
  onSkip,
}: {
  initialSelected?: Iterable<WardrobeSlug>;
  /** Preselect basics in Quick setup. Defaults to "only when nothing is selected". */
  starterBasics?: boolean;
  saving?: boolean;
  /** From the shared age helper + toddler switch; "infant" keeps the original setup. */
  audience?: SetupAudience;
  clothingStyle?: ChildPreferences["clothing_style"];
  onSave: (slugs: WardrobeSlug[]) => void;
  onSkip: () => void;
}) {
  const [mode, setMode] = useState<WardrobeSetupMode>("chooser");
  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState<Set<WardrobeSlug>>(() => new Set(initialSelected ?? []));
  const [prefilled, setPrefilled] = useState(false);
  // Laid out from the wardrobe as it was opened, so tiles don't jump on tap.
  const [plan] = useState<PlannedStep[]>(() =>
    planWardrobeSetup(WARDROBE_STEPS, { audience, clothingStyle, owned: initialSelected ?? [] }),
  );
  const toddler = audience === "toddler";
  const suggested = new Set<WardrobeSlug>(toddler ? toddlerSuggestions(clothingStyle) : []);

  useEffect(() => {
    // Keep a parent's existing selections; preselect basics once, only for a new wardrobe.
    // Toddler setup only suggests basics; it never ticks them.
    if (mode !== "quick" || prefilled || toddler) return;
    setPrefilled(true);
    setSelected((prev) => {
      const allow = starterBasics ?? prev.size === 0;
      return allow && prev.size === 0 ? new Set(QUICK_SETUP_OWNED) : prev;
    });
  }, [mode, prefilled, starterBasics, toddler]);

  useEffect(() => {
    logEvent("wardrobe_chooser_viewed");
  }, []);

  useEffect(() => {
    if (mode === "detailed") logEvent("wardrobe_step_viewed", { step: step + 1 });
  }, [mode, step]);

  const toggle = (slug: WardrobeSlug) => {
    selectionHaptic();
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  };

  const chooseMode = (next: Exclude<WardrobeSetupMode, "chooser">) => {
    logEvent("wardrobe_mode_chosen", { mode: next });
    setMode(next);
  };

  const switchMode = () => {
    const next = mode === "quick" ? "detailed" : "quick";
    logEvent("wardrobe_mode_chosen", { mode: next });
    setStep(0);
    setMode(next);
  };

  const modeSwitch = mode !== "chooser" && (
    <button
      onClick={switchMode}
      className="mt-3 text-xs font-medium text-primary underline underline-offset-2"
    >
      {mode === "quick" ? "Switch to detailed setup" : "Switch to quick setup"}
    </button>
  );

  const skip = () => {
    logEvent("wardrobe_mode_chosen", { mode: "skip" });
    onSkip();
  };

  if (mode === "chooser") {
    return (
      <Shell
        title="Wardrobe"
        subtitle={`Let's set up your ${toddler ? "child's" : "baby's"} wardrobe in 2 minutes.`}
      >
        <div className="mt-8 space-y-3">
          <ChoiceCard
            title="Quick setup"
            desc={
              toddler
                ? "See everyday basics on one screen. Tick only what you have."
                : "We'll preselect common basics. Edit from there."
            }
            onClick={() => chooseMode("quick")}
          />
          <ChoiceCard
            title="Detailed setup"
            desc="Go category by category. About 2 minutes."
            onClick={() => chooseMode("detailed")}
          />
          <ChoiceCard title="Skip for now" desc="You can set this up later." onClick={skip} muted />
        </div>
        <FooterNote />
      </Shell>
    );
  }

  if (mode === "quick") {
    return (
      <Shell
        title="Quick setup"
        subtitle={
          toddler
            ? "Tick what you have. Suggested items are common toddler basics—nothing is ticked for you."
            : "We preselected common items. Tap to adjust."
        }
      >
        {modeSwitch}
        <div className="mt-6 space-y-6">
          {plan.map((s) => (
            <section key={s.id}>
              <p className="text-xs font-medium uppercase tracking-widest text-primary/60 mb-3">
                {s.title}
              </p>
              <StepTiles
                step={s}
                selected={selected}
                suggested={suggested}
                onToggle={toggle}
                compact
              />
              <GuidancePanel items={[...s.primary, ...s.more]} compact />
            </section>
          ))}
        </div>
        <FooterNote />
        <div
          data-native-bottom-bar
          className="mt-6 sticky bottom-[calc(var(--safe-area-bottom)+1rem)]"
        >
          <button
            onClick={() => onSave(Array.from(selected))}
            disabled={saving}
            className="w-full rounded-2xl bg-primary text-primary-foreground py-4 font-medium shadow-lg shadow-primary/20 disabled:opacity-50"
          >
            {saving
              ? "Saving…"
              : `Save ${plan.reduce((n, s) => n + [...s.primary, ...s.more].filter((i) => selected.has(i.slug)).length, 0)} items`}
          </button>
        </div>
      </Shell>
    );
  }

  const total = plan.length;
  const current = plan[step]!;
  const isLast = step === total - 1;

  return (
    <Shell title={current.title} subtitle={current.question}>
      {modeSwitch}
      <div className="mt-4 flex items-center gap-2">
        {plan.map((_, i) => (
          <div
            key={i}
            className={"h-1 flex-1 rounded-full " + (i <= step ? "bg-primary" : "bg-black/10")}
          />
        ))}
      </div>
      <p className="mt-2 text-xs text-ink/40">
        Step {step + 1} of {total}
      </p>

      <div className="mt-6">
        <StepTiles
          key={current.id}
          step={current}
          selected={selected}
          suggested={suggested}
          onToggle={toggle}
        />
      </div>

      <GuidancePanel items={[...current.primary, ...current.more]} />

      <FooterNote />

      <div className="mt-6 flex gap-2">
        {step > 0 && (
          <button
            onClick={() => setStep(step - 1)}
            className="flex-1 rounded-2xl border border-black/10 py-3 text-sm font-medium"
          >
            Back
          </button>
        )}
        {!isLast ? (
          <button
            onClick={() => setStep(step + 1)}
            className="flex-[2] rounded-2xl bg-primary text-primary-foreground py-3 font-medium shadow-md shadow-primary/20"
          >
            Next
          </button>
        ) : (
          <button
            onClick={() => onSave(Array.from(selected))}
            disabled={saving}
            className="flex-[2] rounded-2xl bg-primary text-primary-foreground py-3 font-medium shadow-md shadow-primary/20 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Finish"}
          </button>
        )}
      </div>
      <button onClick={skip} className="mt-3 w-full text-xs text-ink/40">
        Skip for now
      </button>
    </Shell>
  );
}

function StepTiles({
  step,
  selected,
  suggested,
  onToggle,
  compact = false,
}: {
  step: PlannedStep;
  selected: Set<WardrobeSlug>;
  suggested: Set<WardrobeSlug>;
  onToggle: (slug: WardrobeSlug) => void;
  compact?: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const items = showAll ? [...step.primary, ...step.more] : step.primary;
  return (
    <>
      <div className={"grid grid-cols-2 " + (compact ? "gap-2" : "gap-3")}>
        {items.map((i) => (
          <Tile
            key={i.slug}
            label={i.label}
            hint={i.hint}
            warmth={i.warmth}
            slug={i.slug}
            selected={selected.has(i.slug)}
            suggested={suggested.has(i.slug)}
            onClick={() => onToggle(i.slug)}
            compact={compact}
          />
        ))}
      </div>
      {step.more.length > 0 && (
        <button
          onClick={() => setShowAll((v) => !v)}
          aria-expanded={showAll}
          className="mt-2 w-full rounded-xl border border-black/10 py-2 text-xs font-medium text-ink/70"
        >
          {showAll ? "Show fewer" : `View all (${step.more.length} more)`}
        </button>
      )}
    </>
  );
}

function Shell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const [unit] = useTempUnit();
  return (
    <div className="min-h-screen bg-canvas font-sans text-ink">
      <div className="mx-auto max-w-md px-6 py-8 pb-24">
        <p className="text-xs font-medium uppercase tracking-widest text-primary/70 mb-2">
          Wardrobe setup
        </p>
        <h1 className="text-3xl font-serif font-semibold">{title}</h1>
        {subtitle && (
          <p className="mt-2 text-ink/60 text-sm">{localizeClothingText(subtitle, unit)}</p>
        )}
        {children}
      </div>
    </div>
  );
}

function ChoiceCard({
  title,
  desc,
  onClick,
  muted,
}: {
  title: string;
  desc: string;
  onClick: () => void;
  muted?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={
        "w-full text-left p-5 rounded-2xl border transition-colors " +
        (muted
          ? "bg-canvas/60 border-black/5 text-ink/70"
          : "bg-surface border-black/5 hover:border-primary/30")
      }
    >
      <p className="font-medium">{title}</p>
      <p className="text-xs text-ink/50 mt-1">{desc}</p>
    </button>
  );
}

function Tile({
  label,
  hint,
  warmth,
  slug,
  selected,
  suggested,
  onClick,
  compact,
}: {
  label: string;
  hint: string;
  warmth?: WardrobeWarmth;
  slug: WardrobeSlug;
  selected: boolean;
  suggested?: boolean;
  onClick: () => void;
  compact?: boolean;
}) {
  const [unit] = useTempUnit();
  return (
    <button
      onClick={onClick}
      aria-pressed={selected}
      className={
        "relative flex h-full min-w-0 flex-col text-left rounded-2xl border transition-all " +
        (compact ? "min-h-32 p-3 " : "min-h-40 p-4 ") +
        (selected
          ? "bg-primary/5 border-primary shadow-sm"
          : "bg-surface border-black/5 hover:border-black/20")
      }
    >
      {selected && (
        <span className="absolute top-2 right-2 size-5 rounded-full bg-primary text-primary-foreground text-[10px] flex items-center justify-center">
          ✓
        </span>
      )}
      <div className={(compact ? "mb-2 " : "mb-3 ") + (selected ? "text-primary" : "text-ink/60")}>
        <ClothingIcon slug={slug} size={compact ? 28 : 34} />
      </div>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <p className={"min-w-0 font-medium leading-tight " + (compact ? "text-xs" : "text-sm")}>
          {localizeClothingText(label, unit)}
        </p>
        {warmth && (
          <span
            className={
              "shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold " +
              warmthTagClasses(warmth)
            }
          >
            {warmth}
          </span>
        )}
      </div>
      <p className="mt-2 text-[10px] leading-snug text-ink/55">
        {localizeClothingText(hint, unit)}
      </p>
      {suggested && !selected && (
        <span className="mt-2 self-start rounded-full border border-primary/30 px-1.5 py-0.5 text-[9px] font-semibold text-primary/80">
          Suggested
        </span>
      )}
    </button>
  );
}

function GuidancePanel({ items, compact = false }: { items: WardrobeItem[]; compact?: boolean }) {
  const [unit] = useTempUnit();
  const explainedItems = items.filter((item) => item.explanation);
  const hasSleepSacks = items.some((item) => item.slug.startsWith("sleep_sack_"));
  if (explainedItems.length === 0 && !hasSleepSacks) return null;

  return (
    <aside
      className={
        (compact ? "mt-3 " : "mt-4 ") + "rounded-2xl border border-primary/15 bg-primary/5 p-4"
      }
    >
      <p className="text-[10px] font-bold uppercase tracking-widest text-primary/75">
        What counts?
      </p>
      <div className="mt-2 space-y-2">
        {hasSleepSacks && (
          <p className="text-[11px] leading-relaxed text-ink/60">
            A sleep sack is a wearable blanket. TOG measures insulation: a higher rating means more
            warmth. Follow its manufacturer's clothing and room-temperature guidance.
          </p>
        )}
        {explainedItems.map((item) => (
          <p key={item.slug} className="text-[11px] leading-relaxed text-ink/60">
            <span className="font-semibold text-ink/75">
              {localizeClothingText(item.label, unit)}:{" "}
            </span>
            {localizeClothingText(item.explanation ?? "", unit)}
          </p>
        ))}
      </div>
    </aside>
  );
}

function FooterNote() {
  return (
    <p className="mt-8 text-center text-xs text-ink/40">Not sure? You can change this later.</p>
  );
}

import { useMemo, useState } from "react";
import { useTempUnit } from "@/hooks/use-temp-unit";
import { localizeClothingText } from "@/lib/clothing-text";
import type { BodyArea, ClothingRole } from "@/lib/clothing-needs";
import type { GarmentDetails } from "@/lib/garment-details";
import { lightHaptic, selectionHaptic } from "@/lib/haptics";
import type { Recommendation } from "@/lib/recommend";
import {
  assessToddlerOutfit,
  EMPTY_TODDLER_OUTFIT,
  isToddlerOutfitEmpty,
  toddlerOutfitChoices,
  type ToddlerActualOutfit,
} from "@/lib/recommend/toddler-outfit-check";
import type { OutfitVerdict } from "@/lib/recommend/warmth";
import { formatTemp, formatWind } from "@/lib/units";
import { LABEL_BY_SLUG, type WardrobeSlug } from "@/lib/wardrobe-catalog";
import { missingItemNote, type SetAsideReason } from "@/lib/wardrobe-eligibility";
import type { PanelWeather } from "./check-outfit-panel";

const ROW = "-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]";
const CHIP =
  "min-h-11 shrink-0 rounded-2xl px-5 text-[13px] transition-colors duration-150 motion-reduce:transition-none";
const CHIP_DEFAULT = `${CHIP} border border-black/10 bg-surface font-medium text-ink/60`;
const CHIP_SELECTED = `${CHIP} border-2 border-primary bg-surface font-semibold text-primary shadow-sm`;
const LABEL = "mb-3 ml-1 text-[10px] font-bold uppercase tracking-[0.15em] text-accent";

const VERDICT_CARD: Record<OutfitVerdict, string> = {
  too_cold: "bg-ink text-canvas shadow-ink/20",
  just_right: "bg-primary text-primary-foreground shadow-primary/20",
  too_warm: "bg-accent text-accent-foreground shadow-accent/20",
};

const ROLE_TEXT: Partial<Record<ClothingRole, string>> = {
  everyday: "Everyday clothing",
  sleepwear: "One-piece clothing",
  insulating: "Insulating layer",
  outerwear: "Outer layer",
  headwear: "Hat",
  neckwear: "Neck coverage",
  handwear: "Hand coverage",
  socks: "Socks",
  thermal: "Thermal layer",
};
const AREA_TEXT: Record<BodyArea, string> = {
  head: "head",
  neck: "neck",
  upper_body: "upper body",
  lower_body: "legs",
  hands: "hands",
  feet: "feet",
};

function name(slug: WardrobeSlug, unit: "C" | "F") {
  return localizeClothingText(LABEL_BY_SLUG[slug], unit);
}

function SingleRow<T extends WardrobeSlug | "none">({
  label,
  options,
  value,
  onChange,
  emptyNote,
}: {
  label: string;
  options: readonly WardrobeSlug[];
  value: T;
  onChange: (slug: T) => void;
  emptyNote?: string;
}) {
  const [unit] = useTempUnit();
  return (
    <section>
      <h3 className={LABEL}>{label}</h3>
      <div className={ROW}>
        <button
          type="button"
          aria-pressed={value === "none"}
          className={value === "none" ? CHIP_SELECTED : CHIP_DEFAULT}
          onClick={() => {
            selectionHaptic();
            onChange("none" as T);
          }}
        >
          None
        </button>
        {options.map((slug) => (
          <button
            type="button"
            key={slug}
            aria-pressed={value === slug}
            className={value === slug ? CHIP_SELECTED : CHIP_DEFAULT}
            onClick={() => {
              selectionHaptic();
              onChange(slug as T);
            }}
          >
            {name(slug, unit)}
          </button>
        ))}
      </div>
      {options.length === 0 && emptyNote && <p className="mt-2 text-xs text-ink/55">{emptyNote}</p>}
    </section>
  );
}

function MultiRow({
  label,
  hint,
  options,
  values,
  onChange,
}: {
  label: string;
  hint: string;
  options: readonly WardrobeSlug[];
  values: WardrobeSlug[];
  onChange: (slugs: WardrobeSlug[]) => void;
}) {
  const [unit] = useTempUnit();
  const toggle = (slug: WardrobeSlug) => {
    selectionHaptic();
    onChange(values.includes(slug) ? values.filter((item) => item !== slug) : [...values, slug]);
  };
  return (
    <section>
      <h3 className={LABEL}>{label}</h3>
      <p className="-mt-2 mb-3 ml-1 text-[11px] leading-relaxed text-ink/50">{hint}</p>
      <div className={ROW}>
        <button
          type="button"
          aria-pressed={values.length === 0}
          className={values.length === 0 ? CHIP_SELECTED : CHIP_DEFAULT}
          onClick={() => {
            selectionHaptic();
            onChange([]);
          }}
        >
          None
        </button>
        {options.map((slug) => (
          <button
            type="button"
            key={slug}
            aria-pressed={values.includes(slug)}
            className={values.includes(slug) ? CHIP_SELECTED : CHIP_DEFAULT}
            onClick={() => toggle(slug)}
          >
            {name(slug, unit)}
          </button>
        ))}
      </div>
    </section>
  );
}

function AssessmentCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-black/5 bg-canvas/60 p-4">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-primary/70">
        {title}
      </h3>
      <div className="space-y-1.5 text-xs leading-relaxed text-ink/70">{children}</div>
    </section>
  );
}

export function ToddlerOutfitPanel({
  rec,
  owned,
  setAside,
  details,
  ageMonths,
  weather,
  onBack,
}: {
  rec: Recommendation;
  owned: Set<WardrobeSlug>;
  setAside?: ReadonlyMap<WardrobeSlug, SetAsideReason>;
  details?: ReadonlyMap<WardrobeSlug, Partial<GarmentDetails>>;
  ageMonths: number | null;
  weather?: PanelWeather;
  onBack: () => void;
}) {
  const [actual, setActual] = useState<ToddlerActualOutfit>(EMPTY_TODDLER_OUTFIT);
  const [unit] = useTempUnit();
  const choices = useMemo(
    () => toddlerOutfitChoices({ owned, details, ageMonths }),
    [owned, details, ageMonths],
  );
  const started = !isToddlerOutfitEmpty(actual);
  const assessment = useMemo(
    () =>
      started ? assessToddlerOutfit(rec, actual, { owned, setAside, details, ageMonths }) : null,
    [started, rec, actual, owned, setAside, details, ageMonths],
  );

  const setSingle = <
    K extends "base" | "onePiece" | "bottom" | "mid" | "hat" | "socks" | "footwear",
  >(
    key: K,
    value: ToddlerActualOutfit[K],
  ) => setActual((current) => ({ ...current, [key]: value }));

  const unresolved = Boolean(
    assessment &&
    (assessment.warmth.verdict !== "just_right" ||
      assessment.coverageGaps.length ||
      assessment.rain?.gaps.length ||
      assessment.rain?.unsupported.length ||
      assessment.footwear?.gaps.length ||
      assessment.missingTransportExtras.length),
  );
  const copy = assessment
    ? assessment.warmth.verdict === "too_cold"
      ? {
          title: "A bit too light",
          body: "The assessed clothing warmth is below today's recommendation.",
        }
      : assessment.warmth.verdict === "too_warm"
        ? {
            title: "A bit too warm",
            body: "The assessed clothing warmth is above today's recommendation.",
          }
        : unresolved
          ? {
              title: "Warmth looks right; other needs remain",
              body: "Review coverage, waterproofing, footwear and ride equipment separately below.",
            }
          : {
              title: "Looks right, with limits",
              body: "The assessed warmth and required coverage look right. This isn't a full suitability verdict.",
            }
    : null;

  const missingReference = [
    ...new Map(assessment?.referenceMissing.map((g) => [g.slug, g]) ?? []).values(),
  ];

  return (
    <section className="mb-10">
      <div className="w-full max-w-full overflow-hidden rounded-[32px] border border-black/5 bg-surface p-6 shadow-sm">
        <button
          type="button"
          onClick={() => {
            lightHaptic();
            onBack();
          }}
          className="mb-4 text-xs font-medium text-primary"
        >
          ← Back to recommendation
        </button>
        <header className="mb-6 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-serif text-3xl font-semibold leading-none">Layer up</h1>
            <p className="mt-2 text-[10px] font-bold uppercase tracking-[0.2em] text-accent">
              Toddler outfit check
            </p>
          </div>
          {weather && (
            <div className="shrink-0 text-right">
              <div className="text-2xl font-semibold tracking-tight">
                {formatTemp(weather.tempC, unit)}
              </div>
              <div className="mt-0.5 text-[9px] font-medium uppercase tracking-wider text-accent">
                Feels like {formatTemp(weather.feelsLikeC, unit)} ·{" "}
                {formatWind(weather.windKph, unit)}
              </div>
            </div>
          )}
        </header>

        <div
          aria-live="polite"
          className={`mb-6 rounded-[2rem] p-5 ${
            assessment
              ? `shadow-lg ${VERDICT_CARD[assessment.warmth.verdict]}`
              : "border border-dashed border-primary/25 bg-primary/5 text-ink"
          }`}
        >
          <p className="mb-3 text-[10px] font-bold uppercase tracking-widest opacity-80">
            Current assessment
          </p>
          {copy ? (
            <>
              <p className="text-xl font-semibold leading-tight">{copy.title}</p>
              <p className="mt-1.5 text-xs leading-relaxed opacity-90">{copy.body}</p>
            </>
          ) : (
            <>
              <p className="text-xl font-semibold leading-tight">Start picking</p>
              <p className="mt-1.5 text-xs leading-relaxed text-ink/60">
                Choose what your toddler is wearing. Each need is checked separately.
              </p>
            </>
          )}
        </div>

        {assessment && (
          <div className="mb-7 space-y-3">
            <AssessmentCard title="Warmth">
              <p>
                {assessment.warmth.verdict === "just_right"
                  ? "Within the existing warmth range."
                  : assessment.warmth.verdict === "too_cold"
                    ? "Below the existing warmth range."
                    : "Above the existing warmth range."}
              </p>
              {assessment.warmth.unassessedRain.length > 0 && (
                <p>Selected rain-layer warmth is unknown and was not counted as zero.</p>
              )}
            </AssessmentCard>

            <AssessmentCard title="Required coverage">
              {assessment.coverageGaps.length === 0 ? (
                <p>Required broad body areas are covered.</p>
              ) : (
                <ul className="list-inside list-disc">
                  {assessment.coverageGaps.map((gap) => (
                    <li key={`${gap.role}/${gap.area}`}>
                      {ROLE_TEXT[gap.role] ?? gap.role} for {AREA_TEXT[gap.area]} is missing.
                    </li>
                  ))}
                </ul>
              )}
              {missingReference.map((garment) => (
                <p key={garment.slug}>
                  Recommended {name(garment.slug as WardrobeSlug, unit)}:{" "}
                  {missingItemNote(garment.slug as WardrobeSlug, setAside)}.
                </p>
              ))}
            </AssessmentCard>

            {assessment.rain && (
              <AssessmentCard title="Waterproofing">
                {assessment.rain.required.length === 0 ? (
                  <p>No wearable rain protection is required for this outing.</p>
                ) : (
                  <ul className="list-inside list-disc">
                    {assessment.rain.areas.map((area) => (
                      <li key={area.area}>
                        {AREA_TEXT[area.area]}: {area.status}
                        {area.slug ? ` — ${name(area.slug, unit)}` : ""}.
                      </li>
                    ))}
                  </ul>
                )}
                {assessment.rain.unsupported.map((stack) => (
                  <p key={`${stack.shell}/${stack.warmLayer}`}>
                    Unsupported combination: {name(stack.shell, unit)} over{" "}
                    {name(stack.warmLayer, unit)}. Layerly hasn't assessed how those layers fit or
                    feel together.
                  </p>
                ))}
              </AssessmentCard>
            )}

            {assessment.footwear && (
              <AssessmentCard title="Walking footwear">
                <p>
                  {assessment.footwear.selected
                    ? `${name(assessment.footwear.selected, unit)} selected; waterproofing ${assessment.footwear.waterproof.replace("_", " ")}.`
                    : "No eligible walking footwear selected."}
                </p>
                {assessment.footwear.gaps.map((gap) => (
                  <p key={`${gap.kind}/${gap.slug}`}>
                    {gap.kind === "missing_footwear"
                      ? `${name(gap.slug, unit)} or another eligible pair is still needed.`
                      : gap.status === "unmet"
                        ? `${name(gap.slug, unit)} are marked not waterproof.`
                        : `${name(gap.slug, unit)} aren't confirmed waterproof.`}
                  </p>
                ))}
              </AssessmentCard>
            )}

            {assessment.missingTransportExtras.length > 0 && (
              <AssessmentCard title="For the ride">
                <p>
                  Still needed:{" "}
                  {assessment.missingTransportExtras.map((slug) => name(slug, unit)).join(", ")}.
                  Transport equipment is separate from worn clothing.
                </p>
              </AssessmentCard>
            )}

            <AssessmentCard title="Assessment limits">
              <ul className="list-inside list-disc">
                {assessment.limitations.map((limitation) => (
                  <li key={limitation}>{limitation}</li>
                ))}
              </ul>
            </AssessmentCard>
          </div>
        )}

        <div className="space-y-7">
          <SingleRow
            label="Bodysuit or top"
            options={choices.base}
            value={actual.base}
            onChange={(v) => setSingle("base", v)}
          />
          <SingleRow
            label="One-piece / romper"
            options={choices.onePiece}
            value={actual.onePiece}
            onChange={(v) => setSingle("onePiece", v)}
          />
          <SingleRow
            label="Everyday bottoms"
            options={choices.bottom}
            value={actual.bottom}
            onChange={(v) => setSingle("bottom", v)}
            emptyNote="No eligible everyday bottoms. Thermal-only wool leggings stay out of this row."
          />
          <SingleRow
            label="Mid layer"
            options={choices.mid}
            value={actual.mid}
            onChange={(v) => setSingle("mid", v)}
          />
          <MultiRow
            label="Outer & rain layers"
            hint="Rain pants stay separate from everyday trousers. One-piece garments appear once; unsupported stacks are flagged above."
            options={choices.outer}
            values={actual.outer}
            onChange={(outer) => setActual((current) => ({ ...current, outer }))}
          />
          <SingleRow
            label="Hat"
            options={choices.hat}
            value={actual.hat}
            onChange={(v) => setSingle("hat", v)}
          />
          <SingleRow
            label="Socks"
            options={choices.socks}
            value={actual.socks}
            onChange={(v) => setSingle("socks", v)}
          />
          {rec.footwear && (
            <SingleRow
              label="Walking footwear"
              options={choices.footwear}
              value={actual.footwear}
              onChange={(v) => setSingle("footwear", v)}
              emptyNote="No owned, available walking shoes or boots. Missing footwear stays unresolved."
            />
          )}
          {owned.has("mittens") && (
            <SingleRow
              label="Mittens"
              options={["mittens"]}
              value={actual.mittens ? "mittens" : "none"}
              onChange={(v) => setActual((current) => ({ ...current, mittens: v === "mittens" }))}
            />
          )}

          {(rec.transportExtras.length > 0 || rec.optionalTransportExtras.length > 0) && (
            <section>
              <h3 className={LABEL}>For the ride</h3>
              <p className="-mt-2 mb-3 ml-1 text-[11px] text-ink/50">
                Equipment only; never counted as worn clothing.
              </p>
              <div className="grid grid-cols-2 gap-3">
                {[...rec.transportExtras, ...rec.optionalTransportExtras].map((item) => {
                  const eligible = owned.has(item.slug);
                  const selected = actual.transportExtras.includes(item.slug);
                  return (
                    <button
                      type="button"
                      key={item.slug}
                      disabled={!eligible}
                      aria-pressed={selected}
                      onClick={() => {
                        selectionHaptic();
                        setActual((current) => ({
                          ...current,
                          transportExtras: selected
                            ? current.transportExtras.filter((slug) => slug !== item.slug)
                            : [...current.transportExtras, item.slug],
                        }));
                      }}
                      className={`min-h-14 rounded-2xl border p-4 text-left text-xs font-semibold ${
                        selected
                          ? "border-primary/20 bg-primary/5 text-primary"
                          : "border-black/10 bg-surface text-ink/70"
                      } disabled:cursor-not-allowed disabled:opacity-50`}
                    >
                      {name(item.slug, unit)}
                      {!eligible && (
                        <span className="mt-1 block text-[10px] font-normal">
                          {missingItemNote(item.slug, setAside)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            lightHaptic();
            onBack();
          }}
          className="mt-8 w-full rounded-2xl bg-primary py-4 font-medium text-primary-foreground shadow-md shadow-primary/20"
        >
          Done
        </button>
      </div>
    </section>
  );
}

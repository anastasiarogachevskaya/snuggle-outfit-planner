import { type recommend } from "@/lib/recommend";
import { type WardrobeSlug } from "@/lib/wardrobe-catalog";
import { useTempUnit } from "@/hooks/use-temp-unit";
import { localizeClothingText } from "@/lib/clothing-text";
import { ClothingIcon } from "@/components/icons";
import { missingItemNote, type SetAsideReason } from "@/lib/wardrobe-eligibility";
import { FOOTWEAR_WARMTH_SHORT } from "@/lib/recommend/footwear";
import {
  laterChangeKey,
  laterChangeText,
  packingItemNote,
  preparedOutfitView,
  protectionNeeds,
} from "@/lib/recommend/outfit-result-view";

export function OutfitResult({
  rec,
  owned,
  setAside,
  onOpenWardrobe,
  clothingLabel = "Baby clothing",
}: {
  rec: NonNullable<ReturnType<typeof recommend>>;
  owned: Set<WardrobeSlug>;
  setAside?: ReadonlyMap<WardrobeSlug, SetAsideReason>;
  onOpenWardrobe: () => void;
  /** "Clothing" only for toddlers behind the toddler switch. */
  clothingLabel?: string;
}) {
  const [unit] = useTempUnit();
  // Walking footwear is its own role (T14): shown apart from socks/accessories.
  const fw = rec.footwear;
  const footwearSlug = fw ? (fw.selected ?? fw.missingSlug) : null;
  const accessories = rec.accessories.filter((a) => a.slug !== footwearSlug);
  const footwearItem = footwearSlug
    ? rec.accessories.find((a) => a.slug === footwearSlug)
    : undefined;
  const rainAdded = new Set<string>(rec.rainProtection?.added ?? []);
  const preparation = rec.outingPreparation;
  const preparationView = preparedOutfitView(rec, unit);
  const openNeeds = preparationView?.openNeeds ?? protectionNeeds(rec, unit);
  const resultNotes = [...rec.notes, ...(preparation?.notes ?? [])];
  return (
    <section className="mb-10">
      <div className="w-full max-w-full overflow-hidden bg-surface rounded-[32px] p-7 shadow-sm border border-black/5">
        <h1 className="text-3xl font-serif font-semibold mb-2">
          {rec.babyClothing.length >= 3
            ? "Go with layers."
            : rec.babyClothing.length === 2
              ? "Keep it light."
              : "Just the basics."}
        </h1>
        <p className="text-ink/60 leading-relaxed mb-4">{localizeClothingText(rec.reason, unit)}</p>
        {resultNotes.length > 0 && (
          <div className="space-y-2 mb-6">
            {resultNotes.map((n, i) => (
              <p key={i} className="text-xs text-ink/70 border-l-2 border-accent/40 pl-3">
                {localizeClothingText(n, unit)}
              </p>
            ))}
          </div>
        )}

        {preparation ? (
          <h2 className="text-[11px] font-medium uppercase tracking-widest text-primary/60 mb-2">
            Wear now
          </h2>
        ) : (
          <p className="text-[11px] font-medium uppercase tracking-widest text-primary/60 mb-2">
            {clothingLabel}
          </p>
        )}
        <div className="space-y-3">
          {rec.babyClothing.map((l) => {
            const isSynthetic = l.slug === "diaper_only";
            const isOwned = !isSynthetic && owned.has(l.slug as WardrobeSlug);
            return (
              <Row
                key={l.slot + l.slug}
                slug={isSynthetic ? undefined : (l.slug as WardrobeSlug)}
                chip={l.slot === "thermal" ? "THM" : l.slot.slice(0, 3).toUpperCase()}
                label={localizeClothingText(l.label, unit)}
                sub={
                  [
                    rainAdded.has(l.slug) ? "Rain layer" : undefined,
                    l.usingLabel
                      ? `Using your ${localizeClothingText(l.usingLabel, unit)}`
                      : !isSynthetic && !isOwned
                        ? missingItemNote(l.slug as WardrobeSlug, setAside)
                        : undefined,
                  ]
                    .filter(Boolean)
                    .join(" · ") || undefined
                }
                dim={!isSynthetic && !isOwned}
              />
            );
          })}
          {accessories.map((a) => (
            <Row
              key={"acc-" + a.slug}
              slug={a.slug}
              chip="+"
              label={localizeClothingText(a.label, unit)}
              sub={
                a.usingLabel
                  ? `Using your ${localizeClothingText(a.usingLabel, unit)}`
                  : !owned.has(a.slug)
                    ? missingItemNote(a.slug, setAside)
                    : undefined
              }
              accent
              dim={!owned.has(a.slug)}
            />
          ))}
        </div>

        {footwearItem && (
          <>
            {preparation ? (
              <h3 className="mt-6 text-[11px] font-medium uppercase tracking-widest text-primary/60 mb-2">
                Footwear
              </h3>
            ) : (
              <p className="mt-6 text-[11px] font-medium uppercase tracking-widest text-primary/60 mb-2">
                Footwear
              </p>
            )}
            <Row
              slug={footwearItem.slug}
              chip="FT"
              label={localizeClothingText(footwearItem.label, unit)}
              sub={
                footwearItem.usingLabel
                  ? `Using your ${localizeClothingText(footwearItem.usingLabel, unit)}`
                  : !owned.has(footwearItem.slug)
                    ? missingItemNote(footwearItem.slug, setAside)
                    : undefined
              }
              dim={!owned.has(footwearItem.slug)}
            />
            <p className="mt-2 text-xs text-ink/60" data-testid="footwear-warmth">
              {FOOTWEAR_WARMTH_SHORT}
              {fw?.selected ? " — not chosen by temperature." : "."}
            </p>
          </>
        )}

        {rec.transportExtras.length > 0 && (
          <>
            {preparation ? (
              <h2 className="mt-6 text-[11px] font-medium uppercase tracking-widest text-primary/60 mb-2">
                {rec.walkingWarmth ? "For the ride" : "Transport extras"}
              </h2>
            ) : (
              <p className="mt-6 text-[11px] font-medium uppercase tracking-widest text-primary/60 mb-2">
                {rec.walkingWarmth ? "For the ride" : "Transport extras"}
              </p>
            )}
            {rec.walkingWarmth && (
              <p className="mb-2 text-xs text-ink/60">
                Equipment for the {rideName(rec.walkingWarmth.transport)}, not worn clothing. The
                clothes above are chosen for walking.
              </p>
            )}
            <div className="space-y-3">
              {rec.transportExtras.map((a) => (
                <Row
                  key={"tx-" + a.slug}
                  slug={a.slug}
                  chip="+"
                  label={localizeClothingText(a.label, unit)}
                />
              ))}
            </div>
          </>
        )}

        {preparation &&
          preparationView &&
          (preparationView.availablePacking.length > 0 || preparation.spareSuggestion) && (
            <section aria-label="Take along" className="mt-6">
              <h2 className="text-[11px] font-medium uppercase tracking-widest text-primary/60 mb-2">
                Take along
              </h2>
              {preparationView.availablePacking.length > 0 && (
                <div className="space-y-3">
                  {preparationView.availablePacking.map((item) => (
                    <Row
                      key={`pack-${item.category}-${item.slug}`}
                      slug={item.slug}
                      chip="PACK"
                      label={localizeClothingText(item.label, unit)}
                      sub={packingItemNote(item, unit)}
                      accent
                    />
                  ))}
                </div>
              )}
              {preparation.spareSuggestion && (
                <p className="mt-4 text-xs text-ink/60 border-l-2 border-accent/40 pl-3">
                  {localizeClothingText(preparation.spareSuggestion, unit)}
                </p>
              )}
            </section>
          )}

        {preparation && preparation.changes.length > 0 && (
          <section aria-label="Later change" className="mt-6">
            <h2 className="text-[11px] font-medium uppercase tracking-widest text-primary/60 mb-2">
              Later change
            </h2>
            <ul className="space-y-2">
              {preparation.changes.map((change) => (
                <li
                  key={laterChangeKey(change)}
                  className="text-sm text-ink/80 bg-primary/5 border border-primary/10 rounded-2xl px-4 py-3 break-words"
                >
                  {laterChangeText(change, unit)}
                </li>
              ))}
            </ul>
          </section>
        )}

        {openNeeds.length > 0 &&
          (preparation ? (
            <section aria-label="Still open" className="mt-6">
              <h2 className="text-[11px] font-medium uppercase tracking-widest text-accent/70 mb-2">
                Still open
              </h2>
              <ul className="space-y-2">
                {openNeeds.map((n) => (
                  <li
                    key={n}
                    className="text-sm text-ink/80 bg-accent/5 border border-accent/10 rounded-2xl px-4 py-3 break-words"
                  >
                    {n}
                  </li>
                ))}
              </ul>
            </section>
          ) : (
            <>
              <p className="mt-6 text-[11px] font-medium uppercase tracking-widest text-accent/70 mb-2">
                Still open
              </p>
              <ul className="space-y-2">
                {openNeeds.map((n) => (
                  <li
                    key={n}
                    className="text-sm text-ink/80 bg-accent/5 border border-accent/10 rounded-2xl px-4 py-3"
                  >
                    {n}
                  </li>
                ))}
              </ul>
            </>
          ))}

        {rec.sleepAccessories.length > 0 && (
          <>
            <p className="mt-6 text-[11px] font-medium uppercase tracking-widest text-primary/60 mb-2">
              Sleep accessories
            </p>
            <div className="space-y-3">
              {rec.sleepAccessories.map((a) => (
                <Row
                  key={"sleep-" + a.slug}
                  slug={a.slug}
                  chip="ZZ"
                  label={localizeClothingText(a.label, unit)}
                />
              ))}
            </div>
          </>
        )}

        {rec.safetyAdvice.length > 0 && (
          <>
            <p className="mt-6 text-[11px] font-medium uppercase tracking-widest text-accent/70 mb-2">
              Weather safety
            </p>
            <div className="space-y-2">
              {rec.safetyAdvice.map((s, i) => (
                <p
                  key={i}
                  className="text-sm text-ink/80 bg-accent/5 border border-accent/10 rounded-2xl px-4 py-3"
                >
                  {localizeClothingText(s, unit)}
                </p>
              ))}
            </div>
          </>
        )}

        {rec.missingHelpfulItems.length > 0 && (
          <>
            <p className="mt-6 text-[11px] font-medium uppercase tracking-widest text-accent/70 mb-2">
              Suggested for next time
            </p>
            <div className="space-y-3">
              {rec.missingHelpfulItems.map((a) => (
                <Row
                  key={"miss-" + a.slug}
                  slug={a.slug}
                  chip="?"
                  label={localizeClothingText(a.label, unit)}
                  sub={setAside?.has(a.slug) ? missingItemNote(a.slug, setAside) : undefined}
                  accent
                  dim
                />
              ))}
            </div>
            <p className="mt-3 text-xs text-ink/50">
              <button onClick={onOpenWardrobe} className="underline">
                Add to wardrobe
              </button>{" "}
              when you have them.
            </p>
          </>
        )}
      </div>
    </section>
  );
}

function Row({
  chip,
  label,
  sub,
  accent,
  dim,
  slug,
}: {
  chip: string;
  label: string;
  sub?: string;
  accent?: boolean;
  dim?: boolean;
  slug?: WardrobeSlug;
}) {
  return (
    <div
      className={
        "flex min-w-0 items-center gap-4 p-3 bg-canvas/60 rounded-2xl " + (dim ? "opacity-60" : "")
      }
    >
      <div
        className={
          "size-10 shrink-0 bg-white rounded-lg border border-black/5 flex items-center justify-center " +
          (accent ? "text-accent" : "text-primary")
        }
      >
        {slug ? (
          <ClothingIcon slug={slug} size={22} />
        ) : (
          <span className="text-xs font-medium">{chip}</span>
        )}
      </div>
      <div className="min-w-0">
        <p className="break-words text-sm font-medium">{label}</p>
        {sub && <p className="break-words text-xs text-ink/60">{sub}</p>}
      </div>
    </div>
  );
}

function rideName(t: string): string {
  return t === "sitting-stroller" ? "stroller" : t;
}

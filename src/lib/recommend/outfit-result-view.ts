import { localizeClothingText } from "../clothing-text";
import type { Recommendation } from "../recommend";
import { LABEL_BY_SLUG, type WardrobeSlug } from "../wardrobe-catalog";
import { unassessedWarmth } from "./warmth";
import { footwearWarmthText } from "./footwear";
import type {
  ChangeGarment,
  LaterChange,
  LaterProtectionNeed,
  PackingItem,
} from "./outing-preparation";

type TextUnit = Parameters<typeof localizeClothingText>[1];

export type PreparedOutfitView = {
  /** Only eligible owned items are actionable packing rows. */
  availablePacking: PackingItem[];
  /** Later needs that cannot be packed remain visible as unresolved. */
  unresolvedPacking: PackingItem[];
  openNeeds: string[];
};

const garmentName = (slug: WardrobeSlug, unit: TextUnit) =>
  localizeClothingText((LABEL_BY_SLUG[slug] ?? slug).toLowerCase(), unit);

const changeName = (item: ChangeGarment, unit: TextUnit) =>
  localizeClothingText((item.usingLabel ?? item.label).toLowerCase(), unit);

export function laterChangeKey(change: LaterChange): string {
  return `${change.kind}-${change.role}-${change.from?.slug ?? ""}-${change.to?.slug ?? ""}`;
}

export function laterChangeText(change: LaterChange, unit: TextUnit): string {
  // Forecast periods can overlap; don't imply a more precise start time.
  const timing = change.reasons.includes("rain") ? "Possible rain period" : "Later";
  if (change.kind === "replace" && change.from && change.to)
    return `${timing}: replace ${changeName(change.from, unit)} with ${changeName(change.to, unit)}.`;
  if (change.kind === "remove" && change.from)
    return `${timing}: remove ${changeName(change.from, unit)}.`;
  if (change.to) return `${timing}: add ${changeName(change.to, unit)}.`;
  return `${timing}: outfit change.`;
}

export function laterProtectionKey(need: LaterProtectionNeed): string {
  return `${need.kind}-${need.slug}-${need.status}-${need.notLayeredOver}`;
}

export function laterProtectionText(need: LaterProtectionNeed, unit: TextUnit): string {
  const name = garmentName(need.slug, unit);
  const status =
    need.status === "unmet" ? "is marked not waterproof" : "isn't confirmed waterproof";
  const subject = need.kind === "footwear" ? "Later footwear" : "Later rain protection";
  const layering = need.notLayeredOver
    ? " Layerly doesn't add a rain shell over this warm layer."
    : "";
  return `${subject}: your ${name} ${status}.${layering}`;
}

function availabilityText(item: PackingItem): string {
  if (item.availability === "not_owned") return "not in your wardrobe";
  if (item.availability === "outgrown") return "marked outgrown in your wardrobe";
  if (item.availability === "temporarily_unavailable")
    return "marked temporarily unavailable in your wardrobe";
  return "available";
}

export function packingItemNote(item: PackingItem, unit: TextUnit): string {
  return [
    item.category === "transport" ? "For the ride" : undefined,
    item.usingLabel ? `Using your ${localizeClothingText(item.usingLabel, unit)}` : undefined,
    item.protection === "confirmed" ? "Waterproofing confirmed" : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
}

function unresolvedPackingText(item: PackingItem, unit: TextUnit): string {
  return localizeClothingText(`Later need: ${item.label} is ${availabilityText(item)}.`, unit);
}

const STATUS_TEXT = {
  unconfirmed: "isn't confirmed waterproof",
  unmet: "is marked not waterproof",
} as const;

const AREA_TEXT: Record<string, string> = { upper_body: "upper body", lower_body: "legs" };

/**
 * Departure needs still open in the shared recommendation, worded for
 * parents: protection gaps, plus footwear warmth, which is never assessed
 * whenever walking footwear is part of the result (any ground, any pair).
 */
export function protectionNeeds(rec: Recommendation, unit: TextUnit): string[] {
  const out: string[] = [];
  if (rec.footwear)
    out.push(
      localizeClothingText(
        footwearWarmthText(rec.footwear, (slug) => garmentName(slug, unit)),
        unit,
      ),
    );
  for (const gap of rec.footwear?.gaps ?? []) {
    if (gap.kind === "waterproofing")
      out.push(
        `Waterproof footwear: your ${garmentName(gap.slug, unit)} ${STATUS_TEXT[gap.status]}.`,
      );
    else if (gap.waterproofRequired) out.push("Waterproof footwear: none available to use.");
  }
  for (const gap of rec.rainProtection?.gaps ?? []) {
    const areas = gap.areas.map((area) => AREA_TEXT[area] ?? area).join(" and ");
    if (gap.kind === "waterproofing")
      out.push(
        `Rain cover for ${areas}: your ${garmentName(gap.slug, unit)} ${STATUS_TEXT[gap.status]}.`,
      );
    else out.push(`Rain cover for ${areas}: no ${garmentName(gap.slug, unit)} available to use.`);
  }
  return out;
}

/**
 * Presentation-only view of T20's structured result. It never selects clothes,
 * infers ownership or changes warmth/protection decisions.
 */
export function preparedOutfitView(rec: Recommendation, unit: TextUnit): PreparedOutfitView | null {
  const preparation = rec.outingPreparation;
  if (!preparation) return null;

  const availablePacking = preparation.packing.filter((item) => item.availability === "available");
  const unresolvedPacking = preparation.packing.filter((item) => item.availability !== "available");
  const openNeeds = [
    ...protectionNeeds(rec, unit),
    ...preparation.protection.map((need) => laterProtectionText(need, unit)),
    ...unresolvedPacking.map((item) => unresolvedPackingText(item, unit)),
  ];

  if (preparation.coverage === "unavailable") {
    openNeeds.push(
      "Forecast: no covered periods were available, so later clothing and protection weren't assessed.",
    );
  } else if (preparation.coverage !== "complete") {
    openNeeds.push(
      "Forecast: only covered periods were checked, so the full outing isn't fully assessed.",
    );
  }

  const unknownWarmth = new Set<WardrobeSlug>([
    ...unassessedWarmth(rec),
    ...preparation.changes.flatMap((change) =>
      change.to?.warmth === "unknown" ? [change.to.slug] : [],
    ),
  ]);
  for (const slug of unknownWarmth) {
    openNeeds.push(
      `Unassessed warmth: Layerly doesn't know how much warmth ${garmentName(slug, unit)} adds.`,
    );
  }

  if (rec.walkingWarmth?.notJudged.includes("riding_warmth_of_walking_outfit")) {
    openNeeds.push("Riding warmth: the walking outfit hasn't been assessed for the riding part.");
  }
  if (rec.walkingWarmth?.notJudged.includes("carried_overheating")) {
    openNeeds.push("Carrying warmth: overheating while being carried hasn't been assessed.");
  }

  return {
    availablePacking,
    unresolvedPacking,
    openNeeds: [...new Set(openNeeds.map((text) => localizeClothingText(text, unit)))],
  };
}

/**
 * Walking footwear for toddlers (T14).
 *
 * Applies only on the gated toddler path (12–35 months, toddler switch on,
 * not asleep) for an outdoor walk whose movement the parent *stated* as
 * gentle walking, active play or mixed. Walking is never inferred from age
 * or from "no transport"; a stroller/carrier walk without a stated movement
 * keeps its seated/carried meaning, while "mixed" with a stroller still
 * needs walking footwear.
 *
 * Rules:
 *   - Footwear is its own role, separate from socks (socks keep their rule).
 *   - Candidates: walking shoes, rain boots, winter boots. Booties never
 *     satisfy a walking need and are never substituted.
 *   - Only owned and available items are used; at most one is chosen.
 *   - Protection is the parent's stated detail only. Footwear type, name or
 *     catalogue hint ("Waterproof boots for puddles") is never taken as a
 *     waterproof or insulation claim; "unknown" stays unknown.
 *   - Wet or snowy ground asks for waterproofing (stated "yes" first).
 *     No temperature cutoff, warmth score or activity offset is used.
 *
 * Three things are kept apart (T14A):
 *   1. Ownership and availability: `selected`, `missingSlug`, `unusable`.
 *      A pair with weak or unstated protection is still owned and available.
 *   2. Protection confirmation: `protection` (as stated) and `waterproof`
 *      (confirmed / unconfirmed / unmet). Only a stated "yes" confirms.
 *   3. What is still unresolved: `gaps` — a missing garment, or an
 *      unconfirmed/unmet waterproofing need beside the owned pair chosen.
 *   A waterproof answer covers waterproofing only; insulation, grip and
 *   overall suitability are never judged (`notJudged`).
 *
 * Footwear warmth (T28A): never assessed, on any ground and at any
 * temperature. `warmth` says so in every result, lists the other owned,
 * available pairs, and records that the pick came from a fixed type order
 * (after stated waterproofing on wet/snowy ground) — not from temperature.
 * Stated insulation is carried as stated and never turned into a verdict.
 *
 * Policy gaps (not decided here):
 *   - No rule says when footwear must be insulated, so temperature never
 *     changes the choice; snowy ground prefers winter boots by type only.
 *     Which owned pair suits the temperature stays the parent's decision.
 *   - Without a stated ground, waterproofing isn't considered.
 */
import { toddlerOutfitRulesApply } from "../feature-flags";
import type { GarmentDetails } from "../garment-details";
import type { GroundCondition, OutingContext, OutingMovement } from "../outing-context";
import { LABEL_BY_SLUG, type WardrobeSlug } from "../wardrobe-catalog";
import type { SetAsideReason } from "../wardrobe-eligibility";

export const WALKING_FOOTWEAR_SLUGS = ["everyday_shoes", "rain_boots", "winter_boots"] as const;
export type WalkingFootwearSlug = (typeof WALKING_FOOTWEAR_SLUGS)[number];

export const WALKING_MOVEMENTS = ["walking", "active", "mixed"] as const;
export type WalkingMovement = Extract<OutingMovement, (typeof WALKING_MOVEMENTS)[number]>;

export type FootwearGround = GroundCondition | "unknown";

/** Type order per ground, most suitable first. Never a protection claim. */
export const FOOTWEAR_TYPE_ORDER: Record<FootwearGround, readonly WalkingFootwearSlug[]> = {
  dry: ["everyday_shoes", "winter_boots", "rain_boots"],
  unknown: ["everyday_shoes", "winter_boots", "rain_boots"],
  wet: ["rain_boots", "winter_boots", "everyday_shoes"],
  snow: ["winter_boots", "rain_boots", "everyday_shoes"],
};

export type UnusableReason = "not_owned" | SetAsideReason;

/** Waterproofing outcome; "not_assessed" when the ground doesn't ask for it. */
export type WaterproofStatus = "confirmed" | "unconfirmed" | "unmet" | "not_assessed";

/** Footwear qualities Layerly doesn't judge, whatever the waterproof answer. */
export const FOOTWEAR_NOT_JUDGED = ["insulation", "grip", "overall_suitability"] as const;

/** Something the outing needs that the chosen footwear doesn't resolve. */
export type FootwearGap =
  /** No owned, available walking footwear: this type is shown as missing. */
  | { kind: "missing_footwear"; slug: WalkingFootwearSlug; waterproofRequired: boolean }
  /** An owned pair is chosen, but its waterproofing isn't confirmed or is stated no. */
  | {
      kind: "waterproofing";
      status: "unconfirmed" | "unmet";
      slug: WalkingFootwearSlug;
    };

/**
 * How the listed pair was picked. Neither basis uses temperature, so the
 * order is never a warmth judgment.
 */
export type FootwearSelectionBasis =
  | "fixed_type_order"
  | "stated_waterproofing_then_type_order"
  | "none_available";

export type FootwearWarmth = {
  /** Always: no supported rule judges how warm footwear must be. */
  status: "not_assessed";
  selectionBasis: FootwearSelectionBasis;
  /** Other owned, available pairs; which one suits the cold is undecided. */
  alternatives: WalkingFootwearSlug[];
  /** The selected pair's insulation as the parent stated it; null without a pair. */
  statedInsulation: GarmentDetails["insulation"] | null;
};

const STATED_INSULATION_TEXT: Record<Exclude<GarmentDetails["insulation"], "unknown">, string> = {
  uninsulated: "not insulated",
  light: "lightly insulated",
  insulated: "insulated",
};

const listNames = (names: string[]) =>
  names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** Short line shown beside the footwear row. */
export const FOOTWEAR_WARMTH_SHORT = "Warmth not assessed";

/**
 * The one parent-facing sentence for unassessed footwear warmth, shared by
 * Today and the assistant. Never says any pair is, or isn't, warm enough.
 */
export function footwearWarmthText(
  need: Pick<FootwearNeed, "selected" | "warmth">,
  nameOf: (slug: WalkingFootwearSlug) => string = (slug) => LABEL_BY_SLUG[slug].toLowerCase(),
): string {
  const lead =
    "Footwear warmth: not assessed. Layerly doesn't yet judge how warm footwear needs to be for the temperature.";
  if (!need.selected) return lead;
  const picked = nameOf(need.selected);
  const parts = [lead];
  const others = need.warmth.alternatives.map(nameOf);
  if (others.length)
    parts.push(
      `Your ${picked} weren't chosen for warmth — you also have ${listNames(others)}, so choose the pair that keeps feet warm.`,
    );
  else parts.push(`Check your ${picked} keep feet warm.`);
  const stated = need.warmth.statedInsulation;
  if (stated && stated !== "unknown")
    parts.push(
      `You marked your ${picked} as ${STATED_INSULATION_TEXT[stated]}; Layerly hasn't judged whether that suits this temperature.`,
    );
  return parts.join(" ");
}

export type FootwearNeed = {
  need: "walking";
  movement: WalkingMovement;
  ground: FootwearGround;
  /** True on wet or snowy ground. */
  waterproofRequired: boolean;
  /** Owned, available footwear chosen for the outing, or null. */
  selected: WalkingFootwearSlug | null;
  /** When nothing is selectable: the footwear type the outing needs. */
  missingSlug: WalkingFootwearSlug | null;
  /** Parent-stated protection of the selected item ("unknown" when unstated). */
  protection: Pick<GarmentDetails, "waterproof" | "insulation"> | null;
  /**
   * When waterproofing is required: confirmed (stated yes), unconfirmed
   * (unstated), or unmet (stated no, or no eligible footwear at all).
   * not_assessed when the ground doesn't ask for it.
   */
  waterproof: WaterproofStatus;
  /**
   * True only when a pair is chosen and its waterproofing is confirmed;
   * false when required but unconfirmed or unmet; null when not required.
   * Says nothing about insulation, grip or overall suitability.
   */
  waterproofingMet: boolean | null;
  /** Unresolved needs: a missing garment or a protection gap. Empty when none. */
  gaps: FootwearGap[];
  /** Never judged here, even with a waterproof "yes". */
  notJudged: typeof FOOTWEAR_NOT_JUDGED;
  /** Footwear warmth is unassessed in every result (T28A). */
  warmth: FootwearWarmth;
  /** Every candidate that couldn't be used, with why. */
  unusable: { slug: WalkingFootwearSlug; reason: UnusableReason }[];
  /** Explanations shown with the outfit. */
  notes: string[];
};

/** Whether this outing gets the walking-footwear path. */
export function walkingFootwearApplies(
  input: { situation: string; ageMonths?: number | null; outing?: OutingContext },
  enabled?: boolean,
): WalkingMovement | null {
  if (input.situation !== "walk") return null;
  const o = input.outing;
  if (!o || o.situation !== "walk" || o.movementSource !== "stated") return null;
  const m = o.movement;
  if (!m || !(WALKING_MOVEMENTS as readonly string[]).includes(m)) return null;
  if (!toddlerOutfitRulesApply({ ageMonths: input.ageMonths, sleeping: false }, enabled))
    return null;
  return m as WalkingMovement;
}

const name = (slug: WardrobeSlug) => LABEL_BY_SLUG[slug].toLowerCase();
const WATERPROOF_TIER: Record<GarmentDetails["waterproof"], number> = { yes: 0, unknown: 1, no: 2 };

/** Assess a particular pair using the same stated-protection rule as selection. */
export function assessFootwearWaterproofing(input: {
  slug: WalkingFootwearSlug;
  ground: FootwearGround;
  details?: ReadonlyMap<WardrobeSlug, Partial<GarmentDetails>> | null;
}): { waterproof: WaterproofStatus; gap: FootwearGap | null } {
  if (input.ground !== "wet" && input.ground !== "snow")
    return { waterproof: "not_assessed", gap: null };
  const waterproof = input.details?.get(input.slug)?.waterproof ?? "unknown";
  if (waterproof === "yes") return { waterproof: "confirmed", gap: null };
  const status = waterproof === "no" ? "unmet" : "unconfirmed";
  return {
    waterproof: status,
    gap: { kind: "waterproofing", status, slug: input.slug },
  };
}

export function selectWalkingFootwear(input: {
  movement: WalkingMovement;
  ground?: GroundCondition;
  /** Eligible wardrobe (owned and available). */
  owned: ReadonlySet<WardrobeSlug>;
  setAside?: ReadonlyMap<WardrobeSlug, SetAsideReason>;
  details?: ReadonlyMap<WardrobeSlug, Partial<GarmentDetails>> | null;
}): FootwearNeed {
  const ground: FootwearGround = input.ground ?? "unknown";
  const waterproofRequired = ground === "wet" || ground === "snow";
  const order = FOOTWEAR_TYPE_ORDER[ground];
  const stated = (slug: WardrobeSlug) => ({
    waterproof: input.details?.get(slug)?.waterproof ?? "unknown",
    insulation: input.details?.get(slug)?.insulation ?? "unknown",
  });

  const unusable: FootwearNeed["unusable"] = [];
  const usable: WalkingFootwearSlug[] = [];
  for (const slug of order) {
    if (input.owned.has(slug)) usable.push(slug);
    else unusable.push({ slug, reason: input.setAside?.get(slug) ?? "not_owned" });
  }
  const ranked = waterproofRequired
    ? [...usable].sort(
        (a, b) =>
          WATERPROOF_TIER[stated(a).waterproof] - WATERPROOF_TIER[stated(b).waterproof] ||
          order.indexOf(a) - order.indexOf(b),
      )
    : usable;
  const selected = ranked[0] ?? null;
  const groundWord = ground === "snow" ? "snowy" : "wet";
  const notes: string[] = [];

  if (!selected) {
    const missingSlug = order[0]!;
    notes.push(
      "This outing needs walking footwear, but none of your walking shoes or boots can be used right now.",
    );
    for (const u of unusable) {
      if (u.reason === "outgrown") notes.push(`Your ${name(u.slug)} are marked outgrown.`);
      else if (u.reason === "temporarily_unavailable")
        notes.push(`Your ${name(u.slug)} are marked temporarily unavailable.`);
    }
    if (input.owned.has("booties") || input.setAside?.has("booties"))
      notes.push("Booties aren't walking footwear, so they weren't used.");
    return {
      need: "walking",
      movement: input.movement,
      ground,
      waterproofRequired,
      selected: null,
      missingSlug,
      protection: null,
      // Nothing to wear can't meet a waterproofing need.
      waterproof: waterproofRequired ? "unmet" : "not_assessed",
      waterproofingMet: waterproofRequired ? false : null,
      gaps: [{ kind: "missing_footwear", slug: missingSlug, waterproofRequired }],
      notJudged: FOOTWEAR_NOT_JUDGED,
      warmth: {
        status: "not_assessed",
        selectionBasis: "none_available",
        alternatives: [],
        statedInsulation: null,
      },
      unusable,
      notes,
    };
  }

  const protection = stated(selected);
  const assessment = assessFootwearWaterproofing({
    slug: selected,
    ground,
    details: input.details,
  });
  const waterproof = assessment.waterproof;
  const gaps: FootwearGap[] = assessment.gap ? [assessment.gap] : [];
  if (waterproofRequired) {
    if (waterproof === "unmet") {
      notes.push(
        `Your ${name(selected)} are marked not waterproof, so ${groundWord} ground still needs waterproof footwear — feet may get wet.`,
      );
    } else if (waterproof === "unconfirmed") {
      notes.push(
        `Your ${name(selected)} aren't confirmed as waterproof — check them before ${groundWord} ground, or add it in Wardrobe details.`,
      );
    }
  } else if (ground === "unknown") {
    notes.push("Ground conditions weren't given, so waterproofing wasn't considered for footwear.");
  }

  return {
    need: "walking",
    movement: input.movement,
    ground,
    waterproofRequired,
    selected,
    missingSlug: null,
    protection,
    waterproof,
    waterproofingMet: waterproofRequired ? waterproof === "confirmed" : null,
    gaps,
    notJudged: FOOTWEAR_NOT_JUDGED,
    warmth: {
      status: "not_assessed",
      selectionBasis: waterproofRequired
        ? "stated_waterproofing_then_type_order"
        : "fixed_type_order",
      alternatives: ranked.slice(1),
      statedInsulation: protection.insulation,
    },
    unusable,
    notes,
  };
}

import {
  clothingNeedsFromRecommendation,
  describeWorn,
  type BodyArea,
  type ClothingRole,
  type WornGarment,
} from "../clothing-needs";
import { toddlerOutfitRulesApply } from "../feature-flags";
import type { GarmentDetails } from "../garment-details";
import type { Recommendation } from "../recommend";
import { LABEL_BY_SLUG, type WardrobeSlug } from "../wardrobe-catalog";
import type { SetAsideReason } from "../wardrobe-eligibility";
import {
  assessFootwearWaterproofing,
  FOOTWEAR_TYPE_ORDER,
  WALKING_FOOTWEAR_SLUGS,
  type FootwearGap,
  type WalkingFootwearSlug,
  type WaterproofStatus,
} from "./footwear";
import { assessSelectedRainProtection, type SelectedRainAssessment } from "./rain-protection";
import { everydayBottomFilter, everydayBottomRules } from "./thermal-layers";
import {
  BODYSUIT_SLUGS,
  BOTTOM_SLUGS,
  CLO_BY_SLUG,
  EMPTY_OUTFIT,
  EVERYDAY_TOP_SLOT_SLUGS,
  HAT_SLUGS,
  MID_SLUGS,
  OUTER_SLUGS,
  SLEEPSUIT_SLUGS,
  SOCK_SLUGS,
  TRANSPORT_CLO_BY_SLUG,
  compareOutfits,
  idealOutfitFrom,
  outfitClo,
  verdictFor,
  type OutfitVerdict,
} from "./warmth";

export const TODDLER_OUTER_SLUGS: WardrobeSlug[] = [
  ...OUTER_SLUGS,
  "waterproof_jacket",
  "rain_pants",
];

export type ToddlerActualOutfit = {
  base: WardrobeSlug | "none";
  onePiece: WardrobeSlug | "none";
  bottom: WardrobeSlug | "none";
  mid: WardrobeSlug | "none";
  /** Outer warmth and rain roles coexist; compatibility is assessed, not assumed. */
  outer: WardrobeSlug[];
  hat: WardrobeSlug | "none";
  socks: WardrobeSlug | "none";
  footwear: WalkingFootwearSlug | "none";
  mittens: boolean;
  transportExtras: WardrobeSlug[];
};

export const EMPTY_TODDLER_OUTFIT: ToddlerActualOutfit = {
  base: "none",
  onePiece: "none",
  bottom: "none",
  mid: "none",
  outer: [],
  hat: "none",
  socks: "none",
  footwear: "none",
  mittens: false,
  transportExtras: [],
};

export type ToddlerOutfitChoices = {
  base: WardrobeSlug[];
  onePiece: WardrobeSlug[];
  bottom: WardrobeSlug[];
  mid: WardrobeSlug[];
  outer: WardrobeSlug[];
  hat: WardrobeSlug[];
  socks: WardrobeSlug[];
  footwear: WalkingFootwearSlug[];
};

/** Only eligible owned items become choices; thermal controls remain deferred. */
export function toddlerOutfitChoices(input: {
  owned: ReadonlySet<WardrobeSlug>;
  details?: ReadonlyMap<WardrobeSlug, Partial<GarmentDetails>> | null;
  ageMonths?: number | null;
}): ToddlerOutfitChoices {
  const eligible = (slugs: readonly WardrobeSlug[]) =>
    slugs.filter((slug) => input.owned.has(slug));
  const bottomFilter = everydayBottomFilter(
    everydayBottomRules({ ageMonths: input.ageMonths, sleeping: false, details: input.details }),
    null,
  );
  return {
    base: eligible([...BODYSUIT_SLUGS, ...EVERYDAY_TOP_SLOT_SLUGS]),
    onePiece: eligible(SLEEPSUIT_SLUGS),
    bottom: eligible(BOTTOM_SLUGS).filter((slug) => bottomFilter?.(slug) ?? true),
    mid: eligible(MID_SLUGS),
    outer: eligible(TODDLER_OUTER_SLUGS),
    hat: eligible(HAT_SLUGS),
    socks: eligible(SOCK_SLUGS),
    footwear: WALKING_FOOTWEAR_SLUGS.filter((slug) => input.owned.has(slug)),
  };
}

export function toddlerOutfitSlugs(actual: ToddlerActualOutfit): WardrobeSlug[] {
  const single = [
    actual.base,
    actual.onePiece,
    actual.bottom,
    actual.mid,
    actual.hat,
    actual.socks,
    actual.footwear,
  ].filter((slug): slug is WardrobeSlug => slug !== "none");
  return [
    ...new Set([
      ...single,
      ...actual.outer,
      ...(actual.mittens ? (["mittens"] as WardrobeSlug[]) : []),
    ]),
  ];
}

export function isToddlerOutfitEmpty(actual: ToddlerActualOutfit): boolean {
  return toddlerOutfitSlugs(actual).length === 0 && actual.transportExtras.length === 0;
}

export type CoverageGap = {
  role: ClothingRole;
  area: BodyArea;
  reference: WornGarment[];
};

export type ToddlerFootwearAssessment = {
  selected: WalkingFootwearSlug | null;
  waterproofRequired: boolean;
  waterproof: WaterproofStatus;
  gaps: FootwearGap[];
};

export type ToddlerOutfitAssessment = {
  /** Eligible actual garments only; unavailable input is never treated as usable. */
  actualSlugs: WardrobeSlug[];
  warmth: {
    verdict: OutfitVerdict;
    diff: number;
    actualClo: number;
    idealClo: number;
    unassessedRain: WardrobeSlug[];
  };
  coverageGaps: CoverageGap[];
  referenceMissing: WornGarment[];
  rain: SelectedRainAssessment | null;
  footwear: ToddlerFootwearAssessment | null;
  missingTransportExtras: WardrobeSlug[];
  limitations: string[];
};

export type ToddlerCheckContext = {
  owned: ReadonlySet<WardrobeSlug>;
  setAside?: ReadonlyMap<WardrobeSlug, SetAsideReason>;
  details?: ReadonlyMap<WardrobeSlug, Partial<GarmentDetails>> | null;
  ageMonths?: number | null;
};

/** Assess an actual toddler outfit without selecting extra clothes for the parent. */
export function assessToddlerOutfit(
  rec: Recommendation,
  actual: ToddlerActualOutfit,
  context: ToddlerCheckContext,
  enabled?: boolean,
): ToddlerOutfitAssessment | null {
  if (!toddlerOutfitRulesApply({ ageMonths: context.ageMonths, sleeping: false }, enabled))
    return null;

  const actualSlugs = toddlerOutfitSlugs(actual).filter((slug) => context.owned.has(slug));
  const transportExtras = actual.transportExtras.filter((slug) => context.owned.has(slug));
  const actualNeeds = actualSlugs.map((slug) =>
    describeWorn(
      { slug, label: LABEL_BY_SLUG[slug] },
      "owned",
      { list: "accessories" },
      { details: context.details },
    ),
  );
  const reference = clothingNeedsFromRecommendation(rec, {
    details: context.details,
    setAside: context.setAside,
  });

  const coverageGaps: CoverageGap[] = [];
  const seen = new Set<string>();
  for (const needed of reference.worn) {
    if (needed.role === "nappy" || needed.role === "footwear" || needed.role === "sleep_bag")
      continue;
    for (const area of needed.coverage) {
      const key = `${needed.role}/${area}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (
        actualNeeds.some(
          (garment) => garment.role === needed.role && garment.coverage.includes(area),
        )
      )
        continue;
      const refs = reference.worn.filter(
        (garment) => garment.role === needed.role && garment.coverage.includes(area),
      );
      coverageGaps.push({ role: needed.role, area, reference: refs });
    }
  }

  const rain = rec.rainProtection
    ? assessSelectedRainProtection({
        required: rec.rainProtection.required,
        selected: actualSlugs,
        details: context.details,
      })
    : null;
  if (rain && rec.rainProtection) {
    const countedInReference = new Set(
      rec.rainProtection.garments
        .filter((garment) => garment.warmth === "counted")
        .map((garment) => garment.slug),
    );
    rain.unassessedWarmth = rain.unassessedWarmth.filter((slug) => !countedInReference.has(slug));
  }
  const unassessedRain = rain?.unassessedWarmth ?? [];
  const unknownRain = new Set(unassessedRain);
  const actualClo =
    actualSlugs.reduce(
      (sum, slug) =>
        sum +
        (unknownRain.has(slug) || rec.footwear?.selected === slug ? 0 : (CLO_BY_SLUG[slug] ?? 0)),
      0,
    ) + transportExtras.reduce((sum, slug) => sum + (TRANSPORT_CLO_BY_SLUG[slug] ?? 0), 0);
  const idealClo = outfitClo(idealOutfitFrom(rec));
  const warmth = { ...verdictFor(actualClo, idealClo), actualClo, idealClo, unassessedRain };

  let footwear: ToddlerFootwearAssessment | null = null;
  if (rec.footwear) {
    const selected =
      actual.footwear !== "none" && context.owned.has(actual.footwear) ? actual.footwear : null;
    if (!selected) {
      const slug =
        rec.footwear.missingSlug ??
        rec.footwear.selected ??
        FOOTWEAR_TYPE_ORDER[rec.footwear.ground][0];
      footwear = {
        selected: null,
        waterproofRequired: rec.footwear.waterproofRequired,
        waterproof: rec.footwear.waterproofRequired ? "unmet" : "not_assessed",
        gaps: [
          {
            kind: "missing_footwear",
            slug,
            waterproofRequired: rec.footwear.waterproofRequired,
          },
        ],
      };
    } else {
      const protection = assessFootwearWaterproofing({
        slug: selected,
        ground: rec.footwear.ground,
        details: context.details,
      });
      footwear = {
        selected,
        waterproofRequired: rec.footwear.waterproofRequired,
        waterproof: protection.waterproof,
        gaps: protection.gap ? [protection.gap] : [],
      };
    }
  }

  // Reuse the existing transport substitution/protection assessment only;
  // legacy clothing slots are deliberately not reconstructed here.
  const transportResult = compareOutfits(idealOutfitFrom(rec), {
    ...EMPTY_OUTFIT,
    transportExtras,
  });

  const limitations = [
    "Coverage uses broad body areas and doesn't confirm full arm or leg coverage.",
  ];
  if (rec.footwear)
    limitations.push("Footwear warmth, grip and overall suitability aren't assessed.");
  if (unassessedRain.length) limitations.push("Selected rain-layer warmth isn't assessed.");
  if (rec.walkingWarmth?.notJudged.includes("riding_warmth_of_walking_outfit"))
    limitations.push("The walking outfit hasn't been assessed for warmth while riding.");
  if (rec.walkingWarmth?.notJudged.includes("carried_overheating"))
    limitations.push("Overheating while being carried hasn't been assessed.");
  if (rec.outingPreparation)
    limitations.push("This checks the departure outfit only; packed clothing adds no worn warmth.");

  return {
    actualSlugs,
    warmth,
    coverageGaps,
    referenceMissing: reference.worn.filter((garment) => garment.status === "missing"),
    rain,
    footwear,
    missingTransportExtras: transportResult.missingTransportExtras,
    limitations,
  };
}

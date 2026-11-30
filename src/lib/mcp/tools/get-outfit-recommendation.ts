import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { weatherCoverageMessage } from "@/lib/outing-weather";
import { fetchWeather } from "@/lib/weather";
import {
  assistantExplanation,
  buildAssistantRecommendation,
  outfitRecommendationInput,
} from "../outfit-recommendation";
import {
  fetchWardrobeItems,
  resolveEligibleWardrobe,
  type EligibleWardrobe,
} from "@/lib/wardrobe-eligibility";
import { ageInMonths } from "@/lib/baby-age";
import { errorResult, supabaseForUser, textResult } from "../supabase";

export default defineTool({
  name: "get_outfit_recommendation",
  title: "Get outfit recommendation",
  description:
    "Recommend what a child should wear, using live weather across the outing (or room temperature at home), the saved profile, preferences and eligible wardrobe. Returns Wear now, Take along, Later changes, transport equipment, missing items and still-open limitations; read-only.",
  inputSchema: outfitRecommendationInput,
  annotations: { readOnlyHint: true, openWorldHint: true },
  handler: async (input, ctx) => {
    if (!ctx.isAuthenticated()) return errorResult("Not authenticated");
    const supabase = supabaseForUser(ctx);
    const { data: baby, error } = await supabase
      .from("babies")
      .select(
        "id, name, dob, temperature_pref, latitude, longitude, location_label, clothing_style, nappy_use, easy_toilet_access",
      )
      .eq("id", input.baby_id)
      .maybeSingle();
    if (error) return errorResult(error.message);
    if (!baby) return errorResult("Baby profile not found.");

    // Same read and eligibility rule as the app's Today screen.
    let wardrobe: EligibleWardrobe;
    try {
      wardrobe = resolveEligibleWardrobe(await fetchWardrobeItems(supabase, baby.id));
    } catch (e) {
      return errorResult(e instanceof Error ? e.message : "Couldn't load the wardrobe.");
    }
    const owned = wardrobe.eligible;

    const ageMonths = ageInMonths(baby.dob);

    let weather: Awaited<ReturnType<typeof fetchWeather>> | null = null;
    if (input.feels_like_c === undefined && baby.latitude != null && baby.longitude != null) {
      try {
        weather = await fetchWeather(baby.latitude, baby.longitude);
      } catch {
        weather = null;
      }
    }

    const built = buildAssistantRecommendation({ input, baby, ageMonths, wardrobe, weather });
    if (!built) {
      return errorResult(
        "No location saved for this baby and no feels_like_c provided — cannot fetch outdoor weather.",
      );
    }
    const { rec, outingWeather, departure: departureWeather, summary } = built;

    const result = {
      baby: { id: baby.id, name: baby.name, age_months: ageMonths },
      outing_weather: outingWeather,
      weather_limitation: outingWeather ? weatherCoverageMessage(outingWeather) : null,
      toddler_rules_applied: built.toddler,
      outing: built.outing,
      summary,
      explanation: assistantExplanation(summary),
      weather: departureWeather
        ? {
            temp_c: departureWeather.tempC,
            feels_like_c: departureWeather.feelsLikeC,
            condition: departureWeather.condition,
            wind_kph: departureWeather.windKph,
            uv_index: departureWeather.uvIndex,
            location: baby.location_label,
          }
        : null,
      wardrobe: {
        eligible_items: owned.size,
        availability_filter_applied: wardrobe.availabilityApplied,
        // Owned but marked outgrown / temporarily unavailable — not used.
        set_aside: [...wardrobe.setAside].map(([slug, availability]) => ({ slug, availability })),
      },
      recommendation: rec,
    };
    return textResult(result, result as unknown as Record<string, unknown>);
  },
});

# MCP rules

- The assistant's `get_outfit_recommendation` builds results only through `src/lib/mcp/outfit-recommendation.ts` (`buildAssistantRecommendation`), which mirrors Today's `recommend()` call (incl. `todayOutingContext` gating) and returns `assistantOutfitSummary`; it is read-only. Why: Today and the assistant must give identical outfits, packing and open needs, and toddler inputs must never bypass the rollout switch.

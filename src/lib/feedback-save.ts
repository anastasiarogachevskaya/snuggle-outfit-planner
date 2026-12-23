import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, TablesInsert } from "@/integrations/supabase/types";
import {
  feedbackDetailsFrom,
  feedbackRow,
  guestFeedbackRows,
  type FeedbackRating,
  type FeedbackSource,
} from "@/lib/feedback-context";
import type { GuestFeedbackEntry } from "@/lib/guest-profile";

type Insert = TablesInsert<"feedback">;

/**
 * Save one comfort rating for the signed-in parent's child. The row always
 * carries the given child's id; the database's own access rules reject a
 * child that isn't the caller's. Nothing else is written or changed.
 */
export async function saveSignedInFeedback(
  client: SupabaseClient<Database>,
  baby: { id: string; temperature_pref: number },
  rating: FeedbackRating,
  src: FeedbackSource,
): Promise<void> {
  const row = feedbackRow(baby.id, rating, feedbackDetailsFrom(src, baby.temperature_pref));
  // Structurally JSON-safe, but typed as interfaces rather than the Json union.
  const { error } = await client.from("feedback").insert(row as unknown as Insert);
  if (error) throw new Error(error.message || "Couldn't save");
}

/** Move phone-kept ratings into the account's new child. Returns how many moved. */
export async function transferGuestFeedback(
  client: SupabaseClient<Database>,
  babyId: string,
  entries: readonly GuestFeedbackEntry[],
): Promise<number> {
  const rows = guestFeedbackRows(babyId, entries);
  if (rows.length === 0) return 0;
  const { error } = await client.from("feedback").insert(rows as unknown as Insert[]);
  if (error) throw new Error(error.message || "Couldn't save");
  return rows.length;
}

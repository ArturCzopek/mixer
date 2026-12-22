import "server-only";

import { adminDb } from "@/lib/db/admin";

/**
 * Open mix pages listen to `mixes`, not `matches`. Rewriting the played status with itself sends
 * that event after stats or scores change, without a new realtime table. Best effort: the data
 * is already saved, so a failure only means the page needs a manual reload.
 */
export async function announceResultChange(mixId: string) {
  try {
    const { error } = await adminDb()
      .from("mixes")
      .update({ status: "played" })
      .eq("id", mixId)
      .eq("status", "played");
    if (error) console.error("announceResultChange", error);
  } catch (error) {
    console.error("announceResultChange", error);
  }
}

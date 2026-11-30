import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { subscribers } from "@/db/schema";
import { isDuplicateEntry } from "@/lib/errors";
import { newNonce } from "@/lib/tokens";

/*
 * Newsletter subscribers are kept here. The website does not send campaigns:
 * the list is downloaded under Admin > Subscribers for an email marketing service.
 */
export async function addSubscriber(email: string) {
  try {
    await db.insert(subscribers).values({ email, tokenNonce: newNonce() });
  } catch (error) {
    if (!isDuplicateEntry(error)) throw error;
  }
}

export async function removeSubscriberByEmail(email: string) {
  await db.delete(subscribers).where(eq(subscribers.email, email));
}

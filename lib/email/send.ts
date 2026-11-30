import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { emailLog } from "@/db/schema";
import { isEmailConfigured, sendThroughMailbox, type Outgoing } from "@/lib/email/mailbox";

/** Bodies of sensitive emails are never written to the database. */
export type Email = Outgoing & { kind: string };

type Outcome = { status: "sent" | "logged" | "failed"; error?: string };

async function transmit(email: Email): Promise<Outcome> {
  if (!isEmailConfigured()) {
    if (process.env.NODE_ENV === "production") {
      return { status: "failed", error: "Email is not set up (SMTP_HOST, SMTP_USER, SMTP_PASSWORD)." };
    }
    console.log(`\n--- Email (not sent, email is not set up) ---\nTo: ${email.to}\nSubject: ${email.subject}\n\n${email.text}\n---\n`);
    return { status: "logged" };
  }
  try {
    await sendThroughMailbox(email);
    return { status: "sent" };
  } catch (error) {
    return { status: "failed", error: error instanceof Error ? error.message : String(error) };
  }
}

/** Record and deliver one email. Never throws: a mail problem must not break a sale. */
export async function sendEmail(email: Email): Promise<Outcome> {
  try {
    const [{ id }] = await db
      .insert(emailLog)
      .values({
        toAddress: email.to,
        replyTo: email.replyTo ?? null,
        subject: email.subject.slice(0, 255),
        html: email.sensitive ? "" : email.html,
        text: email.sensitive ? "" : email.text,
        ics: email.ics ?? null,
        kind: email.kind,
      })
      .$returningId();
    const outcome = await transmit(email);
    await db
      .update(emailLog)
      .set({
        status: outcome.status,
        error: outcome.error ?? null,
        sentAt: outcome.status === "sent" ? new Date() : null,
      })
      .where(eq(emailLog.id, id));
    if (outcome.status === "failed") console.error(`Email "${email.kind}" failed: ${outcome.error}`);
    return outcome;
  } catch (error) {
    console.error("Email could not be recorded or sent", error);
    return { status: "failed", error: "Could not record email." };
  }
}

export async function sendAgain(id: number): Promise<Outcome> {
  const [row] = await db.select().from(emailLog).where(eq(emailLog.id, id));
  if (!row || !row.html) return { status: "failed", error: "This email cannot be resent." };
  const outcome = await transmit({
    to: row.toAddress,
    replyTo: row.replyTo ?? undefined,
    subject: row.subject,
    html: row.html,
    text: row.text,
    ics: row.ics ?? undefined,
    kind: row.kind,
  });
  await db
    .update(emailLog)
    .set({
      status: outcome.status,
      error: outcome.error ?? null,
      sentAt: outcome.status === "sent" ? new Date() : row.sentAt,
    })
    .where(eq(emailLog.id, id));
  return outcome;
}

import "server-only";
import { ImapFlow } from "imapflow";
import nodemailer from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer";
import { env } from "@/lib/env";

/*
 * Email goes out through the business's own mailbox (SMTP). Sending that way
 * leaves no trace in the mailbox, so a copy is added to its Sent folder (IMAP).
 */

export type Outgoing = {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  /** Calendar invite attached as appointment.ics */
  ics?: string;
  /** Contains a one-time link, so no copy of it is kept */
  sensitive?: boolean;
};

const MAX_ATTEMPTS = 4;
const TIMEOUTS = { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000 };

export const isEmailConfigured = () => {
  const { host, user, password } = env.mailbox;
  return Boolean(host && user && password);
};

/** A 4xx reply means "not now": the message was refused, so trying again cannot deliver it twice. */
function isTemporary(error: unknown) {
  const code = (error as { responseCode?: number }).responseCode;
  return code !== undefined && code >= 400 && code < 500;
}

/** Deliver one message. Throws if the mail server does not accept it. */
export async function sendThroughMailbox(email: Outgoing): Promise<void> {
  const { host, port, user, password } = env.mailbox;

  // Built once, so the copy in the Sent folder is exactly what was sent.
  const message = new MailComposer({
    from: env.emailFrom,
    to: email.to,
    replyTo: email.replyTo,
    subject: email.subject.replace(/[\r\n]+/g, " "),
    html: email.html,
    text: email.text,
    attachments: email.ics
      ? [{ filename: "appointment.ics", content: email.ics, contentType: "text/calendar" }]
      : undefined,
  }).compile();
  const envelope = message.getEnvelope();
  const raw = await message.build();

  const transport = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: true,
    auth: { user, pass: password },
    ...TIMEOUTS,
  });
  for (let attempt = 1; ; attempt++) {
    try {
      await transport.sendMail({ envelope, raw });
      break;
    } catch (error) {
      if (!isTemporary(error) || attempt >= MAX_ATTEMPTS) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    }
  }

  // Alerts addressed to the mailbox itself already arrive in its inbox.
  if (email.sensitive || email.to.toLowerCase() === user.toLowerCase()) return;
  try {
    await saveToSent(raw);
  } catch (error) {
    // The email has gone, so this must not count as a failure and invite a second send.
    console.error("Email sent, but no copy could be saved in the Sent folder", error);
  }
}

async function saveToSent(raw: Buffer) {
  const { host, imapPort, user, password } = env.mailbox;
  const client = new ImapFlow({
    host,
    port: imapPort,
    secure: true,
    auth: { user, pass: password },
    logger: false,
    ...TIMEOUTS,
  });
  // Without a listener, a dropped connection would stop the whole server.
  client.on("error", () => {});
  try {
    await client.connect();
    const folders = await client.list();
    const sent = folders.find((folder) => folder.specialUse === "\\Sent")?.path ?? "INBOX.Sent";
    if (!(await client.append(sent, raw, ["\\Seen"]))) throw new Error(`Could not add to ${sent}.`);
    await client.logout();
  } finally {
    client.close();
  }
}

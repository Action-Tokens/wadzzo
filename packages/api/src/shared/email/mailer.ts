import { createTransport, type Transporter } from "nodemailer";

import { AppError, ErrorCodes } from "@wadzzo/errors";

/**
 * ── Outgoing email ─────────────────────────────────────────────────────────
 *
 * Every email the platform sends itself (sign-in codes, the support form,
 * admin support requests) goes through here, over plain SMTP, same as
 * Bandcoin's mailer. Firebase's own sign-up / login verification emails are
 * not sent from here; Firebase sends those.
 *
 *   SMTP_HOST, SMTP_PORT (587; 465 = TLS), SMTP_USER, SMTP_PASS, MAIL_FROM
 *
 * Server only: never import from client code.
 */
export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  /** Shown as the sender's name; the address is always MAIL_FROM. */
  fromName?: string;
};

let cached: Transporter | null | undefined;

/** The SMTP connection, or null when this server has no email set up. */
function transport() {
  if (cached !== undefined) return cached;
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM } = process.env;
  if (!SMTP_HOST || !MAIL_FROM) {
    cached = null;
    return cached;
  }
  const port = Number(SMTP_PORT ?? 587);
  cached = createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
  });
  return cached;
}

export const mailConfigured = () => transport() !== null;

/** Sends one email. False when email isn't set up on this server (nothing is sent). */
export async function sendEmail(message: EmailMessage): Promise<boolean> {
  const smtp = transport();
  if (!smtp) return false;
  const { fromName, ...rest } = message;
  const from = process.env.MAIL_FROM!;
  await smtp.sendMail({
    from: fromName ? { name: fromName, address: bareAddress(from) } : from,
    ...rest,
  });
  return true;
}

/** Like `sendEmail`, for mail that must go out: throws when email isn't set up or sending fails. */
export async function sendRequiredEmail(message: EmailMessage): Promise<void> {
  let sent: boolean;
  try {
    sent = await sendEmail(message);
  } catch (cause) {
    throw new AppError(ErrorCodes.EXTERNAL_SERVICE_FAILED, {
      message: "Couldn't send the email. Try again in a moment.",
      cause,
    });
  }
  if (!sent) {
    throw new AppError(ErrorCodes.CONFIG_MISSING, {
      message: "Email isn't set up on this server (SMTP_HOST / MAIL_FROM).",
    });
  }
}

/** `support@x.com` from `Wadzzo <support@x.com>` (MAIL_FROM may carry a name). */
export const bareAddress = (from: string) => /<([^>]+)>/.exec(from)?.[1]?.trim() ?? from.trim();

export const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

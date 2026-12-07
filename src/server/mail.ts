/**
 * Outgoing email (magic links, invites). Uses EMAIL_SERVER (SMTP URL) + EMAIL_FROM.
 * Without EMAIL_SERVER the link is written to the server log so a first sign-in
 * is still possible during setup. Demo mode never sends email.
 */
import nodemailer, { type Transporter } from "nodemailer";

export interface Mail {
  to: string;
  subject: string;
  text: string;
}
export type Mailer = (m: Mail) => Promise<void>;

let transport: Transporter | null = null;

export const sendMail: Mailer = async (m) => {
  if (process.env.DEMO_MODE === "true") {
    console.log(JSON.stringify({ evt: "mail.skipped_demo", to: "[redacted]", subject: m.subject }));
    return;
  }
  const server = process.env.EMAIL_SERVER;
  if (!server) {
    console.warn(JSON.stringify({ evt: "mail.no_server", subject: m.subject, text: m.text }));
    return;
  }
  // Fail fast (instead of nodemailer's 2-minute default) when the host blocks SMTP.
  transport ??= nodemailer.createTransport({ url: server, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 });
  await transport.sendMail({ from: process.env.EMAIL_FROM || "Pantry <no-reply@localhost>", to: m.to, subject: m.subject, text: m.text });
};

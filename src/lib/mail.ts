import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { env } from "./env";

let transporter: Transporter | null = null;

function getTransporter() {
  if (!env.SMTP_HOST) return null;
  transporter ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
  });
  return transporter;
}

export async function sendMail(opts: { to: string; subject: string; text: string; html?: string }) {
  const t = getTransporter();
  if (!t) {
    // No SMTP configured: log so local development still works end to end.
    console.info(`[mail] SMTP not configured. Would send to ${opts.to}: ${opts.subject}\n${opts.text}`);
    return;
  }
  await t.sendMail({ from: env.MAIL_FROM, ...opts });
}

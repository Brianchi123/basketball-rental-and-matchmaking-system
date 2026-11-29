import nodemailer from "nodemailer";
import type { EmailAdapter, EmailMessage } from "./types";

/** 可選：接 Mailpit（預設 localhost:1025）或其他 SMTP。 */
export class SmtpEmailAdapter implements EmailAdapter {
  private readonly transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST ?? "localhost",
    port: Number(process.env.SMTP_PORT ?? 1025),
    secure: false,
  });

  async send(message: EmailMessage) {
    await this.transport.sendMail({
      from: process.env.SMTP_FROM ?? "球場籃球租借與揪團 <no-reply@court-ball.local>",
      to: message.to,
      subject: message.subject,
      text: message.text,
    });
  }
}

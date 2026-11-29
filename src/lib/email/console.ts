import type { EmailAdapter, EmailMessage } from "./types";

export class ConsoleEmailAdapter implements EmailAdapter {
  async send(message: EmailMessage) {
    console.info(
      [
        "",
        "📧 [Email]",
        `To: ${message.to}`,
        `Subject: ${message.subject}`,
        "",
        message.text,
        "",
      ].join("\n"),
    );
  }
}

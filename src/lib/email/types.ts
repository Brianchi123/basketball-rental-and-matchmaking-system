export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

/** 寄信介面（spec.md §3）：開發預設印到 console，可切換為 SMTP（Mailpit／Gmail）。 */
export interface EmailAdapter {
  send(message: EmailMessage): Promise<void>;
}

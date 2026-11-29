import { ConsoleEmailAdapter } from "./console";
import { FileEmailAdapter } from "./file";
import { SmtpEmailAdapter } from "./smtp";
import type { EmailAdapter } from "./types";

export type { EmailAdapter, EmailMessage } from "./types";

let cached: { key: string; adapter: EmailAdapter } | null = null;

/** 依 EMAIL_ADAPTER（console | smtp | file）取得寄信實作。 */
export function getEmailAdapter(): EmailAdapter {
  const kind = process.env.EMAIL_ADAPTER ?? "console";
  const key = `${kind}:${process.env.EMAIL_OUTBOX_PATH ?? ""}`;
  if (cached?.key === key) return cached.adapter;
  const adapter =
    kind === "smtp"
      ? new SmtpEmailAdapter()
      : kind === "file"
        ? new FileEmailAdapter(process.env.EMAIL_OUTBOX_PATH ?? ".outbox/emails.jsonl")
        : new ConsoleEmailAdapter();
  cached = { key, adapter };
  return adapter;
}

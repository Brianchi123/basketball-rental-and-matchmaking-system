import type { EmailAdapter, EmailMessage } from "./types";

/** 測試用：把信件存在記憶體。 */
export class MemoryEmailAdapter implements EmailAdapter {
  readonly sent: EmailMessage[] = [];
  async send(message: EmailMessage) {
    this.sent.push(message);
  }
  last() {
    return this.sent.at(-1);
  }
}

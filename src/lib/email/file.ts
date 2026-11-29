import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type { EmailAdapter, EmailMessage } from "./types";

/** E2E 用：每封信寫成 JSON Lines，測試從檔案讀取驗證碼。 */
export class FileEmailAdapter implements EmailAdapter {
  constructor(private readonly filePath: string) {}
  async send(message: EmailMessage) {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    await appendFile(this.filePath, JSON.stringify(message) + "\n", "utf8");
  }
}

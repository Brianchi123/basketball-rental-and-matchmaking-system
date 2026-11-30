/** 環境變數（每次讀取 process.env，方便測試覆寫）。 */
import { detectLanIPv4 } from "./lan";

const DEV_SECRET = "dev-only-session-secret";

/**
 * 對外網址（Kiosk QR、email 連結）。
 * BASE_URL="auto" 或未設定時，自動使用本機區網 IP（`http://<區網IP>:<PORT>`），
 * 換網路或熱點後 IP 改變也不用改 .env；偵測不到區網時退回 localhost。
 */
export function getBaseUrl(): string {
  const raw = process.env.BASE_URL?.trim();
  if (raw && raw !== "auto") return raw.replace(/\/+$/, "");
  const port = process.env.PORT || "3000";
  return `http://${detectLanIPv4() ?? "localhost"}:${port}`;
}

export function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (secret && secret !== "change-me") return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("正式環境必須設定 SESSION_SECRET");
  }
  return secret || DEV_SECRET;
}

export function isDevToolsEnabled(): boolean {
  return process.env.ENABLE_DEV_TOOLS === "true";
}

/** BASE_URL 為 https 時才設定 Secure cookie（demo 走區網 http）。 */
export function shouldUseSecureCookies(): boolean {
  return getBaseUrl().startsWith("https://");
}

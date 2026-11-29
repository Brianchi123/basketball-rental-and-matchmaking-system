/** 環境變數（每次讀取 process.env，方便測試覆寫）。 */

const DEV_SECRET = "dev-only-session-secret";

export function getBaseUrl(): string {
  return (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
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

import { WEATHER } from "@/config/rules";
import { APP_SETTING_KEYS } from "@/lib/enums";
import type { PrismaClient } from "@/generated/prisma/client";

/**
 * 天氣（spec.md §3、FR-13.1）：WeatherProvider 介面。
 * 預設 MockWeatherProvider（降雨機率由開發工具設定）；設定 CWA_API_KEY 時改用中央氣象署開放資料（免費金鑰）。
 */
export interface WeatherProvider {
  readonly name: "mock" | "cwa";
  /** 該時間的降雨機率（0–100）；取不到時回 null（不發提醒） */
  rainProbability(at: Date): Promise<number | null>;
}

type SettingsDb = Pick<PrismaClient, "appSetting">;

export class MockWeatherProvider implements WeatherProvider {
  readonly name = "mock" as const;
  constructor(private db: SettingsDb) {}
  async rainProbability(): Promise<number | null> {
    return getMockRainProbability(this.db);
  }
}

export async function getMockRainProbability(db: SettingsDb): Promise<number> {
  const row = await db.appSetting.findUnique({
    where: { key: APP_SETTING_KEYS.MOCK_RAIN_PROBABILITY },
  });
  const n = Number(row?.value ?? 0);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : 0;
}

export async function setMockRainProbability(db: SettingsDb, value: number) {
  const v = String(Math.min(100, Math.max(0, Math.round(value))));
  await db.appSetting.upsert({
    where: { key: APP_SETTING_KEYS.MOCK_RAIN_PROBABILITY },
    create: { key: APP_SETTING_KEYS.MOCK_RAIN_PROBABILITY, value: v },
    update: { value: v },
  });
}

/** 氣象署舊版時間「2026-12-01 12:00:00」沒有時區：一律視為台北時間，不受伺服器時區影響。 */
function parseCwaTime(raw: unknown): number {
  const v = String(raw ?? "").trim();
  const local = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)$/.exec(v);
  return Date.parse(local ? `${local[1]}T${local[2]}+08:00` : v);
}

interface Slot {
  start: number;
  end: number;
  value: number;
}

/**
 * 從氣象署 F-D0047 回應取出降雨機率時段。新版（Locations／WeatherElement／ProbabilityOfPrecipitation）
 * 與舊版（locations／weatherElement／PoP6h value）欄位名稱不同，這裡兩種都接受。
 */
export function parseCwaRainSlots(json: unknown, locationName: string): Slot[] {
  const get = (o: unknown, ...keys: string[]): unknown => {
    if (!o || typeof o !== "object") return undefined;
    const rec = o as Record<string, unknown>;
    for (const k of keys) if (k in rec) return rec[k];
    return undefined;
  };
  const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const records = get(json, "records");
  const groups = arr(get(records, "Locations", "locations"));
  for (const group of groups) {
    for (const loc of arr(get(group, "Location", "location"))) {
      if (get(loc, "LocationName", "locationName") !== locationName) continue;
      for (const el of arr(get(loc, "WeatherElement", "weatherElement"))) {
        const name = String(get(el, "ElementName", "elementName") ?? "");
        if (!/降雨機率|PoP/i.test(name)) continue;
        const slots: Slot[] = [];
        for (const t of arr(get(el, "Time", "time"))) {
          const start = parseCwaTime(get(t, "StartTime", "startTime"));
          const end = parseCwaTime(get(t, "EndTime", "endTime"));
          const ev = arr(get(t, "ElementValue", "elementValue"))[0];
          const raw = get(ev, "ProbabilityOfPrecipitation", "value");
          // 沒有資料的時段（空字串、null、「-」）略過，不當成 0%
          const text = raw == null ? "" : String(raw).trim();
          const value = /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
          if (Number.isFinite(start) && Number.isFinite(end) && Number.isFinite(value)) {
            slots.push({ start, end, value });
          }
        }
        if (slots.length) return slots;
      }
    }
  }
  return [];
}

export class CwaWeatherProvider implements WeatherProvider {
  readonly name = "cwa" as const;
  private cache: { fetchedAt: number; slots: Slot[] } | null = null;
  private failedAt: number | null = null;
  constructor(
    private apiKey: string,
    private fetchImpl: typeof fetch = fetch,
  ) {}

  async rainProbability(at: Date): Promise<number | null> {
    const slots = await this.slots();
    if (slots === null) return null;
    const t = at.getTime();
    return slots.find((s) => s.start <= t && t < s.end)?.value ?? null;
  }

  /** 取得時段；最近失敗過（退避期間內）回 null，不再呼叫 API。 */
  private async slots(): Promise<Slot[] | null> {
    // 快取與退避都用真實經過時間判斷（與時間快轉無關，只為了少打 API）
    const realNow = performance.now();
    if (this.cache && realNow - this.cache.fetchedAt < WEATHER.CWA_CACHE_MIN * 60_000) {
      return this.cache.slots;
    }
    if (
      this.failedAt !== null &&
      realNow - this.failedAt < WEATHER.CWA_FAILURE_BACKOFF_MIN * 60_000
    ) {
      return null;
    }
    const url = new URL(`https://opendata.cwa.gov.tw/api/v1/rest/datastore/${WEATHER.CWA_DATASET}`);
    url.searchParams.set("Authorization", this.apiKey);
    url.searchParams.set("format", "JSON");
    url.searchParams.set("LocationName", WEATHER.CWA_LOCATION);
    url.searchParams.set("locationName", WEATHER.CWA_LOCATION);
    try {
      const res = await this.fetchImpl(url, {
        signal: AbortSignal.timeout(WEATHER.CWA_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const slots = parseCwaRainSlots(await res.json(), WEATHER.CWA_LOCATION);
      this.cache = { fetchedAt: realNow, slots };
      this.failedAt = null;
      return slots;
    } catch (e) {
      this.failedAt = realNow;
      console.warn(
        `[weather] 中央氣象署資料取得失敗，${WEATHER.CWA_FAILURE_BACKOFF_MIN} 分鐘內不發降雨提醒：`,
        e instanceof Error ? e.message : e,
      );
      return null;
    }
  }
}

const g = globalThis as unknown as { __cwaProvider?: { key: string; p: CwaWeatherProvider } };

/** CWA_API_KEY 有設定就用氣象署，否則用 mock。 */
export function getWeatherProvider(db: SettingsDb): WeatherProvider {
  const key = process.env.CWA_API_KEY?.trim();
  if (!key) return new MockWeatherProvider(db);
  if (g.__cwaProvider?.key !== key) g.__cwaProvider = { key, p: new CwaWeatherProvider(key) };
  return g.__cwaProvider.p;
}

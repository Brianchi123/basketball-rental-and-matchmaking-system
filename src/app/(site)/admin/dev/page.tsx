import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { getClockOffsetMs, now } from "@/lib/clock";
import { isDevToolsEnabled } from "@/lib/env";
import { formatDateTime } from "@/lib/format";
import { getMockRainProbability, getWeatherProvider } from "@/lib/weather";
import { prisma } from "@/lib/prisma";
import { WEATHER } from "@/config/rules";
import { RainForm, ResetDemoForm, RunSchedulerForm, TimeWarpForm } from "../admin-forms";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "開發工具" };

/** 開發工具（FR-12.6）：只在 ENABLE_DEV_TOOLS=true 時存在。 */
export default async function AdminDevPage() {
  await requireAdmin("/admin/dev");
  if (!isDevToolsEnabled()) notFound();
  const at = now();
  const offsetMin = Math.round(getClockOffsetMs() / 60_000);
  const provider = getWeatherProvider(prisma).name;
  const rain = await getMockRainProbability(prisma);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">開發工具</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          demo 用：只有 ENABLE_DEV_TOOLS=true 時才會顯示。
        </p>
      </div>

      <section className="grid gap-3">
        <h2 className="font-semibold">時間快轉</h2>
        <p className="text-[15px]">
          系統時間：<span className="tabular font-semibold">{formatDateTime(at)}</span>
          {offsetMin !== 0 && (
            <span className="text-muted-foreground ml-2 text-sm">
              （比真實時間快{" "}
              {offsetMin >= 60
                ? `${Math.floor(offsetMin / 60)} 小時 ${offsetMin % 60} 分`
                : `${offsetMin} 分`}
              ）
            </span>
          )}
        </p>
        <p className="text-muted-foreground text-sm">
          快轉後會立即執行一次排程（逾期、遺失、停權恢復、揪團結束…）。
        </p>
        <TimeWarpForm />
      </section>

      <section className="grid gap-3">
        <h2 className="font-semibold">排程</h2>
        <p className="text-muted-foreground text-sm">
          伺服器每 30 秒自動執行一次；也可以手動觸發。
        </p>
        <RunSchedulerForm />
      </section>

      <section className="grid gap-3">
        <h2 className="font-semibold">降雨提醒（天氣）</h2>
        <p className="text-muted-foreground text-sm">
          開打前 {WEATHER.RAIN_CHECK_BEFORE_HOURS} 小時內的揪團，降雨機率 ≥{" "}
          {WEATHER.RAIN_PROBABILITY_THRESHOLD}%
          時通知成員與場邊報隊（每團一次），揪團頁也會顯示提示。 目前使用：
          {provider === "cwa" ? "中央氣象署" : "假資料（mock）"}。
        </p>
        <RainForm current={rain} provider={provider} />
      </section>

      <section className="grid gap-3">
        <h2 className="font-semibold">Demo 資料</h2>
        <ResetDemoForm />
      </section>
    </div>
  );
}

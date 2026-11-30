import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import QRCode from "qrcode";
import { buttonVariants } from "@/components/ui/button";
import { requireAdmin } from "@/lib/auth";
import { getBaseUrl } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { listKioskLinks } from "@/server/services/admin";
import { CopyButton } from "./copy-button";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "置物櫃" };

/**
 * 置物櫃網址：列出 10 座 Kiosk 的開啟網址與 QR（demo 用）。
 * 網址以目前的 BASE_URL（auto 時為區網 IP）組成；kioskKey 在重設 demo 資料後會換新。
 */
export default async function AdminKiosksPage() {
  await requireAdmin("/admin/kiosks");
  const baseUrl = getBaseUrl();
  const links = await listKioskLinks(prisma, baseUrl);
  const qrs = await Promise.all(
    links.map((l) => QRCode.toDataURL(l.url, { errorCorrectionLevel: "M", margin: 1, width: 240 })),
  );
  const isLocal = /\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(baseUrl);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">置物櫃</h1>
        <p className="text-muted-foreground mt-1 text-[15px]">
          用筆電或平板全螢幕開啟，當作球場的置物櫃螢幕。重設 demo 資料後網址會換新。
        </p>
      </div>

      <section className="bg-muted/50 grid gap-1 rounded-xl border p-4 text-[15px]">
        <p>
          目前網址：<span className="font-mono font-semibold break-all">{baseUrl}</span>
        </p>
        <p>
          手機輸入代碼：<span className="font-mono break-all">{baseUrl}/scan</span>
        </p>
        <p className="text-muted-foreground text-sm">
          {isLocal
            ? "目前是 localhost，手機連不到。請連上 Wi‑Fi 或熱點，並把 .env 的 BASE_URL 設為 auto。"
            : "手機需與這台電腦在同一個網路，並以 npm run dev:lan 啟動。換網路後重新整理本頁即可取得新網址。"}
        </p>
      </section>

      <ul className="grid gap-3 sm:grid-cols-2">
        {links.map((l, i) => (
          <li
            key={l.code}
            className="grid grid-cols-[auto_minmax(0,1fr)] gap-4 rounded-xl border p-4"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- data URL */}
            <img
              src={qrs[i]}
              alt={`${l.name} 置物櫃網址 QR Code`}
              width={112}
              height={112}
              className="size-28 rounded-md bg-white"
            />
            <div className="grid min-w-0 content-start gap-2">
              <h2 className="font-semibold">
                {l.name}
                <span className="text-muted-foreground ml-1.5 font-mono text-sm">{l.code}</span>
              </h2>
              <p className="text-muted-foreground font-mono text-xs break-all">{l.url}</p>
              <div className="flex flex-wrap gap-2">
                <a
                  href={l.url}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonVariants({ size: "lg" })}
                >
                  <ExternalLink aria-hidden />
                  開啟
                </a>
                <CopyButton text={l.url} label={`複製 ${l.code} 置物櫃網址`} />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

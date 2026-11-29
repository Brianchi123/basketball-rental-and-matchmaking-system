"use client";

import { Basketball, PackageOpen, WifiOff } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { POLLING } from "@/config/rules";
import { shortLabel } from "@/lib/court-pins";
import type { getKioskState } from "@/server/services/kiosk";

type KioskState = Awaited<ReturnType<typeof getKioskState>>;

async function fetchState(url: string): Promise<KioskState> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Kiosk 狀態讀取失敗（${res.status}）`);
  return res.json();
}

/** 每秒遞減的倒數（每次輪詢以伺服器值校正）。 */
function useCountdown(seconds: number, resetKey: string) {
  const [left, setLeft] = useState(seconds);
  useEffect(() => setLeft(seconds), [seconds, resetKey]);
  useEffect(() => {
    const id = window.setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(id);
  }, []);
  return left;
}

export function KioskScreen({
  initial,
  courtCode,
  kioskKey,
  baseUrl,
}: {
  initial: KioskState;
  courtCode: string;
  kioskKey: string;
  baseUrl: string;
}) {
  const { data, error } = useSWR(
    `/api/kiosk/${courtCode}?key=${encodeURIComponent(kioskKey)}`,
    fetchState,
    {
      fallbackData: initial,
      refreshInterval: POLLING.KIOSK_MS,
      revalidateOnMount: false,
      refreshWhenHidden: true,
    },
  );
  const state = data ?? initial;
  const qrUrl = `${baseUrl}/k/${state.token}`;
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(qrUrl, { errorCorrectionLevel: "M", margin: 2, width: 640 })
      .then((url) => !cancelled && setQr(url))
      .catch(() => !cancelled && setQr(null));
    return () => {
      cancelled = true;
    };
  }, [qrUrl]);

  const rotateIn = useCountdown(state.secondsToRotate, state.token);
  const feedbackLeft = useCountdown(
    state.feedback?.secondsLeft ?? 0,
    `${state.feedback?.slotNo}-${state.feedback?.kind}`,
  );
  const label = shortLabel(state.court);
  const showFeedback = state.feedback && feedbackLeft > 0;

  return (
    <main className="relative flex min-h-dvh flex-col bg-neutral-950 text-white select-none">
      <header className="flex items-center justify-between border-b border-white/10 px-10 py-5">
        <div className="flex items-center gap-3">
          <Basketball className="size-8 text-orange-400" aria-hidden />
          <span className="text-2xl font-semibold tracking-tight">{state.court.name}</span>
          <span className="rounded-md bg-white/10 px-2 py-0.5 text-lg text-white/80">
            智慧置物櫃
          </span>
        </div>
        <p className="text-2xl">
          可借 <span className="tabular text-4xl font-bold text-orange-300">{state.available}</span>{" "}
          顆
        </p>
      </header>

      <div className="grid flex-1 grid-cols-[auto_1fr] items-center gap-14 px-14 py-10">
        <figure className="grid justify-items-center gap-4">
          <div className="rounded-3xl bg-white p-5 shadow-[0_12px_40px_oklch(0_0_0/0.5)]">
            {qr ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={qr}
                alt={`借還球 QR Code，掃描後開啟 ${qrUrl}`}
                width={420}
                height={420}
                className="block size-[420px] [image-rendering:pixelated]"
                data-token={state.token}
              />
            ) : (
              <div className="grid size-[420px] place-items-center text-xl text-neutral-500">
                產生中…
              </div>
            )}
          </div>
          <figcaption className="text-xl text-white/70" aria-live="off">
            QR Code 將在 <span className="tabular font-semibold text-white">{rotateIn}</span>{" "}
            秒後更新
          </figcaption>
        </figure>

        <section className="grid content-center gap-10">
          <div>
            <h1 className="text-5xl leading-tight font-bold tracking-tight text-balance">
              用手機相機掃描
              <br />
              左邊的 QR Code
            </h1>
            <ol className="mt-8 grid gap-4 text-2xl text-white/85">
              <li className="flex gap-4">
                <span className="tabular grid size-10 shrink-0 place-items-center rounded-full bg-orange-500 font-bold text-white">
                  1
                </span>
                手機相機對準 QR Code，點開連結
              </li>
              <li className="flex gap-4">
                <span className="tabular grid size-10 shrink-0 place-items-center rounded-full bg-orange-500 font-bold text-white">
                  2
                </span>
                在手機上按「確認借球」或「確認還球」
              </li>
              <li className="flex gap-4">
                <span className="tabular grid size-10 shrink-0 place-items-center rounded-full bg-orange-500 font-bold text-white">
                  3
                </span>
                看這個螢幕顯示哪一格打開
              </li>
            </ol>
          </div>
          <div className="rounded-2xl border border-white/15 bg-white/5 px-6 py-5">
            <p className="text-lg text-white/70">相機掃不到？在手機開啟「輸入代碼」，輸入：</p>
            <p
              className="tabular mt-1 font-mono text-6xl font-bold tracking-[0.25em]"
              data-testid="short-code"
            >
              {state.shortCode}
            </p>
          </div>
        </section>
      </div>

      {error && (
        <p className="flex items-center justify-center gap-2 bg-amber-400 py-2 text-lg font-medium text-neutral-950">
          <WifiOff className="size-5" aria-hidden />
          連線中斷，正在重新連線…
        </p>
      )}

      {showFeedback && state.feedback && (
        <div
          role="status"
          aria-live="assertive"
          className={`absolute inset-0 grid place-items-center text-center ${state.feedback.kind === "TAKE" ? "bg-emerald-600" : "bg-sky-700"}`}
        >
          <div>
            <PackageOpen className="mx-auto size-28" aria-hidden />
            <p className="mt-6 text-4xl font-semibold">{label} 置物櫃</p>
            <p className="mt-2 text-8xl font-bold tracking-tight">
              第 <span className="tabular">{state.feedback.slotNo}</span> 格已開啟
            </p>
            <p className="mt-6 text-5xl font-semibold">
              {state.feedback.kind === "TAKE" ? "請取球" : "請放入球，並關上格門"}
            </p>
            <p className="mt-10 text-2xl text-white/80">
              <span className="tabular">{feedbackLeft}</span> 秒後回到 QR Code 畫面
            </p>
          </div>
        </div>
      )}
    </main>
  );
}

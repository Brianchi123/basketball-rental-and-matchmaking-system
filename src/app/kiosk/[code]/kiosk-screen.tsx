"use client";

import { Basketball, CloudOff, PackageOpen, Wrench } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { KIOSK, POLLING } from "@/config/rules";
import type { SlotState, getKioskState } from "@/server/services/kiosk";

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

/** 「045747」→「045 747」：分兩組比較好記、好輸入。 */
function groupCode(code: string) {
  const half = Math.ceil(code.length / 2);
  return `${code.slice(0, half)} ${code.slice(half)}`;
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
  // 最後一次成功取得狀態的時間（performance.now）；斷線太久時遮住可能已失效的 QR
  const lastOk = useRef<number | null>(null);
  const { data, error } = useSWR(
    `/api/kiosk/${courtCode}?key=${encodeURIComponent(kioskKey)}`,
    fetchState,
    {
      fallbackData: initial,
      refreshInterval: POLLING.KIOSK_MS,
      revalidateOnMount: false,
      refreshWhenHidden: true,
      onSuccess: () => (lastOk.current = performance.now()),
    },
  );
  const state = data ?? initial;
  const qrUrl = `${baseUrl}/k/${state.token}`;
  const scanUrl = `${baseUrl.replace(/^https?:\/\//, "")}/scan`;
  const [qr, setQr] = useState<string | null>(null);
  const [, tick] = useState(0);

  useEffect(() => {
    lastOk.current ??= performance.now();
    const id = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(qrUrl, { errorCorrectionLevel: "M", margin: 2, width: 720 })
      .then((url) => !cancelled && setQr(url))
      .catch(() => !cancelled && setQr(null));
    return () => {
      cancelled = true;
    };
  }, [qrUrl]);

  const rotateIn = useCountdown(state.secondsToRotate, state.token);
  const feedbackKey = `${state.feedback?.slotNo}-${state.feedback?.kind}`;
  const feedbackLeft = useCountdown(state.feedback?.secondsLeft ?? 0, feedbackKey);
  const showFeedback = state.feedback && feedbackLeft > 0;

  // 斷線且已超過 QR 有效期：畫面上的 QR 掃了也會失效，直接遮住
  const sinceOkMs = lastOk.current == null ? 0 : performance.now() - lastOk.current;
  const stale = Boolean(error) && sinceOkMs > state.secondsToExpire * 1000;
  const noBalls = state.available === 0;
  const progress = Math.min(1, Math.max(0, rotateIn / KIOSK.TOKEN_ROTATE_SEC));

  return (
    <main className="relative flex min-h-dvh flex-col bg-neutral-950 text-white select-none">
      <header className="flex items-center justify-between gap-6 border-b border-white/10 px-[4vw] py-5">
        <div className="flex items-center gap-3">
          <Basketball className="size-8 text-orange-400" aria-hidden />
          <span className="text-2xl font-semibold tracking-tight">{state.court.name}</span>
          <span className="rounded-md border border-white/20 px-2 py-0.5 text-base text-white/80">
            模擬置物櫃
          </span>
        </div>
      </header>

      <div className="grid flex-1 grid-cols-[auto_1fr] items-center gap-[4vw] px-[4vw] py-6">
        {/* QR */}
        <figure className="grid justify-items-center gap-4">
          <div className="relative overflow-hidden rounded-3xl bg-white p-5">
            {qr ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={qr}
                alt={`借還球 QR Code，掃描後開啟 ${qrUrl}`}
                className={`block size-[min(52vh,34vw,480px)] [image-rendering:pixelated] ${stale ? "opacity-10 blur-sm" : ""}`}
                data-token={state.token}
              />
            ) : (
              <div className="grid size-[min(52vh,34vw,480px)] place-items-center text-xl text-neutral-500">
                產生中…
              </div>
            )}
            {stale && (
              <div className="absolute inset-0 grid place-items-center p-6 text-center text-neutral-900">
                <div>
                  <CloudOff className="mx-auto size-14" aria-hidden />
                  <p className="mt-3 text-2xl font-bold">暫時無法借還</p>
                  <p className="mt-1 text-lg">置物櫃連線中斷，正在重新連線</p>
                </div>
              </div>
            )}
          </div>
          {/* 換新進度：不顯示秒數，避免使用者以為要等或要趕（QR 實際有效 60 秒） */}
          <div className="grid w-full max-w-[min(52vh,34vw,480px)] gap-2" aria-hidden>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-white/70 transition-[width] duration-1000 ease-linear"
                style={{ width: `${progress * 100}%` }}
              />
            </div>
            <p className="text-center text-base text-white/65">QR Code 會自動更新，掃到的都能用</p>
          </div>
        </figure>

        {/* 說明＋置物櫃 */}
        <section className="grid content-center gap-6">
          <div>
            <h1 className="text-[clamp(2.25rem,4.2vw,3.25rem)] leading-tight font-bold tracking-tight text-balance">
              {noBalls ? (
                <>
                  現在沒有球可借
                  <br />
                  <span className="text-white/75">還球請掃左邊的 QR Code</span>
                </>
              ) : (
                <>
                  用手機相機掃描
                  <br />
                  左邊的 QR Code
                </>
              )}
            </h1>
            <ol className="mt-5 grid gap-2.5 text-[clamp(1.25rem,2vw,1.5rem)] text-white/90">
              {[
                "手機相機對準 QR Code，點開連結",
                <>
                  在手機上按<span className="whitespace-nowrap">「確認借球」</span>或
                  <span className="whitespace-nowrap">「確認還球」</span>
                </>,
                "看右邊哪一格亮起來",
              ].map((text, i) => (
                <li key={i} className="flex items-start gap-4">
                  {/* orange-700 + 白字對比 ≥ 4.5:1 */}
                  <span className="tabular grid size-10 shrink-0 place-items-center rounded-full bg-orange-700 font-bold text-white">
                    {i + 1}
                  </span>
                  <span className="pt-1">{text}</span>
                </li>
              ))}
            </ol>
          </div>

          <div className="flex flex-wrap items-end gap-x-8 gap-y-5">
            <Locker slots={state.slots} available={state.available} />
            <div className="grid gap-1 rounded-2xl border border-white/15 px-5 py-4">
              <p className="text-base text-white/75">
                相機掃不到？用手機打開 <span className="font-semibold text-white">{scanUrl}</span>{" "}
                輸入代碼
              </p>
              <p
                className={`tabular font-mono text-[clamp(2.5rem,4.5vw,3.5rem)] leading-none font-bold tracking-[0.12em] ${stale ? "text-white/20" : ""}`}
                data-testid="short-code"
                data-code={state.shortCode}
                aria-label={`代碼 ${state.shortCode.split("").join(" ")}`}
              >
                {stale ? "--- ---" : groupCode(state.shortCode)}
              </p>
            </div>
          </div>
        </section>
      </div>

      {error && !stale && (
        <p className="flex items-center justify-center gap-2 bg-amber-400 py-2 text-lg font-medium text-neutral-950">
          <CloudOff className="size-5" aria-hidden />
          連線不穩，正在重新連線…（目前的 QR Code 仍可使用）
        </p>
      )}

      {showFeedback && state.feedback && (
        <div
          role="status"
          aria-live="assertive"
          className={`absolute inset-0 grid place-items-center px-[4vw] text-center ${state.feedback.kind === "TAKE" ? "bg-emerald-700" : "bg-sky-800"}`}
        >
          <div className="grid grid-cols-[1fr_auto] items-center gap-[5vw] text-left">
            <div>
              <PackageOpen className="size-20" aria-hidden />
              <p className="mt-4 text-3xl font-semibold">{state.court.name}</p>
              <p className="mt-2 text-[clamp(3.5rem,7vw,6rem)] leading-none font-bold tracking-tight">
                第 <span className="tabular">{state.feedback.slotNo}</span> 格已開啟
              </p>
              <p className="mt-5 text-5xl font-semibold">
                {state.feedback.kind === "TAKE" ? "請取球" : "請放入球，並關上格門"}
              </p>
              <p className="mt-8 text-2xl">
                <span className="tabular">{feedbackLeft}</span> 秒後回到 QR Code，下一位請稍候
              </p>
            </div>
            <Locker slots={state.slots} highlight={state.feedback.slotNo} large />
          </div>
        </div>
      )}
    </main>
  );
}

const SLOT_STYLE: Record<SlotState, string> = {
  BALL: "bg-orange-500/90 border-orange-300",
  EMPTY: "bg-transparent border-white/30 border-dashed",
  SERVICE: "bg-white/10 border-white/25",
};

/** 置物櫃 2×3 格位圖：平常顯示哪格有球；開格時亮起那一格。 */
function Locker({
  slots,
  available,
  highlight,
  large,
}: {
  slots: KioskState["slots"];
  available?: number;
  highlight?: number;
  large?: boolean;
}) {
  const cell = large ? "size-[min(13vh,9vw,120px)]" : "size-[min(9vh,6vw,76px)]";
  return (
    <figure className="grid gap-3">
      <div
        className={`grid grid-cols-3 gap-2 rounded-2xl border p-3 ${large ? "border-white/40 bg-black/15" : "border-white/15 bg-white/5"}`}
        role="img"
        aria-label={
          highlight
            ? `置物櫃第 ${highlight} 格已開啟`
            : `置物櫃：${slots.filter((s) => s.state === "BALL").length} 格有球`
        }
      >
        {slots.map((s) => {
          const on = highlight === s.slotNo;
          return (
            <div
              key={s.slotNo}
              className={`relative grid ${cell} place-items-center rounded-xl border-2 ${on ? "border-white bg-white text-neutral-950 shadow-[0_0_0_6px_oklch(1_0_0/0.35)]" : highlight ? "border-white/25 bg-white/5 text-white/50" : SLOT_STYLE[s.state]}`}
            >
              <span className={`tabular font-bold ${large ? "text-4xl" : "text-xl"}`}>
                {s.slotNo}
              </span>
              {!highlight && s.state === "SERVICE" && (
                <Wrench className="absolute right-1 bottom-1 size-3.5 text-white/60" aria-hidden />
              )}
            </div>
          );
        })}
      </div>
      {available != null && (
        <figcaption className="flex items-center gap-4 text-base text-white/80">
          <span className="text-xl text-white">
            可借 <span className="tabular text-3xl font-bold text-orange-300">{available}</span> 顆
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-3 rounded-sm bg-orange-500" aria-hidden />
            有球
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-3 rounded-sm border border-dashed border-white/50" aria-hidden />
            空格
          </span>
          <span className="flex items-center gap-1.5">
            <Wrench className="size-3.5" aria-hidden />
            檢修
          </span>
        </figcaption>
      )}
    </figure>
  );
}

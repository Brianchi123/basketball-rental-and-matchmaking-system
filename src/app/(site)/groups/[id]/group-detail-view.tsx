"use client";

import {
  ChevronLeft,
  CloudRain,
  CircleCheck,
  Crown,
  MapPin,
  Pencil,
  Share2,
  ShieldCheck,
  Timer,
} from "lucide-react";
import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import useSWR from "swr";
import { FormMessage, SubmitButton } from "@/components/forms";
import { GroupStatusBadge, Headcount, LevelChip } from "@/components/groups/group-bits";
import { NccuBadge } from "@/components/nccu-badge";
import { StaleNotice } from "@/components/stale-notice";
import { Button, buttonVariants } from "@/components/ui/button";
import { GROUP, GROUP_LEVEL_LABELS, POLLING, RESERVATION } from "@/config/rules";
import { type FormState, initialFormState } from "@/lib/action-state";
import { formatDateTime, formatTime } from "@/lib/format";
import { shortLabel } from "@/lib/court-pins";
import type { GroupDetail } from "@/server/services/group";
import {
  addExtraAction,
  cancelGroupAction,
  joinGroupAction,
  leaveGroupAction,
  requestJoinAction,
  reserveNowAction,
  respondJoinAction,
  updateNoteAction,
} from "../actions";

type Recommendation = GroupDetail["recommendations"][number];
type Detail = Omit<GroupDetail, "startAt" | "reservation" | "recommendations"> & {
  startAt: string;
  reservation: { status: string; expiresAt: string; releaseReason: string | null } | null;
  recommendations: Array<Omit<Recommendation, "startAt"> & { startAt: string }>;
};

async function fetchDetail(url: string): Promise<Detail> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error("讀取揪團失敗");
  return ((await res.json()) as { group: Detail }).group;
}

/** 保留區塊的說明文字：依保留狀態與時間窗切換 */
function reserveText(g: Detail, start: Date): string {
  const r = g.reservation;
  if (r?.status === "ACTIVE") {
    return `已替團隊保留 1 顆球，請在 ${formatTime(new Date(r.expiresAt))} 前到置物櫃掃碼領取（任何成員都能領）。`;
  }
  if (r?.status === "FULFILLED") return "保留的球已經有成員領走了，打球愉快！";
  const opensAt = formatTime(new Date(start.getTime() - RESERVATION.OPEN_BEFORE_MIN * 60_000));
  const prefix = r
    ? `${RESERVATION_TEXT[r.status] ?? r.status}${r.releaseReason ? `（${r.releaseReason}）` : ""}。`
    : "";
  if (g.status !== "RECRUITING" && g.status !== "FULL") return prefix || "這團已經結束。";
  if (g.started) {
    return `${prefix}保留時間（開打前 ${RESERVATION.OPEN_BEFORE_MIN} 分鐘～開打）已過，需要球請直接到置物櫃借。`;
  }
  if (g.reserveOpen) {
    return g.status === "FULL"
      ? `${prefix}現在可以保留：成員按下「立即保留」，球會留到開打後 ${RESERVATION.HOLD_AFTER_MIN} 分鐘（按的人信用需 ≥ ${RESERVATION.MIN_CREDIT}）。`
      : `${prefix}到成團人數（${g.minPlayers} 人）後就能保留球。`;
  }
  // 時間窗還沒開：只有勾選「希望保留球」的團才有自動保留
  return g.wantReserve
    ? `成團後，系統會在開打前 ${RESERVATION.OPEN_BEFORE_MIN} 分鐘（${opensAt}）嘗試替團隊保留 1 顆球。`
    : `開打前 ${RESERVATION.OPEN_BEFORE_MIN} 分鐘（${opensAt}）起，成團的話成員可以按「立即保留」。`;
}

const JOIN_REQUEST_TEXT: Record<string, string> = {
  PENDING: "已送出請求加入，等發起人回覆。",
  DECLINED: "發起人這次婉拒了請求，你仍在場邊報隊。",
  EXPIRED: "請求加入已失效。",
  ACCEPTED: "發起人已讓你加入。",
};

const RESERVATION_TEXT: Record<string, string> = {
  ACTIVE: "已保留 1 顆球",
  FULFILLED: "保留球已領取",
  RELEASED: "保留已釋出",
  EXPIRED: "保留已過期（未領取）",
};

export function GroupDetailView({
  initial,
  loggedIn,
  justCreated,
}: {
  initial: Detail;
  loggedIn: boolean;
  justCreated: boolean;
}) {
  const { data, mutate, error } = useSWR(`/api/groups/${initial.id}`, fetchDetail, {
    fallbackData: initial,
    refreshInterval: POLLING.REALTIME_MS,
    revalidateOnMount: false,
  });
  const g = data ?? initial;

  // 所有動作共用一個訊息區：按鈕切換（加入→退出）時訊息不會跟著消失
  const [joinState, joinAction] = useActionState(joinGroupAction, initialFormState);
  const [leaveState, leaveAction] = useActionState(leaveGroupAction, initialFormState);
  const [cancelState, cancelAction] = useActionState(cancelGroupAction, initialFormState);
  const [noteState, noteAction] = useActionState(updateNoteAction, initialFormState);
  const [extraState, extraAction] = useActionState(addExtraAction, initialFormState);
  const [requestState, requestAction] = useActionState(requestJoinAction, initialFormState);
  const [respondState, respondAction] = useActionState(respondJoinAction, initialFormState);
  const [reserveState, reserveAction] = useActionState(reserveNowAction, initialFormState);
  const [message, setMessage] = useState<FormState>(
    justCreated
      ? { status: "success", message: "揪團建立好了！按「分享給球友」傳給大家吧。" }
      : initialFormState,
  );
  const [confirm, setConfirm] = useState<"leave" | "cancel" | null>(null);
  const [editingNote, setEditingNote] = useState(false);
  const seen = useRef(new Set<FormState>());

  useEffect(() => {
    for (const s of [joinState, leaveState, cancelState, noteState, requestState]) {
      if (s !== initialFormState && !seen.current.has(s)) {
        seen.current.add(s);
        setMessage(s);
        setConfirm(null);
        if (s === noteState && s.status === "success") setEditingNote(false);
        void mutate();
      }
    }
  }, [joinState, leaveState, cancelState, noteState, requestState, mutate]);

  // 多收 1 人、讓他加入／婉拒的結果顯示在按鈕附近（發起人此時正看著那一區）
  useEffect(() => {
    if (extraState !== initialFormState) void mutate();
  }, [extraState, mutate]);
  useEffect(() => {
    if (respondState !== initialFormState) void mutate();
  }, [respondState, mutate]);

  // 保留球的結果顯示在保留區塊內（按鈕成功後會消失，區塊本身會留著）
  useEffect(() => {
    if (reserveState !== initialFormState) void mutate();
  }, [reserveState, mutate]);

  const start = new Date(g.startAt);
  const end = new Date(start.getTime() + g.durationMin * 60_000);
  const active = g.status === "RECRUITING" || g.status === "FULL";
  const me = g.viewer;
  // 成團前還差的空位逐格列出；成團後到上限的空位合併成一行，避免上限 10 人時列出一長串
  const open = active && !g.started;
  const slotsToForm = open ? Math.max(0, g.minPlayers - g.members.length) : 0;
  const extraSlots = open ? g.maxPlayers - Math.max(g.members.length, g.minPlayers) : 0;
  // 還沒報名的人才需要；已經在場邊報隊的人不用再看一次
  const showPublicCourtNote = active && !g.started && g.isCapped && me.memberStatus === null;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Link
        href="/groups"
        className={buttonVariants({ variant: "ghost", className: "-ml-3 w-fit" })}
      >
        <ChevronLeft aria-hidden />
        揪團
      </Link>

      <header className="grid gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <GroupStatusBadge status={g.status} isLive={g.started && active} isCapped={g.isCapped} />
          <LevelChip level={g.level} />
        </div>
        <h1 className="tabular text-2xl font-semibold tracking-tight">
          {formatDateTime(start)}–{formatTime(end)}
        </h1>
        <Link
          href={`/?court=${g.court.code}`}
          className="text-muted-foreground flex min-h-11 w-fit items-center gap-1 text-[15px] underline-offset-4 hover:underline"
        >
          <MapPin className="size-4" aria-hidden />
          {g.court.name}
        </Link>
        {active && <ShareButton title={`${g.court.name} ${formatDateTime(start)} 揪團`} />}
      </header>

      {g.rainProbability !== null && (
        <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-4 py-3 text-[15px] text-amber-950 ring-1 ring-amber-600/20">
          <CloudRain className="mt-0.5 size-4 shrink-0" aria-hidden />
          開打時的降雨機率 {g.rainProbability}%，出門前看一下天氣；要改期可以和團友討論。
        </p>
      )}

      {error && <StaleNotice what="人數與狀態" />}

      <FormMessage state={message} />

      <section aria-label="人數與操作" className="grid gap-3 rounded-xl border px-4 py-4">
        <Headcount
          joined={g.members.length}
          min={g.minPlayers}
          max={g.maxPlayers}
          waitlist={g.waitlist.length}
        />
        {showPublicCourtNote && (
          <p className="bg-muted rounded-lg px-3 py-2.5 text-[15px]">
            這團滿了，不過球場是公共的，歡迎到場報隊。
          </p>
        )}
        {active && me.memberStatus === "JOINED" && (
          <p className="flex items-center gap-1.5 text-[15px] text-[oklch(0.36_0.1_152)]">
            <CircleCheck className="size-4" aria-hidden />
            你已加入{me.isOrganizer && "（發起人）"}
          </p>
        )}
        {active && me.memberStatus === "WAITLISTED" && (
          <p className="text-[15px]">
            你在場邊報隊第 {me.waitlistPosition} 位，有空位會自動遞補並通知你。
          </p>
        )}
        {active && me.memberStatus === "WAITLISTED" && g.myJoinRequest && (
          <p className="bg-muted rounded-lg px-3 py-2.5 text-[15px]">
            {JOIN_REQUEST_TEXT[g.myJoinRequest.status] ?? g.myJoinRequest.status}
          </p>
        )}
        {g.canRequestJoin && (
          <form action={requestAction} className="grid gap-1.5 rounded-lg border p-3">
            <input type="hidden" name="groupId" value={g.id} />
            <label htmlFor="join-note" className="text-[15px] font-medium">
              附一句話，請發起人讓你加入
            </label>
            <input
              id="join-note"
              name="note"
              maxLength={GROUP.JOIN_REQUEST_NOTE_MAX}
              defaultValue={requestState.values?.note}
              placeholder="例：我一個人，可以補位"
              aria-invalid={requestState.fieldErrors?.note ? true : undefined}
              aria-describedby="join-note-hint"
              className="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:border-destructive h-11 rounded-lg border px-3 text-base outline-none focus-visible:ring-3"
            />
            <p id="join-note-hint" className="text-muted-foreground text-sm">
              {requestState.fieldErrors?.note ? (
                <span className="text-destructive">{requestState.fieldErrors.note}</span>
              ) : (
                `最多 ${GROUP.JOIN_REQUEST_NOTE_MAX} 字。每個團只能請求一次，發起人同意就直接加入。`
              )}
            </p>
            <SubmitButton pendingText="送出中…" className="w-full">
              請求加入
            </SubmitButton>
          </form>
        )}

        {g.canAddExtra && (
          <form action={extraAction} className="grid gap-1">
            <input type="hidden" name="groupId" value={g.id} />
            <SubmitButton variant="outline" pendingText="調整中…" className="w-full">
              {g.waitlist.length > 0 ? "多收 1 人，讓報隊第 1 位上場" : "多收 1 人"}
            </SubmitButton>
            <p className="text-muted-foreground text-center text-sm">
              還可多收 {g.extraLeft} 人（每團發起後共 {GROUP.EXTRA_MAX} 人）
            </p>
          </form>
        )}
        <FormMessage state={extraState} />

        {!active ? (
          <p className="bg-muted text-muted-foreground rounded-lg px-3 py-2.5 text-[15px] font-medium">
            這個揪團{g.status === "CANCELLED" ? "已取消" : "已結束"}，不能再加入或退出。
          </p>
        ) : !loggedIn ? (
          <Link
            href={`/login?next=${encodeURIComponent(`/groups/${g.id}`)}`}
            className={buttonVariants({ size: "lg", className: "w-full" })}
          >
            {g.isCapped ? `登入後場邊報隊（目前 ${g.waitlist.length} 人）` : "登入後加入"}
          </Link>
        ) : me.memberStatus === null ? (
          g.canJoin ? (
            g.isCapped && g.waitlistFull ? (
              <p className="text-muted-foreground text-[15px]">
                場邊報隊也滿了（{GROUP.WAITLIST_MAX} 人）。
              </p>
            ) : (
              <form action={joinAction}>
                <input type="hidden" name="groupId" value={g.id} />
                <SubmitButton pendingText="加入中…" className="w-full">
                  {g.isCapped ? `場邊報隊（目前 ${g.waitlist.length} 人）` : "加入揪團"}
                </SubmitButton>
              </form>
            )
          ) : (
            <p className="text-muted-foreground text-[15px]">已經開打，不能再加入。</p>
          )
        ) : confirm === "leave" ? (
          <form
            action={leaveAction}
            className="grid gap-2 rounded-lg bg-amber-50 p-3 ring-1 ring-amber-600/25"
          >
            <input type="hidden" name="groupId" value={g.id} />
            <p className="text-[15px] text-amber-950">
              {me.memberStatus === "WAITLISTED"
                ? "確定退出場邊報隊？"
                : [
                    g.lateWithdrawNow &&
                      `開打前 ${GROUP.LATE_WITHDRAW_HOURS} 小時內退出會記一次「臨時退出」（不扣信用分）。`,
                    me.isOrganizer &&
                      (g.members.length === 1
                        ? "你是唯一的成員，退出後揪團會取消。"
                        : "你是發起人，退出後由最早加入的成員接任。"),
                    "確定退出？",
                  ]
                    .filter(Boolean)
                    .join("")}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={() => setConfirm(null)}
                className="bg-white"
              >
                再想想
              </Button>
              <SubmitButton pendingText="退出中…" variant="destructive">
                確定退出
              </SubmitButton>
            </div>
          </form>
        ) : (
          !(me.memberStatus === "JOINED" && g.started) && (
            <Button
              variant="outline"
              size="lg"
              className="w-full"
              onClick={() => setConfirm("leave")}
            >
              {me.memberStatus === "WAITLISTED" ? "退出報隊" : "退出揪團"}
            </Button>
          )
        )}
      </section>

      {(g.reservation || (active && (g.wantReserve || g.reserveOpen))) && (
        <section
          aria-labelledby="reserve-title"
          className="grid gap-2 rounded-xl bg-sky-50 px-4 py-3 text-sky-950 ring-1 ring-sky-700/15"
        >
          <h2 id="reserve-title" className="flex items-center gap-1.5 text-lg font-semibold">
            <ShieldCheck className="size-4" aria-hidden />
            保留球
          </h2>
          <p className="text-[15px]">{reserveText(g, start)}</p>
          {g.showReserveButton && (
            <form action={reserveAction} className="grid gap-1.5">
              <input type="hidden" name="groupId" value={g.id} />
              <SubmitButton className="w-full" pendingText="保留中…" disabled={!g.canReserveNow}>
                立即保留 1 顆球
              </SubmitButton>
              {g.reserveBlockedReason && (
                <p className="text-sm text-sky-900">{g.reserveBlockedReason}</p>
              )}
            </form>
          )}
          <FormMessage state={reserveState} />
        </section>
      )}

      {/* 處理完最後一筆請求時區塊仍保留，讓結果訊息留在原地 */}
      {(g.pendingJoinRequests.length > 0 || respondState !== initialFormState) && (
        <section id="requests" aria-labelledby="requests-title" className="grid scroll-mt-20 gap-2">
          <h2 id="requests-title" className="text-lg font-semibold">
            請求加入{" "}
            <span className="tabular text-muted-foreground font-normal">
              {g.pendingJoinRequests.length}
            </span>
          </h2>
          <p className="text-muted-foreground text-sm">
            {g.extraLeft > 0
              ? `讓他加入會把人數上限 +1，不看報隊順位；還可多收 ${g.extraLeft} 人。`
              : `多收額度（${GROUP.EXTRA_MAX} 人）已經用完，只能婉拒。`}
          </p>
          <FormMessage state={respondState} />
          {g.pendingJoinRequests.length > 0 && (
            <ul className="divide-y rounded-xl border">
              {g.pendingJoinRequests.map((r) => (
                <li key={r.id} className="grid gap-2 px-4 py-3">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-medium break-all">{r.user.nickname}</span>
                    {r.user.isNccuVerified && <NccuBadge />}
                  </p>
                  {r.note && <p className="text-[15px] wrap-anywhere">「{r.note}」</p>}
                  <form action={respondAction} className="grid grid-cols-2 gap-2">
                    <input type="hidden" name="requestId" value={r.id} />
                    <input type="hidden" name="groupId" value={g.id} />
                    <DecisionButton value="decline" variant="outline">
                      婉拒
                    </DecisionButton>
                    <DecisionButton value="accept" disabled={g.extraLeft === 0}>
                      讓他加入
                    </DecisionButton>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* 推薦給還沒加入的人（成員與發起人不需要） */}
      {g.recommendations.length > 0 && me.memberStatus !== "JOINED" && (
        <section aria-labelledby="recommend-title" className="grid gap-2">
          <h2 id="recommend-title" className="text-lg font-semibold">
            同時段還有空位的團
          </h2>
          {me.memberStatus === "WAITLISTED" && (
            <p className="text-muted-foreground text-sm">
              同一時段只能參加一團：想改加入這些團，要先退出這團的場邊報隊。
            </p>
          )}
          <ul className="divide-y rounded-xl border">
            {g.recommendations.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/groups/${r.id}`}
                  className="hover:bg-muted/50 flex min-h-14 items-center justify-between gap-3 px-4 py-2.5"
                >
                  <span className="grid">
                    <span className="tabular font-medium">
                      {formatDateTime(new Date(r.startAt))} · {shortLabel(r.court)}
                    </span>
                    <span className="text-muted-foreground text-sm">
                      {GROUP_LEVEL_LABELS[r.level]} · {r.durationMin / 60} 小時
                    </span>
                  </span>
                  <span className="tabular shrink-0 text-[15px]">
                    {r.joinedCount} / {r.maxPlayers} 人
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="note-title" className="grid gap-2">
        <div className="flex items-center justify-between gap-2">
          <h2 id="note-title" className="text-lg font-semibold">
            備註
          </h2>
          {me.isOrganizer && active && !g.started && !editingNote && (
            <Button variant="ghost" onClick={() => setEditingNote(true)}>
              <Pencil aria-hidden />
              編輯
            </Button>
          )}
        </div>
        {editingNote ? (
          <form action={noteAction} className="grid gap-2">
            <input type="hidden" name="groupId" value={g.id} />
            <textarea
              name="note"
              rows={3}
              maxLength={GROUP.NOTE_MAX_LENGTH}
              defaultValue={g.note}
              aria-label="備註"
              className="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 rounded-lg border px-3 py-2 text-base outline-none focus-visible:ring-3"
            />
            {noteState.fieldErrors?.note && (
              <p className="text-destructive text-sm">{noteState.fieldErrors.note}</p>
            )}
            <div className="flex gap-2">
              <SubmitButton pendingText="儲存中…">儲存</SubmitButton>
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={() => setEditingNote(false)}
              >
                取消
              </Button>
            </div>
          </form>
        ) : (
          <p className="text-[15px] wrap-anywhere whitespace-pre-wrap">
            {g.note || <span className="text-muted-foreground">沒有備註</span>}
          </p>
        )}
      </section>

      <section aria-labelledby="members-title">
        <h2 id="members-title" className="mb-2 text-lg font-semibold">
          成員 <span className="tabular text-muted-foreground font-normal">{g.members.length}</span>
        </h2>
        <ul className="divide-y rounded-xl border">
          {g.members.map((u) => (
            <li key={u.id} className="flex min-h-12 items-center gap-2 px-4 py-2">
              <span className="font-medium break-all">{u.nickname}</span>
              {u.isNccuVerified && <NccuBadge />}
              {me.id === u.id && <YouTag />}
              {g.organizer?.id === u.id && (
                <span className="text-muted-foreground ml-auto flex items-center gap-1 text-sm">
                  <Crown className="size-3.5" aria-hidden />
                  發起人
                </span>
              )}
            </li>
          ))}
          {Array.from({ length: slotsToForm }, (_, i) => (
            <li
              key={`open-${i}`}
              className="text-muted-foreground flex min-h-12 items-center px-4 py-2 text-[15px]"
            >
              空位
            </li>
          ))}
          {extraSlots > 0 && (
            <li className="text-muted-foreground flex min-h-12 items-center px-4 py-2 text-[15px]">
              {slotsToForm > 0 ? "成團後" : ""}還可以再加入 {extraSlots} 人（上限 {g.maxPlayers}{" "}
              人）
            </li>
          )}
        </ul>
      </section>

      {g.waitlist.length > 0 && (
        <section aria-labelledby="waitlist-title">
          <h2 id="waitlist-title" className="mb-2 text-lg font-semibold">
            場邊報隊{" "}
            <span className="tabular text-muted-foreground font-normal">{g.waitlist.length}</span>
          </h2>
          <ol className="divide-y rounded-xl border">
            {g.waitlist.map((u, i) => (
              <li key={u.id} className="flex min-h-12 items-center gap-2 px-4 py-2">
                <span className="tabular text-muted-foreground w-6">{i + 1}.</span>
                <span className="break-all">{u.nickname}</span>
                {u.isNccuVerified && <NccuBadge />}
                {me.id === u.id && <YouTag />}
              </li>
            ))}
          </ol>
        </section>
      )}

      {me.isOrganizer && active && !g.started && (
        <section className="border-t pt-5">
          {confirm === "cancel" ? (
            <form
              action={cancelAction}
              className="border-destructive/30 bg-destructive/5 grid gap-2 rounded-lg border p-3"
            >
              <input type="hidden" name="groupId" value={g.id} />
              <p className="text-[15px]">確定取消這個揪團？所有成員與場邊報隊的人都會收到通知。</p>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  onClick={() => setConfirm(null)}
                  className="bg-white"
                >
                  不取消
                </Button>
                <SubmitButton pendingText="取消中…" variant="destructive">
                  確定取消揪團
                </SubmitButton>
              </div>
            </form>
          ) : (
            <Button
              variant="ghost"
              className="text-destructive w-full"
              onClick={() => setConfirm("cancel")}
            >
              取消揪團
            </Button>
          )}
        </section>
      )}

      {active && loggedIn && (
        <p className="text-muted-foreground flex items-center gap-1.5 text-sm">
          <Timer className="size-4" aria-hidden />
          開打前 {GROUP.LATE_WITHDRAW_HOURS} 小時內退出會記一次臨時退出，不扣信用分。
        </p>
      )}
    </div>
  );
}

function YouTag() {
  return (
    <span className="bg-foreground text-background rounded px-1.5 text-xs font-medium">你</span>
  );
}

/** 分享揪團：手機用系統分享選單（可傳到 LINE），不支援時複製連結。 */
function ShareButton({ title }: { title: string }) {
  const [copied, setCopied] = useState(false);
  const share = async () => {
    const url = window.location.href.replace(/\?.*$/, "");
    if (navigator.share) {
      try {
        await navigator.share({ title, text: `${title}，一起來打球！`, url });
        return;
      } catch {
        // 使用者取消分享：不做事
        return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt("複製這個連結分享給球友", url);
    }
  };
  return (
    <Button variant="outline" onClick={share} className="w-fit" aria-live="polite">
      <Share2 aria-hidden />
      {copied ? "已複製連結" : "分享給球友"}
    </Button>
  );
}

/** 同一個表單兩個送出鈕：用 name="decision" 區分讓他加入／婉拒。 */
function DecisionButton({
  value,
  variant,
  disabled,
  children,
}: {
  value: "accept" | "decline";
  variant?: "outline";
  disabled?: boolean;
  children: React.ReactNode;
}) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      name="decision"
      value={value}
      size="lg"
      variant={variant}
      disabled={pending || disabled}
    >
      {children}
    </Button>
  );
}

import { CREDIT, RESERVATION } from "@/config/rules";
import type { CreditEventReason } from "@/lib/enums";
import { notify } from "@/server/services/notification";
import type { Tx } from "@/server/types";

export type CreditLevel = "NORMAL" | "WARNING" | "SUSPENDED";

export const CREDIT_LEVEL_LABELS: Record<CreditLevel, string> = {
  NORMAL: "正常",
  WARNING: "警示",
  SUSPENDED: "停權",
};

/** §4.4：< 60 停權、60–79 警示、≥ 80 正常。 */
export function creditLevel(score: number): CreditLevel {
  if (score < CREDIT.SUSPEND_BELOW) return "SUSPENDED";
  if (score < CREDIT.WARNING_BELOW) return "WARNING";
  return "NORMAL";
}

export function canReserveByCredit(score: number): boolean {
  return score >= RESERVATION.MIN_CREDIT;
}

export function canBorrowByCredit(score: number): boolean {
  return score >= CREDIT.SUSPEND_BELOW;
}

/**
 * 調整信用分數並寫入 CreditEvent（需在 transaction 內呼叫）。
 * - 分數限制在 0–CREDIT.MAX；實際變動量（可能因上限被截掉）寫入事件
 * - 跌破停權門檻時記錄 suspendedAt；回到門檻以上時清除
 * - 等級改變時通知本人（FR-11：信用等級變動、停權）；呼叫端已另外發送通知時可傳 notifyLevelChange: false
 * 回傳調整前後的分數與等級。
 */
export async function applyCreditChange(
  tx: Tx,
  input: {
    userId: string;
    delta: number;
    reason: CreditEventReason;
    note: string;
    refId?: string;
    actorId?: string;
    at: Date;
    notifyLevelChange?: boolean;
  },
) {
  const user = await tx.user.findUniqueOrThrow({
    where: { id: input.userId },
    select: { creditScore: true, suspendedAt: true },
  });
  const before = user.creditScore;
  const after = Math.min(CREDIT.MAX, Math.max(0, before + input.delta));
  const applied = after - before;

  if (applied !== 0 || input.delta !== 0) {
    await tx.creditEvent.create({
      data: {
        userId: input.userId,
        delta: applied,
        reason: input.reason,
        note: input.note,
        refId: input.refId,
        actorId: input.actorId,
        createdAt: input.at,
      },
    });
  }

  const suspendedNow = after < CREDIT.SUSPEND_BELOW;
  await tx.user.update({
    where: { id: input.userId },
    data: {
      creditScore: after,
      suspendedAt: suspendedNow ? (user.suspendedAt ?? input.at) : null,
    },
  });

  const levelBefore = creditLevel(before);
  const levelAfter = creditLevel(after);
  if (levelBefore !== levelAfter && input.notifyLevelChange !== false) {
    await notify(tx, {
      userId: input.userId,
      type: "CREDIT_LEVEL_CHANGED",
      ...levelChangeMessage(levelBefore, levelAfter, before, after, input.note),
      link: "/me",
      at: input.at,
    });
  }

  return { before, after, applied, levelBefore, levelAfter };
}

/** 已另外發通知的呼叫端（遺失、損壞判定、尋回）用這句話補上等級變化；等級沒變時回空字串。 */
export function levelChangeNote(r: { levelBefore: CreditLevel; levelAfter: CreditLevel }): string {
  if (r.levelBefore === r.levelAfter) return "";
  const tail =
    r.levelAfter === "SUSPENDED"
      ? `，暫時不能借球（停權滿 ${CREDIT.SUSPEND_AUTO_RESTORE_DAYS} 天且沒有欠款會自動恢復）`
      : r.levelBefore === "SUSPENDED"
        ? "，可以再借球了"
        : "";
  return `信用等級：${CREDIT_LEVEL_LABELS[r.levelBefore]} → ${CREDIT_LEVEL_LABELS[r.levelAfter]}${tail}。`;
}

const LEVEL_RANK: Record<CreditLevel, number> = { SUSPENDED: 0, WARNING: 1, NORMAL: 2 };

function levelChangeMessage(
  from: CreditLevel,
  level: CreditLevel,
  before: number,
  after: number,
  note: string,
) {
  const change = `信用分數 ${before} → ${after}（${note}）`;
  const improved = LEVEL_RANK[level] > LEVEL_RANK[from];
  if (improved && from === "SUSPENDED") {
    return {
      title: "停權已解除",
      body:
        level === "WARNING"
          ? `${change}，可以再借球了。目前為警示等級，回到 ${RESERVATION.MIN_CREDIT} 分以上才能替團隊保留球。`
          : `${change}，可以再借球了。`,
    };
  }
  if (level === "SUSPENDED") {
    return {
      title: "帳號暫時停權",
      body: `${change}，低於 ${CREDIT.SUSPEND_BELOW} 暫時不能借球（揪團、回報人潮照常）。停權滿 ${CREDIT.SUSPEND_AUTO_RESTORE_DAYS} 天且沒有欠款，會自動恢復到 ${CREDIT.AUTO_RESTORE_SCORE} 分。`,
    };
  }
  if (level === "WARNING") {
    return {
      title: "信用等級變為警示",
      body: `${change}。低於 ${CREDIT.SUSPEND_BELOW} 會暫停借球，低於 ${RESERVATION.MIN_CREDIT} 不能替團隊保留球；準時還球每次 +${CREDIT.ON_TIME_RETURN}。`,
    };
  }
  return { title: "信用回到正常", body: `${change}，所有功能都可以使用了。` };
}

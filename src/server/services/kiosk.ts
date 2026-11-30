import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { KIOSK } from "@/config/rules";
import { BALL_EVENT_REASONS, type BallEventReason } from "@/lib/enums";
import { getAvailableCount } from "@/server/services/court";
import type { Db, Tx } from "@/server/types";

/** 智慧置物櫃 Kiosk 與動態 QR（FR-3）。 */

const SEC_MS = 1000;

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** 以球場代號＋kioskKey 驗證 Kiosk（常數時間比較）。 */
export async function authenticateKiosk(db: Db, courtCode: string, key: string | null | undefined) {
  if (!key) return null;
  const court = await db.court.findUnique({
    where: { code: courtCode },
    select: { id: true, code: true, name: true, kioskKey: true },
  });
  if (!court || !safeEqual(court.kioskKey, key)) return null;
  return { id: court.id, code: court.code, name: court.name };
}

function newToken(): string {
  return randomBytes(KIOSK.TOKEN_BYTES).toString("base64url");
}

function newShortCode(): string {
  return String(randomInt(0, 10 ** KIOSK.SHORT_CODE_LENGTH)).padStart(KIOSK.SHORT_CODE_LENGTH, "0");
}

/**
 * 取得 Kiosk 目前要顯示的 token：沿用「建立未滿 30 秒、未使用、未過期」的 token，否則產生新的。
 * 使用過的 token 不再顯示，所以借還後下一次輪詢就會換新 QR（FR-3.2 AC）。
 */
export async function currentKioskToken(db: Db, courtId: string, at: Date) {
  const rotateSince = new Date(at.getTime() - KIOSK.TOKEN_ROTATE_SEC * SEC_MS);
  const existing = await db.kioskToken.findFirst({
    where: { courtId, usedAt: null, expiresAt: { gt: at }, createdAt: { gt: rotateSince } },
    orderBy: { createdAt: "desc" },
    select: { token: true, shortCode: true, createdAt: true, expiresAt: true },
  });
  if (existing) return existing;

  // 短代碼在所有有效 token 中唯一（手動輸入時才找得到唯一對象）
  for (let attempt = 0; attempt < 10; attempt++) {
    const shortCode = newShortCode();
    const clash = await db.kioskToken.findFirst({
      where: { shortCode, usedAt: null, expiresAt: { gt: at } },
      select: { id: true },
    });
    if (clash) continue;
    return db.kioskToken.create({
      data: {
        courtId,
        token: newToken(),
        shortCode,
        createdAt: at,
        expiresAt: new Date(at.getTime() + KIOSK.TOKEN_VALID_SEC * SEC_MS),
      },
      select: { token: true, shortCode: true, createdAt: true, expiresAt: true },
    });
  }
  throw new Error("無法產生不重複的短代碼");
}

export type TokenProblem = "NOT_FOUND" | "EXPIRED" | "USED";

/** 查詢 token 是否可用（不消耗）。 */
export async function inspectToken(db: Db, token: string, at: Date) {
  const row = await db.kioskToken.findUnique({
    where: { token },
    select: {
      id: true,
      usedAt: true,
      usedByUserId: true,
      expiresAt: true,
      court: { select: { id: true, code: true, name: true } },
    },
  });
  if (!row) return { ok: false as const, problem: "NOT_FOUND" as TokenProblem };
  if (row.usedAt) {
    return { ok: false as const, problem: "USED" as TokenProblem, usedByUserId: row.usedByUserId };
  }
  if (row.expiresAt.getTime() <= at.getTime()) {
    return { ok: false as const, problem: "EXPIRED" as TokenProblem };
  }
  return { ok: true as const, tokenId: row.id, court: row.court, expiresAt: row.expiresAt };
}

/** 手動輸入 6 碼短代碼 → 對應的有效 token（FR-3.6）。 */
export async function findTokenByShortCode(db: Db, shortCode: string, at: Date) {
  const row = await db.kioskToken.findFirst({
    where: { shortCode, usedAt: null, expiresAt: { gt: at } },
    orderBy: { createdAt: "desc" },
    select: { token: true },
  });
  return row?.token ?? null;
}

/**
 * 在 transaction 內消耗 token（單次使用）：只有「未使用且未過期」時才會成功。
 * 回傳 false 代表已失效（過期或被用掉），呼叫端應整個 transaction 放棄。
 */
export async function consumeToken(
  tx: Tx,
  input: { token: string; userId: string; action: string; slotNo: number; at: Date },
): Promise<boolean> {
  const { count } = await tx.kioskToken.updateMany({
    where: { token: input.token, usedAt: null, expiresAt: { gt: input.at } },
    data: {
      usedAt: input.at,
      usedByUserId: input.userId,
      resultAction: input.action,
      resultSlotNo: input.slotNo,
    },
  });
  return count === 1;
}

const FEEDBACK_REASONS: BallEventReason[] = [
  BALL_EVENT_REASONS.BORROW,
  BALL_EVENT_REASONS.CLAIM,
  BALL_EVENT_REASONS.RETURN,
  BALL_EVENT_REASONS.RETURN_DAMAGED,
  BALL_EVENT_REASONS.PROBLEM_REPORT,
];

export type KioskFeedback = { kind: "TAKE" | "PUT"; slotNo: number; secondsLeft: number };

/** 最近 10 秒內的開格動作（FR-3.5）：借／領取 → 請取球；還球／回報問題 → 請放入球。 */
export async function latestKioskFeedback(
  db: Db,
  courtId: string,
  at: Date,
): Promise<KioskFeedback | null> {
  const since = new Date(at.getTime() - KIOSK.FEEDBACK_DISPLAY_SEC * SEC_MS);
  const ev = await db.ballEvent.findFirst({
    where: {
      ball: { courtId },
      reason: { in: FEEDBACK_REASONS },
      createdAt: { gt: since, lte: at },
    },
    orderBy: { createdAt: "desc" },
    select: { reason: true, createdAt: true, ball: { select: { slotNo: true } } },
  });
  if (!ev) return null;
  const take = ev.reason === BALL_EVENT_REASONS.BORROW || ev.reason === BALL_EVENT_REASONS.CLAIM;
  const secondsLeft = Math.max(
    1,
    Math.ceil(
      (ev.createdAt.getTime() + KIOSK.FEEDBACK_DISPLAY_SEC * SEC_MS - at.getTime()) / SEC_MS,
    ),
  );
  return { kind: take ? "TAKE" : "PUT", slotNo: ev.ball.slotNo, secondsLeft };
}

export type SlotState = "BALL" | "EMPTY" | "SERVICE";

function slotState(status: string): SlotState {
  if (status === "AVAILABLE") return "BALL";
  if (status === "BORROWED" || status === "LOST") return "EMPTY";
  return "SERVICE"; // 待檢查、損壞、維修
}

/** Kiosk 畫面所需的全部狀態（每 2 秒輪詢）。 */
export async function getKioskState(
  db: Db,
  court: { id: string; code: string; name: string },
  at: Date,
) {
  const [token, available, feedback, balls] = await Promise.all([
    currentKioskToken(db, court.id, at),
    getAvailableCount(db, court.id, at),
    latestKioskFeedback(db, court.id, at),
    db.ball.findMany({
      where: { courtId: court.id },
      orderBy: { slotNo: "asc" },
      select: { slotNo: true, status: true },
    }),
  ]);
  const rotateAt = token.createdAt.getTime() + KIOSK.TOKEN_ROTATE_SEC * SEC_MS;
  return {
    court: { code: court.code, name: court.name },
    available,
    token: token.token,
    shortCode: token.shortCode,
    /** 距離換新 QR 的秒數（以伺服器 now() 計算，支援時間快轉） */
    secondsToRotate: Math.max(0, Math.ceil((rotateAt - at.getTime()) / SEC_MS)),
    /** 這個 QR 還有幾秒有效（斷線時用來判斷畫面上的 QR 是否已失效） */
    secondsToExpire: Math.max(0, Math.floor((token.expiresAt.getTime() - at.getTime()) / SEC_MS)),
    /** 置物櫃格位：有球／借出（空格）／檢修中 */
    slots: balls.map((b) => ({ slotNo: b.slotNo, state: slotState(b.status) })),
    feedback,
  };
}

/** 排程清除過期 token（§9 第 9 項）。保留使用過的紀錄作稽核。 */
export async function deleteExpiredKioskTokens(db: Db, at: Date) {
  const { count } = await db.kioskToken.deleteMany({
    where: { usedAt: null, expiresAt: { lte: at } },
  });
  return count;
}

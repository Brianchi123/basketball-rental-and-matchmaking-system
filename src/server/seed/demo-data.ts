/**
 * Demo 種子資料（spec.md §10）。
 * 所有時間以傳入的 at（= now()）為基準，所以重設後揪團、借用的相對時間永遠正確。
 * 費用、扣分、點數一律由 src/config/rules.ts 推算，不寫死。
 */
import { randomBytes } from "node:crypto";
import { BORROW, COUPONS, CREDIT, POINTS, type CrowdLevel, type GroupLevel } from "@/config/rules";
import type { Prisma } from "@/generated/prisma/client";
import type { BallStatus, GroupStatus } from "@/lib/enums";
import { hashPassword } from "@/lib/password";

type Db = Prisma.TransactionClient;

import { DEMO_ACCOUNTS, DEMO_PASSWORD, type DemoAccountKey } from "./demo-accounts";

export { DEMO_ACCOUNTS, DEMO_PASSWORD, type DemoAccountKey };

/** spec.md §10 指定的 demo 信用分數 */
export const DEMO_CREDIT = { warn: 70, suspended: 50 } as const;

/** 政大旁河堤 10 個籃球場（代號 C01–C10 依序對應 A1–A10）。 */
const COURTS: Array<{ name: string; lat: number; lng: number }> = [
  { name: "河堤籃球場 A1", lat: 24.995368, lng: 121.573929 },
  { name: "河堤籃球場 A2", lat: 24.995483, lng: 121.573791 },
  { name: "河堤籃球場 A3", lat: 24.99331, lng: 121.571704 },
  { name: "河堤籃球場 A4", lat: 24.99296, lng: 121.571621 },
  { name: "河堤籃球場 A5", lat: 24.989651, lng: 121.571112 },
  { name: "河堤籃球場 A6", lat: 24.988674, lng: 121.572361 },
  { name: "河堤籃球場 A7", lat: 24.986336, lng: 121.571815 },
  { name: "河堤籃球場 A8", lat: 24.985903, lng: 121.572849 },
  { name: "河堤籃球場 A9", lat: 24.985551, lng: 121.572842 },
  { name: "河堤籃球場 A10", lat: 24.983418, lng: 121.571091 },
];
const BALLS_PER_COURT = 6;

/**
 * 非 AVAILABLE 的球（其餘皆可借），讓地圖有綠黃紅變化：
 * C08 → 0 顆（紅）、C09 → 2 顆（黃）、C10 → 1 顆（黃），其他 6 顆（綠）。
 * BORROWED／PENDING_INSPECTION 的狀態由下方的借用紀錄產生，這裡只列管理者設定的狀態。
 */
const ADMIN_BALL_STATUS: Record<string, BallStatus> = {
  "B-C08-04": "MAINTENANCE",
  "B-C08-05": "MAINTENANCE",
  "B-C08-06": "DAMAGED",
  "B-C09-02": "MAINTENANCE",
  "B-C09-03": "MAINTENANCE",
  "B-C09-04": "DAMAGED",
  "B-C10-02": "MAINTENANCE",
  "B-C10-03": "MAINTENANCE",
  "B-C10-04": "MAINTENANCE",
  "B-C10-05": "DAMAGED",
};

/** 借用中的球 → 借用者 */
const ACTIVE_BORROWERS: Record<string, DemoAccountKey> = {
  "B-C08-01": "player1",
  "B-C08-02": "player2",
  "B-C09-01": "player3",
  "B-C10-01": "player4",
};

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** 計費單位數（§4.1：未滿一單位以一單位計，最少 1）。 */
const billingUnits = (minutes: number) => Math.max(1, Math.ceil(minutes / BORROW.BILLING_UNIT_MIN));
/** 逾期扣分（§4.4：每單位扣分，有上限）。 */
const overduePenalty = (overdueMin: number) =>
  Math.max(CREDIT.OVERDUE_CAP, billingUnits(overdueMin) * CREDIT.OVERDUE_PER_UNIT);

/** 對齊到下一個整點或半點，讓揪團時間好讀。 */
const roundUpToHalfHour = (t: number) => Math.ceil(t / (30 * MIN)) * (30 * MIN);

export interface SeedResult {
  users: Record<DemoAccountKey, string>;
  courts: Array<{ code: string; kioskKey: string }>;
}

export async function seedDemoData(db: Db, at: Date): Promise<SeedResult> {
  const t0 = at.getTime();
  const ts = (offsetMs: number) => new Date(t0 + offsetMs);
  const passwordHash = await hashPassword(DEMO_PASSWORD);

  // ── 帳號 ─────────────────────────────────────────────────────
  // 信用分數先以初始值建立，之後由信用事件推算到目標值（分數 = 初始 + 事件加總）。
  const overrides: Partial<
    Record<DemoAccountKey, { role?: string; nccuEmail?: string; suspendedAt?: Date }>
  > = {
    admin: { role: "ADMIN" },
    nccu: { nccuEmail: "ajie@nccu.edu.tw" },
    suspended: { suspendedAt: ts(-3 * DAY) },
  };
  const users = {} as Record<DemoAccountKey, string>;
  for (const key of Object.keys(DEMO_ACCOUNTS) as DemoAccountKey[]) {
    const acc = DEMO_ACCOUNTS[key];
    const o = overrides[key] ?? {};
    const user = await db.user.create({
      data: {
        email: acc.email,
        nickname: acc.nickname,
        passwordHash,
        role: o.role ?? "MEMBER",
        isNccuVerified: Boolean(o.nccuEmail),
        nccuEmail: o.nccuEmail ?? null,
        creditScore: CREDIT.INITIAL,
        suspendedAt: o.suspendedAt ?? null,
        createdAt: ts(-30 * DAY),
      },
    });
    users[key] = user.id;
  }

  async function addPoints(
    who: DemoAccountKey,
    delta: number,
    type: string,
    note: string,
    offset: number,
  ) {
    await db.pointTransaction.create({
      data: { userId: users[who], delta, type, note, createdAt: ts(offset) },
    });
    await db.user.update({ where: { id: users[who] }, data: { points: { increment: delta } } });
  }
  async function addCredit(
    who: DemoAccountKey,
    delta: number,
    reason: string,
    note: string,
    offset: number,
    refId?: string,
  ) {
    if (delta === 0) return;
    await db.creditEvent.create({
      data: { userId: users[who], delta, reason, note, refId, createdAt: ts(offset) },
    });
    await db.user.update({
      where: { id: users[who] },
      data: { creditScore: { increment: delta } },
    });
  }

  // 政大會員：驗證點數＋歷史累積＋2 次準時還球 −兌換 1 張免費 30 分鐘券，合計 120 點（spec.md §10）
  const NCCU_ON_TIME_RETURNS = 2;
  await addPoints("nccu", POINTS.NCCU_VERIFIED, "NCCU_VERIFIED", "完成政大驗證", -29 * DAY);
  await addPoints(
    "nccu",
    120 -
      POINTS.NCCU_VERIFIED -
      NCCU_ON_TIME_RETURNS * POINTS.ON_TIME_RETURN +
      COUPONS.FREE_30MIN.cost,
    "CROWD_REPORT",
    "示範資料：歷史累積",
    -20 * DAY,
  );

  // ── 球場與球 ─────────────────────────────────────────────────
  const courts: SeedResult["courts"] = [];
  const courtIds: Record<string, string> = {};
  const ballIds: Record<string, string> = {};
  for (let i = 0; i < COURTS.length; i++) {
    const n = String(i + 1).padStart(2, "0");
    const code = `C${n}`;
    const { name, lat, lng } = COURTS[i];
    const kioskKey = randomBytes(16).toString("base64url");
    const court = await db.court.create({
      data: {
        code,
        name,
        lat,
        lng,
        address: "政大旁河堤",
        kioskKey,
        lockerSlots: BALLS_PER_COURT,
      },
    });
    courtIds[code] = court.id;
    courts.push({ code, kioskKey });

    for (let slot = 1; slot <= BALLS_PER_COURT; slot++) {
      const ballCode = `B-${code}-${String(slot).padStart(2, "0")}`;
      const ball = await db.ball.create({
        data: { code: ballCode, courtId: court.id, slotNo: slot, status: "AVAILABLE" },
      });
      ballIds[ballCode] = ball.id;
    }
  }

  async function setBallStatus(
    ballCode: string,
    from: BallStatus,
    to: BallStatus,
    reason: string,
    offset: number,
    actor?: DemoAccountKey,
  ) {
    await db.ball.update({ where: { id: ballIds[ballCode] }, data: { status: to } });
    await db.ballEvent.create({
      data: {
        ballId: ballIds[ballCode],
        fromStatus: from,
        toStatus: to,
        reason,
        actorId: actor ? users[actor] : null,
        createdAt: ts(offset),
      },
    });
  }

  /** 已結束的歷史借用：借出／歸還都寫入 BallEvent；回傳借用與費用。 */
  async function pastBorrow(opts: {
    who: DemoAccountKey;
    ballCode: string;
    borrowedOffset: number;
    usedMin: number;
    condition: "NORMAL" | "DAMAGED";
    rate?: number;
  }) {
    const courtCode = opts.ballCode.slice(2, 5);
    const rate = opts.rate ?? BORROW.RATE_GENERAL;
    const borrowedAt = ts(opts.borrowedOffset);
    const dueAt = new Date(borrowedAt.getTime() + BORROW.MAX_BORROW_MIN * MIN);
    const returnedOffset = opts.borrowedOffset + opts.usedMin * MIN;
    const fee = billingUnits(opts.usedMin) * rate;
    const borrow = await db.borrow.create({
      data: {
        userId: users[opts.who],
        ballId: ballIds[opts.ballCode],
        courtId: courtIds[courtCode],
        borrowedAt,
        dueAt,
        returnedAt: ts(returnedOffset),
        status: "RETURNED",
        isOverdue: opts.usedMin > BORROW.MAX_BORROW_MIN,
        rateApplied: rate,
        fee,
        returnCondition: opts.condition,
      },
    });
    await setBallStatus(
      opts.ballCode,
      "AVAILABLE",
      "BORROWED",
      "BORROW",
      opts.borrowedOffset,
      opts.who,
    );
    await setBallStatus(
      opts.ballCode,
      "BORROWED",
      opts.condition === "NORMAL" ? "AVAILABLE" : "PENDING_INSPECTION",
      opts.condition === "NORMAL" ? "RETURN" : "RETURN_DAMAGED",
      returnedOffset,
      opts.who,
    );
    return { borrow, fee, returnedOffset, overdueMin: opts.usedMin - BORROW.MAX_BORROW_MIN };
  }

  // ── 管理者設定的球況（維修、損壞） ───────────────────────────
  for (const [ballCode, status] of Object.entries(ADMIN_BALL_STATUS)) {
    await setBallStatus(ballCode, "AVAILABLE", status, "種子資料：管理者設定", -2 * DAY, "admin");
  }

  // ── 歷史借用、損壞回報、欠款、信用事件 ───────────────────────
  // 1) 籃板王昨天在 C08 還球時回報損壞 → 球待檢查、1 筆待判定損壞回報
  const dmg = await pastBorrow({
    who: "player5",
    ballCode: "B-C08-03",
    borrowedOffset: -1 * DAY - 2 * HOUR,
    usedMin: 60,
    condition: "DAMAGED",
  });
  await db.payment.create({
    data: {
      userId: users.player5,
      borrowId: dmg.borrow.id,
      type: "RENTAL",
      amount: dmg.fee,
      method: "LINEPAY",
      status: "PAID",
      paidAt: ts(dmg.returnedOffset),
      createdAt: ts(dmg.returnedOffset),
    },
  });
  await db.damageReport.create({
    data: {
      ballId: ballIds["B-C08-03"],
      borrowId: dmg.borrow.id,
      reporterId: users.player5,
      suspectUserId: users.player5,
      source: "RETURN",
      description: "球皮有一道裂痕，拍起來有點歪",
      status: "PENDING",
      createdAt: ts(dmg.returnedOffset),
    },
  });

  // 2) 阿凱上週逾期 3 小時歸還（付清）→ 信用推算到 70
  const warn = await pastBorrow({
    who: "warn",
    ballCode: "B-C02-01",
    borrowedOffset: -6 * DAY - 6 * HOUR,
    usedMin: BORROW.MAX_BORROW_MIN + 180,
    condition: "NORMAL",
  });
  await db.payment.create({
    data: {
      userId: users.warn,
      borrowId: warn.borrow.id,
      type: "RENTAL",
      amount: warn.fee,
      method: "EASYCARD",
      status: "PAID",
      paidAt: ts(warn.returnedOffset),
      createdAt: ts(warn.returnedOffset),
    },
  });
  const warnPenalty = overduePenalty(warn.overdueMin);
  await addCredit(
    "warn",
    warnPenalty,
    "OVERDUE",
    `逾期 ${warn.overdueMin} 分鐘歸還`,
    warn.returnedOffset,
    warn.borrow.id,
  );
  await addCredit(
    "warn",
    DEMO_CREDIT.warn - CREDIT.INITIAL - warnPenalty,
    "ADMIN_ADJUST",
    "種子資料：先前紀錄",
    -10 * DAY,
  );

  // 3) 大雄逾期 3 小時且付款失敗 → 信用推算到 50、停權、1 筆欠款
  const susp = await pastBorrow({
    who: "suspended",
    ballCode: "B-C04-01",
    borrowedOffset: -3 * DAY - 6 * HOUR,
    usedMin: BORROW.MAX_BORROW_MIN + 180,
    condition: "NORMAL",
  });
  await db.payment.create({
    data: {
      userId: users.suspended,
      borrowId: susp.borrow.id,
      type: "RENTAL",
      amount: susp.fee,
      method: "LINEPAY",
      status: "FAILED",
      createdAt: ts(susp.returnedOffset),
    },
  });
  const suspPenalty = overduePenalty(susp.overdueMin);
  await addCredit(
    "suspended",
    DEMO_CREDIT.suspended - CREDIT.INITIAL - suspPenalty,
    "ADMIN_ADJUST",
    "種子資料：先前紀錄",
    -10 * DAY,
  );
  await addCredit(
    "suspended",
    suspPenalty,
    "OVERDUE",
    `逾期 ${susp.overdueMin} 分鐘歸還`,
    susp.returnedOffset,
    susp.borrow.id,
  );

  // ── 借用中（BORROWED 的球） ───────────────────────────────────
  for (const [ballCode, who] of Object.entries(ACTIVE_BORROWERS)) {
    const courtCode = ballCode.slice(2, 5);
    const borrowedOffset = -40 * MIN;
    const borrowedAt = ts(borrowedOffset);
    await db.borrow.create({
      data: {
        userId: users[who],
        ballId: ballIds[ballCode],
        courtId: courtIds[courtCode],
        borrowedAt,
        dueAt: new Date(borrowedAt.getTime() + BORROW.MAX_BORROW_MIN * MIN),
        status: "ACTIVE",
        rateApplied: BORROW.RATE_GENERAL,
      },
    });
    await setBallStatus(ballCode, "AVAILABLE", "BORROWED", "BORROW", borrowedOffset, who);
  }

  // ── 揪團 ─────────────────────────────────────────────────────
  interface SeedGroup {
    court: string;
    startAt: Date;
    durationMin: number;
    /** 成團人數 */
    min: number;
    /** 人數上限（省略時等於成團人數） */
    max?: number;
    level: GroupLevel;
    note: string;
    wantReserve: boolean;
    organizer: DemoAccountKey;
    members: DemoAccountKey[]; // 含發起人，依加入順序
    waitlist?: DemoAccountKey[];
  }
  const half = (offsetMs: number) => new Date(roundUpToHalfHour(t0 + offsetMs));
  const groups: SeedGroup[] = [
    {
      court: "C02",
      startAt: half(3 * HOUR),
      durationMin: 120,
      min: 4,
      max: 6,
      level: "CASUAL",
      note: "下班後打 3v3，4 人到就先開打，歡迎新朋友",
      wantReserve: false,
      organizer: "player1",
      members: ["player1", "player2"],
    },
    {
      // 差 1 人成團
      court: "C04",
      startAt: half(5 * HOUR),
      durationMin: 90,
      min: 4,
      level: "INTERMEDIATE",
      note: "打半場 2v2，再一位就成團！",
      wantReserve: true,
      organizer: "player3",
      members: ["player3", "player4", "warn"],
    },
    {
      court: "C06",
      startAt: half(DAY + 2 * HOUR),
      durationMin: 60,
      min: 6,
      max: 10,
      level: "BEGINNER",
      note: "新手友善，慢慢打",
      wantReserve: false,
      organizer: "general",
      members: ["general"],
    },
    {
      // 已成團＋勾選保留球：約 20 分鐘後開打，可直接 demo 自動保留
      court: "C05",
      startAt: new Date(Math.ceil((t0 + 20 * MIN) / MIN) * MIN),
      durationMin: 90,
      min: 4,
      level: "INTERMEDIATE",
      note: "人到齊了，準備開打！",
      wantReserve: true,
      organizer: "nccu",
      members: ["nccu", "player5", "player6", "player2"],
    },
    {
      // 額滿並有人場邊報隊
      court: "C07",
      startAt: half(2 * DAY),
      durationMin: 120,
      min: 4,
      level: "ADVANCED",
      note: "強度高，全場跑起來",
      wantReserve: false,
      organizer: "player4",
      members: ["player4", "player1", "player3", "player5"],
      waitlist: ["player6", "general"],
    },
  ];

  const groupIdByCourt: Record<string, string> = {};
  for (const [gi, g] of groups.entries()) {
    const status: GroupStatus = g.members.length >= g.min ? "FULL" : "RECRUITING";
    const createdAt = ts(-(gi + 2) * HOUR);
    const group = await db.group.create({
      data: {
        organizerId: users[g.organizer],
        courtId: courtIds[g.court],
        startAt: g.startAt,
        durationMin: g.durationMin,
        minPlayers: g.min,
        maxPlayers: g.max ?? g.min,
        level: g.level,
        note: g.note,
        wantReserve: g.wantReserve,
        status,
        // 已成團的種子團視為已發過成團通知（之後人數變動不重複通知；也計入「揪團王」徽章）
        fullNotifiedAt: status === "FULL" ? createdAt : null,
        createdAt,
      },
    });
    groupIdByCourt[g.court] = group.id;
    const entries: Array<[DemoAccountKey, "JOINED" | "WAITLISTED"]> = [
      ...g.members.map((m) => [m, "JOINED"] as [DemoAccountKey, "JOINED"]),
      ...(g.waitlist ?? []).map((w) => [w, "WAITLISTED"] as [DemoAccountKey, "WAITLISTED"]),
    ];
    for (const [order, [who, memberStatus]] of entries.entries()) {
      await db.groupMember.create({
        data: {
          groupId: group.id,
          userId: users[who],
          status: memberStatus,
          joinedAt: new Date(createdAt.getTime() + order * MIN),
        },
      });
    }
  }

  // ── 人潮回報 ─────────────────────────────────────────────────
  const crowd: Array<[string, CrowdLevel, DemoAccountKey, number]> = [
    ["C01", "NORMAL", "player1", -10 * MIN],
    ["C02", "EMPTY", "player2", -25 * MIN],
    ["C04", "CROWDED", "player3", -5 * MIN],
    ["C08", "FULL", "player4", -15 * MIN],
    ["C05", "NORMAL", "player6", -2 * HOUR], // 超過 60 分鐘，視為暫無回報
  ];
  for (const [court, level, who, offset] of crowd) {
    await db.crowdReport.create({
      data: {
        courtId: courtIds[court],
        userId: users[who],
        level,
        pointsAwarded: 0,
        createdAt: ts(offset),
      },
    });
  }

  // ── Demo 現成狀態：demo 時間短，開場就能展示，不必現場操作 ─────────
  // 通知都標成已寄出 Email（重設資料時不會補寄一堆信）
  async function demoNotice(
    who: DemoAccountKey,
    offset: number,
    n: { type: string; title: string; body: string; link?: string; read?: boolean },
  ) {
    await db.notification.create({
      data: {
        userId: users[who],
        type: n.type,
        title: n.title,
        body: n.body,
        link: n.link,
        readAt: n.read ? ts(offset) : null,
        emailSentAt: ts(offset),
        createdAt: ts(offset),
      },
    });
  }

  // 1) 政大阿傑：兩次準時還球的歷史（借用紀錄、「初次借球」徽章、準時達人進度）
  for (const [i, ballCode] of ["B-C01-02", "B-C02-03"].entries()) {
    const h = await pastBorrow({
      who: "nccu",
      ballCode,
      borrowedOffset: -(5 - i * 2) * DAY - 3 * HOUR,
      usedMin: 60,
      condition: "NORMAL",
      rate: BORROW.RATE_NCCU,
    });
    await db.payment.create({
      data: {
        userId: users.nccu,
        borrowId: h.borrow.id,
        type: "RENTAL",
        amount: h.fee,
        method: "LINEPAY",
        status: "PAID",
        paidAt: ts(h.returnedOffset),
        createdAt: ts(h.returnedOffset),
      },
    });
    // 信用已是上限 100：事件照記（delta 0），點數 +3
    await db.creditEvent.create({
      data: {
        userId: users.nccu,
        delta: 0,
        reason: "ON_TIME",
        refId: h.borrow.id,
        note: "準時歸還（已達上限）",
        createdAt: ts(h.returnedOffset),
      },
    });
    await db.pointTransaction.create({
      data: {
        userId: users.nccu,
        delta: POINTS.ON_TIME_RETURN,
        type: "ON_TIME_RETURN",
        note: "準時歸還",
        refId: h.borrow.id,
        createdAt: ts(h.returnedOffset),
      },
    });
  }

  // 2) 政大阿傑：一張可直接使用的免費 30 分鐘券（付款頁可選用）
  const coupon = await db.coupon.create({
    data: {
      userId: users.nccu,
      type: "FREE_30MIN",
      expiresAt: ts(20 * DAY),
      createdAt: ts(-2 * DAY),
    },
  });
  await db.pointTransaction.create({
    data: {
      userId: users.nccu,
      delta: -COUPONS.FREE_30MIN.cost,
      type: "REDEEM",
      note: `兌換${COUPONS.FREE_30MIN.label}`,
      refId: coupon.id,
      createdAt: ts(-2 * DAY),
    },
  });

  // 上面兩筆準時還球（+3×2）與兌換（−100）直接寫入點數紀錄，餘額一併調整（合計維持 120）
  await db.user.update({
    where: { id: users.nccu },
    data: {
      points: {
        increment: NCCU_ON_TIME_RETURNS * POINTS.ON_TIME_RETURN - COUPONS.FREE_30MIN.cost,
      },
    },
  });

  // 3) 路過小明在 A7 額滿團場邊報隊，已附一句話「請求加入」，等發起人控衛阿哲回覆
  const a7 = groupIdByCourt.C07;
  const requestNote = "我一個人，打後衛，可以補位";
  await db.joinRequest.create({
    data: {
      groupId: a7,
      userId: users.general,
      note: requestNote,
      status: "PENDING",
      createdAt: ts(-20 * MIN),
    },
  });
  await demoNotice("player4", -20 * MIN, {
    type: "JOIN_REQUEST",
    title: "有人請求加入你的揪團",
    body: `路過小明 想加入 河堤籃球場 A7 的團：「${requestNote}」。可以到揪團頁「讓他加入」或婉拒。`,
    link: `/groups/${a7}#requests`,
  });

  // 4) 政大阿傑：A5 的團成團通知（未讀）與先前付款成功（已讀），鈴鐺一開場就有數字
  const a5 = groupIdByCourt.C05;
  await demoNotice("nccu", -30 * MIN, {
    type: "GROUP_FULL",
    title: "揪團成團了！",
    body: "河堤籃球場 A5 的團到成團人數了，準備開打！開打前 15 分鐘系統會嘗試替團隊保留 1 顆球。",
    link: `/groups/${a5}`,
  });
  await demoNotice("nccu", -3 * DAY, {
    type: "PAYMENT_PAID",
    title: "付款成功",
    body: "已付款 NT$20。",
    link: "/me",
    read: true,
  });

  return { users, courts };
}

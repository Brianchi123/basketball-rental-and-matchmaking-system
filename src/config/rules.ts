/**
 * 所有可調整的業務參數（spec.md §4 及各 FR 中的數字）。
 * 規則：業務數字只能定義在這裡，其他檔案一律 import 使用，不可寫死。
 */

// ── §4.1 借球與計費 ─────────────────────────────────────────────
export const BORROW = {
  /** 每人同時最多借幾顆 */
  MAX_ACTIVE_BORROWS: 1,
  /** 計費單位（分鐘），未滿一單位以一單位計，最少 1 單位 */
  BILLING_UNIT_MIN: 30,
  /** 一般會員每單位費率（NT$） */
  RATE_GENERAL: 20,
  /** 政大會員每單位費率（NT$，半價） */
  RATE_NCCU: 10,
  /** 借用上限（分鐘），超過即逾期（仍持續計費） */
  MAX_BORROW_MIN: 180,
  /** 借出後幾分鐘內回報「球有問題」可免費取消 */
  PROBLEM_REPORT_GRACE_MIN: 5,
  /** 逾期超過幾小時未還判定遺失 */
  LOST_AFTER_OVERDUE_HOURS: 24,
  /** 遺失賠償（NT$） */
  LOST_COMPENSATION: 500,
  /** 人為嚴重損壞賠償（NT$） */
  DAMAGE_COMPENSATION: 300,
  /** 到期前幾分鐘提醒 */
  DUE_REMINDER_BEFORE_MIN: 15,
  /** 逾期通知間隔（分鐘） */
  OVERDUE_NOTIFY_INTERVAL_MIN: 30,
  /** 逾期通知最多次數 */
  OVERDUE_NOTIFY_MAX: 3,
} as const;

// ── §4.2 揪團 ───────────────────────────────────────────────────
export const GROUP_LEVELS = ["CASUAL", "BEGINNER", "INTERMEDIATE", "ADVANCED"] as const;
export type GroupLevel = (typeof GROUP_LEVELS)[number];

export const GROUP_LEVEL_LABELS: Record<GroupLevel, string> = {
  CASUAL: "隨便打",
  BEGINNER: "新手",
  INTERMEDIATE: "中等",
  ADVANCED: "強度高",
};

export const GROUP = {
  /** 成團人數、人數上限可設定的最小值（含發起人） */
  MIN_PLAYERS: 2,
  /** 成團人數、人數上限可設定的最大值（含發起人） */
  MAX_PLAYERS: 20,
  /** 場邊報隊（候補）人數上限 */
  WAITLIST_MAX: 10,
  /** 發起後每團最多再多收幾人（「多收 1 人」與「讓他加入」合併計算） */
  EXTRA_MAX: 5,
  /** 額滿時推薦「開始時間相差幾小時內」的其他揪團 */
  RECOMMEND_WINDOW_HOURS: 2,
  /** 額滿時最多推薦幾個其他揪團 */
  RECOMMEND_MAX: 3,
  /** 「請求加入」附言字數上限（Phase 8） */
  JOIN_REQUEST_NOTE_MAX: 50,
  /** 開打前幾小時內退出記為「臨時退出」（不扣信用分） */
  LATE_WITHDRAW_HOURS: 2,
  /** 開打後幾分鐘自動結束 */
  AUTO_CLOSE_AFTER_MIN: 120,
  /** 開始時間最遠可設定幾天後 */
  MAX_DAYS_AHEAD: 14,
  /** 可選的預計時長（分鐘） */
  DURATION_OPTIONS_MIN: [60, 90, 120, 180],
  /** 備註字數上限 */
  NOTE_MAX_LENGTH: 200,
  /** 球場卡片「即將開始」的揪團時間範圍（小時） */
  UPCOMING_WINDOW_HOURS: 2,
} as const;

// ── §4.3 保留球 ─────────────────────────────────────────────────
export const RESERVATION = {
  /** 開打前幾分鐘起可保留 */
  OPEN_BEFORE_MIN: 15,
  /** 保留至開打後幾分鐘 */
  HOLD_AFTER_MIN: 15,
  /** 保留所需最低信用分數 */
  MIN_CREDIT: 80,
  /** 每團同時最多有效保留數 */
  MAX_ACTIVE_PER_GROUP: 1,
  /** 未領取濫用：統計區間（天） */
  NO_SHOW_WINDOW_DAYS: 30,
  /** 未領取濫用：區間內累積次數門檻 */
  NO_SHOW_LIMIT: 3,
  /** 達門檻後禁止保留天數 */
  NO_SHOW_BAN_DAYS: 14,
} as const;

// ── §4.4 信用分數（只用於球具相關行為） ────────────────────────
export const CREDIT = {
  INITIAL: 100,
  MAX: 100,
  /** 準時且無損壞歸還 */
  ON_TIME_RETURN: 2,
  /** 逾期每滿／未滿一個計費單位扣分 */
  OVERDUE_PER_UNIT: -5,
  /** 單次借用逾期扣分上限 */
  OVERDUE_CAP: -30,
  LOST: -40,
  DAMAGE_MINOR: -10,
  DAMAGE_SEVERE: -30,
  /** 低於此分數為「警示」：不可保留球 */
  WARNING_BELOW: 80,
  /** 低於此分數為「停權」：不可借球 */
  SUSPEND_BELOW: 60,
  /** 停權滿幾天且無欠款自動恢復 */
  SUSPEND_AUTO_RESTORE_DAYS: 14,
  /** 自動恢復後的分數 */
  AUTO_RESTORE_SCORE: 60,
} as const;

// ── §4.5 點數與優惠券 ───────────────────────────────────────────
export const POINTS = {
  CROWD_REPORT: 5,
  ON_TIME_RETURN: 3,
  NCCU_VERIFIED: 20,
  /** 同一場地人潮回報計點間隔（分鐘） */
  CROWD_REPORT_COOLDOWN_MIN: 60,
  /** 每日人潮回報最多計點次數 */
  CROWD_REPORT_DAILY_MAX: 3,
  /** 計點資格：幾小時內於該場地有借還紀錄 */
  CROWD_ELIGIBLE_RECENT_BORROW_HOURS: 3,
  /** 計點資格：定位距離球場幾公尺內 */
  CROWD_ELIGIBLE_DISTANCE_M: 300,
} as const;

export const COUPON_TYPES = ["DISCOUNT_10", "FREE_30MIN"] as const;
export type CouponType = (typeof COUPON_TYPES)[number];

export const COUPONS: Record<
  CouponType,
  { label: string; cost: number; validDays: number; discountAmount?: number; freeUnits?: number }
> = {
  DISCOUNT_10: { label: "NT$10 折價券", cost: 50, validDays: 30, discountAmount: 10 },
  FREE_30MIN: { label: "免費 30 分鐘券", cost: 100, validDays: 30, freeUnits: 1 },
};

export const COUPON = {
  /** 每次結帳最多使用張數 */
  MAX_PER_PAYMENT: 1,
  /** 到期前幾天提醒 */
  EXPIRY_REMINDER_DAYS: 3,
} as const;

// ── FR-1 帳號 ───────────────────────────────────────────────────
export const ACCOUNT = {
  PASSWORD_MIN_LENGTH: 8,
  NICKNAME_MIN_LENGTH: 2,
  NICKNAME_MAX_LENGTH: 20,
  SESSION_DAYS: 7,
  NCCU_EMAIL_DOMAIN: "nccu.edu.tw",
  VERIFY_CODE_LENGTH: 6,
  VERIFY_CODE_VALID_MIN: 10,
  VERIFY_CODE_MAX_ATTEMPTS: 5,
  /** 重新寄送驗證碼的冷卻時間（秒） */
  VERIFY_CODE_RESEND_COOLDOWN_SEC: 60,
  /** 連續登入失敗幾次鎖定帳號（spec 未規定，安全審查後加入） */
  LOGIN_MAX_FAILURES: 5,
  /** 登入鎖定分鐘數 */
  LOGIN_LOCK_MIN: 15,
} as const;

// ── FR-2 / FR-9 地圖、人潮 ──────────────────────────────────────
export const CROWD_LEVELS = ["EMPTY", "NORMAL", "CROWDED", "FULL"] as const;
export type CrowdLevel = (typeof CROWD_LEVELS)[number];

export const CROWD_LEVEL_LABELS: Record<CrowdLevel, string> = {
  EMPTY: "空曠",
  NORMAL: "普通",
  CROWDED: "擁擠",
  FULL: "滿場",
};

export const MAP = {
  /** 地圖中心（政大旁河堤 10 個球場的中心點） */
  CENTER: { lat: 24.9897, lng: 121.5723 },
  /** 可借球數 ≥ 此值顯示綠色 */
  GREEN_MIN_AVAILABLE: 3,
  /** 可借球數 ≥ 此值顯示黃色（否則紅色） */
  YELLOW_MIN_AVAILABLE: 1,
  /** 人潮顯示採用幾分鐘內的最新回報 */
  CROWD_VALID_MIN: 60,
  /** 附近推薦球場數量 */
  RECOMMEND_COUNT: 3,
} as const;

// ── FR-3 Kiosk ──────────────────────────────────────────────────
export const KIOSK = {
  /** 每幾秒產生新 token */
  TOKEN_ROTATE_SEC: 30,
  /** token 有效秒數 */
  TOKEN_VALID_SEC: 60,
  /** token 隨機位元組數 */
  TOKEN_BYTES: 32,
  /** 手動輸入短代碼長度 */
  SHORT_CODE_LENGTH: 6,
  /** 開格訊息顯示秒數，之後回到 QR 畫面 */
  FEEDBACK_DISPLAY_SEC: 10,
  /** 回報問題的描述字數上限 */
  DESCRIPTION_MAX_LENGTH: 200,
} as const;

// ── 即時更新（輪詢） ────────────────────────────────────────────
export const POLLING = {
  /** 可借球數、揪團人數、Kiosk 狀態 */
  REALTIME_MS: 5000,
  /** Kiosk 畫面（換 QR、顯示開格；需在 5 秒內反映，取更短間隔） */
  KIOSK_MS: 2000,
  /** 通知未讀數 */
  NOTIFICATIONS_MS: 15000,
  /** 開發／demo 排程執行間隔 */
  SCHEDULER_MS: 30000,
} as const;

// ── FR-11 通知 ──────────────────────────────────────────────────
export const NOTIFICATIONS = {
  /** 通知中心最多列出幾筆 */
  LIST_LIMIT: 50,
  /** 每輪排程最多寄幾封 Email */
  EMAIL_BATCH: 50,
} as const;

// ── §9 時間（clock） ────────────────────────────────────────────
export const CLOCK = {
  /** 時間快轉 offset 的記憶體快取多久重新讀 DB */
  OFFSET_CACHE_TTL_MS: 5000,
} as const;

// ── FR-13 加分功能 ──────────────────────────────────────────────
export const WEATHER = {
  /** 開打前幾小時檢查降雨 */
  RAIN_CHECK_BEFORE_HOURS: 3,
  /** 降雨機率門檻（%） */
  RAIN_PROBABILITY_THRESHOLD: 60,
  /** 中央氣象署開放資料：臺北市各區未來 3 天預報 */
  CWA_DATASET: "F-D0047-061",
  /** 球場所在行政區（政大旁河堤） */
  CWA_LOCATION: "文山區",
  /** 氣象署資料快取（分鐘） */
  CWA_CACHE_MIN: 30,
  /** 呼叫氣象署 API 逾時（毫秒） */
  CWA_TIMEOUT_MS: 5000,
  /** 氣象署呼叫失敗後，幾分鐘內不再重試（避免每個揪團都等逾時、拖慢排程） */
  CWA_FAILURE_BACKOFF_MIN: 5,
} as const;

// ── FR-13.2 徽章 ────────────────────────────────────────────────
export const BADGES = {
  FIRST_BORROW: { label: "初次借球", goal: 1, hint: "借第一顆球" },
  ON_TIME_10: { label: "準時達人", goal: 10, hint: "累積準時還球 10 次" },
  CROWD_REPORTER_10: { label: "人潮情報員", goal: 10, hint: "有計點的人潮回報 10 次" },
  ORGANIZER_5: { label: "揪團王", goal: 5, hint: "發起的揪團成團 5 次" },
} as const;
export type BadgeKey = keyof typeof BADGES;

// ── 一般 ────────────────────────────────────────────────────────
export const APP = {
  TIMEZONE: "Asia/Taipei",
  LOCALE: "zh-TW",
} as const;

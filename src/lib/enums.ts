/**
 * 狀態與類型值（SQLite 無 enum，以 TS union 取代；spec.md §7）。
 * 揪團程度、人潮等級、優惠券類型定義在 src/config/rules.ts（含中文標籤）。
 */

export const USER_ROLES = ["MEMBER", "ADMIN"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const BALL_STATUSES = [
  "AVAILABLE",
  "BORROWED",
  "PENDING_INSPECTION",
  "DAMAGED",
  "MAINTENANCE",
  "LOST",
] as const;
export type BallStatus = (typeof BALL_STATUSES)[number];

export const BALL_STATUS_LABELS: Record<BallStatus, string> = {
  AVAILABLE: "可借",
  BORROWED: "借出中",
  PENDING_INSPECTION: "待檢查",
  DAMAGED: "損壞",
  MAINTENANCE: "維修中",
  LOST: "遺失",
};

export const BORROW_STATUSES = ["ACTIVE", "RETURNED", "CANCELLED_PROBLEM", "LOST"] as const;
export type BorrowStatus = (typeof BORROW_STATUSES)[number];

export const BORROW_STATUS_LABELS: Record<BorrowStatus, string> = {
  ACTIVE: "借用中",
  RETURNED: "已歸還",
  CANCELLED_PROBLEM: "回報問題取消",
  LOST: "判定遺失",
};

export const RETURN_CONDITIONS = ["NORMAL", "DAMAGED"] as const;
export type ReturnCondition = (typeof RETURN_CONDITIONS)[number];

export const PAYMENT_TYPES = ["RENTAL", "LOST_COMPENSATION", "DAMAGE_COMPENSATION"] as const;
export type PaymentType = (typeof PAYMENT_TYPES)[number];

export const PAYMENT_TYPE_LABELS: Record<PaymentType, string> = {
  RENTAL: "借用費",
  LOST_COMPENSATION: "遺失賠償",
  DAMAGE_COMPENSATION: "損壞賠償",
};

export const PAYMENT_METHODS = ["LINEPAY", "EASYCARD"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** CANCELLED：管理者免除的賠償（FR-6.3 遺失球找回時退還），不算欠款 */
export const PAYMENT_STATUSES = ["PENDING", "PAID", "FAILED", "CANCELLED"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** 視為欠款的付款狀態 */
export const UNPAID_PAYMENT_STATUSES = ["PENDING", "FAILED"] as const satisfies PaymentStatus[];

export const DAMAGE_SOURCES = ["PRE_BORROW", "RETURN", "ADMIN"] as const;
export type DamageSource = (typeof DAMAGE_SOURCES)[number];

export const DAMAGE_PROBLEM_TYPES = ["LEAK", "BROKEN", "OTHER"] as const;
export type DamageProblemType = (typeof DAMAGE_PROBLEM_TYPES)[number];

export const DAMAGE_PROBLEM_LABELS: Record<DamageProblemType, string> = {
  LEAK: "漏氣",
  BROKEN: "破損",
  OTHER: "其他",
};

export const DAMAGE_REPORT_STATUSES = ["PENDING", "RESOLVED"] as const;
export type DamageReportStatus = (typeof DAMAGE_REPORT_STATUSES)[number];

export const DAMAGE_VERDICTS = ["NORMAL_WEAR", "MINOR", "SEVERE", "NO_ISSUE"] as const;
export type DamageVerdict = (typeof DAMAGE_VERDICTS)[number];

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  PENDING: "待付款",
  PAID: "已付款",
  FAILED: "付款失敗",
  CANCELLED: "已免除",
};

export const DAMAGE_VERDICT_LABELS: Record<DamageVerdict, string> = {
  NORMAL_WEAR: "正常耗損（不扣分）",
  MINOR: "人為輕微損壞",
  SEVERE: "人為嚴重損壞",
  NO_ISSUE: "查無損壞",
};

export const DAMAGE_SOURCE_LABELS: Record<DamageSource, string> = {
  PRE_BORROW: "借出後回報",
  RETURN: "還球時回報",
  ADMIN: "管理者發現",
};

export const CREDIT_EVENT_REASON_LABELS: Record<CreditEventReason, string> = {
  ON_TIME: "準時歸還",
  OVERDUE: "逾期歸還",
  LOST: "判定遺失",
  DAMAGE_MINOR: "人為輕微損壞",
  DAMAGE_SEVERE: "人為嚴重損壞",
  ADMIN_ADJUST: "管理者調整",
  AUTO_RESTORE: "停權自動恢復",
  LOST_RECOVERED: "遺失球尋回",
};

export const CREDIT_EVENT_REASONS = [
  "ON_TIME",
  "OVERDUE",
  "LOST",
  "DAMAGE_MINOR",
  "DAMAGE_SEVERE",
  "ADMIN_ADJUST",
  "AUTO_RESTORE",
  "LOST_RECOVERED",
] as const;
export type CreditEventReason = (typeof CREDIT_EVENT_REASONS)[number];

export const GROUP_STATUSES = ["RECRUITING", "FULL", "CANCELLED", "ENDED"] as const;
export type GroupStatus = (typeof GROUP_STATUSES)[number];

export const GROUP_STATUS_LABELS: Record<GroupStatus, string> = {
  RECRUITING: "招募中",
  FULL: "已成團",
  CANCELLED: "已取消",
  ENDED: "已結束",
};

export const GROUP_MEMBER_STATUSES = ["JOINED", "WAITLISTED", "LEFT"] as const;
export type GroupMemberStatus = (typeof GROUP_MEMBER_STATUSES)[number];

export const RESERVATION_STATUSES = ["ACTIVE", "FULFILLED", "RELEASED", "EXPIRED"] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export const CROWD_ELIGIBILITY_REASONS = ["RECENT_BORROW", "NEARBY"] as const;
export type CrowdEligibilityReason = (typeof CROWD_ELIGIBILITY_REASONS)[number];

export const POINT_TRANSACTION_TYPES = [
  "CROWD_REPORT",
  "ON_TIME_RETURN",
  "NCCU_VERIFIED",
  "REDEEM",
] as const;
export type PointTransactionType = (typeof POINT_TRANSACTION_TYPES)[number];

export const POINT_TRANSACTION_TYPE_LABELS: Record<PointTransactionType, string> = {
  CROWD_REPORT: "人潮回報",
  ON_TIME_RETURN: "準時還球",
  NCCU_VERIFIED: "政大驗證",
  REDEEM: "兌換優惠券",
};

/** BallEvent.reason：系統動作用代碼（Kiosk 依此顯示開格訊息）；管理者手動調整時為自由文字 */
export const BALL_EVENT_REASONS = {
  BORROW: "BORROW",
  CLAIM: "CLAIM",
  RETURN: "RETURN",
  RETURN_DAMAGED: "RETURN_DAMAGED",
  PROBLEM_REPORT: "PROBLEM_REPORT",
} as const;
export type BallEventReason = (typeof BALL_EVENT_REASONS)[keyof typeof BALL_EVENT_REASONS];

export const BALL_EVENT_REASON_LABELS: Record<BallEventReason, string> = {
  BORROW: "借球",
  CLAIM: "領取保留球",
  RETURN: "還球",
  RETURN_DAMAGED: "還球時回報損壞",
  PROBLEM_REPORT: "借出後回報球有問題",
};

export const KIOSK_ACTIONS = ["BORROW", "RETURN", "CLAIM_RESERVATION"] as const;
export type KioskAction = (typeof KIOSK_ACTIONS)[number];

export const APP_SETTING_KEYS = {
  CLOCK_OFFSET_MS: "clockOffsetMs",
  MOCK_RAIN_PROBABILITY: "mockRainProbability",
} as const;

/** 管理者可以手動設定的球況（FR-12.2） */
export const ADMIN_SETTABLE_STATUSES = ["AVAILABLE", "MAINTENANCE", "DAMAGED", "LOST"] as const;
export type AdminSettableStatus = (typeof ADMIN_SETTABLE_STATUSES)[number];

/** 損壞判定後球的預設處置（管理者可改，SEVERE 一律為損壞） */
export const VERDICT_DEFAULT_BALL_STATUS: Record<DamageVerdict, AdminSettableStatus> = {
  NO_ISSUE: "AVAILABLE",
  NORMAL_WEAR: "MAINTENANCE",
  MINOR: "MAINTENANCE",
  SEVERE: "DAMAGED",
};

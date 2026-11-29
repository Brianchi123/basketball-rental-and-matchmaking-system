import { CREDIT, RESERVATION } from "@/config/rules";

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

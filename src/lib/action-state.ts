import type { z } from "zod";

/** Server Action 回傳給表單的狀態（useActionState）。 */
export interface FormState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string | undefined>;
  /** 回填使用者輸入（React 19 送出後會重設表單）；不回填密碼 */
  values?: Record<string, string>;
}

export const initialFormState: FormState = { status: "idle" };

export function formValues(formData: FormData, keys: string[]): Record<string, string> {
  return Object.fromEntries(keys.map((k) => [k, String(formData.get(k) ?? "")]));
}

/** zod 錯誤 → 每個欄位第一則訊息 */
export function zodFieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "_form");
    out[key] ??= issue.message;
  }
  return out;
}

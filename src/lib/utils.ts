import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

/** 合併 class，後面的 Tailwind utility 覆蓋前面衝突的（例如 border-transparent → border-input）。 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

import type { Metadata } from "next";
import { KIOSK } from "@/config/rules";
import { requireUser } from "@/lib/auth";
import { ScanCodeForm } from "./scan-code-form";

export const metadata: Metadata = { title: "輸入代碼" };

/** 手動輸入 Kiosk 短代碼（FR-3.6）：相機掃不到 QR 時的備案。 */
export default async function ScanCodePage() {
  await requireUser("/scan");
  return (
    <div className="mx-auto grid max-w-sm gap-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">輸入代碼</h1>
        <p className="text-muted-foreground mt-1.5 text-[15px]">
          相機掃不到 QR Code 時，輸入置物櫃螢幕右下方的 {KIOSK.SHORT_CODE_LENGTH}{" "}
          位數代碼。代碼會跟著 QR Code 一起更新，螢幕上看到的都能用。
        </p>
      </div>
      <ScanCodeForm />
    </div>
  );
}

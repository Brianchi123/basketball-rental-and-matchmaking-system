import { Basketball } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = { title: "找不到頁面" };

/** 404：網址打錯、揪團或球場不存在、QR 已失效時。 */
export default function NotFound() {
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-md content-center justify-items-center gap-4 px-4 text-center">
      <Basketball className="text-primary size-10" aria-hidden />
      <h1 className="text-2xl font-semibold tracking-tight">找不到這個頁面</h1>
      <p className="text-muted-foreground text-[15px]">
        網址可能打錯了，或這個揪團、球場已經不存在。掃置物櫃 QR 失敗的話，可以改輸入螢幕上的 6
        碼代碼。
      </p>
      <div className="grid w-full gap-2 sm:grid-cols-2">
        <Link href="/" className={buttonVariants({ size: "lg" })}>
          回地圖
        </Link>
        <Link href="/scan" className={buttonVariants({ variant: "outline", size: "lg" })}>
          輸入置物櫃代碼
        </Link>
      </div>
    </main>
  );
}

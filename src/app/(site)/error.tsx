"use client";

import { CircleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Button, buttonVariants } from "@/components/ui/button";

/** 頁面或操作發生未預期的錯誤（例如資料庫忙碌、網路中斷）：保留頂部列，提供重試。 */
export default function SiteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="mx-auto grid w-full max-w-md justify-items-center gap-4 px-4 pt-16 pb-16 text-center">
      <CircleAlert className="text-destructive size-10" aria-hidden />
      <h1 className="text-2xl font-semibold tracking-tight">出了點問題</h1>
      <p className="text-muted-foreground text-[15px]">
        可能是網路不穩或系統忙碌，剛才的操作不一定有完成。請重試；借還球的話，可以到「借用中」確認目前狀態。
      </p>
      <div className="grid w-full gap-2 sm:grid-cols-2">
        <Button size="lg" onClick={reset}>
          重試
        </Button>
        <Link href="/" className={buttonVariants({ variant: "outline", size: "lg" })}>
          回地圖
        </Link>
      </div>
      {error.digest && (
        <p className="text-muted-foreground tabular text-sm">錯誤代碼：{error.digest}</p>
      )}
    </main>
  );
}

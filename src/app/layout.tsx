import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { SiteHeader } from "@/components/site-header";
import "./globals.css";

// 中文字由系統字型（PingFang TC／Noto Sans TC 等）補上。
const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "球場籃球租借與揪團",
    template: "%s｜球場籃球租借與揪團",
  },
  description: "政大周邊 10 個籃球場：掃碼借還球、找人揪團、替團隊保留球。",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // 讓 env(safe-area-inset-*) 生效（底部抽屜避開 iPhone home indicator）
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-Hant-TW" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body className="min-h-dvh antialiased">
        <SiteHeader />
        {children}
      </body>
    </html>
  );
}

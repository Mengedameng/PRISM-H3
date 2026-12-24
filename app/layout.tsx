import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PRISM H3 控制台",
  description: "PRISM H3 控制台：由本机 ComfyUI 驱动的 AI 视频生成、超分与同步对比工作台。",
  icons: {
    icon: "/brand-icon.png",
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}

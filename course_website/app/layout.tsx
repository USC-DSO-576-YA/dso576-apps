import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import AccessCodeBanner from "@/components/AccessCodeBanner";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: "DSO-576 Setup & IT Help",
  description:
    "Step-by-step setup for DSO-576 (Algorithmic Thinking with Python) — no computer experience needed. Plus an IT help hub for the course.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body>
        <AccessCodeBanner />
        {children}
        <Analytics />
      </body>
    </html>
  );
}

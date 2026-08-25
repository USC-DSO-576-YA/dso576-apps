import type { Metadata, Viewport } from "next";
import { Inter, Fraunces } from "next/font/google";
import "@/styles/tokens.css";
import "@/styles/base.css";
import "@/styles/chrome.css";
import "@/styles/components.css";
import "@/styles/quiz.css";
import "@/styles/class.css";
import "@/styles/setup.css";
import "@/styles/learn.css";
import "@/styles/hw.css";
import "@/styles/me.css";
import "@/styles/admin.css";
import TopBar from "@/components/shared/TopBar";

// Warm collegiate editorial type (design system §7): Fraunces (variable,
// optical-size axis) for display/headings, Inter for body.
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-fraunces",
  axes: ["opsz"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "USC DSO 576",
  description:
    "DSO 576 — practice quizzes, in-class work, homework, and setup, all in one place.",
};

export const viewport: Viewport = {
  themeColor: "#990000",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} ${fraunces.variable}`}>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <TopBar />
        <main id="main">{children}</main>
      </body>
    </html>
  );
}

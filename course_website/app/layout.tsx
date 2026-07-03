import type { Metadata } from "next";
import { Inter, Fraunces } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import AccessCodeBanner from "@/components/AccessCodeBanner";
import "./globals.css";

// Body: Inter — kept for its high legibility (this is instructional copy for
// beginners, where readability beats novelty). Display: Fraunces, a warm
// old-style variable serif, for headings — gives the site a collegiate,
// human character without touching the readable body text.
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
  axes: ["opsz"],
});

export const metadata: Metadata = {
  title: "DSO-576 Setup & IT Help",
  description:
    "Step-by-step setup for DSO-576 (Algorithmic Thinking with Python) — no computer experience needed. Plus an IT help hub for the course.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${fraunces.variable}`}>
      <body>
        <AccessCodeBanner />
        {children}
        <Analytics />
      </body>
    </html>
  );
}

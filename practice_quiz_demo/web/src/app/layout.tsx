import type { Metadata } from "next";
import { Inter, Fraunces } from "next/font/google";
import "./globals.css";
import CourseNav from "@/components/CourseNav";

// Warm collegiate editorial type — shared across all three DSO-576 apps:
// Fraunces (variable, optical-size axis) for display/headings, Inter for body.
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-display",
  axes: ["opsz"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "DSO 576 Practice Quiz",
  description: "Closed-book weekly practice for DSO 576",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} ${fraunces.variable}`}>
      <body>
        <CourseNav current="practice" />
        {children}
      </body>
    </html>
  );
}

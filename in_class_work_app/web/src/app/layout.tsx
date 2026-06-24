import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "DSO 576 — In-Class Work",
  description: "USC DSO 576 — live in-class response collection",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

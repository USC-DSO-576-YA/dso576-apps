import type { Metadata } from "next";
import "./globals.css";
import CourseNav from "@/components/CourseNav";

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
    <html lang="en">
      <body>
        <CourseNav current="practice" />
        {children}
      </body>
    </html>
  );
}

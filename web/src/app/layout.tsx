import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "VivoQuest",
  description: "Post-discharge home care platform",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

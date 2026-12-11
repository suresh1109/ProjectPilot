import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "AI Academic Project Mentor",
    template: "%s · AI Academic Project Mentor",
  },
  description:
    "Turn a rough project idea into a complete, realistic plan, then get mentored week by week. Faculty see the health of every project.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}

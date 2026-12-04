import type { ReactNode } from "react";

import "./globals.css";

export const metadata = {
  title: "Living Ancestral Forge",
  description: "An evidence-first instrument for bounded evolutionary software research.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

import type { Metadata, Viewport } from "next";
import "./globals.css";
import { DemoBar } from "@/components/demo/DemoBar";

export const metadata: Metadata = {
  title: "Pantry",
  description: "Recipes and shopping",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "light",
  themeColor: "#F6EEE3",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&family=Source+Sans+3:wght@400;600;700&display=swap"
        />
      </head>
      <body>
        {process.env.DEMO_MODE === "true" ? <DemoBar /> : null}
        {children}
      </body>
    </html>
  );
}

import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/cormorant";
import "@fontsource-variable/cormorant/wght-italic.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/600.css";
import { PwaRegister } from "@/shared/ui/pwa-register";
import { type SpaceTheme, ThemeProvider } from "@/shared/ui/theme-provider";
import "./globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#E9EBE4" },
    { media: "(prefers-color-scheme: dark)", color: "#101511" },
  ],
};

export const metadata: Metadata = {
  title: "Evanthe Space",
  description: "Private long-term personal platform for daily focus, toolbox, learning, research, projects, and journal.",
  applicationName: "Evanthe Space",
  robots: { index: false, follow: false },
  appleWebApp: {
    capable: true,
    title: "Evanthe",
    statusBarStyle: "black-translucent",
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const rawTheme = cookieStore.get("evanthe_theme")?.value;
  const initialTheme: SpaceTheme | null =
    rawTheme === "night" || rawTheme === "day" ? rawTheme : null;

  return (
    <html lang="zh-CN" data-theme={initialTheme ?? "day"}>
      <body>
        <ThemeProvider initialTheme={initialTheme}>
          <PwaRegister />
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}

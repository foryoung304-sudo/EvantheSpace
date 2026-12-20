import type { Metadata } from "next";
import { cookies } from "next/headers";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/cormorant";
import "@fontsource-variable/cormorant/wght-italic.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/600.css";
import { type SpaceTheme, ThemeProvider } from "@/shared/ui/theme-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Evanthe Space",
  description: "Private long-term personal platform for daily focus, toolbox, learning, research, projects, and journal.",
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const rawTheme = cookieStore.get("evanthe_theme")?.value;
  const initialTheme: SpaceTheme | null =
    rawTheme === "night" || rawTheme === "day" ? rawTheme : null;

  return (
    <html lang="zh-CN" data-theme={initialTheme ?? "day"}>
      <body>
        <ThemeProvider initialTheme={initialTheme}>{children}</ThemeProvider>
      </body>
    </html>
  );
}

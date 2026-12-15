import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import { AuthNav } from "@/components/auth-nav";
import { InstallApp } from "@/components/install-app";
import "./globals.css";
import "./research-theme.css";

const geistSans = Geist({
  variable: "--font-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Genesis Research | Bursa Malaysia",
  description: "Clear, evidence-led research for Bursa Malaysia equities.",
  applicationName: "Genesis Research",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Genesis" },
  icons: { icon: "/app-icon-192.png", apple: "/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f8fa" },
    { media: "(prefers-color-scheme: dark)", color: "#101419" },
  ],
  colorScheme: "light dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col bg-background text-foreground" suppressHydrationWarning>
        <AuthNav />
        <a href="#main-content" className="skip-link">Skip to content</a>
        <div id="main-content" className="flex flex-1 flex-col">{children}</div>
        <footer className="mx-auto flex w-full max-w-[88rem] flex-wrap justify-between gap-3 px-6 py-6 text-xs text-muted-foreground"><span>Genesis Research · Bursa Malaysia</span><span>Research, not buy or sell advice. Prices are not live.</span><InstallApp /></footer>
      </body>
    </html>
  );
}

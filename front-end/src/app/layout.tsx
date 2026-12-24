import type { Metadata, Viewport } from "next";
import { Grand_Hotel } from "next/font/google";
import "@/styles/global.css";
import JsonLd from "@/components/seo/JsonLd";
import ThemeScript from "@/components/seo/ThemeScript";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { createBaseMetadata, sharedViewport } from "@/libs/Seo";
import { AppConfig } from "@/utils/AppConfig";

const grandHotel = Grand_Hotel({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-grand-hotel",
  display: "swap",
});

export const metadata: Metadata = createBaseMetadata();
export const viewport: Viewport = {
  ...sharedViewport,
  viewportFit: "cover",
};

// Public R2 bucket origins (non-secret). NEXT_PUBLIC_MEDIA_ORIGINS is comma-separated, e.g. https://pub-xxx.r2.dev
const MEDIA_ORIGINS = (process.env.NEXT_PUBLIC_MEDIA_ORIGINS || "")
  .split(",")
  .map((o) => o.trim().replace(/\/+$/, ""))
  .filter((o) => /^https:\/\//.test(o));

export default function RootLayout(props: { children: React.ReactNode }) {
  const mediaOrigins = MEDIA_ORIGINS;
  return (
    <html
      lang={AppConfig.locale}
      className={grandHotel.variable}
      suppressHydrationWarning
    >
      <head>
        <link rel="preconnect" href="https://ik.imagekit.io" />
        <link
          rel="preconnect"
          href="https://ik.imagekit.io"
          crossOrigin="anonymous"
        />
        <link rel="dns-prefetch" href="https://ik.imagekit.io" />
        {mediaOrigins.map((origin) => (
          <link key={origin} rel="dns-prefetch" href={origin} />
        ))}
        <ThemeScript />
      </head>
      <body className="antialiased" style={{ margin: 0, padding: 0 }}>
        <JsonLd />
        <ThemeProvider>{props.children}</ThemeProvider>
      </body>
    </html>
  );
}

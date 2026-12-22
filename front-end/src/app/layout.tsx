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

export default function RootLayout(props: { children: React.ReactNode }) {
  return (
    <html
      lang={AppConfig.locale}
      className={grandHotel.variable}
      suppressHydrationWarning
    >
      <head>
        <link rel="preconnect" href="https://res.cloudinary.com" />
        <link
          rel="preconnect"
          href="https://res.cloudinary.com"
          crossOrigin="anonymous"
        />
        <link rel="dns-prefetch" href="https://res.cloudinary.com" />
        <ThemeScript />
      </head>
      <body className="antialiased" style={{ margin: 0, padding: 0 }}>
        <JsonLd />
        <ThemeProvider>{props.children}</ThemeProvider>
      </body>
    </html>
  );
}

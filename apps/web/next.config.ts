import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { NextConfig } from "next";

// Env files live in <repo>/env/frontend. Variables already set (shell, Vercel) win,
// and .env.local is loaded first so it wins over .env.
for (const file of [".env.local", ".env"]) {
  const envPath = path.join(__dirname, "../../env/frontend", file);
  if (fs.existsSync(envPath)) process.loadEnvFile(envPath);
}

// Server-only upstream origin for the same-origin `/api/*` proxy (never exposed to the browser bundle).
// In production the gateway is hidden behind https://imagelyfe.vercel.app/api/*; unset falls back to Render.
const DEFAULT_BACKEND_ORIGIN = "https://social-api-xwub.onrender.com";

function resolveBackendOrigin(): string {
  const raw = (process.env.BACKEND_ORIGIN || "").trim();
  const origin = raw || DEFAULT_BACKEND_ORIGIN;
  const withProto = /^https?:\/\//i.test(origin) ? origin : `https://${origin}`;
  return withProto.replace(/\/+$/, "");
}

const isDevMode = process.env.NODE_ENV !== "production";

const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://accounts.google.com https://apis.google.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com",
  `img-src 'self' data: blob: https:${isDevMode ? " http:" : ""}`,
  `media-src 'self' data: blob: https:${isDevMode ? " http:" : ""}`,
  "font-src 'self' data: https://fonts.gstatic.com",
  `connect-src 'self' https: wss: ws:${isDevMode ? " http:" : ""}`,
  "frame-src 'self' https://accounts.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://accounts.google.com",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR || ".next",
  compress: true,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "platform-lookaside.fbsbx.com",
      },
      {
        protocol: "https",
        hostname: "thumbs.dreamstime.com",
      },
      {
        protocol: "https",
        hostname: "www.shutterstock.com",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "i.pinimg.com",
      },
      {
        protocol: "https",
        hostname: "cdn.pixabay.com",
      },
      {
        protocol: "https",
        hostname: "images.pexels.com",
      },
      {
        protocol: "https",
        hostname: "www.gstatic.com",
      },
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
      {
        protocol: "https",
        hostname: "firebasestorage.googleapis.com",
      },
      {
        protocol: "https",
        hostname: "cdn.discordapp.com",
      },
      {
        protocol: "https",
        hostname: "avatars.githubusercontent.com",
      },
      {
        protocol: "https",
        hostname: "www.gravatar.com",
      },
      {
        protocol: "https",
        hostname: "ik.imagekit.io",
      },
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
      },
      // Cloudflare R2 public buckets (r2.dev). Extra custom media hosts: NEXT_PUBLIC_MEDIA_HOSTS (comma-separated hostnames)
      {
        protocol: "https",
        hostname: "**.r2.dev",
      },
      ...(process.env.NEXT_PUBLIC_MEDIA_HOSTS || "")
        .split(",")
        .map((h) => h.trim())
        .filter(Boolean)
        .map((hostname) => ({ protocol: "https" as const, hostname })),
      // Avatar services with specific path patterns
      {
        protocol: "https",
        hostname: "api.dicebear.com",
        pathname: "/7.x/**",
      },
      {
        protocol: "https",
        hostname: "ui-avatars.com",
        pathname: "/api/**",
      },
      {
        protocol: "https",
        hostname: "randomuser.me",
        pathname: "/api/portraits/**",
      },
    ],
    dangerouslyAllowSVG: true,
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
    unoptimized: true, // Add this for better compatibility with avatar services
  },

  sassOptions: {
    includePaths: [path.join(__dirname, "src/styles")],
    prependData: `@use "variables" as *; @use "mixins" as *; @use "functions" as *;`,
    outputStyle: "compressed",
  },

  // Obfuscate CSS Module class names in production (ImageLyfe-style short `x<hash>` classes)
  webpack(config, { dev }) {
    if (!dev && Array.isArray(config.module?.rules)) {
      for (const rule of config.module.rules) {
        if (!rule || typeof rule !== "object" || !Array.isArray(rule.oneOf))
          continue;
        for (const one of rule.oneOf) {
          if (!one || typeof one !== "object" || !Array.isArray(one.use))
            continue;
          for (const loaderEntry of one.use) {
            if (
              loaderEntry &&
              typeof loaderEntry === "object" &&
              typeof loaderEntry.loader === "string" &&
              loaderEntry.loader.includes("css-loader") &&
              loaderEntry.options &&
              typeof loaderEntry.options === "object" &&
              loaderEntry.options.modules &&
              typeof loaderEntry.options.modules === "object"
            ) {
              loaderEntry.options.modules.getLocalIdent = (
                ctx: { resourcePath?: string },
                identName: string,
                localName: string,
              ) => {
                void identName;
                const rel = ctx?.resourcePath
                  ? path.relative(__dirname, ctx.resourcePath)
                  : "";
                const hash = crypto
                  .createHash("sha256")
                  .update(`${rel}::${localName}`)
                  .digest("base64url")
                  .replace(/[^a-zA-Z0-9]/g, "")
                  .slice(0, 7)
                  .toLowerCase();
                return `x${hash}`;
              };
            }
          }
        }
      }
    }
    return config;
  },

  // Same-origin API proxy (keeps the Render gateway origin out of browser network traffic).
  // Local `/api/link-preview` route still wins because array rewrites run in the afterFiles phase.
  // Large uploads and Socket.IO intentionally bypass this rewrite (Vercel body limit / WebSocket).
  async rewrites() {
    const backendOrigin = resolveBackendOrigin();
    return [
      {
        source: "/api/:path*",
        destination: `${backendOrigin}/api/:path*`,
      },
    ];
  },

  async headers() {
    const isProd = process.env.NODE_ENV === "production";
    return [
      {
        source: "/(.*)",
        headers: [
          ...(isProd
            ? [
                {
                  key: "Strict-Transport-Security",
                  value: "max-age=31536000; includeSubDomains; preload",
                },
              ]
            : []),
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-DNS-Prefetch-Control", value: "on" },
          {
            key: "Permissions-Policy",
            value:
              "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()",
          },
          { key: "Content-Security-Policy", value: CSP_HEADER },
        ],
      },
      {
        source:
          "/:asset(favicon\\.ico|apple-touch-icon\\.png|og-image\\.png|og-square\\.png|icon-32\\.png|icon-48\\.png|icon-96\\.png|icon-192\\.png|icon-512\\.png)",
        headers: [
          {
            key: "Cache-Control",
            value:
              "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
          },
        ],
      },
    ];
  },
};

export default nextConfig;

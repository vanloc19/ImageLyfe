import mongoose from "mongoose";
import User from "../models/user.model.js";

const GEO_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const DEV_EGRESS_TTL_MS = 60 * 60 * 1000; // 1 hour
const USER_SYNC_THROTTLE_MS = 15 * 60 * 1000; // 15 minutes
const MAX_GEO_CACHE_SIZE = 2000;

const geoCache = new Map();
const userSyncCache = new Map();

export const normalizeIp = (rawIp) => {
  if (!rawIp || typeof rawIp !== "string") return "";
  let ip = rawIp.split(",")[0].trim();
  if (ip.startsWith("::ffff:")) {
    ip = ip.slice(7);
  }
  // Strip port if IPv4:port
  if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(ip)) {
    ip = ip.split(":")[0];
  }
  return ip.slice(0, 64);
};

export const isPrivateIp = (ip) => {
  if (!ip) return true;
  const lower = ip.toLowerCase();
  if (
    lower === "::1" ||
    lower === "localhost" ||
    lower.startsWith("127.") ||
    lower.startsWith("10.") ||
    lower.startsWith("192.168.") ||
    lower.startsWith("169.254.") ||
    lower.startsWith("fe80:") ||
    lower.startsWith("fc") ||
    lower.startsWith("fd") ||
    lower === "0.0.0.0"
  ) {
    return true;
  }
  if (lower.startsWith("172.")) {
    const second = Number.parseInt(lower.split(".")[1] || "", 10);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
};

export const extractClientIp = (req) => {
  const candidates = [];
  const cfIp = req.headers?.["cf-connecting-ip"];
  const realIp = req.headers?.["x-real-ip"];
  const forwardedFor = req.headers?.["x-forwarded-for"];

  if (typeof cfIp === "string" && cfIp.trim()) candidates.push(cfIp);
  if (typeof realIp === "string" && realIp.trim()) candidates.push(realIp);
  if (typeof forwardedFor === "string" && forwardedFor.trim()) {
    for (const part of forwardedFor.split(",")) {
      if (part.trim()) candidates.push(part.trim());
    }
  }
  if (typeof req.ip === "string" && req.ip) candidates.push(req.ip);
  if (typeof req.socket?.remoteAddress === "string" && req.socket.remoteAddress) {
    candidates.push(req.socket.remoteAddress);
  }

  const normalized = candidates.map(normalizeIp).filter(Boolean);
  const publicIp = normalized.find((ip) => !isPrivateIp(ip));
  return publicIp || normalized[0] || "";
};

const fetchJsonWithTimeout = async (url, timeoutMs = 2500) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

export const resolveGeoFromIp = async (ip) => {
  const cleanIp = normalizeIp(ip);
  const privateIp = isPrivateIp(cleanIp);

  // In production, never guess location for private/loopback IPs.
  // In local development, resolve host's public egress IP once so real nearby testing works on localhost.
  if (privateIp && process.env.NODE_ENV === "production") {
    return null;
  }

  const cacheKey = privateIp ? "__dev_egress__" : cleanIp;
  const ttl = privateIp ? DEV_EGRESS_TTL_MS : GEO_CACHE_TTL_MS;
  const cached = geoCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < ttl) {
    return cached.value;
  }

  let geo = null;

  const primaryUrl = privateIp
    ? "https://ipwho.is/"
    : `https://ipwho.is/${encodeURIComponent(cleanIp)}`;
  const primary = await fetchJsonWithTimeout(primaryUrl, 2500);

  if (primary && primary.success !== false && typeof primary.latitude === "number" && typeof primary.longitude === "number") {
    geo = {
      ip: String(primary.ip || cleanIp).slice(0, 64),
      city: String(primary.city || "").trim().slice(0, 100),
      region: String(primary.region || "").trim().slice(0, 100),
      country: String(primary.country || "").trim().slice(0, 100),
      countryCode: String(primary.country_code || "").trim().slice(0, 10),
      latitude: Number(primary.latitude),
      longitude: Number(primary.longitude),
    };
  } else {
    const fallbackUrl = privateIp
      ? "https://ipapi.co/json/"
      : `https://ipapi.co/${encodeURIComponent(cleanIp)}/json/`;
    const fallback = await fetchJsonWithTimeout(fallbackUrl, 2500);
    if (
      fallback &&
      !fallback.error &&
      typeof fallback.latitude === "number" &&
      typeof fallback.longitude === "number"
    ) {
      geo = {
        ip: String(fallback.ip || cleanIp).slice(0, 64),
        city: String(fallback.city || "").trim().slice(0, 100),
        region: String(fallback.region || "").trim().slice(0, 100),
        country: String(fallback.country_name || "").trim().slice(0, 100),
        countryCode: String(fallback.country_code || "").trim().slice(0, 10),
        latitude: Number(fallback.latitude),
        longitude: Number(fallback.longitude),
      };
    }
  }

  if (geoCache.size >= MAX_GEO_CACHE_SIZE) {
    const firstKey = geoCache.keys().next().value;
    if (firstKey) geoCache.delete(firstKey);
  }
  geoCache.set(cacheKey, { ts: Date.now(), value: geo });
  return geo;
};

const stripQuotes = (val) => String(val || "").replace(/^"+|"+$/g, "").trim();

export const parseClientDevice = (req, clientHints = {}) => {
  const ua = String(req.headers?.["user-agent"] || "").trim();
  const chMobile = stripQuotes(req.headers?.["sec-ch-ua-mobile"]);
  const chPlatform = stripQuotes(
    clientHints.platform || req.headers?.["sec-ch-ua-platform"] || ""
  );
  const chPlatformVersion = stripQuotes(
    clientHints.platformVersion || req.headers?.["sec-ch-ua-platform-version"] || ""
  );
  const chModel = stripQuotes(
    clientHints.model || req.headers?.["sec-ch-ua-model"] || ""
  );
  const chUa = String(req.headers?.["sec-ch-ua"] || "");

  // 1. Browser detection
  let browser = "Trình duyệt";
  let browserVersion = "";
  const browserMatchers = [
    { name: "Cốc Cốc", re: /coc_coc_browser\/([\d.]+)/i },
    { name: "Edge", re: /Edg(?:A|iOS)?\/([\d.]+)/i },
    { name: "Samsung Internet", re: /SamsungBrowser\/([\d.]+)/i },
    { name: "Opera", re: /(?:OPR|Opera)\/([\d.]+)/i },
    { name: "Firefox", re: /(?:Firefox|FxiOS)\/([\d.]+)/i },
    { name: "Chrome", re: /(?:Chrome|CriOS)\/([\d.]+)/i },
    { name: "Safari", re: /Version\/([\d.]+).*Safari/i },
  ];

  if (/Brave/i.test(chUa) || /Brave/i.test(String(clientHints.browser || ""))) {
    browser = "Brave";
  } else {
    for (const m of browserMatchers) {
      const match = ua.match(m.re);
      if (match) {
        browser = m.name;
        browserVersion = match[1] ? match[1].split(".")[0] : "";
        break;
      }
    }
    if (browser === "Trình duyệt" && /Safari/i.test(ua) && !/Chrome|Chromium/i.test(ua)) {
      browser = "Safari";
    }
  }

  // 2. OS & Device Type & Model detection
  let deviceType = "desktop";
  let os = "Unknown OS";
  let osVersion = "";
  let deviceModel = "PC";

  const isIPhone = /iPhone/i.test(ua);
  const isIPad =
    /iPad/i.test(ua) ||
    (/Macintosh/i.test(ua) && Number(clientHints.maxTouchPoints || 0) > 1);
  const isAndroid = /Android/i.test(ua) || /^Android$/i.test(chPlatform);

  if (isIPhone) {
    deviceType = "mobile";
    os = "iOS";
    const iosMatch = ua.match(/OS (\d+)[_.](\d+)/i);
    if (iosMatch) osVersion = `${iosMatch[1]}.${iosMatch[2]}`;
    deviceModel = chModel && chModel !== "iPhone" ? chModel : "iPhone";
  } else if (isIPad) {
    deviceType = "tablet";
    os = "iPadOS";
    const iosMatch = ua.match(/OS (\d+)[_.](\d+)/i);
    if (iosMatch) osVersion = `${iosMatch[1]}.${iosMatch[2]}`;
    deviceModel = "iPad";
  } else if (isAndroid) {
    os = "Android";
    const androidMatch = ua.match(/Android\s+([\d.]+)/i);
    if (androidMatch) osVersion = androidMatch[1];
    else if (chPlatformVersion) osVersion = chPlatformVersion.split(".")[0];

    const isMobile = /Mobile/i.test(ua) || chMobile === "?1";
    deviceType = isMobile ? "mobile" : "tablet";

    let extractedModel = chModel;
    if (!extractedModel) {
      // Classic UA format: (Linux; Android 14; SM-S918B Build/...)
      const modelMatch = ua.match(/Android[^;]*;\s*([^;)]+?)(?:\s+Build\/|\))/i);
      if (modelMatch && modelMatch[1]) {
        const candidate = modelMatch[1].trim();
        // Ignore Chrome's frozen "K" UA-reduction placeholder
        if (candidate && candidate !== "K" && !/^wv$/i.test(candidate)) {
          extractedModel = candidate;
        }
      }
    }
    deviceModel = extractedModel || "Android";
  } else if (/Windows NT/i.test(ua) || /^Windows$/i.test(chPlatform)) {
    deviceType = "desktop";
    os = "Windows";
    const majorWin = Number.parseInt(chPlatformVersion.split(".")[0] || "", 10);
    if (majorWin >= 13) {
      osVersion = "11";
    } else if (/Windows NT 10\.0/i.test(ua)) {
      osVersion = "10";
    } else if (/Windows NT 6\.3/i.test(ua)) {
      osVersion = "8.1";
    } else if (/Windows NT 6\.1/i.test(ua)) {
      osVersion = "7";
    }
    deviceModel = osVersion ? `Windows ${osVersion} PC` : "Windows PC";
  } else if (/Macintosh|Mac OS X/i.test(ua) || /^macOS$/i.test(chPlatform)) {
    deviceType = "desktop";
    os = "macOS";
    const macMatch = ua.match(/Mac OS X (\d+)[_.](\d+)/i);
    if (macMatch) osVersion = `${macMatch[1]}.${macMatch[2]}`;
    deviceModel = "Mac";
  } else if (/CrOS/i.test(ua) || /^Chrome OS$/i.test(chPlatform)) {
    deviceType = "desktop";
    os = "ChromeOS";
    deviceModel = "Chromebook";
  } else if (/Linux/i.test(ua) || /^Linux$/i.test(chPlatform)) {
    deviceType = "desktop";
    os = "Linux";
    deviceModel = "Linux PC";
  } else {
    deviceType = "unknown";
    deviceModel = "Thiết bị không xác định";
  }

  const osText =
    (isIPhone || isIPad || isAndroid) && osVersion
      ? `${deviceModel} (${os} ${osVersion})`
      : deviceModel;
  const browserText = browserVersion ? `${browser} ${browserVersion}` : browser;
  const deviceLabel = `${osText} · ${browserText}`;

  return {
    deviceType,
    deviceLabel: deviceLabel.slice(0, 140),
    deviceModel: deviceModel.slice(0, 80),
    os: os.slice(0, 40),
    osVersion: osVersion.slice(0, 24),
    browser: browser.slice(0, 40),
    browserVersion: browserVersion.slice(0, 24),
    userAgent: ua.slice(0, 300),
  };
};

export const haversineDistanceKm = (lat1, lon1, lat2, lon2) => {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371; // Earth radius in km
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

export const formatGeoPlace = (loc) => {
  if (!loc) return "";
  const parts = [loc.city, loc.region, loc.country]
    .map((p) => String(p || "").trim())
    .filter(Boolean);
  // Deduplicate e.g. "Hanoi, Hanoi"
  const unique = [];
  for (const p of parts) {
    if (!unique.some((u) => u.toLowerCase() === p.toLowerCase())) {
      unique.push(p);
    }
  }
  return unique.slice(0, 2).join(", ");
};

export const recordUserClientContext = async (
  userId,
  req,
  { force = false, clientHints = {} } = {}
) => {
  try {
    if (!userId || !mongoose.Types.ObjectId.isValid(String(userId))) {
      return null;
    }

    const ip = extractClientIp(req);
    const parsedDevice = parseClientDevice(req, clientHints);
    const key = String(userId);
    const signature = `${ip}|${parsedDevice.deviceLabel}`;
    const prev = userSyncCache.get(key);

    if (
      !force &&
      prev &&
      prev.signature === signature &&
      Date.now() - prev.ts < USER_SYNC_THROTTLE_MS
    ) {
      return null;
    }
    userSyncCache.set(key, { ts: Date.now(), signature });

    const geo = await resolveGeoFromIp(ip);
    const now = new Date();
    const locationLabel = geo ? formatGeoPlace(geo) : "";

    const deviceEntry = {
      ...parsedDevice,
      ip: geo?.ip || ip,
      locationLabel,
      lastSeenAt: now,
    };

    const userDoc = await User.findById(userId).select("location deviceHistory").lean();
    if (!userDoc) return null;

    const existingHistory = Array.isArray(userDoc.deviceHistory)
      ? userDoc.deviceHistory
      : [];
    const filteredHistory = existingHistory.filter(
      (item) =>
        !(
          item?.deviceLabel === deviceEntry.deviceLabel &&
          item?.ip === deviceEntry.ip
        )
    );
    const nextHistory = [deviceEntry, ...filteredHistory].slice(0, 10);

    const updatePayload = {
      lastDevice: deviceEntry,
      deviceHistory: nextHistory,
    };

    if (geo) {
      updatePayload.location = {
        ip: geo.ip,
        city: geo.city,
        region: geo.region,
        country: geo.country,
        countryCode: geo.countryCode,
        latitude: geo.latitude,
        longitude: geo.longitude,
        updatedAt: now,
      };
    } else if (ip && !userDoc.location?.ip) {
      updatePayload["location.ip"] = ip;
      updatePayload["location.updatedAt"] = now;
    }

    await User.findByIdAndUpdate(userId, { $set: updatePayload });
    return { location: updatePayload.location || userDoc.location || null, lastDevice: deviceEntry };
  } catch (error) {
    console.error("Failed to record user client context:", error?.message || error);
    return null;
  }
};

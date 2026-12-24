// DB-writing part of client-context tracking. Read-only parsing/geo helpers live in @imagelyfe/common.
// ponytail: temporarily in gateway until step 6c moves it to services/user public API (recordClientContext).
import mongoose from "mongoose";
import { User } from "@imagelyfe/db";
import {
  extractClientIp,
  parseClientDevice,
  resolveGeoFromIp,
  formatGeoPlace,
} from "@imagelyfe/common";

const USER_SYNC_THROTTLE_MS = 15 * 60 * 1000; // 15 minutes
const userSyncCache = new Map();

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

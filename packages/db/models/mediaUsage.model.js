import mongoose from 'mongoose';

// Per-pool usage counters used by utils/mediaUpload.js to stay inside provider free tiers.
// Counters are process-local authoritative for this app (all writes go through mediaUpload)
// and synced to Mongo when a connection is available so restarts keep the running totals.
const mediaUsageSchema = new mongoose.Schema(
  {
    poolKey: { type: String, required: true, unique: true }, // e.g. "imagekit:1", "r2:1"
    month: { type: String, required: true }, // "YYYY-MM" (UTC) — counters reset when month changes
    storageBytes: { type: Number, default: 0 },
    bandwidthBytes: { type: Number, default: 0 },
    classA: { type: Number, default: 0 },
    classB: { type: Number, default: 0 },
    apiFetchedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export default mongoose.models.MediaUsage || mongoose.model('MediaUsage', mediaUsageSchema);

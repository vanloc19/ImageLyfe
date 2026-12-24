import mongoose from 'mongoose';

// Snapshot of a row's pre-backfill values so any migrated document can be restored (rollback).
// One doc per storage target: { collection, docId, path, oldUrl, newUrl, oldPublicId, newProvider, newStorageKey }
const mediaMigrationBackupSchema = new mongoose.Schema(
  {
    collection: { type: String, required: true },
    docId: { type: mongoose.Schema.Types.ObjectId, required: true },
    path: { type: String, required: true }, // e.g. "fileUrl", "media.0.url", "profilePicture"
    oldUrl: { type: String, default: '' },
    oldPublicId: { type: String, default: null },
    oldProvider: { type: String, default: null },
    oldStorageKey: { type: String, default: null },
    newUrl: { type: String, default: '' },
    newPublicId: { type: String, default: null },
    newProvider: { type: String, default: null },
    newStorageKey: { type: String, default: null },
    newPosterUrl: { type: String, default: null },
    newPosterPublicId: { type: String, default: null },
    newPosterStorageKey: { type: String, default: null },
    migratedAt: { type: Date, default: Date.now },
  },
  { timestamps: true, suppressReservedKeysWarning: true }
);
mediaMigrationBackupSchema.index({ collection: 1, docId: 1, path: 1 }, { unique: true });

export default mongoose.models.MediaMigrationBackup ||
  mongoose.model('MediaMigrationBackup', mediaMigrationBackupSchema);

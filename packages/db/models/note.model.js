import mongoose from 'mongoose';

const noteSchema = new mongoose.Schema(
  {
    author: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    content: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
    },
    audience: {
      type: String,
      enum: ['mutual', 'close_friends', 'everyone'],
      default: 'mutual',
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  { timestamps: true }
);

// Automatically remove expired notes via MongoDB TTL index
noteSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const Note = mongoose.models.Note || mongoose.model('Note', noteSchema);

export default Note;

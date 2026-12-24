import mongoose from 'mongoose';

const chatPreferenceSchema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    targetUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    muted: {
      type: Boolean,
      default: false,
    },
    nickname: {
      type: String,
      trim: true,
      maxlength: 50,
      default: '',
    },
    blocked: {
      type: Boolean,
      default: false,
    },
    clearedBefore: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

chatPreferenceSchema.index({ ownerId: 1, targetUserId: 1 }, { unique: true });

const ChatPreference =
  mongoose.models.ChatPreference || mongoose.model('ChatPreference', chatPreferenceSchema);

export default ChatPreference;

import mongoose from 'mongoose';

const ArchivedStorySchema = new mongoose.Schema({
  author: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  media: {
    type: String,
    required: true
  },
  mediaType: {
    type: String,
    enum: ['image', 'video', 'image/audio', 'video/audio'],
    required: true
  },
  mediaPublicId: String,
  mediaProvider: { type: String, default: null },
  mediaStorageKey: { type: String, default: null },
  posterUrl: { type: String, default: null },
  posterStorageKey: { type: String, default: null },
  audio: {
    type: String,
    default: null
  },
  audioPublicId: {
    type: String,
    default: null
  },
  audioProvider: { type: String, default: null },
  audioStorageKey: { type: String, default: null },
  audioDuration: {
    type: Number,
    default: null
  },
  muteOriginalAudio: {
    type: Boolean,
    default: false
  },
  caption: String,
  sharedPostId: { type: String, default: null }, // set when the media belongs to a shared post
  viewers: [{
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    viewedAt: {
      type: Date,
      default: Date.now
    }
  }],
  isArchived: {
    type: Boolean,
    default: true
  },
  expiresAt: {
    type: Date
  }
}, {
  timestamps: true
});

export default mongoose.model('ArchivedStorie', ArchivedStorySchema);

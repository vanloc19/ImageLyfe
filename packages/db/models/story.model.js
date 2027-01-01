import mongoose from 'mongoose';

const StorySchema = new mongoose.Schema({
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
  // Thêm trường audio
  audio: {
    type: String, // URL của file audio trên Cloudinary
    default: null
  },
  audioPublicId: {
    type: String, // Public ID của file audio trên Cloudinary
    default: null
  },
  audioProvider: { type: String, default: null },
  audioStorageKey: { type: String, default: null },
  audioDuration: {
    type: Number, // Thời lượng audio tính bằng giây
    default: null
  },
  audioStart: {
    type: Number, // Điểm bắt đầu đoạn nhạc (giây)
    default: 0
  },
  videoDuration: {
    type: Number, // Thời lượng video thực tế (giây)
    default: null
  },
  musicInfo: {
    nameMusic: { type: String, default: null },
    author: { type: String, default: null },
    image: { type: String, default: null }
  },
  showMusicCard: {
    type: Boolean,
    default: true
  },
  captionPos: {
    x: { type: Number, default: 0.5 },
    y: { type: Number, default: 0.8 }
  },
  // Cờ để biết có tắt âm thanh gốc của video không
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
    default: false
  },
  expiresAt: {
    type: Date,
    default: () => new Date(Date.now() + 24 * 60 * 60 * 1000) // Hết hạn sau 24 giờ cho tin đăng mới
  }
}, {
  timestamps: true
});

StorySchema.add({ clientRequestId: String, slideId: String });
StorySchema.index({author:1,clientRequestId:1,slideId:1},{unique:true,partialFilterExpression:{clientRequestId:{$type:'string'}}});
StorySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model('Story', StorySchema);
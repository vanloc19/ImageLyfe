import mongoose from "mongoose";

const postSchema = new mongoose.Schema({
  caption: {
    type: String,
    max: 500,
    default: "",
  },
  desc: {
    type: String,
    max: 500,
  },
  fileUrl: {
    type: String, // URL từ Cloudinary
    required: true,
  },
  posterUrl: {
    type: String,
    default: "",
  },
  filePublicId: {
    type: String, // ID để xoá file khỏi Cloudinary (legacy) hoặc storageKey mới
    required: true,
  },
  provider: { type: String, default: null }, // "imagekit" | "r2" | "cloudinary" (legacy rows null)
  storageKey: { type: String, default: null }, // e.g. "ik:1:<fileId>" | "r2:1:<objectKey>"
  posterStorageKey: { type: String, default: null },
  posterPublicId: { type: String, default: null },
  type: {
    type: String,
    enum: ['image', 'video'],
    required: true,
  },
  media: [
    {
      url: { type: String, required: true },
      posterUrl: { type: String, default: "" },
      publicId: { type: String, required: true },
      provider: { type: String, default: null },
      storageKey: { type: String, default: null },
      posterStorageKey: { type: String, default: null },
      posterPublicId: { type: String, default: null },
      type: { type: String, enum: ['image', 'video'], default: 'image' },
    },
  ],
  author: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  taggedUsers: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    index: true,
  }],
  likes: [
    {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    }
  ],
  comments: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Comment'
  }],
  buffedLikes: {
    type: Number,
    default: null
  },
  buffedCommentCount: {
    type: Number,
    default: null
  },
  buffedReplyCount: {
    type: Number,
    default: null
  }
}, { timestamps: true });

postSchema.add({ clientRequestId: String });
postSchema.add({ hideLikes: Boolean, commentsDisabled: Boolean });
// Track picked from the StoryMusic catalogue; copied so the post keeps playing if the catalogue changes.
postSchema.add({
  music: {
    type: { nameMusic: String, author: String, image: String, url: String, duration: Number },
    default: null,
    _id: false,
  },
});
postSchema.index({author:1,clientRequestId:1},{unique:true,partialFilterExpression:{clientRequestId:{$type:'string'}}});
const Post = mongoose.model('Post', postSchema);
export default Post;

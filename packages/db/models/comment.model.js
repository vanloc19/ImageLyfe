import mongoose from "mongoose";

const commentSchema = new mongoose.Schema(
  {
    text: {
      type: String,
      required: true,
    },
    author: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    likes: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],
    post: {
      type: mongoose.Schema.Types.Mixed,
      index: true,
    },
    reels: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Reels",
    },
    parentId: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
      index: true,
    },
    replies: [
      {
        type: mongoose.Schema.Types.Mixed,
      },
    ],
  },
  { timestamps: true }
);

commentSchema.index({ post: 1, parentId: 1, createdAt: -1 });

const Comment = mongoose.model("Comment", commentSchema);
export default Comment;

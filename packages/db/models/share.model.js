import mongoose from "mongoose";

// A repost of a post on the sharer's feed. Media and interactions stay on the original post.
const shareSchema = new mongoose.Schema(
  {
    author: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    postId: { type: String, required: true }, // real ObjectId or virtual post id
    caption: { type: String, maxlength: 500, default: "" },
    audience: { type: String, enum: ["public", "friends", "only_me"], default: "public" },
  },
  { timestamps: true }
);

shareSchema.index({ author: 1, postId: 1 }, { unique: true });
shareSchema.index({ author: 1, updatedAt: -1 });

export default mongoose.models.Share || mongoose.model("Share", shareSchema);

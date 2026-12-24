import mongoose from "mongoose";

const virtualInteractionSchema = new mongoose.Schema(
  {
    targetId: {
      type: String,
      required: true,
    },
    targetType: {
      type: String,
      enum: ["post", "comment"],
      required: true,
    },
    likes: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],
  },
  { timestamps: true }
);

virtualInteractionSchema.index({ targetId: 1, targetType: 1 }, { unique: true });

const VirtualInteraction = mongoose.model(
  "VirtualInteraction",
  virtualInteractionSchema
);
export default VirtualInteraction;

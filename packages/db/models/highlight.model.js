import mongoose from 'mongoose';

const highlightItemSchema = new mongoose.Schema(
  {
    media: {
      type: String,
      required: true,
    },
    mediaType: {
      type: String,
      enum: ['image', 'video'],
      default: 'image',
    },
    provider: { type: String, default: null },
    storageKey: { type: String, default: null },
    posterUrl: { type: String, default: null },
    posterStorageKey: { type: String, default: null },
    caption: {
      type: String,
      default: '',
      maxlength: 200,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: true }
);

const highlightSchema = new mongoose.Schema(
  {
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 40,
    },
    coverUrl: {
      type: String,
      default: '',
    },
    coverProvider: { type: String, default: null },
    coverStorageKey: { type: String, default: null },
    items: {
      type: [highlightItemSchema],
      default: [],
    },
  },
  { timestamps: true }
);

highlightSchema.add({ clientRequestId: String, appliedUploads: {type:[String], select:false} });
highlightSchema.index({owner:1,clientRequestId:1},{unique:true,partialFilterExpression:{clientRequestId:{$type:'string'}}});
const Highlight =
  mongoose.models.Highlight || mongoose.model('Highlight', highlightSchema);

export default Highlight;

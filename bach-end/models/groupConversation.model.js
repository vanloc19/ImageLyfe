import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  creator: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  members: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], validate: value => value.length >= 1 },
  mutedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
}, { timestamps: true });
schema.index({ members: 1, updatedAt: -1 });
export default mongoose.model('GroupConversation', schema);

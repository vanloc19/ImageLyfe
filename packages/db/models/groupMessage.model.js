import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  conversationId: { type: mongoose.Schema.Types.ObjectId, ref: 'GroupConversation', required: true },
  sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  type: { type: String, enum: ['user', 'system'], default: 'user' },
  text: { type: String, default: '', maxlength: 10000 },
  mediaUrl: String,
  mediaType: { type: String, enum: ['image', 'video', 'audio', 'file'] },
  fileName: { type: String, maxlength: 200 },
  mediaProvider: { type: String, default: null },
  mediaStorageKey: { type: String, default: null },
  posterUrl: { type: String, default: null },
  posterStorageKey: { type: String, default: null },
  call: {
    type: new mongoose.Schema({
      id: { type: String, required: true },
      type: { type: String, enum: ['audio', 'video'], required: true },
      status: { type: String, enum: ['completed', 'missed', 'declined', 'cancelled'], required: true },
      durationSeconds: { type: Number, min: 0, max: 86400, required: true, validate: Number.isInteger },
    }, { _id: false }),
    default: undefined,
  },
  replyTo: { type: mongoose.Schema.Types.ObjectId, ref: 'GroupMessage' },
  readBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  deletedFor: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  isRecalled: { type: Boolean, default: false },
  recalledAt: { type: Date, default: null },
}, { timestamps: true });
schema.index({ conversationId: 1, createdAt: -1, _id: -1 });
schema.add({clientMessageId:String});
schema.index({sender:1,clientMessageId:1},{unique:true,partialFilterExpression:{clientMessageId:{$type:'string'}}});
schema.index({ 'call.id': 1 }, { unique: true, sparse: true });
export default mongoose.model('GroupMessage', schema);

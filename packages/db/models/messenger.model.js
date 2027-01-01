import mongoose from "mongoose";

const messageSchema = new mongoose.Schema({
  receiverId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  senderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  message: {
    type: String,
    required: false, // Cho phép gửi media không cần message text
    default: '',
  },
  call: {
    type: new mongoose.Schema({
      id: { type: String, required: true },
      type: { type: String, enum: ['audio', 'video'], required: true },
      status: { type: String, enum: ['completed', 'missed', 'declined', 'cancelled'], required: true },
      durationSeconds: { type: Number, min: 0, max: 86400, required: true, validate: Number.isInteger },
    }, { _id: false }),
    default: undefined,
  },
  replyTo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Message',
    default: null,
    // index: true,
  },
  isRead: {
    type: Boolean,
    default: false,
  },
  mediaUrl: {
    type: String,
    default: null,
  },
  mediaType: {
    type: String, // 'image' | 'video' | 'audio'
    enum: [null, 'image', 'video', 'audio', 'file'],
    default: null,
  },
  fileName: { type: String, maxlength: 200 },
  mediaProvider: { type: String, default: null },
  mediaStorageKey: { type: String, default: null },
  posterUrl: { type: String, default: null },
  posterStorageKey: { type: String, default: null },
  storyReply: {
    type: new mongoose.Schema({
      storyId: { type: String, default: '' },
      authorId: { type: String, default: '' },
      authorUsername: { type: String, default: '' },
      reaction: { type: Boolean, default: false },
    }, { _id: false }),
    default: undefined,
  },
  deletedFor: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  }],
  isRecalled: {
    type: Boolean,
    default: false,
  },
  recalledAt: {
    type: Date,
    default: null,
  },
}, { timestamps: true });

messageSchema.index({ senderId: 1, receiverId: 1, createdAt: -1 });
messageSchema.index({ receiverId: 1, senderId: 1, createdAt: -1 });
messageSchema.index({ replyTo: 1 }); // Index cho reply
messageSchema.add({clientMessageId:String});
messageSchema.index({senderId:1,clientMessageId:1},{unique:true,partialFilterExpression:{clientMessageId:{$type:'string'}}});
messageSchema.index({ 'call.id': 1 }, { unique: true, sparse: true });

const Message = mongoose.model('Message', messageSchema);
export default Message;
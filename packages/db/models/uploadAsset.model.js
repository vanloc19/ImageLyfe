import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  _id: String, owner: String, purpose: String, request: String, slot: Number,
  mime: String, type: String, size: Number, parts: Number, provider: String,
  pool: Number, key: String, bucket: String, private: Boolean, uploadId: String,
  url: String, storageKey: String, state: String, expires: Date, purgeAt: Date,
}, {timestamps:true});
schema.index({owner:1,request:1,slot:1},{unique:true});
schema.index({state:1,expires:1});
schema.index({storageKey:1},{sparse:true});
// TTL only after provider cleanup and settlement; never drop the only deletion handle.
schema.index({purgeAt:1},{expireAfterSeconds:0});
export default mongoose.models.UploadAsset || mongoose.model('UploadAsset',schema);

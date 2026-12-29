import express from 'express';
import { fetchR2Object } from '../services/mediaUpload.js';

// Streams private R2 objects (video/audio/images stored on R2) through the API with Range support.
// Path: /api/media/r2/:poolNumber/<objectKey>
const router = express.Router();
import {verifyToken} from '@imagelyfe/common';
import {initUpload,completeUpload,readPrivate} from '../services/direct.js';
const handle = fn => async (req,res) => {
  res.set('Cache-Control','private, no-store');
  try { res.json(await fn(String(req.user._id),req)); }
  catch(error){
    const status=error.uploadStatus || (error.code===11000?409:502);
    res.status(status).json({message:error.uploadStatus?error.message:'Kho lưu trữ chưa phản hồi, vui lòng thử lại.'});
  }
};
router.post('/uploads/init',verifyToken,handle((owner,req)=>initUpload(owner,req.body||{})));
router.post('/uploads/complete',verifyToken,handle((owner,req)=>completeUpload(owner,req.body?.assetId)));
router.get('/private/:id',verifyToken,handle((owner,req)=>readPrivate(owner,req.params.id)));

const PASSTHROUGH_HEADERS = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified'];

router.get('/r2/:poolNumber/*key', async (req, res) => {
  try {
    const poolNumber = Number(req.params.poolNumber);
    if (![1, 2, 3].includes(poolNumber)) {
      return res.status(400).json({ success: false, message: 'Kho R2 không hợp lệ' });
    }
    // Express 5: wildcard param is an array of path segments
    const rawKey = Array.isArray(req.params.key) ? req.params.key.join('/') : String(req.params.key || '');
    const key = decodeURIComponent(rawKey);
    if (!key || key.includes('..') || key.startsWith('/')) {
      return res.status(400).json({ success: false, message: 'Đường dẫn media không hợp lệ' });
    }
    const range = typeof req.headers.range === 'string' ? req.headers.range : undefined;
    const upstream = await fetchR2Object({ poolNumber, key, range });
    if (!upstream) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy media' });
    }
    if (upstream.status === 404) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy media' });
    }
    if (!upstream.ok && upstream.status !== 206) {
      return res.status(upstream.status === 416 ? 416 : 502).json({ success: false, message: 'Không đọc được media' });
    }
    res.status(upstream.status);
    for (const h of PASSTHROUGH_HEADERS) {
      const v = upstream.headers.get(h);
      if (v) res.setHeader(h, v);
    }
    if (!upstream.headers.get('content-type')) {
      res.setHeader('content-type', 'application/octet-stream');
    }
    res.setHeader('cache-control', 'public, max-age=86400, stale-while-revalidate=604800');
    if (!upstream.body) return res.end();
    const reader = upstream.body.getReader();
    req.on('close', () => { reader.cancel().catch(() => {}); });
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.write(Buffer.from(value))) {
        await new Promise((resolve) => res.once('drain', resolve));
      }
    }
    res.end();
  } catch (error) {
    console.error('Lỗi stream media R2:', error?.message || error);
    if (!res.headersSent) res.status(502).json({ success: false, message: 'Lỗi đọc media' });
    else res.end();
  }
});

export default router;

import './config/env.config.js';
import express from 'express';
import http from 'http';
import { connectDB } from '@imagelyfe/db';
import { applyMiddlewares, compression, helmet, cache, mediaMaskMiddleware } from '@imagelyfe/common';
import { createRoutes } from './routes/index.routes.js';
import { initSocket } from './middlewares/socket.middleware.js';
import cron from 'node-cron';
import { archiveExpiredStories } from '@imagelyfe/social';

const app = express();
app.disable('x-powered-by');
const server = http.createServer(app);

// Trust Render reverse proxy hop for accurate req.ip and secure cookies
const trustProxyRaw = process.env.TRUST_PROXY_HOPS;
if (trustProxyRaw === 'true') {
  app.set('trust proxy', true);
} else if (trustProxyRaw === 'false') {
  app.set('trust proxy', false);
} else {
  const hops = Number.parseInt(trustProxyRaw || '1', 10);
  app.set('trust proxy', Number.isNaN(hops) ? 1 : hops);
}

// Khởi tạo Socket.IO
const io = initSocket(server);

// Kết nối database
connectDB();

// Áp dụng middleware
applyMiddlewares(app);
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts:
      process.env.NODE_ENV === 'production'
        ? { maxAge: 31536000, includeSubDomains: true, preload: true }
        : false,
  })
);
app.use(compression());
// app.use(cache('2 minutes'));
// Đã tắt cache toàn cục để các route luôn trả về dữ liệu mới nhất

// Strip sensitive/internal fields & mask upstream CDN media URLs into opaque encrypted paths
app.use(mediaMaskMiddleware);

// Chỉ parse JSON cho các method có body
app.use((req, res, next) => {
  if (["POST", "PUT", "PATCH"].includes(req.method)) {
    express.json({ limit: '12mb' })(req, res, next);
  } else {
    next();
  }
});

// Áp dụng routes
app.use(createRoutes({ io }));

// Global error fallback — never expose stack traces or internal server fingerprints
app.use((err, _req, res, _next) => {
  if (res.headersSent) return;
  const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 500 ? err.status : 500;
  res.status(status).json({
    success: false,
    message: status === 500 ? 'Lỗi máy chủ' : err.message || 'Yêu cầu không hợp lệ',
  });
});

// Health check endpoint for Render
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'imagelyfe-api',
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

app.head('/health', (req, res) => {
  res.status(200).end();
});

// Route test
app.get('/', (req, res) => {
  res.send('API Imagelyfe đang hoạt động');
});

app.head('/', (req, res) => {
  res.status(200).end();
});

// Archive story hết hạn mỗi 15 phút (mỗi phút gây tải DB/CPU thừa trên Render free)
cron.schedule('*/15 * * * *', async () => {
  await archiveExpiredStories();
  if (process.env.UPLOAD_CLEANUP === '1') {
    const { sweepUploads } = await import('@imagelyfe/media');
    await sweepUploads().catch(() => console.warn('Chưa dọn được phiên tải lên.'));
  }
});

const PORT = process.env.PORT || 5000;

server.listen(PORT, () => {
  console.log(`🚀 Server đang chạy trên cổng ${PORT}`);
});

export default app;
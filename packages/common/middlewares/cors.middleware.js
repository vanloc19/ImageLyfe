import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';

const normalizeOrigin = (url) => (typeof url === 'string' ? url.trim().replace(/\/+$/, '') : '');

export const getAllowedOrigins = () => {
  const envOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(normalizeOrigin)
    .filter(Boolean);

  return Array.from(
    new Set(
      [
        normalizeOrigin(process.env.FRONTEND_URL),
        ...envOrigins,
        'https://imagelyfe.vercel.app',
      ].filter(Boolean)
    )
  );
};

// Production REST/auth traffic is same-origin through the web `/api/*` rewrite, so CORS is only
// exercised by localhost/dev and by the direct Socket.IO handshake (configured separately).
const corsMiddleware = () => {
  const corsOptions = {
    origin: function (origin, callback) {
      const allowedOrigins = getAllowedOrigins();
      const normalizedOrigin = normalizeOrigin(origin);
      if (
        !origin ||
        process.env.NODE_ENV !== 'production' ||
        allowedOrigins.includes(normalizedOrigin)
      ) {
        callback(null, true);
      } else {
        console.error('Blocked CORS origin:', origin);
        callback(new Error('Not allowed by CORS'));
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    exposedHeaders: ['Set-Cookie', 'Authorization'],
  };

  return cors(corsOptions);
};

const applyMiddlewares = (app) => {
  app.use(corsMiddleware());
  app.use(cookieParser());
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
};

export default applyMiddlewares;

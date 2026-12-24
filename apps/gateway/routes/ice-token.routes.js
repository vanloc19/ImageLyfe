// routes/ice-token.routes.js
import express from 'express';
import twilio from 'twilio';

const router = express.Router();

const FALLBACK_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken = process.env.TWILIO_AUTH_TOKEN;
const client = accountSid && authToken ? twilio(accountSid, authToken) : null;

router.get('/', async (req, res) => {
  if (!client) {
    return res.json({ iceServers: FALLBACK_ICE_SERVERS, fallback: true });
  }
  try {
    const token = await client.tokens.create();
    const servers = Array.isArray(token?.iceServers) && token.iceServers.length > 0
      ? token.iceServers
      : FALLBACK_ICE_SERVERS;
    return res.json({ iceServers: servers });
  } catch {
    return res.json({ iceServers: FALLBACK_ICE_SERVERS, fallback: true });
  }
});

export default router;

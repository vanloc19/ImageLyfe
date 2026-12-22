import jwt from 'jsonwebtoken';

const TOKEN_TTL_SECONDS = 2 * 60 * 60;

function normalizeWsUrl(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!/^wss?:\/\/[^\s]+$/i.test(trimmed)) return '';
  return trimmed;
}

export function loadLiveKitProviders(env = process.env) {
  const providers = [];
  const seenUrls = new Set();

  const pushProvider = (id, url, apiKey, apiSecret) => {
    const cleanUrl = normalizeWsUrl(url);
    const cleanKey = typeof apiKey === 'string' ? apiKey.trim() : '';
    const cleanSecret = typeof apiSecret === 'string' ? apiSecret.trim() : '';
    if (!cleanUrl || !cleanKey || !cleanSecret) return;
    if (seenUrls.has(cleanUrl)) return;
    seenUrls.add(cleanUrl);
    providers.push({ id, kind: 'livekit', url: cleanUrl, apiKey: cleanKey, apiSecret: cleanSecret });
  };

  pushProvider('livekit-primary', env.LIVEKIT_URL, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);
  pushProvider(
    'livekit-fallback-1',
    env.LIVEKIT_FALLBACK_URL,
    env.LIVEKIT_FALLBACK_API_KEY,
    env.LIVEKIT_FALLBACK_API_SECRET
  );

  // Support LIVEKIT_FALLBACK_2_*, LIVEKIT_FALLBACK_3_* for extra free fallback accounts
  for (let i = 2; i <= 5; i += 1) {
    pushProvider(
      `livekit-fallback-${i}`,
      env[`LIVEKIT_FALLBACK_${i}_URL`],
      env[`LIVEKIT_FALLBACK_${i}_API_KEY`],
      env[`LIVEKIT_FALLBACK_${i}_API_SECRET`]
    );
  }

  if (typeof env.LIVEKIT_PROVIDERS_JSON === 'string' && env.LIVEKIT_PROVIDERS_JSON.trim()) {
    try {
      const parsed = JSON.parse(env.LIVEKIT_PROVIDERS_JSON);
      if (Array.isArray(parsed)) {
        parsed.forEach((item, idx) => {
          if (!item || typeof item !== 'object') return;
          pushProvider(
            typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `livekit-json-${idx + 1}`,
            item.url,
            item.apiKey,
            item.apiSecret
          );
        });
      }
    } catch {
      // Ignore malformed optional JSON list
    }
  }

  return providers;
}

export function signLiveKitToken({ apiKey, apiSecret, roomName, identity, name, metadata = '' }) {
  const nowSec = Math.floor(Date.now() / 1000);
  const claims = {
    iss: apiKey,
    sub: String(identity),
    nbf: nowSec - 5,
    exp: nowSec + TOKEN_TTL_SECONDS,
    name: String(name || identity),
    video: {
      roomJoin: true,
      room: String(roomName),
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    },
    ...(metadata ? { metadata: String(metadata) } : {}),
  };
  return jwt.sign(claims, apiSecret, { algorithm: 'HS256', noTimestamp: true });
}

export function issueGroupCallSfuConfig({ groupId, callId, user, env = process.env }) {
  const roomName = `ig-group-${String(groupId)}-${String(callId)}`;
  const identity = String(user._id);
  const displayName = String(user.fullName || user.username || identity).trim();
  const metadata = JSON.stringify({
    userId: identity,
    username: user.username || '',
    profilePicture: user.profilePicture || '',
  });

  const providers = loadLiveKitProviders(env).map((provider) => ({
    id: provider.id,
    kind: provider.kind,
    url: provider.url,
    token: signLiveKitToken({
      apiKey: provider.apiKey,
      apiSecret: provider.apiSecret,
      roomName,
      identity,
      name: displayName,
      metadata,
    }),
  }));

  return {
    roomName,
    providers,
    fallbackMode: 'mesh',
  };
}

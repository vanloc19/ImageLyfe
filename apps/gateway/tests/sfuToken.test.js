import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { issueGroupCallSfuConfig, loadLiveKitProviders } from '../server/sfuToken.service.js';

const id = (n) => n.toString(16).padStart(24, '0');

test('loadLiveKitProviders loads primary and multiple fallback LiveKit projects in order without duplicates', () => {
  const providers = loadLiveKitProviders({
    LIVEKIT_URL: 'wss://primary.livekit.cloud/',
    LIVEKIT_API_KEY: 'APIprimary',
    LIVEKIT_API_SECRET: 'secret-primary-12345678901234567890',
    LIVEKIT_FALLBACK_URL: 'wss://fallback1.livekit.cloud',
    LIVEKIT_FALLBACK_API_KEY: 'APIfb1',
    LIVEKIT_FALLBACK_API_SECRET: 'secret-fb1-12345678901234567890123',
    LIVEKIT_FALLBACK_2_URL: 'wss://fallback2.livekit.cloud',
    LIVEKIT_FALLBACK_2_API_KEY: 'APIfb2',
    LIVEKIT_FALLBACK_2_API_SECRET: 'secret-fb2-12345678901234567890123',
    LIVEKIT_PROVIDERS_JSON: JSON.stringify([
      { id: 'dup', url: 'wss://primary.livekit.cloud', apiKey: 'APIdup', apiSecret: 'dup-secret' },
      { id: 'extra-free', url: 'wss://extra.livekit.cloud', apiKey: 'APIextra', apiSecret: 'secret-extra-123456789012345678' },
    ]),
  });

  assert.deepEqual(
    providers.map((p) => [p.id, p.url]),
    [
      ['livekit-primary', 'wss://primary.livekit.cloud'],
      ['livekit-fallback-1', 'wss://fallback1.livekit.cloud'],
      ['livekit-fallback-2', 'wss://fallback2.livekit.cloud'],
      ['extra-free', 'wss://extra.livekit.cloud'],
    ]
  );
});

test('issueGroupCallSfuConfig signs valid LiveKit room JWTs and declares mesh fallback', () => {
  const secret = 'synthetic-livekit-secret-0123456789abcdef';
  const cfg = issueGroupCallSfuConfig({
    groupId: id(10),
    callId: 'call-abc',
    user: { _id: id(1), username: 'alice', fullName: 'Alice' },
    env: {
      LIVEKIT_URL: 'wss://demo.livekit.cloud',
      LIVEKIT_API_KEY: 'APIdemo123',
      LIVEKIT_API_SECRET: secret,
    },
  });

  assert.equal(cfg.roomName, `ig-group-${id(10)}-call-abc`);
  assert.equal(cfg.fallbackMode, 'mesh');
  assert.equal(cfg.providers.length, 1);

  const decoded = jwt.verify(cfg.providers[0].token, secret);
  assert.equal(decoded.iss, 'APIdemo123');
  assert.equal(decoded.sub, id(1));
  assert.equal(decoded.name, 'Alice');
  assert.equal(decoded.video.room, cfg.roomName);
  assert.equal(decoded.video.roomJoin, true);
  assert.equal(decoded.video.canPublish, true);
  assert.equal(decoded.video.canSubscribe, true);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');

const nextConfig = read('apps/web/next.config.ts');
const authSession = read('apps/web/src/utils/authSession.ts');
const envFile = read('apps/web/src/libs/Env.ts');
const postSeo = read('apps/web/src/libs/PostSeo.ts');
const loginGoogle = read('apps/web/src/components/auth/LoginGoogle.tsx');
const accountSwitcher = read('apps/web/src/components/auth/AccountSwitcherModal.tsx');
const postService = read('apps/web/src/services/PostService.ts');
const storyService = read('apps/web/src/services/StoryService.ts');
const userService = read('apps/web/src/services/UserService.ts');
const highlightService = read('apps/web/src/services/HighlightService.ts');
const messengerService = read('apps/web/src/services/MessengerService.ts');
const groupService = read('apps/web/src/services/GroupService.ts');
const authController = read('services/auth/controllers/auth.controller.js');
const userController = read('services/user/controllers/user.controller.js');
const corsMiddleware = read('packages/common/middlewares/cors.middleware.js');

test('next.config rewrites /api/* to server-only BACKEND_ORIGIN with Render fallback', () => {
  assert.match(nextConfig, /process\.env\.BACKEND_ORIGIN/);
  assert.doesNotMatch(nextConfig, /NEXT_PUBLIC_API_URL|BACKEND_INTERNAL_URL/);
  assert.match(nextConfig, /DEFAULT_BACKEND_ORIGIN\s*=\s*"https:\/\/social-api-xwub\.onrender\.com"/);
  assert.match(nextConfig, /source:\s*"\/api\/:path\*"/);
  assert.match(nextConfig, /destination:\s*`\$\{backendOrigin\}\/api\/:path\*`/);
  assert.doesNotMatch(nextConfig, /source:\s*"\/api\/v1\/:path\*"/);
});

test('web API/auth bases are relative /api and upload origin stays a separate direct path', () => {
  assert.match(authSession, /getAuthApiBaseUrl\(\): string \{\s*return "\/api\/auth";/);
  assert.match(authSession, /getApiBaseUrl\(\): string \{\s*return "\/api";/);
  assert.match(authSession, /NEXT_PUBLIC_UPLOAD_URL[\s\S]*NEXT_PUBLIC_SOCKET_URL/);
  assert.match(authSession, /getUploadApiBaseUrl\(\): string \{\s*const origin = resolveDirectUploadOrigin\(\);/);
  assert.doesNotMatch(authSession, /NEXT_PUBLIC_API_URL|BACKEND_INTERNAL_URL/);
  assert.doesNotMatch(envFile, /NEXT_PUBLIC_API_URL|BACKEND_INTERNAL_URL/);
  assert.match(envFile, /BACKEND_ORIGIN:\s*process\.env\.BACKEND_ORIGIN/);
  assert.doesNotMatch(postSeo, /NEXT_PUBLIC_API_URL|BACKEND_INTERNAL_URL/);
  assert.match(postSeo, /Env\.BACKEND_ORIGIN/);
});

test('Google sign-in buttons use same-origin /api/auth/google/start', () => {
  for (const src of [loginGoogle, accountSwitcher]) {
    assert.doesNotMatch(src, /NEXT_PUBLIC_API_URL/);
    assert.match(src, /\/api\/auth\/google\/start\?frontendOrigin=\$\{frontendOrigin\}/);
  }
});

test('large multipart uploads use the direct upload base, not the proxied base', () => {
  for (const src of [postService, storyService, userService, highlightService, messengerService]) {
    assert.match(src, /getUploadApiBaseUrl/);
  }
  assert.match(groupService, /options\.body instanceof FormData \? getUploadApiBaseUrl\(\) : getApiBaseUrl\(\)/);
});

test('gateway OAuth callback reads GOOGLE_CALLBACK_URL and defaults to the Vercel origin', () => {
  assert.match(authController, /process\.env\.GOOGLE_CALLBACK_URL/);
  assert.doesNotMatch(authController, /GOOGLE_REDIRECT_URI/);
  assert.match(authController, /'https:\/\/imagelyfe\.vercel\.app\/api\/auth\/google\/callback'/);
});

test('auth cookies keep SameSite=Lax without a hardcoded domain', () => {
  assert.match(authController, /httpOnly:\s*true,\s*secure,\s*sameSite:\s*'Lax'/);
  assert.doesNotMatch(authController, /sameSite:\s*secure\s*\?\s*'None'/);
  assert.doesNotMatch(userController, /sameSite:\s*isProd\s*\?\s*"None"/);
  assert.doesNotMatch(authController, /domain:\s*['"`]/);
  assert.match(corsMiddleware, /process\.env\.NODE_ENV !== 'production'/);
  assert.doesNotMatch(corsMiddleware, /randomuser\.me/);
});

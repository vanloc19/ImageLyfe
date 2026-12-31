import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

// Env files live in <repo>/env/backend, independent of the working directory.
const envDir = fileURLToPath(new URL('../../../env/backend', import.meta.url));

// 1. Load base production defaults from .env (existing OS env vars take precedence)
dotenv.config({ path: path.join(envDir, '.env') });

// 2. On local dev machines where .env.local exists, override local-only values
const localEnvPath = path.join(envDir, '.env.local');
if (process.env.RENDER !== 'true' && fs.existsSync(localEnvPath)) {
  dotenv.config({ path: localEnvPath, override: true });
}

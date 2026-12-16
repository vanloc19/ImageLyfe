import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

const cwd = process.cwd();

// 1. Load base production defaults from .env (existing OS env vars take precedence)
dotenv.config({ path: path.resolve(cwd, '.env') });

// 2. On local dev machines where .env.local exists, override local-only values
const localEnvPath = path.resolve(cwd, '.env.local');
if (process.env.RENDER !== 'true' && fs.existsSync(localEnvPath)) {
  dotenv.config({ path: localEnvPath, override: true });
}

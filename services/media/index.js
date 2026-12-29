export { default as router } from './routes/media.routes.js';
export { default as upload } from './services/upload.js';
export * from './services/mediaUpload.js';
export * from './services/direct.js';

// Media service has no inbound socket events; exported for the uniform service contract.
export function registerSocket() {}

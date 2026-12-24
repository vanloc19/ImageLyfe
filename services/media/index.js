export { default as router } from './media.routes.js';
export { default as upload } from './upload.js';
export * from './mediaUpload.js';

// Media service has no inbound socket events; exported for the uniform service contract.
export function registerSocket() {}

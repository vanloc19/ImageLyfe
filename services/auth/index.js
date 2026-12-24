export { createRouter } from './auth.routes.js';
export { setAuthIO } from './auth.controller.js';

// Auth service has no inbound socket events; exported for the uniform service contract.
export function registerSocket() {}

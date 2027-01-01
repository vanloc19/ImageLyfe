export { createRouter } from './routes/auth.routes.js';
export { setAuthIO, register } from './controllers/auth.controller.js';

// Auth service has no inbound socket events; exported for the uniform service contract.
export function registerSocket() {}

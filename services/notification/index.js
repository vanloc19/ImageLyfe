export { createRouter } from './routes/notification.routes.js';
export { createNotification, removeLikeNotification } from './services/notification.service.js';
export { getNotifications, markAsRead } from './controllers/notification.controller.js';

// Notification service has no inbound socket events; exported for the uniform service contract.
export function registerSocket() {}

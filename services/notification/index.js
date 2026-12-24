export { createRouter } from './notification.routes.js';
export { createNotification, removeLikeNotification } from './notification.service.js';
export { getNotifications, markAsRead } from './notification.controller.js';

// Notification service has no inbound socket events; exported for the uniform service contract.
export function registerSocket() {}

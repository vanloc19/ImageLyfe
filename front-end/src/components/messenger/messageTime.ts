export function formatMessageTime(value: string) {
  if (!value) return '';
  const stamp = /^\d+$/.test(value) ? Number(value) : value;
  const date = new Date(stamp);
  if (!Number.isFinite(date.getTime())) return '';
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return 'Vừa xong';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} phút trước`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} giờ trước`;
  if (seconds >= 365 * 86400) return `${Math.floor(seconds / (365 * 86400))} năm trước`;
  if (seconds >= 30 * 86400) return `${Math.floor(seconds / (30 * 86400))} tháng trước`;
  return `${Math.floor(seconds / 86400)} ngày trước`;
}

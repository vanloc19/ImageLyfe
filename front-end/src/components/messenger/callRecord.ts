import type { CallRecord } from '@/types/User';

export function callLabel(call: CallRecord): string {
  const kind = call.type === 'video' ? 'video' : 'thoại';
  return call.status === 'missed' ? `Cuộc gọi ${kind} nhỡ`
    : call.status === 'declined' ? `Cuộc gọi ${kind} bị từ chối`
    : call.status === 'cancelled' ? `Cuộc gọi ${kind} đã hủy`
    : `Cuộc gọi ${kind}`;
}

export function callDuration(seconds: number): string {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const hours = Math.floor(total / 3600), minutes = Math.floor(total % 3600 / 60), rest = total % 60;
  return [hours && `${hours} giờ`, minutes && `${minutes} phút`, (rest || !total) && `${rest} giây`].filter(Boolean).join(' ');
}

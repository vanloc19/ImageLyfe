import type { GroupMessage } from '@/services/GroupService';
export type GroupDraft = { text: string; file?: File; reply?: GroupMessage; attachments?: { files: File[] } };
export function sentDraft(current: GroupDraft, submitted: GroupDraft): GroupDraft {
  return {
    attachments: current.attachments,
    text: current.text === submitted.text ? '' : current.text,
    file: current.file === submitted.file ? undefined : current.file,
    reply: current.reply === submitted.reply ? undefined : current.reply,
  };
}

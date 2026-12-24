import Image from 'next/image';
import type { GroupMember } from '@/services/GroupService';

export default function GroupAvatar({ members, size = 40, label = '' }: { members: GroupMember[]; size?: number; label?: string }) {
  const people = members.slice(0, 2);
  return <span aria-label={label || undefined} className="relative inline-block flex-shrink-0" style={{ width: size, height: size }}>
    {people.map((member, index) => {
      const edge = people.length > 1 ? Math.round(size * .7) : size;
      return <span key={member._id} className="absolute overflow-hidden rounded-full border-2 border-[var(--ig-primary-background)] bg-[var(--ig-secondary-background)] flex items-center justify-center text-[var(--ig-primary-text)] text-ig-body" style={{ width: edge, height: edge, left: index ? undefined : 0, right: index ? 0 : undefined, top: index ? undefined : 0, bottom: index ? 0 : undefined }}>
        {member.profilePicture ? <Image src={member.profilePicture} alt={member.username} fill sizes={`${edge}px`} className="object-cover"/> : member.username.charAt(0).toUpperCase()}
      </span>;
    })}
  </span>;
}

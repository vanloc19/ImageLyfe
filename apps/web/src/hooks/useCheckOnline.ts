import { useEffect, useCallback } from "react";
import { usePresenceStore } from "@/store/presenceStore";
import type { User } from "@/types/User";

type PresenceCandidate = Partial<User> & {
  _id: string;
  isOnline?: boolean;
};

export const useCheckOnline = (users: PresenceCandidate[] = []) => {
  const onlineIds = usePresenceStore((state) => state.onlineIds);
  const lastSeenById = usePresenceStore((state) => state.lastSeenById);
  const seedFromUsers = usePresenceStore((state) => state.seedFromUsers);

  useEffect(() => {
    if (users.length > 0) {
      seedFromUsers(users);
    }
  }, [users, seedFromUsers]);

  const isUserOnline = useCallback(
    (userId: string) => Boolean(userId && onlineIds[userId]),
    [onlineIds]
  );

  const getUserLastSeen = useCallback(
    (userId: string) => (userId ? lastSeenById[userId] : undefined),
    [lastSeenById]
  );

  return { onlineUsers: onlineIds, isUserOnline, getUserLastSeen };
};

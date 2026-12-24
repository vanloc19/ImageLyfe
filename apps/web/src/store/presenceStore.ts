import { create } from "zustand";

export type PresenceLastSeen = {
  lastActive?: string;
  lastOnline?: string;
};

type SeedUser = {
  _id?: string;
  isOnline?: boolean;
  lastActive?: string | number | null;
  lastOnline?: string | number | null;
};

interface PresenceState {
  onlineIds: Record<string, boolean>;
  lastSeenById: Record<string, PresenceLastSeen>;
  initialized: boolean;
  applySnapshot: (userIds: string[]) => void;
  applyStatusChange: (payload: {
    userId: string;
    status: "online" | "offline";
    lastActive?: string | number | null;
    lastOnline?: string | number | null;
  }) => void;
  seedFromUsers: (users: SeedUser[]) => void;
  resetPresence: () => void;
}

export const usePresenceStore = create<PresenceState>((set) => ({
  onlineIds: {},
  lastSeenById: {},
  initialized: false,

  applySnapshot: (userIds) =>
    set((state) => {
      const next: Record<string, boolean> = {};
      for (const id of userIds) {
        if (id) next[String(id)] = true;
      }
      return {
        onlineIds: next,
        lastSeenById: state.lastSeenById,
        initialized: true,
      };
    }),

  applyStatusChange: ({ userId, status, lastActive, lastOnline }) =>
    set((state) => {
      const uid = String(userId || "");
      if (!uid) return state;
      const nextOnline = { ...state.onlineIds };
      if (status === "online") {
        nextOnline[uid] = true;
      } else {
        delete nextOnline[uid];
      }
      const prevSeen = state.lastSeenById[uid] || {};
      const nextSeen = {
        ...state.lastSeenById,
        [uid]: {
          lastActive:
            lastActive !== undefined && lastActive !== null
              ? String(lastActive)
              : prevSeen.lastActive,
          lastOnline:
            lastOnline !== undefined && lastOnline !== null
              ? String(lastOnline)
              : prevSeen.lastOnline,
        },
      };
      return { onlineIds: nextOnline, lastSeenById: nextSeen };
    }),

  seedFromUsers: (users) =>
    set((state) => {
      if (!Array.isArray(users) || users.length === 0) return state;
      let seenChanged = false;
      let onlineChanged = false;
      const nextSeen = { ...state.lastSeenById };
      const nextOnline = { ...state.onlineIds };

      for (const user of users) {
        const uid = user?._id ? String(user._id) : "";
        if (!uid) continue;

        const existing = nextSeen[uid];
        const la =
          user.lastActive !== undefined && user.lastActive !== null && String(user.lastActive)
            ? String(user.lastActive)
            : undefined;
        const lo =
          user.lastOnline !== undefined && user.lastOnline !== null && String(user.lastOnline)
            ? String(user.lastOnline)
            : undefined;
        if (
          (la && existing?.lastActive !== la) ||
          (lo && existing?.lastOnline !== lo)
        ) {
          nextSeen[uid] = {
            lastActive: existing?.lastActive || la,
            lastOnline: existing?.lastOnline || lo,
          };
          seenChanged = true;
        }

        if (!state.initialized && typeof user.isOnline === "boolean") {
          const prevVal = Boolean(nextOnline[uid]);
          if (prevVal !== user.isOnline) {
            if (user.isOnline) nextOnline[uid] = true;
            else delete nextOnline[uid];
            onlineChanged = true;
          }
        }
      }

      if (!seenChanged && !onlineChanged) return state;
      return {
        ...state,
        ...(seenChanged ? { lastSeenById: nextSeen } : {}),
        ...(onlineChanged ? { onlineIds: nextOnline } : {}),
      };
    }),

  resetPresence: () =>
    set({ onlineIds: {}, lastSeenById: {}, initialized: false }),
}));

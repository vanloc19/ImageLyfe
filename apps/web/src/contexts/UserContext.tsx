"use client";

import React, {
  createContext,
  useEffect,
  useState,
  useCallback,
  ReactNode,
} from "react";
import { getUser } from "@/services/UserService";
import { GetUserResponse, User } from "@/types/User";
import {
  getSessionUser,
  getSessionUsername,
  patchSessionUser,
  setAuthSession,
  setCachedUserAvatar,
  subscribeAuthSession,
} from "@/utils/authSession";

export const USER_UPDATED_EVENT = "ig-user-updated";

interface UserContextType {
  user: GetUserResponse["user"] | null;
  loading: boolean;
  refreshUser: (username?: string) => Promise<void>;
  updateCurrentUser: (patch: Partial<User>) => void;
}

const UserContext = createContext<UserContextType | undefined>(undefined);

export const UserProvider: React.FC<{ children: ReactNode }> = ({
  children,
}) => {
  const [user, setUser] = useState<GetUserResponse["user"] | null>(() =>
    getSessionUser()
  );
  const [loading, setLoading] = useState<boolean>(false);

  // Stay instantaneously synchronized with RAM authSession (populated by login / silent refresh / OAuth exchange)
  useEffect(() => {
    const syncFromSession = () => {
      const next = getSessionUser();
      setUser((prev) => {
        if (!next) return null;
        if (prev && prev._id === next._id && prev.updatedAt === next.updatedAt) {
          return { ...prev, ...next };
        }
        return next;
      });
    };
    syncFromSession();
    return subscribeAuthSession(syncFromSession);
  }, []);

  const updateCurrentUser = useCallback((patch: Partial<User>) => {
    patchSessionUser(patch);
    if (patch.profilePicture !== undefined) {
      setCachedUserAvatar(patch.profilePicture || null);
    }
    setUser((prev) => {
      const next = prev ? ({ ...prev, ...patch } as User) : (patch as User);
      if (next && (next.username || next._id) && typeof window !== "undefined") {
        queueMicrotask(() => {
          window.dispatchEvent(
            new CustomEvent(USER_UPDATED_EVENT, { detail: next })
          );
        });
      }
      return next;
    });
  }, []);

  const fetchUser = useCallback(async (username?: string) => {
    try {
      const finalUsername = username || getSessionUsername();
      if (!finalUsername) {
        setLoading(false);
        return;
      }

      if (!getSessionUser()) {
        setLoading(true);
      }

      const response = await getUser(finalUsername);
      if (response?.user) {
        setAuthSession({ user: response.user });
        setUser(response.user);
      }
    } catch {
      // handled silently
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const currentUsername = getSessionUsername();
    if (currentUsername) {
      void fetchUser(currentUsername);
    }
  }, [fetchUser]);

  return (
    <UserContext.Provider
      value={{
        user,
        loading,
        refreshUser: fetchUser,
        updateCurrentUser,
      }}
    >
      {children}
    </UserContext.Provider>
  );
};

export { UserContext };
export type { UserContextType };

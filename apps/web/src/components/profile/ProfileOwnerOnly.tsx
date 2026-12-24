"use client";
import { useUser } from "@/hooks/useUser";
import { getSessionUserId, getSessionUsername } from "@/utils/authSession";

interface IsProfileProps {
  profileId: string; // ID hoặc username để kiểm tra
  children: React.ReactNode;
  fallback?: React.ReactNode; // Nội dung hiển thị nếu không phải là profile
}

export default function IsProfile({
  profileId,
  children,
  fallback = null,
}: IsProfileProps) {
  const { user, loading } = useUser();

  const currentUsername = user?.username || getSessionUsername() || undefined;
  const currentId = user?.id || user?._id || getSessionUserId() || undefined;

  if (loading && !currentUsername && !currentId) {
    return <>{fallback}</>;
  }

  const isProfile =
    Boolean(currentId && profileId === currentId) ||
    Boolean(currentUsername && profileId === currentUsername);

  return <>{isProfile ? children : fallback}</>;
}

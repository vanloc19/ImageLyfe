import { useRouter } from "next/navigation";
import { prefetchProfileBundle } from "@/utils/profilePrefetch";

/**
 * Hàm handleClick để chuyển hướng đến trang người dùng theo username
 * @param username
 */
export function useHandleUserClick() {
  const router = useRouter();
  return (username: string) => {
    if (!username) return;
    prefetchProfileBundle(username);
    router.push(`/${username}`);
  };
}

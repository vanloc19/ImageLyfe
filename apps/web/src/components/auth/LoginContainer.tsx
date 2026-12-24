"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { checkAuth, login } from "@/services/AuthService";
import Login from "./LoginForm";
import Loading from "@/components/common/LoadingSpinner";
import { getAccessToken, hasSessionHintCookie } from "@/utils/authSession";

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  access_denied: "Bạn đã hủy đăng nhập bằng Google.",
  invalid_state: "Phiên xác thực Google đã hết hạn, vui lòng thử lại.",
  missing_token: "Không nhận được mã xác thực từ Google, vui lòng thử lại.",
  email_unverified: "Tài khoản Google chưa xác minh email.",
  callback_failed: "Đăng nhập bằng Google thất bại, vui lòng thử lại.",
  init_failed: "Không thể khởi tạo đăng nhập Google lúc này.",
};

export default function LoginComponent() {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    const params = new URLSearchParams(window.location.search);
    if (params.has("oauthCode")) return true;
    // If the visitor lands on /accounts/login while holding an active session cookie
    // (and not explicitly forced to reauth or returning from an OAuth error), cover
    // with the full-screen Loading splash while silently verifying and redirecting to "/".
    if (
      window.location.pathname === "/accounts/login" &&
      !params.has("reauth") &&
      !params.has("oauthError") &&
      (Boolean(getAccessToken()) || hasSessionHintCookie())
    ) {
      return true;
    }
    return false;
  });
  const submitting = useRef(false);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const oauthErr = params.get("oauthError");
    if (oauthErr) {
      setError(
        OAUTH_ERROR_MESSAGES[oauthErr] ||
          "Đăng nhập bằng Google không thành công, vui lòng thử lại."
      );
      params.delete("oauthError");
      const nextQuery = params.toString();
      window.history.replaceState(
        {},
        "",
        nextQuery ? `${window.location.pathname}?${nextQuery}` : window.location.pathname
      );
      setPending(false);
      return;
    }

    if (
      pathname === "/accounts/login" &&
      !params.has("reauth") &&
      !params.has("oauthCode") &&
      (Boolean(getAccessToken()) || hasSessionHintCookie())
    ) {
      let cancelled = false;
      void checkAuth()
        .then((user) => {
          if (cancelled) return;
          if (user) {
            window.location.replace("/");
          } else {
            setPending(false);
          }
        })
        .catch(() => {
          if (!cancelled) setPending(false);
        });
      return () => {
        cancelled = true;
      };
    }
  }, [pathname]);

  const handleLogin = async () => {
    if (submitting.current) return;
    submitting.current = true;
    setPending(true);
    setError(null);
    try {
      await login({ identifier, password });
      if (!getAccessToken()) throw new Error("Đăng nhập thất bại. Vui lòng thử lại.");
      // HomeGate receives the session directly; another refresh would remount the login tree.
      if (pathname !== "/") router.replace("/");
    } catch (err: unknown) {
      submitting.current = false;
      setPending(false);
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("Đã xảy ra lỗi khi đăng nhập. Vui lòng thử lại.");
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      handleLogin();
    }
  };

  if (pending) return <Loading />;

  return (
    <Login
      identifier={identifier}
      setIdentifier={setIdentifier}
      password={password}
      setPassword={setPassword}
      error={error}
      handleLogin={handleLogin}
      handleKeyDown={handleKeyDown}
    />
  );
}

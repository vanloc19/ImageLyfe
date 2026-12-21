// server/auth.tsx
import {
  LoginPayload,
  RegisterPayload,
  GoogleAuthPayload,
  User,
  AuthResponse,
} from "@/types/Auth";
import type { User as FullUser } from "@/types/User";
import {
  apiFetch,
  beginSignIn,
  beginAccountSwitch,
  endAccountSwitch,
  isSignedOut,
  getSessionUser,
  signOutSession,
  clearAuthSession,
  exchangeOAuthCodeSession,
  getAccessToken,
  getAuthApiBaseUrl,
  refreshAccessToken,
  setAuthSession,
} from "@/utils/authSession";

const getAuthBaseUrl = () => getAuthApiBaseUrl();

const hydrateFromAuthResponse = (
  response: AuthResponse & { accessToken?: string; expiresIn?: number }
): void => {
  if (!response?.success || !response.user || !(response.accessToken || response.token) || isSignedOut()) {
    throw new Error("Đăng nhập thất bại. Vui lòng thử lại.");
  }
  const nextToken = response.accessToken || response.token || null;
  setAuthSession({
    accessToken: nextToken,
    expiresIn: typeof response.expiresIn === "number" ? response.expiresIn : 3600,
    user: (response.user as unknown as FullUser) || null,
  });
};

// Return in-memory Access Token (never stored in localStorage)
export const getAuthToken = (): string | null => {
  return getAccessToken();
};

// Đăng nhập
export const login = async (data: LoginPayload): Promise<User> => {
  beginSignIn();
  const response = await fetch(`${getAuthBaseUrl()}/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || "Đăng nhập thất bại");
  }

  const responseData = (await response.json()) as AuthResponse & {
    accessToken?: string;
    expiresIn?: number;
  };
  hydrateFromAuthResponse(responseData);
  return responseData.user as User;
};

// Đăng ký
export const register = async (data: RegisterPayload): Promise<User> => {
  beginSignIn();
  const response = await fetch(`${getAuthBaseUrl()}/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || "Đăng ký thất bại");
  }

  const responseData = (await response.json()) as AuthResponse & {
    accessToken?: string;
    expiresIn?: number;
  };
  hydrateFromAuthResponse(responseData);
  return responseData.user as User;
};

// Đăng xuất (thu hồi Refresh Token family trên server + xóa sạch RAM & cookies)
export const logout = async (): Promise<{ message: string }> => {
  const token = getAccessToken();
  signOutSession();

  const headers: HeadersInit = { "Content-Type": "application/json" };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const response = await fetch(`${getAuthBaseUrl()}/logout`, {
    method: "POST",
    headers,
    credentials: "include",
    keepalive: true,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || "Đăng xuất thất bại");
  }

  return await response.json();
};

// Đăng nhập Google (ID token popup flow)
export const googleLogin = async (data: GoogleAuthPayload): Promise<User> => {
  beginSignIn();
  const response = await fetch(`${getAuthBaseUrl()}/google`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    credentials: "include",
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || "Đăng nhập Google thất bại");
  }

  const responseData = (await response.json()) as AuthResponse & {
    accessToken?: string;
    expiresIn?: number;
  };
  hydrateFromAuthResponse(responseData);
  return responseData.user as User;
};

// Exchange single-use Google OAuth redirect code for HttpOnly refresh cookie + RAM access token
export const exchangeGoogleOAuthCode = async (
  code: string
): Promise<User | null> => {
  const session = await exchangeOAuthCodeSession(code);
  return (session?.user as unknown as User) || null;
};

// Silent session bootstrap/check:
// If RAM already holds an active Access Token, validates via /check (with auto-refresh on 401);
// otherwise silently calls /refresh using HttpOnly cookie `ig_rt` without flashing login!
export const checkAuth = async (): Promise<User | null> => {
  const existingToken = getAccessToken();
  if (!existingToken) {
    const refreshed = await refreshAccessToken();
    return (getSessionUser() || refreshed?.user || null) as unknown as User | null;
  }

  const response = await apiFetch(`${getAuthBaseUrl()}/check`, {
    method: "GET",
    headers: { "Content-Type": "application/json" },
  });

  const responseData = await response.json().catch(() => null);
  if (existingToken !== getAccessToken() || isSignedOut()) {
    return getSessionUser() as unknown as User | null;
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      clearAuthSession();
      return null;
    }
    return getSessionUser() as unknown as User | null;
  }

  if (responseData?.user) {
    setAuthSession({
      user: responseData.user as unknown as FullUser,
    });
    return responseData.user as User;
  }
  return null;
};

export interface SavedAccountSummary {
  _id: string;
  username: string;
  fullName: string;
  profilePicture: string;
  checkMark: boolean;
  isActive: boolean;
}

export const getSavedAccounts = async (): Promise<{
  activeUserId: string | null;
  accounts: SavedAccountSummary[];
}> => {
  const response = await apiFetch(`${getAuthBaseUrl()}/accounts`, {
    method: "GET",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.success) {
    throw new Error(data?.message || "Không thể tải danh sách tài khoản");
  }
  return {
    activeUserId: data.activeUserId || null,
    accounts: Array.isArray(data.accounts) ? data.accounts : [],
  };
};

export const addAccountSession = async (
  payload: LoginPayload
): Promise<User> => {
  beginAccountSwitch();
  try {
    const response = await fetch(`${getAuthBaseUrl()}/add-account`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      credentials: "include",
    });

    const data = (await response.json().catch(() => ({}))) as AuthResponse & {
      accessToken?: string;
      expiresIn?: number;
      message?: string;
    };
    if (!response.ok || !data?.success || !data?.user) {
      endAccountSwitch();
      throw new Error(data?.message || "Đăng nhập tài khoản mới thất bại");
    }
    // Keep account-switch lock active until full page reload commits the new session cleanly.
    return data.user as User;
  } catch (err) {
    endAccountSwitch();
    throw err;
  }
};

export const switchAccountSession = async (
  targetUserId: string
): Promise<User> => {
  beginAccountSwitch();
  try {
    const response = await fetch(`${getAuthBaseUrl()}/switch-account`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetUserId }),
      credentials: "include",
    });

    const data = (await response.json().catch(() => ({}))) as AuthResponse & {
      accessToken?: string;
      expiresIn?: number;
      message?: string;
    };
    if (!response.ok || !data?.success || !data?.user) {
      endAccountSwitch();
      throw new Error(data?.message || "Không thể chuyển sang tài khoản này");
    }
    // Keep account-switch lock active until full page reload commits the new session cleanly.
    return data.user as User;
  } catch (err) {
    endAccountSwitch();
    throw err;
  }
};

export const removeSavedAccount = async (
  targetUserId: string
): Promise<void> => {
  const response = await apiFetch(`${getAuthBaseUrl()}/remove-account`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ targetUserId }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data?.message || "Không thể gỡ tài khoản");
  }
};

export interface ForgotPasswordResponse {
  success: boolean;
  maskedEmail?: string;
  expiresInMinutes?: number;
  message: string;
  devResetCode?: string;
}

export const requestPasswordResetApi = async (
  identifier: string
): Promise<ForgotPasswordResponse> => {
  const response = await fetch(`${getAuthBaseUrl()}/forgot-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier: identifier.trim() }),
    credentials: "include",
  });
  const data = (await response.json().catch(() => ({}))) as ForgotPasswordResponse;
  if (!response.ok || !data?.success) {
    throw new Error(
      data?.message || "Không thể gửi yêu cầu đặt lại mật khẩu lúc này"
    );
  }
  return data;
};

export const resetPasswordWithCodeApi = async (payload: {
  identifier: string;
  code: string;
  newPassword: string;
}): Promise<{ success: boolean; message: string }> => {
  const response = await fetch(`${getAuthBaseUrl()}/reset-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      identifier: payload.identifier.trim(),
      code: payload.code.trim(),
      newPassword: payload.newPassword,
    }),
    credentials: "include",
  });
  const data = (await response.json().catch(() => ({}))) as {
    success?: boolean;
    message?: string;
  };
  if (!response.ok || !data?.success) {
    throw new Error(data?.message || "Không thể đặt lại mật khẩu");
  }
  return {
    success: true,
    message: data.message || "Đặt lại mật khẩu thành công!",
  };
};

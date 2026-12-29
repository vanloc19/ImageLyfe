"use client";

import React, { createContext, useRef, useState } from "react";
import { clearUploads } from '@/upload/engine';
import { logout } from "@/services/AuthService";
import { socketService } from "@/libs/SocketClient";
import { resetInbox } from '@/store/inbox';
import { store } from '@/store';
import { resetMessagesState } from '@/store/messengerSlice';
import { clearAllSWR } from "@/utils/fastCache";

// Tạo type cho context
export type LogoutContextType = {
  isLoggingOut: boolean;
  logoutError: string | null;
  handleLogout: (redirectPath?: string) => Promise<void>;
  clearLogoutError: () => void;
};

// Tạo context với giá trị mặc định
export const LogoutContext = createContext<LogoutContextType | undefined>(
  undefined
);

// Props cho Provider
type LogoutProviderProps = {
  children: React.ReactNode;
};

// Provider component
export const LogoutProvider: React.FC<LogoutProviderProps> = ({ children }) => {
  const loggingOut = useRef(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  // Hàm xử lý đăng xuất
  const handleLogout = async (redirectPath: string = "/accounts/login") => {
    if (loggingOut.current) return;
    loggingOut.current = true;
    setIsLoggingOut(true);
    setLogoutError(null);

    // Revoke in the background; local logout must not wait for the network.
    const purge = clearUploads().catch(() => undefined);
    void logout().catch(() => {
      setLogoutError("Đã đăng xuất trên thiết bị này; chưa thể thu hồi phiên máy chủ.");
    });
    socketService.disconnect();
    resetInbox();
    store.dispatch(resetMessagesState());
    clearAllSWR();
    await purge;
    // Discard the authenticated router cache and avoid adding a history entry.
    window.location.replace(redirectPath);
  };

  // Hàm xóa thông báo lỗi
  const clearLogoutError = () => {
    setLogoutError(null);
  };

  // Giá trị được chia sẻ qua context
  const value: LogoutContextType = {
    isLoggingOut,
    logoutError,
    handleLogout,
    clearLogoutError,
  };

  return (
    <LogoutContext.Provider value={value}>{children}</LogoutContext.Provider>
  );
};

export default LogoutContext;

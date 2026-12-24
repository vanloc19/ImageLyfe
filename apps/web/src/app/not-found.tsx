import Link from "next/link";
import { AppConfig } from "@/utils/AppConfig";

export default function NotFoundPage() {
  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
        textAlign: "center",
        gap: "12px",
      }}
    >
      <h1 style={{ fontSize: "var(--ig-text-profile-size)", fontWeight: 700, margin: 0 }}>
        Rất tiếc, trang này không khả dụng.
      </h1>
      <p
        style={{
          fontSize: "var(--ig-text-body-size)",
          color: "var(--ig-secondary-text)",
          maxWidth: "420px",
          margin: 0,
        }}
      >
        Liên kết bạn truy cập có thể đã bị hỏng hoặc trang đã bị xóa khỏi{" "}
        {AppConfig.name}.
      </p>
      <Link
        href="/"
        style={{
          marginTop: "8px",
          color: "var(--ig-link-text)",
          fontSize: "var(--ig-text-body-size)",
          fontWeight: 600,
          textDecoration: "none",
        }}
      >
        Quay lại trang chủ
      </Link>
    </div>
  );
}

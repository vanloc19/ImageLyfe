"use client";

export default function MainErrorPage(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  void props.error;

  return (
    <div
      style={{
        minHeight: "60vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
        textAlign: "center",
        gap: "12px",
      }}
    >
      <h2 style={{ fontSize: "var(--ig-text-title-size)", fontWeight: 600, margin: 0 }}>
        Đã xảy ra lỗi khi tải trang.
      </h2>
      <p
        style={{
          fontSize: "var(--ig-text-body-size)",
          color: "var(--ig-secondary-text)",
          margin: 0,
        }}
      >
        Vui lòng tải lại để tiếp tục.
      </p>
      <button
        type="button"
        onClick={props.reset}
        style={{
          marginTop: "8px",
          padding: "8px 18px",
          borderRadius: "8px",
          border: "none",
          background: "var(--ig-primary-button)",
          color: "#ffffff",
          fontSize: "var(--ig-text-body-size)",
          fontWeight: 600,
          cursor: "pointer",
        }}
      >
        Tải lại
      </button>
    </div>
  );
}

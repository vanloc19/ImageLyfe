"use client";

import NextError from "next/error";
import { AppConfig } from "@/utils/AppConfig";

export default function GlobalError(props: {
  error: Error & { digest?: string };
}) {
  void props.error;

  return (
    <html lang={AppConfig.locale}>
      <body>
        <NextError statusCode={0} />
      </body>
    </html>
  );
}

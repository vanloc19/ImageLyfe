import { cookies } from "next/headers";

/**
 * Server-side session hint used to choose between the interactive app shell and
 * the indexable SSR view on public routes. Mirrors the cookie check in layout.tsx.
 */
export async function hasServerAuthSession(): Promise<boolean> {
  const cookieStore = await cookies();
  if (cookieStore.get("ig_signed_out")?.value === "1") return false;
  return Boolean(
    cookieStore.get("ig_rt")?.value ||
      cookieStore.get("token")?.value ||
      cookieStore.get("ig_session_hint")?.value,
  );
}

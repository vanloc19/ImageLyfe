import { cookies } from "next/headers";
import AppProviders from "@/contexts/AppProviders";
import AppTemplate from "@/templates/AppTemplate";

export default async function MainLayout(props: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const initialHasSession = Boolean(
    cookieStore.get("ig_rt")?.value ||
      cookieStore.get("token")?.value ||
      cookieStore.get("ig_session_hint")?.value,
  );

  return (
    <AppProviders>
      <AppTemplate initialHasSession={initialHasSession}>
        {props.children}
      </AppTemplate>
    </AppProviders>
  );
}

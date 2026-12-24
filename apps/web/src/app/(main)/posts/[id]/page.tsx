import { permanentRedirect } from "next/navigation";

export default async function PluralPostRedirectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  permanentRedirect(`/post/${encodeURIComponent(id)}`);
}

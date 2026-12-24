import { permanentRedirect } from "next/navigation";

export default function AccountsPage() {
  permanentRedirect("/accounts/login");
}

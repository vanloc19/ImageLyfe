import { StandaloneTemplate } from "@/templates/StandaloneTemplate";

export default function StandaloneLayout(props: {
  children: React.ReactNode;
}) {
  return <StandaloneTemplate>{props.children}</StandaloneTemplate>;
}

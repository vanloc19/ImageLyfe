import Footer from "@/components/common/Footer";
import styles from "./StandaloneTemplate.module.scss";

type StandaloneTemplateProps = {
  children: React.ReactNode;
};

/**
 * Lightweight page template for standalone authentication and legal/info routes.
 */
export function StandaloneTemplate(props: StandaloneTemplateProps) {
  return (
    <div className={styles.container}>
      {props.children}
      <Footer type="login" />
    </div>
  );
}

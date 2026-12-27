import Link from "next/link";
import { ArrowDown, Heart, MessageCircle, Send } from "lucide-react";
import AboutShell from "./AboutShell";
import AboutLoopVideo from "./AboutLoopVideo";
import type { AboutSubpageConfig } from "./aboutSubpages";
import type { PublicFeedPreviewItem } from "@/libs/PostSeo";
import { SITE_NAME } from "@/libs/Seo";
import styles from "./AboutPage.module.scss";

interface AboutSubpageViewProps {
  config: AboutSubpageConfig;
  mediaItems: PublicFeedPreviewItem[];
}

export default function AboutSubpageView({
  config,
  mediaItems,
}: AboutSubpageViewProps) {
  const usableMedia = mediaItems.filter((item) => {
    const thumb = String(item.thumbnailUrl || "").trim();
    if (!thumb || !/^https?:\/\//i.test(thumb)) return false;
    if (/hiring|tuyển dụng/i.test(item.caption || "")) return false;
    return true;
  });

  const pickMedia = (offset: number) => {
    if (usableMedia.length === 0) return null;
    return usableMedia[offset % usableMedia.length];
  };

  const heroMedia = pickMedia(config.heroImageOffset);

  return (
    <AboutShell headerVariant="overlay">
      {/* 50/50 Full-Bleed Split Hero matching about.instagram.com sub-pages */}
      <section className={styles.subpageHero}>
        <div className={styles.subpageHeroLeft}>
          <div>
            <span className={styles.subpageHeroEyebrow}>{config.eyebrow}</span>
            <h1 className={styles.subpageHeroTitle}>{config.heroLeft}</h1>
          </div>
          <a
            href="#subpage-content"
            className={styles.subpageHeroArrow}
            aria-label="Cuộn xuống nội dung"
          >
            <ArrowDown size={42} strokeWidth={1.6} />
          </a>
        </div>

        <div className={styles.subpageHeroRight}>
          {heroMedia?.videoUrl ? (
            <AboutLoopVideo
              src={heroMedia.videoUrl}
              poster={heroMedia.thumbnailUrl}
              alt={heroMedia.caption || `${config.heroLeft} ${config.heroRight}`}
              className={styles.subpageHeroImg}
            />
          ) : heroMedia ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={heroMedia.thumbnailUrl}
              alt={heroMedia.caption || `${config.heroLeft} ${config.heroRight}`}
              className={styles.subpageHeroImg}
              loading="eager"
              decoding="sync"
            />
          ) : null}
          <div className={styles.subpageHeroScrim} aria-hidden="true" />
          <p className={styles.subpageHeroRightText}>{config.heroRight}</p>
        </div>
      </section>

      {/* Breadcrumb */}
      <nav
        id="subpage-content"
        className={styles.breadcrumbSub}
        aria-label="Đường dẫn"
      >
        {config.breadcrumb.map((item, idx) => (
          <span key={item.path} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            {idx > 0 && <span aria-hidden="true">/</span>}
            {idx === config.breadcrumb.length - 1 ? (
              <span>{item.name}</span>
            ) : (
              <Link href={item.path}>{item.name}</Link>
            )}
          </span>
        ))}
      </nav>

      {/* Editorial Statement */}
      <section className={styles.statementBand}>
        <h2>{config.statementTitle}</h2>
        <p>{config.statementBody}</p>
      </section>

      {/* Optional Pillar Cards */}
      {config.pillarCards && config.pillarCards.length > 0 && (
        <section className={styles.subpagePillarGrid}>
          {config.pillarCards.map((card) => (
            <article key={card.title} className={styles.subpagePillarCard}>
              <span className={styles.tagBadge}>{card.tag}</span>
              <h3>{card.title}</h3>
              <p>{card.description}</p>
            </article>
          ))}
        </section>
      )}

      {/* Alternating Split Editorial Blocks */}
      {config.splitBlocks.map((block, idx) => {
        const media = pickMedia(config.heroImageOffset + idx + 1);
        const isReverse = idx % 2 === 1;
        const kind = block.mediaKind || (idx % 2 === 0 ? "portrait" : "square");

        const mediaNode = (
          <div
            className={
              kind === "square"
                ? styles.safetyMediaWrap
                : kind === "landscape"
                ? styles.landscapeMediaFrame
                : styles.mediaStack
            }
          >
            {block.showHeartBadge && (
              <div className={styles.heartNotificationBadge} aria-hidden="true">
                <Heart size={20} fill="#ffffff" stroke="#ffffff" />
                <span>1</span>
              </div>
            )}
            <div
              className={
                kind === "square"
                  ? styles.squareMediaFrame
                  : kind === "landscape"
                  ? ""
                  : styles.portraitMediaFrame
              }
              style={kind === "landscape" ? { width: "100%", height: "100%" } : undefined}
            >
              {kind === "portrait" && (
                <span className={styles.portraitTopAccent} aria-hidden="true" />
              )}
              {media?.videoUrl ? (
                <AboutLoopVideo
                  src={media.videoUrl}
                  poster={media.thumbnailUrl}
                  alt={media.caption || block.heading}
                  className={styles.mediaImg}
                />
              ) : media ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={media.thumbnailUrl}
                  alt={media.caption || block.heading}
                  className={styles.mediaImg}
                  loading="eager"
                  decoding="sync"
                />
              ) : (
                <div className={styles.mediaPlaceholder} />
              )}
            </div>
            {block.showActionsRow && (
              <div className={styles.actionRow} aria-hidden="true">
                <Heart size={30} className={styles.heartFilled} strokeWidth={1.7} />
                <MessageCircle size={30} strokeWidth={1.7} />
                <Send size={28} strokeWidth={1.7} />
              </div>
            )}
          </div>
        );

        const textNode = (
          <div className={styles.splitText}>
            <h2>{block.heading}</h2>
            <p>{block.body}</p>
            {block.linkLabel && block.linkHref && (
              <Link href={block.linkHref} className={styles.inlineArrowLink}>
                {block.linkLabel}
              </Link>
            )}
          </div>
        );

        return (
          <section
            key={block.heading}
            className={`${styles.splitSection} ${
              isReverse ? styles.splitReverse : ""
            }`}
          >
            {isReverse ? (
              <>
                {mediaNode}
                {textNode}
              </>
            ) : (
              <>
                {textNode}
                {mediaNode}
              </>
            )}
          </section>
        );
      })}

      {/* Solid Black Statement Band */}
      <section className={styles.blackBand}>
        <div className={styles.blackBandInner}>
          <p className={styles.blackBandText} style={{ whiteSpace: "pre-line" }}>
            {config.blackBandText}
          </p>
          <p className={styles.blackBandSub}>{config.blackBandSub}</p>
        </div>
      </section>

      {/* Related Sub-pages */}
      {config.related.length > 0 && (
        <section className={styles.relatedStrip}>
          <h2 className={styles.relatedHeading}>KHÁM PHÁ THÊM</h2>
          <div className={styles.relatedGrid}>
            {config.related.map((rel) => (
              <Link key={rel.href} href={rel.href} className={styles.relatedCard}>
                <div>
                  <span className={styles.tagBadge}>{rel.tag}</span>
                  <h3>{rel.title}</h3>
                  <p>{rel.description}</p>
                </div>
                <span className={styles.inlineArrowLink}>Xem thêm →</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Final CTA */}
      <section className={styles.finalCta}>
        <h2>
          Tạo, chia sẻ và kết nối trên {SITE_NAME}.
          <br />
          Trải nghiệm ngay.
        </h2>
        <div className={styles.finalCtaButtons}>
          <Link href="/accounts/register" className={styles.solidBlackBtn}>
            Đăng ký miễn phí
          </Link>
          <Link href="/accounts/login" className={styles.outlineBtn}>
            Đăng nhập trên Web
          </Link>
        </div>
        <Link href="/about" className={styles.finalSubLink}>
          ← Quay lại trang Giới thiệu
        </Link>
      </section>
    </AboutShell>
  );
}

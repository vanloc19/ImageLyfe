"use client";

import React from "react";
import Link from "next/link";
import styles from "./MentionText.module.scss";

interface MentionTextProps {
  text: string;
  className?: string;
  style?: React.CSSProperties;
  tone?: "default" | "onAccent";
  underlineUrls?: boolean;
}

// Match http(s)://..., www...., or @username (supports letters, numbers, _, and dots like @quynhanh.style)
// Negative lookbehind avoids matching emails like hr@astraler.com as @mentions.
const TOKEN_REGEX =
  /((?:https?:\/\/|www\.)[^\s<>"'`]+)|((?<![\p{L}\p{N}_.-])@[\p{L}\p{N}_](?:[\p{L}\p{N}_.]*[\p{L}\p{N}_])?)/gu;
const FIRST_URL_REGEX = /(?:https?:\/\/|www\.)[^\s<>"'`]+/i;

function trimTrailingPunctuation(raw: string): { core: string; trailing: string } {
  let core = raw;
  let trailing = "";
  while (core.length > 0 && /[.,;:!?)\]}"']$/.test(core)) {
    const last = core[core.length - 1];
    if (last === ")" && (core.match(/\(/g)?.length || 0) >= (core.match(/\)/g)?.length || 0)) {
      break;
    }
    trailing = last + trailing;
    core = core.slice(0, -1);
  }
  return { core, trailing };
}

export function extractFirstUrl(text: string): string | null {
  if (!text) return null;
  const match = FIRST_URL_REGEX.exec(text);
  if (!match?.[0]) return null;
  const { core } = trimTrailingPunctuation(match[0]);
  if (!core) return null;
  return /^https?:\/\//i.test(core) ? core : `https://${core}`;
}

export const MentionText: React.FC<MentionTextProps> = ({
  text,
  className,
  style,
  tone = "default",
  underlineUrls = false,
}) => {
  if (!text) return null;

  const linkClass = tone === "onAccent" ? styles.linkOnAccent : styles.link;
  const urlLinkClass = underlineUrls
    ? `${linkClass} ${styles.linkUnderlined}`
    : linkClass;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;

  TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = TOKEN_REGEX.exec(text)) !== null) {
    const matchIndex = match.index;
    const fullMatch = match[0];
    const urlMatch = match[1];
    const mentionMatch = match[2];

    if (matchIndex > lastIndex) {
      nodes.push(
        <React.Fragment key={`t-${lastIndex}`}>
          {text.slice(lastIndex, matchIndex)}
        </React.Fragment>
      );
    }

    if (urlMatch) {
      const { core, trailing } = trimTrailingPunctuation(urlMatch);
      if (core) {
        const href = /^https?:\/\//i.test(core) ? core : `https://${core}`;
        nodes.push(
          <a
            key={`u-${matchIndex}`}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={urlLinkClass}
            onClick={(e) => e.stopPropagation()}
          >
            {core}
          </a>
        );
      }
      if (trailing) {
        nodes.push(
          <React.Fragment key={`ut-${matchIndex}`}>{trailing}</React.Fragment>
        );
      }
    } else if (mentionMatch) {
      const username = mentionMatch.slice(1);
      nodes.push(
        <Link
          key={`m-${matchIndex}`}
          href={`/${encodeURIComponent(username)}`}
          className={linkClass}
          onClick={(e) => e.stopPropagation()}
        >
          {mentionMatch}
        </Link>
      );
    }

    lastIndex = matchIndex + fullMatch.length;
  }

  if (lastIndex < text.length) {
    nodes.push(
      <React.Fragment key={`e-${lastIndex}`}>
        {text.slice(lastIndex)}
      </React.Fragment>
    );
  }

  return (
    <span className={className} style={style}>
      {nodes}
    </span>
  );
};

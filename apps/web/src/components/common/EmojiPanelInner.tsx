"use client";

import EmojiPicker, { Categories, EmojiStyle, Theme } from "emoji-picker-react";
import emojiData from "emoji-picker-react/data/emojis-vi";
import { Car, Dumbbell, Flag, Lightbulb, PawPrint, Shapes, Smile, Utensils } from "lucide-react";
import { useEffect, useRef } from "react";
import styles from "./EmojiPanel.module.scss";

const categories = [
  { category: Categories.SMILEYS_PEOPLE, name: "Mặt cười và hình người", icon: <Smile size={20} /> },
  { category: Categories.ANIMALS_NATURE, name: "Động vật và thiên nhiên", icon: <PawPrint size={20} /> },
  { category: Categories.FOOD_DRINK, name: "Đồ ăn và đồ uống", icon: <Utensils size={20} /> },
  { category: Categories.ACTIVITIES, name: "Hoạt động", icon: <Dumbbell size={20} /> },
  { category: Categories.TRAVEL_PLACES, name: "Du lịch và địa điểm", icon: <Car size={20} /> },
  { category: Categories.OBJECTS, name: "Đồ vật", icon: <Lightbulb size={20} /> },
  { category: Categories.SYMBOLS, name: "Biểu tượng", icon: <Shapes size={20} /> },
  { category: Categories.FLAGS, name: "Cờ", icon: <Flag size={20} /> },
];

export type EmojiPanelProps = { onSelect: (emoji: string) => void; onClose: () => void };

export default function EmojiPanelInner({ onSelect, onClose }: EmojiPanelProps) {
  const root = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Element;
      // The trigger button toggles the panel itself.
      if (root.current?.contains(target) || target.closest("[data-emoji-trigger]")) return;
      close.current();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close.current();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, []);

  return (
    <div ref={root} className={styles.panel}>
      <EmojiPicker
        onEmojiClick={(data) => onSelect(data.emoji)}
        emojiData={emojiData}
        emojiStyle={EmojiStyle.NATIVE}
        theme={document.documentElement.dataset.theme === "light" ? Theme.LIGHT : Theme.DARK}
        categories={categories}
        width="100%"
        height="min(316px, 42dvh)"
        searchPlaceholder="Tìm kiếm biểu tượng cảm xúc"
        autoFocusSearch={false}
        previewConfig={{ showPreview: false }}
        skinTonesDisabled
        lazyLoadEmojis
      />
    </div>
  );
}

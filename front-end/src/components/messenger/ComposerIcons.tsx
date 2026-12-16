// Source: ImageLyfeweb & mobile reference artwork (Meta owns artwork, not MIT).
export function EmojiIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M16 11.75a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5zM9.75 10a1.75 1.75 0 1 1-3.5 0 1.75 1.75 0 0 1 3.5 0zm-1.083 4.727a1 1 0 0 0-1.334 1.49A6.978 6.978 0 0 0 12 18.002c1.792 0 3.43-.675 4.667-1.783a1 1 0 1 0-1.334-1.49A4.978 4.978 0 0 1 12 16a4.977 4.977 0 0 1-3.333-1.273z" />
      <path d="M12 .5C5.649.5.5 5.649.5 12S5.649 23.5 12 23.5 23.5 18.351 23.5 12 18.351.5 12 .5zM2.5 12a9.5 9.5 0 1 1 19 0 9.5 9.5 0 0 1-19 0z" />
    </svg>
  );
}

export function MicrophoneIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M19 10.5v1a7 7 0 0 1-14 0v-1M12 18.5V22M8.75 22h6.5" />
      <rect x="8.5" y="2.5" width="7" height="12.5" rx="3.5" />
    </svg>
  );
}

// Official ImageLyfemobile gallery photo icon matching 20ceec50 reference
export function PhotoIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2.75" y="3" width="18.5" height="18" rx="4.25" />
      <circle cx="8.25" cy="8.5" r="1.45" fill="currentColor" stroke="none" />
      <path d="M3.1 16.35c2.25-2.6 4.1-3.65 5.65-2.05.95.98 1.55 1.85 2.45 1.85 1.15 0 2.65-3.45 4.8-3.45 1.45 0 3.05 1.35 5.05 3.65" />
    </svg>
  );
}

export function StickerIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M13.1 21.5H7.5a5 5 0 0 1-5-5V7.5a5 5 0 0 1 5-5h9a5 5 0 0 1 5 5v5.6a2.2 2.2 0 0 1-.65 1.55l-6.2 6.2a2.2 2.2 0 0 1-1.55.65Z" />
      <path d="M21.5 12h-4.75a4.75 4.75 0 0 0-4.75 4.75v4.75" />
      <path d="M8.5 13.75c.9 1.15 2.15 1.75 3.5 1.75 1.05 0 1.95-.35 2.75-.95" />
      <circle cx="8.5" cy="9.75" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="15.25" cy="9.75" r="1.15" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function PlusCircleIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9.25" />
      <path d="M12 8.25v7.5M8.25 12h7.5" />
    </svg>
  );
}

// ImageLyfegroup-create users+ outline icon matching dff269b7 reference
export function CreateGroupIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="9.25" cy="8.25" r="3.25" />
      <path d="M3.25 19.25a6 6 0 0 1 12 0" />
      <circle cx="16.75" cy="9.5" r="2.25" />
      <path d="M16.5 14.5a4.5 4.5 0 0 1 4.25 4.75" />
      <path d="M19.5 4.25v3.5M17.75 6h3.5" />
    </svg>
  );
}

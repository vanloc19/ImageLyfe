import { SendHorizontal } from "lucide-react";
import { GoHeart, GoHeartFill } from "react-icons/go";
import styles from "./StoryModal.module.scss";

export default function InputStory({
  message,
  setMessage,
  handleSendMessage,
  handleKeyPress,
  isLiked = false,
  onHeartClick,
  onInputFocus,
  placeholder = "Gửi tin nhắn...",
  sending = false,
}: {
  message: string;
  setMessage: (value: string) => void;
  handleSendMessage: () => void;
  handleKeyPress: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  isLiked?: boolean;
  onHeartClick?: () => void;
  onInputFocus?: () => void;
  placeholder?: string;
  sending?: boolean;
}) {
  return (
    <div className="flex items-center w-full min-w-0 bg-transparent gap-2.5">
      <input
        type="text"
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        onFocus={onInputFocus}
        onKeyDown={handleKeyPress}
        placeholder={placeholder}
        className={`flex-1 min-w-0 w-full bg-black/35 backdrop-blur-md rounded-full px-4 py-2 text-ig-body focus:outline-none border border-white/30 focus:border-white/55 text-[#f8f9f9] placeholder-white/75 ${styles.input}`}
      />
      <button
        type="button"
        onClick={onHeartClick}
        aria-label="Thả tim tin"
        className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-white/10 transition-transform active:scale-90 shrink-0 cursor-pointer"
      >
        {isLiked ? (
          <GoHeartFill className="h-6 w-6 text-[#ff3040] transition-transform scale-110" />
        ) : (
          <GoHeart className="h-6 w-6 text-[#f5f5f5]" />
        )}
      </button>
      <button
        type="button"
        disabled={sending}
        onClick={handleSendMessage}
        aria-label="Gửi tin nhắn"
        className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-white/10 transition-colors shrink-0 cursor-pointer disabled:opacity-50"
      >
        <SendHorizontal
          className={`h-5 w-5 ${
            message.trim() ? "text-[#708dff]" : "text-[#f5f5f5]"
          }`}
        />
      </button>
    </div>
  );
}

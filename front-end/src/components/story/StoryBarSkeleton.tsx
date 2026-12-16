import styles from "./StoryBar.module.scss";

export default function SeketonStory() {
  return (
    <div className={`w-full ${styles.container}`}>
      <div className="px-4 py-3">
        <div className="flex space-x-4 overflow-hidden">
          {[...Array(8)].map((_, index) => (
            <div key={index} className="flex flex-col items-center space-y-1.5">
              <div className="w-[4.5rem] h-[4.5rem] sm:w-16 sm:h-16 ig-skeleton rounded-full" />
              <div className="w-12 h-3 ig-skeleton rounded" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

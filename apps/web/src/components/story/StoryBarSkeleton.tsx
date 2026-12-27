import styles from "./StoryBar.module.scss";

export default function SeketonStory() {
  return (
    <div className={`w-full ${styles.container}`} data-story-skeleton="true" aria-hidden="true">
      <div className={styles.railWrap}>
        <div className="flex space-x-4 overflow-hidden">
          {[...Array(9)].map((_, index) => (
            <div key={index} className="flex flex-col items-center flex-shrink-0">
              <div className="w-[4.5rem] h-[4.5rem] sm:w-[4.125rem] sm:h-[4.125rem] ig-skeleton rounded-full" />
              <div className="mt-1 w-14 h-[0.9375rem] ig-skeleton rounded" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

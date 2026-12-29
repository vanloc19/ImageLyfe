import styles from "./StoryBar.module.scss";

export default function SeketonStory() {
  return (
    <div className={`w-full ${styles.container}`} data-story-skeleton="true" aria-hidden="true">
      <div className={styles.railWrap}>
        <div className="flex space-x-3 sm:space-x-4 overflow-hidden">
          {[...Array(9)].map((_, index) => (
            <div key={index} className="flex flex-col items-center flex-shrink-0">
              <div className="w-[82px] h-[82px] sm:w-[4.125rem] sm:h-[4.125rem] ig-skeleton rounded-full" />
              <div className="mt-1.5 sm:mt-1 w-[68px] sm:w-14 h-[15px] ig-skeleton rounded" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

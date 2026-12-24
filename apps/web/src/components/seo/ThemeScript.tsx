import { THEME_STORAGE_KEY } from "@/libs/Theme";

/**
 * Synchronous pre-hydration script that resolves theme preference before first paint
 * so Light/Dark/System theme applies with zero FOUC.
 */
export default function ThemeScript() {
  const code = `(function(){try{var k=${JSON.stringify(
    THEME_STORAGE_KEY
  )};var p=localStorage.getItem(k);if(p!=="light"&&p!=="dark"&&p!=="system"){p="system";}var t=p==="system"?(window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):p;var r=document.documentElement;r.dataset.theme=t;r.dataset.themePreference=p;r.style.colorScheme=t;var ua=navigator.userAgent||"";var isIOS=/iPad|iPhone|iPod/.test(ua)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);if(isIOS){r.classList.add("ios");}var isStandalone=(window.matchMedia&&window.matchMedia("(display-mode: standalone)").matches)||Boolean(navigator.standalone);if(isStandalone){r.classList.add("pwa-standalone");}}catch(e){}})();`;

  return <script dangerouslySetInnerHTML={{ __html: code }} />;
}

import { languageStorageKey } from './ui-language';

/* A reader who chose English gets Georgian HTML from the server on every page without an
   address of its own in English. The text used to show for a moment and then swap. This runs
   in the document head, before the first paint: for that reader only, the page waits for the
   English text and then fades in. The path checks mirror routeLocale(). */
export const languagePending = 'languagePending';
export const languageReady = 'languageReady';

export const languageScript = `(function(){try{var p=location.pathname;if(p==='/'||p==='/business'||p==='/en'||p.indexOf('/en/')===0)return;if(localStorage.getItem(${JSON.stringify(languageStorageKey)})==='en')document.documentElement.dataset.${languagePending}='';}catch(e){}})();`;

/** The English text is on the page: show it. */
export function showLanguage(root: HTMLElement) {
  if (!(languagePending in root.dataset)) return;
  delete root.dataset[languagePending];
  root.dataset[languageReady] = '';
}

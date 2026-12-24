'use client';

import {
  createContext,
  useContext,
  useEffect,
  useState,
  startTransition,
  useMemo,
  type ReactNode,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { languageUrl, routeLocale } from '@/lib/locale-path';
import { flushSync } from 'react-dom';
import { languageStorageKey as storageKey, translateUi, type UiLanguage } from '@/lib/ui-language';
import { showLanguage } from '@/lib/language-boot';
import { englishLandingLink, shortLandingLink } from '@/lib/ui-landings';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const LanguageContext = createContext({
  locale: 'ka' as UiLanguage,
  setLocale: (_locale: UiLanguage) => {},
  localHref: (path: string) => path,
});

/** Supported routes determine the first render; other pages retain the saved UI preference.
 * Merely visiting /en never writes a preference to localStorage. */
export function UiLanguageProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const fixedLocale = routeLocale(pathname);
  const [preference, setLanguage] = useState<UiLanguage>('ka');
  const [preferenceRead, setPreferenceRead] = useState(false);
  const locale = fixedLocale ?? preference;
  useEffect(() => {
    const read = () => {
      let saved: UiLanguage = 'ka';
      try {
        saved = localStorage.getItem(storageKey) === 'en' ? 'en' : 'ka';
      } catch {
        /* Storage is optional. */
      }
      // A transition: parts of the page still waiting to hydrate finish in Georgian first,
      // the language their HTML came in.
      startTransition(() => {
        setLanguage(saved);
        setPreferenceRead(true);
      });
    };
    read();
    const sync = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) read();
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  useEffect(() => {
    if (preferenceRead) showLanguage(document.documentElement);
  }, [preferenceRead]);
  const value = useMemo(
    () => ({
      locale,
      localHref: (path: string) =>
        routeLocale(pathname) === 'en'
          ? (languageUrl(path, 'en') ?? path)
          : path,
      setLocale(next: UiLanguage) {
        try {
          localStorage.setItem(storageKey, next);
        } catch {
          /* Still works for this visit. */
        }
        const target = languageUrl(
          pathname + window.location.search + window.location.hash,
          next,
        );
        if (target) {
          setLanguage(next);
          router.push(target);
          return;
        }
        // The same page in the other language: one text fades into the other.
        if (document.startViewTransition)
          document.startViewTransition(() => flushSync(() => setLanguage(next)));
        else setLanguage(next);
      },
    }),
    [locale, pathname, router],
  );
  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useUi() {
  const value = useContext(LanguageContext);
  return useMemo(
    () => ({
      ...value,
      ui: (text: string, values?: readonly (string | number)[]) =>
        translateUi(text, value.locale, values),
    }),
    [value],
  );
}

/** Lets server-rendered pages opt individual interface labels into the preference. */
export function UiText({
  children,
  values,
  english,
}: {
  children: string;
  values?: readonly (string | number)[];
  /** Page-specific editorial copy; ordinary UI labels use the shared dictionary. */
  english?: string;
}) {
  const { ui, locale } = useUi();
  return locale === 'en' && english !== undefined ? english : ui(children, values);
}

export function UiLandingLinkLabel({
  path,
  label,
}: {
  path: string;
  label: string;
}) {
  const { locale } = useUi();
  return locale === 'en' ? englishLandingLink(path, label) : label;
}

/** Only the city, field or profession, for a list whose heading says the rest. */
export function UiLandingShortLabel({
  path,
  label,
}: {
  path: string;
  label: string;
}) {
  const { locale } = useUi();
  return shortLandingLink(path, label, locale);
}

export function LanguageToggle() {
  const { locale, setLocale } = useUi();
  return (
    <Select
      value={locale}
      onValueChange={(next) => {
        if (next === 'ka' || next === 'en') setLocale(next);
      }}
    >
      <SelectTrigger
        className="ds-btn ds-btn--secondary site-language"
        aria-label={locale === 'ka' ? 'ენის არჩევა' : 'Choose language'}
      >
        <SelectValue>
          <span className="language-flag" aria-hidden="true">
            {locale === 'ka' ? '🇬🇪' : '🇬🇧'}
          </span>{' '}
          {locale === 'ka' ? 'GE' : 'EN'}
        </SelectValue>
      </SelectTrigger>
      <SelectContent
        className="ds-select-menu p-1"
        align="end"
        alignItemWithTrigger={false}
        sideOffset={6}
      >
        <SelectItem
          value="ka"
          className="min-h-11"
          lang="ka"
          aria-label="ქართული"
        >
          <span aria-hidden="true">🇬🇪</span> GE
        </SelectItem>
        <SelectItem
          value="en"
          className="min-h-11"
          lang="en"
          aria-label="English"
        >
          <span aria-hidden="true">🇬🇧</span> EN
        </SelectItem>
      </SelectContent>
    </Select>
  );
}

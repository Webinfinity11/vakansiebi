import { notFound } from 'next/navigation';
import { Home, homeMetadata } from '@/app/home-page';
import { englishRouteFilters, englishSearchParams } from '@/lib/locale-path';

type Props = {
  params: Promise<{ segments: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};
async function boardProps(props: Props) {
  const pathname = '/en/jobs/' + (await props.params).segments.join('/');
  if (!englishRouteFilters(pathname)) notFound();
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await props.searchParams)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined) query.set(key, first);
  }
  return {
    locale: 'en' as const,
    requestPath: pathname + (query.size ? '?' + query : ''),
    searchParams: Promise.resolve(
      Object.fromEntries(englishSearchParams(pathname, query)),
    ),
  };
}
export async function generateMetadata(props: Props) {
  return homeMetadata(await boardProps(props));
}
export default async function EnglishLanding(props: Props) {
  return Home(await boardProps(props));
}

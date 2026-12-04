import { englishPageCopy } from '@/lib/ui-landings';
import type { Metadata } from 'next';
import { metadata as georgianMetadata } from '../../business/page';
import { BusinessPageView } from '../../business/business-page';
import { siteUrl } from '@/lib/seo';
import { languageAlternates } from '@/lib/locale-seo';

export const dynamic = 'force-dynamic';
const { title, description } = englishPageCopy.business;
export const metadata: Metadata = {
  ...georgianMetadata,
  title,
  description,
  alternates: {
    canonical: `${siteUrl}/en/business`,
    languages: languageAlternates('/business'),
  },
  openGraph: {
    ...georgianMetadata.openGraph,
    title,
    description,
    url: `${siteUrl}/en/business`,
    locale: 'en_US',
  },
  twitter: { ...georgianMetadata.twitter, title, description },
};
export default function EnglishBusinessPage() {
  return <BusinessPageView locale="en" />;
}

import type { Metadata } from 'next';
import { languageAlternates } from '@/lib/locale-seo';
import { shareImage, siteUrl } from '@/lib/seo';
import { siteName } from '@/lib/site-brand';
import { BusinessPageView } from './business-page';

export const dynamic = 'force-dynamic';

const title = `ვაკანსიის უფასო განთავსება დამსაქმებლებისთვის – ${siteName}`;
const description =
  'ვაკანსიის უფასო განთავსება JOBX-ზე რეგისტრაციის გარეშე. კომპანიის ანგარიშით მართეთ კანდიდატები, CV ბაზა და გუნდი, შეადარეთ უფასო, სტანდარტული, VIP და SUPER VIP პირობები.';

export const metadata: Metadata = {
  title,
  description,
  alternates: {
    canonical: `${siteUrl}/business`,
    languages: languageAlternates('/business'),
  },
  robots: { index: true, follow: true },
  openGraph: {
    title,
    description,
    url: `${siteUrl}/business`,
    locale: 'ka_GE',
    siteName,
    type: 'website',
    images: [shareImage],
  },
  twitter: {
    card: 'summary_large_image',
    title,
    description,
    images: [shareImage.url],
  },
};

export default function BusinessPage() {
  return <BusinessPageView locale="ka" />;
}

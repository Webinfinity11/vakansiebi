import { ServerSiteFooter } from '../server-site-footer';
import type { Metadata } from 'next';
import { shareImage } from '../../lib/seo';
import { siteName } from '@/lib/site-brand';
import { PublicHeader } from '../public-header';
import { CvBuilder } from './cv-builder';
import { CvGuide } from './cv-guide';
import '../cv.css';

/* Searchers write the word as they say it: "სივის შექმნა", "სივის გაკეთება
   უფასოდ" (GSC, 2026-12: ~900 impressions at position 9 and 1% CTR against
   "CV-ის შექმნა"). The page itself keeps "CV" and "რეზიუმე". */
const title = `სივის შექმნა უფასოდ: CV და რეზიუმე ქართულად – ${siteName}`;
const description =
  'სივის გაკეთება ონლაინ, უფასოდ და რეგისტრაციის გარეშე: აირჩიე CV შაბლონი, შეავსე გამოცდილება და ჩამოტვირთე PDF ქართულად ან ინგლისურად.';
// A page-level openGraph block replaces the layout's, so it names everything it needs.
export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: 'https://jobx.ge/cv' },
  openGraph: {
    title,
    description,
    url: 'https://jobx.ge/cv',
    siteName,
    locale: 'ka_GE',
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

export default function CvPage() {
  return (
    <div className="board-shell cv-shell">
      <PublicHeader />
      <CvBuilder />
      <CvGuide />
      <ServerSiteFooter />
    </div>
  );
}

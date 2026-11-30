import { LegalDocument } from '../legal-document';
import { legalMetadata, termsPage } from '@/lib/legal-pages';

export const metadata = legalMetadata(termsPage);
export default function TermsPage() {
  return <LegalDocument page={termsPage} />;
}

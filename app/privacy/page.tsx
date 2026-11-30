import { LegalDocument } from '../legal-document';
import { legalMetadata, privacyPage } from '@/lib/legal-pages';

export const metadata = legalMetadata(privacyPage);
export default function PrivacyPage() {
  return <LegalDocument page={privacyPage} />;
}

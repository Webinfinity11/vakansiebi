import { ContentPage } from './content-page';
import { LocalText } from './local-text';
import {
  legalContactEmail,
  legalUpdated,
  type LegalPage,
} from '@/lib/legal-pages';

/** Terms and privacy share one layout: numbered sections, the date, the contact address. */
export function LegalDocument({ page }: { page: LegalPage }) {
  return (
    <ContentPage path={page.path} title={page.title} intro={page.intro}>
      <div className="content-prose">
        {page.sections.map((section) => (
          <section className="content-prose-section" key={section.heading.ka}>
            <h2>
              <LocalText {...section.heading} />
            </h2>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph.ka}>
                <LocalText {...paragraph} />
              </p>
            ))}
          </section>
        ))}
      </div>
      <p className="content-contact-note">
        <LocalText ka="კითხვები და მოთხოვნები:" en="Questions and requests:" />{' '}
        <a href={`mailto:${legalContactEmail}`}>{legalContactEmail}</a>
        <br />
        <LocalText {...legalUpdated} />
      </p>
    </ContentPage>
  );
}

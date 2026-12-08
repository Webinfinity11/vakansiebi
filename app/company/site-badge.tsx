'use client';
import { useState } from 'react';

// Spelled out: the full SEO module is too large for this client bundle.
const siteUrl = 'https://jobx.ge';

/* A badge for the employer's own careers page. The link is a plain one, with
   no nofollow: it points readers to the company's vacancies here and is one of
   the few links a job board can honestly earn. */
export function siteBadgeCode(publicPath: string, dark: boolean) {
  const image = `${siteUrl}/badge/jobx-badge${dark ? '-dark' : ''}.png`;
  return `<a href="${siteUrl}${publicPath}" target="_blank" title="ჩვენი ვაკანსიები JOBX-ზე"><img src="${image}" width="220" height="60" alt="ჩვენი ვაკანსიები JOBX-ზე"></a>`;
}

export function SiteBadge({ publicPath }: { publicPath: string }) {
  const [dark, setDark] = useState(false);
  const [copied, setCopied] = useState(false);
  const code = siteBadgeCode(publicPath, dark);
  return (
    <section className="cp-settings cp-site-badge" aria-labelledby="site-badge-title">
      <div className="cp-settings-row">
        <div className="cp-settings-label">
          <h2 id="site-badge-title">ბეჯი თქვენი საიტისთვის</h2>
          <p>
            ჩასვით კარიერის ან „ჩვენ შესახებ“ გვერდზე. დაწკაპუნებით მომხმარებელი
            თქვენს აქტიურ ვაკანსიებს ნახავს JOBX-ზე.
          </p>
        </div>
        <div className="cp-fields">
          <div className={`cp-site-badge-preview${dark ? ' is-dark' : ''}`}>
            <img
              src={`/badge/jobx-badge${dark ? '-dark' : ''}.png`}
              width={220}
              height={60}
              alt="ჩვენი ვაკანსიები JOBX-ზე"
            />
          </div>
          <div className="cp-site-badge-choice" role="group" aria-label="ბეჯის ფერი">
            <button
              type="button"
              className="cp-btn cp-btn--sm cp-btn--ghost"
              aria-pressed={!dark}
              onClick={() => setDark(false)}
            >
              ღია
            </button>
            <button
              type="button"
              className="cp-btn cp-btn--sm cp-btn--ghost"
              aria-pressed={dark}
              onClick={() => setDark(true)}
            >
              მუქი
            </button>
          </div>
          <label>
            HTML კოდი
            <textarea readOnly rows={4} value={code} onFocus={(e) => e.currentTarget.select()} />
          </label>
          <div>
            <button
              type="button"
              className="cp-btn cp-btn--secondary"
              onClick={() =>
                void navigator.clipboard.writeText(code).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                })
              }
            >
              {copied ? 'დაკოპირდა' : 'კოდის კოპირება'}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

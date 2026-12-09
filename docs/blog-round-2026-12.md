# Blog round, December 2026

The posts live in `lib/blog-round-2026-12.ts`. Each stays off the site until its cover exists and its slug is in `blogCoversReady` (`lib/blog.ts`). Research was reviewed on 2026-12-09. Public pages carry no sources, per AGENTS.md.

## anazghaurebadi-stazhireba (paid internships)

- **Why this topic:** Search Console shows about 1,400 impressions for internship queries. The post links to `/?employment=internship`.
- **Legal source:** Labour Code, Article 18 "Internship". It was added by Organic Law No. 7177 of 29 September 2020. Consolidated text: https://matsne.gov.ge/en/document/view/1155567?publication=29
- **What Article 18 says:**
  - **Purpose:** an intern does paid or unpaid work to gain knowledge and experience (para 1).
  - **No substitution:** an intern may not replace an employee, including one whose employment was suspended or ended, and may not be used to avoid an employment contract (para 2).
  - **Duration limits:** unpaid internships last at most 6 months, paid internships at most 1 year. An unpaid internship with the same employer may be done only once (para 3).
  - **Written agreement:** there must be a written agreement that describes the work in detail (para 4).
  - **Minimum standards:** the Code's minimum standards apply to interns, except Chapter VII (maternity and parental leave, Articles 37–40). Working time and rest (Chapter V), leave (Chapter VI) and remuneration (Chapter VIII) therefore apply (para 5).
  - **Public sector excluded:** the article does not apply to public institutions (para 7). Public-sector internships run on a separate government decree, with competitions.
- **Hypothetical example:** the 600 ₾ marketing internship is labelled in the text as not a real vacancy.

## samotivatsio-tserili-nimushi (motivation letter)

- **Type of content:** practical advice. It makes no legal or statistical claims.
- **Sample letter:** the candidate and the vacancy are invented, and the text says so.
- **Not covered:** an interview-questions post would duplicate `gasaubrebistvis-momzadeba`, so this round does not include one.

## Fixes to November posts (2026-12-09)

- **Salary post, method section:** amounts with no stated period are counted as monthly. This matches the SQL in `docs/blog-round-2026-11-30-salaries.sql`.
- **Salary post, pension:** the post now says the 2% pension contribution comes off before tax. The 1,500 gross vs 1,300 take-home example is corrected, labelled as hypothetical, and links to the calculator.
- **Salary post, filter label:** the paid filter is now called „ხელფასი მითითებულია“, as on the site.
- **Driver post:**
  - The C1 example no longer calls small vans C1; most of them are category B.
  - The Article 17 sentences are narrowed to a formal probation period. The same change applies to the remote-work post.
- **Grammar and register:** fixed in the remote, winter-season, fake-vacancy and driver posts.
- **Brand name:** „ჯობიქს“ changed to JOBX in the two guides.
- **Shorter titles:**
  - remote work: „დისტანციური სამუშაო საქართველოში: პოზიციები და საეჭვო შეთავაზებები“
  - winter season: „სეზონური სამუშაო გუდაურსა და ბაკურიანში: პოზიციები და საცხოვრებელი“
  - salaries: „ხელფასები ვაკანსიებში: JOBX-ის მონაცემები, 2026 წლის ნოემბერი“
  
  Slugs are unchanged.

## nakhevar-ganakvetze-samushao-studentebistvis (part-time work for students)

- **Source:** Labour Code, publication 29 (link above).
  - **Art. 24(2):** standard working time is at most 40 hours a week.
  - **Art. 24(8)–(9):**
    - ages 16–18: at most 36 hours a week and 6 hours a day;
    - ages 14–16: at most 24 hours a week and 4 hours a day.
  - **Art. 27(1):** minors' overtime is capped at 2 hours a day and 4 hours a week.
  - **Art. 28(1), 28(3):** night work, 22:00–06:00, is banned for minors.
  - **Art. 10:**
    - a person can sign an employment contract alone from age 16;
    - under 16, a legal representative must consent, and the consent is void if the work harms the child's education or development;
    - gambling, nightclub and hazardous work is banned for minors.
  - **Art. 16:**
    - part-time employees may not be treated less favourably than full-time ones;
    - refusing to move between part-time and full-time work is not grounds for dismissal;
    - the employer must consider requests to transfer.
- **Hypothetical example:** a café pays 7 ₾ an hour for 20 hours a week. The post labels it as not a real vacancy.

## khelfasis-molodini-gasaubrebaze (salary expectations at interview)

- **Type of content:** advice only.
- **Figures:**
  - The 1,500 ₾ gross → 1,176 ₾ take-home figure comes from `lib/salary-calculator.ts`.
  - The other amounts are labelled as hypothetical examples.

/**
 * Builds a 100% editable 16:9 PowerPoint (.pptx) presentation for Georgian HR managers.
 * Opens cleanly in Microsoft PowerPoint, Google Slides, and Apple Keynote.
 *
 * Usage:
 *   npx tsx scripts/build-hr-pptx.ts --desktop
 */
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import {
  invoiceContact,
  premiumDays,
  premiumPriceGEL,
  vipDays,
  vipPriceGEL,
} from '../lib/billing';
import {
  createPptxDeck,
  type PptxElement,
  type PptxParagraph,
  type PptxSlide,
} from '../lib/pptx-writer';

const COLORS = {
  ink: '141E33',
  muted: '5B6880',
  soft: '707E96',
  blue: '1D4ED8',
  navy: '1032A5',
  navyDeep: '0B1C4D',
  sky: '0F74D4',
  emerald: '059669',
  white: 'FFFFFF',
  surface: 'F7F9FD',
  tint: 'EDF2FF',
  border: 'E3E9F4',
  borderTint: 'D5E2FF',
  track: 'E4EAF5',
  slate: '94A3B8',
  blueMid: '3B82F6',
};

function p(
  text: string,
  opts?: {
    size?: number;
    bold?: boolean;
    color?: string;
    align?: 'l' | 'ctr' | 'r';
    spaceAfterPt?: number;
    lineSpacingPct?: number;
  },
): PptxParagraph {
  return {
    align: opts?.align,
    spaceAfterPt: opts?.spaceAfterPt,
    lineSpacingPct: opts?.lineSpacingPct ?? 120,
    runs: [
      {
        text,
        size: opts?.size ?? 14,
        bold: opts?.bold,
        color: opts?.color ?? COLORS.ink,
      },
    ],
  };
}

function contentChrome(
  slideNum: number,
  eyebrow: string,
  title: string,
  subtitle: string,
): PptxElement[] {
  return [
    // Top gradient bar
    {
      kind: 'rect',
      x: 0,
      y: 0,
      w: 1280,
      h: 6,
      gradient: { from: COLORS.navy, to: COLORS.sky, angleDeg: 0 },
    },
    // Eyebrow pill
    {
      kind: 'text',
      x: 68,
      y: 44,
      w: 220,
      h: 28,
      fill: COLORS.tint,
      radius: 50000,
      padX: 12,
      padY: 3,
      valign: 'ctr',
      paragraphs: [p(eyebrow, { size: 10.5, bold: true, color: COLORS.blue })],
    },
    // Title
    {
      kind: 'text',
      x: 68,
      y: 80,
      w: 1144,
      h: 46,
      paragraphs: [p(title, { size: 26, bold: true, color: COLORS.ink, lineSpacingPct: 110 })],
    },
    // Subtitle
    {
      kind: 'text',
      x: 68,
      y: 128,
      w: 1144,
      h: 28,
      paragraphs: [p(subtitle, { size: 13.5, color: COLORS.muted })],
    },
    // Footer divider
    {
      kind: 'rect',
      x: 68,
      y: 660,
      w: 1144,
      h: 1,
      fill: 'E7ECF4',
    },
    // Footer logo (exact 3:1 aspect ratio: 54x18)
    {
      kind: 'image',
      mediaKey: 'logo',
      x: 68,
      y: 672,
      w: 54,
      h: 18,
    },
    // Footer label
    {
      kind: 'text',
      x: 134,
      y: 670,
      w: 420,
      h: 24,
      valign: 'ctr',
      paragraphs: [
        p('•   შეთავაზება HR დეპარტამენტისთვის', { size: 10.5, color: COLORS.soft }),
      ],
    },
    // Page number
    {
      kind: 'text',
      x: 1120,
      y: 670,
      w: 92,
      h: 24,
      valign: 'ctr',
      paragraphs: [
        {
          align: 'r',
          runs: [
            { text: `0${slideNum}`, size: 11, bold: true, color: COLORS.ink },
            { text: ' / 07', size: 11, color: '8C98AD' },
          ],
        },
      ],
    },
  ];
}

function socialChips(
  startX: number,
  y: number,
  dark: boolean,
): PptxElement[] {
  const labels = ['JOBX.ge', 'LinkedIn', 'Facebook', 'Instagram'];
  const widths = [98, 100, 106, 110];
  let x = startX;
  return labels.map((label, idx) => {
    const w = widths[idx];
    const el: PptxElement = {
      kind: 'text',
      x,
      y,
      w,
      h: 30,
      fill: dark ? COLORS.white : COLORS.tint,
      fillAlpha: dark ? 15 : 100,
      borderColor: dark ? COLORS.white : COLORS.borderTint,
      borderAlpha: dark ? 28 : 100,
      borderWidthPt: 1,
      radius: 50000,
      valign: 'ctr',
      paragraphs: [
        p(label, {
          size: 10.5,
          bold: true,
          color: dark ? COLORS.white : COLORS.navy,
          align: 'ctr',
        }),
      ],
    };
    x += w + 10;
    return el;
  });
}

function buildSlides(): PptxSlide[] {
  // ── SLIDE 1: COVER ──
  const slide1: PptxSlide = {
    background: {
      type: 'gradient',
      from: COLORS.navyDeep,
      mid: '163FB2',
      to: COLORS.sky,
      angleDeg: 130,
    },
    elements: [
      // White logo pill
      {
        kind: 'rect',
        x: 72,
        y: 54,
        w: 128,
        h: 48,
        fill: COLORS.white,
        radius: 24000,
      },
      {
        kind: 'image',
        mediaKey: 'logo',
        x: 94,
        y: 64,
        w: 84,
        h: 28,
      },
      // Right tag
      {
        kind: 'text',
        x: 1004,
        y: 60,
        w: 204,
        h: 34,
        fill: COLORS.white,
        fillAlpha: 10,
        borderColor: COLORS.white,
        borderAlpha: 28,
        borderWidthPt: 1,
        radius: 50000,
        valign: 'ctr',
        paragraphs: [
          p('HR შეთავაზება · 2026', {
            size: 11,
            bold: true,
            color: COLORS.white,
            align: 'ctr',
          }),
        ],
      },
      // Social pills
      ...socialChips(72, 186, true),
      // Main headline
      {
        kind: 'text',
        x: 72,
        y: 234,
        w: 1050,
        h: 132,
        paragraphs: [
          p('მეტი მიზნობრივი კანდიდატი', {
            size: 40,
            bold: true,
            color: COLORS.white,
            lineSpacingPct: 110,
          }),
          p('თქვენს ვაკანსიებზე', {
            size: 40,
            bold: true,
            color: COLORS.white,
            lineSpacingPct: 110,
          }),
        ],
      },
      // Lead subtitle
      {
        kind: 'text',
        x: 72,
        y: 378,
        w: 880,
        h: 72,
        paragraphs: [
          {
            lineSpacingPct: 135,
            runs: [
              { text: 'სუპერ VIP-ის ', size: 17, color: 'E8F0FF' },
              {
                text: `${premiumPriceGEL} ₾ სრულად რეკლამას მოხმარდება`,
                size: 17,
                bold: true,
                color: COLORS.white,
              },
              {
                text: ' — ვაკანსია ქვეყნდება JOBX.ge-ზე, LinkedIn-ზე, Facebook-სა და Instagram-ზე.',
                size: 17,
                color: 'E8F0FF',
              },
            ],
          },
        ],
      },
      // Bottom 3 metric cards
      ...[
        ['182,000+', 'თვიური ნახვა JOBX.ge-ზე'],
        ['100% რეკლამაზე', `${premiumPriceGEL} ₾ სრულად თქვენი ვაკანსიის რეკლამაში`],
        ['4 არხი ერთ ფასში', 'JOBX · LinkedIn · Facebook · Instagram'],
      ].flatMap(([big, sub], idx): PptxElement[] => {
        const x = 72 + idx * 384;
        return [
          {
            kind: 'rect',
            x,
            y: 546,
            w: 368,
            h: 106,
            fill: COLORS.white,
            fillAlpha: 12,
            borderColor: COLORS.white,
            borderAlpha: 22,
            borderWidthPt: 1,
            radius: 14000,
          },
          {
            kind: 'text',
            x: x + 22,
            y: 564,
            w: 324,
            h: 74,
            paragraphs: [
              p(big, { size: 19, bold: true, color: COLORS.white, spaceAfterPt: 4 }),
              p(sub, { size: 11.5, color: 'DCE8FF' }),
            ],
          },
        ];
      }),
    ],
  };

  // ── SLIDE 2: METRICS ──
  const kpis = [
    ['182,000+', 'ვაკანსიის ნახვა', 'რეალური თვიური ტრაფიკი', true],
    ['11,400+', 'გამოხმაურება', 'CV, ზარი, ელფოსტა · 30 დღე', false],
    ['12,500+', 'აქტიური ვაკანსია', '2,680+ დამსაქმებელი', false],
    ['425+', 'CV ბაზა', 'პირდაპირი წვდომა HR-ს', false],
  ] as const;

  const slide2: PptxSlide = {
    background: { type: 'solid', color: COLORS.white },
    elements: [
      ...contentChrome(
        2,
        'ბოლო 30 დღის შედეგები',
        'JOBX.ge რეალურ ციფრებში',
        'აქტიური სამუშაოს მაძიებლები მთელი საქართველოდან.',
      ),
      ...kpis.flatMap(([val, label, desc, accent], idx): PptxElement[] => {
        const x = 68 + idx * 290;
        return [
          {
            kind: 'rect',
            x,
            y: 186,
            w: 274,
            h: 176,
            fill: accent ? undefined : COLORS.surface,
            gradient: accent
              ? { from: COLORS.navy, to: COLORS.blue, angleDeg: 145 }
              : undefined,
            borderColor: accent ? COLORS.blue : COLORS.border,
            borderWidthPt: 1,
            radius: 10000,
          },
          {
            kind: 'text',
            x: x + 22,
            y: 210,
            w: 230,
            h: 132,
            paragraphs: [
              p(val, {
                size: 32,
                bold: true,
                color: accent ? COLORS.white : COLORS.blue,
                spaceAfterPt: 8,
              }),
              p(label, {
                size: 13.5,
                bold: true,
                color: accent ? COLORS.white : COLORS.ink,
                spaceAfterPt: 4,
              }),
              p(desc, {
                size: 11.5,
                color: accent ? 'DCE8FF' : COLORS.muted,
              }),
            ],
          },
        ];
      }),
      // Bottom blue insight strip
      {
        kind: 'rect',
        x: 68,
        y: 394,
        w: 1144,
        h: 138,
        fill: COLORS.tint,
        borderColor: COLORS.borderTint,
        borderWidthPt: 1,
        radius: 10000,
      },
      ...[
        ['ზუსტი ძიება', 'ქალაქი, ხელფასი, მეტრო, გრაფიკი და დისტანციური რეჟიმი.'],
        ['სწრაფი CV გაგზავნა', '1-კლიკიანი გამოხმაურება მობილურიდან — მეტი კანდიდატი.'],
        ['ძლიერი მიმართულებები', 'გაყიდვები, ლოჯისტიკა, მომსახურება, მარკეტინგი, ადმინისტრაცია, IT.'],
      ].map(([head, body], idx): PptxElement => ({
        kind: 'text',
        x: 96 + idx * 368,
        y: 418,
        w: 344,
        h: 92,
        paragraphs: [
          p(head, { size: 13.5, bold: true, color: COLORS.navy, spaceAfterPt: 6 }),
          p(body, { size: 12, color: '344460', lineSpacingPct: 130 }),
        ],
      })),
    ],
  };

  // ── SLIDE 3: SUPER VIP 100% AD SPEND + SOCIAL + BAR CHART ──
  const barData = [
    { label: 'ჩვეულებრივი (უფასო)', value: '~10 ნახვა საშ.', pct: 0.05, color: COLORS.slate },
    { label: `VIP (${vipPriceGEL} ₾ / ${vipDays} დღე)`, value: '80–180 ნახვა', pct: 0.34, color: COLORS.blueMid },
    { label: `სუპერ VIP (${premiumPriceGEL} ₾ · 100% რეკლამა)`, value: '210 ნახვა საშ.', pct: 0.62, color: COLORS.blue },
    { label: 'ტოპ სუპერ VIP შედეგები', value: '388–566 ნახვა · 13–23 CV', pct: 1.0, color: COLORS.emerald },
  ];

  const slide3: PptxSlide = {
    background: { type: 'solid', color: COLORS.white },
    elements: [
      ...contentChrome(
        3,
        `სუპერ VIP · ${premiumPriceGEL} ₾`,
        'თანხის 100% რეკლამას მოხმარდება + 3 სოციალური ქსელი',
        'იხდით მხოლოდ რეკლამის ბიუჯეტს — პლატფორმა და გავრცელება დამატებით ღირებულებად გრჩებათ.',
      ),
      // Left dark blue card
      {
        kind: 'rect',
        x: 68,
        y: 180,
        w: 584,
        h: 438,
        gradient: { from: '0D2563', to: COLORS.blue, angleDeg: 145 },
        radius: 6000,
      },
      {
        kind: 'text',
        x: 96,
        y: 204,
        w: 224,
        h: 28,
        fill: COLORS.white,
        fillAlpha: 16,
        radius: 50000,
        valign: 'ctr',
        paragraphs: [
          p('100% სარეკლამო ბიუჯეტი', { size: 10.5, bold: true, color: COLORS.white, align: 'ctr' }),
        ],
      },
      {
        kind: 'text',
        x: 96,
        y: 244,
        w: 528,
        h: 42,
        paragraphs: [
          p(`რას იღებთ ${premiumPriceGEL} ₾ სუპერ VIP-ში`, {
            size: 21,
            bold: true,
            color: COLORS.white,
          }),
        ],
      },
      {
        kind: 'text',
        x: 96,
        y: 298,
        w: 528,
        h: 240,
        paragraphs: [
          {
            spaceAfterPt: 11,
            lineSpacingPct: 128,
            runs: [
              { text: '✓  ', size: 13, bold: true, color: '93C5FD' },
              { text: `${premiumPriceGEL} ₾ სრულად რეკლამაზე`, size: 12.5, bold: true, color: COLORS.white },
              { text: ' — მთლიანად იხარჯება თქვენი ვაკანსიის მიზნობრივ რეკლამაში', size: 12.5, color: 'E8F0FF' },
            ],
          },
          {
            spaceAfterPt: 11,
            lineSpacingPct: 128,
            runs: [
              { text: '✓  ', size: 13, bold: true, color: '93C5FD' },
              { text: 'LinkedIn, Facebook და Instagram', size: 12.5, bold: true, color: COLORS.white },
              { text: ' — ვაკანსია იტვირთება სამივე არხზეც', size: 12.5, color: 'E8F0FF' },
            ],
          },
          {
            spaceAfterPt: 11,
            lineSpacingPct: 128,
            runs: [
              { text: '✓  ', size: 13, bold: true, color: '93C5FD' },
              { text: 'საიტის თავში ფიქსაცია', size: 12.5, bold: true, color: COLORS.white },
              { text: ` — ${premiumDays} დღით მთავარ გვერდსა და ძიებაში`, size: 12.5, color: 'E8F0FF' },
            ],
          },
          {
            spaceAfterPt: 6,
            lineSpacingPct: 128,
            runs: [
              { text: '✓  ', size: 13, bold: true, color: '93C5FD' },
              { text: 'HR კაბინეტი და CV ბაზა', size: 12.5, bold: true, color: COLORS.white },
              { text: ' — დამატებითი გადასახადის გარეშე', size: 12.5, color: 'E8F0FF' },
            ],
          },
        ],
      },
      ...socialChips(96, 560, true),

      // Right chart card
      {
        kind: 'rect',
        x: 676,
        y: 180,
        w: 536,
        h: 438,
        fill: COLORS.surface,
        borderColor: COLORS.border,
        borderWidthPt: 1,
        radius: 6000,
      },
      {
        kind: 'text',
        x: 704,
        y: 204,
        w: 480,
        h: 54,
        paragraphs: [
          p('რეალური შედეგი 1 ვაკანსიაზე', { size: 17, bold: true, color: COLORS.ink, spaceAfterPt: 3 }),
          p('JOBX.ge-ს 30-დღიანი ფაქტობრივი მონაცემები', { size: 11.5, color: COLORS.muted }),
        ],
      },
      ...barData.flatMap((b, idx): PptxElement[] => {
        const y = 278 + idx * 66;
        const trackW = 480;
        const fillW = Math.max(20, Math.round(trackW * b.pct));
        return [
          {
            kind: 'text',
            x: 704,
            y,
            w: 270,
            h: 22,
            paragraphs: [p(b.label, { size: 11.5, bold: true, color: COLORS.ink })],
          },
          {
            kind: 'text',
            x: 974,
            y,
            w: 210,
            h: 22,
            paragraphs: [p(b.value, { size: 11.5, bold: true, color: COLORS.blue, align: 'r' })],
          },
          {
            kind: 'rect',
            x: 704,
            y: y + 28,
            w: trackW,
            h: 12,
            fill: COLORS.track,
            radius: 50000,
          },
          {
            kind: 'rect',
            x: 704,
            y: y + 28,
            w: fillW,
            h: 12,
            fill: b.color,
            radius: 50000,
          },
        ];
      }),
      {
        kind: 'rect',
        x: 704,
        y: 544,
        w: 480,
        h: 1,
        fill: 'E1E7F2',
      },
      {
        kind: 'text',
        x: 704,
        y: 554,
        w: 480,
        h: 48,
        paragraphs: [
          p(
            '* ბოლო 30 დღის ფაქტობრივი შედარება JOBX.ge-ზე (საშ. 9.9 vs 210.4 ნახვა). შედეგი დამოკიდებულია პოზიციასა და ქალაქზე.',
            { size: 10, color: COLORS.soft, lineSpacingPct: 128 },
          ),
        ],
      },
    ],
  };

  // ── SLIDE 4: HR WORKSPACE (2x3 grid) ──
  const features = [
    ['01', 'კანდიდატების სია', 'შემოსული CV-ები, სტატუსები და შიდა შენიშვნები ერთ კაბინეტში.'],
    ['02', 'წვდომა CV ბაზაზე', 'მოძებნეთ კანდიდატები პროფესიით და თავად მოიწვიეთ გასაუბრებაზე.'],
    ['03', 'წინასწარი კითხვარი', '2–3 საკვანძო კითხვა ავტომატურად ფილტრავს არამიზნობრივ CV-ებს.'],
    ['04', 'მზა შაბლონები', 'სწრაფი პასუხი და გასაუბრების დაგეგმვა ერთი კლიკით.'],
    ['05', 'ბრენდირებული გვერდი', 'ლოგო, ქავერი და ყველა ვაკანსია ერთ ბმულზე (jobx.ge/companies/...).'],
    ['06', 'გუნდი და ანალიტიკა', 'რამდენიმე HR წევრი და ნახვების რეალური სტატისტიკა.'],
  ];

  const slide4: PptxSlide = {
    background: { type: 'solid', color: COLORS.white },
    elements: [
      ...contentChrome(
        4,
        'კომპანიის კაბინეტი',
        'ყველა HR ინსტრუმენტი ერთ სივრცეში',
        'შედის უფასოდ — კანდიდატების სწრაფი შერჩევისთვის.',
      ),
      ...features.flatMap(([num, title, desc], idx): PptxElement[] => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const x = 68 + col * 388;
        const y = 186 + row * 214;
        return [
          {
            kind: 'rect',
            x,
            y,
            w: 368,
            h: 194,
            fill: COLORS.surface,
            borderColor: COLORS.border,
            borderWidthPt: 1,
            radius: 10000,
          },
          {
            kind: 'text',
            x: x + 24,
            y: y + 24,
            w: 40,
            h: 36,
            fill: COLORS.tint,
            radius: 18000,
            valign: 'ctr',
            paragraphs: [p(num, { size: 12, bold: true, color: COLORS.blue, align: 'ctr' })],
          },
          {
            kind: 'text',
            x: x + 24,
            y: y + 74,
            w: 320,
            h: 100,
            paragraphs: [
              p(title, { size: 15, bold: true, color: COLORS.ink, spaceAfterPt: 6 }),
              p(desc, { size: 12, color: COLORS.muted, lineSpacingPct: 132 }),
            ],
          },
        ];
      }),
    ],
  };

  // ── SLIDE 5: PRICING ──
  const slide5: PptxSlide = {
    background: { type: 'solid', color: COLORS.white },
    elements: [
      ...contentChrome(
        5,
        'ტარიფები',
        'მარტივი და გამჭვირვალე ფასები',
        'ოფიციალური ინვოისით გადახდა · ფარული ხარჯების გარეშე.',
      ),
      // Card 1: Standard
      {
        kind: 'rect',
        x: 68,
        y: 182,
        w: 332,
        h: 356,
        fill: 'F8FAFD',
        borderColor: 'DFE6F3',
        borderWidthPt: 1,
        radius: 8000,
      },
      {
        kind: 'text',
        x: 92,
        y: 204,
        w: 180,
        h: 30,
        paragraphs: [p('სტანდარტული', { size: 16, bold: true, color: COLORS.ink })],
      },
      {
        kind: 'text',
        x: 294,
        y: 204,
        w: 84,
        h: 26,
        fill: COLORS.tint,
        radius: 50000,
        valign: 'ctr',
        paragraphs: [p('საბაზისო', { size: 9.5, bold: true, color: COLORS.blue, align: 'ctr' })],
      },
      {
        kind: 'text',
        x: 92,
        y: 244,
        w: 284,
        h: 48,
        paragraphs: [
          {
            runs: [
              { text: 'უფასო ', size: 28, bold: true, color: COLORS.ink },
              { text: '/ ვადამდე', size: 11.5, color: COLORS.muted },
            ],
          },
        ],
      },
      {
        kind: 'text',
        x: 92,
        y: 308,
        w: 284,
        h: 200,
        paragraphs: [
          p('•   განთავსება კატალოგში', { size: 12, color: '36455F', spaceAfterPt: 9 }),
          p('•   რეგისტრაციის გარეშე დამატება', { size: 12, color: '36455F', spaceAfterPt: 9 }),
          p('•   CV-ები ელფოსტაზე', { size: 12, color: '36455F', spaceAfterPt: 9 }),
        ],
      },

      // Card 2: VIP
      {
        kind: 'rect',
        x: 420,
        y: 182,
        w: 368,
        h: 356,
        fill: COLORS.white,
        borderColor: '96B6F9',
        borderWidthPt: 1.5,
        radius: 8000,
      },
      {
        kind: 'text',
        x: 444,
        y: 204,
        w: 180,
        h: 30,
        paragraphs: [p('VIP', { size: 16, bold: true, color: COLORS.ink })],
      },
      {
        kind: 'text',
        x: 664,
        y: 204,
        w: 100,
        h: 26,
        fill: COLORS.tint,
        radius: 50000,
        valign: 'ctr',
        paragraphs: [p('გამოყოფილი', { size: 9.5, bold: true, color: COLORS.blue, align: 'ctr' })],
      },
      {
        kind: 'text',
        x: 444,
        y: 244,
        w: 320,
        h: 48,
        paragraphs: [
          {
            runs: [
              { text: `${vipPriceGEL} ₾ `, size: 28, bold: true, color: COLORS.ink },
              { text: `/ ${vipDays} დღე`, size: 11.5, color: COLORS.muted },
            ],
          },
        ],
      },
      {
        kind: 'text',
        x: 444,
        y: 308,
        w: 320,
        h: 210,
        paragraphs: [
          p('✓   გამოყოფილი ბარათი ძიებაში', { size: 12, color: '36455F', spaceAfterPt: 9 }),
          p('✓   პროგნოზი: 80–180 ნახვა / 1 ვაკ.', { size: 12, color: '36455F', spaceAfterPt: 9 }),
          p('✓   კომპანიის კაბინეტი და CV ბაზა', { size: 12, color: '36455F', spaceAfterPt: 9 }),
          p('✓   წინასწარი კითხვარი', { size: 12, color: '36455F', spaceAfterPt: 9 }),
          p('✓   ოფიციალური ინვოისი', { size: 12, color: '36455F', spaceAfterPt: 6 }),
        ],
      },

      // Card 3: Super VIP (Hero)
      {
        kind: 'rect',
        x: 808,
        y: 182,
        w: 404,
        h: 356,
        gradient: { from: '0D2563', to: COLORS.blue, angleDeg: 150 },
        borderColor: COLORS.blue,
        borderWidthPt: 1.5,
        radius: 8000,
      },
      {
        kind: 'text',
        x: 832,
        y: 204,
        w: 180,
        h: 30,
        paragraphs: [p('სუპერ VIP', { size: 16, bold: true, color: COLORS.white })],
      },
      {
        kind: 'text',
        x: 1054,
        y: 204,
        w: 134,
        h: 26,
        fill: COLORS.white,
        fillAlpha: 20,
        radius: 50000,
        valign: 'ctr',
        paragraphs: [p('100% რეკლამაზე', { size: 9.5, bold: true, color: COLORS.white, align: 'ctr' })],
      },
      {
        kind: 'text',
        x: 832,
        y: 244,
        w: 356,
        h: 48,
        paragraphs: [
          {
            runs: [
              { text: `${premiumPriceGEL} ₾ `, size: 28, bold: true, color: COLORS.white },
              { text: `/ ${premiumDays} დღე`, size: 11.5, color: 'DCE8FF' },
            ],
          },
        ],
      },
      {
        kind: 'text',
        x: 832,
        y: 306,
        w: 356,
        h: 220,
        paragraphs: [
          p(`✓   ${premiumPriceGEL} ₾ სრულად მოხმარდება მიზნობრივ რეკლამას`, {
            size: 12,
            bold: true,
            color: COLORS.white,
            spaceAfterPt: 9,
          }),
          p('✓   ატვირთვა LinkedIn, Facebook და Instagram-ზეც', {
            size: 12,
            bold: true,
            color: COLORS.white,
            spaceAfterPt: 9,
          }),
          p(`✓   ფიქსაცია მთავარი გვერდის თავში (${premiumDays} დღე)`, {
            size: 12,
            color: 'E8F0FF',
            spaceAfterPt: 9,
          }),
          p('✓   საშუალო: 210+ ნახვა (ტოპები 388–566)', {
            size: 12,
            color: 'E8F0FF',
            spaceAfterPt: 9,
          }),
          p('✓   სრული HR კაბინეტი, CV ბაზა და ინვოისი', {
            size: 12,
            color: 'E8F0FF',
            spaceAfterPt: 4,
          }),
        ],
      },

      // Bottom banner
      {
        kind: 'rect',
        x: 68,
        y: 562,
        w: 1144,
        h: 64,
        fill: COLORS.tint,
        borderColor: COLORS.borderTint,
        borderWidthPt: 1,
        radius: 12000,
      },
      {
        kind: 'text',
        x: 92,
        y: 576,
        w: 920,
        h: 36,
        valign: 'ctr',
        paragraphs: [
          {
            runs: [
              { text: 'ბევრი ვაკანსია გაქვთ? ', size: 12, bold: true, color: COLORS.navy },
              {
                text: `სცადეთ 1–2 პოზიციაზე სუპერ VIP (${premiumPriceGEL} ₾) და შემდეგ შეგირჩევთ თვიურ პაკეტს.`,
                size: 12,
                color: COLORS.ink,
              },
            ],
          },
        ],
      },
      {
        kind: 'text',
        x: 1034,
        y: 578,
        w: 156,
        h: 32,
        fill: COLORS.blue,
        radius: 50000,
        valign: 'ctr',
        paragraphs: [p('ინვოისი 1 წუთში', { size: 11, bold: true, color: COLORS.white, align: 'ctr' })],
      },
    ],
  };

  // ── SLIDE 6: 3 STEPS ──
  const steps = [
    ['1', 'არჩევთ პოზიციას', 'გვიგზავნით ვაკანსიას WhatsApp-ში ან ირჩევთ უკვე გამოქვეყნებულს.'],
    ['2', 'იღებთ ინვოისს', '1 წუთში გიგზავნით ოფიციალურ ონლაინ ინვოისს გადასარიცხად.'],
    ['3', 'ვუშვებთ 4 არხზე + რეკლამა', `ვაკანსია ადის JOBX-ის თავში, იტვირთება LinkedIn/FB/IG-ზე და ეშვება ${premiumPriceGEL} ₾ რეკლამა.`],
  ];

  const slide6: PptxSlide = {
    background: { type: 'solid', color: COLORS.white },
    elements: [
      ...contentChrome(
        6,
        'დაწყება 2 წუთში',
        'როგორ ვუშვებთ თქვენს ვაკანსიას',
        'მუშაობს როგორც ახალ, ისე JOBX-ზე უკვე განთავსებულ ვაკანსიაზე.',
      ),
      ...steps.flatMap(([num, title, desc], idx): PptxElement[] => {
        const x = 68 + idx * 388;
        return [
          {
            kind: 'rect',
            x,
            y: 192,
            w: 368,
            h: 222,
            fill: COLORS.surface,
            borderColor: COLORS.border,
            borderWidthPt: 1,
            radius: 10000,
          },
          {
            kind: 'text',
            x: x + 26,
            y: 218,
            w: 42,
            h: 40,
            fill: COLORS.blue,
            radius: 18000,
            valign: 'ctr',
            paragraphs: [p(num, { size: 15, bold: true, color: COLORS.white, align: 'ctr' })],
          },
          {
            kind: 'text',
            x: x + 26,
            y: 274,
            w: 316,
            h: 120,
            paragraphs: [
              p(title, { size: 16, bold: true, color: COLORS.ink, spaceAfterPt: 8 }),
              p(desc, { size: 12.5, color: COLORS.muted, lineSpacingPct: 135 }),
            ],
          },
        ];
      }),
      // Bottom trial box
      {
        kind: 'rect',
        x: 68,
        y: 446,
        w: 1144,
        h: 112,
        fill: COLORS.tint,
        borderColor: 'CDDCFF',
        borderWidthPt: 1,
        radius: 10000,
      },
      {
        kind: 'text',
        x: 96,
        y: 468,
        w: 620,
        h: 72,
        paragraphs: [
          p(`რისკის გარეშე ტესტი — 1 ვაკანსია ${premiumPriceGEL} ₾`, {
            size: 15,
            bold: true,
            color: COLORS.navy,
            spaceAfterPt: 6,
          }),
          p('მთელი თანხა იხარჯება თქვენი ვაკანსიის რეკლამაში. შედეგი ნახეთ და შემდეგ გადაწყვიტეთ.', {
            size: 12.5,
            color: '25344F',
          }),
        ],
      },
      ...socialChips(742, 487, false),
    ],
  };

  // ── SLIDE 7: CONTACT ──
  const slide7: PptxSlide = {
    background: {
      type: 'gradient',
      from: COLORS.navyDeep,
      mid: '163FB2',
      to: COLORS.sky,
      angleDeg: 130,
    },
    elements: [
      {
        kind: 'rect',
        x: 72,
        y: 54,
        w: 128,
        h: 48,
        fill: COLORS.white,
        radius: 24000,
      },
      {
        kind: 'image',
        mediaKey: 'logo',
        x: 94,
        y: 64,
        w: 84,
        h: 28,
      },
      {
        kind: 'text',
        x: 1100,
        y: 60,
        w: 108,
        h: 34,
        fill: COLORS.white,
        fillAlpha: 10,
        borderColor: COLORS.white,
        borderAlpha: 28,
        borderWidthPt: 1,
        radius: 50000,
        valign: 'ctr',
        paragraphs: [p('jobx.ge', { size: 11, bold: true, color: COLORS.white, align: 'ctr' })],
      },
      {
        kind: 'text',
        x: 72,
        y: 238,
        w: 960,
        h: 76,
        paragraphs: [
          p('დავიწყოთ 1 ვაკანსიით?', { size: 42, bold: true, color: COLORS.white }),
        ],
      },
      {
        kind: 'text',
        x: 72,
        y: 326,
        w: 840,
        h: 64,
        paragraphs: [
          p(
            'მოგვწერეთ WhatsApp-ში ან დაგვირეკეთ — ინვოისს და განთავსებას რამდენიმე წუთში მოგიმზადებთ.',
            { size: 17, color: 'E8F0FF', lineSpacingPct: 135 },
          ),
        ],
      },
      ...[
        ['ტელეფონი / WhatsApp', invoiceContact.phone, invoiceContact.telephone],
        ['ელფოსტა', invoiceContact.email, 'ინვოისი 1 წუთში'],
        ['ვებგვერდი', 'jobx.ge/business', 'უფასო HR კაბინეტი'],
      ].flatMap(([k, v, sub], idx): PptxElement[] => {
        const x = 72 + idx * 384;
        return [
          {
            kind: 'rect',
            x,
            y: 520,
            w: 368,
            h: 130,
            fill: COLORS.white,
            fillAlpha: 12,
            borderColor: COLORS.white,
            borderAlpha: 24,
            borderWidthPt: 1,
            radius: 12000,
          },
          {
            kind: 'text',
            x: x + 24,
            y: 540,
            w: 320,
            h: 94,
            paragraphs: [
              p(k, { size: 11, bold: true, color: 'C8DCFF', spaceAfterPt: 6 }),
              p(v, { size: 19, bold: true, color: COLORS.white, spaceAfterPt: 4 }),
              p(sub, { size: 11.5, color: 'DCE8FF' }),
            ],
          },
        ];
      }),
    ],
  };

  return [slide1, slide2, slide3, slide4, slide5, slide6, slide7];
}

async function main() {
  const copyToDesktop = process.argv.includes('--desktop');
  const outDir = resolve(process.cwd(), 'outputs', 'presentations');
  await mkdir(outDir, { recursive: true });

  const logoData = await readFile(resolve(process.cwd(), 'public/brand/jobx.png'));
  const pptx = createPptxDeck(buildSlides(), [
    {
      key: 'logo',
      fileName: 'jobx.png',
      contentType: 'image/png',
      data: logoData,
    },
  ]);

  const fileName = 'JOBX-HR-პრეზენტაცია.pptx';
  const outPath = resolve(outDir, fileName);
  await writeFile(outPath, pptx);

  let desktopFile: string | null = null;
  if (copyToDesktop) {
    const macUserDesktop = process.env.USER
      ? resolve('/Users', process.env.USER, 'Desktop')
      : '';
    const baseDesktop =
      macUserDesktop && existsSync(macUserDesktop)
        ? macUserDesktop
        : resolve(homedir(), 'Desktop');
    desktopFile = resolve(baseDesktop, fileName);
    await copyFile(outPath, desktopFile);
  }

  console.log(
    JSON.stringify(
      {
        outPath,
        desktopFile,
        bytes: pptx.length,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

import { basicPriceGEL, premiumDays, premiumPriceGEL, vipDays, vipPriceGEL } from './billing';
import type { SalesLead } from './sales-leads';
import type { SalesLeadsReport } from './server/sales-leads';
import {
  colLetter,
  createXlsxWorkbook,
  type XlsxCell,
  type XlsxSheet,
  type XlsxStyleId,
} from './xlsx-writer';

const CRM_STATUS_OPTIONS = [
  'ახალი',
  'დავრეკე — არ უპასუხა',
  'მივწერე WhatsApp/მეილი',
  'დაინტერესდა',
  'გავუგზავნე ინვოისი',
  `იყიდა სტანდარტული (${basicPriceGEL}₾)`,
  `იყიდა VIP (${vipPriceGEL}₾)`,
  `იყიდა SUPER VIP (${premiumPriceGEL}₾)`,
  'მოგვიანებით დარეკვა',
  'უარი',
] as const;

const LEAD_COLUMNS: readonly { header: string; width: number }[] = [
  { header: '#', width: 5 },
  { header: 'ქულა', width: 8 },
  { header: 'პრიორიტეტი', width: 14 },
  { header: 'სეგმენტი', width: 22 },
  { header: 'კომპანია', width: 24 },
  { header: 'მთავარი ტელეფონი', width: 16 },
  { header: 'WhatsApp', width: 15 },
  { header: 'მთავარი ელფოსტა', width: 26 },
  { header: 'აქტიური ვაკ.', width: 11 },
  { header: 'სად იხდის ახლა', width: 20 },
  // Current JOBX results (soft green)
  { header: 'ჩვენთან ნახვა (30დ)', width: 13 },
  { header: 'საშ. ნახვა / 1 ვაკ.', width: 13 },
  { header: 'ჩვენთან გამოხმაურება', width: 14 },
  { header: 'ჩვენგან გაგზავნილი CV', width: 14 },
  // Future VIP / Super VIP projection (soft blue)
  { header: 'რეკომენდებული შეთავაზება', width: 32 },
  { header: `პროგნოზი: VIP (${vipPriceGEL}₾) / 1 ვაკ.`, width: 22 },
  { header: `პროგნოზი: SUPER VIP (${premiumPriceGEL}₾) / 1 ვაკ.`, width: 24 },
  { header: 'მოსალოდნელი CV / გამოხმაურება', width: 24 },
  { header: 'ზრდა მიმდინარეზე', width: 18 },
  // Ready sales text + context
  { header: 'მზა ტექსტი ზარისთვის / WhatsApp-ისთვის', width: 54 },
  { header: 'ყველა ტელეფონი', width: 24 },
  { header: 'ყველა ელფოსტა', width: 30 },
  { header: 'ქალაქი / კატეგორია', width: 26 },
  { header: 'JOBX გვერდი', width: 15 },
  { header: 'მაგალითი ვაკანსია', width: 16 },
  // CRM columns (cream editable)
  { header: 'სტატუსი (CRM)', width: 22 },
  { header: 'დაკავშირების თარიღი', width: 16 },
  { header: 'შემდეგი ნაბიჯი', width: 16 },
  { header: 'მენეჯერი', width: 15 },
  { header: 'შენიშვნა', width: 28 },
];

function tierStyle(score: number): XlsxStyleId {
  if (score >= 70) return 3; // green badge
  if (score >= 50) return 4; // amber badge
  return 5; // slate badge
}

function cleanWhatsappChatUrl(mobile: string | undefined): string {
  if (!mobile) return '';
  const digits = mobile.replace(/\D/g, '');
  if (digits.length === 9 && digits.startsWith('5')) return `https://wa.me/995${digits}`;
  if (digits.length === 12 && digits.startsWith('9955')) return `https://wa.me/${digits}`;
  return '';
}

function buildLeadsSheet(name: string, leads: readonly SalesLead[]): XlsxSheet {
  const headerRow: XlsxCell[] = LEAD_COLUMNS.map((c) => ({
    value: c.header,
    style: 1,
  }));

  const rows: XlsxCell[][] = [headerRow];
  const rowHeights: Record<number, number> = { 1: 34 };

  for (let i = 0; i < leads.length; i++) {
    const l = leads[i];
    const rowNum = i + 2;
    rowHeights[rowNum] = 52;

    const badge = tierStyle(l.score);
    const zebra: XlsxStyleId = i % 2 === 1 ? 14 : 0;
    const mobile = l.phones.find((p) => p.startsWith('5'));
    const waUrl = cleanWhatsappChatUrl(mobile);
    const cityCat = [
      l.cities.slice(0, 2).join(', '),
      l.categories.slice(0, 2).join(', '),
    ]
      .filter(Boolean)
      .join(' · ');

    rows.push([
      { value: i + 1, style: 11 },
      { value: l.score, style: badge },
      { value: l.tier, style: badge },
      { value: l.segment, style: zebra },
      { value: l.company, style: 10 },
      { value: l.phones[0] || '', style: 10 },
      waUrl
        ? { value: 'გახსნა WhatsApp', style: 8, hyperlink: waUrl }
        : { value: '', style: zebra },
      { value: l.emails[0] || '', style: zebra },
      { value: l.activeJobs, style: 11 },
      { value: l.paidBoardNames.join(', '), style: zebra },
      // Current JOBX results (soft green)
      { value: l.views30d, style: 7 },
      { value: l.projection.avgViewsPerJob, style: 7 },
      { value: l.actions30d, style: 7 },
      { value: l.sentCvs, style: 7 },
      // Future VIP / Super VIP projection (soft blue)
      { value: l.projection.recommendedOffer, style: 6 },
      { value: l.projection.vipViewsForecast, style: 6 },
      { value: l.projection.superVipViewsForecast, style: 6 },
      { value: l.projection.expectedResponsesForecast, style: 6 },
      { value: l.projection.upliftLabel, style: 6 },
      // Ready sales message + context
      { value: l.projection.outreachMessage, style: zebra },
      { value: l.phones.join(' | '), style: zebra },
      { value: l.emails.join(' | '), style: zebra },
      { value: cityCat, style: zebra },
      l.employerPageUrl
        ? { value: 'კომპანიის გვერდი', style: 8, hyperlink: l.employerPageUrl }
        : { value: '', style: zebra },
      l.sampleJobUrls[0]
        ? { value: 'ნახვა JOBX-ზე', style: 8, hyperlink: l.sampleJobUrls[0] }
        : { value: '', style: zebra },
      // CRM editable columns (cream)
      { value: 'ახალი', style: 9 },
      { value: '', style: 9 },
      { value: '', style: 9 },
      { value: '', style: 9 },
      { value: '', style: 9 },
    ]);
  }

  const statusCol = colLetter(26); // column Z = სტატუსი (CRM)
  const validations =
    leads.length > 0
      ? [
          {
            sqref: `${statusCol}2:${statusCol}${leads.length + 1}`,
            options: CRM_STATUS_OPTIONS,
          },
        ]
      : [];

  return {
    name,
    columns: LEAD_COLUMNS.map((c) => c.width),
    rows,
    freezeTopRow: true,
    autoFilterLastCol: LEAD_COLUMNS.length,
    rowHeights,
    validations,
  };
}

function buildOverviewSheet(
  report: SalesLeadsReport,
  counts: {
    quickSme: number;
    warmAndCv: number;
    hotCall: number;
    hotEmail: number;
    allWithContact: number;
  },
): XlsxSheet {
  const dateStr = report.generatedAt.slice(0, 10);
  const rows: XlsxCell[][] = [
    [
      { value: `JOBX.ge — გაყიდვების სამუშაო ბაზა (${dateStr})`, style: 2 },
      { value: '', style: 2 },
      { value: '', style: 2 },
      { value: '', style: 2 },
    ],
    [],
    [
      { value: '1. ტარიფები და რეალური შედეგები JOBX.ge-ზე', style: 1 },
      { value: 'ფასი / ვადა', style: 1 },
      { value: 'რეალური შედეგი ჩვენს ბაზაში', style: 1 },
      { value: 'ვის შევთავაზოთ', style: 1 },
    ],
    [
      { value: 'ჩვეულებრივი აგრეგირებული ვაკანსია', style: 12 },
      { value: 'უფასო (სიაში ქვემოთ მიდის)', style: 0 },
      { value: 'საშ. 10 ნახვა / 30 დღე (მედიანა: 3 ნახვა)', style: 0 },
      { value: 'მხოლოდ საბაზისო ჩვენება — ეს არის შედარების წერტილი', style: 0 },
    ],
    [
      { value: 'სტანდარტული განთავსება', style: 12 },
      { value: `${basicPriceGEL} ₾ / ${premiumDays} დღე`, style: 13 },
      { value: 'სიაში VIP-ის ქვემოთ, უფასო ვაკანსიებზე მაღლა', style: 0 },
      { value: 'ვისაც VIP ჯერ ძვირი ეჩვენება', style: 0 },
    ],
    [
      { value: 'VIP განთავსება', style: 12 },
      { value: `${vipPriceGEL} ₾ / ${vipDays} დღე`, style: 13 },
      { value: 'პროგნოზი: 80–200 ნახვა და 4–10 გამოხმაურება / 1 ვაკ.', style: 6 },
      { value: 'მცირე კომპანიები (1–2 ვაკანსია), პირველი საცდელი ყიდვა', style: 0 },
    ],
    [
      { value: 'SUPER VIP განთავსება', style: 12 },
      { value: `${premiumPriceGEL} ₾ / ${premiumDays} დღე`, style: 13 },
      {
        value: 'ძიების თავში, პოსტერი, ვიდეო და რეკლამა სოციალურ ქსელებში · რეალური საშუალო: 210 ნახვა · ტოპები: 388–566 ნახვა და 13–23 გამოხმაურება',
        style: 3,
      },
      { value: 'ყველა აქტიური SME (3–15 ვაკ.) და მსხვილი ქსელების პილოტი', style: 0 },
    ],
    [],
    [
      { value: '2. ბაზის ტაბები — რომელი რიგით დავრეკოთ', style: 1 },
      { value: 'კომპანია', style: 1 },
      { value: 'ვინ შედის ამ სიაში', style: 1 },
      { value: 'რეკომენდებული მოქმედება', style: 1 },
    ],
    [
      { value: '1. სწრაფი გაყიდვა SME', style: 3 },
      { value: counts.quickSme, style: 13 },
      { value: '2–15 აქტიური ვაკანსია + პირდაპირი მობილური + ქულა 55+', style: 0 },
      { value: 'დაიწყეთ აქედან! გადაწყვეტილებას იღებენ 1–2 ზარში.', style: 0 },
    ],
    [
      { value: '2. თბილი და CV-გაგზავნილი', style: 3 },
      { value: counts.warmAndCv, style: 13 },
      { value: 'არსებული კლიენტები + თბილი ლიდები + ვისაც უკვე გავუგზავნეთ CV', style: 0 },
      { value: 'უმაღლესი კონვერსია — უკვე გვიცნობენ და ნახეს ჩვენი CV-ები.', style: 0 },
    ],
    [
      { value: '3. ყველა ცხელი ზარი', style: 4 },
      { value: counts.hotCall, style: 13 },
      { value: 'ყველა 50+ ქულიანი კომპანია ტელეფონით (მსხვილი ქსელების ჩათვლით)', style: 0 },
      { value: 'მსხვილებს შესთავაზეთ 2 SUPER VIP სატესტოდ → თვიური პაკეტი.', style: 0 },
    ],
    [
      { value: '4. ელფოსტის ბაზა', style: 5 },
      { value: counts.hotEmail, style: 13 },
      { value: '50+ ქულიანი კომპანიები გადამოწმებული ელფოსტით', style: 0 },
      { value: 'პერსონალიზებული მეილი მათივე JOBX ნახვების სტატისტიკით.', style: 0 },
    ],
    [
      { value: '5. სრული ბაზა', style: 5 },
      { value: counts.allWithContact, style: 13 },
      { value: 'ყველა კომერციული კომპანია კონტაქტით (გამორიცხულია საჯარო და დაბლოკილი)', style: 0 },
      { value: 'მეორე ეტაპის დამუშავებისთვის და ფილტრაციისთვის.', style: 0 },
    ],
    [],
    [
      { value: '3. მზა სკრიპტი და წინააღმდეგობებზე პასუხი', style: 1 },
      { value: 'როდის ვიყენებთ', style: 1 },
      { value: 'რა ვუთხრათ კლიენტს', style: 1 },
      { value: 'მიზანი', style: 1 },
    ],
    [
      { value: 'გახსნა ზარზე (15 წამი)', style: 12 },
      { value: 'პირველი ზარი SME-სთან', style: 0 },
      {
        value:
          '„გამარჯობა, JOBX.ge-დან გიკავშირდებით. ვნახეთ, რომ ახლა X ვაკანსია გაქვთ აქტიური და ჩვენთან უკვე Y ნახვა (და Z CV) დაგიგროვდათ უფასო განთავსებითაც კი. 1 წუთი გექნებათ რომ გითხრათ, როგორ გაგიზარდოთ გამოხმაურება SUPER VIP-ით?“',
        style: 7,
      },
      { value: 'ყურადღების მიპყრობა რეალური ციფრებით', style: 0 },
    ],
    [
      { value: 'წინააღმდეგობა #1: „უკვე გიდევთ ჩვენი ვაკანსიები, რატომ გადავიხადო?“', style: 12 },
      { value: 'თითქმის ყველა ზარზე შეგხვდებათ', style: 0 },
      {
        value:
          '„სწორედ ამიტომ გირეკავთ — ჩვეულებრივი განთავსება სიაში ქვემოთ მიდის (~10 ნახვა). SUPER VIP ძიების თავში დგას (საშ. 210+ ნახვა), გიმზადებთ პოსტერსა და სარეკლამო ვიდეოს, ვარეკლამებთ სოციალურ ქსელებში და გიხსნით CV-ების ბაზას.“',
        style: 6,
      },
      { value: 'განსხვავების ჩვენება (ძიების თავი, პოსტერი, ვიდეო, რეკლამა + 210+ ნახვა)', style: 0 },
    ],
    [
      { value: 'წინააღმდეგობა #2: „jobs.ge / hr.ge-ზე უკვე ვდებთ“', style: 12 },
      { value: 'მრავალ საიტზე განმთავსებლებთან', style: 0 },
      {
        value:
          '„ზუსტად ამიტომ გთავაზობთ — ჩვენთან განთავსება 30 დღით VIP პაკეტით 50 ₾ ღირს, SUPER VIP-ით — 100 ₾, და იმ აუდიტორიას იღებთ, ვინც უკვე JOBX-ზე ეძებს სამსახურს. სცადეთ მხოლოდ 1 ყველაზე რთულ პოზიციაზე და შედეგი თვითონ შეაფასეთ.“',
        style: 6,
      },
      { value: 'რისკის მოხსნა — 1 სატესტო ვაკანსია', style: 0 },
    ],
    [],
    [
      { value: '4. ფერების ახსნა ცხრილებში', style: 1 },
      { value: 'ფერი', style: 1 },
      { value: 'რას ნიშნავს', style: 1 },
      { value: 'როგორ გამოვიყენოთ', style: 1 },
    ],
    [
      { value: 'მიმდინარე შედეგი ჩვენთან', style: 7 },
      { value: 'მწვანე სვეტები (K–N)', style: 7 },
      { value: 'კომპანიის რეალური ნახვები, გამოხმაურებები და CV-ები JOBX-ზე', style: 0 },
      { value: 'ზარზე ციფრების დასახელება — ეს არის ჩვენი მთავარი არგუმენტი', style: 0 },
    ],
    [
      { value: 'მომავალი პროგნოზი (VIP)', style: 6 },
      { value: 'ლურჯი სვეტები (O–S)', style: 6 },
      { value: 'რა შედეგს ვვარაუდობთ VIP და SUPER VIP განთავსებით', style: 0 },
      { value: 'კლიენტს ვაძლევთ რეალისტურ მოლოდინს (არა გაბერილს)', style: 0 },
    ],
    [
      { value: 'სამუშაო CRM ველები', style: 9 },
      { value: 'კრემისფერი სვეტები (Z–AD)', style: 9 },
      { value: 'სტატუსი (ჩამოსაშლელი სია), თარიღი, მენეჯერი, შენიშვნა', style: 0 },
      { value: 'ყოველი ზარის შემდეგ განაახლეთ სტატუსი და შემდეგი ზარის თარიღი', style: 0 },
    ],
  ];

  const rowHeights: Record<number, number> = {
    1: 30,
    3: 26,
    6: 36,
    8: 26,
    15: 26,
    16: 56,
    17: 56,
    18: 56,
    20: 26,
  };

  return {
    name: 'მიმოხილვა და სკრიპტები',
    columns: [34, 24, 62, 42],
    rows,
    freezeTopRow: false,
    rowHeights,
  };
}

export function buildSalesLeadsWorkbook(report: SalesLeadsReport): Buffer {
  const warmAndCv = report.leads.filter(
    (l) =>
      (l.segment === 'არსებული კლიენტი' ||
        l.segment === 'თბილი ლიდი (JOBX)' ||
        l.segment === 'CV გაგზავნილი (JOBX)') &&
      (l.phones.length > 0 || l.emails.length > 0),
  );

  const hotCall = report.leads.filter((l) => l.phones.length > 0 && l.score >= 50);

  const quickSme = hotCall.filter(
    (l) =>
      l.phones.some((p) => p.startsWith('5')) &&
      l.activeJobs >= 2 &&
      l.activeJobs <= 15 &&
      l.score >= 55,
  );

  const hotEmail = report.leads.filter((l) => l.emails.length > 0 && l.score >= 50);

  const allWithContact = report.leads.filter(
    (l) => l.phones.length > 0 || l.emails.length > 0,
  );

  const overview = buildOverviewSheet(report, {
    quickSme: quickSme.length,
    warmAndCv: warmAndCv.length,
    hotCall: hotCall.length,
    hotEmail: hotEmail.length,
    allWithContact: allWithContact.length,
  });

  return createXlsxWorkbook([
    overview,
    buildLeadsSheet('1. სწრაფი გაყიდვა SME', quickSme),
    buildLeadsSheet('2. თბილი და CV-გაგზავნილი', warmAndCv),
    buildLeadsSheet('3. ყველა ცხელი ზარი', hotCall),
    buildLeadsSheet('4. ელფოსტის ბაზა', hotEmail),
    buildLeadsSheet('5. სრული ბაზა', allWithContact),
  ]);
}

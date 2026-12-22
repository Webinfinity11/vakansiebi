import { z } from 'zod';
import { paidPlacements, placementLabels, type PaidPlacement } from './placement';
export const basicPriceGEL = 30;
export const basicDays = 30;
export const vipPriceGEL = 50;
export const vipDays = 30;
export const premiumPriceGEL = 100;
/** Shown struck through beside the SUPER VIP price; the owner's published offer. */
export const premiumOldPriceGEL = 200;
export const premiumDiscountPercent = Math.round((1 - premiumPriceGEL / premiumOldPriceGEL) * 100);
export const premiumDays = 30;
export const placementDays = {
  basic: basicDays,
  vip: vipDays,
  premium: premiumDays,
} as const;
/** Every price and term ever invoiced: an issued invoice stays valid on its own terms. */
export const acceptedPlacementTerms: Record<PaidPlacement, { amounts: readonly number[]; days: readonly number[] }> = {
  basic: { amounts: [basicPriceGEL], days: [basicDays] },
  vip: { amounts: [20, vipPriceGEL], days: [vipDays] },
  premium: { amounts: [20, 50, premiumPriceGEL], days: [14, premiumDays] },
};
export const paidPlacementPrices = {
  basic: basicPriceGEL,
  vip: vipPriceGEL,
  premium: premiumPriceGEL,
} as const;
export function invoiceServiceLabel(invoice: {
  placement_tier?: PaidPlacement;
  service_description?: string | null;
}) {
  const custom = invoice.service_description?.trim();
  if (custom) return custom;
  return `${placementLabels[invoice.placement_tier ?? 'premium']} განთავსება`;
}
export const invoiceContact = {
  email: 'info@jobx.ge',
  phone: '579 53 53 20',
  telephone: '+995579535320',
} as const;
export const invoiceStatuses = {
  pending: 'გადახდის მოლოდინში',
  paid: 'გადახდილია',
  cancelled: 'გაუქმებულია',
  refund_required: 'თანხა დასაბრუნებელია',
  refunded: 'თანხა დაბრუნებულია',
} as const;
export function validGeorgianIban(value: string) {
  if (!/^GE\d{2}[A-Z]{2}\d{16}$/.test(value)) return false;
  const numeric = (value.slice(4) + value.slice(0, 4)).replace(/[A-Z]/g, (c) =>
    String(c.charCodeAt(0) - 55),
  );
  let remainder = 0;
  for (const digit of numeric)
    remainder = (remainder * 10 + Number(digit)) % 97;
  return remainder === 1;
}
export const billingSettingsSchema = z.object({
  payee_name: z
    .string()
    .trim()
    .min(3, 'მიუთითე მიმღების სახელი და გვარი')
    .max(200),
  payee_tax_id: z
    .string()
    .trim()
    .max(32)
    .optional()
    .default(''),
  bank_name: z.string().trim().min(2, 'მიუთითე ბანკი').max(120),
  iban: z
    .string()
    .transform((v) => v.replace(/\s/g, '').toUpperCase())
    .refine(validGeorgianIban, 'შეამოწმე ქართული IBAN-ის სისწორე'),
});

export const manualInvoiceSchema = z
  .object({
    mode: z.enum(['standalone', 'job']).optional(),
    jobId: z.uuid('აირჩიე ვალიდური ვაკანსია').optional(),
    placement: z.enum(paidPlacements),
    payerName: z.string().trim().max(200).optional().default(''),
    payerTaxId: z
      .string()
      .trim()
      .max(32)
      .optional()
      .default(''),
    vacancyTitle: z.string().trim().max(240).optional().default(''),
    amountGel: z.number().int().min(1, 'მიუთითე თანხა').max(50000).optional(),
    serviceDays: z.number().int().min(1, 'მიუთითე პერიოდი').max(365).optional(),
    serviceDescription: z.string().trim().max(200).optional().default(''),
    billingEmail: z.string().trim().max(254).optional().default(''),
    sendEmail: z.boolean().default(false),
  })
  .superRefine((data, ctx) => {
    const mode = data.mode ?? (data.jobId ? 'job' : 'standalone');
    if (mode === 'job' && !data.jobId) {
      ctx.addIssue({
        code: 'custom',
        path: ['jobId'],
        message: 'აირჩიე ვაკანსია სიიდან',
      });
    }
    if (mode === 'standalone') {
      if (data.payerName.trim().length < 2) {
        ctx.addIssue({
          code: 'custom',
          path: ['payerName'],
          message: 'მიუთითე გადამხდელი კომპანიის სახელი',
        });
      }
      if (data.vacancyTitle.trim().length < 2) {
        ctx.addIssue({
          code: 'custom',
          path: ['vacancyTitle'],
          message: 'მიუთითე ვაკანსიის ან მომსახურების დასახელება',
        });
      }
    }
    const taxId = data.payerTaxId.trim();
    if (taxId && !/^[0-9\s-]{6,20}$/.test(taxId)) {
      ctx.addIssue({
        code: 'custom',
        path: ['payerTaxId'],
        message: 'შეამოწმე საიდენტიფიკაციო კოდი',
      });
    }
    const email = data.billingEmail.trim();
    if (data.sendEmail && !email) {
      ctx.addIssue({
        code: 'custom',
        path: ['billingEmail'],
        message: 'ელფოსტაზე გასაგზავნად მიუთითე მიმღების მისამართი',
      });
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      ctx.addIssue({
        code: 'custom',
        path: ['billingEmail'],
        message: 'შეამოწმე ელფოსტის მისამართი',
      });
    }
  });
export function invoiceNumber(number: string | number) {
  const digits = String(number);
  // Never wrap or truncate the unique sequence to reuse a payment code.
  if (!/^\d{1,6}$/.test(digits))
    throw new Error('Invalid six-digit invoice number');
  return digits.padStart(6, '0');
}
export type JobInvoice = {
  renewal_for_expires_at?: string | null;
  /** Older queued email payloads predate this field and describe premium. */
  placement_tier?: PaidPlacement;
  id: string;
  number: string;
  token: string;
  job_id: string | null;
  amount_gel: number;
  service_days: number;
  payer_name: string;
  payer_tax_id?: string;
  vacancy_title: string;
  service_description?: string;
  payee_name: string;
  payee_tax_id?: string;
  bank_name: string;
  iban: string;
  status: keyof typeof invoiceStatuses;
  created_at: string;
  paid_at: string | null;
  activated_at: string | null;
};

export type CompanyInvoiceDetails = {
  url: string;
  token: string;
  number: string;
  amountGel: number;
  serviceDays: number;
  placementTier: PaidPlacement;
  payeeName: string;
  bankName: string;
  iban: string;
  status: keyof typeof invoiceStatuses;
  createdAt: string;
  paidAt: string | null;
  activatedAt: string | null;
};

/** Serialize both pg Date values and persisted email payload timestamps. */
export function invoiceDetails(row: JobInvoice, url: string): CompanyInvoiceDetails {
  return {
    url,
    token: row.token,
    number: invoiceNumber(row.number),
    amountGel: row.amount_gel,
    serviceDays: row.service_days,
    placementTier: row.placement_tier ?? 'premium',
    payeeName: row.payee_name,
    bankName: row.bank_name,
    iban: row.iban,
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
    paidAt: row.paid_at == null ? null : new Date(row.paid_at).toISOString(),
    activatedAt: row.activated_at == null ? null : new Date(row.activated_at).toISOString(),
  };
}

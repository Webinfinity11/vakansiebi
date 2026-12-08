import { z } from 'zod';

export const invoicePayerSchema = z
  .object({
    invoiceId: z.uuid(),
    expectedRevision: z.string().regex(/^\d{1,10}$/),
    payerName: z
      .string()
      .trim()
      .min(2, 'მიუთითე გადამხდელის სახელი')
      .max(200, 'სახელი არ უნდა აღემატებოდეს 200 სიმბოლოს'),
    payerTaxId: z
      .string()
      .trim()
      .max(32)
      .refine(
        (value) => !value || /^[0-9\s-]{6,20}$/.test(value),
        'შეამოწმე საიდენტიფიკაციო კოდი',
      ),
  })
  .strict();

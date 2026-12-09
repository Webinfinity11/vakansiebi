/* Pay arithmetic for an employee in Georgia (sources and review date:
   docs/salary-calculator-sources.md). The employee's 2% funded-pension
   contribution comes off the gross pay before tax; the flat 20% income tax is
   charged on what remains. The employer adds its own 2% on top, which is not
   taken from the salary. */
export const incomeTaxRate = 0.2;
export const pensionRate = 0.02;

export type PayBreakdown = {
  gross: number;
  pension: number;
  incomeTax: number;
  net: number;
  /** Paid by the employer on top of the gross pay, not deducted from it. */
  employerPension: number;
};

const tetri = (value: number) => Math.round(value * 100) / 100;

export function fromGross(gross: number, pension = true): PayBreakdown {
  const amount = tetri(Math.max(0, gross));
  const contribution = pension ? tetri(amount * pensionRate) : 0;
  const incomeTax = tetri((amount - contribution) * incomeTaxRate);
  return {
    gross: amount,
    pension: contribution,
    incomeTax,
    net: tetri(amount - contribution - incomeTax),
    employerPension: contribution,
  };
}

/** The gross pay that leaves this much in hand, to the tetri where one exists. */
export function fromNet(net: number, pension = true): PayBreakdown {
  const target = tetri(Math.max(0, net));
  const kept = (1 - (pension ? pensionRate : 0)) * (1 - incomeTaxRate);
  const estimate = tetri(target / kept);
  // Rounding each deduction can leave a tetri over or under; try the neighbours.
  let best = fromGross(estimate, pension);
  for (const step of [-0.02, -0.01, 0.01, 0.02]) {
    const candidate = fromGross(tetri(estimate + step), pension);
    if (
      Math.abs(candidate.net - target) < Math.abs(best.net - target) ||
      (candidate.net === target &&
        candidate.gross < best.gross &&
        best.net === target)
    )
      best = candidate;
  }
  return best;
}

/** "1 234,50 ₾": the site's digit grouping and the Georgian decimal comma. */
export function formatLari(value: number) {
  const [whole, fraction] = tetri(value).toFixed(2).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${grouped}${fraction === '00' ? '' : ',' + fraction} ₾`;
}

/** Accepts "1500", "1 500", "1500,50" and "1500.50"; anything else is null. */
export function readLari(text: string): number | null {
  const cleaned = text.replace(/[\s ₾]/g, '').replace(',', '.');
  if (!/^\d{1,7}(\.\d{0,2})?$/.test(cleaned)) return null;
  return Number(cleaned);
}

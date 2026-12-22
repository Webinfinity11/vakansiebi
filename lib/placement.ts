/* 'standard' is the free placement and 'basic' the paid „სტანდარტული“ package: the free
   tier had taken the word in the database long before the paid one existed. */
export const placementTiers = ['standard', 'basic', 'vip', 'premium'] as const;
export type PlacementTier = (typeof placementTiers)[number];
export const paidPlacements = ['basic', 'vip', 'premium'] as const;
export type PaidPlacement = (typeof paidPlacements)[number];
export const isPaidPlacement = (value: unknown): value is PaidPlacement =>
  paidPlacements.some((tier) => tier === value);
export const placementLabels: Record<PlacementTier, string> = {
  standard: 'უფასო',
  basic: 'სტანდარტული',
  vip: 'VIP',
  premium: 'SUPER VIP',
};
/** What each package includes, as the published offer words it. */
export const placementFeatures: Record<PlacementTier, readonly string[]> = {
  standard: ['ვაკანსიის განთავსება JobX.ge-ზე', 'რეგისტრაციის გარეშე'],
  basic: ['ვაკანსიის განთავსება VIP-ის ქვემოთ', 'მართვის პანელი'],
  vip: [
    'ვაკანსიის განთავსება სტანდარტულ ვაკანსიებზე მაღლა',
    'ვაკანსიის პოსტერის მომზადება',
    'განთავსება Facebook-ზე, Instagram-სა და LinkedIn-ზე',
    'რეკლამირება სოციალურ ქსელებში',
    'მართვის პანელი',
  ],
  premium: [
    'ვაკანსიის განთავსება ძიების თავში',
    'ვაკანსიის პოსტერის მომზადება',
    'სარეკლამო ვიდეოს მომზადება',
    'განთავსება Facebook-ზე, Instagram-ზე, LinkedIn-სა და TikTok-ზე',
    'რეკლამირება სოციალურ ქსელებში',
    'CV-ების ბაზაზე წვდომა',
    'მართვის პანელი',
  ],
};

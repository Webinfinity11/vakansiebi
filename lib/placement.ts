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
/** What each package includes. The offer's „მართვის პანელი“ is left out: every company
    account has it for free, so it is not something a paid package adds. */
export const placementFeatures: Record<PlacementTier, readonly string[]> = {
  standard: ['ვაკანსიის განთავსება JobX.ge-ზე', 'რეგისტრაციის გარეშე'],
  basic: ['ვაკანსიის განთავსება უფასო ვაკანსიებზე მაღლა, VIP-ის ქვემოთ'],
  vip: [
    'ვაკანსიის განთავსება სტანდარტულ ვაკანსიებზე მაღლა',
    'ვაკანსიის პოსტერის მომზადება',
    'განთავსება Facebook-ზე, Instagram-სა და LinkedIn-ზე',
    'რეკლამირება სოციალურ ქსელებში',
  ],
  premium: [
    'ვაკანსიის განთავსება ძიების თავში',
    'ვაკანსიის პოსტერის მომზადება',
    'სარეკლამო ვიდეოს მომზადება',
    'განთავსება Facebook-ზე, Instagram-ზე, LinkedIn-სა და TikTok-ზე',
    'რეკლამირება სოციალურ ქსელებში',
    'CV-ების ბაზაზე წვდომა',
  ],
};

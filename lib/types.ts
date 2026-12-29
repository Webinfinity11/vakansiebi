import type { JobInvoice } from './billing';
import type { PlacementTier } from './placement';
export type SourceId =
  | 'hr'
  | 'samushao'
  | 'jobs'
  | 'ss'
  | 'hrgov'
  | 'gancxadebebi'
  | 'worknet'
  | 'myjobs'
  | 'awork'
  | 'dk'
  | 'jobtl'
  | 'joob'
  | 'unijobs'
  | 'liberty'
  | 'mushebi'
  | 'infobatumi'
  | 'psp'
  | 'jobify'
  | 'teacherjobs'
  | 'bemor'
  | 'selfrecruit'
  | 'helio'
  | 'hrgeorgia'
  | 'findjobs';
export type ActiveSourceId = Exclude<SourceId, 'samushao'>;
/** Collected from this Mac (scripts/local-gov-sources.sh): GitHub-hosted runners cannot reach
    them. The two government hosts time out; teacherjobs.ge resets the connection (2026-12-28). */
export const localSources: readonly SourceId[] = ['hrgov', 'worknet', 'teacherjobs'];
export const sourceNames: Record<ActiveSourceId, string> = {
  hr: 'hr.ge',
  jobs: 'jobs.ge',
  ss: 'jobs.ss.ge',
  hrgov: 'vacancy.hr.gov.ge',
  gancxadebebi: 'gancxadebebi.ge',
  worknet: 'worknet.moh.gov.ge',
  myjobs: 'myjobs.ge',
  awork: 'awork.ge',
  dk: 'v.dk.ge',
  jobtl: 'job.tl',
  joob: 'joob.ge',
  unijobs: 'unijobs.ge',
  liberty: 'libertybank.ge',
  mushebi: 'mushebi.ge',
  infobatumi: 'infobatumi.ge',
  psp: 'vacancy.psp.ge',
  jobify: 'jobify.ge',
  teacherjobs: 'teacherjobs.ge',
  bemor: 'bemor.io',
  selfrecruit: 'selfrecruit.ge',
  helio: 'helio-ai.com',
  hrgeorgia: 'hrgeorgia.ge',
  findjobs: 'findjobs.ge',
};
// Native submissions share the catalogue, but are never crawler targets.
export const listingSourceNames = { ...sourceNames, jobx: 'JOBX' };
/** Sources whose postings carry no employer entity, only a private contact. */
export const employerlessSources: readonly string[] = [
  'gancxadebebi.ge',
  'joob.ge',
];
export const privateListingLabel = 'კერძო განცხადება';
export type Vacancy = {
  fullTextUrl?: string;
  logoUrl?: string;
  employmentType?: string;
  facts?: { label: string; value: string }[];
  applicationLinks?: { label: string; url: string }[];
  warnings?: string[];
  /** A workplace point the source itself published (an employer's map pin), never a guess. */
  coordinates?: { lat: number; lon: number };
  title: string;
  company: string;
  city: string;
  category: string;
  salary: string;
  salaryMin: number | null;
  currency: string;
  salaryPeriod: string;
  mode: string;
  description: string;
  url: string;
  source: string;
  deadline: string;
  datePosted: string;
};
export type PublicJob = Vacancy & {
  placement?: {
    tier: 'vip' | 'premium';
    expiresAt: string;
    priority?: boolean;
  };
  canonicalId?: string;
  canonicalTitle?: string;
  companyPath?: string;
  logoOrigin?: string;
  summary?: boolean;
  sourceChanged?: boolean;
  /** Set by the vacancy detail loader after checking company_job_ownership. */
  companyOwned?: boolean;
  companyProfile?: { website: string; description: string; benefits?: string[]; whyUs?: string };
  id: string;
  createdAt: string;
  sources: {
    source: string;
    url: string;
    checkedAt?: string | null;
    health?: 'recent' | 'stale' | 'unavailable' | 'unknown';
  }[];
};
export type AdminJob = {
  invoice?: Pick<
    JobInvoice,
    | 'status'
    | 'number'
    | 'created_at'
    | 'token'
    | 'amount_gel'
    | 'placement_tier'
    | 'service_days'
    | 'renewal_for_expires_at'
  > | null;
  requested_placement?: PlacementTier;
  /** Set only for a vacancy an employer sent through the posting form. */
  submitted_at?: string | null;
  notification_email?: string | null;
  /** Marked by the admin as a test: listed apart and left out of every count. */
  is_test?: boolean | null;
  placement_tier: PlacementTier;
  placement_expires_at: string | null;
  /** Effective at the time the admin snapshot was read. */
  placement_active?: boolean;
  id: string;
  draft: Vacancy;
  published: Vacancy | null;
  status: string;
  needs_review: boolean;
  /** A live vacancy whose waiting change came from its employer, not from a source. */
  employer_edit?: boolean;
  version: number;
  created_at: string;
  updated_at: string;
  /** false once an editor has taken the record over; the crawler then stops changing it. */
  automation_managed: boolean;
  automation_paused: boolean;
  /** Why automation did not publish: expired, removed, unverified, invalid_source_data… */
  automation_reason: string | null;
  automation_checked_at: string | null;
  items: {
    id: string;
    source_id: SourceId | 'jobx';
    url: string;
    raw: Vacancy;
    last_checked_at: string;
    next_check_at: string | null;
    failures: number;
    quality_warning: string | null;
    error: string | null;
  }[];
  duplicates: { id: string; title: string; company: string }[];
};
export type Source = {
  id: SourceId;
  name: string;
  enabled: boolean;
  auto_enabled: boolean;
  auto_publish?: boolean;
  refresh_pending?: number;
  refresh_retrying?: number;
  latest_run?: SourceRun | null;
  interval_minutes: number;
  detail_interval_hours: number;
  processing_mode?: 'economical' | 'full';
  batch_limit?: number;
  budget_minutes?: number;
  discovery_page_limit?: number;
  repair_limit?: number;
  last_started_at: string | null;
  last_success_at: string | null;
  next_run_at: string;
  last_error: string | null;
  consecutive_failures: number;
  requested_at: string | null;
  imported: number;
  /** New vacancies brought by the runs of the last day and week. */
  imported_24h?: number;
  imported_7d?: number;
  queued: number;
  discovered?: number;
  published_count?: number;
  observed_pages?: number;
  reported_total?: number | null;
  reported_pages?: number | null;
  discovery_observed_at?: string | null;
  quality_warning?: string | null;
  quality_held?: number;
  due?: number;
  errored?: number;
  top_errors?: { message: string; count: number }[];
  /** Runs deferred because this network could not reach the source at all. */
  deferred_runs?: number;
  retired?: boolean;
};
export const categories = [
  'ტექნოლოგიები',
  'გაყიდვები',
  'მარკეტინგი',
  'ადმინისტრაცია',
  'ფინანსები',
  'ლოჯისტიკა',
  'მომსახურება',
  'სამედიცინო',
  'განათლება',
  'მშენებლობა',
  'დაცვა',
  'წარმოება',
  'იურიდიული',
  'სილამაზე',
  'სხვა',
] as const;
export type SourceRun = {
  id: string;
  source_id: SourceId;
  status: string;
  started_at: string;
  finished_at: string | null;
  discovered: number;
  imported: number;
  changed: number;
  failed: number;
  error: string | null;
};

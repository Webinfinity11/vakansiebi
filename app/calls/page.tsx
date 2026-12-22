import type { Metadata } from 'next';
import { currentCallActor } from '@/lib/server/call-auth';
import { CallsLogin, CallsPasswordGate } from './calls-login';
import { callsMode } from './call-format';
import { CallsWorkspace } from './calls-workspace';
import './calls.css';
import './workspace.css';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'ქოლცენტრი — JOBX',
  robots: { index: false, follow: false },
};
export default async function CallsPage({ searchParams }: { searchParams: Promise<{ view?: string | string[]; company?: string | string[] }> }) {
  const actor = await currentCallActor();
  if (!actor) return <CallsLogin />;
  if (actor.mustChangePassword) return <CallsPasswordGate actor={actor} />;
  const { view, company } = await searchParams;
  return <CallsWorkspace initialActor={actor} initialMode={callsMode(view)} initialCompany={typeof company === 'string' && company ? company : null} />;
}

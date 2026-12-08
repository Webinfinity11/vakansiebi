import type { Metadata } from 'next';
import { currentCallActor } from '@/lib/server/call-auth';
import { CallsLogin, CallsPasswordGate } from './calls-login';
import { CallsWorkspace } from './calls-workspace';
import './calls.css';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'ზარების რიგი — JOBX',
  robots: { index: false, follow: false },
};
export default async function CallsPage() {
  const actor = await currentCallActor();
  if (!actor) return <CallsLogin />;
  if (actor.mustChangePassword) return <CallsPasswordGate actor={actor} />;
  return <CallsWorkspace initialActor={actor} />;
}

import type { Metadata } from 'next';
import { isAdmin } from '@/lib/server/auth';
import Login from '../login';
import { AdminWorkspace } from '../navigation';
import { AdminCalls } from './admin-calls';
import '../admin.css';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'ზარების რიგი — ადმინი — JOBX',
  robots: { index: false, follow: false },
};

export default async function CallsPage() {
  if (!(await isAdmin())) return <Login />;
  return (
    <AdminWorkspace active="calls" title="ზარების რიგი" description="საერთო სამუშაო ბმული, ოპერატორების ანგარიშები და ლიდების გადანაწილება.">
      <AdminCalls />
    </AdminWorkspace>
  );
}

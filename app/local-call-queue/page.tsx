import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import Queue from './queue';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'ზარების რიგი — ლოკალური ნიმუში',
  robots: { index: false, follow: false },
};
export default function Page() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <Queue />;
}

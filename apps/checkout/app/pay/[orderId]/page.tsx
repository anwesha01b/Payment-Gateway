import type { Metadata } from 'next';
import { Checkout } from '@/components/checkout';

export const metadata: Metadata = {
  title: 'Complete your payment',
  // Payment links are private to the customer; keep them out of search engines.
  robots: { index: false, follow: false },
};

export default async function PayPage({
  params,
  searchParams,
}: {
  params: Promise<{ orderId: string }>;
  searchParams: Promise<{ embed?: string }>;
}) {
  const [{ orderId }, { embed }] = await Promise.all([params, searchParams]);
  return <Checkout orderId={orderId} embedded={embed === '1'} />;
}

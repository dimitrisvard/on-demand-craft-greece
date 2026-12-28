import { lazy, Suspense } from 'react';
import { useToast } from '@/hooks/use-toast';

const Toaster = lazy(() => import('@/components/ui/toaster').then((m) => ({ default: m.Toaster })));

/**
 * Shows the messages of useToast() and lib/toast on every page. Mounted once, in App.tsx: a page never mounts a toaster of
 * its own (QA report of 28 Dec 2026, P1-2: messages of pages without one were created and never seen). The code of the
 * messages loads with the first message.
 */
export function ToastHost() {
  const { toasts } = useToast();
  if (toasts.length === 0) return null;
  return <Suspense fallback={null}><Toaster /></Suspense>;
}

// Short form of the one message system of the app: toast.success('Saved'). The messages are the ones of
// hooks/use-toast.ts and are shown by components/ToastHost.tsx, which App.tsx mounts once for every page.
import type { ReactNode } from 'react';
import { toast as show } from '@/hooks/use-toast';

export interface ToastOptions {
  description?: ReactNode;
  /** Milliseconds; default 5 seconds, 10 for an error. */
  duration?: number;
}

const message = (title: string, o: ToastOptions = {}) => { show({ title, ...o }); };
const error = (title: string, o: ToastOptions = {}) => { show({ title, variant: 'destructive', ...o }); };

export const toast = { success: message, info: message, warning: message, error };

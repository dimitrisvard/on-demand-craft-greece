import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { TurnstileController, type TurnstileAction } from '@/utils/turnstile';

export interface TurnstileWidgetHandle {
  /** A single-use token read right now, or null (the form then submits without one). */
  getToken(): Promise<string | null>;
  /** Asks the widget for a fresh token; call after every submit attempt. */
  reset(): void;
  /** False when the build has no site key: there is no check to pass. */
  enabled: boolean;
  /** True when no widget is on the page (script blocked or not loaded yet). */
  isAbsent(): boolean;
}

interface TurnstileWidgetProps {
  action: TurnstileAction;
  className?: string;
  /** Loads the check as soon as the widget is on the page and always shows it (last step of the quote form). */
  eager?: boolean;
}

/**
 * Turnstile widget for a form. Render it inside the `<form>`: the script loads on
 * the first `focusin` or `pointerdown` inside that form (or at submit), never
 * before. With `eager` it loads when the widget appears. Renders nothing when the build has no site key.
 */
const TurnstileWidget = forwardRef<TurnstileWidgetHandle, TurnstileWidgetProps>(({ action, className, eager = false }, ref) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<TurnstileController | null>(null);
  if (controllerRef.current === null) controllerRef.current = new TurnstileController(action, undefined, undefined, undefined, eager ? 'always' : 'interaction-only');
  const controller = controllerRef.current;

  useImperativeHandle(
    ref,
    () => ({
      getToken: () => controller.getToken(),
      reset: () => controller.reset(),
      enabled: controller.enabled,
      isAbsent: () => controller.absent,
    }),
    [controller],
  );

  useEffect(() => {
    if (!controller.enabled) return undefined;
    const container = containerRef.current;
    controller.attach(container);
    if (eager) void controller.activate();
    const form = container?.closest('form') ?? null;
    const onInteraction = () => {
      form?.removeEventListener('focusin', onInteraction);
      form?.removeEventListener('pointerdown', onInteraction);
      void controller.activate();
    };
    form?.addEventListener('focusin', onInteraction);
    form?.addEventListener('pointerdown', onInteraction);
    return () => {
      form?.removeEventListener('focusin', onInteraction);
      form?.removeEventListener('pointerdown', onInteraction);
      controller.destroy();
    };
  }, [controller, eager]);

  if (!controller.enabled) return null;
  return <div ref={containerRef} className={className} data-turnstile-slot={action} />;
});

TurnstileWidget.displayName = 'TurnstileWidget';

export default TurnstileWidget;

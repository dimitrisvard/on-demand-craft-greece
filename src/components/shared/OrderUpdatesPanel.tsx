// "Delivery updates" of one order (roadmap WP 4.4 and 7.5), in the dashboard and in the partner portal: photo, the next
// step ("in production", "ready to ship", "shipped", "delivered"), carrier and tracking number; for staff also the mails to the customer and the rating.
//
// Rules
//   - Everything goes through /functions/v1/order-updates, which decides what a person may see and do. While
//     agent.order_updates is off it answers {enabled: false} and this renders nothing.
//   - Partners read it in their language, staff in English (like the rest of the dashboard).
//   - "Show in portal" (staff, only while portal.customer_area is on): the customer sees a photo in the portal only after it.
//   - A photo is drawn onto a canvas and sent as a JPEG: smaller, and without its metadata.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { supabase } from '@/integrations/supabase/client';
import { CARRIER_MAX, CARRIER_SUGGESTIONS, ORDER_MAIL_LABELS, PHOTOS_PER_ORDER, TRACKING_MAX, type OrderMailStatus, type OrderUpdatesState } from '../../../workers/shared/src/business/order-mails';

const URL_BASE = '/functions/v1/order-updates';
const PHOTO_EDGE = 1600;
type On = Extract<OrderUpdatesState, { enabled: true }>;
type T = (key: string, text: string) => string;

const texts = (t: T) => ({
  title: t('mh_pp_upd_title', 'Delivery updates'),
  photo: t('mh_pp_upd_photo', 'Photos from production'),
  photo_hint: t('mh_pp_upd_photo_hint', 'Add a photo before you set the order to "In production". The customer receives the newest one.'),
  photo_review: t('mh_pp_upd_photo_review', 'We check your photo before the customer sees it.'),
  add: t('mh_pp_upd_add', 'Add photo'),
  waiting: t('mh_pp_upd_waiting', 'Being checked'),
  carrier: t('mh_pp_upd_carrier', 'Carrier'),
  tracking: t('mh_pp_upd_tracking', 'Tracking number'),
  save: t('mh_pp_upd_save', 'Save'),
  in_production: t('mh_pp_upd_in_production', 'Set to "In production"'),
  ready: t('mh_pp_upd_ready', 'Mark as ready to ship'),
  shipped: t('mh_pp_upd_shipped', 'Mark as shipped'),
  delivered: t('mh_pp_upd_delivered', 'Mark as delivered'),
  is_shipped: t('mh_pp_upd_is_shipped', 'Shipped'),
  is_delivered: t('mh_pp_upd_is_delivered', 'Delivered'),
  error: t('mh_pp_upd_error', 'That did not work. Please try again.'),
  error_photo: t('mh_pp_upd_error_photo', 'This photo could not be read. Please use a JPEG or PNG file.'),
  error_many: t('mh_pp_upd_error_many', 'This order already has the largest number of photos.'),
});

const MAIL_STATE: Record<OrderMailStatus, string> = { new: 'Being prepared', waiting: 'Waits for your approval', sent: 'Sent', failed: 'Not sent', skipped: 'Not sent', prepared: 'Prepared, not sent' };

async function send(path: string, init: { method?: string; body?: BodyInit; type?: string } = {}): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  return fetch(`${URL_BASE}${path}`, {
    method: init.method ?? 'GET',
    headers: { apikey: (supabase as unknown as { supabaseKey: string }).supabaseKey, Authorization: `Bearer ${data?.session?.access_token ?? ''}`, ...(init.type ? { 'Content-Type': init.type } : {}) },
    ...(init.body ? { body: init.body } : {}),
  });
}

async function asJpeg(file: File): Promise<Blob | null> {
  try {
    const picture = await createImageBitmap(file);
    const scale = Math.min(1, PHOTO_EDGE / Math.max(picture.width, picture.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(picture.width * scale));
    canvas.height = Math.max(1, Math.round(picture.height * scale));
    const g = canvas.getContext('2d');
    if (!g) return null;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(picture, 0, 0, canvas.width, canvas.height);
    picture.close();
    return await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
  } catch {
    return null;
  }
}

function Photo({ orderId, id, label }: { orderId: string; id: string; label: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null;
    let gone = false;
    void send(`/photo?order=${orderId}&photo=${id}`).then(async (r) => {
      if (!r.ok) return;
      const blob = await r.blob();
      if (gone) return;
      url = URL.createObjectURL(blob);
      setSrc(url);
    }).catch(() => undefined);
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [orderId, id]);
  return src ? <img src={src} alt={label} className="h-24 w-24 rounded-lg border border-mh-rule object-cover" /> : <div className="h-24 w-24 rounded-lg border border-mh-rule bg-mh-tint" />;
}

interface Props {
  orderId: string;
  /** orders.production_status as the page has it; when it changes elsewhere on the page, the panel reads again. */
  productionStatus: string | null | undefined;
  /** The panel changed it. */
  onProductionStatus: (status: string | null) => void;
}

export default function OrderUpdatesPanel({ orderId, productionStatus, onProductionStatus }: Props) {
  const { t: translate, i18n } = useTranslation();
  const [state, setState] = useState<On | null>(null);
  const [carrier, setCarrier] = useState('');
  const [tracking, setTracking] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const known = useRef<{ orderId: string; status: string | null } | null>(null);

  const take = useCallback((s: OrderUpdatesState | null, fields: boolean) => {
    const on = s && s.enabled === true ? s : null;
    setState(on);
    known.current = on ? { orderId, status: on.production_status } : null;
    if (on && fields) {
      setCarrier(on.carrier ?? '');
      setTracking(on.tracking_number ?? '');
    }
  }, [orderId]);

  useEffect(() => {
    // The change came from this panel: what is typed in the fields stays.
    if (known.current?.orderId === orderId && known.current.status === (productionStatus ?? null)) return;
    let gone = false;
    void send(`?order=${encodeURIComponent(orderId)}`)
      .then(async (r) => (r.ok ? ((await r.json()) as OrderUpdatesState) : null))
      .catch(() => null)
      .then((s) => { if (!gone) take(s, true); });
    return () => { gone = true; };
  }, [orderId, productionStatus, take]);

  if (!state) return null;
  const staff = state.role === 'staff';
  const l = texts(staff ? (_key, text) => text : (key, text) => translate(key, text));
  const day = (iso: string) => new Date(iso).toLocaleDateString(staff ? 'en-GB' : i18n.language || 'en');

  const run = async (request: () => Promise<Response>, fields: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const r = await request();
      const body = (await r.json().catch(() => null)) as (OrderUpdatesState & { error?: string }) | null;
      if (r.ok && body) {
        take(body, fields);
        if (body.enabled === true && body.production_status !== state.production_status) onProductionStatus(body.production_status);
      } else setError(body?.error === 'too_many' ? l.error_many : body?.error === 'not_a_jpeg' || body?.error === 'too_large' ? l.error_photo : l.error);
    } catch {
      setError(l.error);
    } finally {
      setBusy(false);
    }
  };
  const act = (action: string, extra: Record<string, unknown> = {}, fields = false) =>
    run(() => send('', { method: 'POST', type: 'application/json', body: JSON.stringify({ order_id: orderId, action, ...extra }) }), fields);
  const details = { carrier, tracking_number: tracking };
  const changed = carrier.trim() !== (state.carrier ?? '') || tracking.trim() !== (state.tracking_number ?? '');

  const upload = async (picked: File | undefined) => {
    if (!picked) return;
    setBusy(true);
    const jpeg = await asJpeg(picked);
    setBusy(false);
    if (!jpeg) return setError(l.error_photo);
    await run(() => send(`/photo?order=${orderId}`, { method: 'POST', type: 'image/jpeg', body: jpeg }), false);
  };

  const production = state.production_status ?? 'pending';
  const open = state.shipping_status === null;

  return (
    <Card className="min-w-0 rounded-[10px] border-mh-rule shadow-none" data-order-updates="">
      <CardHeader className="border-b border-mh-rule px-4 py-3.5">
        <CardTitle className="text-[15px] font-bold text-mh-graphite">{l.title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5 px-4 pt-4">
        <div className="space-y-2">
          <p className="text-sm font-semibold text-mh-graphite">{l.photo}</p>
          <p className="text-sm text-mh-muted">{l.photo_hint}{staff ? '' : ` ${l.photo_review}`}</p>
          {state.photos.length > 0 && (
            <ul className="flex flex-wrap gap-3">
              {state.photos.map((p) => (
                <li key={p.id} className="w-24 space-y-1 text-xs text-mh-muted">
                  <Photo orderId={orderId} id={p.id} label={`${l.photo}, ${day(p.created_at)}`} />
                  {!p.approved && <p className="font-semibold text-[#92400E]">{staff ? 'Not yet approved' : l.waiting}</p>}
                  {staff && !p.approved && <Button size="sm" variant="outline" className="min-h-[40px] w-full px-1" disabled={busy} onClick={() => act('approve_photo', { photo_id: p.id })}>Approve</Button>}
                  {staff && p.approved && p.released !== undefined && (
                    <>
                      {p.released && <p className="font-semibold text-[#047857]">In the customer portal</p>}
                      <Button size="sm" variant="outline" className="h-auto min-h-[40px] w-full whitespace-normal px-1" disabled={busy} onClick={() => act(p.released ? 'withdraw_photo' : 'release_photo', { photo_id: p.id })}>{p.released ? 'Hide from portal' : 'Show in portal'}</Button>
                    </>
                  )}
                  {staff && <Button size="sm" variant="ghost" className="min-h-[40px] w-full px-1" disabled={busy} onClick={() => act('remove_photo', { photo_id: p.id })}>Remove</Button>}
                </li>
              ))}
            </ul>
          )}
          <input ref={file} type="file" accept="image/*" className="hidden" aria-label={l.add} onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
          {state.photos.length < PHOTOS_PER_ORDER && <Button variant="outline" className="min-h-[44px]" disabled={busy} onClick={() => file.current?.click()}>{l.add}</Button>}
        </div>

        <div className="space-y-3">
          <div>
            <label htmlFor="order-carrier" className="mb-1.5 block text-sm font-semibold text-mh-graphite">{l.carrier}</label>
            <Input id="order-carrier" list="order-carriers" autoComplete="off" maxLength={CARRIER_MAX} value={carrier} onChange={(e) => setCarrier(e.target.value)} />
            <datalist id="order-carriers">{CARRIER_SUGGESTIONS.map((c) => <option key={c} value={c} />)}</datalist>
          </div>
          <div>
            <label htmlFor="order-tracking" className="mb-1.5 block text-sm font-semibold text-mh-graphite">{l.tracking}</label>
            <Input id="order-tracking" autoComplete="off" maxLength={TRACKING_MAX} value={tracking} onChange={(e) => setTracking(e.target.value)} />
          </div>
          {(state.shipped_at || state.delivered_at) && (
            <p className="text-sm text-mh-muted">
              {[state.shipped_at && `${l.is_shipped}: ${day(state.shipped_at)}`, state.delivered_at && `${l.is_delivered}: ${day(state.delivered_at)}`].filter(Boolean).join(' · ')}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {open && production === 'pending' && <Button className="min-h-[44px]" disabled={busy} onClick={() => act('in_production')}>{l.in_production}</Button>}
            {open && production === 'in_production' && <Button className="min-h-[44px]" disabled={busy} onClick={() => act('ready')}>{l.ready}</Button>}
            {open && <Button variant={production === 'pending' || production === 'in_production' ? 'outline' : 'default'} className="min-h-[44px]" disabled={busy} onClick={() => act('shipped', details, true)}>{l.shipped}</Button>}
            {state.shipping_status === 'shipped' && <Button className="min-h-[44px]" disabled={busy} onClick={() => act('delivered', details, true)}>{l.delivered}</Button>}
            {changed && <Button variant="outline" className="min-h-[44px]" disabled={busy} onClick={() => act('details', details, true)}>{l.save}</Button>}
            {staff && open && (production === 'in_production' || production === 'ready') && <Button variant="ghost" className="min-h-[44px]" disabled={busy} onClick={() => act('undo')}>{production === 'ready' ? 'Not ready yet' : 'Not in production yet'}</Button>}
            {staff && state.shipping_status !== null && <Button variant="ghost" className="min-h-[44px]" disabled={busy} onClick={() => act('undo')}>{state.shipping_status === 'delivered' ? 'Not delivered yet' : 'Not shipped yet'}</Button>}
          </div>
          {error && <p role="alert" className="text-sm font-semibold text-[#B91C1C]">{error}</p>}
        </div>

        {staff && (
          <div className="space-y-2 border-t border-mh-rule pt-4">
            <p className="text-sm font-semibold text-mh-graphite">Mails to the customer</p>
            {!state.mails?.length && <p className="text-sm text-mh-muted">None yet. Each one goes out once per order.</p>}
            <ul className="space-y-1.5 text-sm">
              {state.mails?.map((m) => (
                <li key={m.kind} className="flex flex-wrap justify-between gap-x-3">
                  <span className="text-mh-graphite">{ORDER_MAIL_LABELS[m.kind]}</span>
                  <span className="text-mh-muted">{MAIL_STATE[m.status]}{m.error ? ` (${m.error.replace(/_/g, ' ')})` : ''}, {day(m.at)}</span>
                </li>
              ))}
            </ul>
            {state.no_requests === true && <p className="text-sm text-mh-muted">This customer wants no requests for a rating and no reminders.</p>}
            {state.no_requests === false && (
              <Button variant="outline" className="min-h-[44px] h-auto whitespace-normal" disabled={busy} onClick={() => { if (confirm('Send this customer no more requests for a rating, no reorder reminders and no other marketing mails? Only the customer can agree to them again.')) void act('no_requests'); }}>
                Customer wants no more requests
              </Button>
            )}
            {state.review && (
              <div className="rounded-lg bg-mh-tint p-3 text-sm text-mh-graphite">
                <p className="font-semibold">Rating: {state.review.rating} of 5</p>
                {state.review.comment && <p className="mt-1 whitespace-pre-wrap break-words">{state.review.comment}</p>}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

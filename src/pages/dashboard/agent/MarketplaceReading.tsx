// What was read from the notification mail of a marketplace (roadmap WP 6.1) on the RFQ inbox: one block per request,
// and in words why something could not be read. Every value is text of the mail and is shown as text; the address behind
// "Open on ..." was checked when the mail was read (own https host of the marketplace only).
import { MARKETPLACES, PLATFORM_FACT_KEYS, PLATFORM_FACTS, UNREAD_REASONS, type PlatformReading } from '../../../../workers/shared/src/business/marketplaces';

export function MarketplaceReading({ reading }: { reading: PlatformReading }) {
  const { label } = MARKETPLACES[reading.marketplace];
  return (
    <div className="space-y-3" data-testid="marketplace-reading">
      {(reading.problem || reading.unread.length > 0) && (
        <div className="rounded-[10px] border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-mh-graphite" role="status">
          <p className="m-0 font-semibold">{reading.problem ? 'This mail could not be read' : 'A part of this mail could not be read'}</p>
          <ul className="m-0 mt-1 list-disc pl-5">
            {reading.unread.length === 0 && reading.problem && <li>{UNREAD_REASONS[reading.problem]}</li>}
            {reading.unread.map((u) => <li key={u.entry}>Entry {u.entry}: {UNREAD_REASONS[u.reason]}</li>)}
          </ul>
        </div>
      )}
      {reading.requests.map((r) => (
        <section key={r.number} className="min-w-0 rounded-[10px] border border-mh-rule bg-white p-3 text-sm">
          <h4 className="m-0 break-words text-sm font-bold text-mh-graphite">{r.number} · {r.title}</h4>
          <dl className="m-0 mt-2 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
            {PLATFORM_FACT_KEYS.map((k) => (
              <div key={k} className="contents">
                <dt className="text-mh-muted">{PLATFORM_FACTS[k]}</dt>
                <dd className="m-0 break-words text-mh-graphite">{r.facts[k] ?? 'not given'}{k === 'deadline' && r.facts[k] && !r.deadline ? ' (not read as a date)' : ''}</dd>
              </div>
            ))}
          </dl>
          {r.url && <a href={r.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-11 items-center font-semibold text-mh-teal underline underline-offset-2">Open on {label}</a>}
        </section>
      ))}
    </div>
  );
}

// Custom-domain notes of the tenant editor (PLAN.md P3-6). The text names no hosting provider and no DNS target,
// so it stays true whichever platform serves production, before and after the Phase 3 cutover and after a rollback.
// Tenant subdomains <slug>.micronshub.eu need no DNS step (the zone has a wildcard record). A custom domain is
// connected by the platform team first; the domain owner then creates the DNS record the team sends.

interface Props {
  slug: string;
  customDomain: string;
}

export const TENANT_ROOT_DOMAIN = 'micronshub.eu';

export const DOMAIN_NOT_REACHABLE =
  'The domain did not answer over HTTPS. Check that the Microns Hub team has connected it and that the DNS record they sent exists.';

export function CustomDomainInstructions({ slug, customDomain }: Props) {
  const subdomain = `${slug || 'slug'}.${TENANT_ROOT_DOMAIN}`;
  return (
    <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-4 py-4 text-sm space-y-3" data-testid="custom-domain-instructions">
      <p className="font-semibold text-[#92400E]">Custom domain setup</p>
      <ol className="list-decimal list-inside space-y-2 text-[#92400E]">
        <li>
          <strong>Works now without DNS changes:</strong>{' '}
          <code className="rounded border border-[#FDE68A] bg-white px-1 font-mono text-[13px]">https://{subdomain}</code>
        </li>
        <li>
          <strong>Request the custom domain:</strong> a custom domain is not self-service. Ask the Microns Hub team to
          connect <code className="rounded border border-[#FDE68A] bg-white px-1 font-mono text-[13px]">{customDomain}</code> on the hosting platform. Saving it
          here only records the request.
        </li>
        <li>
          <strong>DNS record:</strong> once the team confirms the connection, the domain owner creates the DNS record
          the team sends (usually a CNAME on{' '}
          <strong>{customDomain.startsWith('www.') ? 'www' : 'the domain itself'}</strong>). The SSL certificate is
          issued automatically after that.
        </li>
        <li>
          <strong>Verify:</strong> click &quot;Check DNS&quot; above to confirm the domain answers.
        </li>
      </ol>
    </div>
  );
}

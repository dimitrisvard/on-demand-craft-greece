// /customer/checkout/:id is kept as a URL (rebuild rule 1). The old page was a placeholder that showed "Order placed"
// without creating anything; ordering is the quote page's "Accept quote" (server RPC quote_accept), so this URL
// opens the quote.
import { Navigate, useParams } from 'react-router-dom';

export default function CheckoutPage() {
  const { id } = useParams<{ id: string }>();
  return <Navigate to={id ? `/customer/quotes/${id}` : '/customer/projects'} replace />;
}

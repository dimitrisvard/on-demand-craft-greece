import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { PencilIcon, PlusCircle, Trash2, Search, Building2, Globe } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import { BackToDashboardButton } from '@/components/dashboard/BackToDashboardButton';
import PersistentDashboardLayout from '@/components/dashboard/PersistentDashboardLayout';
import { format } from 'date-fns';
import { listTenants, deleteTenant } from '@/utils/tenantApi';
import type { Tenant } from '@/types/tenant';
import { DEFAULT_TENANT_ID } from '@/types/tenant';

// Redesign status pills: tinted background + dot + the existing word.
const PILL = "gap-1.5 rounded-full border-transparent font-bold before:h-1.5 before:w-1.5 before:rounded-full before:bg-current before:content-['']";
const PILL_OK = `${PILL} bg-[#ECFDF5] text-mh-ok hover:bg-[#ECFDF5]`;
const PILL_BAD = `${PILL} bg-[#FEF2F2] text-mh-problem hover:bg-[#FEF2F2]`;
const PILL_WARN = `${PILL} bg-[#FFFBEB] text-[#92400E] hover:bg-[#FFFBEB]`;
const PILL_INFO = `${PILL} bg-mh-tint text-mh-teal hover:bg-mh-tint`;
const PILL_NEUTRAL = `${PILL} bg-mh-desk text-mh-slate hover:bg-mh-desk`;

// Redesign table look: #F8FAFC uppercase header, 44px hairline rows with hover. The ! utilities override the global
// !important table rules of src/styles/blog-content.css (boxed cells, striping) for this table only.
const DASH_TABLE = "!m-0 !text-sm [&_th]:min-w-0 [&_td]:min-w-0 [&_th]:!h-9 [&_th]:!border-0 [&_th]:!border-b [&_th]:!border-solid [&_th]:!border-mh-rule [&_th]:!bg-mh-paper [&_th]:!px-4 [&_th]:!py-0 [&_th]:!align-middle [&_th]:!text-[11.5px] [&_th]:!font-bold [&_th]:uppercase [&_th]:tracking-[0.05em] [&_th]:!text-mh-muted [&_td]:!border-0 [&_td]:!border-b [&_td]:!border-solid [&_td]:!border-mh-rule [&_td]:!px-4 [&_td]:!py-2.5 [&_td]:!align-middle [&_td]:text-mh-slate [&_tr:nth-child(n)]:!bg-white [&_tbody_tr:nth-child(n):hover]:!bg-mh-paper [&_tbody_tr:last-child_td]:!border-b-0";

export default function TenantsListPage() {
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [filteredTenants, setFilteredTenants] = useState<Tenant[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [selectedTenant, setSelectedTenant] = useState<Tenant | null>(null);
  const { toast } = useToast();
  const navigate = useNavigate();

  const fetchTenants = async () => {
    try {
      setLoading(true);
      const data = await listTenants();
      setTenants(data);
      setFilteredTenants(data);
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTenants();
  }, []);

  useEffect(() => {
    if (!searchQuery) {
      setFilteredTenants(tenants);
      return;
    }
    const q = searchQuery.toLowerCase();
    setFilteredTenants(
      tenants.filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          t.slug.toLowerCase().includes(q) ||
          (t.contact_email || '').toLowerCase().includes(q)
      )
    );
  }, [searchQuery, tenants]);

  const handleDelete = async () => {
    if (!selectedTenant) return;
    try {
      await deleteTenant(selectedTenant.id);
      toast({ title: 'Tenant deactivated', description: `${selectedTenant.name} has been deactivated.` });
      setIsDeleteDialogOpen(false);
      setSelectedTenant(null);
      fetchTenants();
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    }
  };

  return (
    <PersistentDashboardLayout>
      <div className="space-y-6">
        <BackToDashboardButton />

        <div className="flex flex-wrap justify-between items-center gap-3">
          <div>
            <h1 className="flex items-center gap-3 text-2xl font-extrabold tracking-[-0.02em] text-mh-graphite">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-mh-tint text-mh-teal" aria-hidden="true"><Building2 className="h-5 w-5" /></span>
              Tenants
            </h1>
            <p className="text-sm text-mh-muted mt-1 sm:pl-[52px]">Manage white-label tenant organizations</p>
          </div>
          <Button onClick={() => navigate('/dashboard/tenants/new')} className="h-10 gap-2 rounded-lg bg-mh-teal font-bold text-white hover:bg-[#075985]">
            <PlusCircle className="h-4 w-4" />
            New Tenant
          </Button>
        </div>

        <Card className="overflow-hidden rounded-[10px] border-mh-rule p-0 shadow-none">
          <div className="flex items-center gap-2 border-b border-mh-rule p-3">
            <Search className="h-4 w-4 shrink-0 text-mh-muted" />
            <Input
              placeholder="Search tenants..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-10 max-w-sm rounded-lg"
            />
          </div>

          {loading ? (
            <div className="flex justify-center py-8">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-mh-teal" />
            </div>
          ) : (
            <Table className={DASH_TABLE}>
              <TableHeader>
                <TableRow>
                  <TableHead>Logo</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Subdomain</TableHead>
                  <TableHead>Contact</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="!text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredTenants.map((tenant) => (
                  <TableRow key={tenant.id}>
                    <TableCell>
                      {tenant.logo_url ? (
                        <img src={tenant.logo_url} alt={tenant.name} className="h-8 w-8 object-contain rounded" />
                      ) : (
                        <div className="h-8 w-8 rounded-lg bg-mh-desk flex items-center justify-center">
                          <Building2 className="h-4 w-4 text-mh-muted" />
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="font-semibold !text-mh-graphite">{tenant.name}</TableCell>
                    <TableCell>
                      <span className="flex items-center gap-1 font-mono text-[13px] text-mh-muted">
                        <Globe className="h-3 w-3" />
                        {tenant.slug}.micronshub.eu
                      </span>
                    </TableCell>
                    <TableCell className="text-sm">{tenant.contact_email || '—'}</TableCell>
                    <TableCell>
                      <Badge variant={tenant.is_active ? 'default' : 'secondary'} className={tenant.is_active ? PILL_OK : PILL_NEUTRAL}>
                        {tenant.is_active ? 'Active' : 'Inactive'}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-xs">
                      {format(new Date(tenant.created_at), 'dd MMM yyyy')}
                    </TableCell>
                    <TableCell className="!text-right">
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => navigate(`/dashboard/tenants/${tenant.id}`)}
                        >
                          <PencilIcon className="h-4 w-4" />
                        </Button>
                        {tenant.id !== DEFAULT_TENANT_ID && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="text-mh-problem hover:bg-[#FEF2F2] hover:text-mh-problem"
                            onClick={() => {
                              setSelectedTenant(tenant);
                              setIsDeleteDialogOpen(true);
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {filteredTenants.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center text-mh-muted py-8">
                      No tenants found
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          )}
        </Card>

        <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Deactivate Tenant</DialogTitle>
              <DialogDescription>
                Are you sure you want to deactivate <strong>{selectedTenant?.name}</strong>?
                Their subdomain will stop working but data will be preserved.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsDeleteDialogOpen(false)}>Cancel</Button>
              <Button variant="destructive" onClick={handleDelete}>Deactivate</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </PersistentDashboardLayout>
  );
}

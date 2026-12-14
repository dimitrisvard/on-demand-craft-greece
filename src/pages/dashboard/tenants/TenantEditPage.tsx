import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/components/ui/use-toast';
import { BackToDashboardButton } from '@/components/dashboard/BackToDashboardButton';
import PersistentDashboardLayout from '@/components/dashboard/PersistentDashboardLayout';
import { ArrowLeft, Save, Upload, Settings2, Globe, Palette, FileText, Sparkles, Link2, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import {
  getTenant, createTenant, updateTenant, uploadTenantLogo, uploadTenantFavicon,
  getCapabilitiesRegistry, getTenantCapabilities, updateTenantCapabilities,
  getQuoteFieldsRegistry, getTenantQuoteFields, updateTenantQuoteFields,
  verifyTenantDomain,
} from '@/utils/tenantApi';
import { CustomDomainInstructions, DOMAIN_NOT_REACHABLE } from '@/components/tenants/CustomDomainInstructions';
import { supabase } from '@/integrations/supabase/client';
import { Eye, EyeOff, Mail, Lock } from 'lucide-react';
import type {
  Tenant, TenantInsert, TenantUpdate, CapabilityRegistry,
  TenantCapability, QuoteFieldRegistry, TenantQuoteField,
} from '@/types/tenant';
import TenantCapabilitiesTab from '@/components/tenants/TenantCapabilitiesTab';
import TenantQuoteFieldsTab from '@/components/tenants/TenantQuoteFieldsTab';
import TenantPagesTab from '@/components/tenants/TenantPagesTab';

const TAB_CLASS = "min-h-[44px] shrink-0 gap-1.5 rounded-none border-b-2 border-transparent bg-transparent px-3.5 font-semibold text-mh-muted shadow-none data-[state=active]:border-mh-teal data-[state=active]:bg-transparent data-[state=active]:text-mh-graphite data-[state=active]:shadow-none";

export default function TenantEditPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === 'new';
  const navigate = useNavigate();
  const { toast } = useToast();

  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [domainChecking, setDomainChecking] = useState(false);
  const [form, setForm] = useState<TenantInsert & { id?: string; domain_verified?: boolean }>({
    slug: '',
    name: '',
    logo_url: null,
    favicon_url: null,
    primary_color: '#2563EB',
    secondary_color: '#1E40AF',
    welcome_message: null,
    contact_email: null,
    contact_phone: null,
    address: null,
    website: null,
    custom_domain: null,
    is_active: true,
    domain_verified: false,
  });

  // Tenant admin credentials (only for new tenants)
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);

  // Capabilities state
  const [capRegistry, setCapRegistry] = useState<CapabilityRegistry[]>([]);
  const [tenantCaps, setTenantCaps] = useState<TenantCapability[]>([]);
  const [fieldRegistry, setFieldRegistry] = useState<QuoteFieldRegistry[]>([]);
  const [tenantFields, setTenantFields] = useState<TenantQuoteField[]>([]);

  useEffect(() => {
    if (!isNew && id) {
      loadTenant(id);
    }
    loadRegistries();
  }, [id]);

  const loadTenant = async (tenantId: string) => {
    try {
      setLoading(true);
      const tenant = await getTenant(tenantId);
      setForm({
        id: tenant.id,
        slug: tenant.slug,
        name: tenant.name,
        logo_url: tenant.logo_url,
        favicon_url: tenant.favicon_url,
        primary_color: tenant.primary_color,
        secondary_color: tenant.secondary_color,
        welcome_message: tenant.welcome_message,
        contact_email: tenant.contact_email,
        contact_phone: tenant.contact_phone,
        address: tenant.address,
        website: tenant.website,
        custom_domain: tenant.custom_domain,
        domain_verified: tenant.domain_verified,
        is_active: tenant.is_active,
      });
      const [caps, fields] = await Promise.all([
        getTenantCapabilities(tenantId),
        getTenantQuoteFields(tenantId),
      ]);
      setTenantCaps(caps);
      setTenantFields(fields);
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  const loadRegistries = async () => {
    try {
      const [caps, fields] = await Promise.all([
        getCapabilitiesRegistry(),
        getQuoteFieldsRegistry(),
      ]);
      setCapRegistry(caps);
      setFieldRegistry(fields);
    } catch (error: any) {
      console.error('Failed to load registries:', error);
    }
  };

  const handleSave = async () => {
    if (!form.name || !form.slug) {
      toast({ title: 'Validation', description: 'Name and slug are required', variant: 'destructive' });
      return;
    }

    // Validate slug format
    if (!/^[a-z0-9-]+$/.test(form.slug)) {
      toast({ title: 'Validation', description: 'Slug must contain only lowercase letters, numbers, and hyphens', variant: 'destructive' });
      return;
    }

    try {
      setSaving(true);

      if (isNew) {
        const tenant = await createTenant({
          slug: form.slug,
          name: form.name,
          logo_url: form.logo_url,
          favicon_url: form.favicon_url,
          primary_color: form.primary_color,
          secondary_color: form.secondary_color,
          welcome_message: form.welcome_message,
          contact_email: form.contact_email,
          contact_phone: form.contact_phone,
          address: form.address,
          website: form.website,
          custom_domain: form.custom_domain || null,
          is_active: form.is_active,
        });

        // Create admin user for this tenant if credentials provided
        if (adminEmail && adminPassword) {
          try {
            // Save current super_admin session before signUp (which switches session)
            const { data: currentSession } = await supabase.auth.getSession();

            // Create the auth user via Supabase
            const { data: authData, error: authError } = await supabase.auth.signUp({
              email: adminEmail,
              password: adminPassword,
              options: {
                data: {
                  first_name: form.name,
                  last_name: 'Admin',
                  company_name: form.name,
                },
              },
            });

            if (authError) throw authError;

            // Restore the super_admin session so subsequent operations work
            if (currentSession.session) {
              await supabase.auth.setSession({
                access_token: currentSession.session.access_token,
                refresh_token: currentSession.session.refresh_token,
              });
            }

            if (authData.user) {
              // Assign tenant_admin role in user_tenant_roles (now running as super_admin again)
              const { error: roleError } = await supabase
                .from('user_tenant_roles')
                .insert({
                  user_id: authData.user.id,
                  tenant_id: tenant.id,
                  role: 'tenant_admin',
                });

              if (roleError) {
                console.error('Error assigning tenant admin role:', roleError);
                toast({ title: 'Warning', description: `Tenant created but admin role assignment failed: ${roleError.message}`, variant: 'destructive' });
              } else {
                toast({ title: 'Admin Created', description: `Admin account created for ${adminEmail}` });
              }
            }
          } catch (adminError: any) {
            console.error('Error creating tenant admin:', adminError);
            toast({ title: 'Warning', description: `Tenant created but admin account creation failed: ${adminError.message}`, variant: 'destructive' });
          }
        }

        toast({ title: 'Created', description: `${tenant.name} created successfully` });
        navigate(`/dashboard/tenants/${tenant.id}`);
      } else if (id) {
        const updates: TenantUpdate = {
          name: form.name,
          logo_url: form.logo_url,
          favicon_url: form.favicon_url,
          primary_color: form.primary_color,
          secondary_color: form.secondary_color,
          welcome_message: form.welcome_message,
          contact_email: form.contact_email,
          contact_phone: form.contact_phone,
          address: form.address,
          website: form.website,
          custom_domain: form.custom_domain || null,
          is_active: form.is_active,
        };
        await updateTenant(id, updates);
        toast({ title: 'Updated', description: `${form.name} updated successfully` });
      }
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !form.slug) return;

    try {
      const url = await uploadTenantLogo(form.slug, file);
      setForm((prev) => ({ ...prev, logo_url: url }));
      toast({ title: 'Logo uploaded' });
    } catch (error: any) {
      toast({ title: 'Upload failed', description: error.message, variant: 'destructive' });
    }
  };

  const handleFaviconUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !form.slug) return;

    try {
      const url = await uploadTenantFavicon(form.slug, file);
      setForm((prev) => ({ ...prev, favicon_url: url }));
      toast({ title: 'Favicon uploaded' });
    } catch (error: any) {
      toast({ title: 'Upload failed', description: error.message, variant: 'destructive' });
    }
  };

  const handleCapabilitiesUpdate = async (
    caps: { capability: string; is_enabled: boolean; sort_order: number }[]
  ) => {
    if (!id || isNew) return;
    try {
      await updateTenantCapabilities(id, caps);
      const updated = await getTenantCapabilities(id);
      setTenantCaps(updated);
      toast({ title: 'Capabilities updated' });
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    }
  };

  const handleQuoteFieldsUpdate = async (
    fields: { capability: string; field_key: string; is_visible: boolean; is_required: boolean; sort_order: number }[]
  ) => {
    if (!id || isNew) return;
    try {
      await updateTenantQuoteFields(id, fields);
      const updated = await getTenantQuoteFields(id);
      setTenantFields(updated);
      toast({ title: 'Quote fields updated' });
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    }
  };

  if (loading) {
    return (
      <PersistentDashboardLayout>
        <div className="flex justify-center py-16">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-mh-teal" />
        </div>
      </PersistentDashboardLayout>
    );
  }

  return (
    <PersistentDashboardLayout>
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="sm" className="h-9 shrink-0 rounded-lg font-semibold text-mh-muted hover:bg-mh-desk hover:text-mh-graphite" onClick={() => navigate('/dashboard/tenants')}>
            <ArrowLeft className="h-4 w-4 mr-1" />
            Back
          </Button>
          <div>
            <h1 className="text-2xl font-extrabold tracking-[-0.02em] text-mh-graphite">
              {isNew ? 'Create New Tenant' : `Edit: ${form.name}`}
            </h1>
            {!isNew && (
              <p className="font-mono text-mh-muted text-[13px]">
                {form.slug}.micronshub.eu
              </p>
            )}
          </div>
        </div>

        <Tabs defaultValue="general">
          <TabsList className="flex h-auto w-full justify-start overflow-x-auto rounded-none border-b border-mh-rule bg-transparent p-0">
            <TabsTrigger value="general" className={TAB_CLASS}>
              <Globe className="h-4 w-4" /> General
            </TabsTrigger>
            <TabsTrigger value="capabilities" className={TAB_CLASS} disabled={isNew}>
              <Settings2 className="h-4 w-4" /> Capabilities
            </TabsTrigger>
            <TabsTrigger value="fields" className={TAB_CLASS} disabled={isNew}>
              <FileText className="h-4 w-4" /> Quote Fields
            </TabsTrigger>
            <TabsTrigger value="pages" className={TAB_CLASS} disabled={isNew}>
              <Sparkles className="h-4 w-4" /> AI Pages
            </TabsTrigger>
          </TabsList>

          {/* Tab 1: General Info */}
          <TabsContent value="general">
            <div className="grid gap-6 md:grid-cols-2">
              <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
                <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
                  <CardTitle className="text-base font-bold text-mh-graphite">Basic Information</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 p-4 sm:p-5">
                  <div>
                    <Label className="font-semibold text-mh-graphite">Tenant Name *</Label>
                    <Input
                      value={form.name}
                      onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                      placeholder="ACME Manufacturing"
                    />
                  </div>
                  <div>
                    <Label className="font-semibold text-mh-graphite">Subdomain Slug *</Label>
                    <div className="flex items-center gap-1">
                      <Input
                        value={form.slug}
                        onChange={(e) => setForm((prev) => ({ ...prev, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') }))}
                        placeholder="acme"
                        disabled={!isNew}
                        className="h-10 max-w-48 rounded-lg"
                      />
                      <span className="font-mono text-mh-muted text-sm">.micronshub.eu</span>
                    </div>
                    {!isNew && (
                      <p className="text-xs text-mh-muted mt-1">Slug cannot be changed after creation</p>
                    )}
                  </div>
                  <div>
                    <Label className="font-semibold text-mh-graphite">Welcome Message</Label>
                    <Textarea
                      value={form.welcome_message || ''}
                      onChange={(e) => setForm((prev) => ({ ...prev, welcome_message: e.target.value || null }))}
                      placeholder="Welcome to ACME Manufacturing"
                      rows={2}
                    />
                  </div>
                  <div className="flex items-center gap-3">
                    <Switch
                      checked={form.is_active}
                      onCheckedChange={(checked) => setForm((prev) => ({ ...prev, is_active: checked }))}
                    />
                    <Label className="font-semibold text-mh-graphite">Active</Label>
                    <Badge variant={form.is_active ? 'default' : 'secondary'} className={`gap-1.5 rounded-full border-transparent font-bold before:h-1.5 before:w-1.5 before:rounded-full before:bg-current before:content-[''] ${form.is_active ? 'bg-[#ECFDF5] text-mh-ok hover:bg-[#ECFDF5]' : 'bg-mh-desk text-mh-slate hover:bg-mh-desk'}`}>
                      {form.is_active ? 'Active' : 'Inactive'}
                    </Badge>
                  </div>
                </CardContent>
              </Card>

              <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
                <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
                  <CardTitle className="text-base font-bold text-mh-graphite">Contact Details</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 p-4 sm:p-5">
                  <div>
                    <Label className="font-semibold text-mh-graphite">Contact Email</Label>
                    <Input
                      type="email"
                      value={form.contact_email || ''}
                      onChange={(e) => setForm((prev) => ({ ...prev, contact_email: e.target.value || null }))}
                      placeholder="admin@acme.com"
                    />
                  </div>
                  <div>
                    <Label className="font-semibold text-mh-graphite">Contact Phone</Label>
                    <Input
                      value={form.contact_phone || ''}
                      onChange={(e) => setForm((prev) => ({ ...prev, contact_phone: e.target.value || null }))}
                      placeholder="+30 210 xxxxxxx"
                    />
                  </div>
                  <div>
                    <Label className="font-semibold text-mh-graphite">Address</Label>
                    <Textarea
                      value={form.address || ''}
                      onChange={(e) => setForm((prev) => ({ ...prev, address: e.target.value || null }))}
                      placeholder="123 Industrial Ave, Athens"
                      rows={2}
                    />
                  </div>
                  <div>
                    <Label className="font-semibold text-mh-graphite">Website</Label>
                    <Input
                      value={form.website || ''}
                      onChange={(e) => setForm((prev) => ({ ...prev, website: e.target.value || null }))}
                      placeholder="https://acme.com"
                    />
                  </div>
                </CardContent>
              </Card>

              {/* Admin Credentials - Only shown for new tenants */}
              {isNew && (
                <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
                  <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
                    <CardTitle className="text-base font-bold text-mh-graphite flex items-center gap-2">
                      <Lock className="h-5 w-5 text-mh-teal" /> Tenant Admin Account
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4 p-4 sm:p-5">
                    <p className="text-sm text-mh-muted">
                      Create a login account for the tenant administrator. They will have access to the dashboard
                      (Management, Operations, System) but not to Lead Monitor or Content sections.
                    </p>
                    <div>
                      <Label className="font-semibold text-mh-graphite">Admin Email</Label>
                      <div className="relative">
                        <Mail className="absolute left-3 top-2.5 h-4 w-4 text-mh-muted" />
                        <Input
                          type="email"
                          value={adminEmail}
                          onChange={(e) => setAdminEmail(e.target.value)}
                          placeholder="admin@tenant-company.com"
                          className="pl-9"
                        />
                      </div>
                    </div>
                    <div>
                      <Label className="font-semibold text-mh-graphite">Admin Password</Label>
                      <div className="relative">
                        <Lock className="absolute left-3 top-2.5 h-4 w-4 text-mh-muted" />
                        <Input
                          type={showAdminPassword ? 'text' : 'password'}
                          value={adminPassword}
                          onChange={(e) => setAdminPassword(e.target.value)}
                          placeholder="Min. 6 characters"
                          className="pl-9"
                        />
                        <button
                          type="button"
                          onClick={() => setShowAdminPassword(!showAdminPassword)}
                          className="absolute right-3 top-2.5"
                        >
                          {showAdminPassword ? (
                            <EyeOff className="h-4 w-4 text-mh-muted" />
                          ) : (
                            <Eye className="h-4 w-4 text-mh-muted" />
                          )}
                        </button>
                      </div>
                      <p className="text-xs text-mh-muted mt-1">
                        Password must be at least 6 characters
                      </p>
                    </div>
                  </CardContent>
                </Card>
              )}

              <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
                <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
                  <CardTitle className="text-base font-bold text-mh-graphite flex items-center gap-2">
                    <Palette className="h-5 w-5 text-mh-teal" /> Branding
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 p-4 sm:p-5">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <Label className="font-semibold text-mh-graphite">Primary Color</Label>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={form.primary_color || '#2563EB'}
                          onChange={(e) => setForm((prev) => ({ ...prev, primary_color: e.target.value }))}
                          className="w-10 h-10 shrink-0 rounded-lg border border-mh-rule cursor-pointer"
                        />
                        <Input
                          value={form.primary_color || '#2563EB'}
                          onChange={(e) => setForm((prev) => ({ ...prev, primary_color: e.target.value }))}
                          className="h-10 rounded-lg font-mono text-sm"
                        />
                      </div>
                    </div>
                    <div>
                      <Label className="font-semibold text-mh-graphite">Secondary Color</Label>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={form.secondary_color || '#1E40AF'}
                          onChange={(e) => setForm((prev) => ({ ...prev, secondary_color: e.target.value }))}
                          className="w-10 h-10 shrink-0 rounded-lg border border-mh-rule cursor-pointer"
                        />
                        <Input
                          value={form.secondary_color || '#1E40AF'}
                          onChange={(e) => setForm((prev) => ({ ...prev, secondary_color: e.target.value }))}
                          className="h-10 rounded-lg font-mono text-sm"
                        />
                      </div>
                    </div>
                  </div>
                  <div>
                    <Label className="font-semibold text-mh-graphite">Logo</Label>
                    <div className="flex items-center gap-4">
                      {form.logo_url && (
                        <img src={form.logo_url} alt="Logo" className="h-12 object-contain rounded-lg border border-mh-rule p-1" />
                      )}
                      <label className="cursor-pointer">
                        <div className="flex h-10 items-center gap-2 px-3 border border-mh-rule-strong rounded-lg bg-white font-semibold text-mh-graphite hover:bg-mh-desk text-sm">
                          <Upload className="h-4 w-4" /> Upload Logo
                        </div>
                        <input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" onChange={handleLogoUpload} className="hidden" />
                      </label>
                    </div>
                    <p className="text-xs text-mh-muted mt-1">PNG, SVG, or WebP. Max 2MB.</p>
                  </div>
                  <div>
                    <Label className="font-semibold text-mh-graphite">Favicon</Label>
                    <div className="flex items-center gap-4">
                      {form.favicon_url && (
                        <img src={form.favicon_url} alt="Favicon" className="h-8 w-8 object-contain rounded-lg border border-mh-rule p-1" />
                      )}
                      <label className="cursor-pointer">
                        <div className="flex h-10 items-center gap-2 px-3 border border-mh-rule-strong rounded-lg bg-white font-semibold text-mh-graphite hover:bg-mh-desk text-sm">
                          <Upload className="h-4 w-4" /> Upload Favicon
                        </div>
                        <input type="file" accept="image/png,image/x-icon,image/svg+xml" onChange={handleFaviconUpload} className="hidden" />
                      </label>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
                <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
                  <CardTitle className="text-base font-bold text-mh-graphite">Preview</CardTitle>
                </CardHeader>
                <CardContent className="p-4 sm:p-5">
                  <div
                    className="rounded-lg border border-mh-rule p-6 space-y-3"
                    style={{ borderColor: form.primary_color || '#2563EB' }}
                  >
                    <div className="flex items-center gap-3">
                      {form.logo_url ? (
                        <img src={form.logo_url} alt="" className="h-8 object-contain" />
                      ) : (
                        <div
                          className="h-8 w-8 rounded flex items-center justify-center text-white font-bold text-sm"
                          style={{ backgroundColor: form.primary_color || '#2563EB' }}
                        >
                          {(form.name || 'T')[0].toUpperCase()}
                        </div>
                      )}
                      <span className="font-semibold">{form.name || 'Tenant Name'}</span>
                    </div>
                    <p className="text-sm text-mh-muted">
                      {form.welcome_message || 'Welcome message preview'}
                    </p>
                    <div className="flex gap-2">
                      <div
                        className="px-4 py-2 rounded text-white text-sm font-medium"
                        style={{ backgroundColor: form.primary_color || '#2563EB' }}
                      >
                        Get Quote
                      </div>
                      <div
                        className="px-4 py-2 rounded text-white text-sm font-medium"
                        style={{ backgroundColor: form.secondary_color || '#1E40AF' }}
                      >
                        Learn More
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Custom Domain — full width below the 2-col grid */}
            <Card className="mt-6 overflow-hidden rounded-[10px] border-mh-rule shadow-none">
              <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
                <CardTitle className="text-base font-bold text-mh-graphite flex items-center gap-2">
                  <Link2 className="h-5 w-5 text-mh-teal" /> Custom Domain
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 p-4 sm:p-5">
                <div>
                  <Label className="font-semibold text-mh-graphite">Custom Domain</Label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      value={form.custom_domain || ''}
                      onChange={(e) => setForm((prev) => ({ ...prev, custom_domain: e.target.value.toLowerCase().trim() || null }))}
                      placeholder="www.laserkritis.gr"
                      className="h-10 min-w-[220px] flex-1 rounded-lg sm:max-w-sm"
                    />
                    {form.custom_domain && (
                      <Badge variant={form.domain_verified ? 'default' : 'outline'} className={`gap-1 rounded-full font-bold ${form.domain_verified ? "border-transparent bg-[#ECFDF5] text-mh-ok hover:bg-[#ECFDF5]" : "border-transparent bg-[#FFFBEB] text-[#92400E]"}`}>
                        {form.domain_verified
                          ? <><CheckCircle2 className="h-3 w-3" /> Verified</>
                          : <><AlertCircle className="h-3 w-3" /> Pending</>}
                      </Badge>
                    )}
                    {form.custom_domain && !isNew && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={domainChecking}
                        onClick={async () => {
                          if (!form.custom_domain) return;
                          setDomainChecking(true);
                          try {
                            const ok = await verifyTenantDomain(form.custom_domain);
                            if (ok && id) {
                              await updateTenant(id, { domain_verified: true });
                              setForm((prev) => ({ ...prev, domain_verified: true }));
                              toast({ title: 'Domain verified', description: `${form.custom_domain} is reachable.` });
                            } else {
                              toast({ title: 'Domain not reachable', description: DOMAIN_NOT_REACHABLE, variant: 'destructive' });
                            }
                          } catch {
                            toast({ title: 'Check failed', variant: 'destructive' });
                          } finally {
                            setDomainChecking(false);
                          }
                        }}
                        className="h-10 gap-1 rounded-lg border-mh-rule-strong font-semibold text-mh-graphite"
                      >
                        {domainChecking ? <Loader2 className="h-3 w-3 animate-spin" /> : <Globe className="h-3 w-3" />}
                        Check DNS
                      </Button>
                    )}
                  </div>
                  <p className="text-xs text-mh-muted mt-1">
                    Optional. Allows this tenant to be accessed via their own domain instead of {form.slug || 'slug'}.micronshub.eu
                  </p>
                </div>

                {form.custom_domain && (
                  <CustomDomainInstructions slug={form.slug} customDomain={form.custom_domain} />
                )}
              </CardContent>
            </Card>

            <div className="flex justify-end mt-6">
              <Button onClick={handleSave} disabled={saving} className="h-10 gap-2 rounded-lg bg-mh-teal font-bold text-white hover:bg-[#075985]">
                <Save className="h-4 w-4" />
                {saving ? 'Saving...' : isNew ? 'Create Tenant' : 'Save Changes'}
              </Button>
            </div>
          </TabsContent>

          {/* Tab 2: Capabilities */}
          <TabsContent value="capabilities">
            <TenantCapabilitiesTab
              capRegistry={capRegistry}
              tenantCaps={tenantCaps}
              onSave={handleCapabilitiesUpdate}
            />
          </TabsContent>

          {/* Tab 3: Quote Fields */}
          <TabsContent value="fields">
            <TenantQuoteFieldsTab
              capRegistry={capRegistry}
              tenantCaps={tenantCaps}
              fieldRegistry={fieldRegistry}
              tenantFields={tenantFields}
              onSave={handleQuoteFieldsUpdate}
            />
          </TabsContent>

          {/* Tab 4: AI Pages */}
          <TabsContent value="pages">
            {id && !isNew && <TenantPagesTab tenantId={id} tenantName={form.name} />}
          </TabsContent>
        </Tabs>
      </div>
    </PersistentDashboardLayout>
  );
}

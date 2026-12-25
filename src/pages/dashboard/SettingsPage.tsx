import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import PersistentDashboardLayout from '@/components/dashboard/PersistentDashboardLayout';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Settings, Globe, RefreshCw, CheckCircle, ExternalLink, FileText, AlertCircle, Plug, Eye, EyeOff, Save } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { dataBaseUrl } from '@/integrations/supabase/data-url';
import { Badge } from '@/components/ui/badge';
import GoogleConnectionCard from '@/components/dashboard/GoogleConnectionCard';
import ImpressumSettingsForm from '@/components/dashboard/ImpressumSettingsForm';

// ── Integration settings stored in Supabase app_settings table ──────────────

interface AppSetting {
  key: string;
  value: string | null;
  description: string | null;
  is_secret: boolean;
}

const INTEGRATION_KEYS = [
  'apollo_api_key',
  'apollo_base_url',
  'reddit_client_id',
  'reddit_client_secret',
  'reddit_user_agent',
  'telegram_bot_token',
  'telegram_chat_id',
  'resend_api_key',
  'eu_procurement_countries',
  'scraper_request_delay_ms',
] as const;

const SETTING_LABELS: Record<string, string> = {
  apollo_api_key: 'Apollo.io API Key',
  apollo_base_url: 'Apollo.io Base URL',
  reddit_client_id: 'Reddit Client ID',
  reddit_client_secret: 'Reddit Client Secret',
  reddit_user_agent: 'Reddit User-Agent',
  telegram_bot_token: 'Telegram Bot Token',
  telegram_chat_id: 'Telegram Chat ID',
  resend_api_key: 'Resend API Key',
  eu_procurement_countries: 'EU Tender Countries (ISO codes)',
  scraper_request_delay_ms: 'Scraper Delay (ms)',
};

// ────────────────────────────────────────────────────────────────────────────

interface SitemapResult {
  stats: {
    type: string;
    urls: number;
    languages: number;
    articles: number;
    monitoredUrlsSynced?: number;
  };
  storage: {
    uploaded: Array<{
      filename: string;
      publicUrl: string | null;
      success: boolean;
    }>;
  };
}

const SETTINGS_TABS = ['account', 'integrations', 'seo', 'legal', 'notifications', 'security', 'appearance'] as const;

const TAB_CLASS = "min-h-[44px] shrink-0 rounded-none border-b-2 border-transparent bg-transparent px-3.5 font-semibold text-mh-muted shadow-none data-[state=active]:border-mh-teal data-[state=active]:bg-transparent data-[state=active]:text-mh-graphite data-[state=active]:shadow-none";

const SettingsPage = () => {
  const { user } = useAuth();
  // The tab follows ?tab= so the dashboard menu can open Account, Company and legal, Notifications, Integrations.
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const tab = (SETTINGS_TABS as readonly string[]).includes(tabParam ?? '') ? (tabParam as string) : 'account';
  const setTab = (v: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', v);
    setSearchParams(next, { replace: true });
  };
  const { toast } = useToast();
  const [generatingSitemap, setGeneratingSitemap] = useState(false);
  const [sitemapResult, setSitemapResult] = useState<SitemapResult | null>(null);

  // ── Integration settings state ──────────────────────────────────────────
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [revealedKeys, setRevealedKeys] = useState<Set<string>>(new Set());
  const [settingsMeta, setSettingsMeta] = useState<Record<string, AppSetting>>({});

  const loadSettings = useCallback(async () => {
    setLoadingSettings(true);
    try {
      const { data, error } = await supabase
        .from('app_settings')
        .select('key, value, description, is_secret')
        .in('key', INTEGRATION_KEYS as unknown as string[]);

      if (error) throw error;

      const map: Record<string, string> = {};
      const meta: Record<string, AppSetting> = {};
      (data ?? []).forEach((row: AppSetting) => {
        map[row.key] = row.value ?? '';
        meta[row.key] = row;
      });
      setSettings(map);
      setSettingsMeta(meta);
    } catch (err: any) {
      toast({ title: 'Failed to load integration settings', description: err.message, variant: 'destructive' });
    } finally {
      setLoadingSettings(false);
    }
  }, [toast]);

  useEffect(() => { loadSettings(); }, [loadSettings]);

  const saveSettings = async () => {
    setSavingSettings(true);
    try {
      const upserts = Object.entries(settings).map(([key, value]) => ({
        key,
        value: value || null,
        updated_at: new Date().toISOString(),
      }));

      const { error } = await supabase
        .from('app_settings')
        .upsert(upserts, { onConflict: 'key' });

      if (error) throw error;

      toast({ title: 'Integration settings saved', description: 'All API keys and config values have been saved.' });
    } catch (err: any) {
      toast({ title: 'Failed to save settings', description: err.message, variant: 'destructive' });
    } finally {
      setSavingSettings(false);
    }
  };

  const toggleReveal = (key: string) => {
    setRevealedKeys(prev => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  };
  // ────────────────────────────────────────────────────────────────────────

  const handleGenerateSitemap = async () => {
    setGeneratingSitemap(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;

      if (!token) {
        throw new Error("You must be logged in to generate sitemaps");
      }

      // Generate single complete sitemap (SEO-perfect format) and save to storage
      const response = await fetch(
        `${dataBaseUrl()}/functions/v1/generate-sitemap?type=complete`,
        {
          method: "GET",
          headers: {
            "Authorization": `Bearer ${token}`,
          },
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Sitemap generation failed");
      }

      setSitemapResult(result);

      if (result.storage?.uploaded?.[0]?.success) {
        toast({
          title: "Sitemap Generated Successfully",
          description: `Generated sitemap with ${result.stats.urls} URLs across ${result.stats.languages} languages. ${result.stats.articles} articles included.`,
        });
      } else {
        toast({
          title: "Sitemap Generation Failed",
          description: result.error || "Failed to generate and save sitemap.",
          variant: "destructive",
        });
      }
    } catch (error: any) {
      console.error("Sitemap generation error:", error);
      toast({
        title: "Sitemap Generation Failed",
        description: error.message || "Failed to generate sitemap. Please try again.",
        variant: "destructive",
      });
    } finally {
      setGeneratingSitemap(false);
    }
  };

  return (
    <PersistentDashboardLayout>
      <div className="space-y-6 w-full">
        <div className="flex flex-col gap-1">
          <h1 className="flex items-center gap-3 text-2xl font-extrabold tracking-[-0.02em] text-mh-graphite">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-mh-tint text-mh-teal" aria-hidden="true"><Settings className="h-5 w-5" /></span>
            Settings
          </h1>
          <p className="text-sm text-mh-muted sm:pl-[52px]">Manage your account settings and preferences.</p>
        </div>

        <Tabs value={tab} onValueChange={setTab} className="w-full">
          <TabsList className="flex h-auto w-full justify-start overflow-x-auto rounded-none border-b border-mh-rule bg-transparent p-0">
            <TabsTrigger className={TAB_CLASS} value="account">Account</TabsTrigger>
            <TabsTrigger className={TAB_CLASS} value="integrations">Integrations</TabsTrigger>
            <TabsTrigger className={TAB_CLASS} value="seo">SEO & Sitemap</TabsTrigger>
            <TabsTrigger className={TAB_CLASS} value="legal">Legal Notice</TabsTrigger>
            <TabsTrigger className={TAB_CLASS} value="notifications">Notifications</TabsTrigger>
            <TabsTrigger className={TAB_CLASS} value="security">Security</TabsTrigger>
            <TabsTrigger className={TAB_CLASS} value="appearance">Appearance</TabsTrigger>
          </TabsList>

          <TabsContent value="account" className="space-y-4 mt-4">
            <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
              <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
                <CardTitle className="text-base font-bold text-mh-graphite">Account Information</CardTitle>
                <CardDescription>Update your account details and personal information.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 p-4 sm:p-5">
                <div className="space-y-2">
                  <Label htmlFor="email" className="font-semibold text-mh-graphite">Email</Label>
                  <Input id="email" type="email" value={user?.email || ''} disabled className="h-10 rounded-lg bg-mh-paper" />
                  <p className="text-xs text-mh-muted">Email cannot be changed</p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="role" className="font-semibold text-mh-graphite">Role</Label>
                  <Input id="role" value={user?.role?.replace('_', ' ') || 'User'} disabled className="h-10 rounded-lg bg-mh-paper capitalize" />
                </div>
                <Button className="h-10 rounded-lg bg-mh-teal font-bold text-white hover:bg-[#075985]">Save Changes</Button>
              </CardContent>
            </Card>
          </TabsContent>

          {/* ── INTEGRATIONS TAB ── */}
          <TabsContent value="integrations" className="space-y-4 mt-4">

            <GoogleConnectionCard />

            {/* Apollo.io */}
            <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
              <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
                <CardTitle className="flex items-center gap-2.5 text-base font-bold text-mh-graphite">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-mh-tint text-mh-teal" aria-hidden="true"><Plug className="h-4 w-4" /></span>
                  Apollo.io
                </CardTitle>
                <CardDescription>
                  Connect Apollo.io to enrich leads, search contacts, and push discovered companies to your CRM.
                  Get your API key at <strong>app.apollo.io → Settings → API Keys</strong>.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 p-4 sm:p-5">
                {loadingSettings ? (
                  <p className="text-sm text-mh-muted">Loading settings…</p>
                ) : (
                  <>
                    {/* Apollo-specific fields */}
                    {(['apollo_api_key', 'apollo_base_url'] as const).map(key => {
                      const meta = settingsMeta[key];
                      const isSecret = meta?.is_secret ?? (key === 'apollo_api_key');
                      const revealed = revealedKeys.has(key);
                      return (
                        <div key={key} className="space-y-1.5">
                          <Label htmlFor={key} className="font-semibold text-mh-graphite">{SETTING_LABELS[key]}</Label>
                          <div className="flex gap-2">
                            <Input
                              id={key}
                              type={isSecret && !revealed ? 'password' : 'text'}
                              placeholder={isSecret ? '••••••••••••••••' : undefined}
                              value={settings[key] ?? ''}
                              onChange={e => setSettings(prev => ({ ...prev, [key]: e.target.value }))}
                              className="h-10 rounded-lg font-mono text-sm"
                            />
                            {isSecret && (
                              <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0 rounded-lg text-mh-muted hover:bg-mh-desk hover:text-mh-graphite" onClick={() => toggleReveal(key)} type="button">
                                {revealed ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                              </Button>
                            )}
                          </div>
                          {meta?.description && (
                            <p className="text-xs text-mh-muted">{meta.description}</p>
                          )}
                        </div>
                      );
                    })}
                  </>
                )}
              </CardContent>
            </Card>

            {/* Reddit Lead Monitor */}
            <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
              <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
                <CardTitle className="flex items-center gap-2.5 text-base font-bold text-mh-graphite">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-mh-tint text-mh-teal" aria-hidden="true"><Plug className="h-4 w-4" /></span>
                  Reddit Lead Monitor
                </CardTitle>
                <CardDescription>
                  OAuth2 credentials for the Reddit API. Create an app at{' '}
                  <strong>reddit.com/prefs/apps</strong> (type: "script").
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 p-4 sm:p-5">
                {loadingSettings ? (
                  <p className="text-sm text-mh-muted">Loading settings…</p>
                ) : (
                  <>
                    {(['reddit_client_id', 'reddit_client_secret', 'reddit_user_agent'] as const).map(key => {
                      const meta = settingsMeta[key];
                      const isSecret = meta?.is_secret ?? false;
                      const revealed = revealedKeys.has(key);
                      return (
                        <div key={key} className="space-y-1.5">
                          <Label htmlFor={key} className="font-semibold text-mh-graphite">{SETTING_LABELS[key]}</Label>
                          <div className="flex gap-2">
                            <Input
                              id={key}
                              type={isSecret && !revealed ? 'password' : 'text'}
                              value={settings[key] ?? ''}
                              onChange={e => setSettings(prev => ({ ...prev, [key]: e.target.value }))}
                              className="h-10 rounded-lg font-mono text-sm"
                            />
                            {isSecret && (
                              <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0 rounded-lg text-mh-muted hover:bg-mh-desk hover:text-mh-graphite" onClick={() => toggleReveal(key)} type="button">
                                {revealed ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                              </Button>
                            )}
                          </div>
                          {meta?.description && (
                            <p className="text-xs text-mh-muted">{meta.description}</p>
                          )}
                        </div>
                      );
                    })}
                  </>
                )}
              </CardContent>
            </Card>

            {/* Telegram Notifications */}
            <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
              <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
                <CardTitle className="flex items-center gap-2.5 text-base font-bold text-mh-graphite">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-mh-tint text-mh-teal" aria-hidden="true"><Plug className="h-4 w-4" /></span>
                  Telegram Notifications
                </CardTitle>
                <CardDescription>
                  Receive instant alerts for new leads and tenders via Telegram.
                  Create a bot with <strong>@BotFather</strong>, then add it to your channel and get the chat ID.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 p-4 sm:p-5">
                {loadingSettings ? (
                  <p className="text-sm text-mh-muted">Loading settings…</p>
                ) : (
                  <>
                    {(['telegram_bot_token', 'telegram_chat_id'] as const).map(key => {
                      const meta = settingsMeta[key];
                      const isSecret = meta?.is_secret ?? (key === 'telegram_bot_token');
                      const revealed = revealedKeys.has(key);
                      return (
                        <div key={key} className="space-y-1.5">
                          <Label htmlFor={key} className="font-semibold text-mh-graphite">{SETTING_LABELS[key]}</Label>
                          <div className="flex gap-2">
                            <Input
                              id={key}
                              type={isSecret && !revealed ? 'password' : 'text'}
                              placeholder={key === 'telegram_chat_id' ? '-100xxxxxxxxxx' : undefined}
                              value={settings[key] ?? ''}
                              onChange={e => setSettings(prev => ({ ...prev, [key]: e.target.value }))}
                              className="h-10 rounded-lg font-mono text-sm"
                            />
                            {isSecret && (
                              <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0 rounded-lg text-mh-muted hover:bg-mh-desk hover:text-mh-graphite" onClick={() => toggleReveal(key)} type="button">
                                {revealed ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                              </Button>
                            )}
                          </div>
                          {meta?.description && (
                            <p className="text-xs text-mh-muted">{meta.description}</p>
                          )}
                        </div>
                      );
                    })}
                  </>
                )}
              </CardContent>
            </Card>

            {/* Email / Scraper config */}
            <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
              <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
                <CardTitle className="flex items-center gap-2.5 text-base font-bold text-mh-graphite">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-mh-tint text-mh-teal" aria-hidden="true"><Plug className="h-4 w-4" /></span>
                  Email & Scraper Config
                </CardTitle>
                <CardDescription>
                  Resend API key for transactional email, EU tender country list, and scraper rate-limit delay.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 p-4 sm:p-5">
                {loadingSettings ? (
                  <p className="text-sm text-mh-muted">Loading settings…</p>
                ) : (
                  <>
                    {(['resend_api_key', 'eu_procurement_countries', 'scraper_request_delay_ms'] as const).map(key => {
                      const meta = settingsMeta[key];
                      const isSecret = meta?.is_secret ?? (key === 'resend_api_key');
                      const revealed = revealedKeys.has(key);
                      return (
                        <div key={key} className="space-y-1.5">
                          <Label htmlFor={key} className="font-semibold text-mh-graphite">{SETTING_LABELS[key]}</Label>
                          <div className="flex gap-2">
                            <Input
                              id={key}
                              type={isSecret && !revealed ? 'password' : 'text'}
                              value={settings[key] ?? ''}
                              onChange={e => setSettings(prev => ({ ...prev, [key]: e.target.value }))}
                              className="h-10 rounded-lg font-mono text-sm"
                            />
                            {isSecret && (
                              <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0 rounded-lg text-mh-muted hover:bg-mh-desk hover:text-mh-graphite" onClick={() => toggleReveal(key)} type="button">
                                {revealed ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                              </Button>
                            )}
                          </div>
                          {meta?.description && (
                            <p className="text-xs text-mh-muted">{meta.description}</p>
                          )}
                        </div>
                      );
                    })}
                  </>
                )}
              </CardContent>
            </Card>

            {/* Save all */}
            <div className="flex justify-end">
              <Button onClick={saveSettings} disabled={savingSettings || loadingSettings} size="lg" className="h-10 rounded-lg bg-mh-teal font-bold text-white hover:bg-[#075985]">
                {savingSettings ? (
                  <><RefreshCw className="h-4 w-4 mr-2 animate-spin" />Saving…</>
                ) : (
                  <><Save className="h-4 w-4 mr-2" />Save All Integration Settings</>
                )}
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="seo" className="space-y-4 mt-4">
            <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
              <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
                <CardTitle className="flex items-center gap-2.5 text-base font-bold text-mh-graphite">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-mh-tint text-mh-teal" aria-hidden="true"><Globe className="h-4 w-4" /></span>
                  Sitemap Management
                </CardTitle>
                <CardDescription>
                  Generate and update your XML sitemaps to help search engines discover your content.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6 p-4 sm:p-5">
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">
                    <div>
                      <h4 className="font-semibold text-mh-graphite">Generate Sitemap</h4>
                      <p className="text-sm text-mh-muted">
                        Rebuilds the canonical sitemap served at /sitemap.xml with every language and page (static routes + content_pages + published blog articles). Google Search Console compatible format.
                      </p>
                    </div>
                    <Button 
                      onClick={handleGenerateSitemap} 
                      disabled={generatingSitemap}
                      className="shrink-0 h-10 rounded-lg bg-mh-teal font-bold text-white hover:bg-[#075985]"
                    >
                      {generatingSitemap ? (
                        <>
                          <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                          Generating...
                        </>
                      ) : (
                        <>
                          <RefreshCw className="h-4 w-4 mr-2" />
                          Generate & Update Sitemap
                        </>
                      )}
                    </Button>
                  </div>

                  {sitemapResult && (
                    <div className="border border-mh-rule rounded-lg p-4 bg-mh-paper space-y-4">
                      <div className="flex items-center gap-2">
                        <CheckCircle className="h-5 w-5 text-mh-ok" />
                        <span className="font-semibold text-mh-graphite">Last Generation Result</span>
                      </div>
                      
                      <div className="grid grid-cols-2 md:grid-cols-5 gap-4 text-sm">
                        <div>
                          <p className="text-mh-muted">Total URLs</p>
                          <p className="font-mono text-lg font-semibold tabular-nums text-mh-graphite">{sitemapResult.stats.urls}</p>
                        </div>
                        <div>
                          <p className="text-mh-muted">Languages</p>
                          <p className="font-mono text-lg font-semibold tabular-nums text-mh-graphite">{sitemapResult.stats.languages}</p>
                        </div>
                        <div>
                          <p className="text-mh-muted">Articles</p>
                          <p className="font-mono text-lg font-semibold tabular-nums text-mh-graphite">{sitemapResult.stats.articles}</p>
                        </div>
                        <div>
                          <p className="text-mh-muted">Monitored Synced</p>
                          <p className="font-mono text-lg font-semibold tabular-nums text-mh-graphite">{sitemapResult.stats.monitoredUrlsSynced ?? 0}</p>
                        </div>
                        <div>
                          <p className="text-mh-muted">Files Generated</p>
                          <p className="font-mono text-lg font-semibold tabular-nums text-mh-graphite">{sitemapResult.storage.uploaded.length}</p>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <p className="text-sm font-semibold text-mh-graphite">Generated Files:</p>
                        <div className="flex flex-wrap gap-2">
                          {sitemapResult.storage.uploaded.map((file, index) => (
                            <Badge 
                              key={index} 
                              variant={file.success ? "default" : "destructive"}
                              className={`flex items-center gap-1 rounded-full border-transparent font-mono font-medium ${file.success ? "bg-[#ECFDF5] text-mh-ok hover:bg-[#ECFDF5]" : "bg-[#FEF2F2] text-mh-problem hover:bg-[#FEF2F2]"}`}
                            >
                              {file.success ? (
                                <CheckCircle className="h-3 w-3" />
                              ) : (
                                <AlertCircle className="h-3 w-3" />
                              )}
                              {file.filename}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="border-t border-mh-rule pt-4 space-y-4">
                    <div>
                      <h4 className="font-semibold text-mh-graphite mb-2 flex items-center gap-2">
                        <CheckCircle className="h-4 w-4 text-mh-ok" />
                        Submit to Google Search Console
                      </h4>
                      <p className="text-sm text-mh-muted mb-2">
                        /sitemap.xml is the canonical URL (the one declared in robots.txt) and is what you should submit to Google Search Console. /sitemap-complete.xml serves the same content for backwards compatibility with older GSC submissions — keep it in GSC too if it's already there.
                      </p>
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center gap-2 p-3 bg-[#ECFDF5] dark:bg-green-950/30 rounded-lg border border-[#A7F3D0] dark:border-green-900">
                          <FileText className="h-4 w-4 text-mh-ok" />
                          <a
                            href="https://www.micronshub.eu/sitemap.xml"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-mh-ok dark:text-green-400 hover:underline flex items-center gap-1 font-medium"
                          >
                            https://www.micronshub.eu/sitemap.xml
                            <ExternalLink className="h-3 w-3" />
                          </a>
                          <Badge variant="default" className="ml-auto rounded-full border-transparent bg-mh-ok font-bold text-white hover:bg-mh-ok">canonical</Badge>
                        </div>
                        <div className="flex items-center gap-2 p-3 bg-mh-paper rounded-lg border border-mh-rule">
                          <FileText className="h-4 w-4 text-mh-muted" />
                          <a
                            href="https://www.micronshub.eu/sitemap-complete.xml"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:underline flex items-center gap-1 text-sm"
                          >
                            https://www.micronshub.eu/sitemap-complete.xml
                            <ExternalLink className="h-3 w-3" />
                          </a>
                          <Badge variant="secondary" className="ml-auto rounded-full bg-mh-desk font-bold text-mh-slate hover:bg-mh-desk">alias</Badge>
                        </div>
                      </div>
                    </div>

                    <div>
                      <p className="text-xs text-mh-muted">
                        The sitemap is automatically updated after new articles are translated. 
                        You can also manually regenerate it using the button above.
                      </p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="legal" className="space-y-4 mt-4">
            <ImpressumSettingsForm />
          </TabsContent>

          <TabsContent value="notifications" className="space-y-4 mt-4">
            <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
              <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
                <CardTitle className="text-base font-bold text-mh-graphite">Notification Preferences</CardTitle>
                <CardDescription>Configure how and when you receive notifications.</CardDescription>
              </CardHeader>
              <CardContent className="p-4 sm:p-5">
                <p className="text-mh-muted">Notification settings will be implemented here.</p>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="security" className="space-y-4 mt-4">
            <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
              <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
                <CardTitle className="text-base font-bold text-mh-graphite">Security Settings</CardTitle>
                <CardDescription>Manage your security settings and password.</CardDescription>
              </CardHeader>
              <CardContent className="p-4 sm:p-5">
                <p className="text-mh-muted">Security settings will be implemented here.</p>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="appearance" className="space-y-4 mt-4">
            <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
              <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
                <CardTitle className="text-base font-bold text-mh-graphite">Appearance</CardTitle>
                <CardDescription>Customize the appearance of your dashboard.</CardDescription>
              </CardHeader>
              <CardContent className="p-4 sm:p-5">
                <p className="text-mh-muted">Appearance settings will be implemented here.</p>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </PersistentDashboardLayout>
  );
};

export default SettingsPage;


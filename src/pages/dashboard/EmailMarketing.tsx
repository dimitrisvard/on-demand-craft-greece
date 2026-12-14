import React, { useState } from 'react';
import { Routes, Route, useNavigate, useLocation, Navigate } from 'react-router-dom';
import PersistentDashboardLayout from '@/components/dashboard/PersistentDashboardLayout';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Plus, Users, BarChart2, Mail, LayoutTemplate, Globe, Zap } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

import SubscribersTable from '@/components/dashboard/marketing/SubscribersTable';

// Placeholder components - will be implemented in subsequent steps
const SubscribersView = () => (
  <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
    <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
      <CardTitle className="text-base font-bold text-mh-graphite">Subscribers</CardTitle>
      <CardDescription>Manage your email list and subscribers.</CardDescription>
    </CardHeader>
    <CardContent className="bg-mh-paper p-3 sm:p-4">
      <SubscribersTable />
    </CardContent>
  </Card>
);

import CampaignsTable from '@/components/dashboard/marketing/CampaignsTable';

const CampaignsList = () => {
  const navigate = useNavigate();
  return (
    <div className="space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-3">
            <h2 className="text-lg font-bold text-mh-graphite">Campaigns</h2>
            <Button className="h-10 rounded-lg bg-mh-teal font-bold text-white hover:bg-[#075985]" onClick={() => navigate('/dashboard/email-marketing/campaigns/new')}>
                <Plus className="mr-2 h-4 w-4" /> New Campaign
            </Button>
        </div>
      <Card className="border-0 bg-transparent shadow-none">
        <CardContent className="p-0">
          <CampaignsTable />
        </CardContent>
      </Card>
    </div>
  );
};

import AnalyticsDashboard from '@/components/dashboard/marketing/AnalyticsDashboard';

const AnalyticsView = () => (
  <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
    <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
      <CardTitle className="text-base font-bold text-mh-graphite">Analytics Dashboard</CardTitle>
      <CardDescription>View performance metrics for your campaigns.</CardDescription>
    </CardHeader>
    <CardContent className="bg-mh-paper p-3 sm:p-5">
      <AnalyticsDashboard />
    </CardContent>
  </Card>
);

import CampaignWizard from '@/components/dashboard/marketing/CampaignWizard';

// Placeholder components - will be implemented in subsequent steps

import EmailMarketingSettings from '@/components/dashboard/marketing/EmailMarketingSettings';

const SettingsView = () => (
    <div className="space-y-4">
        <h2 className="text-lg font-bold text-mh-graphite">Settings</h2>
        <EmailMarketingSettings />
    </div>
);

import CampaignDetailsPage from './marketing/CampaignDetailsPage';
import EmailScraperView from '@/components/dashboard/marketing/EmailScraperView';
import ApolloEnrichment from '@/components/dashboard/marketing/ApolloEnrichment';

// Redesign: underline tabs as in the dashboard shell.
const TABS_LIST = "h-auto max-w-full justify-start overflow-x-auto rounded-none border-b border-mh-rule bg-transparent p-0";
const TAB_CLASS = "min-h-[44px] rounded-none border-b-2 border-transparent bg-transparent px-3.5 font-semibold text-mh-muted shadow-none data-[state=active]:border-mh-teal data-[state=active]:bg-transparent data-[state=active]:text-mh-graphite data-[state=active]:shadow-none";

const EmailMarketing = () => {
  const location = useLocation();
  const navigate = useNavigate();
  
  // Determine active tab based on path
  const getActiveTab = () => {
    const path = location.pathname;
    if (path.includes('/subscribers')) return 'subscribers';
    if (path.includes('/analytics')) return 'analytics';
    if (path.includes('/settings')) return 'settings';
    if (path.includes('/scraper')) return 'scraper';
    if (path.includes('/apollo')) return 'apollo';
    if (path.includes('/campaigns')) return 'campaigns'; // Generic for list
    return 'overview'; // Default to overview/campaigns list
  };

  const handleTabChange = (value: string) => {
    switch (value) {
      case 'overview':
        navigate('/dashboard/email-marketing');
        break;
      case 'subscribers':
        navigate('/dashboard/email-marketing/subscribers');
        break;
      case 'analytics':
        navigate('/dashboard/email-marketing/analytics');
        break;
      case 'settings':
        navigate('/dashboard/email-marketing/settings');
        break;
      case 'scraper':
        navigate('/dashboard/email-marketing/scraper');
        break;
      case 'apollo':
        navigate('/dashboard/email-marketing/apollo');
        break;
      default:
        break;
    }
  };

  // If we are in the wizard, don't show the tabs layout, just the wizard
  // or show tabs but with wizard active. 
  // Let's keep the layout simple: The main route shows tabs. 
  // Sub-routes like /campaigns/new might want full focus or can stay within tabs.
  // For now, let's keep it within the layout.

  return (
    <PersistentDashboardLayout>
      <div className="space-y-4">
        <div className="flex flex-col gap-0.5">
            <h1 className="text-2xl font-extrabold tracking-[-0.02em] text-mh-graphite">Email Marketing Hub</h1>
            <p className="text-sm text-mh-muted">Manage campaigns, subscribers, and track performance.</p>
        </div>

        <Tabs value={getActiveTab()} onValueChange={handleTabChange} className="space-y-4">
          <TabsList className={TABS_LIST}>
            <TabsTrigger value="overview" className={`flex items-center gap-2 ${TAB_CLASS}`}>
              <Mail className="h-4 w-4" /> Campaigns
            </TabsTrigger>
            <TabsTrigger value="subscribers" className={`flex items-center gap-2 ${TAB_CLASS}`}>
              <Users className="h-4 w-4" /> Subscribers
            </TabsTrigger>
            <TabsTrigger value="analytics" className={`flex items-center gap-2 ${TAB_CLASS}`}>
              <BarChart2 className="h-4 w-4" /> Analytics
            </TabsTrigger>
            <TabsTrigger value="settings" className={`flex items-center gap-2 ${TAB_CLASS}`}>
              <LayoutTemplate className="h-4 w-4" /> Settings
            </TabsTrigger>
            <TabsTrigger value="scraper" className={`flex items-center gap-2 ${TAB_CLASS}`}>
              <Globe className="h-4 w-4" /> Email Scraper
            </TabsTrigger>
            <TabsTrigger value="apollo" className={`flex items-center gap-2 ${TAB_CLASS}`}>
              <Zap className="h-4 w-4" /> Apollo Enrichment
            </TabsTrigger>
          </TabsList>

          <Routes>
            <Route path="/" element={<CampaignsList />} />
            <Route path="/subscribers" element={<SubscribersView />} />
            <Route path="/analytics" element={<AnalyticsView />} />
            <Route path="/settings" element={<SettingsView />} />
            <Route path="/scraper" element={<EmailScraperView />} />
            <Route path="/apollo" element={<ApolloEnrichment />} />
            <Route path="/campaigns/new" element={<CampaignWizard />} />
            <Route path="/campaigns/:id" element={<CampaignDetailsPage />} />
            {/* Redirect any unknown sub-routes to overview */}
            <Route path="*" element={<Navigate to="/dashboard/email-marketing" replace />} />
          </Routes>
        </Tabs>
      </div>
    </PersistentDashboardLayout>
  );
};

export default EmailMarketing;


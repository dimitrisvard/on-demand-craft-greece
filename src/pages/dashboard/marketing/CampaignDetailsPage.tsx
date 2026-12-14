import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Loader2, ArrowLeft, Mail, Users, Calendar, GitBranch } from 'lucide-react';
import { format } from 'date-fns';
import FollowUpImportDialog from '@/components/dashboard/marketing/FollowUpImportDialog';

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

interface ContactPreview {
  email: string;
  name: string | null;
  subject: string;
  body: string;
  sent_at: string | null;
}

const CampaignDetailsPage = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [selectedContact, setSelectedContact] = useState<ContactPreview | null>(null);

  // 1. Fetch Campaign Details
  const { data: campaign, isLoading: isLoadingCampaign } = useQuery({
    queryKey: ['campaign', id],
    queryFn: async () => {
      if (!id) return null;
      const { data, error } = await supabase
        .from('marketing_campaigns')
        .select('*')
        .eq('id', id)
        .single();
      
      if (error) throw error;
      return data;
    },
    enabled: !!id,
  });

  // 2. Fetch Analytics Stats (Opens, Clicks, Bounces)
  const { data: analytics } = useQuery({
    queryKey: ['campaign-analytics', id],
    queryFn: async () => {
      if (!id) return null;
      const { data, error } = await supabase
        .from('marketing_analytics')
        .select('*')
        .eq('campaign_id', id)
        .maybeSingle();
      
      if (error) throw error;
      return data || { opens: 0, clicks: 0, bounces: 0 };
    },
    enabled: !!id,
  });

  // 3. Fetch Subscribers/Recipients (with custom content for CSV campaigns)
  const { data: subscribers, isLoading: isLoadingSubscribers } = useQuery({
    queryKey: ['campaign-subscribers', id],
    queryFn: async () => {
      if (!id || !campaign) return null;

      // Check for CSV-imported recipients first (they have custom_subject/body)
      const { data: csvRecipients } = await supabase
        .from('marketing_campaign_recipients')
        .select('custom_subject, custom_body, status, sent_at, marketing_subscribers(email, name)')
        .eq('campaign_id', id)
        .eq('sequence_number', 1);

      if (csvRecipients && csvRecipients.length > 0) {
        return csvRecipients.map((r: any) => ({
          email: r.marketing_subscribers?.email,
          name: r.marketing_subscribers?.name,
          sent_at: r.sent_at || null,
          status: r.status === 'sent' ? 'Sent' : 'Targeted',
          custom_subject: r.custom_subject,
          custom_body: r.custom_body,
        }));
      }

      // Try to get actual sent events for standard campaigns
      const { data: events } = await supabase
        .from('marketing_events')
        .select('subscriber_id, event_type, created_at, marketing_subscribers(email, name)')
        .eq('campaign_id', id)
        .eq('event_type', 'sent');

      if (events && events.length > 0) {
        return events.map(e => ({
          email: e.marketing_subscribers?.email,
          name: e.marketing_subscribers?.name,
          sent_at: e.created_at,
          status: 'Sent',
          custom_subject: campaign.subject_a,
          custom_body: campaign.body,
        }));
      }

      // Fallback: Calculate based on tags if no events found yet
      const { data: allSubscribers } = await supabase
        .from('marketing_subscribers')
        .select('*');

      if (!allSubscribers) return [];

      const targetTags = campaign.target_tags || [];

      if (!targetTags || targetTags.length === 0) {
        return allSubscribers.map(s => ({
            email: s.email,
            name: s.name,
            sent_at: null,
            status: 'Targeted',
            custom_subject: campaign.subject_a,
            custom_body: campaign.body,
        }));
      }

      return allSubscribers
        .filter(sub => {
          const subTags = Array.isArray(sub.tags) ? sub.tags : [];
          return targetTags.some((tag: string) => subTags.includes(tag));
        })
        .map(s => ({
            email: s.email,
            name: s.name,
            sent_at: null,
            status: 'Targeted',
            custom_subject: campaign.subject_a,
            custom_body: campaign.body,
        }));
    },
    enabled: !!id && !!campaign,
  });

  const isLoading = isLoadingCampaign || isLoadingSubscribers;

  if (isLoading) {
    return (
      <div className="flex justify-center items-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-mh-teal" />
      </div>
    );
  }

  if (!campaign) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-4">
        <h2 className="text-xl font-bold text-mh-graphite">Campaign not found</h2>
        <Button onClick={() => navigate('/dashboard/email-marketing')}>
          <ArrowLeft className="mr-2 h-4 w-4" /> Back to Campaigns
        </Button>
      </div>
    );
  }

  const followUps = Array.isArray(campaign.follow_up_config) ? campaign.follow_up_config : [];
  const abTest = campaign.ab_test_config as any;

  // Metrics Calculations
  const sentCount = campaign.sent_count || 0;
  const opens = analytics?.opens || 0;
  const clicks = analytics?.clicks || 0;
  const bounces = analytics?.bounces || 0;

  // Avoid division by zero
  const openRate = sentCount > 0 ? Math.round((opens / sentCount) * 100) : 0;
  const clickRate = sentCount > 0 ? Math.round((clicks / sentCount) * 100) : 0;
  const bounceRate = sentCount > 0 ? Math.round((bounces / sentCount) * 100) : 0;

  return (
    <>
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex items-center gap-4">
        <Button 
          variant="outline" 
          size="icon"
          className="h-10 w-10 shrink-0 rounded-lg border-mh-rule-strong text-mh-graphite"
          onClick={() => navigate('/dashboard/email-marketing')}
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div>
          <h1 className="text-2xl font-extrabold tracking-[-0.02em] text-mh-graphite">{campaign.name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-mh-muted">
            <Badge variant={campaign.status === 'sent' ? 'default' : 'secondary'} className={campaign.status === 'sent' ? PILL_OK : PILL_NEUTRAL}>
              {campaign.status}
            </Badge>
            <span>•</span>
            <span>Created on {format(new Date(campaign.created_at), 'PPP')}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Main Content - Left Column */}
        <div className="md:col-span-2 space-y-6">
          <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
            <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
              <CardTitle className="text-base font-bold text-mh-graphite">Campaign Content</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6 p-4 sm:p-5">
              <div className="space-y-2">
                <span className="text-[12.5px] font-bold uppercase tracking-[0.05em] text-mh-muted block">Subject Line</span>
                <div className="flex items-center gap-2 p-3 bg-mh-paper rounded-lg border border-mh-rule">
                  <Mail className="h-4 w-4 text-mh-muted" />
                  <span className="font-medium">{campaign.subject_a}</span>
                </div>
                {campaign.subject_b && (
                  <div className="flex items-center gap-2 p-3 bg-mh-paper rounded-lg border border-mh-rule mt-2">
                    <Mail className="h-4 w-4 text-mh-muted" />
                    <span className="font-medium">{campaign.subject_b}</span>
                    <Badge variant="outline" className="ml-auto rounded-full border-mh-rule bg-white font-semibold text-mh-slate">Variant B</Badge>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                 <span className="text-[12.5px] font-bold uppercase tracking-[0.05em] text-mh-muted block">Email Body</span>
                 <div className="rounded-lg border border-mh-rule p-6 bg-white min-h-[200px] prose max-w-none">
                    <div dangerouslySetInnerHTML={{ __html: campaign.body }} />
                 </div>
              </div>
            </CardContent>
          </Card>

           {/* Follow-ups Section */}
           {followUps.length > 0 && (
            <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
              <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
                <CardTitle className="text-base font-bold text-mh-graphite">Follow-up Sequence</CardTitle>
                <CardDescription>Scheduled follow-up emails for this campaign.</CardDescription>
              </CardHeader>
              <CardContent className="p-4 sm:p-5">
                <div className="space-y-4">
                  {followUps.map((followUp: any, index: number) => (
                    <div key={index} className="border border-mh-rule rounded-lg p-4 relative">
                      <div className="absolute top-4 right-4">
                        <Badge variant="outline">
                          +{followUp.delayDays} days
                        </Badge>
                      </div>
                      <h4 className="font-semibold text-mh-graphite mb-2">Follow-up #{index + 1}</h4>
                      <p className="text-sm text-mh-muted mb-2">Subject: {followUp.subject}</p>
                      <div className="bg-mh-paper border border-mh-rule p-3 rounded-lg text-sm text-mh-muted line-clamp-3">
                         <div dangerouslySetInnerHTML={{ __html: followUp.body }} />
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
            <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
              <div className="flex flex-wrap justify-between items-center gap-3">
                <div className="flex items-center gap-3">
                  <CardTitle className="text-base font-bold text-mh-graphite">Recipients</CardTitle>
                  <Badge variant="secondary" className="rounded-full bg-mh-tint font-mono text-mh-teal hover:bg-mh-tint">{subscribers?.length || 0} Total</Badge>
                </div>
                {id && (
                  <FollowUpImportDialog
                    campaignId={id}
                    onImported={() => {
                      queryClient.invalidateQueries({ queryKey: ['campaign-subscribers', id] });
                    }}
                  />
                )}
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <ScrollArea className="h-[400px]">
                <Table className={DASH_TABLE}>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[50px]">#</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="!text-right">Sent At</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {subscribers && subscribers.length > 0 ? (
                      subscribers.map((sub, idx) => (
                        <TableRow
                          key={idx}
                          className="cursor-pointer"
                          onClick={() => setSelectedContact({
                            email: sub.email,
                            name: sub.name,
                            subject: sub.custom_subject || campaign.subject_a,
                            body: sub.custom_body || campaign.body,
                            sent_at: sub.sent_at,
                          })}
                        >
                          <TableCell className="font-mono text-mh-muted text-sm">{idx + 1}</TableCell>
                          <TableCell className="font-mono text-[13px] font-medium !text-mh-graphite">{sub.email}</TableCell>
                          <TableCell>{sub.name || '-'}</TableCell>
                          <TableCell>
                            {sub.status === 'Sent' ? (
                                <Badge variant="default" className={PILL_OK}>Sent</Badge>
                            ) : (
                                <Badge variant="outline" className={PILL_INFO}>Targeted</Badge>
                            )}
                          </TableCell>
                          <TableCell className="!text-right whitespace-nowrap font-mono text-mh-muted text-xs">
                             {sub.sent_at ? format(new Date(sub.sent_at), 'PP p') : '-'}
                          </TableCell>
                        </TableRow>
                      ))
                    ) : (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center py-8 text-mh-muted">
                          No recipients found
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </ScrollArea>
            </CardContent>
          </Card>
        </div>

        {/* Sidebar - Right Column */}
        <div className="space-y-6">
          <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
            <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
              <CardTitle className="text-base font-bold text-mh-graphite">Configuration</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 p-4 sm:p-5">
              <div className="flex items-start gap-3">
                <Calendar className="h-5 w-5 text-mh-muted mt-0.5" />
                <div>
                  <span className="text-sm font-semibold text-mh-graphite block">Schedule</span>
                  <span className="text-sm text-mh-muted">
                     {campaign.scheduled_at 
                        ? format(new Date(campaign.scheduled_at), 'PPP p')
                        : 'Not scheduled (Draft)'}
                  </span>
                </div>
              </div>

              <Separator />

              <div className="flex items-start gap-3">
                <Users className="h-5 w-5 text-mh-muted mt-0.5" />
                <div>
                  <span className="text-sm font-semibold text-mh-graphite block">Target Audience</span>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {campaign.target_tags && campaign.target_tags.length > 0 ? (
                      campaign.target_tags.map((tag: string) => (
                        <Badge key={tag} variant="secondary" className="rounded-md bg-mh-desk text-xs font-semibold text-mh-slate hover:bg-mh-desk">
                          {tag}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-sm text-mh-muted">All Subscribers</span>
                    )}
                  </div>
                </div>
              </div>

              {abTest?.enabled && (
                <>
                  <Separator />
                  <div className="flex items-start gap-3">
                    <GitBranch className="h-5 w-5 text-mh-muted mt-0.5" />
                    <div>
                      <span className="text-sm font-semibold text-mh-graphite block">A/B Testing</span>
                      <div className="space-y-1 mt-1 text-sm text-mh-muted">
                        <p>Test Percentage: {abTest.test_percentage}%</p>
                        <p>Winning Metric: {abTest.winning_metric}</p>
                        <p>Duration: {abTest.duration_hours} hours</p>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
          
          <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
            <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
                <CardTitle className="text-base font-bold text-mh-graphite">Performance</CardTitle>
            </CardHeader>
            <CardContent className="p-4 sm:p-5">
                 <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-lg border border-mh-rule bg-mh-paper p-3 text-center">
                        <span className="text-[11.5px] text-mh-muted uppercase tracking-[0.05em] font-bold">Sent</span>
                        <p className="font-mono text-2xl font-semibold tabular-nums text-mh-teal">{sentCount}</p>
                    </div>
                    
                    <div className="rounded-lg border border-mh-rule bg-mh-paper p-3 text-center">
                        <span className="text-[11.5px] text-mh-muted uppercase tracking-[0.05em] font-bold">Open Rate</span>
                        <p className="font-mono text-2xl font-semibold tabular-nums text-mh-teal">{openRate}%</p>
                        <span className="text-xs text-mh-muted">({opens})</span>
                    </div>

                    <div className="rounded-lg border border-mh-rule bg-mh-paper p-3 text-center">
                        <span className="text-[11.5px] text-mh-muted uppercase tracking-[0.05em] font-bold">Click Rate</span>
                        <p className="font-mono text-2xl font-semibold tabular-nums text-mh-teal">{clickRate}%</p>
                         <span className="text-xs text-mh-muted">({clicks})</span>
                    </div>

                     <div className="rounded-lg border border-mh-rule bg-mh-paper p-3 text-center">
                        <span className="text-[11.5px] text-mh-muted uppercase tracking-[0.05em] font-bold">Bounce Rate</span>
                        <p className="font-mono text-2xl font-semibold tabular-nums text-mh-problem">{bounceRate}%</p>
                        <span className="text-xs text-mh-muted">({bounces})</span>
                    </div>
                 </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>

    {/* Contact Email Preview Dialog */}
    <Dialog open={!!selectedContact} onOpenChange={(open) => { if (!open) setSelectedContact(null); }}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-bold text-mh-graphite">
            <Mail className="h-5 w-5 text-mh-teal" />
            Email for {selectedContact?.email}
          </DialogTitle>
          {selectedContact?.sent_at && (
            <p className="text-sm text-mh-muted">
              Sent: {format(new Date(selectedContact.sent_at), 'PPP p')}
            </p>
          )}
        </DialogHeader>
        <div className="space-y-4 flex-1 overflow-y-auto">
          <div className="space-y-1">
            <span className="text-xs font-semibold uppercase text-mh-muted">Subject</span>
            <div className="flex items-center gap-2 p-3 bg-mh-paper rounded-lg border border-mh-rule">
              <Mail className="h-4 w-4 text-mh-muted shrink-0" />
              <span className="font-medium">{selectedContact?.subject}</span>
            </div>
          </div>
          <div className="space-y-1">
            <span className="text-xs font-semibold uppercase text-mh-muted">Email Body</span>
            <div className="rounded-lg border border-mh-rule p-4 bg-white min-h-[200px] prose max-w-none overflow-auto">
              <div dangerouslySetInnerHTML={{ __html: selectedContact?.body || '' }} />
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
    </>
  );
};

export default CampaignDetailsPage;

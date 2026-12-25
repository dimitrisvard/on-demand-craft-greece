// States of a run of the job outreach (roadmap WP 6.2) and what the owner does about them. Pure and without imports.

export type OutreachState = 'ok' | 'no_countries' | 'no_sender' | 'no_privacy_note' | 'no_mailbox' | 'permission_missing' | 'reconnect_needed' | 'google_unavailable';

export const OUTREACH_STATES: Readonly<Record<OutreachState, string>> = {
  ok: 'Drafts can be made.',
  no_countries: 'No drafts: no country is entered that first mails may go to. Countries where companies must agree first are always left out.',
  no_sender: 'No drafts: enter the name of the person who writes, in the switch "Drafts to new companies".',
  no_privacy_note: 'No drafts: publish the privacy note for new contacts first, then say so in the switch "Drafts to new companies".',
  no_mailbox: 'No drafts: the mailbox named in the switch "Drafts to new companies" is not connected. Press "Connect Google" in Settings, Integrations.',
  permission_missing: 'No drafts: Google does not allow us to write drafts in this mailbox yet. Press "Connect Google" in Settings, Integrations, and tick every box.',
  reconnect_needed: 'No drafts: the connection to the mailbox is no longer accepted. Press "Connect Google" in Settings, Integrations.',
  google_unavailable: 'No drafts: Gmail did not answer. The next run tries again.',
};

export const outreachStateText = (state: string): string => (Object.hasOwn(OUTREACH_STATES, state) ? OUTREACH_STATES[state as OutreachState] : 'No drafts: unknown state.');

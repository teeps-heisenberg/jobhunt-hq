import {
  CONTACT_STEP_LABEL,
  CONTACT_STEPS,
  contactProgress,
  INVITE_LIMIT,
  listContacts,
} from '@jobhunt-hq/core';

import { Outreach } from '@/components/outreach';
import { getTracker } from '@/lib/db';

export const dynamic = 'force-dynamic';

export default function OutreachPage() {
  const today = new Date().toISOString().slice(0, 10);
  const contacts = listContacts(getTracker().db).map((c) => ({
    ...c,
    progress: contactProgress(c, today),
  }));
  return (
    <Outreach
      contacts={contacts}
      steps={CONTACT_STEPS.map((key) => ({ key, label: CONTACT_STEP_LABEL[key] }))}
      today={today}
      limit={INVITE_LIMIT}
    />
  );
}

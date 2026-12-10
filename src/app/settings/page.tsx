import type { Metadata } from 'next';
import { Settings } from '@/features/settings/Settings';
import { hasPassword } from '@/server/accounts';
import { requireMember } from '@/server/session';

export const metadata: Metadata = { title: 'Your account · xDocs' };

export default async function SettingsPage() {
  const viewer = await requireMember('/settings');
  return <Settings name={viewer.name} email={viewer.email} hasPassword={await hasPassword(viewer.id)} />;
}

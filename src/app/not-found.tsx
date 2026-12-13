import { getViewer } from '@/server/session';
import { Notice } from '@/ui/Notice';

// An address that leads nowhere, or a surface this person cannot open.
export default async function NotFound() {
  const viewer = await getViewer().catch(() => null);
  const member = Boolean(viewer && !viewer.isGuest);
  return (
    <Notice
      who={viewer ? { name: viewer.name, guest: viewer.isGuest } : null}
      title="Nothing here"
      text="This address leads nowhere, or to a surface that was not shared with you. Ask its owner for a link."
      action={member || viewer?.isGuest ? { href: '/surfaces', label: 'Your surfaces' } : { href: '/', label: 'About xDocs' }}
    />
  );
}

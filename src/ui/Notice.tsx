import Link from 'next/link';
import { Band } from './Band';
import { PageFoot } from './PageFoot';

type NoticeProps = {
  title: string;
  text: string;
  action: { href: string; label: string };
  who: { name: string; guest: boolean } | null;
};

/** A page that says one thing: what happened, in a line under it, and the one way on. */
export function Notice({ title, text, action, who }: NoticeProps) {
  return (
    <>
      <Band who={who} where="other" />
      <main className="page">
        <h1 className="page-title">{title}</h1>
        <p className="page-sub">{text}</p>
        <div className="page-section">
          <Link href={action.href} className="btn btn-secondary">
            {action.label}
          </Link>
        </div>
        <PageFoot />
      </main>
    </>
  );
}

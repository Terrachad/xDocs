import { redirect } from 'next/navigation';

// The landing used to live here for members; it is the front door now.
export default function AboutPage() {
  redirect('/');
}

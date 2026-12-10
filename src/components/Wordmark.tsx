import Image from 'next/image';
import Link from 'next/link';
import styles from './Wordmark.module.css';

/** The xDocs wordmark, top left on every screen. It leads home. */
export function Wordmark() {
  return (
    <Link href="/" className={styles.wordmark} aria-label="xDocs, home">
      <Image src="/media/xdocs-wordmark.png" alt="" width={954} height={156} priority />
    </Link>
  );
}

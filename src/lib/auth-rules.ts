export const MIN_PASSWORD_LENGTH = 8;
export const MAX_NAME_LENGTH = 60;

const HERE = 'https://return.invalid';

/**
 * Only same-site paths, so a crafted link can't send someone elsewhere after they sign in. The path is read as a
 * browser would read it (which drops tabs and line breaks and takes a backslash for a slash), then kept only if
 * it stays on this site.
 */
export function safeReturnPath(value: string | undefined | null): string {
  if (!value || !value.startsWith('/')) return '/surfaces';
  try {
    const url = new URL(value, HERE);
    return url.origin === HERE ? `${url.pathname}${url.search}${url.hash}` : '/surfaces';
  } catch {
    return '/surfaces';
  }
}

/**
 * A person's name as everyone sees it, on pointers, comments and Share: one line, at most MAX_NAME_LENGTH
 * characters (a character is never cut in half), whatever sent it: the form, a guest's join or a script.
 */
export function cleanName(value: string): string {
  const name = Array.from(value.replace(/[\p{Cc}\s]+/gu, ' ').trim())
    .slice(0, MAX_NAME_LENGTH)
    .join('')
    .trim();
  return name || 'Someone';
}

const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: 'That email and password don’t match.',
  USER_ALREADY_EXISTS: 'There’s already an account with that email. Sign in instead.',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'There’s already an account with that email. Sign in instead.',
  PASSWORD_TOO_SHORT: `Use at least ${MIN_PASSWORD_LENGTH} characters for the password.`,
  INVALID_EMAIL: 'That email doesn’t look right.',
};

export function authErrorMessage(error: { code?: string; status?: number } | null | undefined): string {
  if (error?.status === 429) return 'Too many tries from here. Wait a minute, then try again.';
  return (error?.code && MESSAGES[error.code]) || 'Something went wrong. Try again.';
}

export const MIN_PASSWORD_LENGTH = 8;

/** Only same-site paths, so a crafted link can't send someone elsewhere after they sign in. */
export function safeReturnPath(value: string | undefined | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/surfaces';
  return value;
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

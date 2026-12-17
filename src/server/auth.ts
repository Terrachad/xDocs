import 'server-only';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { anonymous } from 'better-auth/plugins';
import { cleanName, MIN_PASSWORD_LENGTH } from '@/lib/auth-rules';
import { handOverGuest, removeOwnedRooms } from './accounts';
import { getDb } from './db';
import { schema } from './db/schema';

export function googleSignInEnabled(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export function githubSignInEnabled(): boolean {
  return Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET);
}

async function createAuth() {
  const db = await getDb();
  return betterAuth({
    baseURL: process.env.BETTER_AUTH_URL ?? 'http://localhost:3200',
    database: drizzleAdapter(db, { provider: 'pg', schema }),
    emailAndPassword: { enabled: true, minPasswordLength: MIN_PASSWORD_LENGTH, autoSignIn: true },
    // Deleting an account takes the password (or a fresh sign-in) and the rooms of the surfaces it owns.
    user: { deleteUser: { enabled: true, beforeDelete: async (user) => removeOwnedRooms(user.id) } },
    // A name comes in through the form, a guest's join, a renaming or a script: each is kept to what the form allows.
    databaseHooks: {
      user: {
        create: { before: async (user) => ({ data: { ...user, name: cleanName(user.name ?? '') } }) },
        update: { before: async (user) => ({ data: typeof user.name === 'string' ? { ...user, name: cleanName(user.name) } : user }) },
      },
    },
    // Per address, in the database so every server instance shares the count. Better Auth applies it in production.
    rateLimit: {
      storage: 'database',
      window: 60,
      max: 100,
      customRules: {
        '/sign-up/email': { window: 60, max: 5 },
        '/sign-in/email': { window: 60, max: 10 },
        '/sign-in/anonymous': { window: 60, max: 5 },
      },
    },
    // People who open a shared link can join with just a name. Making an account, or signing in to one, later
    // replaces the guest account, and what the guest joined and wrote moves to the account first.
    plugins: [
      anonymous({
        emailDomainName: 'guest.xdocs.invalid',
        onLinkAccount: async ({ anonymousUser, newUser }) => {
          if (!newUser.user.isAnonymous) await handOverGuest(anonymousUser.user.id, newUser.user.id);
        },
      }),
    ],
    socialProviders: {
      ...(googleSignInEnabled() ? { google: { clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET! } } : {}),
      ...(githubSignInEnabled() ? { github: { clientId: process.env.GITHUB_CLIENT_ID!, clientSecret: process.env.GITHUB_CLIENT_SECRET! } } : {}),
    },
  });
}

let instance: ReturnType<typeof createAuth> | null = null;

export function getAuth() {
  instance ??= createAuth().catch((error) => {
    instance = null;
    throw error;
  });
  return instance;
}

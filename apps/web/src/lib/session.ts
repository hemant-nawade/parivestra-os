import { useAuth, type RoleName } from '@/core/auth';

export type Role = RoleName;

/**
 * Compatibility hook for modules written against a standalone app.
 * Uses the suite's single auth (profiles.role), not a JWT claim.
 * UI hint only — every permission is enforced again by RLS and the RPCs.
 */
export function useSession() {
  const { session, profile, loading } = useAuth();
  return {
    session,
    ready: !loading,
    uid: session?.user.id ?? null,
    role: (profile?.role ?? 'member') as Role,
  };
}

export const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

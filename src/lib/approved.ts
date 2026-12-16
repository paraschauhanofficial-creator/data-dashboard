// Accounts an admin made carry approved: true in their app metadata. Only the
// server's admin key can set it (a user can't set it on their own account),
// so an account made any other way, e.g. a self sign-up, never gets in.
// Set by: Admin -> Add user, and Admin -> Access requests -> Create password.
export const APPROVED_META = { approved: true } as const;

export function isApproved(user: { app_metadata?: Record<string, unknown> } | null | undefined): boolean {
  return user?.app_metadata?.approved === true;
}

/** Same rule as the server (backend auth.password.ts). */
export const PASSWORD_MIN = 8;

/** What is wrong with a new password, or null when it can be saved. */
export function passwordProblem(password: string, again: string): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters`;
  if (password !== again) return "The two passwords don't match";
  return null;
}

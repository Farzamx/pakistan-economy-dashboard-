import "server-only";

// Opt-in mailbox verification for existing members (supabase/migrations/0061_member_mailbox_verification.sql, docs/google-signin.md section 9).
//
// A member whose account was created while "Confirm email" was off has an e-mail identity that Supabase never marks verified, so the Google account-linking
// guard refuses Google for them. Completing a password reset through PEIC's own "Forgot password" page proves they control the mailbox now, and replaces any
// password someone else set. The database records that proof, and the guard accepts it in place of the identity flag.
//
// Trust boundaries:
//  - These calls run only on the server, with the member's own session (the database derives user, session, method and times from the signed JWT).
//  - Each call carries the internal worker secret, read from the server environment. It never reaches the browser (no NEXT_PUBLIC_ name, "server-only"
//    import), is never logged, and is never part of a message. Without it the functions refuse, so a member cannot call them directly.
//  - Every failure is reported as "not verified": a missing function, a missing secret or a network error can never grant anything.

type RpcClient = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
};

function secret(): string | null {
  const value = process.env.NOTIFICATION_WORKER_SECRET;
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

async function call(client: RpcClient, fn: string): Promise<unknown> {
  const s = secret();
  if (!s) return null;
  try {
    const { data, error } = await client.rpc(fn, { p_internal_secret: s });
    return error ? null : data;
  } catch {
    return null;
  }
}

/** Status codes the database may return; anything else (including null) is treated as a failure. Never shown to the member. */
const BEGIN_READY = "ready";
const CONFIRM_OK = new Set(["verified", "already-verified"]);

/** Step 1, BEFORE updateUser({ password }): true when the session is a fresh PEIC reset session with no foothold and the attempt was recorded. */
export async function beginMailboxVerification(client: RpcClient): Promise<boolean> {
  return (await call(client, "peic_begin_mailbox_verification")) === BEGIN_READY;
}

/** Step 3, AFTER a successful password change and BEFORE the global sign-out: true only when the database recorded the verification. */
export async function confirmMailboxVerification(client: RpcClient): Promise<boolean> {
  const status = await call(client, "peic_confirm_mailbox_verification");
  return typeof status === "string" && CONFIRM_OK.has(status);
}

/** For the Google guard: true only when a valid verification exists for the signed-in user and their CURRENT address. */
export async function hasMailboxVerification(client: RpcClient): Promise<boolean> {
  return (await call(client, "peic_mailbox_verified")) === true;
}

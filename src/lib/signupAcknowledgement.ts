// The sign-up form's "I am 18 or older and agree to the Terms and Privacy Policy" checkbox (owner decision, 8 Dec 2026).
//
// It is an acknowledgement, not an age check: PEIC does not collect a date of birth or verify anyone's age (the Privacy Policy and Terms say so).
// The browser blocks an unticked form (`required`), and the signUp Server Function refuses any submission without the ticked value, so a hand-edited form,
// a removed `required` attribute or a direct POST to the action is also refused.
//
// Continue with Google (Google sign-in rollout, 12 Dec 2026). Supabase creates the account during the Google round trip, so the box cannot be checked "before the
// account exists" the way the password form does. Instead the acknowledgement is RECORDED on the account (user_metadata, AGE_ACK_METADATA_KEY) at the moment it is
// made, and /auth/callback keeps a Google session only for an account that has it on record, or whose holder ticked the box on the sign-up page for this very
// attempt (the short-lived httpOnly AGE_ACK_COOKIE set by the signInWithGoogle action after it re-checked the box). Anyone else, including a brand-new account
// started from the login page's Google button, is signed out again and sent to the sign-up page to acknowledge first. Google's own account data (age, date of
// birth) is never used as a substitute. Password sign-ups record the same acknowledgement when the account is created.
//
// user_metadata can be written by the account holder, so the record is evidence that the holder declared it (which is what an acknowledgement is), not a
// security boundary. A Google-only account cannot write it before acknowledging: it is never left with a session until then.

export const AGE_ACK_FIELD = "ageAcknowledged";
export const AGE_ACK_VALUE = "yes";
export const AGE_ACK_ERROR = "Please confirm that you are 18 or older and agree to the Terms of Service and Privacy Policy.";

/** Where the acknowledgement is recorded on the account (Supabase user_metadata). */
export const AGE_ACK_METADATA_KEY = "peic_age_ack";
/** The wording/terms version the acknowledgement refers to: the 18+ / Terms / Privacy sentence introduced on 8 Dec 2026. */
export const AGE_ACK_VERSION = "2026-12-08";
/** httpOnly, single-use, 10 minutes: "the box was ticked on the sign-up page for THIS Google attempt". Set by signInWithGoogle, used up by /auth/callback. */
export const AGE_ACK_COOKIE = "peic_age_ack";

export type AgeAckMethod = "password-signup" | "google-signup";
export interface AgeAckRecord {
  version: string;
  acknowledged_at: string;
  method: AgeAckMethod;
}

/** The record written to user_metadata when the acknowledgement is made. */
export function ageAckRecord(method: AgeAckMethod, now: Date = new Date()): AgeAckRecord {
  return { version: AGE_ACK_VERSION, acknowledged_at: now.toISOString(), method };
}

/** True when the account carries a well-formed acknowledgement record (any version: a later change of terms would be its own decision). */
export function hasRecordedAgeAck(user: { user_metadata?: Record<string, unknown> | null } | null | undefined): boolean {
  const rec = user?.user_metadata?.[AGE_ACK_METADATA_KEY] as Partial<AgeAckRecord> | null | undefined;
  return !!rec && typeof rec === "object" && typeof rec.version === "string" && rec.version.length > 0 && typeof rec.acknowledged_at === "string" && !Number.isNaN(Date.parse(rec.acknowledged_at));
}

/** True only when the form carries exactly the ticked checkbox's value. */
export function hasAgeAcknowledgement(formData: FormData): boolean {
  return formData.get(AGE_ACK_FIELD) === AGE_ACK_VALUE;
}

/** Splits a translated sentence containing {terms} and {privacy} into text and link slots, so each language keeps its own word order. */
export type AckPart = { kind: "text"; text: string } | { kind: "terms" } | { kind: "privacy" };
export function splitAcknowledgement(sentence: string): AckPart[] {
  return sentence
    .split(/(\{terms\}|\{privacy\})/)
    .filter((piece) => piece !== "")
    .map((piece): AckPart => (piece === "{terms}" ? { kind: "terms" } : piece === "{privacy}" ? { kind: "privacy" } : { kind: "text", text: piece }));
}

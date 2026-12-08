// The sign-up form's "I am 18 or older and agree to the Terms and Privacy Policy" checkbox (owner decision, 8 Dec 2026).
//
// It is an acknowledgement, not an age check: PEIC does not collect a date of birth or verify anyone's age (the Privacy Policy and Terms say so).
// The browser blocks an unticked form (`required`), and the signUp Server Function refuses any submission without the ticked value, so a hand-edited form,
// a removed `required` attribute or a direct POST to the action is also refused. Accounts created outside this form (Supabase's public sign-up API called
// directly, or Continue with Google when it is switched on) do not pass through it.

export const AGE_ACK_FIELD = "ageAcknowledged";
export const AGE_ACK_VALUE = "yes";
export const AGE_ACK_ERROR = "Please confirm that you are 18 or older and agree to the Terms of Service and Privacy Policy.";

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

# S-1: subscriber impact, owner decision memo

28 Nov 2026. Factual summary for the owner's decision. **This memo does not determine whether a data breach occurred and contains no legal conclusion.** No subscriber data was accessed to write it; subscriber figures are counts only.

## 1. What the evidence establishes

- **The defect existed.** From when migration 0011 reached Production (first committed 29 Jun 2026) until 28 Nov 2026 09:15 UTC, anyone holding the public site key could call `get_pending_email_log_batch` and related functions without the internal secret. That function returns subscribers' e-mail addresses and unsubscribe tokens.
- **Logs from 30 Aug to 28 Nov** (the retained 90 days):
  - every call to those functions came from PEIC's own server code;
  - all 42 subscriber-list reads match genuine notification runs;
  - there were no wrong-secret attempts.
- **Database state for the whole period:**
  - all 84 notification jobs completed;
  - every e-mail has a delivery record;
  - no claim was left unsent;
  - no event was faked as released;
  - all job names and data sources are PEIC's own.
- **No evidence of exploitation was found.**

## 2. What cannot be ruled out

- **29 Jun – 30 Aug** has no retained request logs.
- A read of the pending list that coincided with a genuine notification run would leave no separate trace in the database.
- So access to subscriber data in that period **cannot be excluded**, although nothing indicates it.

## 3. Maximum potentially affected population

**8 subscribers** in total: 7 verified, 1 unsubscribed. The data concerned is e-mail addresses and unsubscribe tokens. An unsubscribe token lets its holder change that person's subscription. No passwords or financial data are involved.

## 4. Separate incident: the 1 July test e-mail

On 1 Jul 2026 a verification script was run against the Production database. It marked a test event as released, and the real notification worker then **e-mailed 4 real subscribers** about a test event. This was a **process failure** (testing on Production), unrelated to S-1 and not an attack. Safeguards are now in place (`docs/production-testing-isolation-report.md`).

## 5. Is notification appropriate?

That depends on:
- the laws and regulations that apply to PEIC and its subscribers;
- whether an "unauthorised access" threshold is met, given no evidence of access;
- the sensitivity of e-mail addresses plus subscription tokens;
- PEIC's own transparency commitments.

A short, factual notice to the 8 subscribers is a possible proportionate step, and so is recording a documented decision not to notify. Either should be a deliberate, documented choice.

## 6. Why legal advice may be needed

Notification duties, their thresholds and their deadlines vary by jurisdiction. Some apply to a *possibility* of access, not only to confirmed access. Whether e-mail plus token counts as personal data requiring notice, and to whom (subscribers or a regulator), is a legal question.

## 7. Rotating unsubscribe tokens: risks

| Benefit | Cost |
|---|---|
| Any token copied in the unlogged period stops working | **Every unsubscribe link in every e-mail already sent stops working**, so a subscriber who later clicks "unsubscribe" would fail unless the manage page handles unknown tokens gracefully. That must be checked first. |
| | A data change to all 8 subscriber records, which needs its own approval and rollback plan |

## 8. Recommended decision process

1. Read this memo with `docs/security-incident-s1.md` and `docs/s1-production-remediation-report.md`.
2. Decide whether legal advice is needed; if in doubt, get it.
3. Decide on notification: notify the 8 subscribers, notify any authority, or document a decision not to notify, with reasons.
4. Decide on token rotation, only after confirming the manage page handles invalid tokens without breaking.
5. Record the decisions, dates and reasons in the incident document.

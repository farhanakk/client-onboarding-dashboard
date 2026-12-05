---
name: onboarding-dashboard
description: Maintains the client onboarding demo, a static web page that tracks business clients from company details to first payment using EngageX Pay's published onboarding rules, with real demo emails sent through n8n. Use when changing its stages, time limits, next actions, document lists, country or activity checks, requests after approval, bank refusals, emails, sample clients, the n8n send step, the SOP, or its look.
---

# Client onboarding demo

A public demo for EngageX Pay's leadership. One page shows every business client, who we are waiting on, and the one thing to do next. It must follow EngageX Pay's published process and stay simple.

`preview.html` next to this file is a single-file copy of the current app (`npm run preview` rebuilds it). The real code is in the repository; change that, not the preview.

## 1. Rules that must never be broken

1. **Nothing costs money.** GitHub Pages and the owner's own n8n server only.
2. **Made-up clients only.** No real client data, documents or ID numbers. Sample emails end in `.example`.
3. **No email without a person pressing Send.** Nothing automatic or scheduled.
4. **Demo emails go only to the one address the visitor types**, never to a client's address, and only with the passcode. Without it, Send is simulated and says so.
5. **No secrets in the repository**, which is public: no passcode, Google keys, server address or personal email. The passcode lives only in n8n and in the visitor's open page.
6. **It must not look official.** Use the colours, never EngageX Pay's logo or artwork. Keep the footer: "Independent concept by Farhan Abdul Khader. Made-up clients. Not an EngageX Pay product."
7. **Rejection reasons never appear in an email.**
8. **No file uploads.** The app records whether a document is right, not the file.
9. **Ask the owner before adding a feature.** Fixing something that contradicts EngageX Pay's docs is not a new feature.

## 2. How it is built

Plain HTML, CSS and JavaScript modules. No framework, no build step, no server. Each visitor's clients are saved in their own browser (`localStorage`); **Reset demo** reloads the samples. Today is fixed at 7 December 2026 so the sample day counts never drift.

| File | Holds |
|---|---|
| `js/settings.js` | Limits, reminder days, document lists, reasons, sample clients, `SEND_URL` |
| `js/countries.js` | EngageX Pay's USD country classes, copied from their coverage page |
| `js/rules.js` | Everything decided about a client. Pure functions of a client and a date |
| `js/emails.js` | Email wording and the checks before sending |
| `js/app.js` | Screens only. It never decides anything itself |
| `n8n/*.js` | The send step's code. `scripts/build-workflow.mjs` puts it into `n8n/send-email.json` |
| `tests/` | `npm test`. GitHub runs them on every push; run them before pushing, because Pages publishes `main` directly |

Day counts, "late", the next action and the problem text are never saved: `describe()` works them out each time. Every change goes through a function in `rules.js`, and the screens and tests use the same functions.

## 3. Stages

Worked out from saved facts, first match wins:

| When | Stage |
|---|---|
| API status `REJECTED`, or a rejection is saved | Rejected |
| First payment has a date | Live |
| `ACTION_REQUIRED` | Fix needed |
| `PROCESSING`, `REVIEWING`, `IN_COMPLIANCE` | Compliance review |
| `ASSOCIATED_PARTIES_REMAINING`, or `INCOMPLETE` with details done | Documents |
| `INCOMPLETE`, details not done | Company details (API status shows "Not created yet") |
| `APPROVED`, needs USD, not going on without USD, bank not `APPROVED` | Bank review |
| `APPROVED`, anything else | Going live |

Moving a client (drag, menu, progress line) sets the API status and bank decision to match. Moves that skip unfinished items list them and offer Move anyway or They are done now. Items that can't be ticked away (missing details, prohibited activity or country) hide the second button. Every move can be undone for 9 seconds.

## 4. Time limits

Business days are Monday to Friday, counted after the start day. Late means past the limit, not on it.

| Stage | Limit | Source |
|---|---|---|
| Company details | 3 business days | ours |
| Documents | 5 business days | ours |
| Compliance review | 1 low, 2 standard, 4 high, 5 politically exposed, summed over all review visits, plus 1 for each Fix needed visit that lasted at least a day | EngageX Pay SLA |
| Any open request for a document | 14 calendar days to reply, 7 for high risk and politically exposed | EngageX Pay SLA |
| Bank review | 3 business days, shown as "usually 2 to 3 days" | EngageX Pay USD guide |
| Going live | 5 business days | ours |

Request days (calendar days since the request started):

| | Low, standard | High, politically exposed |
|---|---|---|
| Reminder | 7 | 3 |
| Final warning, then Tell compliance | 12 | 5 |
| Reply by | 14 | 7 |
| Restrict account | 15 | 8 |
| Offboarding review | 30 | 30 |

## 5. Next action, first match wins

An email counts only if it was sent or simulated.

1. Rejected: none.
2. A request is open:
   - nothing chosen yet: Choose wrong document
   - only new copies waiting for our check: Check new document (waiting on our team)
   - day 30: Start offboarding review; day 15 (8): Restrict account, but only once the final warning has gone out and compliance has been told; then "Restricted until fixed"
   - otherwise the email for the day (Ask for correct one, Send reminder, Send final warning). After the final warning: Tell compliance. Then "Waiting for reply"
   - a document marked wrong after the last email, or with a new reason, must be asked for again
3. Documents complete and terms accepted: Start compliance review.
4. An approved client changed its business activity: Ask compliance to reassess, then "Waiting for compliance" until someone presses Reassessment done (EngageX Pay's high-risk page: clients must notify them when activity changes).
5. An approved client's registration document or owner ID expires within 30 days (ours): Ask for renewed document, then "Waiting for renewed document" until the date. On the date: Request the expired document, which marks it Wrong ("The document has expired") and clears the date until the new copy brings a new one.
6. A Live client added USD: "Bank reviewing USD" with the bank-review limit, then Ask bank for update. The client stays Live.
7. Compliance review at or past its limit: Ask reviewer for update (once a day).
8. Bank review past its limit: Ask bank for update (once a day).
9. Any other stage past its limit: Send reminder, unless a client email went out in the last 3 business days.

**Last action** is the newest history line someone made (moves count; system side effects don't). **Next step due** is today when there is an action; otherwise the day the next one falls due: the next reminder day of an open request, 3 business days after the last client email when waiting for a reply, the next business day after asking the reviewer or bank, or the day the stage reaches its limit (review) or passes it (other stages). Live and Rejected clients have none. When a late client has already been chased, the problem reads "N days past the limit. Reminder already sent".

Order of the list: urgent steps (final warning, Tell compliance, Restrict, Offboarding) first, then other actions, then late, then on track, then Live, then Rejected.

## 6. Documents

Names and codes are EngageX Pay's (`/v2/customers/required-documents` and the entity guide). Every type also has one line "ID and proof of address for owners and directors".

- LLC, Corporation, Publicly listed company: Registration document, Constitutional document, Evidence of directors and controllers (not if registered in the US), Proof of signatory authority, Proof of address, Proof of source of funds, Shareholder register, Certificate of incumbency, E-signature certificate
- Partnership: the same without Evidence of directors and controllers
- Sole proprietor: Proof of nature of business, Proof of entity name change, Proof of tax identification, Proof of address, Proof of source of funds
- Non-profit, Charity, Private foundation: Registration document, Constitutional document, Proof of signatory authority, Proof of address, Tax exempt entity confirmation, Proof of source of wealth, Proof of source of funds, Certificate of incumbency, E-signature certificate
- Trust: Formation document, Proof of signatory authority, Proof of address, Proof of source of funds, E-signature certificate
- Public agency: Constitutional document, Proof of signatory authority, Proof of address, Proof of source of funds, Shareholder register, E-signature certificate
- Owned by another company: add Ownership chart
- Activity "Regulated or high risk": add Business licence and Anti-money-laundering policy

Documents moves on by itself when everything is in and the terms are accepted. Moves never accept a new copy that is still waiting for our check.

The two headline numbers are filters: Onboarding now shows clients still in progress, Past their limit shows the late ones.

## 7. Requests after approval

EngageX Pay or its bank can ask an approved client for a new document. The API status stays `APPROVED`, the stage doesn't change and no first payment is lost. Marking a document Wrong on an approved client asks who asked. If the bank asked a Live client, show "Payments through that bank are paused" and say so in the email. When the new copy arrives it is Received and waits for our team; the request closes only when we mark it Accepted. Moving an approved client to Fix needed, or choosing `ACTION_REQUIRED`, opens this instead of changing the status.

## 8. Bank refusal

Our approval stands. After saving, the matching email to the client opens (no USD account / trying another bank / onboarding stopped), never with the bank's reason. The box offers Continue without USD (default when the client has local payouts), Try another bank (a new Bank review visit with a fresh limit), or Stop onboarding (Rejected). A Live client can't try another bank. Going on without USD hides the USD account item. A refusal unticks "USD account issued".

## 9. Warnings that a person decides on

- Prohibited activity, or a country EngageX Pay lists as Prohibited, Restricted, or without USD support (when USD is needed): red notice, listed as unfinished when moving to review or later.
- Enhanced Monitoring country (when USD is needed) or a country name not on their list: grey notice.
- Missing phone, website or registration number: blocks leaving Company details. Once all three are in, the client moves to Documents by itself.
- A prohibited activity or country never moves into review by itself; a person has to move it.

Country classes come from the USD column of `doc.engagexpay.com/guides/coverage/coverage-and-capabilities`. Update `js/countries.js` and `COVERAGE_DATE` when that page changes.

## 10. Setup checklist

Agreement signed, Testing finished and Live API keys issued (API clients; keys only after the other two), USD account issued (USD clients, only after bank approval), Top-up received (local payouts only), First payment made (moves to Live).

## 11. Emails

Each starts "Hello [contact]," ("Hello there," for the sample contact, "Hello," for internal emails) and ends "Thank you," and "Onboarding team". Client names have dots between letters turned into spaces so "Booking.com" doesn't read as a web address. Dates are never earlier than tomorrow.

Kinds: Wrong document, Reminder, Final warning, Missing documents, Company details, Help to go live (lists what is left as to-dos), General update, Ask our reviewer (says "target"), Tell compliance, Ask the bank.

**When a client is turned down**, the matching email opens straight after saving, never with the reason: Onboarding stopped (our team, or the bank with Stop onboarding), Client withdrew (reason "Client withdrew"), or for the bank: no USD account / trying another bank.

**Adding USD later:** Edit shows "Add USD" for clients without it. Before approval it simply joins the normal bank review; after approval the client goes to Bank review, or stays Live while the bank reviews it.

**Checks, on the page and again in n8n:** subject and message present, subject one line, no `[placeholder]`, subject up to 150 and message up to 3,000 characters, and nothing a mail app could turn into a link or call (web addresses in any script, IP addresses, `mailto:`/`tel:`, 7 or more digits in a row).

## 12. The n8n send step

Webhook (Header Auth `x-demo-passcode`, allowed origin the GitHub Pages site) → check the email and build it → make the table if needed → forget earlier days → book a place → read today's bookings → replay them in booking order (5 a day per person, counting `+tags` and Gmail dots as one person, and 20 a day in total; a repeated send key answers "sent" once) → send through Gmail with a Google OAuth2 credential limited to `gmail.send` → on a clear 4xx refusal free the place; on a timeout or 5xx keep it and say "couldn't confirm". Addresses are stored only scrambled. Execution data isn't saved.

The workflow must stay inactive until the owner has set the passcode and Google credential, and the public address must expose only `/webhook/onboarding-send`.

## 13. Sample clients and expected results

Today is 2026-12-07. Expected values (stage, time used, limit, total days, waiting on, next action):

| Id | Stage | Used | Limit | Total | Waiting | Next action |
|---|---|---|---|---|---|---|
| C01 | Fix needed | 12 | 14 | 16 | Client | Send final warning |
| C02 | Fix needed | 7 | 14 | 15 | Client | Send reminder |
| C03 | Compliance review | 3 | 2 | 10 | Our team | Ask reviewer for update |
| C04 | Compliance review | 2 | 4 | 9 | Our team | On track |
| C05 | Bank review | 4 | 3 | 15 | Bank | Ask bank for update |
| C06 | Documents | 9 | 5 | 11 | Client | Send reminder |
| C07 | Company details | 1 | 3 | 1 | Client | On track |
| C08 | Going live | 8 | 5 | 29 | Client | Waiting for reply |
| C09 | Live | | | 19 | Client | Ask for renewed document |
| C10 | Compliance review | 3 | 2 | 13 | Our team | Ask reviewer for update |
| C11 | Rejected | | | | Nobody | Rejected |
| C12 | Live | 3 | 14 | 21 | Client | Ask for correct one |

Headline: 9 onboarding now, 5 past their limit, 20 days typical, 8 need action. If a change breaks one of these, fix the rule, not the expected value, unless EngageX Pay's docs say otherwise.

## 14. Look

Black page, `#0a0a0a` panels, white text at 100/70/55%, hairlines white at 10/20%. Gold `#c8a96a` only for things you can act on, blue `#2b4f8e` on hover. Square panels, pill buttons and inputs. Instrument Sans for text, Playfair Display 500 for page titles and the headline numbers (their PP Hatton is a paid font). Waiting-on colours: copper client, blue our team, violet bank, green live; red only for late, wrong or urgent. Dark only. Works from 320px wide and by keyboard alone.

## 15. Before you finish

Run `npm test`. Open the page at 1440px and 375px and try the changed screens by mouse and keyboard. If you changed a rule, check `sop.html` still says the same thing, and print it to `sop.pdf` (one A4 page). Rebuild `preview.html` and, if `n8n/` changed, `n8n/send-email.json`.

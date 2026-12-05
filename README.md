# Client onboarding demo

A dashboard for a small operations team: where each business client is in onboarding, who is holding things up, and what to do next. The rules follow EngageX Pay's public documentation.

**Independent concept by Farhan Abdul Khader. All clients are made up. This is not an EngageX Pay product.**

- Open it: https://farhanakk.github.io/client-onboarding-dashboard/
- How it works, on one page: https://farhanakk.github.io/client-onboarding-dashboard/sop.html

No login is needed. Each visitor gets their own copy of the sample clients, saved only in their browser. **Reset demo** at the top brings the samples back.

## Run it on your computer

```
npm start     # then open http://127.0.0.1:8080
npm test      # checks the rules and the email step
```

There is nothing to install. `npm start` needs Python, `npm test` needs Node 22 or newer. Pushing to `main` runs the tests and publishes the page.

## Where things are

| File | What it holds |
|---|---|
| `js/settings.js` | Time limits, reminder days, document lists, reasons, sample clients, the email address of the send step |
| `js/rules.js` | Stages, day counts, next action, moves |
| `js/emails.js` | Email wording and checks |
| `js/app.js` | The screens |
| `js/store.js` | Saving in the browser |
| `n8n/` | The send step: `check-email.js` and `send-failed.js` are the code, `send-email.json` is the workflow to import |
| `.agents/skills/onboarding-dashboard/` | Instructions for AI coding tools that work on this project |

After changing a file in `n8n/`, run `node scripts/build-workflow.mjs` and import the workflow again. After changing the page, run `npm run preview` to refresh the skill's single-file copy.

## Real emails

Without a passcode, Send is simulated. With it, n8n sends a real demo email to the address the visitor types, from the owner's Gmail.

1. In n8n, import `n8n/send-email.json`.
2. On **Webhook**, create a Header Auth credential. Name: `x-demo-passcode`. Value: a long random passcode.
3. On **Send with Gmail**, create a Google OAuth2 credential with only this scope: `https://www.googleapis.com/auth/gmail.send`
4. Make only the path `/webhook/onboarding-send` public over https, and activate the workflow.
5. Put that address in `SEND_URL` in `js/settings.js`.

Limits: one recipient, plain text, no web addresses, 5 emails a day to one address and 20 a day in total. To stop all sending, deactivate the workflow. To shut out old visitors, change the passcode.

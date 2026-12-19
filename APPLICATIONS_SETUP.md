# Partner application workflow setup

The onboarding workflow runs inside the existing Hostinger Node.js/Express app. It stores applications in Hostinger MySQL, sends branded mail through Resend, and provides an admin review dashboard and applicant progress accounts.

## Hostinger MySQL

Create the application database for `legacies.global` in Hostinger hPanel or use Hostinger's Node.js database setup operation. The application reads `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` (or `DB_USERNAME`), and `DB_PASSWORD`; it also accepts `DATABASE_URL`. Keep all credentials in Hostinger environment variables.

When the Express process starts with a configured database, it applies the idempotent `CREATE TABLE IF NOT EXISTS` statements in [`database/application-schema.sql`](./database/application-schema.sql). Do not publish SQL setup files or database credentials in `public_html`.

## Required environment variables

Set these in the Hostinger Node.js environment settings. Updating that environment may replace the whole variable set, so keep Hostinger's database variables when changing other values.

| Variable | Purpose |
|---|---|
| `SESSION_SECRET` | Random session-signing value; use at least 32 characters. |
| `ADMIN_USERNAME` | Username for the single administrator. |
| `ADMIN_PASSWORD_HASH` | Scrypt hash, not the plain admin password. Generate it locally with `node scripts/hash-admin-password.mjs`. |
| `ADMIN_NOTIFICATION_EMAIL` | Inbox for new application notices; use `legacies@legacies.global` if appropriate. |
| `RESEND_API_KEY` | Resend API secret. Add it directly in hPanel; never paste it into chat or commit it. |
| `RESEND_FROM` | Verified sender, for example `Legacies Global <applications@legacies.global>`. |
| `BASE_URL` | `https://legacies.global`. |

Generate a session secret locally with Node's crypto module, then paste it directly into the Hostinger environment editor:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Generate the admin password hash in an interactive terminal. The password is not echoed:

```powershell
node scripts/hash-admin-password.mjs
```

Set `ADMIN_PASSWORD_HASH` to the printed hash, and store the actual admin password in a password manager. Do not send either value to support or include them in Git.

Hostinger restarts the Node.js app after environment changes. Confirm the new environment is active in hPanel. Do not add a `.env` file to the deploy bundle.

## Resend sender verification

In Resend, add and verify the sender domain before enabling real delivery. Resend will show the DNS records required for verification; add those records in Hostinger DNS without replacing existing website, mail, or verification records. Set `RESEND_FROM` to an address on the verified domain. Keep the API key only in hPanel's environment settings.

Onboarding notifications always use the display name **Legacies Global**, regardless of the label in `RESEND_FROM`. The email itself includes the Legacies Global logo hosted on the website.

The circular sender avatar shown by some inboxes is separate from the email content and cannot be set by the HTML template. The vector logo is published at [`https://legacies.global/Logo.svg`](https://legacies.global/Logo.svg) for BIMI setup. For inboxes that support BIMI, Google requires domain authentication, a DMARC policy of `quarantine` or `reject` applied to 100% of mail, and a qualifying VMC or CMC certificate. The current DMARC policy should not be tightened until SPF/DKIM alignment and the effect on all domain mail have been reviewed; changing it can affect delivery for other senders using `legacies.global`. See [Google's BIMI requirements](https://knowledge.workspace.google.com/admin/security/set-up-bimi).

The workflow sends:

- A branded receipt to the applicant and an application notice to the admin after submission.
- A branded acceptance email with an account-setup link, or a branded decline email, when an admin changes the application decision.
- A branded password-reset email for accepted applicant accounts.

Failed receipt and decision notifications are recorded in MySQL and can be retried from `/admin`. Email delivery failure does not undo a saved application. Setup and reset links are single-use; account setup links expire after 24 hours, reset links after one hour, and passwords must be 12-200 characters.

## Staging and launch checks

Before using real applicant information, configure a staging site/database and a controlled notification inbox, or schedule a short test window with the site owner. Verify:

1. A synthetic application appears in the admin dashboard and database, and both receipt emails arrive.
2. Moving an application to **In review** updates its status without sending a decision email.
3. Acceptance sends a setup link, account activation works, and the authenticated progress page shows the timeline.
4. Declining a separate synthetic application sends the decline email.
5. Invalid login, expired or reused tokens, CSRF failures, and Resend errors do not disclose protected application data; email failures remain visible for retry.

The privacy notice remains a draft. Before production use, the site owner must publish accurate information about the data controller, lawful basis, retention, hosting and email-provider processing, international transfers, and applicant rights. This workflow does not automatically delete application records.

The admin dashboard is intended for one configured administrator. Multi-admin roles, applicant self-registration before acceptance, and editable onboarding checklists are not included.

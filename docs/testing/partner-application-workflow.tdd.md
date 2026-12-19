# Partner application workflow TDD evidence

## Source and journeys

No separate plan file was supplied. These journeys are derived from the requested onboarding workflow:

- Applicants can submit a partner application and receive branded email updates.
- An administrator can review applications, record a decision, and retry failed notifications.
- Accepted applicants can set or reset a password and view private progress.
- Invalid submissions, unauthenticated access, CSRF failures, and provider errors do not expose application data or silently discard saved applications.

## Execution report

The Express implementation was already present when this verification work resumed, so no valid RED checkpoint for the original implementation is claimed. The added route tests initially returned 401 because their test handlers did not receive the fixture session secret; the fixtures were corrected, with no business-logic change. After pushing to `main`, Hostinger runtime logs revealed its loader requires the entry point synchronously and enforces a three-second listen deadline. Regression tests reproduced both issues; startup now listens before schema initialization, and every schema table uses `CREATE TABLE IF NOT EXISTS`.

| Behavior | Validation | Result |
|---|---|---|
| Application validation, token helpers, branded email escaping, and signed sessions | `npm test` | PASS — 25 tests |
| Application persistence and receipt/admin notices, including Resend failure handling | `npm test` | PASS — mocked database and mocked Resend transport |
| Admin session, CSRF checks, paginated application review, acceptance, and decline | `npm test` | PASS |
| Applicant sign-in, private progress, account activation, and password recovery | `npm test` | PASS |
| Hostinger-compatible synchronous module load and repeatable schema initialization | `node --test tests/node/server-startup.test.js` | PASS — RED confirmed `ERR_REQUIRE_ASYNC_MODULE` and missing idempotent schema clauses before fixes |
| Workflow line/branch/function coverage | `node --test --experimental-test-coverage --test-coverage-include='api/workflow.js' --test-coverage-include='api/workflow-domain.js' --test-coverage-include='api/apply.js' tests/node/application-workflow-domain.test.js tests/node/server-startup.test.js` | 85.75% / 68.78% / 97.87% |
| Syntax of changed server, workflow, and test scripts | `node --check` on changed scripts | PASS |
| Build output in an isolated copy | `node scripts/build-site.mjs` | PASS — 16 pages; admin, onboarding, progress, and thank-you pages present; no PHP or `.htaccess` in the bundle |
| Whitespace | `git -c core.whitespace=cr-at-eol diff --check` | PASS |
| Production deployment and pages | Hostinger build `01a28c4f-ea1e-7866-8806-99d71a615d5b`; HTTP GET `/`, `/admin`, `/onboarding/progress` | PASS — build completed for `a763693`; all three returned HTTP 200 |
| MySQL-backed applicant login route | Synthetic login to `/api/applicant?action=login` | PASS — HTTP 401 for a nonexistent test account, confirming database query availability without sending email |

## Test specification

| # | Guarantee | Test file | Type | Result |
|---|---|---|---|---|
| 1 | Invalid URLs, unsupported crafts, and stale applications are rejected; valid fields are normalized. | `tests/node/application-workflow-domain.test.js` | Unit | PASS |
| 2 | Branded emails escape user content and only accept HTTPS actions. | `tests/node/application-workflow-domain.test.js` | Unit | PASS |
| 3 | Applications are saved before notifications; email failures remain visible without asking applicants to resubmit. | `tests/node/application-workflow-domain.test.js` | Integration-style | PASS |
| 4 | Admin writes require a valid session and CSRF token; application lists include notification history. | `tests/node/application-workflow-domain.test.js` | Integration-style | PASS |
| 5 | Acceptance sends an account setup invitation; decline sends a branded decision email. | `tests/node/application-workflow-domain.test.js` | Integration-style | PASS |
| 6 | Applicant progress requires authentication and returns only applications linked to that account. | `tests/node/application-workflow-domain.test.js` | Integration-style | PASS |
| 7 | Account activation hashes the submitted password and rejects a reused setup link; recovery issues a branded expiring reset link. | `tests/node/application-workflow-domain.test.js` | Integration-style | PASS |
| 8 | Resend transport errors are surfaced while the saved application remains available. | `tests/node/application-workflow-domain.test.js` | Integration-style | PASS |
| 9 | Hostinger can synchronously require the server entry point, and schema creation is safe to retry. | `tests/node/server-startup.test.js` | Startup regression | PASS |

## Coverage and remaining validation

Workflow line coverage is above 80%; branch coverage is 68.78%, so some negative and less-common branches remain untested. Unit and integration-style workflow tests mock the database and email provider. Production checks confirmed MySQL query availability, but no real application was submitted and no Resend delivery or browser E2E has been performed. The deployment was verified on Hostinger after fixing startup; the public pages returned HTTP 200.

Hostinger currently has the six MySQL environment-variable keys configured and MySQL-backed login queries are reachable. Resend credentials, verified sender DNS, admin credentials, and the session secret remain to be configured directly in hPanel. Database schema creation now runs asynchronously after the server begins listening. No Git checkpoint was created because the worktree contains unrelated catalogue changes and pushes to `main` auto-deploy to the live site.

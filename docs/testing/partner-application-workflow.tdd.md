# Partner application workflow TDD evidence

## Source and journeys

No separate plan file was supplied. These journeys are derived from the requested onboarding workflow:

- Applicants can submit a partner application and receive branded email updates.
- An administrator can review applications, record a decision, and retry failed notifications.
- Accepted applicants can set or reset a password and view private progress.
- Invalid submissions, unauthenticated access, CSRF failures, and provider errors do not expose application data or silently discard saved applications.

## Execution report

The Express implementation was already present when this verification work resumed, so no valid RED checkpoint for the original implementation is claimed. The added route tests initially returned 401 because their test handlers did not receive the fixture session secret; the fixtures were corrected, with no business-logic change.

| Behavior | Validation | Result |
|---|---|---|
| Application validation, token helpers, branded email escaping, and signed sessions | `npm test` | PASS — 23 tests |
| Application persistence and receipt/admin notices, including Resend failure handling | `npm test` | PASS — mocked database and mocked Resend transport |
| Admin session, CSRF checks, paginated application review, acceptance, and decline | `npm test` | PASS |
| Applicant sign-in, private progress, account activation, and password recovery | `npm test` | PASS |
| Workflow line/branch/function coverage | `node --test --experimental-test-coverage tests/node/application-workflow-domain.test.js` | 85.77% / 68.78% / 97.87% |
| Syntax of changed Node and browser scripts | `node --check` on each changed script | PASS |
| Build output in an isolated copy | `node scripts/build-site.mjs` | PASS — 16 pages; admin, onboarding, progress, and thank-you pages present; no PHP or `.htaccess` in the bundle |
| Whitespace | `git -c core.whitespace=cr-at-eol diff --check` | PASS |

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

## Coverage and remaining validation

Line coverage is above 80%; branch coverage is 68.78%, so some negative and less-common branches remain untested. The database and email provider are mocked in this suite. No live MySQL, Resend delivery, browser E2E, or production deployment verification has been performed.

Hostinger currently has the six MySQL environment-variable keys configured. Resend credentials, verified sender DNS, admin credentials, and the session secret remain to be configured directly in hPanel. The workflow has not been deployed; database schema creation occurs on startup after deployment. No Git checkpoint was created because the worktree contains other changes and the connected `main` branch auto-deploys to the live site when pushed.

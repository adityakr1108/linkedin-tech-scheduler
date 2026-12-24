# LinkedIn reviews for Aditya Kumar

Monday’s post teaches an engineering lesson. Thursday’s post covers a recent technology announcement. The workflow can publish only the exact text you approve for that day and profile.

## Your inbox

- At 8 AM IST GitHub Actions starts preparing the post. The review email goes through Resend to contact@adityakr1108.tech. GitHub may start late.
- Open a button in the message to see the current draft on adityakr1108.tech. Anyone with this link can act on it. Keep it private. Opening a link never approves anything.
- **Approve** confirms the displayed version for publication. Wait for the page to show **approved**.
- **Edit** lets you change the entire text, including the source link. Choose **Save for review**, check your final text and approve again. Closing without saving leaves the previous status unchanged.
- **Regenerate** asks Workers AI for a fresh version using the same evidence. It clears any existing approval first. If the new text fails review, the previous text remains pending. Check the new text on the page and approve again. Up to five requests per email.
- **Reject** permanently skips that draft. Ignoring the email also skips it. All decisions close at 9 AM IST.
- Review each claim yourself. AI checks can miss mistakes. An unsupported news draft may be discarded and a different story tried once.

## Timing and duplicate protection

The second runner starts at 8:40 AM IST to absorb some queue delays. It waits until 9 AM and requests a single atomic claim from Cloudflare D1. Only an approved, non-test row for the right day, topic and member is eligible. The API window ends at 9:01 AM. If the runner misses the window, the post is skipped. LinkedIn may display a successful submission later. No generation occurs during publishing.

A claimed row cannot be sent twice. Check the LinkedIn profile if an API call times out or a confirmation fails. The workflow avoids automatic retries after a claim. [GitHub scheduling limitations](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

## Testing and maintenance

[Run workflow](https://github.com/adityakr1108/linkedin-tech-scheduler/actions/workflows/linkedin.yml) on main. Select knowledge or news, then preview for private output or test-email for a practice email that expires in one hour. Neither option publishes. Test approvals cannot be claimed. The private logs include preview information. Keep this repository private.

To pause, disable the workflow and cancel outstanding runs. For an existing approval before the deadline, select Reject. Do not restore an older automatic-publishing workflow.

GitHub [secrets](https://github.com/adityakr1108/linkedin-tech-scheduler/settings/secrets/actions) include GROQ_API_KEY, LINKEDIN_ACCESS_TOKEN and REVIEW_TOKEN. The [variable](https://github.com/adityakr1108/linkedin-tech-scheduler/settings/variables/actions) PUBLISH_AS pins the LinkedIn member ID. Renew your [LinkedIn access token](https://www.linkedin.com/developers/tools/oauth/token-generator) before expiry with openid, profile and w_member_social. Run a preview to confirm the account. Use the [Groq console](https://console.groq.com/keys) to manage the model key.

Cloudflare Pages production uses RESEND_API_KEY and REVIEW_TOKEN_SHA256, the lowercase hex SHA-256 of REVIEW_TOKEN with no newline. REVIEW_DB binds the dedicated linkedin-reviews database, initialized from review.sql in the portfolio. AI binds Workers AI for user-requested rewrites. Keep secrets out of files, messages and logs. History comes from D1 for scheduled drafts. The older history.json serves local previews only. Test rows are pruned on a subsequent submission after expiry.

Run python -m unittest -v with Python 3.11 or newer. No extra packages are required. The UI and service tests are in the portfolio repository and run with npm test on Node 24.

# LinkedIn reviews for Aditya Kumar

## Personal schedules

Open **Scheduler** from the owner sidebar or next to **New post** on a member calendar. Check individual weekdays or select **Every day**. Each selected day has a post type and a source. Writing style, attachment and perspective apply across the week. Days using **My own notes** share the same facts. Update the notes when you want a new topic. Automatic news uses recent first-party feeds. A slot may stay empty if the scheduler cannot find fresh material.

**Pause schedule** takes effect immediately for future runs, preserving the last saved plan and existing drafts. **Save paused** edits the plan without activating it. **Save & resume** restarts future slots. Missed slots expire. Already submitted provider requests cannot be recalled. The shared cron and GitHub triggers still check eligibility, but paused accounts make no automatic model calls. Manual generation and tests still use AI.

Members start paused. **Enable schedule** opts into private drafts at the selected hour in India, even after signing out. Only **Publish now** shares a member post. Existing posts, revoked accounts and repeated triggers for the same date are skipped. The scheduler shows the most recent attempt. Member generation shares the hourly AI limit.

In **Scheduler → Review & publishing**, the owner chooses when to prepare the draft and when to publish an approved version. Both times are in IST on the same day, with defaults of 8 AM and 9 AM. Approval stays manual. Allow time for AI generation and email delivery. Set changes at least 70 minutes before the first affected event so the next hourly check can pick them up. Existing drafts retain their deadline until edited and saved again. Weekday selections control draft generation. Existing manual slots still get reminders and can publish with approval. Pausing also blocks reminders and new publication claims for all dates. Resume before the relevant run to use a pending slot.

Apply `studio/schedules.sql` after the beta tables and before upgrading the portfolio API, Actions runner and Studio Worker. The owner and member schedules use separate tables in the shared D1 database.

## Private member beta

Use **Members → Manage** in the owner workspace to change access. **Revoke access** signs the member out everywhere and blocks future sign-ins, including attempts with a fresh invitation. **Restore access** allows a new LinkedIn sign-in and keeps the existing calendar. **Remove member** requires typing `REMOVE` and permanently deletes the membership, sessions, directory entry, drafts and Studio publishing records. The person needs an unused invitation to rejoin. These controls do not change posts on LinkedIn or cancel requests already sent to LinkedIn.

Before upgrading an existing database without `beta_members.revoked_at`, apply `studio/beta-access-migration.sql` once. Fresh installations include the column in `studio/beta.sql`.

Open [Members](https://studio.adityakr1108.tech/beta/members) after signing in as owner to see who joined, how many invitations remain valid, session status, latest sign-in and Studio activity in IST, and confirmed post counts. Refresh to update. A valid session does not indicate that a browser tab is open. Activity timestamps update at most once a minute. Names are encrypted separately from tokens after the member accepts the sign-in notice. The owner directory excludes draft text, access tokens and LinkedIn identifiers. For older installations, reapply the idempotent `studio/beta.sql` before deploying the directory.

Sign in at [the owner sign-in page](https://studio.adityakr1108.tech/admin/login) and select **Members → Invite a member**. Create one private invitation per person. A link admits the first new LinkedIn account that completes sign-in and expires after 24 hours. Anyone with the link can redeem it. Returning members can use [the member sign-in page](https://studio.adityakr1108.tech/login).

Members pick a date on their own calendar, write a draft or supply notes for AI, choose an image style and select **Save draft**. For immediate public sharing, select **Review post**, check the name, text and graphic, then select **Publish now**. The date is a planning label. There is no beta auto-publishing job. Check LinkedIn before taking any action on an unconfirmed submission. Account → Sign out deletes the current session. Account → Delete workspace removes that membership, all its sessions and its Studio posts. Returning after deletion requires a new invitation.

The beta uses separate D1 tables in `studio/beta.sql`. Apply them once before deploying. Configure the LinkedIn app with Sign In with LinkedIn using OpenID Connect and Share on LinkedIn. Register exactly `https://studio.adityakr1108.tech/beta/callback`. See [privacy and terms](https://studio.adityakr1108.tech/beta/privacy). Set the Worker secrets `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` and `BETA_SESSION_KEY` (32 random bytes encoded as standard Base64). Never collect tokens from members. Encrypted tokens are session-only, with at most 12 hours of access. The hourly Worker trigger cleans expired sessions, invitations and OAuth states and prepares opted-in private drafts. Clear beta sessions on key rotation. Keep the owner's personal workflow credentials separate.

### Owner account

By default, Monday teaches an engineering lesson and Thursday covers a recent technology announcement. The workflow publishes the approved text and attachment for the selected date and profile.

## [Open Studio](https://studio.adityakr1108.tech)

### Cloudflare owner publishing

The owner publishing clock uses Durable Object alarms at the reminder and
publication times. It sends one reminder when a live post is still pending
within 30 minutes of its deadline. Approved posts receive no reminder. Explicit
rate-limit rejections and preparation failures can retry for up to ten minutes.
Unconfirmed submissions require a profile check before rescheduling. Publishing
failures are recorded in Worker logs.

To activate after deploying, configure the Worker with the owner's existing
`STUDIO_MEMBER`, `STUDIO_OWNER`, and `LINKEDIN_ACCESS_TOKEN`, and enable
`OWNER_PUBLISHING_ENABLED=true`. The Worker also needs its existing D1 and
MAIL bindings. Then set the GitHub Actions repository variable
`CLOUDFLARE_PUBLISHING=true` to stop GitHub from publishing. GitHub continues
preparing drafts. The Worker sends the pending-review reminder. Verify the Worker is configured
before switching the GitHub variable. Never paste credentials into the repository.
The Worker publisher is off by default until explicitly enabled.

Use the owner Gmail address and enter the eight-digit sign-in code in the same browser within ten minutes. Each code works once. Sessions last twelve hours. Sign out on shared devices.

- Select any upcoming date in **Calendar**, or choose **New post** and set the date. The date picker shows the current publication time in IST. Your scheduler controls recurring drafts. You can add a manual post on any open date. Moving a draft clears its approval and expires the earlier email link. **Generate with AI** uses the notes you paste. Include source text for news because the writer does not fetch URLs.
- **Auto** draws a diagram for recognized engineering topics and a branded headline cover for other topics and news. You can select **Headline cover** or **Text only**. View the image in Studio or on the private page linked from the review email. Approval stores the exact PNG shown. Upload failure stops the post. Older text-only approvals stay text-only.
- Check the LinkedIn preview, select **Save for review**, then **Approve** to schedule that exact version. Saving an edit or regenerating an approved post clears approval. **Withdraw approval** returns a scheduled post to the review queue.
- Each date holds one post. At your review time the scheduler requests a reminder for a saved draft instead of generating another one. Rejecting a draft permanently skips that slot. An approved post can publish only while the scheduler is active.
- **Published** tracks confirmations received by this scheduler. Check LinkedIn before retrying an unconfirmed post. **Test drafts** are separate and cannot publish.

### Maintaining Studio

The scheduler uses Groq’s openai/gpt-oss-120b. Studio and email rewrites use the same model through Workers AI. Sync studio/writer.js with writer.js in the portfolio project. Both previews render source-labelled cards directly from three reviewed bullet lines, without an image API.

In **New post → Post type**, choose a format or select **Custom post** and describe your own format in the AI writer. The optional perspective field guides the draft and is not saved separately. Members start with their most recently modified post’s type. The owner can change a manual draft’s format on any date. Monday and Thursday still use the original scheduling keys for automated lessons and news.

Existing beta databases without a `beta_posts.topic` column require `studio/beta-post-type-migration.sql` once before the Worker upgrade. New installations use `studio/beta.sql`.

Sync `studio/visual.js` and `studio/post-types.js` to `post-visual.js` and `post-types.js` in the portfolio repository for the email review page. Existing databases without image fields require the one-time `review-visual-migration.sql` from that repository. Fresh deployments use `review.sql`.

The Cloudflare Worker in `studio/` shares the portfolio's D1 reviews database. Apply `schema.sql` once to that database for login storage. Configure Worker secrets `STUDIO_OWNER` with the verified email destination and `STUDIO_MEMBER` with the scheduler's `PUBLISH_AS` value. Keep the LinkedIn token in GitHub Actions. The Worker uses Workers AI and Cloudflare email for sign-in. The portfolio Pages function sends review emails via Resend.

From `studio/` run `npm ci`, `npm test` and `npm run deploy` with an authorized Wrangler session. The Worker deploys separately from the scheduler and portfolio.

## Your inbox

- At the selected review time GitHub Actions starts preparing the post. The review email goes through Resend to contact@adityakr1108.tech. GitHub may start late.
- Open a button in the message to see the current draft on adityakr1108.tech. Anyone with this link can act on it. Keep it private. Opening a link never approves anything.
- **Approve** confirms the displayed version for publication. Wait for the page to show **approved**.
- **Edit** lets you change the entire text, including the source link. Choose **Save for review**, check your final text and approve again. Closing without saving leaves the previous status unchanged.
- **Regenerate** asks Workers AI for a fresh version using the same evidence. It clears any existing approval first. If the new text fails review, the previous text remains pending. Check the new text on the page and approve again. Up to five requests per email.
- **Reject** permanently skips that draft. Ignoring the email also skips it. Decisions close at the time shown on the draft.
- Review each claim yourself. AI checks can miss mistakes. An unsupported news draft may be discarded and a different story tried once.

## Timing and duplicate protection

The workflow wakes hourly at 10 minutes past the UTC hour. It requests due times for today and tomorrow in India, covers the hour starting ten minutes after the trigger, and exits when no event is due. On an eligible run it waits for the chosen minute and checks the schedule again. Both checks and waiting use GitHub Actions minutes. Check your usage if you schedule often. At publication time the workflow requests a single atomic claim from Cloudflare D1. Only an approved, non-test row for the right day, topic and member is eligible. The API window lasts one minute from the stored deadline. If the runner misses the window, the post is skipped. LinkedIn may display a successful submission later. No generation occurs during publishing.

A claimed row cannot be sent twice. Check the LinkedIn profile if an API call times out or a confirmation fails. The workflow avoids automatic retries after a claim. [GitHub scheduling limitations](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

## Testing and maintenance

[Run workflow](https://github.com/adityakr1108/linkedin-tech-scheduler/actions/workflows/linkedin.yml) on main. Select knowledge or news, then preview for private output or test-email for a practice email that expires in one hour. Neither option publishes. Test approvals cannot be claimed. The private logs include preview information. Keep this repository private.

The Studio owner can also use **Test drafts → Run test workflow** to request the existing test-email run. Set `STUDIO_GITHUB_ACTIONS_TOKEN` as a production Worker secret using a fine-grained GitHub token restricted to this repository with **Actions: Read and write**. The button dispatches `linkedin.yml` on `main` and keeps the result in the owner’s test workflow. Refresh Test drafts after the run completes.

To pause, disable the workflow and cancel outstanding runs. For an existing approval before the deadline, select Reject. Do not restore an older automatic-publishing workflow.

GitHub [secrets](https://github.com/adityakr1108/linkedin-tech-scheduler/settings/secrets/actions) include GROQ_API_KEY, LINKEDIN_ACCESS_TOKEN and REVIEW_TOKEN. The [variable](https://github.com/adityakr1108/linkedin-tech-scheduler/settings/variables/actions) PUBLISH_AS pins the LinkedIn member ID. Renew your [LinkedIn access token](https://www.linkedin.com/developers/tools/oauth/token-generator) before expiry with openid, profile and w_member_social. Run a preview to confirm the account. Use the [Groq console](https://console.groq.com/keys) to manage the model key.

Cloudflare Pages production uses RESEND_API_KEY and REVIEW_TOKEN_SHA256, the lowercase hex SHA-256 of REVIEW_TOKEN with no newline. REVIEW_DB binds the dedicated linkedin-reviews database, initialized from review.sql in the portfolio. AI binds Workers AI for user-requested rewrites. Keep secrets out of files, messages and logs. History comes from D1 for scheduled drafts. The older history.json serves offline previews only. Run review.sql once to initialize or backfill used_topics. GitHub previews, practice emails and live drafts share this persistent history. Selecting a preview consumes the topic. Expired or rejected drafts do not release it. Once the curated catalogue is exhausted the scheduler checks the recent feeds and skips if no suitable source is available. Rewriting one draft keeps the original topic. Test rows are pruned on a subsequent submission after expiry.

Run python -m unittest -v with Python 3.11 or newer. No extra packages are required. The UI and service tests are in the portfolio repository and run with npm test on Node 24.

## Public Studio rollout

Public signup is configured in `studio/wrangler.toml`. The public root opens `/login`. Members create accounts at `/signup` and use the calendar at `/beta`. The owner signs in at `/admin/login` and opens the private workspace at `/admin`. The existing LinkedIn OAuth callback stays at `/beta/callback`. Email signup collects name, email, mobile and current role. Only email is verified by OTP. LinkedIn signup and account linking use the existing OAuth app and callback. Members can save manual drafts without a LinkedIn grant. Publishing and scheduling an exact approved draft require a valid LinkedIn connection. AI approval is separate.

Before deploying the public build:

1. Apply `studio/public-studio.sql` to the existing Studio D1 database after the beta and scheduling migrations. From `studio/`, run `npx wrangler d1 execute linkedin-reviews --remote --file public-studio.sql`.
2. Create the Cloudflare queue `studio-email-otp` using `npx wrangler queues create studio-email-otp`. The Worker acts as both producer and consumer. The queue contains only a short-lived challenge reference.
3. Add Worker secrets `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `STUDIO_OTP_RESEND_KEY`, and `STUDIO_OTP_FROM` using `npx wrangler secret put NAME`. Use a dedicated Redis database, a scoped Resend key, and a verified sender address. Keep the existing `BETA_SESSION_KEY`, LinkedIn credentials and owner email binding. Public member OTP delivery uses Resend, including idempotent retries. Owner sign-in remains on its existing flow.
4. Review `STUDIO_AI_MONTHLY_LIMIT` before deploying. The initial shared ceiling is 500 AI units per UTC calendar month. The owner sets each member's allowance under **Members → AI access requests**. A post generation request spends one unit per provider call, including an optional visual repair. A resume review spends three units. Signed-in members can continue drafting manually when AI is unavailable.
5. Run `npm ci`, `npm test`, `npm run build`, and deploy with the existing authorized Wrangler workflow. Verify delivery to a test mailbox, sign in using the code, and confirm that a manual draft shows **Connect LinkedIn to publish**. Approve a test AI request and run a single resume review before sharing the public member URL.

Resume PDFs and DOCX files are parsed in the browser. Scanned pages use bundled English OCR. Only the extracted text needed for a review goes to Workers AI after common contact details are redacted. Recent output includes a versioned rubric and line-level suggestions. The original document and review response are not stored in Studio. Explicitly approved career facts are saved independently and can be selected as a scheduled draft source.

Before deploying extra AI usage requests, run the D1 migration from `studio/`.

```powershell
npx --yes wrangler@4.169.1 d1 execute linkedin-reviews --remote --file ai-extra-usage.sql
```

Approved members request up to 20 extra units per UTC calendar month from **My profile → Monthly AI usage**. The owner reviews pending requests under **AI access → Extra units**. Approval adds units for the current month and usage still counts against the shared ceiling. Studio sends the owner an email through the existing queue and Resend configuration.

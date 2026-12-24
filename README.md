# LinkedIn reviews for Aditya Kumar

## Private member beta

Use **Members → Manage** in the owner workspace to change access. **Revoke access** signs the member out everywhere and blocks future sign-ins, including attempts with a fresh invitation. **Restore access** allows a new LinkedIn sign-in and keeps the existing calendar. **Remove member** requires typing `REMOVE` and permanently deletes the membership, sessions, directory entry, drafts and Studio publishing records. The person needs an unused invitation to rejoin. These controls do not change posts on LinkedIn or cancel requests already sent to LinkedIn.

Before upgrading an existing database without `beta_members.revoked_at`, apply `studio/beta-access-migration.sql` once. Fresh installations include the column in `studio/beta.sql`.

Open [Members](https://studio.adityakr1108.tech/beta/members) after signing in as owner to see who joined, how many invitations remain valid, session status, latest sign-in and Studio activity in IST, and confirmed post counts. Refresh to update. A valid session does not indicate that a browser tab is open. Activity timestamps update at most once a minute. Names are encrypted separately from tokens after the member accepts the sign-in notice. The owner directory excludes draft text, access tokens and LinkedIn identifiers. For older installations, reapply the idempotent `studio/beta.sql` before deploying the directory.

Sign in at [the owner workspace](https://studio.adityakr1108.tech) and select **Members → Invite a member**. Create one private invitation per person. A link admits the first new LinkedIn account that completes sign-in and expires after 24 hours. Anyone with the link can redeem it. Returning members can use [the member sign-in page](https://studio.adityakr1108.tech/beta).

Members pick a date on their own calendar, write a draft or supply notes for AI, choose an image style and select **Save draft**. For immediate public sharing, select **Review post**, check the name, text and graphic, then select **Publish now**. The date is a planning label. There is no beta auto-publishing job. Check LinkedIn before taking any action on an unconfirmed submission. Account → Sign out deletes the current session. Account → Delete workspace removes that membership, all its sessions and its Studio posts. Returning after deletion requires a new invitation.

The beta uses separate D1 tables in `studio/beta.sql`. Apply them once before deploying. Configure the LinkedIn app with Sign In with LinkedIn using OpenID Connect and Share on LinkedIn. Register exactly `https://studio.adityakr1108.tech/beta/callback`. See [privacy and terms](https://studio.adityakr1108.tech/beta/privacy). Set the Worker secrets `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` and `BETA_SESSION_KEY` (32 random bytes encoded as standard Base64). Never collect tokens from members. Encrypted tokens are session-only, with at most 12 hours of access. The hourly Worker trigger only cleans expired sessions, invitations and OAuth states. Clear beta sessions on key rotation. Keep the owner's personal workflow credentials separate.

### Owner account

Monday’s post teaches an engineering lesson. Thursday’s post covers a recent technology announcement. The workflow publishes the approved text and attachment for the selected date and profile.

## [Open Studio](https://studio.adityakr1108.tech)

Use the owner Gmail address and enter the eight-digit sign-in code in the same browser within ten minutes. Each code works once. Sessions last twelve hours. Sign out on shared devices.

- Select any upcoming date in **Calendar**, or choose **New post** and set the date. All posts run at 9 AM IST. Monday and Thursday keep their regular categories. Other dates accept either category and stay empty unless you create a draft. Moving a draft clears its approval and expires the earlier email link. **Generate with AI** uses the notes you paste. Include source text for news because the writer does not fetch URLs.
- **Auto** draws a diagram for recognized engineering topics and a branded headline cover for other topics and news. You can select **Headline cover** or **Text only**. View the image in Studio or on the private page linked from the review email. Approval stores the exact PNG shown. Upload failure stops the post. Older text-only approvals stay text-only.
- Check the LinkedIn preview, select **Save for review**, then **Approve** to schedule that exact version. Saving an edit or regenerating an approved post clears approval. **Withdraw approval** returns a scheduled post to the review queue.
- Each date holds one post. At 8 AM the scheduler requests a reminder for a saved draft instead of generating another one. Rejecting a draft permanently skips that slot. A post approved in advance stays scheduled until you withdraw it, change it or reject it.
- **Published** tracks confirmations received by this scheduler. Check LinkedIn before retrying an unconfirmed post. **Test drafts** are separate and cannot publish.

### Maintaining Studio

The scheduler uses Groq’s openai/gpt-oss-120b. Studio and email rewrites use the same model through Workers AI. Sync studio/writer.js with writer.js in the portfolio project. Both previews render source-labelled cards directly from three reviewed bullet lines, without an image API.

In **New post → Post type**, choose a format or select **Custom post** and describe your own format in the AI writer. The optional perspective field guides the draft and is not saved separately. Members start with their most recently modified post’s type. The owner can change a manual draft’s format on any date. Monday and Thursday still use the original scheduling keys for automated lessons and news.

Existing beta databases without a `beta_posts.topic` column require `studio/beta-post-type-migration.sql` once before the Worker upgrade. New installations use `studio/beta.sql`.

Sync `studio/visual.js` and `studio/post-types.js` to `post-visual.js` and `post-types.js` in the portfolio repository for the email review page. Existing databases without image fields require the one-time `review-visual-migration.sql` from that repository. Fresh deployments use `review.sql`.

The Cloudflare Worker in `studio/` shares the portfolio's D1 reviews database. Apply `schema.sql` once to that database for login storage. Configure Worker secrets `STUDIO_OWNER` with the verified email destination and `STUDIO_MEMBER` with the scheduler's `PUBLISH_AS` value. Keep the LinkedIn token in GitHub Actions. The Worker uses Workers AI and Cloudflare email for sign-in. The portfolio Pages function sends review emails via Resend.

From `studio/` run `npm ci`, `npm test` and `npm run deploy` with an authorized Wrangler session. The Worker deploys separately from the scheduler and portfolio.

## Your inbox

- At 8 AM IST GitHub Actions starts preparing the post. The review email goes through Resend to contact@adityakr1108.tech. GitHub may start late.
- Open a button in the message to see the current draft on adityakr1108.tech. Anyone with this link can act on it. Keep it private. Opening a link never approves anything.
- **Approve** confirms the displayed version for publication. Wait for the page to show **approved**.
- **Edit** lets you change the entire text, including the source link. Choose **Save for review**, check your final text and approve again. Closing without saving leaves the previous status unchanged.
- **Regenerate** asks Workers AI for a fresh version using the same evidence. It clears any existing approval first. If the new text fails review, the previous text remains pending. Check the new text on the page and approve again. Up to five requests per email.
- **Reject** permanently skips that draft. Ignoring the email also skips it. All decisions close at 9 AM IST.
- Review each claim yourself. AI checks can miss mistakes. An unsupported news draft may be discarded and a different story tried once.

## Timing and duplicate protection

The workflow checks dates daily. The second runner starts at 8:40 AM IST to absorb some queue delays. It waits until 9 AM and requests a single atomic claim from Cloudflare D1. Only an approved, non-test row for the right day, topic and member is eligible. The API window ends at 9:01 AM. If the runner misses the window, the post is skipped. LinkedIn may display a successful submission later. No generation occurs during publishing.

A claimed row cannot be sent twice. Check the LinkedIn profile if an API call times out or a confirmation fails. The workflow avoids automatic retries after a claim. [GitHub scheduling limitations](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

## Testing and maintenance

[Run workflow](https://github.com/adityakr1108/linkedin-tech-scheduler/actions/workflows/linkedin.yml) on main. Select knowledge or news, then preview for private output or test-email for a practice email that expires in one hour. Neither option publishes. Test approvals cannot be claimed. The private logs include preview information. Keep this repository private.

To pause, disable the workflow and cancel outstanding runs. For an existing approval before the deadline, select Reject. Do not restore an older automatic-publishing workflow.

GitHub [secrets](https://github.com/adityakr1108/linkedin-tech-scheduler/settings/secrets/actions) include GROQ_API_KEY, LINKEDIN_ACCESS_TOKEN and REVIEW_TOKEN. The [variable](https://github.com/adityakr1108/linkedin-tech-scheduler/settings/variables/actions) PUBLISH_AS pins the LinkedIn member ID. Renew your [LinkedIn access token](https://www.linkedin.com/developers/tools/oauth/token-generator) before expiry with openid, profile and w_member_social. Run a preview to confirm the account. Use the [Groq console](https://console.groq.com/keys) to manage the model key.

Cloudflare Pages production uses RESEND_API_KEY and REVIEW_TOKEN_SHA256, the lowercase hex SHA-256 of REVIEW_TOKEN with no newline. REVIEW_DB binds the dedicated linkedin-reviews database, initialized from review.sql in the portfolio. AI binds Workers AI for user-requested rewrites. Keep secrets out of files, messages and logs. History comes from D1 for scheduled drafts. The older history.json serves offline previews only. Run review.sql once to initialize or backfill used_topics. GitHub previews, practice emails and live drafts share this persistent history. Selecting a preview consumes the topic. Expired or rejected drafts do not release it. Once the curated catalogue is exhausted the scheduler checks the recent feeds and skips if no suitable source is available. Rewriting one draft keeps the original topic. Test rows are pruned on a subsequent submission after expiry.

Run python -m unittest -v with Python 3.11 or newer. No extra packages are required. The UI and service tests are in the portfolio repository and run with npm test on Node 24.

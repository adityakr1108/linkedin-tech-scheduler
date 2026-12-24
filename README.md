# Aditya’s LinkedIn scheduler

GitHub Actions prepares and publishes a public text post to one personal LinkedIn profile. Your laptop can be off. This repository runs independently of ChatGPT, Codex, Upload-Post, the portfolio and Cloudflare.

| Day | Target time in India | Topic |
| --- | --- | --- |
| Monday | 9 AM | A practical engineering lesson with a source and a trade-off |
| Thursday | 9 AM | One story from a first-party feed published in the previous seven days |

The workflow starts at 03:30 UTC. GitHub can delay or drop a scheduled run. Generation and checks take additional time. Runs arriving after the morning window skip posting. [GitHub scheduling details](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

## One-time setup

1. Create a [Groq API key](https://console.groq.com/keys) on the Free plan. The workflow uses two requests to `openai/gpt-oss-120b` per draft, up to four if the draft needs revision for formatting or unsupported details. Every revision must pass review. [Review Groq quotas](https://console.groq.com/docs/rate-limits).
2. Create or select an app in [LinkedIn Developers](https://www.linkedin.com/developers/apps). Complete any Page association or verification LinkedIn requests using a Page you manage. The target for this workflow remains your personal profile. Under **Products**, request **Share on LinkedIn** and **Sign In with LinkedIn using OpenID Connect**. Wait for both to be available under Auth. [Share API](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/share-on-linkedin) · [OpenID Connect](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2)
3. Open the [LinkedIn token generator](https://www.linkedin.com/developers/tools/oauth/token-generator). Choose that app and the member authorization flow (3-legged OAuth). Select `openid`, `profile` and `w_member_social`. Sign in as the intended author, authorize the app and note the expiry. Copy the **access token**. [LinkedIn instructions](https://learn.microsoft.com/en-us/linkedin/shared/authentication/developer-portal-tools)
4. Open [Actions secrets](https://github.com/adityakr1108/linkedin-tech-scheduler/settings/secrets/actions). Use **New repository secret** twice.

   | Name | Secret value |
   | --- | --- |
   | `GROQ_API_KEY` | Groq key |
   | `LINKEDIN_ACCESS_TOKEN` | LinkedIn member access token |

   Paste each raw value alone, without quotes or a Bearer prefix. Keep credentials out of commits, chat and workflow inputs. GitHub supplies the repository token automatically.
5. Go to [LinkedIn tech posts](https://github.com/adityakr1108/linkedin-tech-scheduler/actions/workflows/linkedin.yml) and click **Run workflow** on main. Choose **knowledge**, then repeat for **news**. Open each run’s **Summary**. Check the author name, draft and link. Manual runs never publish. A source-only check can succeed without secrets. Wait for a full draft and the correct profile before enabling. A preview checks identity, not writing permission.
6. To enable automatic posting, open [Actions variables](https://github.com/adityakr1108/linkedin-tech-scheduler/settings/variables/actions). Create a **New repository variable** named `PUBLISH_AS`. Paste only the ID to the right of the equals sign in the preview summary. This is the member identifier returned by LinkedIn. Do not enter the token, display name or profile URL. Once set, future scheduled runs publish publicly without asking for further review.

## Maintenance

- The private preview log includes the connected profile name, member ID and reviewed draft, matching the run summary. Keep the repository private.
- To pause, delete the `PUBLISH_AS` variable. Cancel any in-progress run separately. Manual previews still work.
- Renew the LinkedIn access token before its displayed expiry, typically 60 days. Replace the existing secret and run another preview. [LinkedIn token lifetime and refresh eligibility](https://learn.microsoft.com/en-us/linkedin/shared/authentication/programmatic-refresh-tokens)
- Check **Actions** for results. Each successful publication has a LinkedIn confirmation in its summary. A missing source, declined draft, invalid token, identity mismatch or failed reservation prevents publication. A successful preview does not test the live post endpoint.
- The job reserves the Indian calendar date in `history.json` using the GitHub Contents API before sending a single LinkedIn request. An entry records an attempt, even if LinkedIn times out. Check the profile before manually posting anything after an error. Re-running a scheduled workflow never publishes again. Keep history intact.
- The second model call checks the draft against supplied evidence. AI can still make mistakes. Avoid private information in topics. The model receives only the selected reference material and recent topic titles.
- GitHub-hosted runner time and Groq usage count against their respective account quotas. No paid model fallback is configured.

## Development

Use Python 3.11 or newer. There are no package dependencies.

```sh
python -m unittest -v
python scheduler.py preview knowledge
python scheduler.py preview news
```

With neither API secret, previews list source candidates. Add new lessons or trusted RSS feeds in [topics.py](topics.py). The scheduler rotates lessons after each reserved Monday and excludes previously selected news URLs. Changes to the repository never trigger public posting.

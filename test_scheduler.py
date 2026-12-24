from datetime import datetime, timezone
import json
import os
from unittest import TestCase
from unittest.mock import patch

import scheduler as app
import sources


MON = datetime(2026, 12, 28, 3, 30, tzinfo=timezone.utc)
THU = MON.replace(day=31)
ENV = {"SCHEDULE": app.CRON, "GITHUB_EVENT_NAME": "schedule", "GITHUB_REF": "refs/heads/main",
       "GITHUB_RUN_ATTEMPT": "1", "GITHUB_REPOSITORY": app.REPO,
       "PUBLISH_AS": "member123", "GROQ_API_KEY": "mock", "LINKEDIN_ACCESS_TOKEN": "mock"}
POST = ("An example of a retried request with a stable key. " * 10).strip() + (
    "\n\n• Retry — A request may already have succeeded."
    "\n• Identity — Reuse its key for the same operation."
    "\n• Result — Return the previous result.")
OPTIONS = sources.candidates("knowledge", MON, [])
AUDIT = {"approved": True, "unsupported": "",
         "quote1": "the server may already have committed the operation",
         "quote2": "same ID and same parameters",
         "quote3": "return an equivalent response without repeating the mutation"}


def result(data):
    return {"choices": [{"finish_reason": "stop", "message": {"content": json.dumps(data)}}]}


class TestSources(TestCase):
    def test_specialist_shorthand_needs_explanation(self):
        self.assertIn("OCI", app.format_issue(POST + " An OCI registry.", ""))
        self.assertIsNone(app.format_issue(POST + " Open Container Initiative (OCI) registry. #ETL", ""))
        self.assertIsNone(app.format_issue(POST + " PID (process identifier) limits.", ""))

    def test_readable_draft_before_review(self):
        original = "A change.\n\n\n- Check retries\n* Measure errors\n\nWhat would you test? #APIs #Go"
        expected = "A change.\n\n• Check retries\n• Measure errors\n\nWhat would you test?\n\n#APIs #Go"
        self.assertEqual(app.prepare_post("news", original), expected)
        self.assertEqual(app.prepare_post("news", expected), expected)

    def test_scenario_label_only_for_lessons(self):
        self.assertEqual(app.prepare_post("knowledge", POST), "Imagine this.\n\n" + POST)
        self.assertEqual(app.prepare_post("knowledge", "Suppose " + POST), "Suppose " + POST)
        self.assertEqual(app.prepare_post("news", POST), POST)

    def test_slots(self):
        self.assertEqual(app.slot(MON,MON), ("2026-12-28", "knowledge"))
        self.assertEqual(app.slot(THU,THU), ("2026-12-31", "news"))
        self.assertEqual(app.slot_key(MON.replace(day=29)), ("2026-12-29", "custom"))
        for time in (MON.replace(minute=29), THU.replace(hour=7)):
            with self.assertRaises(RuntimeError):
                app.slot(time,MON)

    def test_reject_bad_sources(self):
        def rss(url, date):
            return (f"<rss><channel><item><title>Release</title><link>{url}</link>"
                    f"<description>{POST}</description><pubDate>{date}</pubDate>"
                    "</item></channel></rss>").encode()
        host = "github.blog"
        good = "https://github.blog/new"
        self.assertEqual(len(sources.parse_feed(rss(good, MON.isoformat()), host, THU)), 1)
        for link in ["https://github.blog.fake.com/", "http://github.blog/", "https://x@github.blog"]:
            self.assertFalse(sources.parse_feed(rss(link, MON.isoformat()), host, THU))
        for date in ("invalid", "2026-12-01T12:00:00Z", "2027-01-01T00:00:00Z"):
            self.assertFalse(sources.parse_feed(rss(good, date), host, THU))

    def test_no_reusing_an_article(self):
        with patch("sources.fetch", return_value=OPTIONS.copy()):
            with self.assertRaises(RuntimeError):
                sources.candidates("news", THU, OPTIONS)

    def test_rotate(self):
        next_lesson = sources.candidates("knowledge", THU, OPTIONS)
        self.assertNotEqual(next_lesson, OPTIONS)

    def test_no_wrap_after_catalogue_exhaustion(self):
        used = [{"title":t, "url":u} for t,u,_ in sources.LESSONS]
        with patch("sources.fetch",return_value=[]), self.assertRaises(RuntimeError):
            sources.candidates("knowledge",MON,used)

    def test_news_tracking_links_and_rewording(self):
        old = {"title":"Introducing Go cache updates","url":"https://github.blog/update"}
        items = [dict(old,title="Another title",url=old["url"]+"/?utm_campaign=x",evidence=POST),
                 dict(old,title="Go cache updates now available",url="https://github.blog/second",evidence=POST)]
        with patch("sources.fetch",return_value=items), self.assertRaises(RuntimeError):
            sources.candidates("news",THU,[old])

    def test_prefer_clear_stories(self):
        hard = dict(title="BYOL ISO SCCM updates", url="https://github.blog/a", evidence=POST)
        clear = dict(title="Faster builds", url="https://github.blog/b", evidence=POST)
        with patch("sources.fetch", side_effect=lambda *args: [hard,clear]):
            self.assertEqual(sources.candidates("news", THU, [])[0], clear)


@patch.dict(os.environ, ENV, clear=True)
class TestPublishing(TestCase):
    def setUp(self):
        def times():
            target=self.clock.now.return_value
            return dict(configured=False, paused=False, deadline=int(target.timestamp()*1000),
                        reviewAt=int(target.timestamp()*1000)-3600000)
        self.plan = self.enterContext(patch("scheduler.live_plan", return_value={"configured": False, "paused": False}))
        self.enterContext(patch("builtins.print"))
        self.api = self.enterContext(patch("scheduler.api"))
        self.enterContext(patch("scheduler.summary"))
        self.clock = self.enterContext(patch("scheduler.datetime"))
        self.clock.now.return_value = MON
        self.clock.fromtimestamp.side_effect = datetime.fromtimestamp
        self.plan.return_value = times()
        self.api.side_effect = [{"sub": "member123"}, {"approved": True, "version": 3, "body": POST},
                                "urn:li:share:123", {"ok": True}]

    def test_pause_precedes_author_ai_reminders_and_publish(self):
        self.plan.return_value = {"paused": True}
        app.publish(MON)
        with patch.dict(os.environ, SCHEDULE=app.CRON):
            app.send_for_review(MON.replace(hour=2))
        self.api.assert_not_called()

    def test_pause_during_generation_skips_next_model_call(self):
        self.plan.return_value = dict(paused=True)
        with patch.dict(os.environ, SCHEDULE=app.CRON), self.assertRaisesRegex(RuntimeError, "paused"):
            app.model("Review", {}, {})
        self.api.assert_not_called()

    def test_configured_nonstandard_day(self):
        rule = dict(topic="project", context="notes", notes="I made an app for planning posts.",
                    style="brief", perspective="Writers", prompt="Explain the project.")
        self.plan.return_value = dict(paused=False, configured=True, rule=rule, revision="v2",
                                      reviewAt=int(MON.replace(day=29,hour=2).timestamp()*1000),
                                      deadline=int(MON.replace(day=29).timestamp()*1000))
        self.api.side_effect = [{"sub":"member123"}, {"reserved":False}, {"history":[]}, {"sent":True}]
        with patch.dict(os.environ, SCHEDULE=app.CRON), patch("scheduler.model",
                side_effect=[{"post":"I made a post planner."}, {"approved":True}]) as model:
            app.send_for_review(MON.replace(day=29,hour=2))
        payload = self.api.call_args_list[-1].args[2]
        self.assertEqual(payload["topic"], "custom")
        self.assertEqual(payload["revision"], "v2")
        self.assertEqual(payload["source"]["url"], "")
        self.assertIn("55–90", model.call_args_list[0].args[0])

    def test_off_day_skips_default_draft(self):
        self.plan.return_value = dict(paused=False, configured=True, rule=None,
                                      reviewAt=int(MON.replace(hour=2).timestamp()*1000),
                                      deadline=int(MON.timestamp()*1000))
        self.api.side_effect = [{"sub":"member123"}, {"reserved":False}]
        with patch.dict(os.environ, SCHEDULE=app.CRON):
            app.send_for_review(MON.replace(hour=2))
        self.assertEqual(self.api.call_count, 2)

    def test_custom_clock_keeps_slot_and_checks_minute(self):
        target = MON.replace(hour=15, minute=43)
        self.plan.return_value = dict(paused=False, configured=True, deadline=int(target.timestamp()*1000))
        self.clock.now.return_value = target
        app.publish(target)
        self.assertEqual(self.api.call_args_list[1].args[2]["day"], "2026-12-28")
        with self.assertRaises(RuntimeError):
            app.publish(target.replace(minute=44))

    def test_custom_review_time(self):
        target = MON.replace(hour=0,minute=15)
        self.plan.return_value = dict(paused=False, configured=True, rule=None,
                                      reviewAt=int(target.timestamp()*1000),deadline=int(MON.timestamp()*1000))
        self.api.side_effect = [{"sub":"member123"}, {"reserved":True,"sent":True}]
        with self.assertRaises(RuntimeError):
            app.send_for_review(target.replace(minute=14))
        self.api.assert_not_called()
        app.send_for_review(target)
        self.assertEqual(self.api.call_args_list[-1].args[2]["action"], "remind")

    def test_timeline_over_midnight_waits_and_rechecks(self):
        now = MON.replace(hour=18,minute=10)
        self.clock.fromtimestamp.side_effect = datetime.fromtimestamp
        self.clock.now.return_value = now
        events = [{"kind":"prepare","at":int(now.replace(minute=35).timestamp()*1000)},
                  {"kind":"publish","at":int(now.replace(minute=57).timestamp()*1000)},
                  {"kind":"publish","at":int(now.replace(hour=19,minute=20).timestamp()*1000)}]
        self.api.side_effect = [{"events":events},{"events":events},{"events":[]}]
        with patch("scheduler.time.sleep") as wait, patch("scheduler.send_for_review") as send, patch("scheduler.publish") as pub:
            app.tick(now)
            self.assertEqual(wait.call_args_list[0].args[0],1500)
            send.assert_called_once()
            pub.assert_not_called()

    def test_scheduled(self):
        app.publish(MON)
        calls = self.api.call_args_list
        self.assertEqual(len(calls), 4)
        self.assertEqual(calls[1].args[0], app.REVIEW)
        self.assertEqual(calls[1].args[2]["action"], "claim")
        self.assertEqual(calls[2].args[0], "https://api.linkedin.com/v2/ugcPosts")
        body = calls[2].args[2]
        self.assertEqual(body["author"], "urn:li:person:member123")
        self.assertEqual(body["specificContent"]["com.linkedin.ugc.ShareContent"]["shareCommentary"]["text"], POST)
        self.assertEqual(calls[3].args[2]["version"], 3)

    def test_thursday(self):
        self.clock.now.return_value = THU
        self.plan.return_value["deadline"]=int(THU.timestamp()*1000)
        app.publish(THU)
        self.assertEqual(self.api.call_args_list[1].args[2]["topic"], "news")

    def test_wait_before_claim(self):
        with patch("scheduler.time.sleep") as delay:
            self.clock.now.side_effect = [MON.replace(minute=29,second=50), MON, MON]
            app.publish(MON.replace(minute=10))
            self.assertEqual([item.args[0] for item in delay.call_args_list], [1180, 10])

    def test_late(self):
        with self.assertRaises(RuntimeError):
            app.publish(MON.replace(minute=31))
        self.api.assert_not_called()

    def test_live_prepare(self):
        self.api.side_effect = [{"sub": "member123"}, {"reserved":False}, {"history":[]}, {"sent":True}]
        with patch.dict(os.environ, SCHEDULE=app.CRON), patch("scheduler.reviewed_draft",return_value=(OPTIONS[0],POST)):
            app.send_for_review(MON.replace(hour=2))
        self.assertFalse(self.api.call_args_list[-1].args[2]["test"])

    def test_prepared_studio_slot_skips_generation(self):
        self.api.side_effect = [{"sub":"member123"}, {"reserved":True,"sent":True}]
        with patch.dict(os.environ, SCHEDULE=app.CRON):
            app.send_for_review(MON.replace(hour=2))
        self.assertEqual(self.api.call_count,2)
        self.assertEqual(self.api.call_args_list[1].args[2]["action"],"remind")

    def test_dispatch_is_test_only(self):
        self.api.side_effect = [{"sub": "member123"}, {"history":[]}, {"sent":True}]
        with patch.dict(os.environ,GITHUB_EVENT_NAME="workflow_dispatch"), patch("scheduler.reviewed_draft",return_value=(OPTIONS[0],POST)):
            with self.assertRaises(RuntimeError):
                app.send_for_review(MON.replace(hour=2))
            app.send_for_review(MON, "knowledge")
        self.assertTrue(self.api.call_args_list[-1].args[2]["test"])

    def test_declined_news_changes_source_once(self):
        a, b = {"url":"a"}, {"url":"b"}
        with patch("scheduler.time.sleep"), patch("scheduler.draft",side_effect=[app.DraftDeclined("a"), (b,POST)]) as gen:
            self.assertEqual(app.reviewed_draft("news",[a,b],[]), (b,POST))
            gen.assert_called_with("news",[b],[])

    def test_groq_failure_retries_smaller_input_and_fails_closed(self):
        a, b = {"url":"a"}, {"url":"b"}
        with patch("scheduler.time.sleep"), patch("scheduler.draft",side_effect=app.GenerationFailed("Groq HTTP 400")) as gen:
            with self.assertRaises(app.GenerationFailed):
                app.reviewed_draft("news",[a,b],[])
            self.assertEqual(gen.call_count,2)
            gen.assert_called_with("news",[a],[])

    def test_preview_never_posts(self):
        self.api.side_effect = [{"sub": "member123"}, result({"index": 0, "post": POST}),
                                result(AUDIT)]
        app.preview(MON, "knowledge")
        self.assertEqual([c.args[0] for c in self.api.call_args_list],
                         [app.LINKEDIN + "userinfo", app.GROQ, app.GROQ])

    def test_duplicate(self):
        self.api.side_effect = [{"sub": "member123"}, {"approved": False}]
        app.publish(MON)
        self.assertEqual(self.api.call_count, 2)

    def test_dispatch_and_rerun_blocked(self):
        for bad in ({"GITHUB_EVENT_NAME": "workflow_dispatch"}, {"GITHUB_RUN_ATTEMPT": "2"},
                    {"GITHUB_REF": "refs/heads/other"}, {"GITHUB_REPOSITORY": "other/repo"}):
            with patch.dict(os.environ, bad), self.assertRaises(RuntimeError):
                app.publish(MON)
        self.api.assert_not_called()

    def test_wrong_member(self):
        with patch.dict(os.environ, PUBLISH_AS="someone"), self.assertRaises(RuntimeError):
            app.publish(MON)
        self.assertEqual(self.api.call_count, 1)

    def test_invalid_or_unapproved_draft(self):
        for idx, body in ((2, POST), (0, POST), (-1, "")):
            self.api.side_effect = [result({"index": idx, "post": body}),
                                    result({"approved": False, "reason": "unsupported claim"})]
            with self.assertRaises(RuntimeError):
                app.draft("knowledge", OPTIONS, [])

    def test_review_requires_caption_evidence_and_no_unsupported_claims(self):
        for bad in (dict(AUDIT, quote2="This sentence was invented by the model."),
                    dict(AUDIT, quote1=""), dict(AUDIT, unsupported="Unstated total limit")):
            self.api.side_effect = [result(bad)]
            self.assertFalse(app.review(OPTIONS[0], POST, [])["approved"])

    def test_retry_uses_one_source_and_still_reviews(self):
        self.api.side_effect = [result({"index": 1, "post": "Too short"}),
                                result({"index": 0, "post": POST}), result(AUDIT)]
        source, post = app.draft("news", [dict(OPTIONS[0], title="Other"), OPTIONS[0]], [])
        self.assertEqual(source, OPTIONS[0])
        self.assertIn(POST, post)
        retry_input = self.api.call_args_list[1].args[2]["messages"][1]["content"]
        self.assertEqual(json.loads(retry_input)["sources"], [app.evidence(OPTIONS[0])])
        self.assertNotIn(OPTIONS[0]["url"], retry_input)
        self.assertEqual(self.api.call_count, 3)

    def test_bad_retry_never_reserves_or_posts(self):
        for body in ("Too short", POST + " **https://example.com**", POST + " **unclosed"):
            self.api.reset_mock()
            self.api.side_effect = [result({"index": 0, "post": body}),
                                    result({"index": 0, "post": body})]
            with self.assertRaisesRegex(RuntimeError, "Replacement draft rejected"):
                app.draft("knowledge", OPTIONS, [])
            self.assertEqual(self.api.call_count, 2)

    def test_unexplained_news_retry_tries_another_source(self):
        other = dict(OPTIONS[0], url="https://example.org/news", title="Other story")
        bad = result({"index": 0, "post": POST + " SCCM"})
        self.api.side_effect = [bad, bad, result({"index": 0, "post": POST}), result(AUDIT)]
        with patch("scheduler.time.sleep"):
            source, _ = app.reviewed_draft("news", [other, OPTIONS[0]], [])
        self.assertEqual(source, OPTIONS[0])
        self.assertEqual(self.api.call_count, 4)

    def test_revision_requires_fresh_approval(self):
        parts = [result({"index": 0, "post": POST}),
                 result({"approved": False, "correctable": True, "reason": "unsupported detail"})]
        self.api.side_effect = parts + parts
        with self.assertRaisesRegex(RuntimeError, "review declined"):
            app.draft("news", OPTIONS, [])
        self.assertEqual(self.api.call_count, 4)
        self.api.side_effect = parts + [result({"index": 0, "post": POST + " Revised."}),
                                        result(AUDIT)]
        self.assertIn("Revised.", app.draft("news", OPTIONS, [])[1])

    def test_plain_text_before_review(self):
        body = POST + " **Review** your `key`."
        self.api.side_effect = [result({"index": 0, "post": body}), result(AUDIT)]
        _, post = app.draft("news", OPTIONS, [])
        self.assertIn("Review your key.", post)
        self.assertNotIn("**", post)
        self.assertNotIn("`", post)
        audit = self.api.call_args_list[1].args[2]["messages"][1]["content"]
        self.assertEqual(json.loads(audit)["draft"], post.split("\n\nSource:")[0])

    def test_failed_reservation_blocks_publication(self):
        self.api.side_effect = [{"sub": "member123"}, RuntimeError("unavailable")]
        with self.assertRaises(RuntimeError):
            app.publish(MON)
        self.assertEqual(self.api.call_count, 2)
    def test_no_extra_auto_posts(self):
        self.plan.return_value.update(reviewAt=int(MON.replace(day=29,hour=2).timestamp()*1000),deadline=int(MON.replace(day=29).timestamp()*1000))
        self.api.side_effect = [{"sub":"member123"}, {"reserved":False}]
        with patch.dict(os.environ, SCHEDULE=app.CRON):
            app.send_for_review(MON.replace(day=29,hour=2))
        self.assertEqual(self.api.call_count,2)

    def test_custom_image_post(self):
        today=MON.replace(day=29)
        self.plan.return_value["deadline"]=int(today.timestamp()*1000)
        self.clock.now.return_value=today
        asset="urn:li:digitalmediaAsset:xyz"
        self.api.side_effect=[{"sub":"member123"},{"approved":True,"version":2,"visual":"fixture","body":POST},
                              "created",{"ok":True}]
        with patch("scheduler.upload_visual",return_value=asset) as upload:
            app.publish(today)
        upload.assert_called_once_with("member123","fixture")
        payload=self.api.call_args_list[2].args[2]["specificContent"]["com.linkedin.ugc.ShareContent"]
        self.assertEqual(payload["shareMediaCategory"],"IMAGE")
        self.assertEqual(payload["media"][0]["media"],asset)
        self.assertEqual(payload["shareCommentary"]["text"],POST)

    def test_upload_failure_blocks_post(self):
        self.api.side_effect=[{"sub":"member123"},{"approved":True,"version":2,"visual":"bad!","body":POST}]
        with self.assertRaises(ValueError):
            app.publish(MON)
        self.assertEqual(self.api.call_count,2)

    def test_binary_upload_is_the_preview(self):
        image = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x04\xb0\x00\x00\x02\xf8" + b"png data" + b"\x00\x00\x00\x00IEND\xaeB\x60\x82"
        encoded = app.base64.b64encode(image).decode()
        asset = "urn:li:digitalmediaAsset:xyz"
        url = {"uploadUrl": "https://api.linkedin.com/mediaUpload/test"}
        receipt = {"value":{"asset":asset,"uploadMechanism":{"com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest":url}}}
        self.api.side_effect = [receipt, receipt]
        with patch("scheduler.build_opener") as opener:
            call = opener.return_value.open
            call.return_value.__enter__.return_value.status = 201
            self.assertEqual(app.upload_visual("member123",encoded),asset)
            self.assertEqual(call.call_args.args[0].data,image)
            url["uploadUrl"]="https://example.org/mediaUpload/test"
            with self.assertRaises(RuntimeError):
                app.upload_visual("member123",encoded)
            self.assertEqual(call.call_count,1)
    def test_configured_preview_uses_shared_history_without_sending(self):
        old = dict(OPTIONS[0],topic="knowledge")
        self.api.side_effect=[{"history":[old]}, {"sub":"member123"}, {"saved":True}]
        fresh=sources.candidates("knowledge",MON,[old])[0]
        with patch.dict(os.environ, REVIEW_TOKEN="mock"), patch("scheduler.reviewed_draft",return_value=(fresh,POST)):
            app.preview(MON,"knowledge")
        self.assertEqual(self.api.call_args_list[-1].args[2]["action"], "record-preview")
        self.assertNotEqual(self.api.call_args_list[-1].args[2]["url"], old["url"])
        self.assertEqual(self.api.call_count,3)

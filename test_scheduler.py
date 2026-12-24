import base64
from datetime import datetime, timezone
import json
import os
from unittest import TestCase
from unittest.mock import patch

import scheduler as app
import sources


MON = datetime(2026, 12, 28, 3, 30, tzinfo=timezone.utc)
THU = MON.replace(day=31)
ENV = {"GITHUB_EVENT_NAME": "schedule", "GITHUB_REF": "refs/heads/main",
       "GITHUB_RUN_ATTEMPT": "1", "GITHUB_REPOSITORY": app.REPO,
       "PUBLISH_AS": "member123", "GROQ_API_KEY": "mock", "LINKEDIN_ACCESS_TOKEN": "mock"}
POST = ("An example of a retried request with a stable key. " * 12).strip()
OPTIONS = sources.candidates("knowledge", MON, [])


def result(data):
    return {"choices": [{"finish_reason": "stop", "message": {"content": json.dumps(data)}}]}


def history(rows):
    return {"sha": "previous", "content": base64.b64encode(json.dumps(rows).encode()).decode()}


class TestSources(TestCase):
    def test_scenario_label_only_for_lessons(self):
        self.assertEqual(app.prepare_post("knowledge", POST), "Imagine this.\n\n" + POST)
        self.assertEqual(app.prepare_post("knowledge", "Suppose " + POST), "Suppose " + POST)
        self.assertEqual(app.prepare_post("news", POST), POST)

    def test_slots(self):
        self.assertEqual(app.slot(MON), ("2026-12-28", "knowledge"))
        self.assertEqual(app.slot(THU), ("2026-12-31", "news"))
        for time in (MON.replace(day=29), MON.replace(minute=29), THU.replace(hour=7)):
            with self.assertRaises(RuntimeError):
                app.slot(time)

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
        next_lesson = sources.candidates("knowledge", THU, [{"topic": "knowledge"}])
        self.assertNotEqual(next_lesson, OPTIONS)


@patch.dict(os.environ, ENV, clear=True)
class TestPublishing(TestCase):
    def setUp(self):
        self.enterContext(patch("builtins.print"))
        self.api = self.enterContext(patch("scheduler.api"))
        self.enterContext(patch("scheduler.summary"))
        self.api.side_effect = [{"sub": "member123"}, history([]),
                                result({"index": 0, "post": POST}), result({"approved": True}),
                                {}, "urn:li:share:123"]

    def test_scheduled(self):
        app.publish(MON)
        calls = self.api.call_args_list
        self.assertEqual(len(calls), 6)
        self.assertEqual(calls[4].kwargs["method"], "PUT")
        self.assertEqual(calls[4].args[2]["sha"], "previous")
        rows = json.loads(base64.b64decode(calls[4].args[2]["content"]))
        self.assertEqual(rows[0]["day"], "2026-12-28")
        self.assertEqual(calls[5].args[0], "https://api.linkedin.com/v2/ugcPosts")
        body = calls[5].args[2]
        self.assertEqual(body["author"], "urn:li:person:member123")
        self.assertIn("PUBLIC", body["visibility"].values())
        self.assertIn(OPTIONS[0]["url"], json.dumps(body))

    def test_thursday(self):
        with patch("scheduler.candidates", return_value=OPTIONS) as lookup:
            app.publish(THU)
            lookup.assert_called_once_with("news", THU, [])

    def test_preview_never_posts(self):
        self.api.side_effect = [{"sub": "member123"}, result({"index": 0, "post": POST}),
                                result({"approved": True})]
        app.preview(MON, "knowledge")
        self.assertEqual([c.args[0] for c in self.api.call_args_list],
                         [app.LINKEDIN + "userinfo", app.GROQ, app.GROQ])

    def test_duplicate(self):
        self.api.side_effect = [{"sub": "member123"}, history([{"day": "2026-12-28"}])]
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

    def test_retry_uses_one_source_and_still_reviews(self):
        self.api.side_effect = [result({"index": 1, "post": "Too short"}),
                                result({"index": 0, "post": POST}), result({"approved": True})]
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
            self.api.side_effect = [{"sub": "member123"}, history([]),
                                    result({"index": 0, "post": body}),
                                    result({"index": 0, "post": body})]
            with self.assertRaisesRegex(RuntimeError, "Replacement draft rejected"):
                app.publish(MON)
            self.assertEqual(self.api.call_count, 4)

    def test_revision_requires_fresh_approval(self):
        parts = [result({"index": 0, "post": POST}),
                 result({"approved": False, "correctable": True, "reason": "unsupported detail"})]
        self.api.side_effect = parts + parts
        with self.assertRaisesRegex(RuntimeError, "review declined"):
            app.draft("news", OPTIONS, [])
        self.assertEqual(self.api.call_count, 4)
        self.api.side_effect = parts + [result({"index": 0, "post": POST + " Revised."}),
                                        result({"approved": True})]
        self.assertIn("Revised.", app.draft("news", OPTIONS, [])[1])

    def test_plain_text_before_review(self):
        body = POST + " **Review** your `key`."
        self.api.side_effect = [result({"index": 0, "post": body}), result({"approved": True})]
        _, post = app.draft("news", OPTIONS, [])
        self.assertIn("Review your key.", post)
        self.assertNotIn("**", post)
        self.assertNotIn("`", post)
        audit = self.api.call_args_list[1].args[2]["messages"][1]["content"]
        self.assertEqual(json.loads(audit)["draft"], post.split("\n\nSource:")[0])

    def test_failed_reservation_blocks_publication(self):
        self.api.side_effect = [{"sub": "member123"}, history([]), result({"index": 0, "post": POST}),
                                result({"approved": True}), RuntimeError("conflict")]
        with self.assertRaises(RuntimeError):
            app.publish(MON)
        self.assertEqual(self.api.call_count, 5)

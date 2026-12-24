"""Fetch recent, dated items from allowlisted first-party RSS and Atom feeds."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from email.utils import parsedate_to_datetime
from html import unescape
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from xml.etree import ElementTree
import re

from topics import FEEDS, LESSONS


def clean(value):
    return " ".join(re.sub(r"<[^>]+>", " ", unescape(value)).split())


def parse_feed(data, host, now):
    if b"<!ENTITY" in data.upper():
        raise ValueError("Feed contains entity declarations")
    root = ElementTree.fromstring(data)
    items = []
    for node in root.findall(".//{*}item") + root.findall(".//{*}entry"):
        def field(name):
            return (node.findtext("{*}" + name) or "").strip()

        link = node.find("{*}link")
        url = field("link") or (link.get("href", "") if link is not None else "")
        try:
            parts = urlsplit(url)
            if (parts.scheme != "https" or parts.netloc.lower() != host
                    or re.search(r'[\s<>\\\x60"]', url)):
                continue
            date = field("pubDate") or field("published") or field("updated")
            try:
                published = datetime.fromisoformat(date.replace("Z", "+00:00"))
            except ValueError:
                published = parsedate_to_datetime(date)
            if not published.tzinfo or not now - timedelta(days=7) <= published <= now:
                continue
        except (ValueError, TypeError, OverflowError):
            continue
        title = clean(field("title"))[:175]
        body = clean(field("description") or field("summary") or field("content"))[:1500]
        if title and len(body) >= 55:
            items.append(dict(title=title, url=url, evidence=body,
                              published=published.astimezone(now.tzinfo).isoformat()))
    return sorted(items, key=lambda x: x["published"], reverse=True)


def fetch(pair, now):
    host, url = pair
    try:
        with urlopen(Request(url, headers={"User-Agent": "TechDigest/1.0 (RSS reader)"}),
                     timeout=12) as response:
            data = response.read(5_000_001)
        if len(data) > 5_000_000:
            raise ValueError("Feed too large")
        items = parse_feed(data, host, now)
        print(f"{host} — {len(items)} recent items")
        return items
    except Exception as exc:
        print(f"{host} unavailable ({type(exc).__name__})")
        return []


def canonical(url):
    parts = urlsplit(url)
    return (parts.netloc.lower().removeprefix("www.") + parts.path.rstrip("/")).casefold()


def terms(title):
    words = re.findall(r"[a-z0-9]+", title.casefold())
    stop = set("a an and at for from how in is new now of on the to with introduces introducing announces available".split())
    return {word for word in words if word not in stop}


def specialist_terms(item):
    # Prefer recent stories that are explainable without a glossary.
    words = re.findall(r"\b[A-Z]{3,6}\b", item["title"] + " " + item["evidence"])
    return len(set(words) - {"API", "SQL", "AWS", "URL", "HTTP", "HTTPS", "JSON"})


def candidates(topic, now, history):
    used = {canonical(item["url"]) for item in history if item.get("url")}
    titles = [terms(item.get("title", "")) for item in history]

    def fresh(item):
        words = terms(item["title"])
        return (canonical(item["url"]) not in used and
                not any(old and len(words & old) / len(words | old) >= .72 for old in titles))

    if topic == "knowledge":
        for title, url, evidence in LESSONS:
            item = dict(title=title, url=url, evidence=evidence)
            if fresh(item):
                return [item]
    # When the curated lessons run out, teach from fresh first-party technical
    # writing instead of wrapping back to the first lesson.
    with ThreadPoolExecutor(max_workers=7) as pool:
        feeds = list(pool.map(lambda pair: fetch(pair, now), FEEDS.items()))
    for feed in feeds:
        feed[:] = [item for item in feed if fresh(item) and len(item["evidence"]) >= 320]
        # Keep publisher diversity and recency as a tie-break within the latest items.
        feed[:6] = sorted(feed[:6], key=specialist_terms)
    options = [feed[rank] for rank in range(3) for feed in feeds if len(feed) > rank]
    if not options:
        raise RuntimeError("No fresh, sufficiently detailed source. No post sent.")
    return options[:3]

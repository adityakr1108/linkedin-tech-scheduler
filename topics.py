"""One primary reference and a factual starting point per lesson."""

import json
from pathlib import Path

LESSONS = json.loads((Path(__file__).parent / 'studio' / 'lessons.json').read_text(encoding='utf-8'))

# Only HTTPS links to the named publishers are eligible for public posts.
FEEDS = {
    "github.blog": "https://github.blog/changelog/feed/",
    "blog.cloudflare.com": "https://blog.cloudflare.com/rss/",
    "openai.com": "https://openai.com/news/rss.xml",
    "huggingface.co": "https://huggingface.co/blog/feed.xml",
    "aws.amazon.com": "https://aws.amazon.com/about-aws/whats-new/recent/feed/",
    "blog.google": "https://blog.google/technology/ai/rss/",
    "kubernetes.io": "https://kubernetes.io/feed.xml",
}

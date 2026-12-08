"""
actions/internet_learner.py — Autonomous Internet Research & Knowledge Learning Engine.

Searches the live web (DuckDuckGo), fetches and parses article content (BeautifulSoup4),
extracts key facts, and permanently indexes learned knowledge into Project Cerebro
(SQLite Knowledge Graph + TF-IDF Vector RAG) and Long-Term Memory.
Auto-discovered by core/action_loader.py.
"""
from __future__ import annotations

from datetime import datetime, timezone
import re
from typing import Any
from urllib.parse import urlparse

import requests
from bs4 import BeautifulSoup

from memory.cerebro_graph import link_entities, upsert_node
from memory.memory_manager import load_memory, update_memory

_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    )
}


def _slugify(text: str) -> str:
    clean = re.sub(r"[^a-zA-Z0-9]+", "_", (text or "").strip().lower()).strip("_")
    return clean[:48] or "topic"


def _ddg_search(query: str, max_results: int = 5) -> list[dict]:
    from ddgs import DDGS

    results: list[dict] = []
    with DDGS() as ddgs:
        for item in ddgs.text(query, max_results=max_results):
            results.append(
                {
                    "title": (item.get("title") or "").strip(),
                    "url": (item.get("href") or item.get("link") or "").strip(),
                    "snippet": (item.get("body") or item.get("snippet") or "").strip(),
                }
            )
    return results


def _fetch_page_text(url: str, max_chars: int = 1800) -> str:
    if not url or not url.startswith(("http://", "https://")):
        return ""
    try:
        resp = requests.get(url, headers=_HEADERS, timeout=6)
        if resp.status_code != 200 or "text/html" not in resp.headers.get("content-type", ""):
            return ""
        soup = BeautifulSoup(resp.text, "html.parser")
        for tag in soup(["script", "style", "nav", "footer", "header", "aside", "noscript"]):
            tag.decompose()
        paragraphs = [
            re.sub(r"\s+", " ", p.get_text(" ", strip=True))
            for p in soup.find_all(["p", "li", "h2", "h3"])
        ]
        meaningful = [p for p in paragraphs if len(p) > 40]
        joined = "\n".join(meaningful)
        if not joined:
            joined = re.sub(r"\s+", " ", soup.get_text(" ", strip=True))
        return joined[:max_chars].strip()
    except Exception:
        return ""


def learn_from_internet(topic: str, depth: int = 3, save_to_memory: bool = True) -> str:
    clean_topic = (topic or "").strip()
    if not clean_topic:
        return "Please provide a topic or question to learn from the internet."

    try:
        results = _ddg_search(clean_topic, max_results=max(4, depth + 2))
    except Exception as e:
        return f"Internet search failed for '{clean_topic}': {e}"

    if not results:
        return f"No internet results found for '{clean_topic}'."

    extracts: list[dict] = []
    for res in results:
        if len(extracts) >= depth:
            break
        url = res["url"]
        page_text = _fetch_page_text(url, max_chars=1500)
        summary_chunk = page_text or res["snippet"]
        if summary_chunk:
            extracts.append(
                {
                    "title": res["title"],
                    "url": url,
                    "domain": urlparse(url).netloc,
                    "content": summary_chunk,
                }
            )

    if not extracts:
        extracts = [
            {
                "title": r["title"],
                "url": r["url"],
                "domain": urlparse(r["url"]).netloc,
                "content": r["snippet"],
            }
            for r in results[:depth]
            if r.get("snippet")
        ]

    combined_notes = "\n\n".join(
        f"[{e['title']} ({e['domain']})]\n{e['content'][:900]}" for e in extracts
    )

    if save_to_memory and combined_notes:
        slug = _slugify(clean_topic)
        entity_id = f"learned:{slug}"
        try:
            upsert_node(
                entity=entity_id,
                node_type="learned_knowledge",
                label=f"{clean_topic}: {extracts[0]['content'][:220]}",
                properties={
                    "topic": clean_topic,
                    "learned_at": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
                    "sources": [e["url"] for e in extracts],
                    "summary": combined_notes[:2500],
                },
            )
            upsert_node(
                entity="topic:internet_knowledge",
                node_type="domain",
                label="Internet Learned Knowledge Base",
                properties={},
            )
            link_entities(entity_id, "topic:internet_knowledge", relation="learned_into")

            mem = load_memory()
            update_memory(mem, "notes", f"web_{slug}", f"{clean_topic}: {extracts[0]['content'][:300]}")
        except Exception:
            pass

    lines = [
        f"[INTERNET LEARNER] Knowledge Acquired & Indexed: '{clean_topic}'",
        "=" * 60,
    ]
    for i, e in enumerate(extracts, 1):
        lines.append(f"{i}. {e['title']} ({e['url']})")
        lines.append(f"   {e['content'][:650]}")
        lines.append("")
    if save_to_memory:
        lines.append("Saved permanently to Project Cerebro Knowledge Graph & Long-Term Memory.")
    return "\n".join(lines)


def read_webpage(url: str, save_to_memory: bool = True) -> str:
    clean_url = (url or "").strip()
    if not clean_url:
        return "URL is required."
    if not clean_url.startswith(("http://", "https://")):
        clean_url = f"https://{clean_url}"
    text = _fetch_page_text(clean_url, max_chars=3000)
    if not text:
        return f"Could not extract readable text from {clean_url}."
    if save_to_memory:
        domain = urlparse(clean_url).netloc
        slug = _slugify(f"{domain}_{clean_url[-20:]}")
        try:
            upsert_node(
                entity=f"webpage:{slug}",
                node_type="webpage",
                label=f"{domain}: {text[:200]}",
                properties={"url": clean_url, "excerpt": text[:2000]},
            )
        except Exception:
            pass
    return f"[WEBPAGE EXTRACT: {clean_url}]\n{text}"


def internet_learn(parameters: dict, player=None, **kwargs) -> str:
    action = (parameters.get("action") or "learn").lower().strip()
    query = parameters.get("topic") or parameters.get("query") or parameters.get("url") or ""
    depth = int(parameters.get("depth") or 3)
    save = bool(parameters.get("save_to_memory", True))

    if player:
        try:
            player.write_log(f"[Internet Learner] {action}: {query[:50]}")
        except Exception:
            pass

    if action == "read_url":
        return read_webpage(query, save_to_memory=save)
    if action == "search":
        try:
            res = _ddg_search(query, max_results=max(5, depth + 2))
            if not res:
                return f"No web results found for '{query}'."
            return "\n\n".join(
                f"- {r['title']} ({r['url']})\n  {r['snippet']}" for r in res
            )
        except Exception as e:
            return f"Search failed: {e}"
    return learn_from_internet(query, depth=depth, save_to_memory=save)


TOOL = {
    "name": "internet_learn",
    "description": (
        "Search the live internet, read real-time web articles, and permanently learn/index "
        "new topics into Project Cerebro Knowledge Graph & Long-Term Memory. "
        "Use action='learn' to research a topic and remember it, action='search' for fast live "
        "web lookup, or action='read_url' to read a specific webpage URL."
    ),
    "parameters": {
        "type": "OBJECT",
        "properties": {
            "action": {
                "type": "STRING",
                "description": "learn (default, research + store in Cerebro) | search (fast lookup) | read_url",
            },
            "topic": {
                "type": "STRING",
                "description": "Topic, question, search query, or URL to learn from",
            },
            "depth": {
                "type": "INTEGER",
                "description": "Number of web articles to read (default 3)",
            },
            "save_to_memory": {
                "type": "BOOLEAN",
                "description": "Whether to permanently save learned knowledge in Cerebro (default true)",
            },
        },
        "required": ["topic"],
    },
    "handler": internet_learn,
}

#!/usr/bin/env python3
"""Generate crawlable note/course HTML pages, sitemap.xml, and robots.txt for GitHub Pages."""
from __future__ import annotations

import html
import json
import re
import shutil
from pathlib import Path
from xml.sax.saxutils import escape as xml_escape

ROOT = Path(__file__).resolve().parents[1]
SITE = "https://hudsonwang.com"
TREE = ROOT / "documents" / "tree.json"
OUT_N = ROOT / "n"
SHELL = (ROOT / "index.html").read_text(encoding="utf-8")

# Section headings that are structure, not a note topic.
GENERIC_TOPICS = {
    "overview",
    "overall summary",
    "key concepts",
    "frameworks and formulas",
    "worked examples",
    "section 1",
    "summary",
    "contents",
    "introduction",
    "no new content",
    "一句话定位与时代问题",
    "总体概览",
    "本节导读",
}


def strip_tags(s: str) -> str:
    # Match browser textContent: drop tags without inserting extra spaces around punctuation.
    text = re.sub(r"<[^>]+>", "", s or "")
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def first_heading(content: str, tag: str) -> str:
    m = re.search(rf"<{tag}\b[^>]*>(.*?)</{tag}>", content or "", flags=re.I | re.S)
    return strip_tags(m.group(1)) if m else ""


def normalize_key(s: str) -> str:
    s = html.unescape(s or "").casefold()
    s = re.sub(r"[^\w\u4e00-\u9fff]+", " ", s, flags=re.U)
    return re.sub(r"\s+", " ", s).strip()


def similar_text(a: str, b: str) -> bool:
    na, nb = normalize_key(a), normalize_key(b)
    if not na or not nb:
        return False
    if na == nb:
        return True
    # Ignore leading lecture/week numbers when comparing.
    na2 = re.sub(r"^(?:lecture|week|第)?\s*\d+\s*", "", na)
    nb2 = re.sub(r"^(?:lecture|week|第)?\s*\d+\s*", "", nb)
    if na2 and nb2 and (na2 == nb2 or na2 in nb2 or nb2 in na2):
        return True
    return False


def looks_like_label(left: str) -> bool:
    left = left.strip()
    if re.match(r"^(?:lecture|week)\s*\d+\b", left, re.I):
        return True
    if re.match(r"^[A-Z]{2,}\d{4}\s+Week\s+\d+", left, re.I):
        return True
    if re.match(r"^\d+\s*[-–—:]", left):
        return True
    return False


def is_generic_topic(topic: str) -> bool:
    t = topic.strip()
    if not t:
        return True
    key = normalize_key(t)
    if key in GENERIC_TOPICS:
        return True
    # Numbered content sections like "1. Foo" or "一、…" are usually chapter parts, not note topics.
    if re.match(r"^\d+\.\s+", t):
        return True
    if re.match(r"^[一二三四五六七八九十]+[、.]", t):
        return True
    if t.startswith(("①", "②", "③", "④", "⑤")):
        return True
    return False


def short_topic(topic: str, limit: int = 72) -> str:
    """Prefer the phrase before a colon for compact page titles."""
    t = topic.strip()
    for sep in (": ", "：", " — ", " – "):
        if sep in t:
            head = t.split(sep, 1)[0].strip()
            if 3 <= len(head) <= limit:
                return head
    if len(t) <= limit:
        return t
    cut = t[: limit - 1].rsplit(" ", 1)[0]
    return (cut or t[: limit - 1]).rstrip(" ,;:-") + "…"


def extract_topic(name: str, content: str) -> str | None:
    """Pull a human topic from the note body. Never invent; leave None if unclear."""
    h2 = first_heading(content, "h2")
    if not h2:
        return None

    # Strip a trailing bilingual duplicate: Topic（Topic） or Topic (Topic)
    h2_clean = re.sub(r"\s*[（(][^）)]+[）)]\s*$", "", h2).strip() or h2

    for sep in (" - ", " — ", " – ", " · "):
        if sep not in h2_clean:
            continue
        left, right = h2_clean.split(sep, 1)
        right = re.sub(r"\s*[（(][^）)]+[）)]\s*$", "", right).strip()
        if not right or is_generic_topic(right) or similar_text(right, name):
            continue
        if similar_text(left, name) or looks_like_label(left):
            return right

    # If the whole H2 is a distinct topic label (rare), accept only when the note
    # title is a course/week code that people do not search for.
    if re.match(r"^[A-Z]{2,}\d{4}\s+Week\s+\d+", name or "", re.I):
        if (
            h2_clean
            and not similar_text(h2_clean, name)
            and not is_generic_topic(h2_clean)
            and not looks_like_label(h2_clean)
        ):
            return h2_clean
    return None


def paragraph_texts(content: str) -> list[str]:
    return [strip_tags(m.group(1)) for m in re.finditer(r"<p\b[^>]*>(.*?)</p>", content or "", flags=re.I | re.S)]


def has_cjk(text: str) -> bool:
    return bool(re.search(r"[\u4e00-\u9fff]", text or ""))


def is_catalog_paragraph(text: str) -> bool:
    return bool(re.match(r"^(时期与归类|书库对应学说组|原表时段)\s*[:：]", (text or "").strip()))


def is_weak_paragraph(text: str) -> bool:
    t = (text or "").strip()
    # CJK summaries can be shorter than English ones and still be useful search text.
    if has_cjk(t):
        if len(t) < 16:
            return True
    elif len(t) < 40:
        return True
    low = t.lower()
    if low.startswith(("source:", "source：", "video:", "transcript:", "updated ")):
        return True
    if low in {"no new content this week.", "no new content this week", "no new content."}:
        return True
    return False


def expand_colon_overview(lead: str, paragraphs: list[str], lead_index: int) -> str:
    """If overview ends with ':', append a few following bullet points for search text."""
    text = lead.rstrip()
    if not text.endswith(":") or lead_index < 0:
        return text.rstrip(":") if text.endswith(":") else text
    extras: list[str] = []
    for p in paragraphs[lead_index + 1 : lead_index + 8]:
        raw = p.strip()
        item = raw.lstrip("•·\u2013\u2014\t -").strip()
        if not item:
            continue
        # Keep list-like short lines; stop on a long prose paragraph after the list.
        if len(item) > 120 and extras:
            break
        if is_weak_paragraph(item) and not raw.lstrip().startswith(("•", "·")):
            continue
        extras.append(item.rstrip("."))
        if len("; ".join(extras)) > 110:
            break
    if not extras:
        return text.rstrip(":")
    return text.rstrip(":").rstrip() + " — " + "; ".join(extras) + "."


OVERVIEW_HEADING = re.compile(
    r"<h3\b[^>]*>\s*(?:<strong>)?\s*(?:Overview|Overall Summary|本节导读|总体概览|概述)\s*(?:</strong>)?\s*</h3>",
    flags=re.I | re.S,
)
NEXT_HEADING = re.compile(r"<h[1-6]\b", flags=re.I)
FIRST_P = re.compile(r"<p\b[^>]*>(.*?)</p>", flags=re.I | re.S)


def first_overview_paragraph(content: str) -> str:
    """Use the first usable paragraph under an overview heading; skip intervening blocks."""
    body = content or ""
    paragraphs = paragraph_texts(body)
    for m in OVERVIEW_HEADING.finditer(body):
        rest = body[m.end() :]
        next_heading = NEXT_HEADING.search(rest)
        window = rest[: next_heading.start()] if next_heading else rest
        pm = FIRST_P.search(window)
        if not pm:
            continue
        lead = strip_tags(pm.group(1))
        if not lead:
            continue
        lead_index = next((i for i, p in enumerate(paragraphs) if p == lead), -1)
        return expand_colon_overview(lead, paragraphs, lead_index)

    usable = [(i, text) for i, text in enumerate(paragraphs) if not is_weak_paragraph(text)]
    prose = [(i, text) for i, text in usable if not is_catalog_paragraph(text)]
    chosen = prose or usable
    if chosen:
        i, text = chosen[0]
        return expand_colon_overview(text, paragraphs, i)
    return ""


def clip_description(text: str, limit: int = 160) -> str:
    text = re.sub(r"\s+", " ", text or "").strip()
    if not text:
        return ""
    if len(text) <= limit:
        return text
    cut = text[: limit - 1].rsplit(" ", 1)[0]
    return (cut or text[: limit - 1]).rstrip(" ,;:-") + "…"


def describe_note(name: str, topic: str | None, content: str) -> str:
    """Plain-language meta/OG description from the note itself, not a title echo."""
    overview = first_overview_paragraph(content)
    # Drop a leading repeat of the title / topic if the overview starts with it.
    for prefix in filter(None, [name, topic, short_topic(topic) if topic else None]):
        if overview.lower().startswith(prefix.lower()):
            overview = overview[len(prefix) :].lstrip(" -:·—–|")
    overview = overview.strip(" •\t")

    if overview and not is_weak_paragraph(overview):
        # Light framing when the overview is a fragment.
        if topic and not overview.lower().startswith(("this ", "these ", "study ", "notes ", "a ", "an ", "the ")):
            framed = f"Notes on {short_topic(topic, 60)}: {overview}"
            return clip_description(framed)
        return clip_description(overview)

    if topic:
        return clip_description(f"Study notes on {topic}.")
    return clip_description(f"Study notes: {name}.")


def page_title(name: str, topic: str | None) -> str:
    if topic:
        return f"{name} · {short_topic(topic)} · Hudson Wang"
    return f"{name} · Hudson Wang"


def count_files(items: list[dict], pid) -> int:
    total = 0
    for i in items:
        if (i.get("parentId") or None) != pid or i.get("archived"):
            continue
        if i.get("type") == "folder":
            total += count_files(items, i["id"])
        else:
            total += 1
    return total


def children(items: list[dict], pid):
    kids = [
        i
        for i in items
        if (i.get("parentId") or None) == pid and not i.get("archived")
    ]
    return sorted(kids, key=lambda x: (x.get("order") is None, x.get("order") or 0))


def page_html(*, title: str, description: str, canonical: str, og_type: str, body: str, boot_id: str) -> str:
    """Build a static page from the SPA shell with prerendered main content for crawlers."""
    out = SHELL
    # Drop root canonical/og so we inject page-specific ones; keep other head tags.
    out = re.sub(r"<title>.*?</title>", f"<title>{html.escape(title)}</title>", out, count=1, flags=re.S)
    out = re.sub(
        r'<meta name="description" content="[^"]*">',
        f'<meta name="description" content="{html.escape(description, quote=True)}">',
        out,
        count=1,
    )
    out = re.sub(
        r'<link rel="canonical" href="[^"]*">',
        f'<link rel="canonical" href="{html.escape(canonical, quote=True)}">',
        out,
        count=1,
    )
    replacements = {
        "og:title": title,
        "og:description": description,
        "og:url": canonical,
        "og:type": og_type,
    }
    for prop, val in replacements.items():
        out = re.sub(
            rf'<meta property="{prop}" content="[^"]*">',
            f'<meta property="{prop}" content="{html.escape(val, quote=True)}">',
            out,
            count=1,
        )
    # Prerender into #page for crawlers; app.js will re-render on load.
    out = out.replace(
        '<div class="page" id="page"></div>',
        f'<div class="page" id="page">{body}</div>',
        1,
    )
    boot = f'<script>window.__HO_BOOT__={json.dumps(boot_id)};</script>\n'
    out = out.replace(
        '<script src="/assets/app.js" defer></script>',
        boot + '<script src="/assets/app.js" defer></script>',
    )
    return out


def folder_body(item: dict, items: list[dict]) -> str:
    kids = children(items, item["id"])
    files = [k for k in kids if k.get("type") != "folder"]
    subs = [k for k in kids if k.get("type") == "folder"]
    total = count_files(items, item["id"])
    parts = [
        '<p class="crumb"><a href="/">← All courses</a></p>',
        '<p class="eyebrow">Course</p>',
        f'<h1 class="title">{html.escape(item.get("name") or "Course")}</h1>',
        f'<p class="meta"><span class="pill">{total} documents</span></p>',
    ]
    if files:
        parts.append('<ol class="list">')
        for n, k in enumerate(files):
            parts.append(
                f'<li><a href="/n/{html.escape(k["id"])}/"><span class="no">{n + 1:02d}</span>'
                f'<span class="t">{html.escape(k.get("name") or "")}</span><span class="ar">→</span></a></li>'
            )
        parts.append("</ol>")
    if subs:
        parts.append('<p class="sec-h">Sections</p><div class="cards">')
        for k in subs:
            dc = count_files(items, k["id"])
            parts.append(
                f'<a class="card" href="/n/{html.escape(k["id"])}/">'
                f'<span class="k">{dc} documents</span>'
                f'<span class="n">{html.escape(k.get("name") or "")}</span></a>'
            )
        parts.append("</div>")
    if not files and not subs:
        parts.append('<p class="state">No documents yet.</p>')
    return "".join(parts)


def file_body(item: dict, items: list[dict], doc: dict, topic: str | None) -> str:
    folder = next((i for i in items if i.get("id") == item.get("parentId")), None)
    name = item.get("name") or "Untitled"
    content = doc.get("content") or ""
    back = (
        f'<a href="/n/{html.escape(folder["id"])}/">← {html.escape(folder.get("name") or "Course")}</a>'
        if folder
        else '<a href="/">← All courses</a>'
    )
    subtitle = f'<p class="lead subtitle">{html.escape(topic)}</p>' if topic else ""
    return (
        f'<p class="crumb">{back}</p>'
        + (f'<p class="eyebrow">{html.escape(folder.get("name") or "")}</p>' if folder else "")
        + f'<h1 class="title">{html.escape(name)}</h1>'
        + subtitle
        + f"<article>{content}</article>"
    )


def about_body(items: list[dict]) -> str:
    roots = [i for i in children(items, None) if i.get("type") != "folder" or count_files(items, i["id"]) > 0]
    docs = sum(1 for i in items if i.get("type") == "file" and not i.get("archived"))
    return (
        '<p class="crumb"><a href="/">← All courses</a></p>'
        '<p class="eyebrow">hudsonwang.com</p>'
        '<h1 class="title">About</h1>'
        '<div class="about-body">'
        "<p>This site collects notes and writing by <strong>Hudson Wang</strong>.</p>"
        "<p>It currently publishes structured study notes on psychology, sociology, "
        "philosophy of mind, neuroscience, and project management — readable online "
        "and downloadable as Word.</p>"
        f"<p>There are <strong>{len(roots)} courses</strong> and <strong>{docs} documents</strong> "
        "available from the homepage and sidebar.</p>"
        '<p>Site: <a href="https://hudsonwang.com">hudsonwang.com</a></p>'
        "</div>"
    )


def main() -> None:
    tree = json.loads(TREE.read_text(encoding="utf-8"))
    items = tree.get("items") or []

    if OUT_N.exists():
        shutil.rmtree(OUT_N)
    OUT_N.mkdir(parents=True)

    urls: list[tuple[str, str]] = [("/", "weekly")]
    generated = 0
    with_topic = 0

    for item in items:
        if item.get("archived"):
            continue
        iid = item.get("id")
        if not iid:
            continue
        if item.get("type") == "folder" and count_files(items, iid) == 0 and not item.get("parentId"):
            # Skip empty top-level courses from static generation too
            continue

        dest = OUT_N / iid / "index.html"
        dest.parent.mkdir(parents=True, exist_ok=True)
        canonical = f"{SITE}/n/{iid}/"
        name = item.get("name") or iid

        if item.get("type") == "folder":
            body = folder_body(item, items)
            title = f"{name} · Hudson Wang"
            desc = f"Course notes for {name} on hudsonwang.com."
            og_type = "website"
        else:
            path = item.get("path")
            if not path:
                continue
            doc_path = ROOT / path
            if not doc_path.exists():
                print("missing", doc_path)
                continue
            doc = json.loads(doc_path.read_text(encoding="utf-8"))
            content = doc.get("content") or ""
            topic = extract_topic(name, content)
            if topic:
                with_topic += 1
            body = file_body(item, items, doc, topic)
            title = page_title(name, topic)
            desc = describe_note(name, topic, content)
            og_type = "article"

        dest.write_text(
            page_html(
                title=title,
                description=desc,
                canonical=canonical,
                og_type=og_type,
                body=body,
                boot_id=iid,
            ),
            encoding="utf-8",
        )
        urls.append((f"/n/{iid}/", "weekly"))
        generated += 1

    # About page
    about_dir = ROOT / "about"
    about_dir.mkdir(exist_ok=True)
    about_html = page_html(
        title="About · Hudson Wang",
        description="Hudson Wang publishes structured study notes on psychology, sociology, philosophy of mind, neuroscience, and project management at hudsonwang.com.",
        canonical=f"{SITE}/about/",
        og_type="website",
        body=about_body(items),
        boot_id="__about__",
    )
    (about_dir / "index.html").write_text(about_html, encoding="utf-8")
    urls.append(("/about/", "monthly"))

    # 404.html — SPA fallback for unknown paths on GitHub Pages
    (ROOT / "404.html").write_text(SHELL, encoding="utf-8")

    # robots.txt
    (ROOT / "robots.txt").write_text(
        "User-agent: *\nAllow: /\n\nSitemap: https://hudsonwang.com/sitemap.xml\n",
        encoding="utf-8",
    )

    # sitemap.xml
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ]
    for path, freq in urls:
        lines.append("  <url>")
        lines.append(f"    <loc>{xml_escape(SITE + path)}</loc>")
        lines.append(f"    <changefreq>{freq}</changefreq>")
        lines.append("  </url>")
    lines.append("</urlset>")
    lines.append("")
    (ROOT / "sitemap.xml").write_text("\n".join(lines), encoding="utf-8")

    print(
        f"generated {generated} note/course pages + about + sitemap "
        f"({len(urls)} urls; {with_topic} notes with topic subtitles)"
    )


if __name__ == "__main__":
    main()

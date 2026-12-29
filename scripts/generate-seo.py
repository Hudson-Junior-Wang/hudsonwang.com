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


def strip_tags(s: str) -> str:
    text = re.sub(r"<[^>]+>", " ", s or "")
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def describe(text: str, fallback: str) -> str:
    if not text:
        return fallback
    return text[:157] + "…" if len(text) > 160 else text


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
    out = re.sub(r'<title>.*?</title>', f"<title>{html.escape(title)}</title>", out, count=1, flags=re.S)
    out = re.sub(
        r'<meta name="description" content="[^"]*">',
        f'<meta name="description" content="{html.escape(description, quote=True)}">',
        out,
        count=1,
    )
    out = re.sub(r'<link rel="canonical" href="[^"]*">', f'<link rel="canonical" href="{html.escape(canonical, quote=True)}">', out, count=1)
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
    out = out.replace('<script src="/assets/app.js" defer></script>', boot + '<script src="/assets/app.js" defer></script>')
    return out


def folder_body(item: dict, items: list[dict]) -> str:
    kids = children(items, item["id"])
    files = [k for k in kids if k.get("type") != "folder"]
    subs = [k for k in kids if k.get("type") == "folder"]
    total = count_files(items, item["id"])
    parts = [
        f'<p class="crumb"><a href="/">← All courses</a></p>',
        f'<p class="eyebrow">Course</p>',
        f'<h1 class="title">{html.escape(item.get("name") or "Course")}</h1>',
        f'<p class="meta"><span class="pill">{total} documents</span></p>',
    ]
    if files:
        parts.append("<ol class=\"list\">")
        for n, k in enumerate(files):
            parts.append(
                f'<li><a href="/n/{html.escape(k["id"])}/"><span class="no">{n+1:02d}</span>'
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


def file_body(item: dict, items: list[dict], doc: dict) -> str:
    folder = next((i for i in items if i.get("id") == item.get("parentId")), None)
    name = item.get("name") or "Untitled"
    content = doc.get("content") or ""
    back = (
        f'<a href="/n/{html.escape(folder["id"])}/">← {html.escape(folder.get("name") or "Course")}</a>'
        if folder
        else '<a href="/">← All courses</a>'
    )
    return (
        f'<p class="crumb">{back}</p>'
        + (f'<p class="eyebrow">{html.escape(folder.get("name") or "")}</p>' if folder else "")
        + f'<h1 class="title">{html.escape(name)}</h1>'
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
            body = file_body(item, items, doc)
            title = f"{name} · Hudson Wang"
            desc = describe(strip_tags(doc.get("content") or ""), f"Notes: {name}")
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
        urls.append((f"/n/{iid}/", "weekly" if item.get("type") == "file" else "weekly"))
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

    print(f"generated {generated} note/course pages + about + sitemap ({len(urls)} urls)")


if __name__ == "__main__":
    main()

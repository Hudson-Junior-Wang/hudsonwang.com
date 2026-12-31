/* Hudson Wang notes reader — path-based routes for crawlable URLs. */
const MANIFEST = "/documents/tree.json";
const SITE_ORIGIN = "https://hudsonwang.com";
try { localStorage.removeItem("ho.writing.api"); } catch (e) {}

const treeEl = document.getElementById("tree");
const pageEl = document.getElementById("page");
const tocEl = document.getElementById("toc");
const qEl = document.getElementById("q");
let items = [];
let pinnedOpen = false;
const expanded = {};
const NEW_FOLDER = "adhd";
const HUES = ["#9a5b3f","#4f7a6b","#5b6fa6","#a0794a","#8a5a8c","#5f8a9a","#a35d5d","#6b7f4a","#7a6a5b","#4a6f8a","#9a6b7a"];
const yrEl = document.getElementById("yr");
if (yrEl) yrEl.textContent = new Date().getFullYear();

const esc = (v) => String(v == null ? "" : v)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const num = (n) => Number(n) || 0;

function sanitize(html) {
  const t = document.createElement("template");
  t.innerHTML = String(html || "");
  t.content.querySelectorAll("script,iframe,object,embed,link,base,meta,style,form,input,button,svg,foreignObject,template,video,audio,source")
    .forEach(n => n.remove());
  t.content.querySelectorAll("*").forEach(n => {
    [...n.attributes].forEach(a => {
      const name = a.name.toLowerCase();
      const value = a.value.replace(/[\u0000-\u0020\u007f]/g, "");
      const raster = n.tagName === "IMG" && name === "src" &&
        /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(value);
      if (name.startsWith("on") || ["srcdoc", "srcset", "id", "name", "formaction"].includes(name) ||
          (["href", "src", "xlink:href", "background", "poster"].includes(name) &&
           !raster && /^(?:javascript|vbscript|data|file|blob):/i.test(value)) ||
          (name === "style" && /url\s*\(|expression\s*\(|@import/i.test(a.value))) n.removeAttribute(a.name);
    });
    if (n.tagName === "IMG") { n.loading = "lazy"; n.decoding = "async"; n.referrerPolicy = "no-referrer"; }
  });
  return t.innerHTML;
}

function fmtTime(ms) {
  if (!ms) return "—";
  const d = new Date(Number(ms)), p = (x) => String(x).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) +
         " " + p(d.getHours()) + ":" + p(d.getMinutes());
}

const childrenOf = (pid) => items
  .filter(i => (i.parentId || null) === pid && !i.archived)
  .sort((a, b) => num(a.order) - num(b.order));

function countFiles(pid) {
  return childrenOf(pid).reduce((acc, k) => acc + (k.type === "folder" ? countFiles(k.id) : 1), 0);
}

function visibleRoots() {
  return childrenOf(null).filter(i => i.type !== "folder" || countFiles(i.id) > 0);
}

function pinnedOf(list) {
  return list.map((item, index) => ({ item, index, rank:
      (typeof item.pinOrder === "number" || (typeof item.pinOrder === "string" && item.pinOrder.trim() !== ""))
        && Number.isFinite(Number(item.pinOrder)) ? Number(item.pinOrder) : index }))
    .filter(entry => entry.item.pinned && entry.item.type === "file" && !entry.item.archived)
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(entry => entry.item);
}

/* ---------- Paths & SEO meta ---------- */
function routePath(id) {
  if (!id) return "/";
  if (id === "__about__") return "/about/";
  if (id === "__privacy__") return "/privacy/";
  return "/n/" + encodeURIComponent(id) + "/";
}
function hrefFor(id) {
  return routePath(id);
}
function parseRoute() {
  const hash = location.hash || "";
  if (/^#\/?/.test(hash)) {
    const raw = decodeURIComponent(hash.replace(/^#\/?/, ""));
    // Keep in-page anchors (e.g. /privacy/#english); do not treat them as note routes.
    if (raw && raw !== "english") {
      const path = raw === "about" ? "/about/" : routePath(raw);
      history.replaceState(null, "", path + location.search);
    }
  }
  let path = location.pathname || "/";
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  if (path === "/" || path === "/index.html" || path === "") return "";
  if (path === "/about" || path === "/about/index.html") return "__about__";
  if (path === "/privacy" || path === "/privacy/index.html") return "__privacy__";
  const m = path.match(/^\/n\/([^/]+)(?:\/index\.html)?$/);
  if (m) return decodeURIComponent(m[1]);
  return "";
}
function navigate(id, replace) {
  const url = routePath(id);
  if (replace) history.replaceState({ id: id || "" }, "", url);
  else if (routePath(parseRoute()) !== url) history.pushState({ id: id || "" }, "", url);
  route();
}
function absoluteUrl(path) {
  try { return new URL(path, SITE_ORIGIN).href; } catch (e) { return SITE_ORIGIN + path; }
}
function setMeta(opts) {
  const title = opts.title || "Hudson Wang · Notes";
  const desc = opts.description || "Hudson Wang — course notes on psychology, philosophy, neuroscience and project management.";
  const url = absoluteUrl(opts.path || "/");
  document.title = title;
  const ensure = (selector, attr, create) => {
    let el = document.head.querySelector(selector);
    if (!el && create) { el = create(); document.head.appendChild(el); }
    return el;
  };
  const descEl = ensure('meta[name="description"]', null, () => {
    const m = document.createElement("meta"); m.setAttribute("name", "description"); return m;
  });
  if (descEl) descEl.setAttribute("content", desc);
  const canon = ensure('link[rel="canonical"]', null, () => {
    const l = document.createElement("link"); l.setAttribute("rel", "canonical"); return l;
  });
  if (canon) canon.setAttribute("href", url);
  const setOg = (property, content) => {
    let el = document.head.querySelector('meta[property="' + property + '"]');
    if (!el) { el = document.createElement("meta"); el.setAttribute("property", property); document.head.appendChild(el); }
    el.setAttribute("content", content);
  };
  setOg("og:title", title);
  setOg("og:description", desc);
  setOg("og:url", url);
  setOg("og:type", opts.type || "website");
  setOg("og:site_name", "Hudson Wang");
  let tw = document.head.querySelector('meta[name="twitter:card"]');
  if (!tw) { tw = document.createElement("meta"); tw.setAttribute("name", "twitter:card"); document.head.appendChild(tw); }
  tw.setAttribute("content", "summary");
}

/* ---------- MathLive lazy load ---------- */
let mathLivePromise = null;
function ensureMathLive() {
  if (window.MathfieldElement || customElements.get("math-field")) return Promise.resolve();
  if (mathLivePromise) return mathLivePromise;
  mathLivePromise = new Promise((resolve, reject) => {
    const addCss = (href) => {
      if (document.querySelector('link[href="' + href + '"]')) return;
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = href;
      document.head.appendChild(link);
    };
    addCss("/vendor/mathlive/mathlive-fonts.css");
    addCss("/vendor/mathlive/mathlive-layout.css");
    const s = document.createElement("script");
    s.src = "/vendor/mathlive/mathlive.min.js";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("MathLive failed to load"));
    document.head.appendChild(s);
  });
  return mathLivePromise;
}
async function hydrateFormulas(root) {
  const fields = root.querySelectorAll("math-field, [data-formula-latex]");
  if (!fields.length) return;
  try { await ensureMathLive(); } catch (e) { return; }
  root.querySelectorAll("article math-field").forEach(function (mf) {
    const holder = mf.closest("[data-formula-latex]");
    const latex = (holder && holder.getAttribute("data-formula-latex")) ||
                  mf.getAttribute("data-formula-latex") || mf.getAttribute("latex") || "";
    if (latex) { try { mf.value = latex; } catch (e) { mf.setAttribute("latex", latex); } }
    mf.innerHTML = "";
    mf.setAttribute("read-only", "");
    mf.removeAttribute("contenteditable");
    mf.removeAttribute("tabindex");
    mf.setAttribute("aria-readonly", "true");
  });
  root.querySelectorAll("article .formula-fallback").forEach(el => { el.style.display = "none"; });
}

/* ---------- Mobile drawer ---------- */
const mobileQuery = window.matchMedia("(max-width:820px)");
const sidebar = document.getElementById("site-sidebar");
const menuToggle = document.getElementById("menu-toggle");
const backdrop = document.getElementById("drawer-backdrop");
const closeButton = document.getElementById("drawer-close");
let menuReturnFocus = null;
function setMenu(open, restoreFocus = true) {
  open = Boolean(open && mobileQuery.matches);
  if (open) menuReturnFocus = document.activeElement;
  document.body.classList.toggle("menu-open", open);
  if (menuToggle) menuToggle.setAttribute("aria-expanded", String(open));
  if (backdrop) backdrop.hidden = !open;
  if (sidebar) sidebar.inert = mobileQuery.matches && !open;
  const main = document.querySelector("main");
  const mobileHeader = document.querySelector(".mobile-header");
  if (main) main.inert = open;
  if (mobileHeader) mobileHeader.inert = open;
  if (!sidebar) return;
  if (open) {
    sidebar.setAttribute("role", "dialog");
    sidebar.setAttribute("aria-modal", "true");
    if (closeButton) closeButton.focus();
  } else {
    sidebar.removeAttribute("role");
    sidebar.removeAttribute("aria-modal");
    if (restoreFocus && mobileQuery.matches && menuReturnFocus) menuReturnFocus.focus();
  }
}
if (menuToggle) menuToggle.addEventListener("click", () => setMenu(true));
if (closeButton) closeButton.addEventListener("click", () => setMenu(false));
if (backdrop) backdrop.addEventListener("click", () => setMenu(false));
mobileQuery.addEventListener("change", () => setMenu(false));
document.addEventListener("keydown", e => {
  if (!document.body.classList.contains("menu-open")) return;
  if (e.key === "Escape") { e.preventDefault(); setMenu(false); }
  if (e.key === "Tab" && sidebar) {
    const links = [...sidebar.querySelectorAll("a[href],button")].filter(el => el.getClientRects().length);
    const first = links[0], last = links[links.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
});
if (treeEl) treeEl.addEventListener("click", e => {
  const node = e.target.closest("a.node:not(.is-folder)");
  if (node) setMenu(false);
});
if (pageEl) pageEl.addEventListener("click", e => {
  if (e.target.closest("[data-open-menu]")) setMenu(true);
});
setMenu(false, false);

/* ---------- Sidebar tree ---------- */
function renderTree(filter) {
  if (!treeEl) return;
  treeEl.innerHTML = "";
  const q = (filter || "").trim().toLowerCase();
  const group = (label) => {
    const g = document.createElement("div");
    g.className = "grp"; g.textContent = label; treeEl.appendChild(g);
  };
  function nodeFor(item) {
    const node = document.createElement("a");
    node.className = "node" + (item.type === "folder" ? " is-folder" : "") +
                     (item.type === "folder" && expanded[item.id] ? " open" : "");
    node.dataset.id = item.id;
    node.href = hrefFor(item.id);
    const tw = document.createElement("span");
    tw.className = "tw"; tw.textContent = item.type === "folder" ? "▶" : "";
    node.appendChild(tw);
    const nm = document.createElement("span");
    nm.className = "nm"; nm.textContent = item.name || "(Untitled)"; nm.title = item.name || "";
    node.appendChild(nm);
    if (item.type === "folder") {
      const c = document.createElement("span");
      c.className = "cnt"; c.textContent = countFiles(item.id);
      node.appendChild(c);
    }
    return node;
  }
  function add(item, container) {
    if (item.type === "folder" && countFiles(item.id) === 0 && !q) return;
    const node = nodeFor(item);
    container.appendChild(node);
    if (item.type !== "folder") return;
    if (!(item.id in expanded)) expanded[item.id] = false;
    const kids = document.createElement("div");
    kids.className = "kids";
    kids.hidden = !expanded[item.id];
    node.addEventListener("click", (e) => {
      // Sidebar folders expand/collapse; course pages open from cards/links.
      e.preventDefault();
      expanded[item.id] = !expanded[item.id];
      kids.hidden = !expanded[item.id];
      node.classList.toggle("open", expanded[item.id]);
    });
    childrenOf(item.id).forEach(k => add(k, kids));
    container.appendChild(kids);
  }
  if (q) {
    const hits = items.filter(i => i.type === "file" && !i.archived &&
      ((i.name || "") + " " + folderName(i)).toLowerCase().includes(q));
    group(hits.length + " result" + (hits.length === 1 ? "" : "s"));
    hits.forEach(i => treeEl.appendChild(nodeFor(i)));
    markActive();
    return;
  }
  const pinned = pinnedOf(items);
  if (pinned.length) {
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "grp pin-toggle";
    toggle.textContent = "Pinned · " + pinned.length;
    toggle.setAttribute("aria-controls", "pinned-items");
    toggle.setAttribute("aria-expanded", String(pinnedOpen));
    const list = document.createElement("div");
    list.id = "pinned-items";
    list.hidden = !pinnedOpen;
    pinned.forEach(i => add(i, list));
    toggle.addEventListener("click", () => {
      pinnedOpen = !pinnedOpen;
      list.hidden = !pinnedOpen;
      toggle.setAttribute("aria-expanded", String(pinnedOpen));
    });
    treeEl.append(toggle, list);
  }
  const roots = visibleRoots();
  if (roots.length) { group("Courses"); roots.forEach(i => add(i, treeEl)); }
  if (!items.length) treeEl.innerHTML = '<p class="state">No writing published yet.</p>';
  markActive();
}
function folderName(item) {
  const f = items.find(i => i.id === item.parentId);
  return f ? f.name : "";
}
function markActive() {
  if (!treeEl) return;
  const id = parseRoute();
  treeEl.querySelectorAll(".node").forEach(n => n.classList.toggle("active", n.dataset.id === id));
}
if (qEl) {
  qEl.addEventListener("input", () => renderTree(qEl.value));
  qEl.addEventListener("keydown", e => {
    if (e.key === "Enter") {
      const first = treeEl && treeEl.querySelector("a.node:not(.is-folder)");
      if (first) { navigate(first.dataset.id); setMenu(false); }
    }
    if (e.key === "Escape") { qEl.value = ""; renderTree(); }
  });
}
document.addEventListener("keydown", e => {
  if (e.key === "/" && document.activeElement !== qEl && !e.metaKey && !e.ctrlKey) {
    e.preventDefault(); if (mobileQuery.matches) setMenu(true); if (qEl) qEl.focus();
  }
});

/* ---------- SPA link interception ---------- */
document.addEventListener("click", e => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest("a[href]");
  if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
  const href = a.getAttribute("href") || "";
  if (!href || href.startsWith("#") && !href.startsWith("#/")) return;
  let url;
  try { url = new URL(a.href, location.href); } catch (err) { return; }
  if (url.origin !== location.origin) return;
  let path = url.pathname;
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  if (path === "" || path === "/" || path === "/index.html") {
    e.preventDefault(); navigate(""); return;
  }
  if (path === "/about" || path === "/about/index.html") {
    e.preventDefault(); navigate("__about__"); return;
  }
  if (path === "/privacy" || path === "/privacy/index.html") {
    e.preventDefault();
    const keepEnglish = url.hash === "#english" || a.classList.contains("privacy-jump");
    const onPrivacy = parseRoute() === "__privacy__";
    if (keepEnglish) {
      if (!onPrivacy) navigate("__privacy__");
      history.replaceState({ id: "__privacy__" }, "", "/privacy/#english");
      const english = document.getElementById("english");
      if (english) english.scrollIntoView();
      return;
    }
    if (onPrivacy) {
      history.replaceState({ id: "__privacy__" }, "", "/privacy/");
      route();
      return;
    }
    navigate("__privacy__");
    return;
  }
  const m = path.match(/^\/n\/([^/]+)(?:\/index\.html)?$/);
  if (m) {
    e.preventDefault();
    navigate(decodeURIComponent(m[1]));
  }
});

/* ---------- Pages ---------- */
function setToc(list) {
  if (!pageEl || !tocEl) return;
  const old = pageEl.querySelector(".itoc"); if (old) old.remove();
  if (list && list.length >= 3) {
    const d = document.createElement("details"); d.className = "itoc";
    d.innerHTML = "<summary>On this page · " + list.length + "</summary>" +
      list.map(h => '<a class="l' + h.lv + '" href="#' + esc(h.id) + '" data-toc="' + esc(h.id) + '">' + esc(h.text) + "</a>").join("");
    const art = pageEl.querySelector("article"); if (art) art.before(d);
  }
  tocEl.hidden = !list || list.length < 3;
  if (!tocEl.hidden) {
    tocEl.innerHTML = '<p class="toc-h">On this page</p>' +
      list.map(h => '<a class="l' + h.lv + '" href="#' + esc(h.id) + '" data-toc="' + esc(h.id) + '" data-sec="' + esc(h.sec) + '">' + esc(h.text) + "</a>").join("");
    return;
  }
  tocEl.innerHTML = "";
}

const GENERIC_TOPICS = new Set([
  "overview", "overall summary", "key concepts", "frameworks and formulas",
  "worked examples", "section 1", "summary", "contents", "introduction",
  "no new content",
  "一句话定位与时代问题", "总体概览", "本节导读"
]);

function normalizeKey(s) {
  return String(s || "").toLowerCase()
    .replace(/[^\w\u4e00-\u9fff]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function similarText(a, b) {
  let na = normalizeKey(a), nb = normalizeKey(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  na = na.replace(/^(?:lecture|week|第)?\s*\d+\s*/, "");
  nb = nb.replace(/^(?:lecture|week|第)?\s*\d+\s*/, "");
  return !!(na && nb && (na === nb || na.includes(nb) || nb.includes(na)));
}

function looksLikeLabel(left) {
  const t = String(left || "").trim();
  return /^(?:lecture|week)\s*\d+\b/i.test(t) ||
    /^[A-Z]{2,}\d{4}\s+Week\s+\d+/i.test(t) ||
    /^\d+\s*[-–—:]/.test(t);
}

function isGenericTopic(topic) {
  const t = String(topic || "").trim();
  if (!t) return true;
  if (GENERIC_TOPICS.has(normalizeKey(t))) return true;
  if (/^\d+\.\s+/.test(t)) return true;
  if (/^[一二三四五六七八九十]+[、.]/.test(t)) return true;
  if (/^[①②③④⑤]/.test(t)) return true;
  return false;
}

function shortTopic(topic, limit) {
  const max = limit || 72;
  let t = String(topic || "").trim();
  for (const sep of [": ", "：", " — ", " – "]) {
    if (t.includes(sep)) {
      const head = t.split(sep)[0].trim();
      if (head.length >= 3 && head.length <= max) return head;
    }
  }
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1).replace(/\s+\S*$/, "");
  return (cut || t.slice(0, max - 1)).replace(/[ ,;:\-]+$/, "") + "…";
}

function firstHeadingText(root, tag) {
  const el = root.querySelector(tag);
  return el ? (el.textContent || "").replace(/\s+/g, " ").trim() : "";
}

function extractTopic(name, contentRoot) {
  let h2 = firstHeadingText(contentRoot, "h2");
  if (!h2) return null;
  h2 = h2.replace(/\s*[（(][^）)]+[）)]\s*$/, "").trim() || h2;
  for (const sep of [" - ", " — ", " – ", " · "]) {
    if (!h2.includes(sep)) continue;
    const idx = h2.indexOf(sep);
    const left = h2.slice(0, idx).trim();
    let right = h2.slice(idx + sep.length).trim()
      .replace(/\s*[（(][^）)]+[）)]\s*$/, "").trim();
    if (!right || isGenericTopic(right) || similarText(right, name)) continue;
    if (similarText(left, name) || looksLikeLabel(left)) return right;
  }
  if (/^[A-Z]{2,}\d{4}\s+Week\s+\d+/i.test(name || "")) {
    if (h2 && !similarText(h2, name) && !isGenericTopic(h2) && !looksLikeLabel(h2)) return h2;
  }
  return null;
}

function clipDescription(text, limit) {
  const max = limit || 160;
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (!t) return "";
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1).replace(/\s+\S*$/, "");
  return (cut || t.slice(0, max - 1)).replace(/[ ,;:\-]+$/, "") + "…";
}

function hasCjk(text) {
  return /[\u4e00-\u9fff]/.test(String(text || ""));
}

function isCatalogParagraph(text) {
  return /^(时期与归类|书库对应学说组|原表时段)\s*[:：]/.test(String(text || "").trim());
}

function isWeakParagraph(text) {
  const t = String(text || "").trim();
  if (hasCjk(t)) {
    if (t.length < 16) return true;
  } else if (t.length < 40) {
    return true;
  }
  const low = t.toLowerCase();
  if (/^(source:|source：|video:|transcript:|updated )/.test(low)) return true;
  if (/^no new content( this week)?\.?$/.test(low)) return true;
  return false;
}

function expandColonOverview(lead, paragraphs, leadIndex) {
  let text = String(lead || "").trim();
  if (!text.endsWith(":") || leadIndex < 0) {
    return text.endsWith(":") ? text.replace(/:+$/, "") : text;
  }
  const extras = [];
  for (let i = leadIndex + 1; i < Math.min(paragraphs.length, leadIndex + 8); i++) {
    const raw = paragraphs[i].trim();
    let item = raw.replace(/^[•·\u2013\u2014\t \-]+/, "").trim();
    if (!item) continue;
    if (item.length > 120 && extras.length) break;
    if (isWeakParagraph(item) && !/^[•·]/.test(raw)) continue;
    extras.push(item.replace(/\.+$/, ""));
    if (extras.join("; ").length > 110) break;
  }
  if (!extras.length) return text.replace(/:+$/, "");
  return text.replace(/:+$/, "").trim() + " — " + extras.join("; ") + ".";
}

function firstOverviewParagraph(contentRoot) {
  const paragraphs = [...contentRoot.querySelectorAll("p")].map(p =>
    (p.textContent || "").replace(/\s+/g, " ").trim()
  );
  const heads = [...contentRoot.querySelectorAll("h3")];
  for (const h of heads) {
    const label = (h.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
    if (!/^(overview|overall summary|本节导读|总体概览|概述)$/.test(label)) continue;
    let n = h.nextElementSibling;
    let found = "";
    while (n && !/^H[1-6]$/.test(n.tagName)) {
      if (n.tagName === "P") {
        found = (n.textContent || "").replace(/\s+/g, " ").trim();
        if (found) break;
      }
      n = n.nextElementSibling;
    }
    if (!found) continue;
    const leadIndex = paragraphs.indexOf(found);
    return expandColonOverview(found, paragraphs, leadIndex >= 0 ? leadIndex : -1);
  }
  const usable = [];
  for (let i = 0; i < paragraphs.length; i++) {
    if (!isWeakParagraph(paragraphs[i])) usable.push([i, paragraphs[i]]);
  }
  const prose = usable.filter(entry => !isCatalogParagraph(entry[1]));
  const chosen = prose.length ? prose : usable;
  if (chosen.length) return expandColonOverview(chosen[0][1], paragraphs, chosen[0][0]);
  return "";
}

function describeNote(name, topic, contentRoot) {
  let overview = firstOverviewParagraph(contentRoot);
  for (const prefix of [name, topic, topic ? shortTopic(topic) : null].filter(Boolean)) {
    if (overview.toLowerCase().startsWith(String(prefix).toLowerCase())) {
      overview = overview.slice(prefix.length).replace(/^[\s:\-·—–|]+/, "");
    }
  }
  overview = overview.replace(/^[•\s]+/, "").trim();
  if (overview && !isWeakParagraph(overview)) {
    if (topic && !/^(this |these |study |notes |a |an |the )/i.test(overview)) {
      return clipDescription("Notes on " + shortTopic(topic, 60) + ": " + overview);
    }
    return clipDescription(overview);
  }
  if (topic) return clipDescription("Study notes on " + topic + ".");
  return clipDescription("Study notes: " + name + ".");
}

function pageTitleFor(name, topic) {
  return topic ? (name + " · " + shortTopic(topic) + " · Hudson Wang") : (name + " · Hudson Wang");
}

function renderHome() {
  setMeta({
    title: "Hudson Wang · Notes",
    description: "Structured study notes on psychology, sociology, philosophy of mind, neuroscience, and project management — readable online, downloadable as Word.",
    path: "/",
    type: "website"
  });
  setToc(null); pageEl.classList.add("wide");
  markActive();
  const folders = visibleRoots();
  const docs = items.filter(i => i.type === "file" && !i.archived).length;
  const ordered = [...folders].sort((a, b) => (b.id === NEW_FOLDER) - (a.id === NEW_FOLDER));
  pageEl.innerHTML = '<div class="fade"><section class="hero">' +
    '<p class="eyebrow">hudsonwang.com</p>' +
    '<h1 class="title">Notes &amp; Writing</h1>' +
    '<p class="lead">Structured study notes on psychology, sociology, philosophy of mind, neuroscience, and project management — readable online, downloadable as Word.</p>' +
    '<div class="stats"><div class="stat"><b>' + folders.length + '</b><span>Courses</span></div>' +
    '<div class="stat"><b>' + docs + '</b><span>Documents</span></div></div>' +
    '<button class="home-picker" type="button" data-open-menu>Browse all notes →</button></section>' +
    '<p class="sec-h">Courses</p><div class="cards">' +
    ordered.map((f) => {
      const kids = childrenOf(f.id), first = kids[0], dc = countFiles(f.id);
      const hue = HUES[items.filter(i => !i.parentId).indexOf(f) % HUES.length];
      return '<a class="card" style="--hue:' + hue + '" href="' + esc(hrefFor(f.id)) + '">' +
        (f.id === NEW_FOLDER ? '<span class="new">NEW</span>' : '') +
        '<span class="k">' + dc + ' document' + (dc === 1 ? '' : 's') + '</span>' +
        '<span class="n">' + esc(f.name) + '</span>' +
        (first ? '<span class="x">' + esc(kids.slice(0, 3).map(k => k.name).join(' · ')) + '</span>' : '') +
        '</a>';
    }).join('') + '</div></div>';
  window.scrollTo(0, 0);
}

function renderAbout() {
  setMeta({
    title: "About · Hudson Wang",
    description: "Hudson Wang publishes structured study notes on psychology, sociology, philosophy of mind, neuroscience, and project management at hudsonwang.com.",
    path: "/about/",
    type: "website"
  });
  setToc(null); pageEl.classList.remove("wide"); markActive();
  const folders = visibleRoots().length;
  const docs = items.filter(i => i.type === "file" && !i.archived).length;
  pageEl.innerHTML = '<div class="fade">' +
    '<p class="crumb"><a href="/">← All courses</a></p>' +
    '<p class="eyebrow">hudsonwang.com</p>' +
    '<h1 class="title">About</h1>' +
    '<div class="about-body">' +
    '<p>This site collects notes and writing by <strong>Hudson Wang</strong>.</p>' +
    '<p>It currently publishes structured study notes on psychology, sociology, philosophy of mind, neuroscience, and project management — readable online and downloadable as Word.</p>' +
    '<p>There are <strong>' + folders + ' courses</strong> and <strong>' + docs + ' documents</strong> available from the homepage and sidebar.</p>' +
    '<p>Site: <a href="https://hudsonwang.com">hudsonwang.com</a></p>' +
    '</div></div>';
  window.scrollTo(0, 0);
}

function renderPrivacy() {
  setMeta({
    title: "隐私政策 · Hudson Wang",
    description: "Hudson Wang（hudsonwang.com）个人网站与个人用途 Google Drive 同步程序的隐私说明。Privacy policy for Hudson Wang’s personal site and personal-use Google Drive sync.",
    path: "/privacy/",
    type: "website"
  });
  setToc(null); pageEl.classList.remove("wide"); markActive();
  pageEl.innerHTML = '<div class="fade">' +
    '<p class="crumb"><a href="/">← All courses</a></p>' +
    '<p class="eyebrow">hudsonwang.com</p>' +
    '<h1 class="title">隐私政策</h1>' +
    '<p class="lead subtitle">Privacy Policy · Hudson Wang</p>' +
    '<p class="privacy-actions"><a class="privacy-jump" href="/privacy/#english">English version ↓</a></p>' +
    '<div class="about-body">' +
    '<p>本页说明 <strong>Hudson Wang</strong> 的个人网站 <a href="https://hudsonwang.com">hudsonwang.com</a>，以及本人为个人用途使用的 Google 授权同步程序如何处理信息。这不是法律意见。</p>' +
    '<p>This page describes the personal website of Hudson Wang and a personal-use Google sync tool. It is not legal advice.</p>' +
    '<h2>本网站</h2>' +
    '<p>hudsonwang.com 是个人笔记与写作站点，公开可读，不提供账号注册或登录。</p>' +
    '<p>根据当前站点代码：本站<strong>没有</strong>广告系统、第三方分析脚本、用户账号，也<strong>没有</strong>主动设置用于追踪访客的 cookie。浏览时，浏览器会向本站请求静态页面与笔记资源（例如目录清单与文档内容），以便显示内容。站点脚本仅在本地清除一个旧的 <code>localStorage</code> 键，不会借此收集个人资料。</p>' +
    '<p>字体通过 Google Fonts 加载；因此 Google 可能收到加载字体时的常规技术请求信息（例如 IP 地址）。网站托管方（如 GitHub Pages）也可能保留常规服务器访问日志，这不属于本站应用代码所实现的功能。</p>' +
    '<h2>个人用途的 Google Drive 同步</h2>' +
    '<p>除此以外，本人会授权一个<strong>仅供个人使用</strong>的同步程序（不是面向公众的商业服务）：把 GitHub 私有仓库 <code>Hudson-Junior-Wang/Grok-Build</code> 里新创建的文件，上传到本人 Google Drive 中的文件夹 <strong>DeepSeek Harness</strong>。</p>' +
    '<p>该程序在获得授权后可能访问：</p>' +
    '<ul><li>用于完成 OAuth 登录所必需的 Google 账号身份信息；</li>' +
    '<li>Google Drive，以便在上述本人文件夹中创建或写入文件。</li></ul>' +
    '<p>用途仅限上述个人同步。不会出售这些 Google 数据，不会用于广告，也不会用于与该同步无关的其他目的。可随时在 Google 账号的「第三方应用访问权限」中撤销授权；撤销后程序将无法继续访问相关 Google 数据。</p>' +
    '<h2>联系</h2>' +
    '<p>如有疑问，请联系：<a href="mailto:hudson.junior.wang@gmail.com">hudson.junior.wang@gmail.com</a> 或 <a href="mailto:hudson.junior.wang@outlook.com">hudson.junior.wang@outlook.com</a></p>' +
    '<p>最后更新：2026-12-31</p>' +
    '<section id="english" class="privacy-en" lang="en" aria-labelledby="privacy-en-title">' +
    '<h2 id="privacy-en-title">Privacy Policy (English)</h2>' +
    '<p>This page explains how <strong>Hudson Wang</strong>’s personal website <a href="https://hudsonwang.com">hudsonwang.com</a>, and a Google-authorized sync program used for personal purposes, handle information. This is not legal advice.</p>' +
    '<h3>This website</h3>' +
    '<p>hudsonwang.com is a personal notes and writing site. It is publicly readable and does not offer account registration or login.</p>' +
    '<p>Based on the current site code: this site has <strong>no</strong> advertising system, third-party analytics scripts, or user accounts, and it does <strong>not</strong> actively set cookies for tracking visitors. When you browse, the browser requests static pages and note resources from this site (for example the document index and document content) so the content can be displayed. Site scripts only clear an old <code>localStorage</code> key locally and do not use that to collect personal information.</p>' +
    '<p>Fonts are loaded through Google Fonts; therefore Google may receive routine technical request information when fonts load (for example an IP address). The site host (such as GitHub Pages) may also keep routine server access logs; that is not a feature implemented by this site’s application code.</p>' +
    '<h3>Personal-use Google Drive sync</h3>' +
    '<p>Separately, I authorize a sync program for <strong>personal use only</strong> (not a public commercial service) to upload newly created files from the private GitHub repository <code>Hudson-Junior-Wang/Grok-Build</code> into the <strong>DeepSeek Harness</strong> folder in my own Google Drive.</p>' +
    '<p>After authorization, the program may access:</p>' +
    '<ul><li>Google account identity information needed to complete OAuth sign-in;</li>' +
    '<li>Google Drive, in order to create or write files in the folder above.</li></ul>' +
    '<p>Use is limited to that personal sync. These Google data will not be sold, used for advertising, or used for other purposes unrelated to that sync. Authorization can be revoked at any time under Google Account → Third-party apps with account access; after revocation, the program can no longer access the related Google data.</p>' +
    '<h3>Contact</h3>' +
    '<p>Questions: <a href="mailto:hudson.junior.wang@gmail.com">hudson.junior.wang@gmail.com</a> or <a href="mailto:hudson.junior.wang@outlook.com">hudson.junior.wang@outlook.com</a></p>' +
    '<p>Last updated: 2026-12-31</p>' +
    '</section></div></div>';
  if (location.hash === "#english") {
    const english = pageEl.querySelector("#english");
    if (english) { english.scrollIntoView(); return; }
  }
  window.scrollTo(0, 0);
}

function renderFolder(f) {
  setMeta({
    title: f.name + " · Hudson Wang",
    description: "Course notes for " + f.name + " on hudsonwang.com.",
    path: routePath(f.id),
    type: "website"
  });
  const kids = childrenOf(f.id);
  const subfolders = kids.filter(k => k.type === "folder"), files = kids.filter(k => k.type !== "folder");
  const totalDocs = countFiles(f.id);
  setToc(null);
  pageEl.classList.toggle("wide", subfolders.length > 0);
  markActive();
  const anc = [];
  let pid = f.parentId;
  while (pid) {
    const p = items.find(i => i.id === pid);
    if (!p) break;
    anc.unshift(p); pid = p.parentId;
  }
  const crumb = '<p class="crumb"><a href="/">' + (anc.length ? 'All courses' : '← All courses') + '</a>' +
    anc.map(a => '<span>/</span><a href="' + esc(hrefFor(a.id)) + '">' + esc(a.name) + '</a>').join('') +
    (anc.length ? '<span>/</span><span>' + esc(f.name) + '</span>' : '') + '</p>';
  const eyebrow = f.parentId && anc.length ? anc[anc.length - 1].name : "Course";
  const meta = '<p class="meta"><span class="pill">' + totalDocs + ' documents</span>' +
    (subfolders.length ? '<span class="pill">' + subfolders.length + ' sections</span>' : '') + '</p>';
  const fileRow = (k, n) => {
    const raw = String(k.name || ""), m = raw.match(/^(\d+)\s+(.+)$/);
    const no = m ? m[1] : String(n + 1).padStart(2, "0"), label = m ? m[2] : raw;
    return '<li><a href="' + esc(hrefFor(k.id)) + '"><span class="no">' + esc(no) + '</span>' +
      '<span class="t">' + esc(label) + '</span><span class="ar">→</span></a></li>';
  };
  const fileList = files.length ? '<ol class="list">' + files.map(fileRow).join('') + '</ol>' : '';
  const sectionCards = subfolders.length ?
    '<p class="sec-h">Sections</p><div class="cards">' + subfolders.map((k, n) => {
      const kKids = childrenOf(k.id), dc = countFiles(k.id);
      const hue = HUES[(items.filter(i => !i.parentId).indexOf(k) + n) % HUES.length] || HUES[n % HUES.length];
      return '<a class="card" style="--hue:' + hue + '" href="' + esc(hrefFor(k.id)) + '">' +
        '<span class="k">' + dc + ' document' + (dc === 1 ? '' : 's') + '</span>' +
        '<span class="n">' + esc(k.name) + '</span>' +
        (kKids.length ? '<span class="x">' + esc(kKids.slice(0, 3).map(x => x.name).join(' · ')) + '</span>' : '') +
        '</a>';
    }).join('') + '</div>' : '';
  pageEl.innerHTML = '<div class="fade">' + crumb +
    '<p class="eyebrow">' + esc(eyebrow) + '</p><h1 class="title">' + esc(f.name) + '</h1>' + meta +
    (files.length && subfolders.length ? '<p class="sec-h">Overview</p>' : '') +
    (fileList || (!subfolders.length ? '<p class="state">No documents yet.</p>' : '')) +
    (subfolders.length && files.length ? '<div style="margin-top:32px">' + sectionCards + '</div>' : sectionCards) +
    '</div>';
  window.scrollTo(0, 0);
}

let renderSeq = 0;
async function renderDoc(id) {
  const seq = ++renderSeq;
  markActive(); pageEl.classList.remove("wide"); setToc(null);
  const item = items.find(i => i.id === id) || {};
  const folder = items.find(i => i.id === item.parentId);
  const back = folder
    ? '<a href="' + esc(hrefFor(folder.id)) + '">← ' + esc(folder.name) + '</a>'
    : '<a href="/">← All courses</a>';
  pageEl.innerHTML = '<p class="crumb">' + back + '</p><p class="state">Loading…</p>';
  try {
    if (item.type !== "file" || !item.path) throw new Error("This document is no longer available on the website.");
    const res = await fetch(item.path, { cache: "no-store" });
    if (!res.ok) throw new Error("This document is no longer available on the website.");
    const doc = await res.json();
    if (seq !== renderSeq) return;
    const name = item.name || "Untitled";
    const content = sanitize(doc.content);
    const text = document.createElement("template");
    text.innerHTML = content;
    const topic = extractTopic(name, text.content);
    const words = (text.content.textContent || "").trim().split(/\s+/).length;
    const cjk = ((text.content.textContent || "").match(/[\u4e00-\u9fff]/g) || []).length;
    const minutes = Math.max(1, Math.round(words / 230 + cjk / 400));
    const sibs = folder ? childrenOf(folder.id).filter(s => s.type === "file") : [];
    const at = sibs.findIndex(s => s.id === id);
    const prev = at > 0 ? sibs[at - 1] : null, next = at >= 0 && at < sibs.length - 1 ? sibs[at + 1] : null;
    setMeta({
      title: pageTitleFor(name, topic),
      description: describeNote(name, topic, text.content),
      path: routePath(id),
      type: "article"
    });
    pageEl.innerHTML = '<div class="fade">' +
      '<p class="crumb">' + back + '</p>' +
      (folder ? '<p class="eyebrow">' + esc(folder.name) + (at >= 0 ? ' · ' + (at + 1) + ' / ' + sibs.length : '') + '</p>' : '') +
      '<h1 class="title">' + esc(name) + '</h1>' +
      (topic ? '<p class="lead subtitle">' + esc(topic) + '</p>' : '') +
      '<p class="meta">' +
        '<span class="pill">' + minutes + ' min read</span>' +
        '<span>Updated ' + esc(fmtTime(doc.updatedAt || doc.syncedAt).slice(0, 10)) + '</span>' +
        (doc.download ? '<a class="pill" href="' + esc(doc.download) + '" download="' + esc(name.replace(/[\\/:*?"<>|]/g, "-")) + '.docx">Download Word ↓</a>' : '') +
      '</p>' +
      '<article>' + content + '</article>' +
      ((prev || next) ? '<nav class="pager">' +
        (prev ? '<a href="' + esc(hrefFor(prev.id)) + '"><span class="d">← Previous</span><span class="t">' + esc(prev.name) + '</span></a>' : '') +
        (next ? '<a class="nx" href="' + esc(hrefFor(next.id)) + '"><span class="d">Next →</span><span class="t">' + esc(next.name) + '</span></a>' : '') +
        '</nav>' : '') + '</div>';
    const firstH = pageEl.querySelector("article > h1:first-child");
    if (firstH && firstH.textContent.trim().replace(/[_\s]+/g, " ").toLowerCase() === name.toLowerCase()) firstH.remove();
    pageEl.querySelectorAll("article table").forEach(table => {
      const scroll = document.createElement("div");
      scroll.className = "table-scroll";
      scroll.tabIndex = 0;
      scroll.setAttribute("role", "region");
      scroll.setAttribute("aria-label", "Table, scroll horizontally");
      table.before(scroll);
      scroll.appendChild(table);
    });
    await hydrateFormulas(pageEl);
    let sec = "";
    const heads = [...pageEl.querySelectorAll("article h2, article h3")].map((h, n) => {
      h.id = "s" + (n + 1); const lv = h.tagName === "H2" ? 2 : 3;
      if (lv === 2) sec = h.id;
      return { id: h.id, lv, sec: sec || h.id, text: h.textContent.trim() };
    });
    setToc(heads);
    window.scrollTo(0, 0);
    onScroll();
  } catch (e) {
    pageEl.innerHTML = '<p class="crumb">' + back + '</p><p class="state big">' + esc(e.message) + '</p>';
  }
}

function tocJump(e) {
  const a = e.target.closest("a[data-toc]"); if (!a) return;
  e.preventDefault();
  const h = document.getElementById(a.dataset.toc); if (h) h.scrollIntoView({ behavior: "smooth", block: "start" });
}
if (tocEl) tocEl.addEventListener("click", tocJump);
if (pageEl) pageEl.addEventListener("click", tocJump);

const progress = document.getElementById("progress"), totop = document.getElementById("totop");
let lastTocA = null;
function onScroll() {
  const h = document.documentElement, max = h.scrollHeight - h.clientHeight;
  const art = pageEl && pageEl.querySelector("article");
  if (progress) progress.style.width = art && max > 0 ? (h.scrollTop / max * 100) + "%" : "0";
  if (totop) totop.classList.toggle("show", h.scrollTop > 700);
  if (tocEl && !tocEl.hidden) {
    let cur = null;
    pageEl.querySelectorAll("article h2[id], article h3[id]").forEach(x => { if (x.getBoundingClientRect().top < 140) cur = x.id; });
    let curA = null, curSec = null;
    tocEl.querySelectorAll("a").forEach(a => { const on = a.dataset.toc === cur; a.classList.toggle("on", on); if (on) { curA = a; curSec = a.dataset.sec; } });
    tocEl.querySelectorAll("a.l2").forEach(a => a.classList.toggle("in", a.dataset.toc === curSec && a !== curA));
    if (curA && curA !== lastTocA) {
      lastTocA = curA;
      const r = curA.getBoundingClientRect(), t = tocEl.getBoundingClientRect();
      if (r.top < t.top + 40 || r.bottom > t.bottom - 40) tocEl.scrollTop += r.top - t.top - tocEl.clientHeight / 3;
    }
  }
}
window.addEventListener("scroll", onScroll, { passive: true });
if (totop) totop.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));

function route() {
  const id = parseRoute();
  if (!id) { renderHome(); onScroll(); return; }
  if (id === "__about__") { renderAbout(); onScroll(); return; }
  if (id === "__privacy__") { renderPrivacy(); onScroll(); return; }
  const hit = items.find(i => i.id === id);
  if (hit && hit.type === "folder") {
    expanded[id] = true;
    let pp = hit.parentId;
    while (pp) { expanded[pp] = true; const p = items.find(i => i.id === pp); pp = p ? p.parentId : null; }
    renderTree(qEl ? qEl.value : "");
    renderFolder(hit);
    onScroll();
    return;
  }
  if (hit && hit.parentId) {
    let changed = false, pid = hit.parentId;
    while (pid) {
      if (!expanded[pid]) { expanded[pid] = true; changed = true; }
      const p = items.find(i => i.id === pid);
      pid = p ? p.parentId : null;
    }
    if (changed) renderTree(qEl ? qEl.value : "");
  }
  renderDoc(id);
}
window.addEventListener("popstate", route);

async function load() {
  try {
    const res = await fetch(MANIFEST, { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const tree = await res.json();
    items = Array.isArray(tree.items) ? tree.items : [];
    renderTree();
    route();
  } catch (e) {
    if (treeEl) treeEl.innerHTML = '<p class="state">Unable to load published documents: ' + esc(e.message) + '</p>';
    if (pageEl) pageEl.innerHTML = '<p class="state big">Unable to load published documents: ' + esc(e.message) + '</p>';
  }
}
load();

import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, extname, join, resolve } from "node:path";

const ROOT = resolve(process.cwd());
const CONTENT_POSTS_DIR = join(ROOT, "content", "posts");
const CONTENT_PORTFOLIO_DIR = join(ROOT, "content", "portfolio");
const CONTENT_PLAYLISTS_DIR = join(ROOT, "content", "playlists");
const CONTENT_ARCADE_FILE = join(ROOT, "content", "arcade.json");
const POSTS_OUT_DIR = join(ROOT, "posts");
const PORTFOLIO_OUT_DIR = join(ROOT, "portfolio");
const TOPICS_OUT_DIR = join(ROOT, "topics");
const DATA_OUT_DIR = join(ROOT, "data");

const TOPICS = [
  {
    slug: "ai-productivity",
    category: "AI 与生产力",
    title: "AI 与生产力",
    description: "煎蛋侠w的 AI 与生产力专题，收录工作流、提示词和自动化文章。",
    intro: "关于 AI 工具、工作流、提示词和自动化的文章会收在这里。",
    footerTag: "AI SAVE FILE",
  },
  {
    slug: "reading-notes",
    category: "阅读笔记",
    title: "阅读笔记",
    description: "煎蛋侠w的阅读笔记专题，收录非虚构、方法论和个人成长文章。",
    intro: "非虚构、方法论和个人成长相关的阅读记录会收在这里。",
    footerTag: "READING SAVE FILE",
  },
  {
    slug: "life-log",
    category: "生活记录",
    title: "生活记录",
    description: "煎蛋侠w的生活记录专题，收录城市、旅行和日常灵感文章。",
    intro: "城市、旅行和日常灵感相关的文章会收在这里。",
    footerTag: "LIFE SAVE FILE",
  },
];

const PREFERRED_PORTFOLIO_TAGS = ["建模", "服装", "审美", "设计"];

function shortHash(filePath) {
  const buf = readFileSync(filePath);
  return createHash("sha256").update(buf).digest("hex").slice(0, 8);
}

function hashFilesAndDir(paths) {
  const hash = createHash("sha256");
  const walk = (target) => {
    if (!existsSync(target)) return;
    const entries = readdirSync(target, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    for (const entry of entries) {
      const full = join(target, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        hash.update(entry.name);
        hash.update(readFileSync(full));
      }
    }
  };
  for (const p of paths) {
    if (!existsSync(p)) continue;
    if (extname(p)) {
      hash.update(basename(p));
      hash.update(readFileSync(p));
    } else {
      walk(p);
    }
  }
  return hash.digest("hex").slice(0, 8);
}

function escapeHtml(text = "") {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function normalizeAssetPath(raw = "") {
  const value = String(raw || "").trim();
  if (!value) return "";
  if (/^(https?:|mailto:|tel:|data:|#)/i.test(value)) return value;
  return value.replace(/^(\.\.\/|\.\/|\/)+/, "");
}

function unquote(value) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed
      .slice(1, -1)
      .replace(/\\"/g, '"')
      .replace(/\\'/g, "'")
      .replace(/\\n/g, "\n")
      .replace(/\\\\/g, "\\");
  }
  return trimmed;
}

function parseScalar(raw) {
  const value = raw.trim();
  if (!value || value === "null" || value === "~") return "";
  if (value === "true") return true;
  if (value === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  if (value.startsWith("[") && value.endsWith("]")) {
    const inner = value.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(",").map((item) => unquote(item)).filter(Boolean);
  }
  return unquote(value);
}

function parseFrontmatter(source) {
  const normalized = source.replace(/\r\n/g, "\n");
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(normalized);
  if (!match) {
    return { data: {}, body: normalized.trim() };
  }

  const [, rawMeta, body] = match;
  const data = {};
  const lines = rawMeta.split("\n");

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith("#")) continue;

    const keyMatch = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!keyMatch) continue;

    const key = keyMatch[1];
    const rest = keyMatch[2].trim();

    if (rest === "|" || rest === ">") {
      const blockLines = [];
      while (i + 1 < lines.length && (/^\s+/.test(lines[i + 1]) || lines[i + 1].trim() === "")) {
        i += 1;
        blockLines.push(lines[i].replace(/^\s{2}/, ""));
      }
      data[key] = rest === ">"
        ? blockLines.join(" ").replace(/\s+/g, " ").trim()
        : blockLines.join("\n").trim();
      continue;
    }

    if (rest === "") {
      const items = [];
      while (i + 1 < lines.length) {
        const nextLine = lines[i + 1];
        const listMatch = /^\s*-\s+(.*)$/.exec(nextLine);
        if (listMatch) {
          i += 1;
          items.push(parseScalar(listMatch[1]));
        } else if (!nextLine.trim()) {
          i += 1;
        } else {
          break;
        }
      }
      data[key] = items.length ? items : "";
      continue;
    }

    data[key] = parseScalar(rest);
  }

  return { data, body: body.trim() };
}

function renderInlineMarkdown(text) {
  const codeSpans = [];
  let output = text.replace(/`([^`]+)`/g, (_match, code) => {
    const token = `\u0000CODE${codeSpans.length}\u0000`;
    codeSpans.push(`<code>${escapeHtml(code)}</code>`);
    return token;
  });

  output = escapeHtml(output);

  output = output.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g, (_m, alt, src) => {
    const safeSrc = escapeHtml(normalizeAssetPath(src));
    return `<img src="${safeSrc}" alt="${alt}" loading="lazy" />`;
  });

  output = output.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, href) => {
    const normalizedHref = normalizeAssetPath(href);
    const safeHref = escapeHtml(normalizedHref);
    const external = /^https?:\/\//i.test(normalizedHref)
      ? ' target="_blank" rel="noopener noreferrer"'
      : "";
    return `<a href="${safeHref}"${external}>${label}</a>`;
  });

  output = output
    .replace(/\*\*\*([^*]+)\*\*\*/g, "<strong><em>$1</em></strong>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
    .replace(/~~([^~]+)~~/g, "<del>$1</del>");

  output = output.replace(/\u0000CODE(\d+)\u0000/g, (_m, idx) => codeSpans[Number(idx)]);
  return output;
}

function renderMarkdown(markdown) {
  if (!markdown) return "";

  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      const langAttr = lang ? ` class="language-${escapeHtml(lang)}"` : "";
      blocks.push(`<pre><code${langAttr}>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = Math.min(6, Math.max(2, headingMatch[1].length));
      blocks.push(`<h${level}>${renderInlineMarkdown(headingMatch[2].trim())}</h${level}>`);
      i += 1;
      continue;
    }

    if (/^([-*_])\1{2,}$/.test(trimmed)) {
      blocks.push("<hr />");
      i += 1;
      continue;
    }

    const standaloneImgMatch = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)$/.exec(trimmed);
    if (standaloneImgMatch) {
      const alt = escapeHtml(standaloneImgMatch[1].trim());
      const src = escapeHtml(normalizeAssetPath(standaloneImgMatch[2]));
      const caption = standaloneImgMatch[3]
        ? escapeHtml(standaloneImgMatch[3].trim())
        : alt;
      blocks.push(
        `<figure class="article-figure"><img src="${src}" alt="${alt}" loading="lazy" />${
          caption ? `<figcaption>${caption}</figcaption>` : ""
        }</figure>`
      );
      i += 1;
      continue;
    }

    if (trimmed.startsWith(">")) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push(`<blockquote><p>${quoteLines.map(renderInlineMarkdown).join("<br />")}</p></blockquote>`);
      continue;
    }

    if (/^[-*+]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(`<li>${renderInlineMarkdown(lines[i].trim().replace(/^[-*+]\s+/, ""))}</li>`);
        i += 1;
      }
      blocks.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(`<li>${renderInlineMarkdown(lines[i].trim().replace(/^\d+\.\s+/, ""))}</li>`);
        i += 1;
      }
      blocks.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith("```") &&
      !/^#{1,6}\s+/.test(lines[i].trim()) &&
      !/^([-*_])\1{2,}$/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith(">") &&
      !/^[-*+]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    blocks.push(`<p>${paraLines.map(renderInlineMarkdown).join("<br />")}</p>`);
  }

  return blocks.join("\n          ");
}

function plainTextExcerpt(markdown, maxLen = 84) {
  const cleaned = markdown
    .replace(/```[\s\S]*?```/g, "")
    .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_`~>#-]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen)}...` : cleaned;
}

function normalizeDate(rawDate, fallbackStem = "") {
  const str = String(rawDate || "").trim();
  let match = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/.exec(str);
  if (!match && fallbackStem) {
    match = /(?:^|-)(\d{4})(\d{2})(\d{2})(?:-|$)/.exec(fallbackStem);
  }
  if (!match) {
    const now = new Date();
    const y = String(now.getFullYear());
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return {
      datetime: `${y}-${m}-${d}`,
      display: `${y}.${m}.${d}`,
      sortKey: `${y}-${m}-${d}`,
    };
  }
  const y = match[1];
  const m = match[2].padStart(2, "0");
  const d = match[3].padStart(2, "0");
  return {
    datetime: `${y}-${m}-${d}`,
    display: `${y}.${m}.${d}`,
    sortKey: `${y}-${m}-${d}`,
  };
}

function normalizeTags(rawTags) {
  if (Array.isArray(rawTags)) {
    return rawTags.map((t) => String(t).trim()).filter(Boolean);
  }
  if (typeof rawTags === "string" && rawTags.trim()) {
    return rawTags.split(/[,，]/).map((t) => t.trim()).filter(Boolean);
  }
  return [];
}

function sanitizeSlug(rawSlug, fallbackName) {
  const candidate = String(rawSlug || "").trim() || fallbackName;
  return candidate
    .replace(/[\\/?%*:|"<>]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "") || fallbackName;
}

function readCollection(dir) {
  if (!existsSync(dir)) return [];
  const entries = readdirSync(dir)
    .filter((file) => extname(file).toLowerCase() === ".md")
    .sort();

  const usedSlugs = new Set();
  return entries.map((file) => {
    const fullPath = join(dir, file);
    const fileStem = basename(file, extname(file));
    const { data, body } = parseFrontmatter(readFileSync(fullPath, "utf-8"));
    let slug = sanitizeSlug(data.slug, fileStem);
    if (usedSlugs.has(slug)) slug = sanitizeSlug(fileStem, fileStem);
    usedSlugs.add(slug);

    return { file, slug, data, body };
  });
}

function cleanGeneratedHtml(dir, keepFiles = new Set()) {
  mkdirSync(dir, { recursive: true });
  for (const file of readdirSync(dir)) {
    if (extname(file).toLowerCase() === ".html" && !keepFiles.has(file)) {
      unlinkSync(join(dir, file));
    }
  }
}

function renderSiteHeader(currentNav = "") {
  const navItems = [
    { href: "index.html#articles", label: "文章", key: "articles" },
    { href: "portfolio.html", label: "作品集", key: "portfolio" },
    { href: "topics.html", label: "专题", key: "topics" },
    { href: "contact.html", label: "联系", key: "contact" },
  ];

  const links = navItems
    .map(
      (item) =>
        `        <a href="${item.href}"${item.key === currentNav ? ' aria-current="page"' : ""}>${item.label}</a>`
    )
    .join("\n");

  return `    <header class="site-header">
      <a class="brand" href="index.html" aria-label="回到首页">
        <span class="brand-mark">B</span>
        <span>煎蛋侠w</span>
      </a>
      <nav class="site-nav" aria-label="主导航">
${links}
        <button class="theme-toggle" type="button" aria-label="切换到日间主题">
          <img src="assets/icons/theme-star.png" alt="" />
        </button>
      </nav>
    </header>`;
}

function renderPostPage(post, versions) {
  const tagsHtml = post.tags.map((tag) => `<span>#${escapeHtml(tag)}</span>`).join("\n            ");
  const coverHtml = post.cover
    ? `\n        <figure class="article-cover"><img src="${escapeHtml(post.cover)}" alt="${escapeHtml(post.title)}" loading="lazy" /></figure>`
    : "";

  return `<!DOCTYPE html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <base href="../" />
    <title>${escapeHtml(post.title)} | 煎蛋侠w</title>
    <meta name="description" content="${escapeHtml(post.excerpt)}" />
    <link rel="stylesheet" href="styles.css?v=${versions.css}" />
  </head>
  <body class="sub-page article-page">
    <div class="pixel-noise" aria-hidden="true"></div>
${renderSiteHeader()}
    <main>
      <article class="article-shell">
        <header class="article-header">
          <p class="eyebrow">${escapeHtml(post.eyebrow)}</p>
          <h1>${escapeHtml(post.title)}</h1>
          <div class="article-meta">
            <span>${escapeHtml(post.category)}</span>
            <time datetime="${post.datetime}">${post.date}</time>
          </div>
        </header>${coverHtml}
        <div class="article-body">
          ${post.bodyHtml}
          <div class="article-tags">
            ${tagsHtml}
          </div>
          <a class="article-back" href="index.html#articles">返回文章列表 ▸</a>
        </div>
      </article>
    </main>
    <footer class="site-footer">
      <span>© 2026 煎蛋侠w</span>
      <span>ARTICLE SAVE FILE</span>
    </footer>
    <script src="script.js?v=${versions.js}"></script>
  </body>
</html>
`;
}

function renderPortfolioDetailPage(item, versions) {
  const tagsHtml = item.tags.map((tag) => `<span>#${escapeHtml(tag)}</span>`).join("");
  const metaTags = item.tags.join(" · ") || "作品集";
  const coverHtml = item.cover
    ? `\n        <figure class="article-cover"><img src="${escapeHtml(item.cover)}" alt="${escapeHtml(item.title)}" loading="lazy" /></figure>`
    : "";

  return `<!DOCTYPE html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <base href="../" />
    <title>${escapeHtml(item.title)} | 作品集</title>
    <meta name="description" content="${escapeHtml(item.summary)}" />
    <link rel="stylesheet" href="styles.css?v=${versions.css}" />
  </head>
  <body class="sub-page portfolio-detail-page">
    <div class="pixel-noise" aria-hidden="true"></div>
${renderSiteHeader("portfolio")}
    <main>
      <article class="article-shell portfolio-detail-shell">
        <header class="article-header">
          <p class="eyebrow">${escapeHtml(item.eyebrow)}</p>
          <h1>${escapeHtml(item.title)}</h1>
          <div class="article-meta">
            <span>${escapeHtml(metaTags)}</span>
            <time datetime="${item.datetime}">${item.date}</time>
          </div>
        </header>${coverHtml}
        <div class="article-body">
          ${item.bodyHtml}
        </div>
        <div class="article-tags">${tagsHtml}</div>
        <a class="article-back" href="portfolio.html">返回作品集 ▸</a>
      </article>
    </main>
    <footer class="site-footer">
      <span>© 2026 煎蛋侠w</span>
      <span>PORTFOLIO SAVE FILE</span>
    </footer>
    <script src="script.js?v=${versions.js}"></script>
  </body>
</html>
`;
}

function renderPortfolioIndexPage(items, versions) {
  const discoveredTags = new Set();
  for (const item of items) {
    for (const tag of item.tags) discoveredTags.add(tag);
  }
  const orderedTags = [
    ...PREFERRED_PORTFOLIO_TAGS.filter((t) => discoveredTags.has(t)),
    ...[...discoveredTags].filter((t) => !PREFERRED_PORTFOLIO_TAGS.includes(t)),
  ];

  const filterButtons = [
    '          <button class="portfolio-filter is-active" type="button" data-portfolio-filter="all" aria-pressed="true">全部</button>',
    ...orderedTags.map(
      (tag) =>
        `          <button class="portfolio-filter" type="button" data-portfolio-filter="${escapeHtml(tag)}" aria-pressed="false">${escapeHtml(tag)}</button>`
    ),
  ].join("\n");

  const cardsHtml = items
    .map((item, index) => {
      const numberLabel = String(index + 1).padStart(2, "0");
      const tagsAttr = escapeHtml(item.tags.join(","));
      const tagsSpans = item.tags.map((tag) => `<span>#${escapeHtml(tag)}</span>`).join("");
      const coverHtml = item.cover
        ? `\n          <div class="portfolio-cover"><img src="${escapeHtml(item.cover)}" alt="${escapeHtml(item.title)}" loading="lazy" /></div>`
        : "";
      return `        <article class="portfolio-card" data-portfolio-tags="${tagsAttr}">${coverHtml}
          <p class="eyebrow">PROJECT ${numberLabel}</p>
          <h2>${escapeHtml(item.title)}</h2>
          <p>${escapeHtml(item.summary)}</p>
          <div class="post-tags">${tagsSpans}</div>
          <a href="${escapeHtml(item.url)}">查看作品 ▸</a>
        </article>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>作品集 | 煎蛋侠w</title>
    <meta name="description" content="煎蛋侠w的个人作品集，记录建模、服装、审美与设计实践。" />
    <link rel="stylesheet" href="styles.css?v=${versions.css}" />
  </head>
  <body class="sub-page portfolio-page">
    <div class="pixel-noise" aria-hidden="true"></div>
${renderSiteHeader("portfolio")}

    <main>
      <section class="contact-hero portfolio-hero">
        <p class="eyebrow">WORKSHOP / PORTFOLIO</p>
        <h1>作品集</h1>
        <p class="hero-text">这里放服装数字化、三维建模、视觉审美和网页设计实践。</p>
      </section>

      <section class="portfolio-toolbar" aria-label="作品集标签筛选">
        <p class="eyebrow">FILTER BY TAG</p>
        <div class="portfolio-filters" role="group" aria-label="作品集标签">
${filterButtons}
        </div>
      </section>

      <section class="portfolio-grid" id="portfolioGrid" aria-label="作品集项目">
${cardsHtml}
      </section>
    </main>

    <footer class="site-footer">
      <span>© 2026 煎蛋侠w</span>
      <span>PORTFOLIO SAVE FILE</span>
    </footer>

    <script src="script.js?v=${versions.js}"></script>
  </body>
</html>
`;
}

function renderTopicPage(topic, topicPosts, versions) {
  const cardsHtml = topicPosts.length
    ? topicPosts
        .map((post) => {
          const tagsHtml = post.tags
            .map((tag) => `            <span>#${escapeHtml(tag)}</span>`)
            .join("\n");
          return `        <article class="post-card">
          <div class="post-meta">
            <span>${escapeHtml(post.category)}</span>
            <time datetime="${post.datetime}">${post.date}</time>
          </div>
          <h3>${escapeHtml(post.title)}</h3>
          <p>${escapeHtml(post.excerpt)}</p>
          <div class="post-tags">
${tagsHtml}
          </div>
          <a href="${escapeHtml(post.url)}" aria-label="阅读：${escapeHtml(post.title)}">继续阅读 ▸</a>
        </article>`;
        })
        .join("\n")
    : `        <p class="empty-state">这个专题暂时还没有文章。</p>`;

  return `<!DOCTYPE html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <base href="../" />
    <title>${escapeHtml(topic.title)} | 煎蛋侠w</title>
    <meta name="description" content="${escapeHtml(topic.description)}" />
    <link rel="stylesheet" href="styles.css?v=${versions.css}" />
  </head>
  <body class="sub-page topic-detail-page">
    <div class="pixel-noise" aria-hidden="true"></div>
${renderSiteHeader("topics")}

    <main>
      <section class="contact-hero">
        <p class="eyebrow">TOPIC SAVE FILE</p>
        <h1>${escapeHtml(topic.title)}</h1>
        <p class="hero-text">${escapeHtml(topic.intro)}</p>
      </section>

      <section class="article-grid topic-article-grid" aria-label="${escapeHtml(topic.title)}文章">
${cardsHtml}
      </section>
    </main>

    <footer class="site-footer">
      <span>© 2026 煎蛋侠w</span>
      <span>${escapeHtml(topic.footerTag)}</span>
    </footer>

    <script src="script.js?v=${versions.js}"></script>
  </body>
</html>
`;
}

function collectJsonFiles(dir, prefix = "") {
  if (!existsSync(dir)) return [];
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectJsonFiles(full, rel));
    } else if (entry.isFile() && extname(entry.name).toLowerCase() === ".json") {
      results.push({ rel, full });
    }
  }
  return results.sort((a, b) => a.rel.localeCompare(b.rel));
}

function readPlaylists(dir) {
  const files = collectJsonFiles(dir);
  const allPlaylists = [];

  for (const { rel, full } of files) {
    try {
      const parsed = JSON.parse(readFileSync(full, "utf-8").replace(/^\uFEFF/, ""));
      const title = String(parsed?.title || basename(rel, ".json")).trim();
      const enabled = parsed?.enabled !== false;
      const rawOrder = parsed?.order;
      const parsedOrder =
        rawOrder !== undefined && rawOrder !== null && rawOrder !== "" && Number.isFinite(Number(rawOrder))
          ? Number(rawOrder)
          : 999;
      const rawTracks = Array.isArray(parsed?.tracks) ? parsed.tracks : [];
      const tracks = rawTracks
        .map((item) => {
          const src = normalizeAssetPath(item?.src || "");
          if (!src) return null;
          const fallbackName = basename(src, extname(src));
          const name = String(item?.name || "").trim() || fallbackName;
          return { name, src, playlist: title };
        })
        .filter(Boolean);

      allPlaylists.push({ rel, title, enabled, order: parsedOrder, tracks });
    } catch (error) {
      console.warn(`[build] Failed to parse playlist ${rel}: ${error.message}`);
    }
  }

  allPlaylists.sort((a, b) => a.order - b.order || a.rel.localeCompare(b.rel));
  const activePlaylists = allPlaylists.filter((item) => item.enabled);
  const tracks = activePlaylists.flatMap((item) => item.tracks);

  return {
    totalCount: allPlaylists.length,
    activePlaylists: activePlaylists.map(({ title, tracks: list }) => ({
      title,
      count: list.length,
    })),
    tracks,
  };
}

function readArcadeConfig() {
  const defaults = {
    shopName: "煎蛋侠像素游戏厅",
    bossName: "煎蛋侠w",
    welcome: "欢迎光临！这四台老机子刚擦过屏幕，随便投币玩，全场免费！",
    maxNpcs: 5,
    bossQuotes: ["挑台喜欢的机子坐下打两局吧，最高分会自动存在你本地。"],
    npcLines: ["哇，原来博客下面还藏着一家像素游戏厅！"],
  };

  if (!existsSync(CONTENT_ARCADE_FILE)) return defaults;
  try {
    const parsed = JSON.parse(readFileSync(CONTENT_ARCADE_FILE, "utf-8").replace(/^\uFEFF/, ""));
    const cleanList = (val, fallback) =>
      Array.isArray(val) && val.map((s) => String(s || "").trim()).filter(Boolean).length
        ? val.map((s) => String(s || "").trim()).filter(Boolean)
        : fallback;
    const rawMax = Number(parsed?.maxNpcs);
    return {
      shopName: String(parsed?.shopName || defaults.shopName).trim() || defaults.shopName,
      bossName: String(parsed?.bossName || defaults.bossName).trim() || defaults.bossName,
      welcome: String(parsed?.welcome || defaults.welcome).trim() || defaults.welcome,
      maxNpcs: Number.isFinite(rawMax) ? Math.max(1, Math.min(8, Math.round(rawMax))) : defaults.maxNpcs,
      bossQuotes: cleanList(parsed?.bossQuotes, defaults.bossQuotes),
      npcLines: cleanList(parsed?.npcLines, defaults.npcLines),
    };
  } catch (error) {
    console.warn(`[build] Failed to parse content/arcade.json: ${error.message}`);
    return defaults;
  }
}

function updateStaticShellFile(filePath, versions, extraTransform) {
  if (!existsSync(filePath)) return;
  let content = readFileSync(filePath, "utf-8");
  content = content
    .replace(/styles\.css(?:\?v=[^"]+)?/g, `styles.css?v=${versions.css}`)
    .replace(/script\.js(?:\?v=[^"]+)?/g, `script.js?v=${versions.js}`);
  if (extraTransform) {
    content = extraTransform(content);
  }
  writeFileSync(filePath, content, "utf-8");
}

function build() {
  const versions = {
    css: shortHash(join(ROOT, "styles.css")),
    js: hashFilesAndDir([join(ROOT, "script.js"), join(ROOT, "arcade")]),
  };

  const rawPosts = readCollection(CONTENT_POSTS_DIR);
  const posts = rawPosts
    .filter((entry) => entry.data.draft !== true)
    .map((entry) => {
      const dateInfo = normalizeDate(entry.data.date, entry.slug);
      const title = String(entry.data.title || entry.slug).trim();
      const excerpt = String(entry.data.excerpt || "").trim() || plainTextExcerpt(entry.body);
      return {
        slug: entry.slug,
        title,
        category: String(entry.data.category || "未分类").trim(),
        eyebrow: String(entry.data.eyebrow || "ARTICLE NOTE").trim(),
        date: dateInfo.display,
        datetime: dateInfo.datetime,
        sortKey: dateInfo.sortKey,
        excerpt,
        cover: normalizeAssetPath(entry.data.cover || ""),
        tags: normalizeTags(entry.data.tags),
        url: `posts/${entry.slug}.html`,
        bodyHtml: renderMarkdown(entry.body),
      };
    })
    .sort((a, b) => b.sortKey.localeCompare(a.sortKey) || a.slug.localeCompare(b.slug));

  const rawPortfolio = readCollection(CONTENT_PORTFOLIO_DIR);
  const portfolioItems = rawPortfolio
    .filter((entry) => entry.data.draft !== true)
    .map((entry) => {
      const dateInfo = normalizeDate(entry.data.date, entry.slug);
      const title = String(entry.data.title || entry.slug).trim();
      const summary = String(entry.data.summary || "").trim() || plainTextExcerpt(entry.body);
      const orderNum = typeof entry.data.order === "number" ? entry.data.order : 999;
      return {
        slug: entry.slug,
        title,
        eyebrow: String(entry.data.eyebrow || "PORTFOLIO PROJECT").trim(),
        date: dateInfo.display,
        datetime: dateInfo.datetime,
        sortKey: dateInfo.sortKey,
        order: orderNum,
        summary,
        cover: normalizeAssetPath(entry.data.cover || ""),
        tags: normalizeTags(entry.data.tags),
        url: `portfolio/${entry.slug}.html`,
        bodyHtml: renderMarkdown(entry.body),
      };
    })
    .sort(
      (a, b) =>
        a.order - b.order ||
        b.sortKey.localeCompare(a.sortKey) ||
        a.slug.localeCompare(b.slug)
    );

  // 1. 生成文章详情页
  cleanGeneratedHtml(POSTS_OUT_DIR, new Set(["index.html"]));
  for (const post of posts) {
    writeFileSync(join(POSTS_OUT_DIR, `${post.slug}.html`), renderPostPage(post, versions), "utf-8");
  }

  // 2. 生成 data/posts.json 供首页动态搜索与跑马灯使用
  mkdirSync(DATA_OUT_DIR, { recursive: true });
  const postsIndex = posts.map(({ title, category, date, datetime, excerpt, tags, url, cover }) => ({
    title,
    category,
    date,
    datetime,
    excerpt,
    tags,
    url,
    ...(cover ? { cover } : {}),
  }));
  writeFileSync(join(DATA_OUT_DIR, "posts.json"), `${JSON.stringify(postsIndex, null, 2)}\n`, "utf-8");

  // 3. 生成作品详情页与作品集列表页
  cleanGeneratedHtml(PORTFOLIO_OUT_DIR);
  for (const item of portfolioItems) {
    writeFileSync(
      join(PORTFOLIO_OUT_DIR, `${item.slug}.html`),
      renderPortfolioDetailPage(item, versions),
      "utf-8"
    );
  }
  writeFileSync(join(ROOT, "portfolio.html"), renderPortfolioIndexPage(portfolioItems, versions), "utf-8");

  // 4. 生成各专题页
  mkdirSync(TOPICS_OUT_DIR, { recursive: true });
  for (const topic of TOPICS) {
    const topicPosts = posts.filter((post) => post.category === topic.category);
    writeFileSync(
      join(TOPICS_OUT_DIR, `${topic.slug}.html`),
      renderTopicPage(topic, topicPosts, versions),
      "utf-8"
    );
  }

  // 5. 汇总已开启的背景音乐歌单并生成 data/tracks.json
  const playlistData = readPlaylists(CONTENT_PLAYLISTS_DIR);
  writeFileSync(
    join(DATA_OUT_DIR, "tracks.json"),
    `${JSON.stringify(
      {
        playlists: playlistData.activePlaylists,
        tracks: playlistData.tracks,
      },
      null,
      2
    )}\n`,
    "utf-8"
  );

  // 5.5 同步像素游戏厅后台配置到 data/arcade.json
  const arcadeConfig = readArcadeConfig();
  writeFileSync(
    join(DATA_OUT_DIR, "arcade.json"),
    `${JSON.stringify(arcadeConfig, null, 2)}\n`,
    "utf-8"
  );

  // 6. 同步静态外壳页面的资源版本、首页文章计数与首首歌名
  const countText = String(posts.length).padStart(2, "0");
  const firstTrackName = escapeHtml(playlistData.tracks[0]?.name || "暂无歌曲");
  updateStaticShellFile(join(ROOT, "index.html"), versions, (html) =>
    html
      .replace(/(<dd id="articleCount">)[^<]*(<\/dd>)/, `$1${countText}$2`)
      .replace(/(<strong id="trackName">)[^<]*(<\/strong>)/, `$1${firstTrackName}$2`)
  );
  updateStaticShellFile(join(ROOT, "topics.html"), versions);
  updateStaticShellFile(join(ROOT, "contact.html"), versions);

  console.log(
    `[build] Built ${posts.length} posts, ${portfolioItems.length} portfolio projects, ${TOPICS.length} topic pages, ${playlistData.activePlaylists.length}/${playlistData.totalCount} active playlists (${playlistData.tracks.length} tracks) (css:${versions.css}, js:${versions.js}).`
  );
}

build();

let posts = [];
let postsPromise = null;
let tracks = [];
let tracksPromise = null;

const SITE_ROOT = new URL(".", document.currentScript?.src || document.baseURI).href;
const mobileBackgroundQuery = window.matchMedia("(max-width: 900px)");
const themeVideos = {
  desktop: {
    dark: "assets/backgrounds/night-pixel-bg.mp4",
    light: "assets/backgrounds/day-pixel-bg.mp4",
  },
  mobile: {
    dark: "assets/backgrounds/night-pixel-bg-mobile.mp4",
    light: "assets/backgrounds/day-pixel-bg-mobile.mp4",
  },
};

const themeToggle = document.querySelector(".theme-toggle");

let playerStatus;
let trackName;
let volumeControl;
let toggleButton;
let playerBound = false;
let trackIndex = 0;
let isPlaying = false;
let audioElement;
let themeVideoElement;
let videoScheduleId = null;
let videoScheduleUsesIdle = false;
let navigationToken = 0;

function normalizeAssetPath(raw = "") {
  const value = String(raw || "").trim();
  if (!value) return "";
  if (/^(https?:|mailto:|tel:|data:|#)/i.test(value)) return value;
  return value.replace(/^(\.\.\/|\.\/|\/)+/, "");
}

function assetUrl(relativePath) {
  return new URL(normalizeAssetPath(relativePath), SITE_ROOT).href;
}

function getCurrentTheme() {
  return document.body.classList.contains("light-theme") ? "light" : "dark";
}

function resolveElementUrls(root, base = SITE_ROOT) {
  if (!root) return;

  root.querySelectorAll("a[href]").forEach((link) => {
    const rawHref = link.getAttribute("href");
    if (rawHref && !rawHref.startsWith("#")) {
      link.href = new URL(rawHref, base).href;
    }
  });

  root.querySelectorAll("img[src]").forEach((img) => {
    const rawSrc = img.getAttribute("src");
    if (rawSrc) {
      img.src = new URL(rawSrc, base).href;
    }
  });
}

function applyTheme(theme) {
  const isLight = theme === "light";
  document.body.classList.toggle("light-theme", isLight);
  scheduleThemeVideo(isLight ? "light" : "dark");

  if (!themeToggle) return;

  const icon = themeToggle.querySelector("img");
  if (icon) {
    icon.src = assetUrl(isLight ? "assets/icons/theme-moon.png" : "assets/icons/theme-star.png");
  }
  themeToggle.setAttribute("aria-label", `切换到${isLight ? "夜间" : "日间"}主题`);
}

function getThemeVideoSrc(theme) {
  const size = mobileBackgroundQuery.matches ? "mobile" : "desktop";
  return assetUrl(themeVideos[size][theme]);
}

function ensureThemeVideo() {
  if (themeVideoElement) return themeVideoElement;

  themeVideoElement = document.createElement("video");
  themeVideoElement.className = "theme-video-bg";
  themeVideoElement.autoplay = true;
  themeVideoElement.loop = true;
  themeVideoElement.muted = true;
  themeVideoElement.playsInline = true;
  themeVideoElement.setAttribute("aria-hidden", "true");
  themeVideoElement.setAttribute("preload", "metadata");
  document.body.prepend(themeVideoElement);

  return themeVideoElement;
}

function syncThemeVideoPlayback() {
  if (!themeVideoElement) return;

  if (document.hidden) {
    themeVideoElement.pause();
  } else {
    themeVideoElement.play().catch(() => {});
  }
}

function updateThemeVideo(theme) {
  const video = ensureThemeVideo();
  const src = getThemeVideoSrc(theme);
  if (video.src !== src) {
    video.src = src;
    video.load();
  }
  syncThemeVideoPlayback();
}

function scheduleThemeVideo(theme) {
  if (videoScheduleId !== null) {
    if (videoScheduleUsesIdle && "cancelIdleCallback" in window) {
      window.cancelIdleCallback(videoScheduleId);
    } else {
      window.clearTimeout(videoScheduleId);
    }
    videoScheduleId = null;
  }

  const loadVideo = () => {
    videoScheduleId = null;
    updateThemeVideo(getCurrentTheme() || theme);
  };

  if ("requestIdleCallback" in window) {
    videoScheduleUsesIdle = true;
    videoScheduleId = window.requestIdleCallback(loadVideo, { timeout: 800 });
  } else {
    videoScheduleUsesIdle = false;
    videoScheduleId = window.setTimeout(loadVideo, 120);
  }
}

function renderPosts(query = "", elements = {}) {
  const articleGrid = elements.articleGrid || document.querySelector("#articleGrid");
  const articleCount = elements.articleCount || document.querySelector("#articleCount");
  const resultCount = elements.resultCount || document.querySelector("#resultCount");
  const emptyState = elements.emptyState || document.querySelector("#emptyState");
  if (!articleGrid || !articleCount || !resultCount || !emptyState) return;

  const normalizedQuery = query.trim().toLowerCase();
  const filteredPosts = normalizedQuery
    ? posts.filter((post) =>
        [post.title, post.category, post.excerpt, ...post.tags]
          .join(" ")
          .toLowerCase()
          .includes(normalizedQuery)
      )
    : posts;

  articleGrid.innerHTML = filteredPosts
    .map(
      (post) => `
        <article class="post-card">
          <div class="post-meta">
            <span>${post.category}</span>
            <time datetime="${post.datetime}">${post.date}</time>
          </div>
          <h3>${post.title}</h3>
          <p>${post.excerpt}</p>
          <div class="post-tags">
            ${post.tags.map((tag) => `<span>#${tag}</span>`).join("")}
          </div>
          <a href="${assetUrl(post.url)}" aria-label="阅读：${post.title}">继续阅读 ▸</a>
        </article>
      `
    )
    .join("");

  articleCount.textContent = String(posts.length).padStart(2, "0");
  resultCount.textContent = normalizedQuery
    ? `找到 ${filteredPosts.length} / ${posts.length} 篇文章`
    : `共 ${posts.length} 篇文章`;
  emptyState.hidden = filteredPosts.length > 0;
}

function renderLatestPostsMarquee() {
  const latestPostsMarquee = document.querySelector("#latestPostsMarquee");
  if (!latestPostsMarquee) return;

  const marqueeItems = posts
    .slice(0, 5)
    .map(
      (post) => `
        <a class="marquee-item" href="${assetUrl(post.url)}" aria-label="阅读：${post.title}">
          <span class="marquee-category">${post.category}</span>
          <span class="marquee-title">${post.title}</span>
          <time class="marquee-date" datetime="${post.datetime}">${post.date}</time>
        </a>
      `
    )
    .join("");

  latestPostsMarquee.innerHTML = marqueeItems + marqueeItems;
}

function syncTrackDisplay() {
  if (!trackName) return;
  if (!tracks.length) {
    trackName.textContent = "暂无歌曲";
    trackName.removeAttribute("title");
    if (playerStatus && !isPlaying) playerStatus.textContent = "EMPTY";
    return;
  }
  const current = tracks[trackIndex];
  trackName.textContent = current.name;
  trackName.title = current.playlist ? `${current.playlist} · ${current.name}` : current.name;
  if (playerStatus && playerStatus.textContent === "EMPTY") {
    playerStatus.textContent = "READY";
  }
}

function loadTracksData() {
  if (tracksPromise) return tracksPromise;

  tracksPromise = fetch(assetUrl("data/tracks.json"), { cache: "no-cache" })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      const rawList = Array.isArray(data) ? data : Array.isArray(data?.tracks) ? data.tracks : [];
      tracks = rawList
        .map((item) => {
          const src = normalizeAssetPath(item?.src);
          if (!src) return null;
          const fallbackName = src.split("/").pop().replace(/\.[^.]+$/, "");
          const name = String(item?.name || "").trim() || fallbackName;
          const playlist = String(item?.playlist || "").trim();
          return { name, src, playlist };
        })
        .filter(Boolean);

      if (trackIndex >= tracks.length) trackIndex = 0;
      syncTrackDisplay();
      return tracks;
    })
    .catch(() => {
      tracksPromise = null;
      return tracks;
    });

  return tracksPromise;
}

function ensureAudio() {
  if (!volumeControl || !tracks.length) return null;
  if (audioElement) return audioElement;

  audioElement = new Audio(assetUrl(tracks[trackIndex].src));
  audioElement.preload = "none";
  audioElement.volume = Number(volumeControl.value) / 100;
  audioElement.addEventListener("ended", () => changeTrack(1, true));
  return audioElement;
}

function loadTrack() {
  if (!tracks.length) {
    syncTrackDisplay();
    return;
  }
  const audio = ensureAudio();
  if (!audio) return;

  audio.src = assetUrl(tracks[trackIndex].src);
  audio.load();
  syncTrackDisplay();
}

async function startPlayer() {
  if (!toggleButton || !playerStatus || isPlaying) return;
  if (!tracks.length) await loadTracksData();
  if (!tracks.length || isPlaying) {
    syncTrackDisplay();
    return;
  }
  const audio = ensureAudio();
  if (!audio) return;

  isPlaying = true;
  toggleButton.textContent = "▮▮";
  playerStatus.textContent = "LOADING";

  audio
    .play()
    .then(() => {
      playerStatus.textContent = "PLAYING";
    })
    .catch(() => {
      isPlaying = false;
      toggleButton.textContent = "▶";
      playerStatus.textContent = "READY";
    });
}

function stopPlayer() {
  isPlaying = false;
  if (toggleButton) toggleButton.textContent = "▶";
  if (playerStatus) playerStatus.textContent = "PAUSED";
  if (audioElement) audioElement.pause();
}

async function changeTrack(direction, shouldAutoplay = false) {
  if (!trackName || !playerStatus) return;
  if (!tracks.length) await loadTracksData();
  if (!tracks.length) {
    syncTrackDisplay();
    return;
  }
  const wasPlaying = isPlaying || shouldAutoplay;
  if (audioElement) audioElement.pause();
  isPlaying = false;
  if (toggleButton) toggleButton.textContent = "▶";
  trackIndex = (trackIndex + direction + tracks.length) % tracks.length;
  playerStatus.textContent = "READY";
  loadTrack();

  if (wasPlaying) startPlayer();
}

function bindPlayerControls() {
  if (playerBound) return;
  const player = document.querySelector(".music-player");
  if (!player) return;

  playerStatus = player.querySelector("#playerStatus");
  trackName = player.querySelector("#trackName");
  volumeControl = player.querySelector("#volumeControl");
  toggleButton = player.querySelector("[data-action='toggle']");
  const prevButton = player.querySelector("[data-action='prev']");
  const nextButton = player.querySelector("[data-action='next']");

  if (tracks.length) {
    syncTrackDisplay();
  } else {
    loadTracksData();
  }

  if (toggleButton) {
    toggleButton.addEventListener("click", () => {
      if (isPlaying) {
        stopPlayer();
      } else {
        startPlayer();
      }
    });
  }

  if (prevButton) prevButton.addEventListener("click", () => changeTrack(-1));
  if (nextButton) nextButton.addEventListener("click", () => changeTrack(1));

  if (volumeControl) {
    volumeControl.addEventListener("input", () => {
      if (audioElement) {
        audioElement.volume = Number(volumeControl.value) / 100;
      }
    });
  }

  playerBound = true;
}

function hydratePortfolioFilters() {
  const portfolioGrid = document.querySelector("#portfolioGrid");
  const filterButtons = document.querySelectorAll("[data-portfolio-filter]");
  if (!portfolioGrid || !filterButtons.length) return;

  const cards = portfolioGrid.querySelectorAll("[data-portfolio-tags]");
  filterButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const filter = button.dataset.portfolioFilter;

      filterButtons.forEach((item) => {
        const active = item === button;
        item.classList.toggle("is-active", active);
        item.setAttribute("aria-pressed", String(active));
      });

      cards.forEach((card) => {
        const tags = card.dataset.portfolioTags.split(",");
        card.hidden = filter !== "all" && !tags.includes(filter);
      });
    });
  });
}

function loadPostsData() {
  if (postsPromise) return postsPromise;

  postsPromise = fetch(assetUrl("data/posts.json"), { cache: "no-cache" })
    .then((res) => (res.ok ? res.json() : []))
    .then((data) => {
      posts = Array.isArray(data) ? data : [];
      return posts;
    })
    .catch(() => {
      postsPromise = null;
      return posts;
    });

  return postsPromise;
}

function hydratePage() {
  const searchForm = document.querySelector(".search-box");
  const searchInput = document.querySelector("#postSearch");
  const postElements = {
    articleGrid: document.querySelector("#articleGrid"),
    articleCount: document.querySelector("#articleCount"),
    resultCount: document.querySelector("#resultCount"),
    emptyState: document.querySelector("#emptyState"),
  };

  if (searchForm) {
    searchForm.addEventListener("submit", (event) => event.preventDefault());
  }

  if (searchInput) {
    searchInput.addEventListener("input", (event) => {
      renderPosts(event.target.value, postElements);
    });
  }

  hydratePortfolioFilters();

  if (postElements.articleGrid || document.querySelector("#latestPostsMarquee")) {
    return loadPostsData().then(() => {
      renderLatestPostsMarquee();
      renderPosts(searchInput ? searchInput.value : "", postElements);
    });
  }

  return Promise.resolve();
}

function isSameSitePage(url) {
  if (url.origin !== window.location.origin) return false;
  const path = url.pathname.toLowerCase();
  return path.endsWith("/") || path.endsWith(".html");
}

function normalizeInternalUrl(url) {
  if (url.pathname.endsWith("/posts/index.html")) {
    return new URL(`../index.html${url.hash}`, url);
  }

  if (url.pathname.endsWith("/")) {
    return new URL(`index.html${url.hash}`, url);
  }
  return url;
}

function scrollToArticleListEnd() {
  const maxScroll = Math.max(
    0,
    document.documentElement.scrollHeight - window.innerHeight,
    document.body.scrollHeight - window.innerHeight
  );
  window.scrollTo({ top: maxScroll, behavior: "auto" });
}

function scrollToTargetHash(hash) {
  if (hash === "#articles") {
    requestAnimationFrame(scrollToArticleListEnd);
    return;
  }

  document.querySelector(hash)?.scrollIntoView();
}

function syncNavState(doc, routeBase) {
  const activeDocLink = doc.querySelector(".site-nav a[aria-current='page']");
  const activeTargetPath = activeDocLink
    ? normalizeInternalUrl(new URL(activeDocLink.getAttribute("href"), routeBase)).pathname
    : null;

  document.querySelectorAll(".site-nav a").forEach((link) => {
    const linkPath = normalizeInternalUrl(new URL(link.href)).pathname;
    if (activeTargetPath && linkPath === activeTargetPath) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  });
}

function syncPageShell(doc, routeBase) {
  const isLight = document.body.classList.contains("light-theme");
  document.body.className = doc.body.className;
  if (isLight) document.body.classList.add("light-theme");

  const nextSocialDock = doc.querySelector(".social-dock");
  let currentSocialDock = document.querySelector(".social-dock");
  if (nextSocialDock && !currentSocialDock) {
    currentSocialDock = document.importNode(nextSocialDock, true);
    resolveElementUrls(currentSocialDock, routeBase);
    const noise = document.querySelector(".pixel-noise");
    if (noise) {
      noise.after(currentSocialDock);
    } else {
      document.body.prepend(currentSocialDock);
    }
  }
  if (currentSocialDock) {
    currentSocialDock.hidden = !nextSocialDock;
  }

  const nextPlayer = doc.querySelector(".music-player");
  let currentPlayer = document.querySelector(".music-player");
  if (nextPlayer && !currentPlayer) {
    currentPlayer = document.importNode(nextPlayer, true);
    resolveElementUrls(currentPlayer, routeBase);
    const header = document.querySelector(".site-header");
    if (header) {
      header.after(currentPlayer);
    } else {
      document.body.prepend(currentPlayer);
    }
    bindPlayerControls();
  }
  if (currentPlayer) {
    currentPlayer.hidden = !nextPlayer;
  }

  syncNavState(doc, routeBase);
}

async function visitPage(url, shouldPushState = true) {
  const currentToken = ++navigationToken;
  const targetUrl = normalizeInternalUrl(url);
  const response = await fetch(targetUrl.href);
  if (!response.ok) throw new Error("Page request failed");

  const html = await response.text();
  if (currentToken !== navigationToken) return;

  const doc = new DOMParser().parseFromString(html, "text/html");
  const nextMain = doc.querySelector("main");
  const nextFooter = doc.querySelector(".site-footer");
  const baseEl = doc.querySelector("base");
  const routeBase = baseEl
    ? new URL(baseEl.getAttribute("href"), targetUrl.href).href
    : targetUrl.href;
  const currentMain = document.querySelector("main");
  const currentFooter = document.querySelector(".site-footer");

  if (!nextMain || !currentMain) {
    window.location.href = targetUrl.href;
    return;
  }

  document.title = doc.title;
  syncPageShell(doc, routeBase);
  resolveElementUrls(nextMain, routeBase);
  currentMain.replaceWith(nextMain);
  if (nextFooter && currentFooter) currentFooter.replaceWith(nextFooter);

  await hydratePage();

  if (shouldPushState) {
    history.pushState({ path: targetUrl.href }, "", targetUrl.href);
  }

  if (targetUrl.hash) {
    scrollToTargetHash(targetUrl.hash);
  } else {
    window.scrollTo({ top: 0 });
  }
}

if (themeToggle) {
  themeToggle.addEventListener("click", () => {
    const nextTheme = getCurrentTheme() === "light" ? "dark" : "light";
    localStorage.setItem("blog-theme", nextTheme);
    applyTheme(nextTheme);
  });
}

document.addEventListener("click", (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return;
  }

  const link = event.target.closest("a");
  if (!link || link.target || link.hasAttribute("download")) return;

  const url = new URL(link.href);
  if (!isSameSitePage(url)) return;
  if (
    normalizeInternalUrl(url).pathname === normalizeInternalUrl(new URL(window.location.href)).pathname &&
    url.hash
  ) {
    if (url.hash !== "#articles") return;
    event.preventDefault();
    history.pushState({ path: url.href }, "", url.href);
    scrollToTargetHash(url.hash);
    return;
  }

  event.preventDefault();
  visitPage(url).catch(() => {
    window.location.href = url.href;
  });
});

window.addEventListener("popstate", () => {
  visitPage(new URL(window.location.href), false).catch(() => {
    window.location.reload();
  });
});

mobileBackgroundQuery.addEventListener("change", () => {
  updateThemeVideo(getCurrentTheme());
});

document.addEventListener("visibilitychange", syncThemeVideoPlayback);

resolveElementUrls(document.querySelector(".site-header"));
resolveElementUrls(document.querySelector(".social-dock"));
resolveElementUrls(document.querySelector(".music-player"));
bindPlayerControls();
applyTheme(localStorage.getItem("blog-theme") || "dark");
hydratePage().then(() => {
  if (window.location.hash === "#articles") {
    scrollToTargetHash(window.location.hash);
  }
});

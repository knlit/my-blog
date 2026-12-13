let posts = [];
let postsPromise = null;
let tracks = [];
let tracksPromise = null;

const SCRIPT_URL = new URL(document.currentScript?.src || document.baseURI);
const SITE_ROOT = new URL(".", SCRIPT_URL).href;
const ASSET_VERSION = SCRIPT_URL.searchParams.get("v") || "1";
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
let playerStateText = "READY";
let currentVolume = 0.42;
let playRequestToken = 0;
let isSwitchingTrack = false;
let audioElement;
const musicListeners = new Set();
let themeVideoElement;
let videoScheduleId = null;
let videoScheduleUsesIdle = false;
let navigationToken = 0;
let arcadeInstance = null;
let arcadeCleanup = null;
let arcadeMountToken = 0;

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

function getMusicState() {
  const current = tracks[trackIndex] || null;
  return {
    tracks: tracks.map((item, idx) => ({
      index: idx,
      name: item.name,
      playlist: item.playlist,
    })),
    index: tracks.length ? trackIndex : -1,
    total: tracks.length,
    track: current ? current.name : "",
    playlist: current ? current.playlist : "",
    playing: isPlaying,
    status: tracks.length ? playerStateText : "EMPTY",
    volume: Math.round(currentVolume * 100),
  };
}

function syncTrackDisplay() {
  if (toggleButton) {
    toggleButton.textContent = isPlaying ? "▮▮" : "▶";
  }
  if (!tracks.length) {
    if (trackName) {
      trackName.textContent = "暂无歌曲";
      trackName.removeAttribute("title");
    }
    if (playerStatus && !isPlaying) playerStatus.textContent = "EMPTY";
    return;
  }
  const current = tracks[trackIndex];
  if (trackName) {
    trackName.textContent = current.name;
    trackName.title = current.playlist ? `${current.playlist} · ${current.name}` : current.name;
  }
  if (playerStatus) {
    playerStatus.textContent = playerStateText;
  }
}

function notifyMusicListeners() {
  syncTrackDisplay();
  const snapshot = getMusicState();
  musicListeners.forEach((listener) => {
    try {
      listener(snapshot);
    } catch {
      // ignore listener errors
    }
  });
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
      if (tracks.length && playerStateText === "EMPTY") playerStateText = "READY";
      notifyMusicListeners();
      return tracks;
    })
    .catch(() => {
      tracksPromise = null;
      notifyMusicListeners();
      return tracks;
    });

  return tracksPromise;
}

function ensureAudio() {
  if (audioElement) return audioElement;

  audioElement = new Audio();
  audioElement.preload = "auto";
  audioElement.volume = currentVolume;

  audioElement.addEventListener("playing", () => {
    isPlaying = true;
    playerStateText = "PLAYING";
    notifyMusicListeners();
  });

  audioElement.addEventListener("waiting", () => {
    if (isPlaying && !isSwitchingTrack) {
      playerStateText = "LOADING";
      notifyMusicListeners();
    }
  });

  audioElement.addEventListener("pause", () => {
    if (isSwitchingTrack || audioElement.ended) return;
    isPlaying = false;
    if (playerStateText === "PLAYING" || playerStateText === "LOADING") {
      playerStateText = "PAUSED";
    }
    notifyMusicListeners();
  });

  audioElement.addEventListener("error", () => {
    if (isSwitchingTrack) return;
    isPlaying = false;
    playerStateText = "ERROR";
    notifyMusicListeners();
  });

  audioElement.addEventListener("ended", () => {
    changeTrack(1, true);
  });

  return audioElement;
}

function applyCurrentTrackSource(audio, forceReload = false) {
  const current = tracks[trackIndex];
  if (!audio || !current) return false;
  const targetUrl = assetUrl(current.src);
  if (audio.src !== targetUrl) {
    audio.src = targetUrl;
  } else if (forceReload) {
    try {
      audio.currentTime = 0;
    } catch {
      // ignore before metadata loaded
    }
  }
  return true;
}

function playLoadedTrack(forceReload = false) {
  if (!tracks.length) {
    isPlaying = false;
    playerStateText = "EMPTY";
    notifyMusicListeners();
    return Promise.resolve({ ...getMusicState(), ok: false, error: "EMPTY" });
  }

  const token = ++playRequestToken;
  const audio = ensureAudio();
  isSwitchingTrack = true;
  try {
    audio.volume = currentVolume;
    applyCurrentTrackSource(audio, forceReload);
    isPlaying = true;
    playerStateText = "LOADING";
    notifyMusicListeners();

    const playPromise = audio.play();
    isSwitchingTrack = false;

    if (!playPromise || typeof playPromise.then !== "function") {
      isPlaying = true;
      playerStateText = "PLAYING";
      notifyMusicListeners();
      return Promise.resolve({ ...getMusicState(), ok: true });
    }

    return playPromise
      .then(() => {
        if (token !== playRequestToken) {
          return { ...getMusicState(), ok: true, superseded: true };
        }
        isPlaying = true;
        playerStateText = "PLAYING";
        notifyMusicListeners();
        return { ...getMusicState(), ok: true };
      })
      .catch((error) => {
        if (token !== playRequestToken) {
          return { ...getMusicState(), ok: false, superseded: true };
        }
        isPlaying = false;
        playerStateText = error?.name === "NotAllowedError" ? "READY" : "ERROR";
        notifyMusicListeners();
        return {
          ...getMusicState(),
          ok: false,
          error: error?.name || "PLAY_FAILED",
        };
      });
  } catch (error) {
    isSwitchingTrack = false;
    isPlaying = false;
    playerStateText = "ERROR";
    notifyMusicListeners();
    return Promise.resolve({
      ...getMusicState(),
      ok: false,
      error: error?.name || "PLAY_FAILED",
    });
  }
}

function startPlayer() {
  if (tracks.length) {
    return playLoadedTrack(false);
  }
  return loadTracksData().then(() => playLoadedTrack(false));
}

function stopPlayer() {
  playRequestToken += 1;
  isSwitchingTrack = true;
  if (audioElement) audioElement.pause();
  isSwitchingTrack = false;
  isPlaying = false;
  playerStateText = tracks.length ? "PAUSED" : "EMPTY";
  notifyMusicListeners();
  return { ...getMusicState(), ok: true };
}

function toggleMusic() {
  const activelyPlaying = Boolean(
    isPlaying || (audioElement && !audioElement.paused && !audioElement.ended)
  );
  if (activelyPlaying) {
    return Promise.resolve(stopPlayer());
  }
  return startPlayer();
}

function selectTrack(targetIndex, shouldAutoplay = true) {
  const applySelection = () => {
    if (!tracks.length) {
      isPlaying = false;
      playerStateText = "EMPTY";
      notifyMusicListeners();
      return Promise.resolve({ ...getMusicState(), ok: false, error: "EMPTY" });
    }

    const wasPlaying = Boolean(
      isPlaying || shouldAutoplay || (audioElement && !audioElement.paused && !audioElement.ended)
    );
    const normalizedIdx = ((Number(targetIndex) || 0) % tracks.length + tracks.length) % tracks.length;
    trackIndex = normalizedIdx;

    if (wasPlaying) {
      return playLoadedTrack(true);
    }

    playRequestToken += 1;
    isSwitchingTrack = true;
    if (audioElement) {
      audioElement.pause();
      applyCurrentTrackSource(audioElement, true);
    }
    isSwitchingTrack = false;
    isPlaying = false;
    playerStateText = "READY";
    notifyMusicListeners();
    return Promise.resolve({ ...getMusicState(), ok: true });
  };

  if (tracks.length) {
    return applySelection();
  }
  return loadTracksData().then(applySelection);
}

function changeTrack(direction, shouldAutoplay = false) {
  const step = () => {
    if (!tracks.length) {
      isPlaying = false;
      playerStateText = "EMPTY";
      notifyMusicListeners();
      return Promise.resolve({ ...getMusicState(), ok: false, error: "EMPTY" });
    }
    const nextIdx = (trackIndex + direction + tracks.length) % tracks.length;
    return selectTrack(nextIdx, shouldAutoplay);
  };

  if (tracks.length) {
    return step();
  }
  return loadTracksData().then(step);
}

function setMusicVolume(percent) {
  const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
  currentVolume = clamped / 100;
  if (volumeControl && Number(volumeControl.value) !== clamped) {
    volumeControl.value = String(clamped);
  }
  if (audioElement) {
    audioElement.volume = currentVolume;
  }
  notifyMusicListeners();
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

  if (volumeControl) {
    currentVolume = Math.max(0, Math.min(100, Number(volumeControl.value) || 42)) / 100;
  }

  if (tracks.length) {
    syncTrackDisplay();
  } else {
    loadTracksData();
  }

  if (toggleButton) {
    toggleButton.addEventListener("click", () => {
      toggleMusic();
    });
  }

  if (prevButton) prevButton.addEventListener("click", () => changeTrack(-1));
  if (nextButton) nextButton.addEventListener("click", () => changeTrack(1));

  if (volumeControl) {
    volumeControl.addEventListener("input", () => {
      setMusicVolume(volumeControl.value);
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

function cleanupArcade() {
  arcadeMountToken += 1;
  if (arcadeCleanup) {
    arcadeCleanup();
    arcadeCleanup = null;
  }
  if (arcadeInstance) {
    arcadeInstance.destroy();
    arcadeInstance = null;
  }
  document.body.classList.remove("arcade-drawer-open", "arcade-modal-open", "arcade-pulling");
}

function setupArcadePullReveal() {
  cleanupArcade();
  if (!document.querySelector("#articleGrid")) return;

  const token = arcadeMountToken;
  let drawerOpen = false;
  let loadingHall = false;
  let wheelProgress = 0;
  let wheelDecayTimer = null;
  let closeTimer = null;

  let dragActive = false;
  let dragStartY = 0;
  let dragStartX = 0;
  let dragDistance = 0;
  let dragPointerId = null;

  const pullMeter = document.createElement("div");
  pullMeter.className = "arcade-pull-meter";
  pullMeter.setAttribute("aria-hidden", "true");
  pullMeter.innerHTML = `
    <span class="arcade-pull-label">▲ 继续上拉 · 进入地下像素游戏厅</span>
    <span class="arcade-pull-track"><span class="arcade-pull-fill"></span></span>
  `;
  const pullLabel = pullMeter.querySelector(".arcade-pull-label");
  const pullFill = pullMeter.querySelector(".arcade-pull-fill");

  const drawer = document.createElement("section");
  drawer.className = "arcade-drawer";
  drawer.id = "arcadeDrawer";
  drawer.hidden = true;
  drawer.setAttribute("aria-label", "地下像素游戏厅");
  drawer.innerHTML = `<div class="arcade-drawer-inner"><div class="arcade-mount" id="arcadeMount"></div></div>`;
  const mountEl = drawer.querySelector("#arcadeMount");

  document.body.append(pullMeter, drawer);

  function isAtPageBottom(tolerance = 12) {
    const scrollTop = window.scrollY || document.documentElement.scrollTop;
    const docHeight = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
    return scrollTop + window.innerHeight >= docHeight - tolerance;
  }

  function renderPullMeter(ratio) {
    const clamped = Math.max(0, Math.min(1, ratio));
    if (clamped <= 0.02 || drawerOpen) {
      pullMeter.classList.remove("is-visible", "is-ready");
      pullFill.style.width = "0%";
      return;
    }
    pullMeter.classList.add("is-visible");
    pullMeter.classList.toggle("is-ready", clamped >= 1);
    pullFill.style.width = `${Math.round(clamped * 100)}%`;
    pullLabel.textContent =
      clamped >= 1 ? "★ 松手解锁 · 进入地下像素游戏厅！" : "▲ 继续上拉 · 进入地下像素游戏厅";
  }

  async function ensureArcadeMounted() {
    if (arcadeInstance || loadingHall || token !== arcadeMountToken) return;
    loadingHall = true;
    mountEl.innerHTML = `<p class="arcade-drawer-loading">INSERT COIN · 正在推开地下街机厅大门...</p>`;

    try {
      const modUrl = `${assetUrl("arcade/arcade-hall.js")}?v=${encodeURIComponent(ASSET_VERSION)}`;
      const { mountArcadeHall } = await import(modUrl);
      if (token !== arcadeMountToken || !mountEl.isConnected) return;
      arcadeInstance = await mountArcadeHall(mountEl, {
        assetUrl,
        version: ASSET_VERSION,
        getPosts: () => loadPostsData(),
        onClose: () => closeArcadeDrawer(),
        navigate: (href) => {
          closeArcadeDrawer(true);
          const url = new URL(href, window.location.href);
          visitPage(url).catch(() => {
            window.location.href = url.href;
          });
        },
        getMusicState: () => {
          if (tracks.length) return Promise.resolve(getMusicState());
          return loadTracksData().then(() => getMusicState());
        },
        onMusicChange: (listener) => {
          musicListeners.add(listener);
          return () => musicListeners.delete(listener);
        },
        nextTrack: () => changeTrack(1, true),
        prevTrack: () => changeTrack(-1, true),
        selectTrack: (idx) => selectTrack(idx, true),
        toggleMusic: () => toggleMusic(),
        setMusicVolume: (val) => setMusicVolume(val),
      });
      if (!drawerOpen && arcadeInstance?.pause) {
        arcadeInstance.pause();
      }
    } catch (error) {
      console.error("[arcade] Failed to load hall:", error);
      mountEl.innerHTML = `<p class="arcade-drawer-loading">游戏厅加载失败，请刷新重试。</p>`;
    } finally {
      loadingHall = false;
    }
  }

  function openArcadeDrawer() {
    if (drawerOpen) return;
    drawerOpen = true;
    wheelProgress = 0;
    dragActive = false;
    dragDistance = 0;
    clearTimeout(wheelDecayTimer);
    clearTimeout(closeTimer);
    document.activeElement?.blur?.();
    document.body.classList.remove("arcade-pulling");
    renderPullMeter(0);

    drawer.hidden = false;
    document.body.classList.add("arcade-drawer-open");
    requestAnimationFrame(() => {
      drawer.classList.add("is-open");
    });

    if (arcadeInstance?.resume) {
      arcadeInstance.resume();
    } else {
      ensureArcadeMounted();
    }
  }

  function closeArcadeDrawer(immediate = false) {
    if (!drawerOpen) return;
    drawerOpen = false;
    drawer.classList.remove("is-open");
    document.body.classList.remove("arcade-drawer-open", "arcade-pulling");
    if (arcadeInstance?.pause) arcadeInstance.pause();

    clearTimeout(closeTimer);
    if (immediate) {
      drawer.hidden = true;
    } else {
      closeTimer = setTimeout(() => {
        if (!drawerOpen) drawer.hidden = true;
      }, 320);
    }
  }

  // 手势 1：滚到底部后继续向下滚轮 / 触控板双指上拉
  const WHEEL_THRESHOLD = 300;
  const onWheel = (event) => {
    if (drawerOpen) return;
    if (event.deltaY > 0 && isAtPageBottom(12)) {
      wheelProgress = Math.min(WHEEL_THRESHOLD, wheelProgress + Math.min(110, event.deltaY));
      renderPullMeter(wheelProgress / WHEEL_THRESHOLD);
      clearTimeout(wheelDecayTimer);
      if (wheelProgress >= WHEEL_THRESHOLD) {
        openArcadeDrawer();
      } else {
        wheelDecayTimer = setTimeout(() => {
          wheelProgress = 0;
          renderPullMeter(0);
        }, 900);
      }
    } else if (wheelProgress > 0 && event.deltaY < 0) {
      wheelProgress = Math.max(0, wheelProgress + event.deltaY * 1.4);
      renderPullMeter(wheelProgress / WHEEL_THRESHOLD);
    }
  };

  // 手势 2：在页面底部按住鼠标左键向上拉 / 触屏上拉
  const DRAG_THRESHOLD = 95;
  const isInteractiveElement = (target) =>
    Boolean(
      target?.closest?.(
        "a, button, input, textarea, select, label, .site-header, .music-player, .social-dock, .arcade-drawer"
      )
    );

  const onPointerDown = (event) => {
    if (drawerOpen || event.button > 0) return;
    if (!isAtPageBottom(28) || isInteractiveElement(event.target)) return;
    dragActive = true;
    dragPointerId = event.pointerId;
    dragStartY = event.clientY;
    dragStartX = event.clientX;
    dragDistance = 0;
  };

  const onPointerMove = (event) => {
    if (!dragActive || event.pointerId !== dragPointerId || drawerOpen) return;
    const dy = dragStartY - event.clientY;
    const dx = Math.abs(event.clientX - dragStartX);

    if (dy > 14 && dy > dx * 1.15) {
      dragDistance = dy - 14;
      document.body.classList.add("arcade-pulling");
      window.getSelection?.()?.removeAllRanges?.();
      renderPullMeter(dragDistance / DRAG_THRESHOLD);
      if (dragDistance >= DRAG_THRESHOLD * 1.2) {
        openArcadeDrawer();
      }
    } else if (dy < 0) {
      dragDistance = 0;
      document.body.classList.remove("arcade-pulling");
      renderPullMeter(0);
    }
  };

  const finishDrag = (event) => {
    if (!dragActive || (event && event.pointerId !== dragPointerId)) return;
    const shouldOpen = dragDistance >= DRAG_THRESHOLD;
    dragActive = false;
    dragPointerId = null;
    dragDistance = 0;
    document.body.classList.remove("arcade-pulling");
    if (shouldOpen) {
      openArcadeDrawer();
    } else {
      renderPullMeter(0);
    }
  };

  // 手势 3：移动端触摸上拉兜底
  let touchActive = false;
  let touchStartY = 0;
  let touchPull = 0;
  const onTouchStart = (event) => {
    if (drawerOpen || event.touches.length !== 1) return;
    if (!isAtPageBottom(28) || isInteractiveElement(event.target)) return;
    touchActive = true;
    touchStartY = event.touches[0].clientY;
    touchPull = 0;
  };
  const onTouchMove = (event) => {
    if (!touchActive || drawerOpen || event.touches.length !== 1) return;
    const dy = touchStartY - event.touches[0].clientY;
    if (dy > 14) {
      touchPull = dy - 14;
      renderPullMeter(touchPull / 90);
    }
  };
  const onTouchEnd = () => {
    if (!touchActive) return;
    const shouldOpen = touchPull >= 90;
    touchActive = false;
    touchPull = 0;
    if (shouldOpen) openArcadeDrawer();
    else renderPullMeter(0);
  };

  const onDrawerClick = (event) => {
    if (event.target === drawer) {
      closeArcadeDrawer();
    }
  };

  window.addEventListener("wheel", onWheel, { passive: true });
  window.addEventListener("pointerdown", onPointerDown, { passive: true });
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("pointerup", finishDrag, { passive: true });
  window.addEventListener("pointercancel", finishDrag, { passive: true });
  window.addEventListener("touchstart", onTouchStart, { passive: true });
  window.addEventListener("touchmove", onTouchMove, { passive: true });
  window.addEventListener("touchend", onTouchEnd, { passive: true });
  drawer.addEventListener("click", onDrawerClick);

  arcadeCleanup = () => {
    clearTimeout(wheelDecayTimer);
    clearTimeout(closeTimer);
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("pointerdown", onPointerDown);
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", finishDrag);
    window.removeEventListener("pointercancel", finishDrag);
    window.removeEventListener("touchstart", onTouchStart);
    window.removeEventListener("touchmove", onTouchMove);
    window.removeEventListener("touchend", onTouchEnd);
    drawer.removeEventListener("click", onDrawerClick);
    pullMeter.remove();
    drawer.remove();
  };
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
  setupArcadePullReveal();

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

function scrollToTargetHash(hash) {
  const target = document.querySelector(hash);
  if (!target) return;
  target.scrollIntoView({ behavior: "smooth", block: "start" });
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

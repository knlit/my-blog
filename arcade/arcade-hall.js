// 煎蛋侠像素游戏厅核心引擎：日系 16-bit 像素小店 + NPC 进出门生态 + 老板互动 + 懒加载 4 台经典街机

import { sfx } from "./sfx.js";
import {
  NPC_STYLES,
  PLAYER_STYLE,
  drawArcadeCabinet,
  drawBoss,
  drawCharacter,
  drawCounter,
  drawDecor,
  drawFootDust,
  drawHallBackground,
  drawNightLighting,
  getHallPalette,
  loadArcadeAssets,
  renderBossPortrait,
} from "./sprites.js";

const W = 384;
const H = 216;
const SCALE = 2;
const CW = W * SCALE; // 768
const CH = H * SCALE; // 432
const CELL = 12;
const COLS = W / CELL; // 32
const ROWS = H / CELL; // 18

const DOOR_X = 192;
const DOOR_ENTRY_Y = 186;
const DOOR_OUT_Y = 224;

const COUNTER = { x: 22, y: 102, w: 78, h: 53 };
const BOSS_POS = { x: 60, y: 124 };
const BOSS_INTERACT = { x: 61, y: 168 };

const CABINETS = [
  {
    id: "tetris",
    title: "经典俄罗斯方块",
    short: "方块",
    x: 114,
    y: 44,
    w: 32,
    h: 58,
    bodyColor: "#1f5f78",
    trimColor: "#38a3b8",
    marqueeColor: "#6fffe9",
    interactX: 130,
    interactY: 112,
    watchLines: ["差一行就四连消了！", "长条块快来救命啊", "这个下落节奏太经典了"],
  },
  {
    id: "tank",
    title: "经典坦克大战",
    short: "坦克",
    x: 160,
    y: 44,
    w: 32,
    h: 58,
    bodyColor: "#42593a",
    trimColor: "#759960",
    marqueeColor: "#ff9f43",
    interactX: 176,
    interactY: 112,
    watchLines: ["守住底部荷包蛋基地！", "快打那个闪红光的坦克！", "这红砖墙手感太还原了"],
  },
  {
    id: "pacman",
    title: "经典吃豆人",
    short: "吃豆",
    x: 206,
    y: 44,
    w: 32,
    h: 58,
    bodyColor: "#2b428a",
    trimColor: "#5078e8",
    marqueeColor: "#ffcf56",
    interactX: 222,
    interactY: 112,
    watchLines: ["快吃大力丸反杀幽灵！", "粉色幽灵又在路口堵我", "左右隧道溜鬼太好玩了"],
  },
  {
    id: "breakout",
    title: "经典打砖块",
    short: "砖块",
    x: 252,
    y: 44,
    w: 32,
    h: 58,
    bodyColor: "#a83844",
    trimColor: "#e67367",
    marqueeColor: "#ff786b",
    interactX: 268,
    interactY: 112,
    watchLines: ["多球胶囊一掉直接清屏！", "接住那个加长挡板！", "这声音听着真解压"],
  },
];

const DECORS = [
  { type: "plant", x: 20, y: 58, w: 22, h: 36 },
  { type: "vending", x: 322, y: 46, w: 29, h: 54 },
  { type: "plant", x: 334, y: 154, w: 22, h: 36 },
];

const DEFAULT_CONFIG = {
  shopName: "煎蛋侠像素游戏厅",
  bossName: "煎蛋侠w",
  welcome: "欢迎光临！这四台老机子刚擦过屏幕，随便投币玩，全场免费！",
  maxNpcs: 5,
  bossQuotes: [
    "今天店里放的 8-bit 歌单还合胃口吗？不想听可以让我切一首。",
    "做这个博客就像打街机，隔三差五来给它加个新关卡。",
    "逛累了就挑台机子坐下打两局，最高分会自动存在你本地哦。",
  ],
  npcLines: [
    "哇，原来文章底下还藏着一家游戏厅",
    "这台坦克大战太有童年味了！",
    "老板店里的 8-bit 音乐真上头",
    "今天一定要破一下最高分记录",
  ],
};

function buildWalkGrid() {
  const grid = Array.from({ length: ROWS }, () => Array(COLS).fill(false));
  const blockRect = (x, y, w, h) => {
    const c0 = Math.max(0, Math.floor(x / CELL));
    const c1 = Math.min(COLS - 1, Math.floor((x + w - 1) / CELL));
    const r0 = Math.max(0, Math.floor(y / CELL));
    const r1 = Math.min(ROWS - 1, Math.floor((y + h - 1) / CELL));
    for (let r = r0; r <= r1; r += 1) {
      for (let c = c0; c <= c1; c += 1) grid[r][c] = true;
    }
  };

  // 四周墙体（底部保留大门开口）
  blockRect(0, 0, W, 68);
  blockRect(0, 0, 16, H);
  blockRect(W - 16, 0, 16, H);
  blockRect(0, H - 18, 168, 18);
  blockRect(216, H - 18, W - 216, 18);

  // 老板与吧台区域
  blockRect(16, 102, 86, 54);

  // 4 台街机与装饰物占地
  for (const cab of CABINETS) blockRect(cab.x + 2, cab.y + 24, cab.w - 4, cab.h - 24);
  for (const d of DECORS) blockRect(d.x + 2, d.y + 16, d.w - 4, d.h - 16);

  return grid;
}

function getHighScore(gameId) {
  try {
    return Number(localStorage.getItem(`arcade-hi-${gameId}`)) || 0;
  } catch {
    return 0;
  }
}

function saveHighScore(gameId, score) {
  const prev = getHighScore(gameId);
  if (score > prev) {
    try {
      localStorage.setItem(`arcade-hi-${gameId}`, String(score));
    } catch {
      // ignore
    }
    return score;
  }
  return prev;
}

export async function mountArcadeHall(root, bridge = {}) {
  const assetUrl = bridge.assetUrl || ((p) => p);
  const version = bridge.version || "1";

  let config = { ...DEFAULT_CONFIG };
  try {
    const res = await fetch(assetUrl("data/arcade.json"), { cache: "no-cache" });
    if (res.ok) {
      const loaded = await res.json();
      config = { ...DEFAULT_CONFIG, ...loaded };
    }
  } catch {
    // fallback to defaults
  }

  // 构建游戏厅主体 DOM（弹窗独立挂到 document.body，避免受抽屉 transform 影响定位）
  const closeBtnHtml = bridge.onClose
    ? `<button type="button" class="arcade-mini-btn is-close arcade-hall-close" id="arcadeHallCloseBtn">▼ 返回博客</button>`
    : "";
  const quickButtonsHtml = CABINETS.map(
    (cab) =>
      `<button type="button" class="arcade-quick-btn" data-quick-cab="${cab.id}">${cab.short}</button>`
  ).join("");
  root.innerHTML = `
    <div class="arcade-cabinet-frame" tabindex="0" aria-label="${config.shopName}，点击任意地板移动，或点击后用方向键与 E 键交互">
      <div class="arcade-hall-bar">
        <span class="arcade-hall-sign">${config.shopName}</span>
        <div class="arcade-hall-bar-right">
          <span class="arcade-hall-status" id="arcadeControlStatus">点击地板走动 · 点机台或老板直接互动</span>
          ${closeBtnHtml}
        </div>
      </div>
      <div class="arcade-stage-wrap">
        <canvas class="arcade-canvas" width="${CW}" height="${CH}"></canvas>
        <div class="arcade-hud-layer" aria-hidden="true"></div>
        <button class="arcade-interact-pill" type="button" hidden></button>
      </div>
      <div class="arcade-hall-foot">
        <div class="arcade-quick-bar">
          <span>直达机台：</span>
          ${quickButtonsHtml}
          <button type="button" class="arcade-quick-btn is-boss" data-quick-boss="1">找 ${config.bossName}</button>
        </div>
        <span>点击地板漫步 · WASD/方向键可移动</span>
      </div>
    </div>
  `;

  // 独立挂载街机弹窗与老板对话弹窗到 body，避免祖先 transform/overflow 导致 position:fixed 偏移或裁切
  const modalPortal = document.createElement("div");
  modalPortal.className = "arcade-modal-portal";
  modalPortal.innerHTML = `
    <div class="arcade-modal" id="arcadeGameModal" hidden role="dialog" aria-modal="true" aria-label="像素街机游戏">
      <div class="arcade-machine-shell" tabindex="-1">
        <div class="arcade-machine-head">
          <div class="arcade-machine-title-group">
            <strong id="arcadeGameTitle">ARCADE</strong>
            <span id="arcadeGameMeta">READY</span>
          </div>
          <div class="arcade-scores">
            <span>SCORE <strong id="arcadeScore">00000</strong></span>
            <span>HI <strong id="arcadeHiScore">00000</strong></span>
          </div>
          <div class="arcade-machine-actions">
            <button type="button" class="arcade-mini-btn" data-arcade-cmd="mute" aria-label="开关游戏音效">🔊</button>
            <button type="button" class="arcade-mini-btn" data-arcade-cmd="pause">暂停</button>
            <button type="button" class="arcade-mini-btn" data-arcade-cmd="restart">重开</button>
            <button type="button" class="arcade-mini-btn is-close" data-arcade-cmd="close">退出</button>
          </div>
        </div>
        <div class="arcade-screen-stage">
          <canvas class="arcade-game-canvas"></canvas>
          <p class="arcade-loading-tip" id="arcadeLoadingTip" hidden>INSERT COIN · LOADING...</p>
        </div>
        <p class="arcade-controls-hint" id="arcadeControlsHint"></p>
        <div class="arcade-touch-pad" aria-label="街机虚拟手柄">
          <div class="arcade-dpad">
            <button type="button" class="pad-btn pad-up" data-pad="up" aria-label="上">▲</button>
            <button type="button" class="pad-btn pad-left" data-pad="left" aria-label="左">◀</button>
            <button type="button" class="pad-btn pad-down" data-pad="down" aria-label="下">▼</button>
            <button type="button" class="pad-btn pad-right" data-pad="right" aria-label="右">▶</button>
          </div>
          <div class="arcade-ab-pad">
            <button type="button" class="pad-btn pad-b" data-pad="b">B</button>
            <button type="button" class="pad-btn pad-a" data-pad="a">A</button>
          </div>
        </div>
      </div>
    </div>

    <div class="arcade-modal" id="arcadeBossModal" hidden role="dialog" aria-modal="true" aria-label="与老板对话">
      <div class="arcade-boss-dialog" tabindex="-1">
        <div class="arcade-boss-top">
          <canvas class="arcade-boss-portrait" width="160" height="160"></canvas>
          <div class="arcade-boss-copy">
            <div class="arcade-boss-header">
              <strong>${config.bossName}</strong>
              <span class="arcade-boss-badge">SHOP OWNER</span>
            </div>
            <p class="arcade-boss-text" id="arcadeBossText"></p>
            <p class="arcade-boss-latest" id="arcadeBossLatest" hidden></p>
          </div>
        </div>
        <div class="arcade-boss-jukebox" aria-label="店里点歌台">
          <div class="arcade-jukebox-info">
            <span class="arcade-jukebox-tag" id="arcadeMusicStatus">READY</span>
            <strong class="arcade-jukebox-track" id="arcadeMusicTrack">正在读取店里歌单...</strong>
          </div>
          <div class="arcade-jukebox-controls">
            <button type="button" class="arcade-mini-btn" data-boss-cmd="prev-track" aria-label="上一首" title="上一首">◂◂</button>
            <button type="button" class="arcade-mini-btn is-music-play" data-boss-cmd="toggle-music" id="arcadeMusicToggle" aria-label="播放或暂停">▶</button>
            <button type="button" class="arcade-mini-btn" data-boss-cmd="next-track" aria-label="下一首" title="下一首">▸▸</button>
            <select class="arcade-jukebox-select" id="arcadeMusicSelect" aria-label="选择店里背景音乐"></select>
          </div>
        </div>
        <div class="arcade-boss-actions">
          <button type="button" class="arcade-mini-btn" data-boss-cmd="chat">再聊一句</button>
          <button type="button" class="arcade-mini-btn" data-boss-cmd="random-post">随机推篇文章</button>
          <button type="button" class="arcade-mini-btn" data-boss-cmd="next-track">换首店里音乐</button>
          <button type="button" class="arcade-mini-btn" data-boss-cmd="contact">去联系老板</button>
          <button type="button" class="arcade-mini-btn is-close" data-boss-cmd="close">继续逛店</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(modalPortal);

  const frame = root.querySelector(".arcade-cabinet-frame");
  const statusEl = root.querySelector("#arcadeControlStatus");
  const closeHallBtn = root.querySelector("#arcadeHallCloseBtn");
  const quickBar = root.querySelector(".arcade-quick-bar");
  const canvas = root.querySelector(".arcade-canvas");
  const hudLayer = root.querySelector(".arcade-hud-layer");
  const interactPill = root.querySelector(".arcade-interact-pill");
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;

  const gameModal = modalPortal.querySelector("#arcadeGameModal");
  const machineShell = modalPortal.querySelector(".arcade-machine-shell");
  const gameCanvas = modalPortal.querySelector(".arcade-game-canvas");
  const gameTitleEl = modalPortal.querySelector("#arcadeGameTitle");
  const gameMetaEl = modalPortal.querySelector("#arcadeGameMeta");
  const scoreEl = modalPortal.querySelector("#arcadeScore");
  const hiScoreEl = modalPortal.querySelector("#arcadeHiScore");
  const loadingTipEl = modalPortal.querySelector("#arcadeLoadingTip");
  const controlsHintEl = modalPortal.querySelector("#arcadeControlsHint");
  const muteBtn = modalPortal.querySelector("[data-arcade-cmd='mute']");
  const pauseBtn = modalPortal.querySelector("[data-arcade-cmd='pause']");
  const padABtn = modalPortal.querySelector("[data-pad='a']");
  const padBBtn = modalPortal.querySelector("[data-pad='b']");

  const bossModal = modalPortal.querySelector("#arcadeBossModal");
  const bossDialog = modalPortal.querySelector(".arcade-boss-dialog");
  const bossPortrait = modalPortal.querySelector(".arcade-boss-portrait");
  const bossTextEl = modalPortal.querySelector("#arcadeBossText");
  const bossLatestEl = modalPortal.querySelector("#arcadeBossLatest");
  const musicStatusEl = modalPortal.querySelector("#arcadeMusicStatus");
  const musicTrackEl = modalPortal.querySelector("#arcadeMusicTrack");
  const musicToggleEl = modalPortal.querySelector("#arcadeMusicToggle");
  const musicSelectEl = modalPortal.querySelector("#arcadeMusicSelect");

  const blocked = buildWalkGrid();

  // 懒加载日系 16-bit 像素场景与精灵表（加载完成后自动重绘大厅与立绘）
  const assets = loadArcadeAssets(assetUrl, version, () => {
    if (!destroyed) {
      drawHall(performance.now());
      if (!bossModal.hidden) {
        renderBossPortrait(bossPortrait, document.body.classList.contains("light-theme"), assets);
      }
    }
  });

  function isCellWalkable(c, r, allowDoorOut = false) {
    if (c < 0 || c >= COLS) return false;
    if (allowDoorOut && r >= ROWS - 2 && r <= ROWS + 1 && c >= 14 && c <= 17) return true;
    if (r < 0 || r >= ROWS) return false;
    return !blocked[r][c];
  }

  function isPointWalkable(x, y, allowDoorOut = false) {
    const pad = 4;
    const pts = [
      [x - pad, y - 3],
      [x + pad, y - 3],
      [x - pad, y + 2],
      [x + pad, y + 2],
    ];
    return pts.every(([px, py]) => isCellWalkable(Math.floor(px / CELL), Math.floor(py / CELL), allowDoorOut));
  }

  function findPath(sx, sy, tx, ty, allowDoorOut = false) {
    const sc = Math.max(0, Math.min(COLS - 1, Math.floor(sx / CELL)));
    const sr = Math.max(0, Math.min(ROWS - 1, Math.floor(sy / CELL)));
    let tc = Math.max(0, Math.min(COLS - 1, Math.floor(tx / CELL)));
    let tr = Math.max(0, Math.min(ROWS - 1, Math.floor(ty / CELL)));

    // 若点击目标在障碍内，寻找最近的可走格
    if (!isCellWalkable(tc, tr, allowDoorOut)) {
      let best = null;
      let bestD = Infinity;
      for (let dr = -3; dr <= 3; dr += 1) {
        for (let dc = -3; dc <= 3; dc += 1) {
          const nc = tc + dc;
          const nr = tr + dr;
          if (!isCellWalkable(nc, nr, allowDoorOut)) continue;
          const d = dc * dc + dr * dr;
          if (d < bestD) {
            bestD = d;
            best = [nc, nr];
          }
        }
      }
      if (!best) return [];
      [tc, tr] = best;
    }

    const startKey = `${sc},${sr}`;
    const goalKey = `${tc},${tr}`;
    if (startKey === goalKey) return [{ x: tc * CELL + CELL / 2, y: tr * CELL + CELL / 2 }];

    const queue = [[sc, sr]];
    const cameFrom = new Map([[startKey, null]]);
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];

    while (queue.length) {
      const [c, r] = queue.shift();
      const key = `${c},${r}`;
      if (key === goalKey) break;
      for (const [dc, dr] of dirs) {
        const nc = c + dc;
        const nr = r + dr;
        const nKey = `${nc},${nr}`;
        if (cameFrom.has(nKey) || !isCellWalkable(nc, nr, allowDoorOut)) continue;
        cameFrom.set(nKey, key);
        queue.push([nc, nr]);
      }
    }

    if (!cameFrom.has(goalKey)) return [];
    const path = [];
    let curr = goalKey;
    while (curr && curr !== startKey) {
      const [c, r] = curr.split(",").map(Number);
      path.push({ x: c * CELL + CELL / 2, y: r * CELL + CELL / 2 });
      curr = cameFrom.get(curr);
    }
    return path.reverse();
  }

  // 主角与店内 NPC 状态
  const player = {
    x: DOOR_X,
    y: 162,
    dir: "up",
    walkPhase: 0,
    lastStepBeat: -1,
    moving: false,
    path: [],
    pendingTarget: null,
    movedSteps: 0,
  };

  // 迈步脚底柔和像素尘点池
  const footDust = [];

  function spawnFootDust(entity) {
    if (footDust.length >= 24) footDust.shift();
    const backX = entity.dir === "left" ? 3.5 : entity.dir === "right" ? -3.5 : (Math.random() * 4 - 2);
    const backY = entity.dir === "up" ? 2.5 : entity.dir === "down" ? -1.5 : 0.8;
    footDust.push({
      x: entity.x + backX,
      y: entity.y + backY,
      vx: backX * 2.2,
      vy: -6 - Math.random() * 4,
      life: 0.24,
      maxLife: 0.24,
    });
  }

  function advanceWalkAnim(entity, speed, dt) {
    if (!entity.moving) {
      entity.moving = true;
      // 启步瞬间直接切入第 1 迈步帧，手感零延迟
      entity.walkPhase = 0.05;
      entity.lastStepBeat = -1;
    }
    // 步频与移速精确联动（主角约 8.2 拍/秒，NPC 约 5.2~7.2 拍/秒），彻底告别滑步感
    const rate = Math.max(4.6, Math.min(8.6, speed * 0.078 + 1.8));
    entity.walkPhase += dt * rate;
    const beat = Math.floor(entity.walkPhase);
    if (beat !== entity.lastStepBeat) {
      entity.lastStepBeat = beat;
      if (beat % 2 === 0) spawnFootDust(entity);
    }
  }

  function stopWalkAnim(entity) {
    entity.moving = false;
    entity.walkPhase = 0;
    entity.lastStepBeat = -1;
  }

  let clickRipple = null;
  let hoveredTarget = null;
  let nearbyTarget = null;
  let keyboardActive = false;
  let isVisible = true;
  let drawerPaused = false;
  let destroyed = false;

  const heldKeys = { up: false, down: false, left: false, right: false };

  // 气泡系统（使用高清晰像素字体 HTML 浮层，中文绝不发虚）
  const activeBubbles = new Map(); // id -> { el, x, y, timer }
  let bossBubbleTimer = 2.8;
  let bossBubbleEl = null;

  function showBubble(id, text, x, y, duration = 4.2, isBoss = false) {
    if (!text) return;
    if (!isBoss && activeBubbles.size >= 2 && !activeBubbles.has(id)) return;
    let entry = activeBubbles.get(id);
    if (!entry) {
      const el = document.createElement("div");
      el.className = isBoss ? "arcade-bubble is-boss" : "arcade-bubble";
      hudLayer.appendChild(el);
      entry = { el, x, y, timer: duration, isBoss };
      activeBubbles.set(id, entry);
      if (isBoss) bossBubbleEl = entry;
    }
    entry.el.textContent = text;
    entry.x = x;
    entry.y = y;
    entry.timer = duration;
    positionBubble(entry);
  }

  function positionBubble(entry) {
    const rawPctX = (entry.x / W) * 100;
    const alignLeft = rawPctX < 28;
    const alignRight = rawPctX > 72;
    entry.el.classList.toggle("align-left", alignLeft);
    entry.el.classList.toggle("align-right", alignRight);
    const pctX = alignLeft
      ? Math.max(4, rawPctX)
      : alignRight
        ? Math.min(96, rawPctX)
        : Math.max(12, Math.min(88, rawPctX));
    const pctY = Math.max(12, Math.min(84, ((entry.y - 34) / H) * 100));
    entry.el.style.left = `${pctX}%`;
    entry.el.style.top = `${pctY}%`;
  }

  function removeBubble(id) {
    const entry = activeBubbles.get(id);
    if (!entry) return;
    entry.el.remove();
    activeBubbles.delete(id);
    if (entry === bossBubbleEl) bossBubbleEl = null;
  }

  // NPC 顾客生命周期（从门外走进来 -> 逛店/围观机台/冒泡聊天 -> 推门离开）
  let npcSeq = 0;
  const npcs = [];
  let npcSpawnCooldown = 1.6;

  function randomItem(list) {
    return list[Math.floor(Math.random() * list.length)];
  }

  function pickNpcDestination() {
    const roll = Math.random();
    if (roll < 0.62) {
      const cab = randomItem(CABINETS);
      return {
        x: cab.interactX + (Math.random() * 14 - 7),
        y: cab.interactY + (Math.random() * 10 - 2),
        face: "up",
        cabinet: cab,
      };
    }
    if (roll < 0.8) {
      return {
        x: BOSS_INTERACT.x + (Math.random() * 24 - 12),
        y: BOSS_INTERACT.y + (Math.random() * 12),
        face: "up",
        cabinet: null,
      };
    }
    // 店内随机闲逛点
    for (let tries = 0; tries < 15; tries += 1) {
      const c = 4 + Math.floor(Math.random() * (COLS - 8));
      const r = 8 + Math.floor(Math.random() * (ROWS - 11));
      if (isCellWalkable(c, r)) {
        return { x: c * CELL + 6, y: r * CELL + 6, face: "down", cabinet: null };
      }
    }
    return { x: 180, y: 136, face: "down", cabinet: null };
  }

  function spawnNpc(startInside = false) {
    const id = `npc-${++npcSeq}`;
    const style = NPC_STYLES[npcSeq % NPC_STYLES.length];
    const startPos = startInside
      ? pickNpcDestination()
      : { x: DOOR_X + (Math.random() * 14 - 7), y: DOOR_OUT_Y };

    const npc = {
      id,
      style,
      x: startPos.x,
      y: startPos.y,
      dir: startInside ? startPos.face || "up" : "up",
      walkPhase: 0,
      lastStepBeat: -1,
      speed: 36 + Math.random() * 14,
      state: startInside ? "watching" : "entering",
      waitTimer: startInside ? 1.2 + Math.random() * 4 : 0,
      visitsLeft: 2 + Math.floor(Math.random() * 3),
      path: [],
      faceAfter: "up",
      currentCabinet: startInside ? startPos.cabinet || null : null,
      moving: false,
    };

    if (!startInside) {
      npc.path = [{ x: DOOR_X, y: DOOR_ENTRY_Y }, ...findPath(DOOR_X, DOOR_ENTRY_Y, ...(() => {
        const dest = pickNpcDestination();
        npc.faceAfter = dest.face;
        npc.currentCabinet = dest.cabinet;
        return [dest.x, dest.y];
      })())];
    }

    npcs.push(npc);
  }

  // 初始预热 3 位店内客人，画面立刻生动
  const initialCount = Math.min(3, config.maxNpcs);
  for (let i = 0; i < initialCount; i += 1) spawnNpc(true);

  function followPath(entity, speed, dt) {
    if (!entity.path.length) {
      stopWalkAnim(entity);
      return true;
    }
    const target = entity.path[0];
    const dx = target.x - entity.x;
    const dy = target.y - entity.y;
    const dist = Math.hypot(dx, dy);
    const step = speed * dt;

    if (Math.abs(dx) > Math.abs(dy)) entity.dir = dx > 0 ? "right" : "left";
    else if (Math.abs(dy) > 0.1) entity.dir = dy > 0 ? "down" : "up";

    if (dist <= step) {
      entity.x = target.x;
      entity.y = target.y;
      entity.path.shift();
    } else {
      entity.x += (dx / dist) * step;
      entity.y += (dy / dist) * step;
    }
    if (entity.path.length === 0) {
      stopWalkAnim(entity);
      return true;
    }
    advanceWalkAnim(entity, speed, dt);
    return false;
  }

  function updateNpcs(dt) {
    npcSpawnCooldown -= dt;
    if (npcSpawnCooldown <= 0 && npcs.length < config.maxNpcs) {
      spawnNpc(false);
      npcSpawnCooldown = 3.2 + Math.random() * 3.5;
    }

    for (let i = npcs.length - 1; i >= 0; i -= 1) {
      const npc = npcs[i];
      if (npc.state === "entering" || npc.state === "roaming") {
        const arrived = followPath(npc, npc.speed, dt);
        if (arrived) {
          npc.state = "watching";
          npc.dir = npc.faceAfter;
          npc.waitTimer = 3.2 + Math.random() * 4.5;
          npc.moving = false;

          // 停下来时有较大概率冒一句像素气泡
          if (Math.random() < 0.72) {
            const line =
              npc.currentCabinet && Math.random() < 0.55
                ? randomItem(npc.currentCabinet.watchLines)
                : randomItem(config.npcLines);
            showBubble(npc.id, line, npc.x, npc.y, 3.8);
          }
        }
      } else if (npc.state === "watching") {
        npc.waitTimer -= dt;
        if (npc.waitTimer <= 0) {
          npc.visitsLeft -= 1;
          if (npc.visitsLeft <= 0) {
            npc.state = "leaving";
            npc.currentCabinet = null;
            npc.path = [...findPath(npc.x, npc.y, DOOR_X, DOOR_ENTRY_Y), { x: DOOR_X, y: DOOR_OUT_Y }];
            if (Math.random() < 0.35) {
              showBubble(npc.id, "下次再来玩，老板拜拜！", npc.x, npc.y, 2.8);
            }
          } else {
            const dest = pickNpcDestination();
            npc.state = "roaming";
            npc.faceAfter = dest.face;
            npc.currentCabinet = dest.cabinet;
            npc.path = findPath(npc.x, npc.y, dest.x, dest.y);
          }
        }
      } else if (npc.state === "leaving") {
        const left = followPath(npc, npc.speed, dt);
        if (left || npc.y >= DOOR_OUT_Y - 2) {
          removeBubble(npc.id);
          npcs.splice(i, 1);
          npcSpawnCooldown = Math.min(npcSpawnCooldown, 2.2);
          continue;
        }
      }

      // 气泡跟随移动中的 NPC
      const bubble = activeBubbles.get(npc.id);
      if (bubble) {
        bubble.x = npc.x;
        bubble.y = npc.y;
        positionBubble(bubble);
      }
    }
  }

  function detectNearbyTarget() {
    let best = null;
    let bestDist = Infinity;

    for (const cab of CABINETS) {
      const d = Math.hypot(player.x - cab.interactX, player.y - cab.interactY);
      if (d < 26 && d < bestDist) {
        bestDist = d;
        best = { kind: "cabinet", cabinet: cab, x: cab.x + cab.w / 2, y: cab.y };
      }
    }

    const bossDist = Math.hypot(player.x - BOSS_INTERACT.x, player.y - BOSS_INTERACT.y);
    if (bossDist < 38 && bossDist < bestDist) {
      best = { kind: "boss", x: BOSS_POS.x, y: BOSS_POS.y - 24 };
    }
    return best;
  }

  function updateInteractPill() {
    if (!nearbyTarget || activeGame || !bossModal.hidden) {
      interactPill.hidden = true;
      return;
    }
    interactPill.hidden = false;
    interactPill.textContent =
      nearbyTarget.kind === "cabinet"
        ? `[E] 玩${nearbyTarget.cabinet.title}`
        : `[E] 找老板 ${config.bossName} 聊聊`;
    const pctX = Math.max(16, Math.min(84, (nearbyTarget.x / W) * 100));
    const pctY = Math.max(8, ((nearbyTarget.y - 8) / H) * 100);
    interactPill.style.left = `${pctX}%`;
    interactPill.style.top = `${pctY}%`;
  }

  // ============== 街机游戏弹窗管理（按需懒加载模块） ==============
  let activeGame = null;
  let activeGameId = null;
  const ALL_ACTIONS = ["up", "down", "left", "right", "a", "b"];

  function syncMuteIcon() {
    muteBtn.textContent = sfx.isMuted() ? "🔇" : "🔊";
  }
  syncMuteIcon();

  function releaseHallKeys() {
    heldKeys.up = heldKeys.down = heldKeys.left = heldKeys.right = false;
  }

  function releaseAllGameActions() {
    releaseHallKeys();
    padButtons.forEach((btn) => btn.classList.remove("is-pressed"));
    if (activeGame) {
      for (const act of ALL_ACTIONS) {
        activeGame.handleAction(act, false);
      }
    }
  }

  function clearGameCanvas() {
    const gctx = gameCanvas.getContext("2d");
    if (gctx) gctx.clearRect(0, 0, gameCanvas.width, gameCanvas.height);
  }

  async function openGameCabinet(cab) {
    if (activeGame || activeGameId || !gameModal.hidden || !bossModal.hidden) return;
    sfx.coin();
    releaseHallKeys();
    hoveredTarget = null;
    canvas.style.cursor = "";
    clearGameCanvas();
    activeGameId = cab.id;
    gameModal.hidden = false;
    document.body.classList.add("arcade-modal-open");
    gameTitleEl.textContent = cab.title;
    gameMetaEl.textContent = "LOADING...";
    scoreEl.textContent = "00000";
    hiScoreEl.textContent = String(getHighScore(cab.id)).padStart(5, "0");
    pauseBtn.textContent = "暂停";
    loadingTipEl.textContent = "INSERT COIN · LOADING...";
    loadingTipEl.hidden = false;
    controlsHintEl.textContent = "";
    interactPill.hidden = true;
    machineShell.focus({ preventScroll: true });

    try {
      const mod = await import(`./games/${cab.id}.js?v=${encodeURIComponent(version)}`);
      if (activeGameId !== cab.id || gameModal.hidden) return;
      loadingTipEl.hidden = true;
      activeGame = mod.mountGame(gameCanvas, {
        sfx,
        assetUrl,
        version,
        getHighScore: () => getHighScore(cab.id),
        setScore(val) {
          const n = Math.max(0, Math.floor(val));
          scoreEl.textContent = String(n).padStart(5, "0");
          const hi = saveHighScore(cab.id, n);
          hiScoreEl.textContent = String(hi).padStart(5, "0");
        },
        setMeta(text) {
          gameMetaEl.textContent = text;
        },
        setPaused(isPaused) {
          pauseBtn.textContent = isPaused ? "继续" : "暂停";
        },
      });
      controlsHintEl.textContent = activeGame.controlsHint || "";
      if (activeGame.actionLabels) {
        padABtn.textContent = activeGame.actionLabels.a || "A";
        padBBtn.textContent = activeGame.actionLabels.b || "B";
      }
      machineShell.focus({ preventScroll: true });
    } catch (error) {
      activeGameId = null;
      loadingTipEl.textContent = `加载失败：${error.message}`;
    }
  }

  function closeGameModal() {
    releaseAllGameActions();
    if (activeGame) {
      activeGame.destroy();
      activeGame = null;
    }
    clearGameCanvas();
    activeGameId = null;
    gameModal.hidden = true;
    document.body.classList.remove("arcade-modal-open");
    sfx.click();
    if (!drawerPaused) {
      frame.focus({ preventScroll: true });
      setKeyboardMode(true);
    }
    scheduleLoop();
  }

  // ============== 老板对话弹窗 & 店里点歌台 ==============
  let bossTypeTimer = null;
  let bossQuoteIdx = 0;
  let renderedTrackSig = "";

  function renderBossMusicState(state) {
    if (!state) return;
    const statusMap = {
      PLAYING: "PLAYING",
      LOADING: "LOADING",
      PAUSED: "PAUSED",
      READY: "READY",
      EMPTY: "EMPTY",
      ERROR: "ERROR",
    };
    musicStatusEl.textContent = statusMap[state.status] || "READY";
    musicStatusEl.classList.toggle("is-playing", Boolean(state.playing));
    musicToggleEl.textContent = state.playing ? "▮▮" : "▶";
    musicToggleEl.setAttribute("aria-label", state.playing ? "暂停音乐" : "播放音乐");

    if (!state.total) {
      musicTrackEl.textContent = "歌单暂无歌曲";
      if (renderedTrackSig !== "empty") {
        musicSelectEl.innerHTML = `<option value="">暂无可用曲目</option>`;
        musicSelectEl.disabled = true;
        renderedTrackSig = "empty";
      }
      return;
    }

    const posText = `${state.index + 1}/${state.total}`;
    musicTrackEl.textContent = `♪ ${state.track} (${posText})`;

    const sig = state.tracks.map((t) => `${t.index}:${t.name}`).join("|");
    if (sig !== renderedTrackSig) {
      musicSelectEl.innerHTML = state.tracks
        .map((t) => `<option value="${t.index}">${t.index + 1}. ${t.name}</option>`)
        .join("");
      musicSelectEl.disabled = false;
      renderedTrackSig = sig;
    }
    if (state.index >= 0 && String(musicSelectEl.value) !== String(state.index)) {
      musicSelectEl.value = String(state.index);
    }
  }

  function formatMusicReply(res, mode = "switch") {
    if (!res) return "正在帮你操作店里的 8-bit 播放器！";
    if (res.superseded) return null;
    if (!res.total || res.error === "EMPTY") {
      return "店里歌单暂时还是空的，去后台开启一个歌单就能放背景音乐啦！";
    }
    if (mode === "toggle") {
      if (!res.playing && res.ok) {
        return `已帮你暂停「${res.track}」，想听随时再点 ▶ 继续放！`;
      }
      if (res.ok) {
        return `开播啦！现在放的是「${res.track}」，好好享受 8-bit 氛围！`;
      }
    }
    if (res.ok) {
      return `已经帮你把店里的音乐切到「${res.track}」啦，好听吧！`;
    }
    if (res.error === "NotAllowedError") {
      return `歌已经切到「${res.track}」了，浏览器暂时拦截了声音，再点一下上面的 ▶ 就能播！`;
    }
    return `歌已切到「${res.track}」，不过这首音频加载有点卡顿，再点一次 ▶ 或换下一首试试！`;
  }

  const unsubscribeMusic = bridge.onMusicChange?.((state) => {
    renderBossMusicState(state);
  });

  function typeBossLine(text) {
    if (!text) return;
    if (bossTypeTimer) clearInterval(bossTypeTimer);
    bossTextEl.textContent = "";
    let i = 0;
    bossTypeTimer = setInterval(() => {
      i += 1;
      bossTextEl.textContent = text.slice(0, i);
      if (i % 3 === 0) sfx.blip();
      if (i >= text.length) {
        clearInterval(bossTypeTimer);
        bossTypeTimer = null;
      }
    }, 24);
  }

  async function openBossDialog() {
    if (activeGame || activeGameId || !gameModal.hidden || !bossModal.hidden) return;
    sfx.click();
    releaseHallKeys();
    hoveredTarget = null;
    canvas.style.cursor = "";
    bossModal.hidden = false;
    document.body.classList.add("arcade-modal-open");
    interactPill.hidden = true;
    bossDialog.focus({ preventScroll: true });
    renderBossPortrait(bossPortrait, document.body.classList.contains("light-theme"), assets);
    typeBossLine(config.welcome);

    const musicState = await bridge.getMusicState?.();
    if (musicState) renderBossMusicState(musicState);

    const posts = (await bridge.getPosts?.()) || [];
    if (posts.length) {
      const latest = posts[0];
      bossLatestEl.hidden = false;
      bossLatestEl.textContent = "最近新帖：";
      const link = document.createElement("a");
      link.href = assetUrl(latest.url);
      link.textContent = `《${latest.title}》▸`;
      bossLatestEl.appendChild(link);
    } else {
      bossLatestEl.hidden = true;
    }
  }

  function closeBossDialog() {
    if (bossTypeTimer) {
      clearInterval(bossTypeTimer);
      bossTypeTimer = null;
    }
    bossModal.hidden = true;
    document.body.classList.remove("arcade-modal-open");
    if (!drawerPaused) {
      frame.focus({ preventScroll: true });
      setKeyboardMode(true);
    }
    scheduleLoop();
  }

  function triggerInteraction(target) {
    if (!target) return;
    if (target.kind === "cabinet") {
      openGameCabinet(target.cabinet);
    } else if (target.kind === "boss") {
      openBossDialog();
    }
  }

  // ============== 输入事件绑定（鼠标/触屏寻路 + 键盘控制） ==============
  function canvasCoordsFromEvent(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * W,
      y: ((e.clientY - rect.top) / rect.height) * H,
    };
  }

  function hitTestInteractive(x, y) {
    for (const cab of CABINETS) {
      if (x >= cab.x - 4 && x <= cab.x + cab.w + 4 && y >= cab.y - 4 && y <= cab.y + cab.h + 4) {
        return { kind: "cabinet", cabinet: cab };
      }
    }
    if (x >= COUNTER.x - 6 && x <= COUNTER.x + COUNTER.w + 6 && y >= BOSS_POS.y - 32 && y <= COUNTER.y + COUNTER.h + 6) {
      return { kind: "boss" };
    }
    return null;
  }

  function setKeyboardMode(active) {
    keyboardActive = active;
    frame.classList.toggle("is-focused", active);
    statusEl.textContent = active
      ? "键盘已激活 · WASD/方向键走动 · E/空格交互 · ESC 释放"
      : "点击地板走动 · 点机台或老板直接互动";
  }

  const onCanvasPointerMove = (e) => {
    if (!gameModal.hidden || !bossModal.hidden) return;
    const pt = canvasCoordsFromEvent(e);
    hoveredTarget = hitTestInteractive(pt.x, pt.y);
    canvas.style.cursor = hoveredTarget ? "pointer" : "";
  };

  const onCanvasPointerLeave = () => {
    hoveredTarget = null;
    canvas.style.cursor = "";
  };

  const onCanvasPointerDown = (e) => {
    if (activeGame || activeGameId || !gameModal.hidden || !bossModal.hidden) return;
    frame.focus({ preventScroll: true });
    setKeyboardMode(true);
    const pt = canvasCoordsFromEvent(e);
    const hit = hitTestInteractive(pt.x, pt.y);

    if (hit) {
      const destX = hit.kind === "cabinet" ? hit.cabinet.interactX : BOSS_INTERACT.x;
      const destY = hit.kind === "cabinet" ? hit.cabinet.interactY : BOSS_INTERACT.y;
      if (Math.hypot(player.x - destX, player.y - destY) < 22) {
        triggerInteraction(hit);
      } else {
        player.path = findPath(player.x, player.y, destX, destY);
        player.pendingTarget = hit;
        clickRipple = { x: destX, y: destY, life: 0.45 };
        sfx.click();
      }
      return;
    }

    player.pendingTarget = null;
    player.path = findPath(player.x, player.y, pt.x, pt.y);
    clickRipple = { x: pt.x, y: pt.y, life: 0.45 };
    sfx.click();
  };

  const onQuickBarClick = (e) => {
    const cabBtn = e.target.closest("[data-quick-cab]");
    if (cabBtn) {
      cabBtn.blur();
      const cab = CABINETS.find((c) => c.id === cabBtn.dataset.quickCab);
      if (cab) openGameCabinet(cab);
      return;
    }
    const bossBtn = e.target.closest("[data-quick-boss]");
    if (bossBtn) {
      bossBtn.blur();
      openBossDialog();
    }
  };

  const onInteractPillClick = () => {
    interactPill.blur();
    triggerInteraction(nearbyTarget);
  };

  const onFrameBlur = () => {
    if (!activeGame && gameModal.hidden && bossModal.hidden) {
      setKeyboardMode(false);
      releaseHallKeys();
    }
  };

  const onWindowBlur = () => {
    releaseAllGameActions();
  };

  const KEY_TO_ACTION = {
    ArrowUp: "up",
    KeyW: "up",
    ArrowDown: "down",
    KeyS: "down",
    ArrowLeft: "left",
    KeyA: "left",
    ArrowRight: "right",
    KeyD: "right",
    Space: "a",
    KeyJ: "a",
    KeyZ: "a",
    KeyK: "b",
    KeyX: "b",
    Enter: "a",
  };

  const onKeyDown = (e) => {
    // 1. 街机弹窗激活时：键位全部交给当前小游戏（屏蔽操作系统自动连发 e.repeat，避免狂落/抽搐）
    if (!gameModal.hidden) {
      if (e.code === "Escape") {
        e.preventDefault();
        if (!e.repeat) closeGameModal();
        return;
      }
      if (e.code === "KeyP") {
        e.preventDefault();
        if (!e.repeat && activeGame) {
          releaseAllGameActions();
          const isPaused = activeGame.togglePause();
          pauseBtn.textContent = isPaused ? "继续" : "暂停";
        }
        return;
      }
      if (e.code === "KeyR") {
        e.preventDefault();
        if (!e.repeat && activeGame) {
          releaseAllGameActions();
          activeGame.restart();
          pauseBtn.textContent = "暂停";
        }
        return;
      }
      const action = KEY_TO_ACTION[e.code];
      if (action && activeGame) {
        e.preventDefault();
        if (e.repeat) return;
        // 俄罗斯方块中空格默认做一键瞬落更符合直觉
        const mapped = activeGameId === "tetris" && e.code === "Space" ? "b" : action;
        activeGame.handleAction(mapped, true);
      }
      return;
    }

    // 2. 老板对话弹窗激活时
    if (!bossModal.hidden) {
      if (e.code === "Escape") {
        e.preventDefault();
        closeBossDialog();
      }
      return;
    }

    // 3. 游戏厅键盘操控（仅在抽屉开启时生效）
    if (drawerPaused) return;
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;

    if (e.code === "Escape") {
      e.preventDefault();
      if (keyboardActive) {
        frame.blur();
        setKeyboardMode(false);
      } else if (bridge.onClose) {
        sfx.click();
        bridge.onClose();
      }
      return;
    }

    if (!keyboardActive) return;

    if (e.code === "KeyE" || e.code === "Space" || e.code === "Enter") {
      if (nearbyTarget && !e.repeat) {
        e.preventDefault();
        triggerInteraction(nearbyTarget);
      }
      return;
    }

    const dir = KEY_TO_ACTION[e.code];
    if (dir && dir in heldKeys) {
      e.preventDefault();
      heldKeys[dir] = true;
      hoveredTarget = null;
      canvas.style.cursor = "";
      player.path = [];
      player.pendingTarget = null;
    }
  };

  const onKeyUp = (e) => {
    const action = KEY_TO_ACTION[e.code];
    if (!gameModal.hidden && activeGame && action) {
      const mapped = activeGameId === "tetris" && e.code === "Space" ? "b" : action;
      activeGame.handleAction(mapped, false);
    }
    if (action && action in heldKeys) {
      heldKeys[action] = false;
    }
  };

  // 街机顶栏按钮与触屏手柄事件
  const onGameModalClick = (e) => {
    if (e.target === gameModal) {
      closeGameModal();
      return;
    }
    const btn = e.target.closest("[data-arcade-cmd]");
    const cmd = btn?.dataset.arcadeCmd;
    if (!cmd) return;
    btn.blur();
    machineShell.focus({ preventScroll: true });
    if (cmd === "close") closeGameModal();
    else if (cmd === "mute") {
      sfx.toggleMute();
      syncMuteIcon();
    } else if (cmd === "pause" && activeGame) {
      releaseAllGameActions();
      const isPaused = activeGame.togglePause();
      pauseBtn.textContent = isPaused ? "继续" : "暂停";
    } else if (cmd === "restart" && activeGame) {
      releaseAllGameActions();
      activeGame.restart();
      pauseBtn.textContent = "暂停";
    }
  };

  const padButtons = modalPortal.querySelectorAll("[data-pad]");
  const padListeners = [];
  padButtons.forEach((btn) => {
    const act = btn.dataset.pad;
    let activePid = null;
    const down = (e) => {
      e.preventDefault();
      if (activePid !== null) return;
      activePid = e.pointerId;
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic events without pointer capture support
      }
      btn.classList.add("is-pressed");
      if (activeGame) activeGame.handleAction(act, true);
    };
    const up = (e) => {
      if (activePid === null) return;
      if (e && e.pointerId !== undefined && e.pointerId !== activePid) return;
      activePid = null;
      btn.classList.remove("is-pressed");
      if (activeGame) activeGame.handleAction(act, false);
    };
    btn.addEventListener("pointerdown", down);
    btn.addEventListener("pointerup", up);
    btn.addEventListener("pointercancel", up);
    btn.addEventListener("lostpointercapture", up);
    padListeners.push([btn, down, up]);
  });

  // 老板对话按钮事件
  const onBossModalClick = async (e) => {
    if (e.target === bossModal) {
      closeBossDialog();
      return;
    }
    if (e.target.closest(".arcade-boss-latest a")) {
      closeBossDialog();
      return;
    }
    const btn = e.target.closest("[data-boss-cmd]");
    const cmd = btn?.dataset.bossCmd;
    if (!cmd) return;
    btn.blur();
    sfx.click();
    if (cmd === "close") {
      closeBossDialog();
    } else if (cmd === "chat") {
      const quote = config.bossQuotes[bossQuoteIdx % config.bossQuotes.length];
      bossQuoteIdx += 1;
      typeBossLine(quote);
    } else if (cmd === "random-post") {
      const posts = (await bridge.getPosts?.()) || [];
      if (!posts.length) {
        typeBossLine("店里书架暂时还空着，等老板写几篇新文章再推给你！");
        return;
      }
      const picked = randomItem(posts);
      closeBossDialog();
      if (bridge.navigate) bridge.navigate(assetUrl(picked.url));
      else window.location.href = assetUrl(picked.url);
    } else if (cmd === "next-track") {
      const result = await bridge.nextTrack?.();
      if (result) renderBossMusicState(result);
      const reply = formatMusicReply(result, "switch");
      if (reply) typeBossLine(reply);
    } else if (cmd === "prev-track") {
      const result = await bridge.prevTrack?.();
      if (result) renderBossMusicState(result);
      const reply = formatMusicReply(result, "switch");
      if (reply) typeBossLine(reply);
    } else if (cmd === "toggle-music") {
      const result = await bridge.toggleMusic?.();
      if (result) renderBossMusicState(result);
      const reply = formatMusicReply(result, "toggle");
      if (reply) typeBossLine(reply);
    } else if (cmd === "contact") {
      closeBossDialog();
      if (bridge.navigate) bridge.navigate(assetUrl("contact.html"));
      else window.location.href = assetUrl("contact.html");
    }
  };

  const onMusicSelectChange = async () => {
    const idx = Number(musicSelectEl.value);
    if (!Number.isFinite(idx)) return;
    sfx.click();
    const result = await bridge.selectTrack?.(idx);
    if (result) renderBossMusicState(result);
    const reply = formatMusicReply(result, "switch");
    if (reply) typeBossLine(reply);
  };

  const onCloseHallClick = () => {
    sfx.click();
    bridge.onClose?.();
  };
  if (closeHallBtn) closeHallBtn.addEventListener("click", onCloseHallClick);
  if (quickBar) quickBar.addEventListener("click", onQuickBarClick);

  canvas.addEventListener("pointermove", onCanvasPointerMove);
  canvas.addEventListener("pointerleave", onCanvasPointerLeave);
  canvas.addEventListener("pointerdown", onCanvasPointerDown);
  interactPill.addEventListener("click", onInteractPillClick);
  frame.addEventListener("blur", onFrameBlur);
  gameModal.addEventListener("click", onGameModalClick);
  bossModal.addEventListener("click", onBossModalClick);
  musicSelectEl.addEventListener("change", onMusicSelectChange);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onWindowBlur);

  // ============== 主渲染与更新循环（离开视口/打开弹窗/切后台自动冻结零耗电） ==============
  let rafId = null;
  let lastTime = performance.now();

  function shouldRunHall() {
    return !destroyed && !drawerPaused && isVisible && !document.hidden && gameModal.hidden && bossModal.hidden;
  }

  function updateHall(dt) {
    // 1. 玩家键盘自由移动或点击寻路
    const kx = (heldKeys.right ? 1 : 0) - (heldKeys.left ? 1 : 0);
    const ky = (heldKeys.down ? 1 : 0) - (heldKeys.up ? 1 : 0);
    if (kx !== 0 || ky !== 0) {
      const len = Math.hypot(kx, ky);
      const speed = 108;
      const nx = player.x + (kx / len) * speed * dt;
      const ny = player.y + (ky / len) * speed * dt;
      const prevX = player.x;
      const prevY = player.y;
      if (isPointWalkable(nx, player.y)) player.x = nx;
      if (isPointWalkable(player.x, ny)) player.y = ny;
      if (Math.abs(kx) >= Math.abs(ky)) player.dir = kx > 0 ? "right" : "left";
      else player.dir = ky > 0 ? "down" : "up";
      const actuallyMoved = Math.hypot(player.x - prevX, player.y - prevY) > 0.05;
      if (actuallyMoved) {
        advanceWalkAnim(player, speed, dt);
        player.movedSteps += dt;
      } else {
        stopWalkAnim(player);
      }
    } else if (player.path.length) {
      const arrived = followPath(player, 118, dt);
      player.movedSteps += dt;
      if (arrived && player.pendingTarget) {
        const target = player.pendingTarget;
        player.pendingTarget = null;
        player.dir = "up";
        triggerInteraction(target);
      }
    } else {
      stopWalkAnim(player);
    }

    // 更新脚步小尘点
    for (let i = footDust.length - 1; i >= 0; i -= 1) {
      const p = footDust[i];
      p.life -= dt;
      if (p.life <= 0) {
        footDust.splice(i, 1);
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
    }

    // 2. 更新 NPC 顾客进出与走动
    updateNpcs(dt);

    // 3. 老板定时冒泡迎宾
    bossBubbleTimer -= dt;
    if (bossBubbleTimer <= 0) {
      const msg =
        Math.random() < 0.45
          ? config.welcome.slice(0, 22) + (config.welcome.length > 22 ? "..." : "")
          : randomItem(config.bossQuotes);
      showBubble("boss", msg, BOSS_POS.x, BOSS_POS.y - 4, 4.8, true);
      bossBubbleTimer = 7.5 + Math.random() * 4.5;
    }

    // 5. 气泡计时淡出
    for (const [id, entry] of activeBubbles.entries()) {
      entry.timer -= dt;
      if (entry.timer <= 0) removeBubble(id);
    }

    if (clickRipple) {
      clickRipple.life -= dt;
      if (clickRipple.life <= 0) clickRipple = null;
    }

    nearbyTarget = detectNearbyTarget();
    updateInteractPill();
  }

  function drawHall(now) {
    const time = now / 1000;
    const isLight = document.body.classList.contains("light-theme");
    const pal = getHallPalette(isLight);
    ctx.imageSmoothingEnabled = false;

    // 1. 日系 16-bit 高清室内底图（自动随日/夜主题切换 + 霓虹牌与壁灯动态呼吸光）
    drawHallBackground(ctx, CW, CH, isLight, assets, time);

    // 点击寻路目标柔和像素波纹
    if (clickRipple) {
      const progress = 1 - clickRipple.life / 0.45;
      const r = (4 + progress * 16) * SCALE;
      const rx = Math.round(clickRipple.x * SCALE - r);
      const ry = Math.round(clickRipple.y * SCALE - r * 0.55);
      const rw = Math.round(r * 2);
      const rh = Math.round(r * 1.1);
      ctx.save();
      ctx.globalAlpha = Math.max(0.15, clickRipple.life / 0.45);
      ctx.strokeStyle = pal.highlight;
      ctx.lineWidth = 2;
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.restore();
    }

    // 1.5 地板上的脚步小尘点（位于人物下方、地板上方）
    drawFootDust(ctx, footDust, isLight);

    // 2. Y-Sorting 纵深绘制（4 台街机、老板、木吧台、自动贩卖机、盆栽、所有 NPC 与主角按脚底 Y 排序）
    const drawList = [];

    for (let i = 0; i < CABINETS.length; i += 1) {
      const cab = CABINETS[i];
      const highlighted =
        hoveredTarget?.cabinet === cab || nearbyTarget?.cabinet === cab;
      drawList.push({
        y: cab.y + cab.h,
        draw: () => drawArcadeCabinet(ctx, cab, i, time, pal, isLight, assets, highlighted),
      });
    }

    for (const d of DECORS) {
      drawList.push({
        y: d.y + d.h,
        draw: () => drawDecor(ctx, d, time, pal, isLight, assets),
      });
    }

    // 墨镜荷包蛋柴犬店长站在木吧台后方
    const bossHighlighted = hoveredTarget?.kind === "boss" || nearbyTarget?.kind === "boss";
    drawList.push({
      y: BOSS_POS.y,
      draw: () => drawBoss(ctx, BOSS_POS.x, BOSS_POS.y, time, bossHighlighted, assets),
    });
    drawList.push({
      y: COUNTER.y + COUNTER.h,
      draw: () => drawCounter(ctx, COUNTER, time, pal, isLight, assets, bossHighlighted),
    });

    // NPC 顾客
    for (const npc of npcs) {
      drawList.push({
        y: npc.y,
        draw: () =>
          drawCharacter(
            ctx,
            npc.x,
            npc.y,
            npc.style,
            npc.dir,
            npc.walkPhase,
            {
              moving: npc.moving,
              shadow: pal.shadow,
            },
            assets
          ),
      });
    }

    // 玩家主角
    drawList.push({
      y: player.y,
      draw: () =>
        drawCharacter(
          ctx,
          player.x,
          player.y,
          PLAYER_STYLE,
          player.dir,
          player.walkPhase,
          {
            moving: player.moving,
            shadow: pal.shadow,
            isPlayer: true,
            showMarker: player.movedSteps < 3,
            time,
          },
          assets
        ),
    });

    drawList.sort((a, b) => a.y - b.y);
    for (const item of drawList) item.draw();

    // 3. 夜间模式整体氛围光影融合（机台 CRT 彩光 + 台灯暖金光池 + 饮料机微光）
    if (!isLight) {
      drawNightLighting(ctx, CW, CH, time, CABINETS, COUNTER, DECORS);
    }
  }

  function loop(now) {
    rafId = null;
    if (!shouldRunHall()) return;
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    updateHall(dt);
    drawHall(now);
    rafId = requestAnimationFrame(loop);
  }

  function scheduleLoop() {
    if (rafId !== null || !shouldRunHall()) return;
    lastTime = performance.now();
    rafId = requestAnimationFrame(loop);
  }

  const observer = new IntersectionObserver(
    (entries) => {
      isVisible = entries.some((e) => e.isIntersecting);
      if (isVisible) scheduleLoop();
    },
    { threshold: 0 }
  );
  observer.observe(root);

  const onVisibilityChange = () => {
    if (document.hidden) releaseAllGameActions();
    else scheduleLoop();
  };
  document.addEventListener("visibilitychange", onVisibilityChange);

  // 首帧立即渲染
  drawHall(performance.now());
  scheduleLoop();

  return {
    pause() {
      drawerPaused = true;
      setKeyboardMode(false);
      releaseAllGameActions();
      if (activeGame || !gameModal.hidden) closeGameModal();
      if (!bossModal.hidden) closeBossDialog();
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    },
    resume() {
      drawerPaused = false;
      isVisible = true;
      drawHall(performance.now());
      scheduleLoop();
    },
    destroy() {
      destroyed = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (activeGame) activeGame.destroy();
      if (bossTypeTimer) clearInterval(bossTypeTimer);
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (closeHallBtn) closeHallBtn.removeEventListener("click", onCloseHallClick);
      if (quickBar) quickBar.removeEventListener("click", onQuickBarClick);
      canvas.removeEventListener("pointermove", onCanvasPointerMove);
      canvas.removeEventListener("pointerleave", onCanvasPointerLeave);
      canvas.removeEventListener("pointerdown", onCanvasPointerDown);
      interactPill.removeEventListener("click", onInteractPillClick);
      frame.removeEventListener("blur", onFrameBlur);
      gameModal.removeEventListener("click", onGameModalClick);
      bossModal.removeEventListener("click", onBossModalClick);
      musicSelectEl.removeEventListener("change", onMusicSelectChange);
      if (unsubscribeMusic) unsubscribeMusic();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onWindowBlur);
      padListeners.forEach(([btn, down, up]) => {
        btn.removeEventListener("pointerdown", down);
        btn.removeEventListener("pointerup", up);
        btn.removeEventListener("pointercancel", up);
        btn.removeEventListener("lostpointercapture", up);
      });
      modalPortal.remove();
      document.body.classList.remove("arcade-modal-open");
    },
  };
}

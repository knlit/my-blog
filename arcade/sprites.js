// 日系 16-bit 像素游戏厅精灵资产加载器与高精渲染工具（支持日/夜主题、光影与无缝回退）

export function getHallPalette(isLight) {
  if (isLight) {
    return {
      wallTop: "#5a3c29",
      wallMain: "#efe2c6",
      wallTrim: "#b58453",
      wallShadow: "#c9b38c",
      floorA: "#ebd3a6",
      floorB: "#e1c491",
      carpet: "#b84049",
      carpetBorder: "#f2ca68",
      neonGlow: "#f5b841",
      shadow: "rgba(46, 28, 16, 0.28)",
      highlight: "#ffcf56",
      outline: "#2b1d17",
    };
  }
  return {
    wallTop: "#1c1824",
    wallMain: "#2b3048",
    wallTrim: "#4a3b48",
    wallShadow: "#1b1d2e",
    floorA: "#2a2b3d",
    floorB: "#313247",
    carpet: "#6e2537",
    carpetBorder: "#d9a74a",
    neonGlow: "#6fffe9",
    shadow: "rgba(8, 10, 22, 0.48)",
    highlight: "#6fffe9",
    outline: "#13131f",
  };
}

// 4 套日系高精 NPC 精灵行号（对应 arcade/assets/npcs.png 的 4 行：黄帽男/双马尾女/眼镜少年/背带裤小孩）
export const NPC_STYLES = [
  { row: 0, hair: "#3d2b22", skin: "#ffd8b8", shirt: "#56a6e6", pants: "#2a4166" },
  { row: 1, hair: "#7a4a33", skin: "#ffe0c4", shirt: "#f5a999", pants: "#7a523b" },
  { row: 2, hair: "#2b2833", skin: "#ffe0c2", shirt: "#356e4d", pants: "#9e8b6a" },
  { row: 3, hair: "#3c2820", skin: "#ffd8b8", shirt: "#f28c28", pants: "#416c9e" },
];

export const PLAYER_STYLE = {
  row: -1,
  hair: "#212b42",
  skin: "#ffe0c2",
  shirt: "#5cc9a7",
  pants: "#273952",
};

const DIR_COL = { down: 0, up: 1, left: 2, right: 3 };
// 经典日系 16-bit RPG 四拍步态循环：迈左步 -> 站立过渡 -> 迈右步 -> 站立过渡
const WALK_CYCLE = [1, 0, 2, 0];

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

// 异步并行加载全部日系像素游戏厅素材（仅在上拉打开游戏厅时触发，首页 0 KB）
export function loadArcadeAssets(assetUrl = (p) => p, version = "1", onReady = null) {
  const q = `?v=${encodeURIComponent(version)}`;
  const manifest = {
    hallDay: assetUrl(`arcade/assets/hall-day.webp${q}`),
    hallNight: assetUrl(`arcade/assets/hall-night.webp${q}`),
    cabinets: assetUrl(`arcade/assets/cabinets.png${q}`),
    counter: assetUrl(`arcade/assets/counter.png${q}`),
    vending: assetUrl(`arcade/assets/vending.png${q}`),
    plant: assetUrl(`arcade/assets/plant.png${q}`),
    boss: assetUrl(`arcade/assets/boss.png${q}`),
    bossPortrait: assetUrl(`arcade/assets/boss-portrait.webp${q}`),
    player: assetUrl(`arcade/assets/player.png${q}`),
    npcs: assetUrl(`arcade/assets/npcs.png${q}`),
  };

  const assets = { ready: false };
  const keys = Object.keys(manifest);
  const promises = keys.map(async (key) => {
    const img = await loadImage(manifest[key]);
    if (img) assets[key] = img;
    if (onReady) onReady(assets);
  });

  assets.promise = Promise.all(promises).then(() => {
    assets.ready = true;
    if (onReady) onReady(assets);
    return assets;
  });

  return assets;
}

function drawGroundShadow(ctx, cx, cy, rx, ry, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(Math.round(cx), Math.round(cy), Math.round(rx), Math.round(ry), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// 绘制 768x432 高清日系游戏厅室内底图（自动适配日/夜主题 + 细微灯光呼吸）
export function drawHallBackground(ctx, cw, ch, isLight, assets, time) {
  const bgImg = isLight ? assets?.hallDay : assets?.hallNight;
  if (bgImg) {
    ctx.drawImage(bgImg, 0, 0, cw, ch);

    // 细微的动态氛围光：ARCADE 霓虹灯牌与右侧双壁灯轻呼吸
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.4);
    const signAlpha = isLight ? 0.05 + pulse * 0.04 : 0.14 + pulse * 0.08;
    const signGrad = ctx.createRadialGradient(384, 38, 12, 384, 38, 118);
    signGrad.addColorStop(0, `rgba(111, 255, 233, ${signAlpha})`);
    signGrad.addColorStop(0.55, `rgba(255, 207, 86, ${signAlpha * 0.6})`);
    signGrad.addColorStop(1, "rgba(255, 107, 154, 0)");
    ctx.fillStyle = signGrad;
    ctx.fillRect(250, 0, 268, 110);

    // 右侧双壁灯暖光微呼吸
    const lampAlpha = isLight ? 0.05 + pulse * 0.03 : 0.16 + pulse * 0.06;
    for (const lx of [632, 706]) {
      const lg = ctx.createRadialGradient(lx, 76, 4, lx, 76, 62);
      lg.addColorStop(0, `rgba(255, 224, 130, ${lampAlpha})`);
      lg.addColorStop(1, "rgba(255, 180, 64, 0)");
      ctx.fillStyle = lg;
      ctx.fillRect(lx - 64, 16, 128, 124);
    }
    ctx.restore();
    return;
  }

  // 加载前的极速暖色回退底图
  const pal = getHallPalette(isLight);
  ctx.fillStyle = pal.floorA;
  ctx.fillRect(0, 0, cw, ch);
  ctx.fillStyle = pal.wallMain;
  ctx.fillRect(0, 0, cw, 124);
  ctx.fillStyle = pal.wallTrim;
  ctx.fillRect(0, 118, cw, 10);
}

// 绘制 4 台高清日系复古街机（带接地投影、靠近发光框、CRT 屏幕微光动态）
export function drawArcadeCabinet(ctx, cab, index, time, pal, isLight, assets, highlighted = false) {
  const x = Math.round(cab.x * 2);
  const y = Math.round(cab.y * 2);
  const w = Math.round(cab.w * 2); // 64
  const h = Math.round(cab.h * 2); // 116

  // 1. 落地柔和阴影
  drawGroundShadow(ctx, x + w / 2, y + h - 3, w * 0.48, 7, pal.shadow);

  // 2. 选中/靠近时的高亮温暖脉冲外圈
  if (highlighted) {
    const pulse = 0.65 + 0.35 * Math.sin(time * 7);
    ctx.save();
    ctx.strokeStyle = isLight ? `rgba(255, 196, 46, ${pulse})` : `rgba(111, 255, 233, ${pulse})`;
    ctx.lineWidth = 4;
    ctx.strokeRect(x - 3, y - 3, w + 6, h + 6);
    ctx.fillStyle = isLight ? "rgba(255, 228, 122, 0.22)" : "rgba(111, 255, 233, 0.16)";
    ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
    ctx.restore();
  }

  // 3. 绘制街机精灵图（256x116 精灵表中的第 index 格：64x116）
  if (assets?.cabinets) {
    ctx.drawImage(assets.cabinets, index * 64, 0, 64, 116, x, y, w, h);

    // 4. 在 CRT 屏幕区域叠加微弱的动态开机闪烁/扫描光（保留精致原画同时感觉机子真在运行！）
    const sx = x + 13;
    const sy = y + 36;
    const sw = 38;
    const sh = 30;
    const scanY = sy + Math.floor((time * 24 + index * 9) % sh);
    ctx.save();
    ctx.fillStyle = "rgba(255, 255, 255, 0.13)";
    ctx.fillRect(sx, scanY, sw, 2);
    const flicker = 0.04 + 0.05 * Math.abs(Math.sin(time * 3.8 + index * 1.7));
    ctx.fillStyle = cab.marqueeColor;
    ctx.globalAlpha = flicker;
    ctx.fillRect(sx, sy, sw, sh);
    // 顶部灯箱微闪烁
    ctx.globalAlpha = 0.08 + 0.08 * Math.sin(time * 4.5 + index);
    ctx.fillRect(x + 9, y + 14, 46, 12);
    ctx.restore();
  } else {
    ctx.fillStyle = cab.bodyColor;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = cab.marqueeColor;
    ctx.fillRect(x + 8, y + 10, w - 16, 12);
  }
}

// 绘制木质收银吧台（带落地投影、选中高亮与小台灯微光）
export function drawCounter(ctx, counter, time, pal, isLight, assets, highlighted = false) {
  const x = Math.round(counter.x * 2);
  const y = Math.round(counter.y * 2);
  const w = Math.round(counter.w * 2); // 156
  const h = Math.round(counter.h * 2); // 106

  drawGroundShadow(ctx, x + w / 2, y + h - 4, w * 0.49, 9, pal.shadow);

  if (highlighted) {
    const pulse = 0.55 + 0.35 * Math.sin(time * 7);
    ctx.save();
    ctx.strokeStyle = isLight ? `rgba(255, 196, 46, ${pulse})` : `rgba(111, 255, 233, ${pulse})`;
    ctx.lineWidth = 4;
    ctx.strokeRect(x - 3, y + 26, w + 6, h - 24);
    ctx.restore();
  }

  if (assets?.counter) {
    ctx.drawImage(assets.counter, 0, 0, assets.counter.width, assets.counter.height, x, y, w, h);
  } else {
    ctx.fillStyle = "#8a5a38";
    ctx.fillRect(x, y + 28, w, h - 28);
  }

  // 右侧小台灯暖色光晕
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const lampX = x + Math.round(w * 0.80);
  const lampY = y + Math.round(h * 0.25);
  const pulse = 0.5 + 0.5 * Math.sin(time * 3);
  const alpha = isLight ? 0.14 + pulse * 0.05 : 0.32 + pulse * 0.08;
  const grad = ctx.createRadialGradient(lampX, lampY, 4, lampX, lampY, isLight ? 44 : 74);
  grad.addColorStop(0, `rgba(255, 224, 130, ${alpha})`);
  grad.addColorStop(1, "rgba(255, 175, 64, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(lampX - 76, lampY - 76, 152, 152);
  ctx.restore();
}

// 绘制店内家具装饰（日式饮料自动贩卖机 / 陶土盆栽绿植）
export function drawDecor(ctx, decor, time, pal, isLight, assets) {
  const x = Math.round(decor.x * 2);
  const y = Math.round(decor.y * 2);
  const w = Math.round(decor.w * 2);
  const h = Math.round(decor.h * 2);

  if (decor.type === "vending") {
    drawGroundShadow(ctx, x + w / 2, y + h - 3, w * 0.48, 7, pal.shadow);
    if (assets?.vending) {
      ctx.drawImage(assets.vending, 0, 0, assets.vending.width, assets.vending.height, x, y, w, h);
      // 夜间/白天柔和橱窗微光
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const glowA = isLight ? 0.05 : 0.16 + 0.04 * Math.sin(time * 2.5);
      const grad = ctx.createRadialGradient(x + w / 2, y + h * 0.42, 6, x + w / 2, y + h * 0.42, 58);
      grad.addColorStop(0, `rgba(210, 245, 255, ${glowA})`);
      grad.addColorStop(1, "rgba(140, 215, 255, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(x - 36, y - 10, w + 72, h + 30);
      ctx.restore();
    } else {
      ctx.fillStyle = "#d9534f";
      ctx.fillRect(x, y, w, h);
    }
    return;
  }

  if (decor.type === "plant") {
    drawGroundShadow(ctx, x + w / 2, y + h - 3, w * 0.36, 6, pal.shadow);
    if (assets?.plant) {
      ctx.drawImage(assets.plant, 0, 0, assets.plant.width, assets.plant.height, x, y, w, h);
    } else {
      ctx.fillStyle = "#4caf50";
      ctx.fillRect(x, y, w, h);
    }
  }
}

// 绘制老板「煎蛋侠w」（戴墨镜顶荷包蛋柴犬店长：常态呼吸 + 热情举爪挥手）
export function drawBoss(ctx, x, y, time, isExcited, assets) {
  const cx = Math.round(x * 2);
  const cy = Math.round(y * 2);
  const wave = isExcited || Math.floor(time * 0.9) % 5 === 0;
  const frame = wave ? 1 : 0;
  const bob = wave ? (Math.sin(time * 10) > 0 ? -2 : 0) : Math.sin(time * 2.5) > 0.7 ? -1 : 0;

  if (assets?.boss) {
    // boss.png 为 112x68（2 帧各 56x68），左对齐锚点防止挥手时躯干左右漂移
    const drawW = 56;
    const drawH = 68;
    const dx = cx - 24;
    const dy = cy - drawH + 14 + bob;
    ctx.drawImage(assets.boss, frame * 56, 0, 56, 68, dx, dy, drawW, drawH);
  } else {
    ctx.fillStyle = "#e8a258";
    ctx.fillRect(cx - 16, cy - 48 + bob, 32, 48);
  }
}

// 绘制老板对话弹窗高清像素立绘（160x160 墨镜荷包蛋柴犬店长）
export function renderBossPortrait(canvas, isLight, assets) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (assets?.bossPortrait) {
    ctx.drawImage(assets.bossPortrait, 0, 0, canvas.width, canvas.height);
    return;
  }

  // 图片尚未就绪时的回退背景与自动补画
  ctx.fillStyle = isLight ? "#fff6d6" : "#1b2438";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (assets?.promise) {
    assets.promise.then(() => {
      if (assets.bossPortrait) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(assets.bossPortrait, 0, 0, canvas.width, canvas.height);
      }
    });
  }
}

// 绘制柔和像素脚步小尘点（迈步踩地瞬间轻扬并淡出，增强脚踏木地板的实感）
export function drawFootDust(ctx, puffs, isLight) {
  if (!puffs || !puffs.length) return;
  ctx.save();
  ctx.fillStyle = isLight ? "#fff3d6" : "#a8c7e8";
  for (const p of puffs) {
    const t = Math.max(0, Math.min(1, p.life / p.maxLife));
    ctx.globalAlpha = t * (isLight ? 0.52 : 0.36);
    const px = Math.round(p.x * 2);
    const py = Math.round(p.y * 2);
    const sz = t > 0.45 ? 4 : 2;
    ctx.fillRect(px - Math.floor(sz / 2), py - Math.floor(sz / 2), sz, sz);
  }
  ctx.restore();
}

// 绘制高清日系 Q 版像素角色（主角 / 4 套不同穿搭 NPC，四方向 × 三帧真迈腿摆臂走路动画 + 阴影）
export function drawCharacter(ctx, x, y, style, dir = "down", walkPhase = 0, options = {}, assets = null) {
  const cx = Math.round(x * 2);
  const cy = Math.round(y * 2);
  const col = DIR_COL[dir] ?? 0;

  const isMoving = Boolean(options.moving);
  const cycleIdx = isMoving ? (((Math.floor(walkPhase) % 4) + 4) % 4) : 0;
  const frame = isMoving ? WALK_CYCLE[cycleIdx] : 0;
  const isStrideFrame = frame === 1 || frame === 2;
  // 真实迈步帧配 1px 极克制轻盈起伏，保持 100% 锐利像素边缘且头部稳如泰山
  const stepBounce = isStrideFrame ? -1 : 0;

  // 接地柔和像素阴影（随抬脚迈步轻微收缩）
  drawGroundShadow(ctx, cx, cy + 1, isStrideFrame ? 13 : 15, 5, options.shadow || "rgba(0,0,0,0.3)");

  const drawW = 48;
  const drawH = 64;
  const dx = cx - drawW / 2;
  const dy = cy - drawH + 5 + stepBounce;

  if (options.isPlayer && assets?.player) {
    const isAnimSheet = assets.player.width >= 576;
    const sx = isAnimSheet ? (col * 3 + frame) * 48 : col * 48;
    ctx.drawImage(assets.player, sx, 0, 48, 64, dx, dy, drawW, drawH);
  } else if (!options.isPlayer && assets?.npcs) {
    const row = (style?.row ?? 0) % 4;
    const isAnimSheet = assets.npcs.width >= 576;
    const sx = isAnimSheet ? (col * 3 + frame) * 48 : col * 48;
    ctx.drawImage(assets.npcs, sx, row * 64, 48, 64, dx, dy, drawW, drawH);
  } else {
    // 素材未完成前的极简像素占位
    ctx.fillStyle = style?.shirt || "#6fffe9";
    ctx.fillRect(cx - 10, cy - 32 + stepBounce, 20, 32);
    ctx.fillStyle = style?.skin || "#ffe0c2";
    ctx.fillRect(cx - 10, cy - 48 + stepBounce, 20, 16);
  }

  // 主角头顶引导金色像素小箭头（初入店时提示玩家位置，走动几步后柔和消失）
  if (options.isPlayer && options.showMarker) {
    const floatY = Math.round(Math.sin((options.time || 0) * 5) * 3);
    const my = dy - 10 + floatY;
    ctx.fillStyle = "#2b1d17";
    ctx.fillRect(cx - 7, my - 1, 14, 5);
    ctx.fillRect(cx - 5, my + 4, 10, 4);
    ctx.fillRect(cx - 2, my + 8, 4, 3);
    ctx.fillStyle = "#ffcf56";
    ctx.fillRect(cx - 5, my + 1, 10, 3);
    ctx.fillRect(cx - 3, my + 4, 6, 3);
    ctx.fillRect(cx - 1, my + 7, 2, 2);
  }
}

// 夜间模式氛围融合光影：冷蓝夜色罩 + 机台 CRT / 台灯 / 饮料机柔和光晕投射
export function drawNightLighting(ctx, cw, ch, time, cabs, counter, decors) {
  ctx.save();
  // 1. 轻度冷蓝夜景环境色，让前景人物和家具自然融入深色地板
  ctx.fillStyle = "rgba(18, 26, 54, 0.19)";
  ctx.fillRect(0, 0, cw, ch);

  // 2. 机台 CRT 投向地板的柔和主题色屏幕微光
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < cabs.length; i += 1) {
    const cab = cabs[i];
    const cx = cab.x * 2 + cab.w;
    const cy = cab.y * 2 + cab.h * 1.15;
    const pulse = 0.85 + 0.15 * Math.sin(time * 4.2 + i * 1.4);
    const g = ctx.createRadialGradient(cx, cy, 8, cx, cy, 68);
    g.addColorStop(0, hexToRgba(cab.marqueeColor, 0.22 * pulse));
    g.addColorStop(1, hexToRgba(cab.marqueeColor, 0));
    ctx.fillStyle = g;
    ctx.fillRect(cx - 72, cy - 72, 144, 144);
  }

  // 3. 吧台小台灯照亮老板与吧台的暖金光池
  const lx = counter.x * 2 + counter.w * 1.55;
  const ly = counter.y * 2 + 28;
  const lg = ctx.createRadialGradient(lx, ly, 10, lx, ly, 128);
  lg.addColorStop(0, "rgba(255, 214, 118, 0.24)");
  lg.addColorStop(0.5, "rgba(255, 186, 86, 0.10)");
  lg.addColorStop(1, "rgba(255, 160, 60, 0)");
  ctx.fillStyle = lg;
  ctx.fillRect(lx - 130, ly - 130, 260, 260);

  // 4. 饮料贩卖机柔光
  const vending = decors.find((d) => d.type === "vending");
  if (vending) {
    const vx = vending.x * 2 + vending.w;
    const vy = vending.y * 2 + vending.h * 0.9;
    const vg = ctx.createRadialGradient(vx, vy, 8, vx, vy, 76);
    vg.addColorStop(0, "rgba(186, 236, 255, 0.18)");
    vg.addColorStop(1, "rgba(120, 200, 255, 0)");
    ctx.fillStyle = vg;
    ctx.fillRect(vx - 80, vy - 80, 160, 160);
  }

  ctx.restore();
}

function hexToRgba(hex, alpha) {
  const clean = String(hex || "#ffffff").replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) || 255;
  const g = parseInt(clean.slice(2, 4), 16) || 255;
  const b = parseInt(clean.slice(4, 6), 16) || 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

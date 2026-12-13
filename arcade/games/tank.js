// 经典 FC 像素坦克大战（丝滑拐角滑动、宽幅炸砖开路、点射零哑火、出生星光预告与道具掉落）

const GRID = 26; // 13x13 大格拆成 26x26 半砖
const TILE = 14;
const SIZE = GRID * TILE; // 364x364

const T_EMPTY = 0;
const T_BRICK = 1;
const T_STEEL = 2;
const T_BUSH = 3;
const T_WATER = 4;
const T_BASE = 9;

// 3 套经典手工关卡（13x13 蓝图；底部基地护墙由 setBaseRing 统一砌标准单层红砖）
// .=空, #=红砖, @=钢墙, %=草丛, ~=水域, B=基地
const STAGE_MAPS = [
  [
    ".............",
    ".#.#.#.#.#.#.",
    ".#.#.#.#.#.#.",
    ".#.#.#@#.#.#.",
    ".#.#.....#.#.",
    "....##.##....",
    "#..~.....~..#",
    ".%.#.#.#.#.%.",
    ".#.#.###.#.#.",
    ".#.#.#.#.#.#.",
    ".#.........#.",
    ".............",
    "......B......",
  ],
  [
    ".............",
    "..#..@@@..#..",
    ".##..#.#..##.",
    ".##.......##.",
    "..%..###..%..",
    "~~...#.#...~~",
    ".....@@@.....",
    ".##..% %..##.",
    ".#...###...#.",
    ".#.#.....#.#.",
    "....##.##....",
    ".............",
    "......B......",
  ],
  [
    ".............",
    ".###.....###.",
    ".#.%..@..%.#.",
    ".#...###...#.",
    "...~.#.#.~...",
    ".@.~.....~.@.",
    ".....###.....",
    ".##..~ ~..##.",
    ".##.%...%.##.",
    "..#..###..#..",
    ".#.........#.",
    ".............",
    "......B......",
  ],
];

const DIRS = {
  up: { dx: 0, dy: -1 },
  down: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
};
const DIR_NAMES = ["up", "down", "left", "right"];
const DIR_IDX = { up: 0, down: 1, left: 2, right: 3 };
const POWERUP_IDX = { star: 0, freeze: 1, armor: 2, bomb: 3 };

export function mountGame(canvas, api) {
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;

  // 加载 16-bit 坦克大战全套像素精灵表
  let sprite = null;
  const spriteImg = new Image();
  spriteImg.decoding = "async";
  spriteImg.onload = () => {
    sprite = spriteImg;
  };
  const assetUrl = api.assetUrl || ((p) => p);
  const ver = encodeURIComponent(api.version || "1");
  spriteImg.src = assetUrl(`arcade/assets/game-tank.png?v=${ver}`);

  let map = [];
  let stage = 1;
  let score = 0;
  let lives = 3;
  let paused = false;
  let gameOver = false;
  let stageClearTimer = 0;
  let baseDestroyed = false;
  let freezeTimer = 0;
  let baseArmorTimer = 0;

  let player = null;
  let enemies = [];
  let spawnIndicators = [];
  let bullets = [];
  let explosions = [];
  let powerups = [];
  let spawnQueue = 0;
  let spawnTimer = 0;
  let spawnSlot = 0;

  const held = { up: false, down: false, left: false, right: false, fire: false };
  const dirStack = [];
  let fireQueued = false;

  function clearInputs() {
    held.up = held.down = held.left = held.right = held.fire = false;
    dirStack.length = 0;
    fireQueued = false;
  }

  function setBaseRing(tileType) {
    const ring = [
      [11, 23], [12, 23], [13, 23], [14, 23],
      [11, 24], [14, 24],
      [11, 25], [14, 25],
    ];
    for (const [cx, cy] of ring) {
      map[cy][cx] = tileType;
    }
  }

  function buildMap(stageIndex) {
    map = Array.from({ length: GRID }, () => Array(GRID).fill(T_EMPTY));
    const blueprint = STAGE_MAPS[(stageIndex - 1) % STAGE_MAPS.length];
    for (let r = 0; r < 13; r += 1) {
      for (let c = 0; c < 13; c += 1) {
        const ch = blueprint[r][c] || ".";
        let val = T_EMPTY;
        if (ch === "#") val = T_BRICK;
        else if (ch === "@") val = T_STEEL;
        else if (ch === "%") val = T_BUSH;
        else if (ch === "~") val = T_WATER;
        else if (ch === "B") val = T_BASE;
        for (let dr = 0; dr < 2; dr += 1) {
          for (let dc = 0; dc < 2; dc += 1) {
            map[r * 2 + dr][c * 2 + dc] = val;
          }
        }
      }
    }
    setBaseRing(T_BRICK);
    // 清理玩家与敌方出生点
    const clearZones = [[0, 0], [12, 0], [24, 0], [8, 24], [16, 24]];
    for (const [zx, zy] of clearZones) {
      for (let dy = 0; dy < 2; dy += 1) {
        for (let dx = 0; dx < 2; dx += 1) {
          map[zy + dy][zx + dx] = T_EMPTY;
        }
      }
    }
  }

  function spawnPlayer() {
    player = {
      x: 8 * TILE + 2,
      y: 24 * TILE + 2,
      size: 24,
      dir: "up",
      speed: 102,
      cooldown: 0,
      shield: 3.0,
      power: 1,
      trackAnim: 0,
    };
  }

  function updateHud() {
    api.setScore(score);
    const remain = spawnQueue + spawnIndicators.length + enemies.length;
    api.setMeta(`第 ${stage} 关 · 敌坦 ${remain} · ♥${lives}`);
  }

  function startStage(stageNum) {
    stage = stageNum;
    buildMap(stage);
    enemies = [];
    spawnIndicators = [];
    bullets = [];
    explosions = [];
    powerups = [];
    baseDestroyed = false;
    freezeTimer = 0;
    baseArmorTimer = 0;
    stageClearTimer = 0;
    spawnQueue = 10 + Math.min(10, (stage - 1) * 2);
    spawnTimer = 0.5;
    spawnPlayer();
    updateHud();
  }

  function restart() {
    clearInputs();
    score = 0;
    lives = 3;
    paused = false;
    gameOver = false;
    startStage(1);
    api.setPaused?.(false);
    api.sfx.coin();
  }

  function spawnExplosion(x, y, _color = "#ffcf56", count = 12) {
    const big = count >= 14;
    const huge = count >= 22;
    const size = huge ? 40 : big ? 30 : 18;
    const maxLife = huge ? 0.48 : big ? 0.36 : 0.22;
    explosions.push({ x, y, size, life: maxLife, maxLife });
  }

  function boxesOverlap(ax, ay, as, bx, by, bs) {
    return ax < bx + bs && ax + as > bx && ay < by + bs && ay + as > by;
  }

  function rectBlockedForTank(x, y, size, ignoreTank = null) {
    if (x < 0 || y < 0 || x + size > SIZE || y + size > SIZE) return true;
    const minC = Math.floor(x / TILE);
    const maxC = Math.floor((x + size - 0.01) / TILE);
    const minR = Math.floor(y / TILE);
    const maxR = Math.floor((y + size - 0.01) / TILE);
    for (let r = minR; r <= maxR; r += 1) {
      for (let c = minC; c <= maxC; c += 1) {
        const t = map[r]?.[c];
        if (t === T_BRICK || t === T_STEEL || t === T_WATER || t === T_BASE) {
          return true;
        }
      }
    }

    const others = player && ignoreTank !== player ? [player, ...enemies] : enemies;
    for (const o of others) {
      if (o === ignoreTank) continue;
      if (boxesOverlap(x, y, size, o.x, o.y, o.size)) {
        // 如果本来就擦边重叠，允许朝远离彼此的方向脱身，杜绝互卡死锁
        if (ignoreTank && boxesOverlap(ignoreTank.x, ignoreTank.y, ignoreTank.size, o.x, o.y, o.size)) {
          const curDist = Math.hypot(ignoreTank.x - o.x, ignoreTank.y - o.y);
          const nextDist = Math.hypot(x - o.x, y - o.y);
          if (nextDist > curDist) continue;
        }
        return true;
      }
    }
    return false;
  }

  function moveTank(tank, dir, dt) {
    tank.dir = dir;
    const v = DIRS[dir];
    const step = tank.speed * dt;
    const nx = tank.x + v.dx * step;
    const ny = tank.y + v.dy * step;

    // 1. 直接畅通就直走，不做多余吸附
    if (!rectBlockedForTank(nx, ny, tank.size, tank)) {
      tank.x = nx;
      tank.y = ny;
      tank.trackAnim += dt * 14;
      return true;
    }

    // 2. 前方只差不到一步就贴墙时，平滑贴齐边缘，避免“离墙 1.5px 隐形空气墙”
    for (let frac = 0.5; frac >= 0.15; frac -= 0.15) {
      const tx = tank.x + v.dx * step * frac;
      const ty = tank.y + v.dy * step * frac;
      if (!rectBlockedForTank(tx, ty, tank.size, tank)) {
        tank.x = tx;
        tank.y = ty;
        tank.trackAnim += dt * 14;
        return true;
      }
    }

    // 3. 经典 FC 拐角滑动辅助：若垂直偏移 ±1..10px 就能进入通道，平滑自动滑正过弯
    for (let offset = 1; offset <= 10; offset += 1) {
      for (const sign of [1, -1]) {
        const shift = offset * sign;
        const testX = v.dx !== 0 ? nx : tank.x + shift;
        const testY = v.dy !== 0 ? ny : tank.y + shift;
        if (!rectBlockedForTank(testX, testY, tank.size, tank)) {
          const slide = Math.min(offset, step * 1.25) * sign;
          const slideX = v.dx !== 0 ? tank.x : tank.x + slide;
          const slideY = v.dy !== 0 ? tank.y : tank.y + slide;
          if (!rectBlockedForTank(slideX, slideY, tank.size, tank)) {
            tank.x = slideX;
            tank.y = slideY;
            // 若偏移已很小，本帧即可同步前进一步
            const advX = tank.x + v.dx * step;
            const advY = tank.y + v.dy * step;
            if (!rectBlockedForTank(advX, advY, tank.size, tank)) {
              tank.x = advX;
              tank.y = advY;
            }
            tank.trackAnim += dt * 14;
            return true;
          }
        }
      }
    }

    return false;
  }

  function fireBullet(tank, isPlayer) {
    if (!tank) return false;
    const activeOwned = bullets.filter((b) => b.owner === tank).length;
    const maxAllowed = isPlayer ? (tank.power >= 2 ? 2 : 1) : 1;
    if (activeOwned >= maxAllowed) return false;

    const v = DIRS[tank.dir];
    const cx = tank.x + tank.size / 2;
    const cy = tank.y + tank.size / 2;
    bullets.push({
      owner: tank,
      isPlayer,
      dir: tank.dir,
      x: cx + v.dx * 13 - 2.5,
      y: cy + v.dy * 13 - 2.5,
      size: 5,
      vx: v.dx * (isPlayer ? (tank.power >= 2 ? 275 : 230) : 185),
      vy: v.dy * (isPlayer ? (tank.power >= 2 ? 275 : 230) : 185),
      power: isPlayer ? tank.power : 1,
    });
    if (isPlayer) api.sfx.shoot();
    return true;
  }

  function queueEnemySpawn() {
    if (spawnQueue <= 0 || enemies.length + spawnIndicators.length >= 4) return;
    const slots = [0, 12, 24];
    for (let tries = 0; tries < slots.length; tries += 1) {
      const sx = slots[(spawnSlot + tries) % slots.length] * TILE + 2;
      const sy = 2;
      const occupiedByIndicator = spawnIndicators.some((s) => Math.abs(s.x - sx) < 20);
      if (occupiedByIndicator || rectBlockedForTank(sx, sy, 24, null)) continue;
      spawnSlot = (spawnSlot + tries + 1) % slots.length;
      const carriesBonus = spawnQueue % 4 === 0;
      spawnQueue -= 1;
      spawnIndicators.push({ x: sx, y: sy, timer: 0.75, carriesBonus });
      updateHud();
      return;
    }
  }

  function materializeEnemy(ind) {
    if (rectBlockedForTank(ind.x, ind.y, 24, null)) {
      // 出生格被占则稍候重试，不吞敌坦计数
      ind.timer = 0.35;
      return false;
    }
    const roll = Math.random();
    let kind = "normal";
    let hp = 1;
    let speed = 56 + stage * 4;
    let points = 100;
    if (roll > 0.72) {
      kind = "armor";
      hp = 2;
      speed = 48 + stage * 3;
      points = 300;
    } else if (roll > 0.42) {
      kind = "fast";
      hp = 1;
      speed = 82 + stage * 5;
      points = 200;
    }

    enemies.push({
      x: ind.x,
      y: ind.y,
      size: 24,
      dir: "down",
      kind,
      hp,
      speed,
      points,
      carriesBonus: ind.carriesBonus,
      aiTimer: 0.7 + Math.random() * 1.4,
      fireTimer: 0.9 + Math.random() * 1.4,
      trackAnim: 0,
    });
    return true;
  }

  function spawnPowerup() {
    const types = ["star", "freeze", "armor", "bomb"];
    const type = types[Math.floor(Math.random() * types.length)];
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const c = 2 + Math.floor(Math.random() * (GRID - 4));
      const r = 3 + Math.floor(Math.random() * (GRID - 7));
      if (map[r][c] === T_EMPTY) {
        powerups.push({
          type,
          x: c * TILE,
          y: r * TILE,
          size: 20,
          life: 11,
        });
        return;
      }
    }
  }

  function applyPowerup(p) {
    api.sfx.power();
    score += 300;
    if (p.type === "star") {
      player.power = Math.min(3, player.power + 1);
    } else if (p.type === "freeze") {
      freezeTimer = 6.5;
    } else if (p.type === "armor") {
      setBaseRing(T_STEEL);
      baseArmorTimer = 11;
    } else if (p.type === "bomb") {
      api.sfx.explode();
      for (const e of enemies) {
        spawnExplosion(e.x + 12, e.y + 12, "#ff6b9a", 14);
        score += e.points;
      }
      enemies = [];
    }
    updateHud();
  }

  function hitTileAt(b) {
    const cx = b.x + b.size / 2;
    const cy = b.y + b.size / 2;
    // 子弹核心命中检测
    const minC = Math.floor(b.x / TILE);
    const maxC = Math.floor((b.x + b.size - 0.01) / TILE);
    const minR = Math.floor(b.y / TILE);
    const maxR = Math.floor((b.y + b.size - 0.01) / TILE);

    let hitBrick = false;
    let hitSteel = false;
    let hitBase = false;
    let impactRow = minR;
    let impactCol = minC;

    for (let r = minR; r <= maxR; r += 1) {
      for (let c = minC; c <= maxC; c += 1) {
        const t = map[r]?.[c];
        if (t === T_BRICK) {
          hitBrick = true;
          impactRow = r;
          impactCol = c;
        } else if (t === T_STEEL) {
          hitSteel = true;
          impactRow = r;
          impactCol = c;
        } else if (t === T_BASE) {
          hitBase = true;
        }
      }
    }

    if (hitBase) {
      baseDestroyed = true;
      gameOver = true;
      spawnExplosion(13 * TILE, 25 * TILE, "#ffcf56", 26);
      api.sfx.explode();
      api.sfx.gameOver();
      return true;
    }

    if (!hitBrick && !hitSteel) return false;

    // 经典宽幅爆破：垂直于射向扩大到约 20px，一炮同时轰掉并排两块半砖，直接开出坦克能穿过的路！
    const verticalShot = b.dir === "up" || b.dir === "down";
    const splashX0 = verticalShot ? cx - 9 : b.x;
    const splashX1 = verticalShot ? cx + 9 : b.x + b.size;
    const splashY0 = verticalShot ? b.y : cy - 9;
    const splashY1 = verticalShot ? b.y + b.size : cy + 9;

    const sc0 = Math.max(0, Math.floor(splashX0 / TILE));
    const sc1 = Math.min(GRID - 1, Math.floor(splashX1 / TILE));
    const sr0 = Math.max(0, Math.floor(splashY0 / TILE));
    const sr1 = Math.min(GRID - 1, Math.floor(splashY1 / TILE));

    let brokeSomething = false;
    for (let r = sr0; r <= sr1; r += 1) {
      for (let c = sc0; c <= sc1; c += 1) {
        const t = map[r]?.[c];
        if (t === T_BRICK) {
          map[r][c] = T_EMPTY;
          brokeSomething = true;
        } else if (t === T_STEEL && b.power >= 3) {
          map[r][c] = T_EMPTY;
          brokeSomething = true;
        }
      }
    }

    if (brokeSomething) api.sfx.brick();
    else if (hitSteel) api.sfx.hit();
    else if (map[impactRow]?.[impactCol] === T_BRICK) {
      map[impactRow][impactCol] = T_EMPTY;
      api.sfx.brick();
    }
    return true;
  }

  function update(dt) {
    if (paused || gameOver) return;

    if (stageClearTimer > 0) {
      stageClearTimer -= dt;
      if (stageClearTimer <= 0) startStage(stage + 1);
      return;
    }

    if (freezeTimer > 0) freezeTimer -= dt;
    if (baseArmorTimer > 0) {
      baseArmorTimer -= dt;
      if (baseArmorTimer <= 0 && !baseDestroyed) setBaseRing(T_BRICK);
    }

    // 敌坦刷新与出生星光倒计时
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      queueEnemySpawn();
      spawnTimer = 2.6;
    }
    for (let i = spawnIndicators.length - 1; i >= 0; i -= 1) {
      const ind = spawnIndicators[i];
      ind.timer -= dt;
      if (ind.timer <= 0 && materializeEnemy(ind)) {
        spawnIndicators.splice(i, 1);
        updateHud();
      }
    }

    // 玩家移动与开火（含点射队列，绝不哑火）
    if (player) {
      if (player.shield > 0) player.shield -= dt;
      if (player.cooldown > 0) player.cooldown -= dt;

      const activeDir = dirStack[dirStack.length - 1];
      if (activeDir && held[activeDir]) {
        moveTank(player, activeDir, dt);
      }
      if ((held.fire || fireQueued) && player.cooldown <= 0) {
        if (fireBullet(player, true)) {
          player.cooldown = 0.22;
        }
        fireQueued = false;
      }
    }

    // 敌坦 AI
    if (freezeTimer <= 0) {
      for (const e of enemies) {
        e.aiTimer -= dt;
        e.fireTimer -= dt;
        const moved = moveTank(e, e.dir, dt);
        if (!moved || e.aiTimer <= 0) {
          const choices = Math.random() < 0.35 ? ["down", "left", "right"] : DIR_NAMES;
          e.dir = choices[Math.floor(Math.random() * choices.length)];
          e.aiTimer = 0.7 + Math.random() * 1.6;
        }
        if (e.fireTimer <= 0) {
          fireBullet(e, false);
          e.fireTimer = 1.2 + Math.random() * 1.5;
        }
      }
    }

    // 子弹更新与碰撞
    for (let i = bullets.length - 1; i >= 0; i -= 1) {
      const b = bullets[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      if (b.x < 0 || b.y < 0 || b.x + b.size > SIZE || b.y + b.size > SIZE) {
        spawnExplosion(b.x, b.y, "#cbd5e1", 5);
        bullets.splice(i, 1);
        continue;
      }

      if (hitTileAt(b)) {
        spawnExplosion(b.x + 2, b.y + 2, "#ff9f43", 6);
        bullets.splice(i, 1);
        continue;
      }

      // 子弹互撞抵消
      let cancelled = false;
      for (let j = i - 1; j >= 0; j -= 1) {
        const o = bullets[j];
        if (o.isPlayer === b.isPlayer) continue;
        if (boxesOverlap(b.x, b.y, b.size, o.x, o.y, o.size)) {
          bullets.splice(i, 1);
          bullets.splice(j, 1);
          i -= 1;
          cancelled = true;
          break;
        }
      }
      if (cancelled) continue;

      // 命中敌坦
      if (b.isPlayer) {
        let hitEnemy = false;
        for (let ei = enemies.length - 1; ei >= 0; ei -= 1) {
          const e = enemies[ei];
          if (boxesOverlap(b.x, b.y, b.size, e.x, e.y, e.size)) {
            hitEnemy = true;
            e.hp -= 1;
            if (e.carriesBonus) {
              e.carriesBonus = false;
              spawnPowerup();
            }
            if (e.hp <= 0) {
              score += e.points;
              spawnExplosion(e.x + 12, e.y + 12, "#ffcf56", 14);
              api.sfx.explode();
              enemies.splice(ei, 1);
              updateHud();
            } else {
              api.sfx.hit();
            }
            break;
          }
        }
        if (hitEnemy) {
          bullets.splice(i, 1);
          continue;
        }
      } else if (player && player.shield <= 0) {
        // 敌弹命中玩家
        if (boxesOverlap(b.x, b.y, b.size, player.x, player.y, player.size)) {
          bullets.splice(i, 1);
          spawnExplosion(player.x + 12, player.y + 12, "#6fffe9", 18);
          api.sfx.explode();
          lives -= 1;
          updateHud();
          if (lives <= 0) {
            player = null;
            gameOver = true;
            api.sfx.gameOver();
          } else {
            spawnPlayer();
          }
          continue;
        }
      }
    }

    // 道具拾取
    for (let i = powerups.length - 1; i >= 0; i -= 1) {
      const p = powerups[i];
      p.life -= dt;
      if (p.life <= 0) {
        powerups.splice(i, 1);
        continue;
      }
      if (player && boxesOverlap(player.x, player.y, player.size, p.x, p.y, p.size)) {
        applyPowerup(p);
        powerups.splice(i, 1);
      }
    }

    // 多帧像素爆炸动画更新
    for (let i = explosions.length - 1; i >= 0; i -= 1) {
      explosions[i].life -= dt;
      if (explosions[i].life <= 0) explosions.splice(i, 1);
    }

    // 过关判定
    if (spawnQueue === 0 && spawnIndicators.length === 0 && enemies.length === 0 && !baseDestroyed) {
      stageClearTimer = 2.0;
      api.sfx.win();
    }
  }

  function drawTankSprite(tank, typeRow, time) {
    const x = Math.round(tank.x);
    const y = Math.round(tank.y);
    const s = tank.size;
    const treadShift = Math.floor(tank.trackAnim) % 2;
    const dIdx = DIR_IDX[tank.dir] ?? 0;

    if (sprite) {
      ctx.drawImage(sprite, (dIdx * 2 + treadShift) * 24, typeRow * 24, 24, 24, x, y, s, s);
      if (tank.shield > 0) {
        const sf = Math.floor(time * 12) % 2;
        ctx.drawImage(sprite, 192 + sf * 32, 64, 28, 28, x - 2, y - 2, 28, 28);
      }
      return;
    }

    ctx.fillStyle = typeRow === 0 ? "#ffcf56" : "#cbd5e1";
    ctx.fillRect(x + 2, y + 2, s - 4, s - 4);
  }

  function draw(now) {
    const time = now / 1000;
    const waterFrame = Math.floor(time * 3.5) % 2;

    if (sprite) {
      // 铺设深邃 16-bit 战场砾石地砖与底层地形
      for (let r = 0; r < GRID; r += 1) {
        for (let c = 0; c < GRID; c += 1) {
          const t = map[r][c];
          const x = c * TILE;
          const y = r * TILE;
          if (t === T_BRICK) {
            ctx.drawImage(sprite, 16, 152, 14, 14, x, y, TILE, TILE);
          } else if (t === T_STEEL) {
            ctx.drawImage(sprite, 32, 152, 14, 14, x, y, TILE, TILE);
          } else if (t === T_WATER) {
            ctx.drawImage(sprite, 64 + waterFrame * 16, 152, 14, 14, x, y, TILE, TILE);
          } else {
            ctx.drawImage(sprite, 0, 152, 14, 14, x, y, TILE, TILE);
          }
        }
      }
    } else {
      ctx.fillStyle = "#0e151f";
      ctx.fillRect(0, 0, SIZE, SIZE);
    }

    // 底部荷包蛋基地（完整态 / 战毁废墟态精灵素材）
    const bx = 12 * TILE;
    const by = 24 * TILE;
    if (sprite) {
      ctx.drawImage(sprite, baseDestroyed ? 224 : 192, 0, 28, 28, bx, by, TILE * 2, TILE * 2);
    } else {
      ctx.fillStyle = baseDestroyed ? "#334155" : "#ffcf56";
      ctx.fillRect(bx, by, TILE * 2, TILE * 2);
    }

    // 敌坦出生星光预告（3 帧精灵动画）
    for (const ind of spawnIndicators) {
      const sf = Math.floor(time * 12) % 3;
      if (sprite) {
        ctx.drawImage(sprite, 192 + sf * 28, 96, 24, 24, Math.round(ind.x), Math.round(ind.y), 24, 24);
      }
    }

    // 玩家与敌坦（6 套涂装 × 4 方向 × 2 帧履带滚动精灵）
    if (player) {
      drawTankSprite(player, 0, time);
    }
    for (const e of enemies) {
      let typeRow = 1;
      if (e.carriesBonus && Math.floor(time * 10) % 2 === 0) {
        typeRow = 5;
      } else if (e.kind === "fast") {
        typeRow = 2;
      } else if (e.kind === "armor") {
        typeRow = e.hp > 1 ? 3 : 4;
      }
      drawTankSprite(e, typeRow, time);
    }

    // 四方向像素炮弹素材
    for (const b of bullets) {
      if (sprite) {
        const dIdx = DIR_IDX[b.dir] ?? 0;
        ctx.drawImage(sprite, dIdx * 10, 172, 8, 8, Math.round(b.x - 1.5), Math.round(b.y - 1.5), 8, 8);
      } else {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(Math.round(b.x), Math.round(b.y), b.size, b.size);
      }
    }

    // 顶层半透明灌木草丛遮挡素材
    if (sprite) {
      for (let r = 0; r < GRID; r += 1) {
        for (let c = 0; c < GRID; c += 1) {
          if (map[r][c] !== T_BUSH) continue;
          ctx.drawImage(sprite, 48, 152, 14, 14, c * TILE, r * TILE, TILE, TILE);
        }
      }
    }

    // 4 种像素徽章道具素材
    for (const p of powerups) {
      if (p.life < 3 && Math.floor(time * 10) % 2 === 0) continue;
      if (sprite) {
        const pIdx = POWERUP_IDX[p.type] ?? 0;
        ctx.drawImage(sprite, pIdx * 24, 188, 20, 20, Math.round(p.x), Math.round(p.y), p.size, p.size);
      }
    }

    // 3 帧像素爆炎与烟尘动画精灵
    if (sprite) {
      for (const exp of explosions) {
        const progress = 1 - exp.life / exp.maxLife;
        const frame = Math.min(2, Math.floor(progress * 3));
        const half = Math.floor(exp.size / 2);
        ctx.drawImage(
          sprite,
          192 + frame * 32,
          32,
          28,
          28,
          Math.round(exp.x - half),
          Math.round(exp.y - half),
          exp.size,
          exp.size
        );
      }
    }

    // 遮罩提示
    if (paused || gameOver || stageClearTimer > 0) {
      ctx.fillStyle = "rgba(10, 16, 23, 0.84)";
      ctx.fillRect(46, 128, SIZE - 92, 108);
      ctx.strokeStyle = gameOver ? "#ff6b9a" : stageClearTimer > 0 ? "#6fffe9" : "#ffcf56";
      ctx.lineWidth = 2;
      ctx.strokeRect(46, 128, SIZE - 92, 108);

      ctx.textAlign = "center";
      ctx.fillStyle = gameOver ? "#ff6b9a" : stageClearTimer > 0 ? "#6fffe9" : "#ffcf56";
      ctx.font = '24px "Silver Pixel", monospace';
      const heading = gameOver
        ? baseDestroyed
          ? "基地被毁!"
          : "GAME OVER"
        : stageClearTimer > 0
          ? `第 ${stage} 关通过!`
          : "PAUSED";
      ctx.fillText(heading, SIZE / 2, 174);
      ctx.fillStyle = "#f8f4dc";
      ctx.font = '15px "Silver Pixel", monospace';
      ctx.fillText(
        gameOver ? "按 空格 / 重开 再来一局" : stageClearTimer > 0 ? "正在进入下一关..." : "按 P / 继续 恢复战斗",
        SIZE / 2,
        212
      );
      ctx.textAlign = "left";
    }
  }

  let rafId = null;
  let lastTime = performance.now();

  function tick(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    update(dt);
    draw(now);
    rafId = requestAnimationFrame(tick);
  }

  restart();
  rafId = requestAnimationFrame(tick);

  return {
    controlsHint: "方向键 / WASD 驾驶坦克 · 空格 / J / Z 开火 · P 暂停 · 守卫底部煎蛋基地！",
    actionLabels: { a: "开火", b: "连射" },
    restart,
    togglePause() {
      if (gameOver) {
        restart();
        return false;
      }
      paused = !paused;
      if (paused) clearInputs();
      else lastTime = performance.now();
      api.setPaused?.(paused);
      api.sfx.click();
      return paused;
    },
    handleAction(action, pressed) {
      if (gameOver && pressed && (action === "a" || action === "b")) {
        restart();
        return;
      }
      if (action in DIRS) {
        held[action] = pressed;
        const idx = dirStack.indexOf(action);
        if (pressed && idx === -1) dirStack.push(action);
        else if (!pressed && idx !== -1) dirStack.splice(idx, 1);
      } else if (action === "a" || action === "b") {
        held.fire = pressed;
        if (pressed && !paused && !gameOver && stageClearTimer <= 0) {
          fireQueued = true;
        }
      }
    },
    destroy() {
      if (rafId) cancelAnimationFrame(rafId);
    },
  };
}

// 经典像素吃豆人（READY 安全起跑、即时 180° 掉头、丝滑 5.5px 预输入转弯、4 只不同性格幽灵、大力丸反杀）

const TILE = 18;
const MAZE_TEMPLATE = [
  "###################",
  "#........#........#",
  "#o##.###.#.###.##o#",
  "#.................#",
  "#.##.#.#####.#.##.#",
  "#....#...#...#....#",
  "####.### # ###.####",
  "   #.#       #.#   ",
  "####.# ##-## #.####",
  "    .  #GGG#  .    ",
  "####.# ##### #.####",
  "   #.#       #.#   ",
  "####.# ##### #.####",
  "#........#........#",
  "#.##.###.#.###.##.#",
  "#o.#.....P.....#.o#",
  "##.#.#.#####.#.#.##",
  "#....#...#...#....#",
  "#.######.#.######.#",
  "#.................#",
  "###################",
];

const ROWS = MAZE_TEMPLATE.length; // 21
const COLS = MAZE_TEMPLATE[0].length; // 19
const WIDTH = COLS * TILE; // 342
const HEIGHT = ROWS * TILE; // 378

const DIRS = {
  up: { dx: 0, dy: -1 },
  down: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
};
const OPPOSITE = { up: "down", down: "up", left: "right", right: "left" };
const DIR_LIST = ["up", "left", "down", "right"];
const PAC_DIR_IDX = { right: 0, down: 1, left: 2, up: 3 };
const EYE_DIR_IDX = { up: 0, down: 1, left: 2, right: 3 };
const GHOST_IDX = { blinky: 0, pinky: 1, inky: 2, clyde: 3 };
const MOUTH_SEQ = [0, 1, 2, 1];

export function mountGame(canvas, api) {
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;

  // 加载 16-bit 霓虹吃豆人全套精灵表（16 自动拼接圆角墙 + 4 向吃豆人 + 幽灵与眼球 + 水果）
  let sprite = null;
  const spriteImg = new Image();
  spriteImg.decoding = "async";
  spriteImg.onload = () => {
    sprite = spriteImg;
  };
  const assetUrl = api.assetUrl || ((p) => p);
  const ver = encodeURIComponent(api.version || "1");
  spriteImg.src = assetUrl(`arcade/assets/game-pacman.png?v=${ver}`);

  let grid = [];
  let pelletsLeft = 0;
  let score = 0;
  let lives = 3;
  let level = 1;
  let paused = false;
  let gameOver = false;
  let readyWaiting = true;
  let levelClearTimer = 0;
  let hurtTimer = 0;
  let frightTimer = 0;
  let eatCombo = 0;
  let fruit = null;
  let pelletsEaten = 0;
  let floatTexts = [];

  let pac = null;
  let ghosts = [];

  function isWall(c, r, allowGate = false) {
    if (r < 0 || r >= ROWS) return true;
    // 左右穿屏隧道仅在第 9 行放行
    if (c < 0 || c >= COLS) return r !== 9;
    const ch = grid[r][c];
    if (ch === "#") return true;
    if (ch === "-" && !allowGate) return true;
    return false;
  }

  function isInGhostHouse(col, row) {
    return row >= 8 && row <= 10 && col >= 7 && col <= 11;
  }

  function resetEntities() {
    pac = {
      x: 9 * TILE + TILE / 2,
      y: 15 * TILE + TILE / 2,
      dir: "left",
      nextDir: "left",
      speed: 92 + Math.min(26, (level - 1) * 6),
      mouth: 0.4,
    };

    const gSpeed = 70 + Math.min(28, (level - 1) * 7);
    ghosts = [
      { name: "blinky", color: "#ff4d6d", x: 9 * TILE + 9, y: 7 * TILE + 9, dir: "left", speed: gSpeed, release: 0, scatter: { c: 17, r: 1 } },
      { name: "pinky", color: "#ff85c0", x: 9 * TILE + 9, y: 9 * TILE + 9, dir: "up", speed: gSpeed * 0.96, release: 2.4, scatter: { c: 1, r: 1 } },
      { name: "inky", color: "#6fffe9", x: 8 * TILE + 9, y: 9 * TILE + 9, dir: "up", speed: gSpeed * 0.94, release: 4.8, scatter: { c: 17, r: 19 } },
      { name: "clyde", color: "#ff9f43", x: 10 * TILE + 9, y: 9 * TILE + 9, dir: "up", speed: gSpeed * 0.92, release: 7.2, scatter: { c: 1, r: 19 } },
    ].map((g) => ({ ...g, home: g.release > 0, eaten: false }));

    frightTimer = 0;
    eatCombo = 0;
    readyWaiting = true;
  }

  function loadLevel(lvl) {
    level = lvl;
    pelletsLeft = 0;
    pelletsEaten = 0;
    fruit = null;
    floatTexts = [];
    grid = MAZE_TEMPLATE.map((row) =>
      row.split("").map((ch) => {
        if (ch === "." || ch === "o") pelletsLeft += 1;
        return ch === "P" || ch === "G" ? " " : ch;
      })
    );
    resetEntities();
    updateHud();
  }

  function updateHud() {
    api.setScore(score);
    api.setMeta(`第 ${level} 关 · 豆子 ${pelletsLeft} · ♥${lives}`);
  }

  function restart() {
    score = 0;
    lives = 3;
    paused = false;
    gameOver = false;
    levelClearTimer = 0;
    hurtTimer = 0;
    loadLevel(1);
    api.setPaused?.(false);
    api.sfx.coin();
  }

  function addFloatText(x, y, text, color = "#6fffe9") {
    floatTexts.push({ x, y, text, color, life: 0.9 });
  }

  function wrapTunnel(entity) {
    if (entity.x < -TILE * 0.45 && entity.dir === "left") {
      entity.x = WIDTH + TILE * 0.4;
    } else if (entity.x > WIDTH + TILE * 0.45 && entity.dir === "right") {
      entity.x = -TILE * 0.4;
    }
  }

  function movePacman(dt) {
    let remaining = pac.speed * dt;
    while (remaining > 0) {
      const col = Math.floor(pac.x / TILE);
      const row = Math.floor(pac.y / TILE);
      const cx = col * TILE + TILE / 2;
      const cy = row * TILE + TILE / 2;
      const inTunnelEdge = pac.x < TILE * 0.5 || pac.x > WIDTH - TILE * 0.5;

      // 1. 允许在走廊任意位置瞬间 180° 反向掉头（隧道外边界除外防抖动）
      if (!inTunnelEdge && pac.nextDir === OPPOSITE[pac.dir]) {
        const nv = DIRS[pac.nextDir];
        if (!isWall(col + nv.dx, row + nv.dy, false) || Math.hypot(pac.x - cx, pac.y - cy) > 1) {
          pac.dir = pac.nextDir;
        }
      }

      // 2. 宽松转弯吸附（离当前格中心 5.5px 内只要目标方向通畅，立即丝滑拐弯）
      if (pac.nextDir !== pac.dir && !inTunnelEdge) {
        const nv = DIRS[pac.nextDir];
        const distX = Math.abs(pac.x - cx);
        const distY = Math.abs(pac.y - cy);
        if (distX <= 5.5 && distY <= 5.5 && !isWall(col + nv.dx, row + nv.dy, false)) {
          pac.x = cx;
          pac.y = cy;
          pac.dir = pac.nextDir;
        }
      }

      const v = DIRS[pac.dir];
      const nextCol = col + v.dx;
      const nextRow = row + v.dy;
      if (isWall(nextCol, nextRow, false)) {
        const distToCenter = Math.hypot(cx - pac.x, cy - pac.y);
        if (distToCenter <= remaining) {
          pac.x = cx;
          pac.y = cy;
        } else {
          pac.x += Math.sign(cx - pac.x) * remaining;
          pac.y += Math.sign(cy - pac.y) * remaining;
        }
        break;
      }

      const step = Math.min(remaining, 2.2);
      pac.x += v.dx * step;
      pac.y += v.dy * step;
      // 保持沿当前走廊中线对齐，杜绝累积偏移
      if (v.dx !== 0) pac.y = cy;
      else pac.x = cx;

      remaining -= step;
      wrapTunnel(pac);
    }
  }

  function moveGhost(g, dt, speed) {
    let remaining = speed * dt;
    while (remaining > 0) {
      const col = Math.floor(g.x / TILE);
      const row = Math.floor(g.y / TILE);
      const cx = col * TILE + TILE / 2;
      const cy = row * TILE + TILE / 2;
      const allowGate = isInGhostHouse(col, row) || g.eaten;

      const nearCenter = Math.abs(g.x - cx) < 1.8 && Math.abs(g.y - cy) < 1.8;
      if (nearCenter && col >= 0 && col < COLS) {
        const picked = chooseGhostDirection(g, col, row);
        if (picked) {
          if (picked !== g.dir) {
            g.x = cx;
            g.y = cy;
          }
          g.dir = picked;
        }
      }

      const v = DIRS[g.dir];
      if (isWall(col + v.dx, row + v.dy, allowGate)) {
        const distToCenter = Math.hypot(cx - g.x, cy - g.y);
        if (distToCenter <= remaining) {
          g.x = cx;
          g.y = cy;
        } else {
          g.x += Math.sign(cx - g.x) * remaining;
          g.y += Math.sign(cy - g.y) * remaining;
        }
        break;
      }

      const step = Math.min(remaining, 2.2);
      g.x += v.dx * step;
      g.y += v.dy * step;
      remaining -= step;
      wrapTunnel(g);
    }
  }

  function chooseGhostDirection(g, col, row) {
    const inHouse = isInGhostHouse(col, row);
    const allowGate = inHouse || g.eaten;

    let targetC = Math.floor(pac.x / TILE);
    let targetR = Math.floor(pac.y / TILE);

    if (g.eaten) {
      targetC = 9;
      targetR = 9;
      if (col === 9 && row === 9) {
        g.eaten = false;
        g.release = 1.2;
        g.home = true;
        return "up";
      }
    } else if (inHouse) {
      targetC = 9;
      targetR = 7;
    } else if (frightTimer > 0) {
      const candidates = DIR_LIST.filter((d) => {
        if (d === OPPOSITE[g.dir]) return false;
        return !isWall(col + DIRS[d].dx, row + DIRS[d].dy, false);
      });
      if (candidates.length) {
        return candidates[Math.floor(Math.random() * candidates.length)];
      }
      return OPPOSITE[g.dir];
    } else {
      const pv = DIRS[pac.dir];
      if (g.name === "pinky") {
        targetC += pv.dx * 4;
        targetR += pv.dy * 4;
      } else if (g.name === "inky") {
        targetC += pv.dx * 2 + (Math.random() < 0.2 ? 3 : -2);
        targetR += pv.dy * 2;
      } else if (g.name === "clyde") {
        if (Math.hypot(col - targetC, row - targetR) < 5) {
          targetC = g.scatter.c;
          targetR = g.scatter.r;
        }
      }
    }

    let bestDir = null;
    let bestDist = Infinity;
    for (const d of DIR_LIST) {
      if (d === OPPOSITE[g.dir] && !inHouse) continue;
      const nc = col + DIRS[d].dx;
      const nr = row + DIRS[d].dy;
      if (isWall(nc, nr, allowGate)) continue;
      const dist = (nc - targetC) ** 2 + (nr - targetR) ** 2;
      if (dist < bestDist) {
        bestDist = dist;
        bestDir = d;
      }
    }
    return bestDir || OPPOSITE[g.dir];
  }

  function update(dt) {
    if (paused || gameOver) return;

    for (let i = floatTexts.length - 1; i >= 0; i -= 1) {
      floatTexts[i].y -= 24 * dt;
      floatTexts[i].life -= dt;
      if (floatTexts[i].life <= 0) floatTexts.splice(i, 1);
    }

    if (levelClearTimer > 0) {
      levelClearTimer -= dt;
      if (levelClearTimer <= 0) loadLevel(level + 1);
      return;
    }

    if (hurtTimer > 0) {
      hurtTimer -= dt;
      if (hurtTimer <= 0) {
        if (lives <= 0) {
          gameOver = true;
        } else {
          resetEntities();
        }
      }
      return;
    }

    // READY 等待状态：等待玩家按下任意方向键再正式出发，不再开局挂机秒死
    if (readyWaiting) return;

    if (frightTimer > 0) {
      frightTimer = Math.max(0, frightTimer - dt);
    }

    const prevX = pac.x;
    const prevY = pac.y;
    movePacman(dt);
    if (Math.hypot(pac.x - prevX, pac.y - prevY) > 0.05) {
      pac.mouth += dt * 15;
    }

    // 吃豆与大力丸
    const pc = Math.floor(pac.x / TILE);
    const pr = Math.floor(pac.y / TILE);
    if (pr >= 0 && pr < ROWS && pc >= 0 && pc < COLS) {
      const cell = grid[pr][pc];
      if (cell === ".") {
        grid[pr][pc] = " ";
        pelletsLeft -= 1;
        pelletsEaten += 1;
        score += 10;
        api.sfx.eat();
        updateHud();
      } else if (cell === "o") {
        grid[pr][pc] = " ";
        pelletsLeft -= 1;
        pelletsEaten += 1;
        score += 50;
        frightTimer = Math.max(4.8, 8.5 - (level - 1) * 0.6);
        eatCombo = 0;
        ghosts.forEach((g) => {
          const gc = Math.floor(g.x / TILE);
          const gr = Math.floor(g.y / TILE);
          if (!g.eaten && !g.home && !isInGhostHouse(gc, gr)) {
            g.dir = OPPOSITE[g.dir];
          }
        });
        api.sfx.power();
        updateHud();
      }

      if (pelletsEaten === 55 && !fruit) {
        fruit = { x: 9 * TILE + 9, y: 11 * TILE + 9, life: 10 };
      }
    }

    // 奖励樱桃
    if (fruit) {
      fruit.life -= dt;
      if (Math.hypot(pac.x - fruit.x, pac.y - fruit.y) < 12) {
        score += 300;
        addFloatText(fruit.x, fruit.y, "+300", "#ffcf56");
        api.sfx.power();
        fruit = null;
        updateHud();
      } else if (fruit.life <= 0) {
        fruit = null;
      }
    }

    // 幽灵更新与碰撞
    for (const g of ghosts) {
      if (g.home) {
        g.release -= dt;
        if (g.release <= 0) g.home = false;
        continue;
      }
      const sp = g.eaten ? g.speed * 1.6 : frightTimer > 0 ? g.speed * 0.58 : g.speed;
      moveGhost(g, dt, sp);

      const dist = Math.hypot(pac.x - g.x, pac.y - g.y);
      if (dist < 11.5 && !g.eaten) {
        if (frightTimer > 0) {
          g.eaten = true;
          eatCombo += 1;
          const bonus = 200 * (2 ** Math.min(3, eatCombo - 1));
          score += bonus;
          addFloatText(g.x, g.y, `+${bonus}`, "#6fffe9");
          api.sfx.lineClear(2);
          updateHud();
        } else {
          lives -= 1;
          api.sfx.gameOver();
          updateHud();
          if (lives <= 0) {
            gameOver = true;
          } else {
            hurtTimer = 0.85;
          }
          return;
        }
      }
    }

    if (pelletsLeft <= 0) {
      levelClearTimer = 1.8;
      api.sfx.win();
    }
  }

  function wallTileMask(c, r) {
    let mask = 0;
    if (r > 0 && grid[r - 1][c] === "#") mask |= 1;
    if (c < COLS - 1 && grid[r][c + 1] === "#") mask |= 2;
    if (r < ROWS - 1 && grid[r + 1][c] === "#") mask |= 4;
    if (c > 0 && grid[r][c - 1] === "#") mask |= 8;
    return mask;
  }

  function drawGhost(g, time) {
    const x = Math.round(g.x - 9);
    const y = Math.round(g.y - 9);
    const frightened = frightTimer > 0 && !g.eaten;
    const blinkWhite = frightened && frightTimer < 2.2 && Math.floor(time * 10) % 2 === 0;
    const wave = Math.floor(time * 9) % 2;

    if (sprite) {
      if (g.eaten) {
        const eIdx = EYE_DIR_IDX[g.dir] ?? 0;
        ctx.drawImage(sprite, (12 + eIdx) * 18, 36, 18, 18, x, y, 18, 18);
      } else if (frightened) {
        const gi = blinkWhite ? 5 : 4;
        ctx.drawImage(sprite, (gi * 2 + wave) * 18, 36, 18, 18, x, y, 18, 18);
      } else {
        const gi = GHOST_IDX[g.name] ?? 0;
        const eIdx = EYE_DIR_IDX[g.dir] ?? 0;
        ctx.drawImage(sprite, (gi * 2 + wave) * 18, 36, 18, 18, x, y, 18, 18);
        ctx.drawImage(sprite, (12 + eIdx) * 18, 36, 18, 18, x, y, 18, 18);
      }
      return;
    }

    ctx.fillStyle = frightened ? "#2563eb" : g.color;
    ctx.fillRect(x + 2, y + 2, 14, 14);
  }

  function draw(now) {
    const time = now / 1000;
    ctx.fillStyle = "#090f18";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    const powerFrame = Math.floor(time * 6) % 2;

    // 迷宫底图、自动拼接圆角霓虹墙、粉门与豆子素材
    for (let r = 0; r < ROWS; r += 1) {
      for (let c = 0; c < COLS; c += 1) {
        const ch = grid[r][c];
        const x = c * TILE;
        const y = r * TILE;
        if (sprite) {
          ctx.drawImage(sprite, 18, 54, 18, 18, x, y, TILE, TILE);
          if (ch === "#") {
            const mask = wallTileMask(c, r);
            ctx.drawImage(sprite, mask * 18, 0, 18, 18, x, y, TILE, TILE);
          } else if (ch === "-") {
            ctx.drawImage(sprite, 12 * 18, 18, 18, 18, x, y, TILE, TILE);
          } else if (ch === ".") {
            ctx.drawImage(sprite, 13 * 18, 18, 18, 18, x, y, TILE, TILE);
          } else if (ch === "o") {
            ctx.drawImage(sprite, (14 + powerFrame) * 18, 18, 18, 18, x, y, TILE, TILE);
          }
        } else if (ch === "#") {
          ctx.fillStyle = "#172b52";
          ctx.fillRect(x + 1, y + 1, TILE - 2, TILE - 2);
        }
      }
    }

    // 樱桃水果素材
    if (fruit && sprite) {
      ctx.drawImage(sprite, 0, 54, 18, 18, Math.round(fruit.x - 9), Math.round(fruit.y - 9), 18, 18);
    }

    // 吃豆人四方向 × 三帧张嘴精灵素材
    if (pac && (hurtTimer <= 0 || Math.floor(time * 16) % 2 === 0)) {
      if (sprite) {
        const dIdx = PAC_DIR_IDX[pac.dir] ?? 0;
        const mFrame = readyWaiting ? 1 : MOUTH_SEQ[Math.floor(pac.mouth * 1.4) % 4];
        ctx.drawImage(
          sprite,
          (dIdx * 3 + mFrame) * 18,
          18,
          18,
          18,
          Math.round(pac.x - 9),
          Math.round(pac.y - 9),
          18,
          18
        );
      } else {
        ctx.fillStyle = "#ffcf56";
        ctx.fillRect(Math.round(pac.x - 7), Math.round(pac.y - 7), 14, 14);
      }
    }

    // 4 只幽灵
    for (const g of ghosts) drawGhost(g, time);

    // 飘分文字
    ctx.font = '14px "Silver Pixel", monospace';
    ctx.textAlign = "center";
    for (const ft of floatTexts) {
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }

    // READY 开跑提示
    if (readyWaiting && !paused && !gameOver && hurtTimer <= 0 && levelClearTimer <= 0) {
      ctx.fillStyle = "rgba(10, 16, 23, 0.86)";
      ctx.fillRect(62, 198, WIDTH - 124, 48);
      ctx.strokeStyle = "#ffcf56";
      ctx.lineWidth = 2;
      ctx.strokeRect(62, 198, WIDTH - 124, 48);
      ctx.fillStyle = "#ffcf56";
      ctx.font = '16px "Silver Pixel", monospace';
      ctx.fillText("READY! 按方向键出发", WIDTH / 2, 228);
    }

    // 暂停 / 结束 / 过关遮罩
    if (paused || gameOver || levelClearTimer > 0) {
      ctx.fillStyle = "rgba(10, 16, 23, 0.84)";
      ctx.fillRect(42, 132, WIDTH - 84, 108);
      ctx.strokeStyle = gameOver ? "#ff6b9a" : levelClearTimer > 0 ? "#6fffe9" : "#ffcf56";
      ctx.lineWidth = 2;
      ctx.strokeRect(42, 132, WIDTH - 84, 108);

      ctx.fillStyle = gameOver ? "#ff6b9a" : levelClearTimer > 0 ? "#6fffe9" : "#ffcf56";
      ctx.font = '24px "Silver Pixel", monospace';
      ctx.fillText(
        gameOver ? "GAME OVER" : levelClearTimer > 0 ? `第 ${level} 关清空!` : "PAUSED",
        WIDTH / 2,
        178
      );
      ctx.fillStyle = "#f8f4dc";
      ctx.font = '15px "Silver Pixel", monospace';
      ctx.fillText(
        gameOver ? "按 空格 / 重开 再来一局" : levelClearTimer > 0 ? "准备进入下一关..." : "按 P / 继续 恢复追逐",
        WIDTH / 2,
        214
      );
    }
    ctx.textAlign = "left";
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

  function togglePause() {
    if (gameOver) {
      restart();
      return false;
    }
    paused = !paused;
    if (!paused) lastTime = performance.now();
    api.setPaused?.(paused);
    api.sfx.click();
    return paused;
  }

  restart();
  rafId = requestAnimationFrame(tick);

  return {
    controlsHint: "方向键 / WASD 控制移动与转弯（支持提前拐弯与随时掉头）· P 暂停 · 吃大力丸反杀幽灵！",
    actionLabels: { a: "暂停", b: "重开" },
    restart,
    togglePause,
    handleAction(action, pressed) {
      if (!pressed) return;
      if (gameOver && (action === "a" || action === "b")) {
        restart();
        return;
      }
      if (action in DIRS) {
        if (readyWaiting && !paused && !gameOver) {
          readyWaiting = false;
          const pc = Math.floor(pac.x / TILE);
          const pr = Math.floor(pac.y / TILE);
          const v = DIRS[action];
          if (!isWall(pc + v.dx, pr + v.dy, false)) {
            pac.dir = action;
          }
        }
        pac.nextDir = action;
      } else if (action === "a") {
        if (readyWaiting && !paused) {
          readyWaiting = false;
        } else {
          togglePause();
        }
      } else if (action === "b") {
        restart();
      }
    },
    destroy() {
      if (rafId) cancelAnimationFrame(rafId);
    },
  };
}

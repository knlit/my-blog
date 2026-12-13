// 经典像素打砖块（5 套手工像素关卡、精准圆-矩形碰撞、防水平死循环、胶囊道具与键鼠触屏三控）

const WIDTH = 360;
const HEIGHT = 400;
const BRICK_COLS = 10;
const BRICK_W = 32;
const BRICK_H = 14;
const BRICK_GAP = 2;
const BRICK_OFFSET_X = Math.floor((WIDTH - (BRICK_COLS * BRICK_W + (BRICK_COLS - 1) * BRICK_GAP)) / 2);
const BRICK_OFFSET_Y = 44;

// 1=普通砖, 2=银砖(2血), 3=金砖(3血), .=空
const LEVELS = [
  [
    "1111111111",
    "1211111121",
    "1111111111",
    "1112222111",
    "1111111111",
  ],
  [
    "..222222..",
    ".11111111.",
    "1122112211",
    "1111331111",
    ".11111111.",
    "..11..11..",
  ],
  [
    ".11....11.",
    "1221..1221",
    "1232112321",
    "1122222211",
    ".11122111.",
    "..111111..",
    "...1111...",
  ],
  [
    "2121212121",
    "1212121212",
    "2131213121",
    "1212321212",
    "2121212121",
    "1111111111",
  ],
  [
    "..1....1..",
    "...1..1...",
    "..222222..",
    ".22322322.",
    "2222222222",
    "2.222222.2",
    "2.2....2.2",
    "...1111...",
  ],
];

const ROW_COLORS = ["#ff6b9a", "#ff9f43", "#ffcf56", "#7ce68f", "#6fffe9", "#5ec9ff", "#c084fc", "#f472b6"];
const CAP_IDX = { wide: 0, multi: 1, slow: 2, life: 3 };

export function mountGame(canvas, api) {
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;

  // 加载 16-bit 科幻打砖块全套精灵表
  let sprite = null;
  const spriteImg = new Image();
  spriteImg.decoding = "async";
  spriteImg.onload = () => {
    sprite = spriteImg;
  };
  const assetUrl = api.assetUrl || ((p) => p);
  const ver = encodeURIComponent(api.version || "1");
  spriteImg.src = assetUrl(`arcade/assets/game-breakout.png?v=${ver}`);

  let level = 1;
  let score = 0;
  let lives = 3;
  let paused = false;
  let gameOver = false;
  let stageClearTimer = 0;
  let combo = 0;

  let paddle = null;
  let bricks = [];
  let balls = [];
  let capsules = [];
  let particles = [];
  let wideTimer = 0;

  const held = { left: false, right: false };

  function clearInputs() {
    held.left = false;
    held.right = false;
  }

  function clampBallVelocity(b) {
    const speed = Math.min(340, Math.max(220, Math.hypot(b.vx, b.vy)));
    // 防止球弹成接近水平线导致卡在顶部来回横跳
    const minVy = 110;
    if (Math.abs(b.vy) < minVy) {
      const signY = b.vy >= 0 ? 1 : -1;
      const signX = b.vx >= 0 ? 1 : -1;
      b.vy = signY * minVy;
      b.vx = signX * Math.sqrt(Math.max(100, speed * speed - minVy * minVy));
    }
  }

  function spawnBall(stuck = true) {
    balls.push({
      x: paddle.x + paddle.w / 2,
      y: paddle.y - 6,
      r: 5,
      vx: (Math.random() < 0.5 ? -1 : 1) * 140,
      vy: -(215 + Math.min(70, (level - 1) * 15)),
      stuck,
    });
  }

  function loadLevel(lvl) {
    level = lvl;
    const map = LEVELS[(lvl - 1) % LEVELS.length];
    bricks = [];
    capsules = [];
    particles = [];
    balls = [];
    wideTimer = 0;
    combo = 0;

    for (let r = 0; r < map.length; r += 1) {
      for (let c = 0; c < BRICK_COLS; c += 1) {
        const ch = map[r][c];
        if (!ch || ch === ".") continue;
        const hp = Number(ch) || 1;
        bricks.push({
          x: BRICK_OFFSET_X + c * (BRICK_W + BRICK_GAP),
          y: BRICK_OFFSET_Y + r * (BRICK_H + BRICK_GAP),
          w: BRICK_W,
          h: BRICK_H,
          hp,
          maxHp: hp,
          rowIdx: r % 8,
          color: hp === 3 ? "#ffcf56" : hp === 2 ? "#cbd5e1" : ROW_COLORS[r % ROW_COLORS.length],
        });
      }
    }

    paddle = {
      x: WIDTH / 2 - 38,
      y: HEIGHT - 28,
      baseW: 76,
      w: 76,
      h: 10,
      speed: 290,
    };
    spawnBall(true);
    updateHud();
  }

  function updateHud() {
    api.setScore(score);
    api.setMeta(`第 ${level} 关 · 砖块 ${bricks.length} · ♥${lives}`);
  }

  function restart() {
    clearInputs();
    score = 0;
    lives = 3;
    paused = false;
    gameOver = false;
    stageClearTimer = 0;
    loadLevel(1);
    api.setPaused?.(false);
    api.sfx.coin();
  }

  function launchStuckBalls() {
    let launched = false;
    for (const b of balls) {
      if (b.stuck) {
        b.stuck = false;
        launched = true;
      }
    }
    if (launched) api.sfx.bounce();
  }

  function getBrickSpritePos(br) {
    if (br.maxHp === 3) {
      return { sx: br.hp >= 3 ? 64 : br.hp === 2 ? 96 : 128, sy: 16 };
    }
    if (br.maxHp === 2) {
      return { sx: br.hp >= 2 ? 0 : 32, sy: 16 };
    }
    return { sx: (br.rowIdx % 8) * 32, sy: 0 };
  }

  function spawnParticles(br) {
    const cx = br.x + br.w / 2;
    const cy = br.y + br.h / 2;
    const spPos = getBrickSpritePos(br);
    for (let i = 0; i < 8; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const sp = 40 + Math.random() * 95;
      particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.34,
        color: br.color,
        sx: spPos.sx + 4 + (i % 4) * 6,
        sy: spPos.sy + 3 + Math.floor(i / 4) * 4,
      });
    }
  }

  function maybeDropCapsule(x, y) {
    if (Math.random() > 0.22) return;
    const pool = ["wide", "multi", "slow", "life"];
    const type = pool[Math.floor(Math.random() * pool.length)];
    capsules.push({ x: x - 11, y, w: 22, h: 10, vy: 115, type });
  }

  function applyCapsule(cap) {
    api.sfx.power();
    score += 150;
    if (cap.type === "wide") {
      wideTimer = 11;
      paddle.w = 112;
      paddle.x = Math.min(WIDTH - paddle.w - 4, Math.max(4, paddle.x - 18));
    } else if (cap.type === "multi") {
      const source = balls[0];
      if (source && balls.length < 5) {
        source.stuck = false;
        const sp = Math.max(225, Math.hypot(source.vx, source.vy));
        const baseAngle = Math.atan2(source.vx, -Math.abs(source.vy));
        for (const delta of [-0.4, 0.4]) {
          const ang = Math.max(-1.05, Math.min(1.05, baseAngle + delta));
          const nb = {
            ...source,
            vx: Math.sin(ang) * sp,
            vy: -Math.cos(ang) * sp,
          };
          clampBallVelocity(nb);
          balls.push(nb);
        }
      }
    } else if (cap.type === "slow") {
      for (const b of balls) {
        b.vx *= 0.8;
        b.vy *= 0.8;
        clampBallVelocity(b);
      }
    } else if (cap.type === "life") {
      lives = Math.min(5, lives + 1);
    }
    updateHud();
  }

  function update(dt) {
    if (paused || gameOver) return;

    if (stageClearTimer > 0) {
      stageClearTimer -= dt;
      if (stageClearTimer <= 0) loadLevel(level + 1);
      return;
    }

    if (wideTimer > 0) {
      wideTimer -= dt;
      if (wideTimer <= 0) {
        const center = paddle.x + paddle.w / 2;
        paddle.w = paddle.baseW;
        paddle.x = Math.min(WIDTH - paddle.w - 4, Math.max(4, center - paddle.w / 2));
      }
    }

    if (held.left) paddle.x -= paddle.speed * dt;
    if (held.right) paddle.x += paddle.speed * dt;
    paddle.x = Math.max(4, Math.min(WIDTH - paddle.w - 4, paddle.x));

    // 球体更新与精准碰撞
    for (let bi = balls.length - 1; bi >= 0; bi -= 1) {
      const b = balls[bi];
      if (b.stuck) {
        b.x = paddle.x + paddle.w / 2;
        b.y = paddle.y - b.r - 1;
        continue;
      }

      b.x += b.vx * dt;
      b.y += b.vy * dt;

      // 左右顶壁反弹
      if (b.x - b.r < 4) {
        b.x = 4 + b.r;
        b.vx = Math.abs(b.vx);
        clampBallVelocity(b);
        api.sfx.bounce();
      } else if (b.x + b.r > WIDTH - 4) {
        b.x = WIDTH - 4 - b.r;
        b.vx = -Math.abs(b.vx);
        clampBallVelocity(b);
        api.sfx.bounce();
      }
      if (b.y - b.r < 4) {
        b.y = 4 + b.r;
        b.vy = Math.abs(b.vy);
        clampBallVelocity(b);
        api.sfx.bounce();
      }

      // 球拍碰撞（按击中位置微调反射角度）
      if (
        b.vy > 0 &&
        b.y + b.r >= paddle.y &&
        b.y - b.r <= paddle.y + paddle.h &&
        b.x + b.r >= paddle.x &&
        b.x - b.r <= paddle.x + paddle.w
      ) {
        const hitRatio = Math.max(-1, Math.min(1, (b.x - (paddle.x + paddle.w / 2)) / (paddle.w / 2)));
        const speed = Math.min(340, Math.max(230, Math.hypot(b.vx, b.vy) * 1.015));
        const angle = hitRatio * 1.1;
        b.vx = Math.sin(angle) * speed;
        b.vy = -Math.cos(angle) * speed;
        b.y = paddle.y - b.r - 1;
        clampBallVelocity(b);
        combo = 0;
        api.sfx.bounce();
      }

      // 砖块精准圆-矩形碰撞
      for (let i = bricks.length - 1; i >= 0; i -= 1) {
        const br = bricks[i];
        const closestX = Math.max(br.x, Math.min(b.x, br.x + br.w));
        const closestY = Math.max(br.y, Math.min(b.y, br.y + br.h));
        const dx = b.x - closestX;
        const dy = b.y - closestY;
        if (dx * dx + dy * dy <= b.r * b.r) {
          if (Math.abs(dx) > Math.abs(dy)) {
            b.vx = dx >= 0 ? Math.abs(b.vx) : -Math.abs(b.vx);
          } else {
            b.vy = dy >= 0 ? Math.abs(b.vy) : -Math.abs(b.vy);
          }
          clampBallVelocity(b);

          br.hp -= 1;
          combo += 1;
          if (br.hp <= 0) {
            score += br.maxHp * 50 + Math.min(60, combo * 5);
            spawnParticles(br);
            maybeDropCapsule(br.x + br.w / 2, br.y + br.h / 2);
            bricks.splice(i, 1);
            api.sfx.brick();
          } else {
            api.sfx.hit();
          }
          updateHud();
          break;
        }
      }

      // 掉出底部
      if (b.y - b.r > HEIGHT + 8) {
        balls.splice(bi, 1);
      }
    }

    if (balls.length === 0) {
      lives -= 1;
      api.sfx.gameOver();
      updateHud();
      if (lives <= 0) {
        gameOver = true;
      } else {
        spawnBall(true);
      }
    }

    // 道具胶囊更新
    for (let i = capsules.length - 1; i >= 0; i -= 1) {
      const cap = capsules[i];
      cap.y += cap.vy * dt;
      if (
        cap.x < paddle.x + paddle.w &&
        cap.x + cap.w > paddle.x &&
        cap.y < paddle.y + paddle.h &&
        cap.y + cap.h > paddle.y
      ) {
        applyCapsule(cap);
        capsules.splice(i, 1);
      } else if (cap.y > HEIGHT + 12) {
        capsules.splice(i, 1);
      }
    }

    // 碎砖粒子
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const pt = particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.life -= dt;
      if (pt.life <= 0) particles.splice(i, 1);
    }

    if (bricks.length === 0) {
      stageClearTimer = 1.8;
      api.sfx.win();
    }
  }

  function draw(now = performance.now()) {
    const time = now / 1000;
    const animFrame = Math.floor(time * 6) % 2;

    // 太空深色蜂巢暗纹背景素材
    if (sprite) {
      for (let y = 0; y < HEIGHT; y += 32) {
        for (let x = 0; x < WIDTH; x += 32) {
          ctx.drawImage(sprite, 0, 88, 32, 32, x, y, 32, 32);
        }
      }
      // 科幻银青金属管道边框素材（左/右/顶 4px 边缘紧贴碰撞墙）
      for (let x = 0; x < WIDTH; x += 8) {
        ctx.drawImage(sprite, 40, 88, 16, 16, x, 0, 8, 5);
      }
      for (let y = 0; y < HEIGHT; y += 8) {
        ctx.drawImage(sprite, 40, 88, 16, 16, 0, y, 5, 8);
        ctx.drawImage(sprite, 40, 88, 16, 16, WIDTH - 5, y, 5, 8);
      }
    } else {
      ctx.fillStyle = "#0e1722";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }

    // 16-bit 立体砖块（普通彩砖 / 银砖 / 金砖含真实裂纹态素材）
    for (const br of bricks) {
      if (sprite) {
        const sp = getBrickSpritePos(br);
        ctx.drawImage(sprite, sp.sx, sp.sy, 32, 14, br.x, br.y, br.w, br.h);
      } else {
        ctx.fillStyle = br.color;
        ctx.fillRect(br.x, br.y, br.w, br.h);
      }
    }

    // 立体圆角高光药丸胶囊素材（2 帧流光）
    for (const cap of capsules) {
      if (sprite) {
        const cIdx = CAP_IDX[cap.type] ?? 0;
        ctx.drawImage(sprite, cIdx * 26, 56 + animFrame * 14, 22, 10, Math.round(cap.x), Math.round(cap.y), cap.w, cap.h);
      } else {
        ctx.fillStyle = "#ffcf56";
        ctx.fillRect(Math.round(cap.x), Math.round(cap.y), cap.w, cap.h);
      }
    }

    // 太空飞船 3-slice 球拍素材（左端头 + 无缝平铺能量中段 + 右端头）
    const px = Math.round(paddle.x);
    const py = Math.round(paddle.y);
    if (sprite) {
      const baseX = wideTimer > 0 ? 64 : 0;
      const capW = 16;
      const midW = Math.max(0, paddle.w - capW * 2);
      ctx.drawImage(sprite, baseX, 36, 16, 12, px, py - 1, capW, 12);
      for (let offset = 0; offset < midW; offset += 16) {
        const segW = Math.min(16, midW - offset);
        ctx.drawImage(sprite, baseX + 18, 36, segW, 12, px + capW + offset, py - 1, segW, 12);
      }
      ctx.drawImage(sprite, baseX + 36, 36, 16, 12, px + paddle.w - capW, py - 1, capW, 12);
    } else {
      ctx.fillStyle = wideTimer > 0 ? "#ffcf56" : "#6fffe9";
      ctx.fillRect(px, py, paddle.w, paddle.h);
    }

    // 2 帧光泽等离子能量弹球素材
    for (const b of balls) {
      if (sprite) {
        ctx.drawImage(sprite, 128 + animFrame * 16, 36, 12, 12, Math.round(b.x - 6), Math.round(b.y - 6), 12, 12);
      } else {
        ctx.fillStyle = "#ffcf56";
        ctx.fillRect(Math.round(b.x - b.r), Math.round(b.y - b.r), b.r * 2, b.r * 2);
      }
    }

    // 真实砖块纹理碎片飞溅
    for (const pt of particles) {
      if (sprite) {
        ctx.drawImage(sprite, pt.sx, pt.sy, 4, 4, Math.round(pt.x), Math.round(pt.y), 4, 4);
      } else {
        ctx.fillStyle = pt.color;
        ctx.fillRect(Math.round(pt.x), Math.round(pt.y), 3, 3);
      }
    }

    // 未发球提示（避免误写 A 键与 WASD 左移冲突）
    if (!paused && !gameOver && stageClearTimer <= 0 && balls.some((b) => b.stuck)) {
      ctx.fillStyle = "#f8f4dc";
      ctx.font = '16px "Silver Pixel", monospace';
      ctx.textAlign = "center";
      ctx.fillText("按 空格 或点击画面发球", WIDTH / 2, HEIGHT - 60);
      ctx.textAlign = "left";
    }

    // 遮罩提示
    if (paused || gameOver || stageClearTimer > 0) {
      ctx.fillStyle = "rgba(10, 16, 23, 0.84)";
      ctx.fillRect(44, 140, WIDTH - 88, 108);
      ctx.strokeStyle = gameOver ? "#ff6b9a" : stageClearTimer > 0 ? "#6fffe9" : "#ffcf56";
      ctx.lineWidth = 2;
      ctx.strokeRect(44, 140, WIDTH - 88, 108);

      ctx.textAlign = "center";
      ctx.fillStyle = gameOver ? "#ff6b9a" : stageClearTimer > 0 ? "#6fffe9" : "#ffcf56";
      ctx.font = '24px "Silver Pixel", monospace';
      ctx.fillText(
        gameOver ? "GAME OVER" : stageClearTimer > 0 ? `第 ${level} 关清空!` : "PAUSED",
        WIDTH / 2,
        186
      );
      ctx.fillStyle = "#f8f4dc";
      ctx.font = '15px "Silver Pixel", monospace';
      ctx.fillText(
        gameOver ? "按 空格 / 重开 再来一局" : stageClearTimer > 0 ? "正在切换下一阵型..." : "按 P / 继续 恢复游戏",
        WIDTH / 2,
        222
      );
      ctx.textAlign = "left";
    }
  }

  // 支持鼠标/触屏在画布上顺滑拖动挡板 + 点击发球
  function handlePointerMove(e) {
    if (paused || gameOver) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    const x = ((e.clientX - rect.left) / rect.width) * WIDTH;
    paddle.x = Math.max(4, Math.min(WIDTH - paddle.w - 4, x - paddle.w / 2));
  }

  function handlePointerDown(e) {
    handlePointerMove(e);
    if (gameOver) {
      restart();
    } else if (!paused) {
      launchStuckBalls();
    }
  }

  canvas.addEventListener("pointermove", handlePointerMove);
  canvas.addEventListener("pointerdown", handlePointerDown);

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
    controlsHint: "← → / A D 或滑动画面控制球拍 · 空格 / 点击发球 · P 暂停",
    actionLabels: { a: "发球", b: "发球" },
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
      if (action === "left" || action === "right") {
        held[action] = pressed;
      } else if ((action === "a" || action === "b" || action === "up") && pressed) {
        launchStuckBalls();
      }
    },
    destroy() {
      if (rafId) cancelAnimationFrame(rafId);
      canvas.removeEventListener("pointermove", handlePointerMove);
      canvas.removeEventListener("pointerdown", handlePointerDown);
    },
  };
}

// 经典像素俄罗斯方块（10x20 棋盘、7-Bag 公平随机、幽灵落点、墙踢、触底锁延与顺滑 DAS）

const COLS = 10;
const ROWS = 20;
const CELL = 18;
const BOARD_X = 16;
const BOARD_Y = 20;
const CANVAS_W = 340;
const CANVAS_H = 400;

const LOCK_DELAY = 0.45;
const MAX_LOCK_RESETS = 8;

const SHAPES = {
  I: { tile: 0, color: "#6fffe9", matrix: [[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]] },
  O: { tile: 1, color: "#ffcf56", matrix: [[1, 1], [1, 1]] },
  T: { tile: 2, color: "#c084fc", matrix: [[0, 1, 0], [1, 1, 1], [0, 0, 0]] },
  S: { tile: 3, color: "#7ce68f", matrix: [[0, 1, 1], [1, 1, 0], [0, 0, 0]] },
  Z: { tile: 4, color: "#ff6b9a", matrix: [[1, 1, 0], [0, 1, 1], [0, 0, 0]] },
  J: { tile: 5, color: "#5ec9ff", matrix: [[1, 0, 0], [1, 1, 1], [0, 0, 0]] },
  L: { tile: 6, color: "#ff9f43", matrix: [[0, 0, 1], [1, 1, 1], [0, 0, 0]] },
};
const KEYS = Object.keys(SHAPES);

function cloneMatrix(m) {
  return m.map((row) => row.slice());
}

function rotateCW(matrix) {
  const n = matrix.length;
  const out = Array.from({ length: n }, () => Array(n).fill(0));
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      out[c][n - 1 - r] = matrix[r][c];
    }
  }
  return out;
}

export function mountGame(canvas, api) {
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;

  // 加载 16-bit 宝石方块与金属机台边框精灵表
  let sprite = null;
  const spriteImg = new Image();
  spriteImg.decoding = "async";
  spriteImg.onload = () => {
    sprite = spriteImg;
  };
  const assetUrl = api.assetUrl || ((p) => p);
  const ver = encodeURIComponent(api.version || "1");
  spriteImg.src = assetUrl(`arcade/assets/game-tetris.png?v=${ver}`);

  let board = [];
  let bag = [];
  let current = null;
  let nextType = null;
  let score = 0;
  let lines = 0;
  let level = 1;
  let paused = false;
  let gameOver = false;
  let dropAcc = 0;
  let lockTimer = 0;
  let lockResets = 0;
  let clearFlashRows = [];
  let clearFlashTimer = 0;

  const held = { left: false, right: false, down: false };
  const repeat = { left: 0, right: 0 };

  function clearInputs() {
    held.left = false;
    held.right = false;
    held.down = false;
    repeat.left = 0;
    repeat.right = 0;
  }

  function refillBag() {
    const list = KEYS.slice();
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    bag.push(...list);
  }

  function pullType() {
    if (bag.length < 2) refillBag();
    return bag.shift();
  }

  function collides(matrix, px, py) {
    for (let r = 0; r < matrix.length; r += 1) {
      for (let c = 0; c < matrix[r].length; c += 1) {
        if (!matrix[r][c]) continue;
        const nx = px + c;
        const ny = py + r;
        if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
        if (ny >= 0 && board[ny][nx]) return true;
      }
    }
    return false;
  }

  function isOnGround() {
    return current ? collides(current.matrix, current.x, current.y + 1) : false;
  }

  function refreshLockDelay() {
    if (isOnGround() && lockResets < MAX_LOCK_RESETS) {
      lockTimer = 0;
      lockResets += 1;
    }
  }

  function spawnPiece() {
    const type = nextType || pullType();
    nextType = pullType();
    const matrix = cloneMatrix(SHAPES[type].matrix);
    const x = Math.floor((COLS - matrix[0].length) / 2);
    const y = type === "I" ? -1 : 0;
    current = { type, tile: SHAPES[type].tile, color: SHAPES[type].color, matrix, x, y };
    dropAcc = 0;
    lockTimer = 0;
    lockResets = 0;
    if (collides(current.matrix, current.x, current.y)) {
      gameOver = true;
      api.sfx.gameOver();
    }
  }

  function updateHud() {
    api.setScore(score);
    api.setMeta(`LV ${String(level).padStart(2, "0")} · 消行 ${lines}`);
  }

  function restart() {
    clearInputs();
    board = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
    bag = [];
    nextType = null;
    score = 0;
    lines = 0;
    level = 1;
    paused = false;
    gameOver = false;
    dropAcc = 0;
    lockTimer = 0;
    lockResets = 0;
    clearFlashRows = [];
    clearFlashTimer = 0;
    spawnPiece();
    updateHud();
    api.setPaused?.(false);
    api.sfx.coin();
  }

  function moveHorizontal(dx) {
    if (!current || paused || gameOver || clearFlashTimer > 0) return false;
    if (!collides(current.matrix, current.x + dx, current.y)) {
      current.x += dx;
      refreshLockDelay();
      api.sfx.move();
      return true;
    }
    return false;
  }

  function rotatePiece() {
    if (!current || paused || gameOver || clearFlashTimer > 0) return;
    const rotated = rotateCW(current.matrix);
    const kicks = [
      [0, 0],
      [-1, 0],
      [1, 0],
      [-2, 0],
      [2, 0],
      [0, -1],
      [-1, -1],
      [1, -1],
    ];
    for (const [kx, ky] of kicks) {
      if (!collides(rotated, current.x + kx, current.y + ky)) {
        current.matrix = rotated;
        current.x += kx;
        current.y += ky;
        refreshLockDelay();
        api.sfx.rotate();
        return;
      }
    }
  }

  function lockPiece() {
    for (let r = 0; r < current.matrix.length; r += 1) {
      for (let c = 0; c < current.matrix[r].length; c += 1) {
        if (!current.matrix[r][c]) continue;
        const ny = current.y + r;
        const nx = current.x + c;
        if (ny < 0) {
          gameOver = true;
          api.sfx.gameOver();
          return;
        }
        board[ny][nx] = { tile: current.tile, color: current.color };
      }
    }

    const fullRows = [];
    for (let r = 0; r < ROWS; r += 1) {
      if (board[r].every(Boolean)) fullRows.push(r);
    }

    if (fullRows.length) {
      clearFlashRows = fullRows;
      clearFlashTimer = 0.16;
      api.sfx.lineClear(fullRows.length);
    } else {
      api.sfx.drop();
      spawnPiece();
    }
  }

  function finishLineClear() {
    const count = clearFlashRows.length;
    const kept = board.filter((_, idx) => !clearFlashRows.includes(idx));
    while (kept.length < ROWS) kept.unshift(Array(COLS).fill(null));
    board = kept;
    clearFlashRows = [];

    const table = [0, 100, 300, 500, 800];
    score += (table[count] || 800) * level;
    lines += count;
    level = Math.floor(lines / 10) + 1;
    updateHud();
    spawnPiece();
  }

  function stepDown(fromSoftDrop = false) {
    if (!current || paused || gameOver || clearFlashTimer > 0) return;
    if (!collides(current.matrix, current.x, current.y + 1)) {
      current.y += 1;
      lockTimer = 0;
      if (fromSoftDrop) {
        score += 1;
        updateHud();
      }
    } else if (fromSoftDrop) {
      // 软降触底后加快锁定，避免黏手
      lockTimer += 0.16;
      if (lockTimer >= LOCK_DELAY) {
        lockPiece();
      }
    }
  }

  function hardDrop() {
    if (!current || paused || gameOver || clearFlashTimer > 0) return;
    let dist = 0;
    while (!collides(current.matrix, current.x, current.y + 1)) {
      current.y += 1;
      dist += 1;
    }
    score += dist * 2;
    updateHud();
    lockPiece();
  }

  function getGhostY() {
    let gy = current.y;
    while (!collides(current.matrix, current.x, gy + 1)) {
      gy += 1;
    }
    return gy;
  }

  function drawBlock(x, y, size, tile, color, ghost = false, flash = false) {
    if (sprite) {
      if (flash) {
        ctx.drawImage(sprite, 7 * 18, 0, 18, 18, x, y, size, size);
      } else if (ghost) {
        ctx.drawImage(sprite, tile * 18, 18, 18, 18, x, y, size, size);
      } else {
        ctx.drawImage(sprite, tile * 18, 0, 18, 18, x, y, size, size);
      }
      return;
    }
    if (ghost) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 1.5, y + 1.5, size - 3, size - 3);
      return;
    }
    ctx.fillStyle = flash ? "#ffffff" : color;
    ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
  }

  function drawTiledPanel(px, py, pw, ph, borderColor) {
    if (sprite) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(px, py, pw, ph);
      ctx.clip();
      for (let y = py; y < py + ph; y += 18) {
        for (let x = px; x < px + pw; x += 18) {
          ctx.drawImage(sprite, 7 * 18, 18, 18, 18, x, y, 18, 18);
        }
      }
      ctx.restore();
    } else {
      ctx.fillStyle = "#172531";
      ctx.fillRect(px, py, pw, ph);
    }
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 2;
    ctx.strokeRect(px, py, pw, ph);
  }

  function draw() {
    // 机台暗纹底景
    ctx.fillStyle = "#0b121c";
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    if (sprite) {
      for (let y = 0; y < CANVAS_H; y += 18) {
        for (let x = 0; x < CANVAS_W; x += 18) {
          ctx.drawImage(sprite, 7 * 18, 18, 18, 18, x, y, 18, 18);
        }
      }
      // 棋盘外圈 16-bit 铆钉金属边框砖（10px 精致贴合四周）
      const bt = 10;
      for (let x = BOARD_X - bt; x < BOARD_X + COLS * CELL + bt; x += bt) {
        ctx.drawImage(sprite, 9 * 18, 0, 18, 18, x, BOARD_Y - bt, bt, bt);
        ctx.drawImage(sprite, 9 * 18, 0, 18, 18, x, BOARD_Y + ROWS * CELL, bt, bt);
      }
      for (let y = BOARD_Y; y < BOARD_Y + ROWS * CELL; y += bt) {
        ctx.drawImage(sprite, 9 * 18, 0, 18, 18, BOARD_X - bt, y, bt, bt);
        ctx.drawImage(sprite, 9 * 18, 0, 18, 18, BOARD_X + COLS * CELL, y, bt, bt);
      }
    }

    // 主棋盘 10x20 立体凹槽金属网格素材
    if (sprite) {
      for (let r = 0; r < ROWS; r += 1) {
        for (let c = 0; c < COLS; c += 1) {
          ctx.drawImage(sprite, 8 * 18, 0, 18, 18, BOARD_X + c * CELL, BOARD_Y + r * CELL, CELL, CELL);
        }
      }
    } else {
      ctx.fillStyle = "#13202e";
      ctx.fillRect(BOARD_X, BOARD_Y, COLS * CELL, ROWS * CELL);
    }

    // 已锁定方块
    for (let r = 0; r < ROWS; r += 1) {
      const flashing = clearFlashRows.includes(r);
      for (let c = 0; c < COLS; c += 1) {
        const cell = board[r][c];
        if (!cell) continue;
        drawBlock(
          BOARD_X + c * CELL,
          BOARD_Y + r * CELL,
          CELL,
          cell.tile,
          cell.color,
          false,
          flashing
        );
      }
    }

    // 幽灵预览与当前方块
    if (current && !gameOver && clearFlashTimer <= 0) {
      const gy = getGhostY();
      for (let r = 0; r < current.matrix.length; r += 1) {
        for (let c = 0; c < current.matrix[r].length; c += 1) {
          if (!current.matrix[r][c]) continue;
          if (gy + r >= 0) {
            drawBlock(BOARD_X + (current.x + c) * CELL, BOARD_Y + (gy + r) * CELL, CELL, current.tile, current.color, true);
          }
          if (current.y + r >= 0) {
            drawBlock(BOARD_X + (current.x + c) * CELL, BOARD_Y + (current.y + r) * CELL, CELL, current.tile, current.color);
          }
        }
      }
    }

    // 右侧信息栏（素材纹理面板）
    const sx = BOARD_X + COLS * CELL + 18;
    const panelW = 110;
    drawTiledPanel(sx, BOARD_Y, panelW, 102, "#f8f4dc");

    ctx.fillStyle = "#ffcf56";
    ctx.font = '16px "Silver Pixel", monospace';
    ctx.fillText("NEXT", sx + 12, BOARD_Y + 24);

    if (nextType) {
      const mat = SHAPES[nextType].matrix;
      const previewCell = 16;
      const ox = sx + Math.floor((panelW - mat[0].length * previewCell) / 2);
      const oy = BOARD_Y + 36 + Math.floor((54 - mat.length * previewCell) / 2);
      for (let r = 0; r < mat.length; r += 1) {
        for (let c = 0; c < mat[r].length; c += 1) {
          if (mat[r][c]) {
            drawBlock(ox + c * previewCell, oy + r * previewCell, previewCell, SHAPES[nextType].tile, SHAPES[nextType].color);
          }
        }
      }
    }

    // 右侧状态面板
    const panelY = BOARD_Y + 120;
    drawTiledPanel(sx, panelY, panelW, 152, "#6fffe9");

    ctx.fillStyle = "#b9c6bf";
    ctx.font = '15px "Silver Pixel", monospace';
    ctx.fillText("LEVEL", sx + 12, panelY + 28);
    ctx.fillStyle = "#f8f4dc";
    ctx.font = '24px "Silver Pixel", monospace';
    ctx.fillText(String(level).padStart(2, "0"), sx + 12, panelY + 56);

    ctx.fillStyle = "#b9c6bf";
    ctx.font = '15px "Silver Pixel", monospace';
    ctx.fillText("LINES", sx + 12, panelY + 94);
    ctx.fillStyle = "#6fffe9";
    ctx.font = '24px "Silver Pixel", monospace';
    ctx.fillText(String(lines).padStart(3, "0"), sx + 12, panelY + 122);

    // 快捷提示块
    const tipY = BOARD_Y + 290;
    drawTiledPanel(sx, tipY, panelW, 70, "#ffcf56");
    ctx.fillStyle = "#ffcf56";
    ctx.font = '15px "Silver Pixel", monospace';
    ctx.fillText("↑ / W  ROT", sx + 10, tipY + 28);
    ctx.fillStyle = "#6fffe9";
    ctx.fillText("SPACE DROP", sx + 10, tipY + 54);

    // 暂停 / 结束遮罩
    if (paused || gameOver) {
      ctx.fillStyle = "rgba(10, 16, 23, 0.84)";
      ctx.fillRect(BOARD_X + 2, BOARD_Y + 116, COLS * CELL - 4, 118);
      ctx.strokeStyle = gameOver ? "#ff6b9a" : "#ffcf56";
      ctx.lineWidth = 2;
      ctx.strokeRect(BOARD_X + 2, BOARD_Y + 116, COLS * CELL - 4, 118);

      ctx.textAlign = "center";
      ctx.fillStyle = gameOver ? "#ff6b9a" : "#ffcf56";
      ctx.font = '24px "Silver Pixel", monospace';
      ctx.fillText(gameOver ? "GAME OVER" : "PAUSED", BOARD_X + (COLS * CELL) / 2, BOARD_Y + 162);
      ctx.fillStyle = "#f8f4dc";
      ctx.font = '16px "Silver Pixel", monospace';
      ctx.fillText(
        gameOver ? "按 空格 / 重开" : "按 P / 继续",
        BOARD_X + (COLS * CELL) / 2,
        BOARD_Y + 202
      );
      ctx.textAlign = "left";
    }
  }

  let rafId = null;
  let lastTime = performance.now();

  function tick(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    if (!paused && !gameOver) {
      if (clearFlashTimer > 0) {
        clearFlashTimer -= dt;
        if (clearFlashTimer <= 0) {
          finishLineClear();
        }
      } else if (current) {
        // 左右长按连移 DAS/ARR
        for (const dir of ["left", "right"]) {
          if (held[dir]) {
            repeat[dir] -= dt;
            if (repeat[dir] <= 0) {
              moveHorizontal(dir === "left" ? -1 : 1);
              repeat[dir] = 0.06;
            }
          }
        }

        const baseInterval = Math.max(0.08, 0.78 - (level - 1) * 0.065);
        const interval = held.down ? Math.min(0.05, baseInterval) : baseInterval;

        if (isOnGround()) {
          lockTimer += dt * (held.down ? 2.6 : 1);
          if (lockTimer >= LOCK_DELAY) {
            lockPiece();
          }
        } else {
          lockTimer = 0;
          dropAcc += dt;
          if (dropAcc >= interval) {
            dropAcc = 0;
            stepDown(held.down);
          }
        }
      }
    }

    draw();
    rafId = requestAnimationFrame(tick);
  }

  restart();
  rafId = requestAnimationFrame(tick);

  return {
    controlsHint: "← → / A D 移动 · ↑ / W / J 旋转 · ↓ / S 软降 · 空格 一键落底 · P 暂停",
    actionLabels: { a: "旋转", b: "落底" },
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
        if (pressed) {
          // 互斥方向以最新按下为准
          held[action === "left" ? "right" : "left"] = false;
          moveHorizontal(action === "left" ? -1 : 1);
          repeat[action] = 0.16;
        }
      } else if (action === "down") {
        held.down = pressed;
        if (pressed) stepDown(true);
      } else if ((action === "up" || action === "a") && pressed) {
        rotatePiece();
      } else if (action === "b" && pressed) {
        hardDrop();
      }
    },
    destroy() {
      if (rafId) cancelAnimationFrame(rafId);
    },
  };
}

/**
 * Go (Cờ Vây) Core Rules Engine
 * Supports 9x9, 13x13, 19x19 boards, captures, suicide rule, simple Ko,
 * undo history, Atari detection, and Chinese area scoring with dead stone toggling.
 */
(function (global) {
  'use strict';

  const EMPTY = 0;
  const BLACK = 1;
  const WHITE = 2;

  const DIRS = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];

  // Standard star points (Hoshi) for supported board sizes
  const HOSHI_MAP = {
    9: [
      [2, 2], [6, 2],
      [4, 4],
      [2, 6], [6, 6],
    ],
    13: [
      [3, 3], [9, 3],
      [6, 6],
      [3, 9], [9, 9],
    ],
    19: [
      [3, 3], [9, 3], [15, 3],
      [3, 9], [9, 9], [15, 9],
      [3, 15], [9, 15], [15, 15],
    ],
  };

  // Standard Go column labels (skipping 'I')
  const COL_LABELS = 'ABCDEFGHJKLMNOPQRST';

  function opponent(color) {
    return color === BLACK ? WHITE : BLACK;
  }

  function coordToLabel(x, y, size) {
    return COL_LABELS[x] + (size - y);
  }

  class GoEngine {
    constructor(size = 9, komi = 6.5) {
      this.reset(size, komi);
    }

    reset(size = this.size || 9, komi = this.komi ?? 6.5) {
      this.size = size;
      this.komi = komi;
      this.board = new Uint8Array(size * size);
      this.turn = BLACK;
      this.captures = { [BLACK]: 0, [WHITE]: 0 };
      this.koPoint = -1; // board index forbidden by simple Ko rule
      this.consecutivePasses = 0;
      this.moveNumber = 0;
      this.lastMove = null; // { x, y, color, pass, captured: [{x,y}] }
      this.history = []; // stack of snapshots for undo
      this.gameOver = false;
      this.scoringPhase = false;
      this.deadStones = new Set(); // indices marked dead during scoring
      this.winner = null; // BLACK, WHITE, or 'DRAW'
      this.endReason = '';
      this.finalScore = null;
    }

    clone() {
      const copy = new GoEngine(this.size, this.komi);
      copy.board = new Uint8Array(this.board);
      copy.turn = this.turn;
      copy.captures = { [BLACK]: this.captures[BLACK], [WHITE]: this.captures[WHITE] };
      copy.koPoint = this.koPoint;
      copy.consecutivePasses = this.consecutivePasses;
      copy.moveNumber = this.moveNumber;
      copy.lastMove = this.lastMove ? { ...this.lastMove } : null;
      copy.gameOver = this.gameOver;
      copy.scoringPhase = this.scoringPhase;
      copy.deadStones = new Set(this.deadStones);
      copy.winner = this.winner;
      copy.endReason = this.endReason;
      return copy;
    }

    idx(x, y) {
      return y * this.size + x;
    }

    xy(index) {
      return [index % this.size, Math.floor(index / this.size)];
    }

    inBounds(x, y) {
      return x >= 0 && x < this.size && y >= 0 && y < this.size;
    }

    get(x, y) {
      return this.board[y * this.size + x];
    }

    set(x, y, val) {
      this.board[y * this.size + x] = val;
    }

    getHoshi() {
      return HOSHI_MAP[this.size] || [];
    }

    /**
     * Get connected group of stones and its liberties starting at (x, y)
     */
    getGroup(x, y, boardOverride = null) {
      const board = boardOverride || this.board;
      const size = this.size;
      const startIdx = y * size + x;
      const color = board[startIdx];
      if (color === EMPTY) {
        return { color: EMPTY, stones: [], liberties: new Set() };
      }

      const stones = [];
      const liberties = new Set();
      const visited = new Uint8Array(size * size);
      const stack = [startIdx];
      visited[startIdx] = 1;

      while (stack.length > 0) {
        const cur = stack.pop();
        stones.push(cur);
        const cx = cur % size;
        const cy = (cur - cx) / size;

        if (cx > 0) {
          const n = cur - 1;
          const v = board[n];
          if (v === EMPTY) liberties.add(n);
          else if (v === color && !visited[n]) { visited[n] = 1; stack.push(n); }
        }
        if (cx < size - 1) {
          const n = cur + 1;
          const v = board[n];
          if (v === EMPTY) liberties.add(n);
          else if (v === color && !visited[n]) { visited[n] = 1; stack.push(n); }
        }
        if (cy > 0) {
          const n = cur - size;
          const v = board[n];
          if (v === EMPTY) liberties.add(n);
          else if (v === color && !visited[n]) { visited[n] = 1; stack.push(n); }
        }
        if (cy < size - 1) {
          const n = cur + size;
          const v = board[n];
          if (v === EMPTY) liberties.add(n);
          else if (v === color && !visited[n]) { visited[n] = 1; stack.push(n); }
        }
      }

      return { color, stones, liberties };
    }

    /**
     * Check if a move at (x, y) is legal for `color` (defaults to current turn).
     * Returns { valid, reason, capturedIndices, newKoPoint }
     */
    checkMove(x, y, color = this.turn) {
      if (this.gameOver || this.scoringPhase) {
        return { valid: false, reason: 'Ván cờ đã kết thúc.' };
      }
      if (!this.inBounds(x, y)) {
        return { valid: false, reason: 'Ngoài phạm vi bàn cờ.' };
      }
      const index = this.idx(x, y);
      if (this.board[index] !== EMPTY) {
        return { valid: false, reason: 'Giao điểm này đã có quân.' };
      }
      if (index === this.koPoint) {
        return { valid: false, reason: 'Vi phạm Luật Kiếp (Ko)! Không được ăn lại ngay lập tức.' };
      }

      const opp = opponent(color);
      // Temporarily place stone
      this.board[index] = color;

      const capturedSet = new Set();
      for (const [dx, dy] of DIRS) {
        const nx = x + dx;
        const ny = y + dy;
        if (!this.inBounds(nx, ny)) continue;
        const nIdx = this.idx(nx, ny);
        if (this.board[nIdx] === opp && !capturedSet.has(nIdx)) {
          const grp = this.getGroup(nx, ny);
          if (grp.liberties.size === 0) {
            for (const s of grp.stones) capturedSet.add(s);
          }
        }
      }

      // Check own group liberties after removing captured opponent stones
      let suicide = false;
      let ownGroupSize = 1;
      let ownLibertiesCount = 0;

      if (capturedSet.size > 0) {
        for (const s of capturedSet) this.board[s] = EMPTY;
        const ownGroup = this.getGroup(x, y);
        ownGroupSize = ownGroup.stones.length;
        ownLibertiesCount = ownGroup.liberties.size;
        // Restore captured stones
        for (const s of capturedSet) this.board[s] = opp;
      } else {
        const ownGroup = this.getGroup(x, y);
        ownGroupSize = ownGroup.stones.length;
        ownLibertiesCount = ownGroup.liberties.size;
        if (ownLibertiesCount === 0) {
          suicide = true;
        }
      }

      // Revert temporary stone
      this.board[index] = EMPTY;

      if (suicide) {
        return { valid: false, reason: 'Vi phạm Luật Tự Sát! Quân đặt xuống không còn Khí.' };
      }

      // Simple Ko detection: single stone captured, own group is single stone with 1 liberty (the captured point)
      let newKoPoint = -1;
      if (capturedSet.size === 1 && ownGroupSize === 1 && ownLibertiesCount === 1) {
        newKoPoint = capturedSet.values().next().value;
      }

      return {
        valid: true,
        capturedIndices: Array.from(capturedSet),
        newKoPoint,
      };
    }

    saveSnapshot() {
      this.history.push({
        board: new Uint8Array(this.board),
        turn: this.turn,
        captures: { [BLACK]: this.captures[BLACK], [WHITE]: this.captures[WHITE] },
        koPoint: this.koPoint,
        consecutivePasses: this.consecutivePasses,
        moveNumber: this.moveNumber,
        lastMove: this.lastMove ? { ...this.lastMove } : null,
      });
    }

    /**
     * Play a move at (x, y).
     */
    playMove(x, y) {
      const check = this.checkMove(x, y, this.turn);
      if (!check.valid) return check;

      this.saveSnapshot();

      const color = this.turn;
      const index = this.idx(x, y);
      this.board[index] = color;

      const capturedCoords = [];
      for (const s of check.capturedIndices) {
        this.board[s] = EMPTY;
        const [cx, cy] = this.xy(s);
        capturedCoords.push({ x: cx, y: cy, color: opponent(color) });
      }
      this.captures[color] += capturedCoords.length;

      this.koPoint = check.newKoPoint;
      this.consecutivePasses = 0;
      this.moveNumber += 1;
      this.lastMove = {
        x,
        y,
        color,
        pass: false,
        captured: capturedCoords,
        label: coordToLabel(x, y, this.size),
      };
      this.turn = opponent(color);

      return {
        valid: true,
        move: this.lastMove,
        captured: capturedCoords,
      };
    }

    /**
     * Fast play for AI simulation (no history snapshot, minimal allocations)
     */
    playMoveFast(index) {
      const size = this.size;
      const x = index % size;
      const y = (index - x) / size;
      const color = this.turn;
      const opp = color === BLACK ? WHITE : BLACK;

      if (this.board[index] !== EMPTY || index === this.koPoint) return false;

      this.board[index] = color;
      let capturedCount = 0;
      let lastCaptured = -1;

      const neighbors = [];
      if (x > 0) neighbors.push(index - 1);
      if (x < size - 1) neighbors.push(index + 1);
      if (y > 0) neighbors.push(index - size);
      if (y < size - 1) neighbors.push(index + size);

      for (let i = 0; i < neighbors.length; i++) {
        const n = neighbors[i];
        if (this.board[n] === opp) {
          const grp = this.getGroup(n % size, Math.floor(n / size));
          if (grp.liberties.size === 0) {
            for (let j = 0; j < grp.stones.length; j++) {
              this.board[grp.stones[j]] = EMPTY;
              lastCaptured = grp.stones[j];
              capturedCount++;
            }
          }
        }
      }

      const ownGrp = this.getGroup(x, y);
      if (ownGrp.liberties.size === 0) {
        // Suicide! Revert
        this.board[index] = EMPTY;
        return false;
      }

      this.captures[color] += capturedCount;
      this.koPoint =
        capturedCount === 1 && ownGrp.stones.length === 1 && ownGrp.liberties.size === 1
          ? lastCaptured
          : -1;
      this.consecutivePasses = 0;
      this.moveNumber++;
      this.turn = opp;
      return true;
    }

    pass() {
      if (this.gameOver || this.scoringPhase) return false;
      this.saveSnapshot();

      const color = this.turn;
      this.koPoint = -1;
      this.consecutivePasses += 1;
      this.moveNumber += 1;
      this.lastMove = {
        x: -1,
        y: -1,
        color,
        pass: true,
        captured: [],
        label: 'Bỏ lượt',
      };
      this.turn = opponent(color);

      if (this.consecutivePasses >= 2) {
        this.enterScoringPhase();
      }
      return true;
    }

    undo(steps = 1) {
      if (this.history.length === 0) return false;
      // Exit scoring phase or gameOver if undoing
      this.gameOver = false;
      this.scoringPhase = false;
      this.deadStones.clear();
      this.winner = null;
      this.endReason = '';
      this.finalScore = null;

      let undone = 0;
      while (undone < steps && this.history.length > 0) {
        const snap = this.history.pop();
        this.board = snap.board;
        this.turn = snap.turn;
        this.captures = snap.captures;
        this.koPoint = snap.koPoint;
        this.consecutivePasses = snap.consecutivePasses;
        this.moveNumber = snap.moveNumber;
        this.lastMove = snap.lastMove;
        undone++;
      }
      return undone > 0;
    }

    resign(color = this.turn, customReason = '') {
      if (this.gameOver) return;
      this.gameOver = true;
      this.scoringPhase = false;
      this.winner = opponent(color);
      this.endReason = customReason || (color === BLACK ? 'Đen đầu hàng' : 'Trắng đầu hàng');
    }

    /**
     * Find all groups currently in Atari (1 liberty)
     */
    getAtariGroups() {
      const visited = new Uint8Array(this.size * this.size);
      const atariGroups = [];
      for (let i = 0; i < this.board.length; i++) {
        if (this.board[i] === EMPTY || visited[i]) continue;
        const [x, y] = this.xy(i);
        const grp = this.getGroup(x, y);
        for (const s of grp.stones) visited[s] = 1;
        if (grp.liberties.size === 1) {
          atariGroups.push(grp);
        }
      }
      return atariGroups;
    }

    /**
     * Check if a point is a "true eye" for `color` (used to avoid self-eye-filling)
     */
    isSimpleEye(x, y, color) {
      const idx = this.idx(x, y);
      if (this.board[idx] !== EMPTY) return false;

      // All orthogonal neighbors must be `color`
      for (const [dx, dy] of DIRS) {
        const nx = x + dx;
        const ny = y + dy;
        if (this.inBounds(nx, ny) && this.get(nx, ny) !== color) {
          return false;
        }
      }

      // Check diagonals: at most 1 opponent diagonal in center, 0 on edge/corner
      const isEdge = x === 0 || x === this.size - 1 || y === 0 || y === this.size - 1;
      const opp = opponent(color);
      let oppDiags = 0;
      const diags = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
      for (const [dx, dy] of diags) {
        const nx = x + dx;
        const ny = y + dy;
        if (this.inBounds(nx, ny) && this.get(nx, ny) === opp) {
          oppDiags++;
        }
      }
      return isEdge ? oppDiags === 0 : oppDiags <= 1;
    }

    enterScoringPhase() {
      this.scoringPhase = true;
      this.deadStones.clear();
      this.autoEstimateDeadStones();
    }

    /**
     * Heuristic dead stone detector for end-of-game convenience:
     * Marks isolated weak groups surrounded by opponent territory as dead initially.
     * Players can freely toggle any group alive/dead before confirming score.
     */
    autoEstimateDeadStones() {
      const visited = new Uint8Array(this.size * this.size);
      for (let i = 0; i < this.board.length; i++) {
        const c = this.board[i];
        if (c === EMPTY || visited[i]) continue;
        const [x, y] = this.xy(i);
        const grp = this.getGroup(x, y);
        for (const s of grp.stones) visited[s] = 1;

        // If a small group (<= 3 stones) has only 1 liberty, likely dead at end of game
        if (grp.stones.length <= 3 && grp.liberties.size === 1) {
          // Check if adjacent to strong opponent
          let oppTouch = 0;
          for (const s of grp.stones) {
            const [sx, sy] = this.xy(s);
            for (const [dx, dy] of DIRS) {
              const nx = sx + dx;
              const ny = sy + dy;
              if (this.inBounds(nx, ny) && this.get(nx, ny) === opponent(c)) {
                oppTouch++;
              }
            }
          }
          if (oppTouch >= grp.stones.length) {
            for (const s of grp.stones) this.deadStones.add(s);
          }
        }
      }
    }

    toggleDeadGroup(x, y) {
      if (!this.scoringPhase) return false;
      const idx = this.idx(x, y);
      if (this.board[idx] === EMPTY) return false;
      const grp = this.getGroup(x, y);
      const isCurrentlyDead = this.deadStones.has(idx);
      for (const s of grp.stones) {
        if (isCurrentlyDead) this.deadStones.delete(s);
        else this.deadStones.add(s);
      }
      return true;
    }

    /**
     * Calculate Chinese Area Score:
     * Score = Alive stones on board + Enclosed empty territory (+ Komi for White)
     */
    calculateScore() {
      const size = this.size;
      const tempBoard = new Uint8Array(this.board);
      for (const deadIdx of this.deadStones) {
        tempBoard[deadIdx] = EMPTY;
      }

      const territoryMap = new Uint8Array(size * size); // 0=neutral/dame, 1=black, 2=white
      let blackStones = 0;
      let whiteStones = 0;
      let blackTerritory = 0;
      let whiteTerritory = 0;

      for (let i = 0; i < tempBoard.length; i++) {
        if (tempBoard[i] === BLACK) blackStones++;
        else if (tempBoard[i] === WHITE) whiteStones++;
      }

      const visited = new Uint8Array(size * size);
      for (let i = 0; i < tempBoard.length; i++) {
        if (tempBoard[i] !== EMPTY || visited[i]) continue;

        const region = [];
        const stack = [i];
        visited[i] = 1;
        let touchesBlack = false;
        let touchesWhite = false;

        while (stack.length > 0) {
          const cur = stack.pop();
          region.push(cur);
          const cx = cur % size;
          const cy = (cur - cx) / size;

          for (const [dx, dy] of DIRS) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
            const nIdx = ny * size + nx;
            const v = tempBoard[nIdx];
            if (v === EMPTY) {
              if (!visited[nIdx]) {
                visited[nIdx] = 1;
                stack.push(nIdx);
              }
            } else if (v === BLACK) {
              touchesBlack = true;
            } else if (v === WHITE) {
              touchesWhite = true;
            }
          }
        }

        if (touchesBlack && !touchesWhite) {
          blackTerritory += region.length;
          for (const r of region) territoryMap[r] = BLACK;
        } else if (touchesWhite && !touchesBlack) {
          whiteTerritory += region.length;
          for (const r of region) territoryMap[r] = WHITE;
        }
      }

      const blackTotal = blackStones + blackTerritory;
      const whiteTotal = whiteStones + whiteTerritory + this.komi;
      const diff = blackTotal - whiteTotal;

      return {
        blackStones,
        whiteStones,
        blackTerritory,
        whiteTerritory,
        komi: this.komi,
        blackTotal,
        whiteTotal,
        diff,
        winner: diff > 0 ? BLACK : diff < 0 ? WHITE : 'DRAW',
        territoryMap,
      };
    }

    finalizeScoring() {
      const score = this.calculateScore();
      this.finalScore = score;
      this.scoringPhase = false;
      this.gameOver = true;
      this.winner = score.winner;
      const margin = Math.abs(score.diff).toFixed(1).replace(/\.0$/, '');
      if (score.winner === BLACK) {
        this.endReason = `Đen thắng ${margin} điểm`;
      } else if (score.winner === WHITE) {
        this.endReason = `Trắng thắng ${margin} điểm`;
      } else {
        this.endReason = 'Hòa cờ';
      }
      return score;
    }

    /**
     * Quick influence / territory estimate during live gameplay (for optional overlay & AI)
     */
    estimateInfluence() {
      const size = this.size;
      const inf = new Float32Array(size * size);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const c = this.get(x, y);
          if (c === EMPTY) continue;
          const sign = c === BLACK ? 1 : -1;
          const rad = 4;
          for (let dy = -rad; dy <= rad; dy++) {
            const ny = y + dy;
            if (ny < 0 || ny >= size) continue;
            for (let dx = -rad; dx <= rad; dx++) {
              const nx = x + dx;
              if (nx < 0 || nx >= size) continue;
              const dist = Math.abs(dx) + Math.abs(dy);
              if (dist <= rad) {
                inf[ny * size + nx] += sign * Math.pow(0.52, dist);
              }
            }
          }
        }
      }
      return inf;
    }
  }

  global.GoConstants = { EMPTY, BLACK, WHITE, DIRS, COL_LABELS, opponent, coordToLabel };
  global.GoEngine = GoEngine;
})(window);

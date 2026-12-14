/**
 * High-DPI Canvas Renderer for Go (Cờ Vây)
 * Renders procedural wood grain boards, 3D slate & clam-shell stones,
 * hover previews, Atari alerts, hints, particles, coordinates, and territory overlays.
 */
(function (global) {
  'use strict';

  const { EMPTY, BLACK, WHITE, COL_LABELS } = global.GoConstants;

  const BOARD_THEMES = {
    kaya: {
      name: 'Gỗ Kaya Cổ Điển',
      woodBase: '#dba659',
      woodLight: '#e6b86e',
      woodDark: '#c48a3e',
      grainColor: 'rgba(112, 65, 16, 0.085)',
      borderFrame: '#8c5a22',
      gridColor: 'rgba(42, 26, 10, 0.82)',
      hoshiColor: '#2a1a0a',
      coordColor: 'rgba(60, 35, 12, 0.72)',
      blackRim: '#3a3d45',
      whiteShadow: 'rgba(30, 18, 5, 0.36)',
      blackShadow: 'rgba(20, 12, 4, 0.44)',
    },
    jade: {
      name: 'Ngọc Bích Đêm',
      woodBase: '#1d3c37',
      woodLight: '#244a44',
      woodDark: '#162f2b',
      grainColor: 'rgba(255, 255, 255, 0.03)',
      borderFrame: '#112522',
      gridColor: 'rgba(218, 198, 145, 0.45)',
      hoshiColor: '#e2c987',
      coordColor: 'rgba(218, 198, 145, 0.65)',
      blackRim: '#4a5568',
      whiteShadow: 'rgba(0, 0, 0, 0.5)',
      blackShadow: 'rgba(0, 0, 0, 0.58)',
    },
    hinoki: {
      name: 'Gỗ Hinoki Sáng',
      woodBase: '#ebd3a7',
      woodLight: '#f3dfb9',
      woodDark: '#d8bc89',
      grainColor: 'rgba(130, 92, 42, 0.06)',
      borderFrame: '#b8945e',
      gridColor: 'rgba(55, 42, 28, 0.75)',
      hoshiColor: '#372a1c',
      coordColor: 'rgba(80, 62, 40, 0.72)',
      blackRim: '#464a54',
      whiteShadow: 'rgba(50, 35, 15, 0.28)',
      blackShadow: 'rgba(30, 20, 10, 0.35)',
    },
  };

  class GoRenderer {
    constructor(canvas, engine, options = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.engine = engine;
      this.themeKey = options.theme || 'kaya';
      this.showCoords = options.showCoords !== undefined ? options.showCoords : true;
      this.showAtari = options.showAtari !== undefined ? options.showAtari : true;
      this.showInfluence = false;
      this.interactive = options.interactive !== undefined ? options.interactive : true;

      this.hoverCoord = null; // { x, y }
      this.hintCoord = null; // { x, y }
      this.customMarkers = []; // [{ x, y, text, style }]
      this.libertyHighlights = []; // [{ x, y }]
      this.forceTerritoryMap = null; // Uint8Array optional override (e.g. tutorial lesson 7)

      this.particles = [];
      this.stoneAnims = new Map(); // idx -> { startTime }
      this.woodCanvas = null;
      this.woodCacheKey = '';

      this.cssSize = 500;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.padding = 36;
      this.cellSize = 40;
      this.animFrameId = null;
      this.pulsePhase = 0;

      this.resize();
      this.startLoop();
    }

    setEngine(engine) {
      this.engine = engine;
      this.stoneAnims.clear();
      this.particles = [];
      this.hintCoord = null;
      this.computeMetrics();
      this.draw();
    }

    setTheme(themeKey) {
      if (BOARD_THEMES[themeKey]) {
        this.themeKey = themeKey;
        this.woodCacheKey = '';
        this.draw();
      }
    }

    resize() {
      const rect = this.canvas.parentElement
        ? this.canvas.parentElement.getBoundingClientRect()
        : this.canvas.getBoundingClientRect();
      const target = Math.max(220, Math.floor(Math.min(rect.width, rect.height || rect.width)));
      this.cssSize = target;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.floor(target * this.dpr);
      this.canvas.height = Math.floor(target * this.dpr);
      this.canvas.style.width = `${target}px`;
      this.canvas.style.height = `${target}px`;
      this.woodCacheKey = '';
      this.computeMetrics();
      this.draw();
    }

    computeMetrics() {
      const size = this.engine ? this.engine.size : 9;
      const coordSpace = this.showCoords ? Math.max(22, this.cssSize * 0.055) : Math.max(14, this.cssSize * 0.035);
      this.padding = coordSpace + (size <= 9 ? 14 : 8);
      this.boardSpan = this.cssSize - this.padding * 2;
      this.cellSize = this.boardSpan / (size - 1);
    }

    gridToPixel(x, y) {
      return {
        px: this.padding + x * this.cellSize,
        py: this.padding + y * this.cellSize,
      };
    }

    pixelToGrid(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      const mx = clientX - rect.left;
      const my = clientY - rect.top;
      const gx = Math.round((mx - this.padding) / this.cellSize);
      const gy = Math.round((my - this.padding) / this.cellSize);

      if (!this.engine || !this.engine.inBounds(gx, gy)) return null;

      // Require cursor within 0.48 cell radius of intersection
      const { px, py } = this.gridToPixel(gx, gy);
      const dist = Math.hypot(mx - px, my - py);
      if (dist > this.cellSize * 0.48) return null;
      return { x: gx, y: gy };
    }

    triggerStoneAnim(x, y) {
      if (!this.engine) return;
      this.stoneAnims.set(this.engine.idx(x, y), performance.now());
    }

    triggerCaptureBurst(capturedList) {
      if (!capturedList || capturedList.length === 0) return;
      const now = performance.now();
      for (const item of capturedList) {
        const { px, py } = this.gridToPixel(item.x, item.y);
        for (let i = 0; i < 8; i++) {
          const angle = (Math.PI * 2 * i) / 8 + Math.random() * 0.4;
          const speed = 0.6 + Math.random() * 1.4;
          this.particles.push({
            x: px,
            y: py,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            radius: 2 + Math.random() * 2.5,
            color: item.color === BLACK ? '#3a3f4a' : '#f7f3e8',
            birth: now,
            life: 420 + Math.random() * 180,
          });
        }
      }
    }

    /**
     * Procedurally paint rich wood grain texture once per size/theme
     */
    ensureWoodTexture() {
      const key = `${this.themeKey}_${this.cssSize}_${this.dpr}`;
      if (this.woodCanvas && this.woodCacheKey === key) return;

      const theme = BOARD_THEMES[this.themeKey] || BOARD_THEMES.kaya;
      const w = this.canvas.width;
      const h = this.canvas.height;
      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const octx = off.getContext('2d');
      octx.scale(this.dpr, this.dpr);

      const s = this.cssSize;

      // Base warm radial/linear gradient
      const bgGrad = octx.createLinearGradient(0, 0, s, s);
      bgGrad.addColorStop(0, theme.woodLight);
      bgGrad.addColorStop(0.5, theme.woodBase);
      bgGrad.addColorStop(1, theme.woodDark);
      octx.fillStyle = bgGrad;
      octx.fillRect(0, 0, s, s);

      // Subtle procedural wood grain lines
      octx.strokeStyle = theme.grainColor;
      octx.lineWidth = 1.2;
      const stripes = Math.floor(s / 5);
      for (let i = 0; i < stripes; i++) {
        const baseY = (i / stripes) * s;
        octx.beginPath();
        octx.moveTo(0, baseY);
        const amp = 1.5 + (i % 5) * 0.8;
        const freq = 0.008 + (i % 7) * 0.0018;
        for (let x = 0; x <= s; x += 24) {
          const dy = Math.sin(x * freq + i * 0.7) * amp;
          octx.lineTo(x, baseY + dy);
        }
        octx.stroke();
      }

      // Inner bevel highlight & edge vignette
      const bevel = octx.createLinearGradient(0, 0, 0, s);
      bevel.addColorStop(0, 'rgba(255,255,255,0.16)');
      bevel.addColorStop(0.04, 'rgba(255,255,255,0)');
      bevel.addColorStop(0.96, 'rgba(0,0,0,0)');
      bevel.addColorStop(1, 'rgba(0,0,0,0.22)');
      octx.fillStyle = bevel;
      octx.fillRect(0, 0, s, s);

      // Crisp border frame
      octx.strokeStyle = theme.borderFrame;
      octx.lineWidth = 3;
      octx.strokeRect(1.5, 1.5, s - 3, s - 3);

      this.woodCanvas = off;
      this.woodCacheKey = key;
    }

    startLoop() {
      const tick = (now) => {
        this.pulsePhase = (now % 1600) / 1600;
        const needsAnim =
          this.particles.length > 0 ||
          this.stoneAnims.size > 0 ||
          this.hintCoord !== null ||
          this.customMarkers.length > 0 ||
          this.libertyHighlights.length > 0 ||
          (this.showAtari && this.engine && !this.engine.gameOver);

        if (needsAnim) {
          this.draw(now);
        }
        this.animFrameId = requestAnimationFrame(tick);
      };
      this.animFrameId = requestAnimationFrame(tick);
    }

    destroy() {
      if (this.animFrameId) cancelAnimationFrame(this.animFrameId);
    }

    draw(now = performance.now()) {
      if (!this.engine) return;
      this.ensureWoodTexture();

      const ctx = this.ctx;
      const theme = BOARD_THEMES[this.themeKey] || BOARD_THEMES.kaya;
      const size = this.engine.size;

      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      // 1. Draw cached wooden board
      ctx.drawImage(this.woodCanvas, 0, 0, this.cssSize, this.cssSize);

      // 2. Draw Grid lines
      ctx.strokeStyle = theme.gridColor;
      ctx.lineWidth = size >= 19 ? 1.0 : 1.25;
      const start = this.padding;
      const end = this.padding + (size - 1) * this.cellSize;

      ctx.beginPath();
      for (let i = 0; i < size; i++) {
        const pos = Math.round(this.padding + i * this.cellSize) + 0.5;
        ctx.moveTo(start, pos);
        ctx.lineTo(end, pos);
        ctx.moveTo(pos, start);
        ctx.lineTo(pos, end);
      }
      ctx.stroke();

      // Thicker outer border line of grid
      ctx.lineWidth = 1.8;
      ctx.strokeRect(start, start, end - start, end - start);

      // 3. Draw Star points (Hoshi)
      const hoshi = this.engine.getHoshi();
      // Add center dot for 7x7 tutorial boards
      const stars = hoshi.length > 0 ? hoshi : size === 7 ? [[3, 3], [2, 2], [4, 2], [2, 4], [4, 4]] : [];
      ctx.fillStyle = theme.hoshiColor;
      const starR = Math.max(2.6, Math.min(4.2, this.cellSize * 0.1));
      for (const [hx, hy] of stars) {
        const { px, py } = this.gridToPixel(hx, hy);
        ctx.beginPath();
        ctx.arc(px, py, starR, 0, Math.PI * 2);
        ctx.fill();
      }

      // 4. Draw Coordinates (A-T, 1-19)
      if (this.showCoords) {
        const fontSize = Math.max(9, Math.min(12.5, this.cellSize * 0.34));
        ctx.font = `600 ${fontSize}px "Segoe UI", system-ui, sans-serif`;
        ctx.fillStyle = theme.coordColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const offset = Math.max(13, this.padding * 0.52);

        for (let i = 0; i < size; i++) {
          const pos = this.padding + i * this.cellSize;
          const colChar = COL_LABELS[i] || '';
          const rowNum = String(size - i);

          ctx.fillText(colChar, pos, start - offset);
          ctx.fillText(colChar, pos, end + offset);
          ctx.fillText(rowNum, start - offset, pos);
          ctx.fillText(rowNum, end + offset, pos);
        }
      }

      // 5. Optional Live Influence Overlay
      if (this.showInfluence && !this.engine.scoringPhase && !this.engine.gameOver) {
        const inf = this.engine.estimateInfluence();
        const sq = this.cellSize * 0.34;
        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            const idx = y * size + x;
            if (this.engine.board[idx] !== EMPTY) continue;
            const v = inf[idx];
            if (Math.abs(v) < 0.35) continue;
            const { px, py } = this.gridToPixel(x, y);
            const alpha = Math.min(0.42, (Math.abs(v) - 0.25) * 0.22);
            ctx.fillStyle = v > 0 ? `rgba(18, 22, 30, ${alpha})` : `rgba(255, 250, 238, ${alpha + 0.08})`;
            ctx.fillRect(px - sq / 2, py - sq / 2, sq, sq);
          }
        }
      }

      // 6. Ko forbidden point marker
      if (this.engine.koPoint >= 0 && !this.engine.scoringPhase && !this.engine.gameOver) {
        const [kx, ky] = this.engine.xy(this.engine.koPoint);
        const { px, py } = this.gridToPixel(kx, ky);
        const ks = this.cellSize * 0.26;
        ctx.strokeStyle = 'rgba(220, 62, 62, 0.85)';
        ctx.lineWidth = 2;
        ctx.strokeRect(px - ks, py - ks, ks * 2, ks * 2);
      }

      // 7. Stones
      const stoneRadius = this.cellSize * 0.455;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const val = this.engine.get(x, y);
          if (val === EMPTY) continue;
          const idx = this.engine.idx(x, y);
          const { px, py } = this.gridToPixel(x, y);

          // Drop-in animation scale
          let scale = 1;
          if (this.stoneAnims.has(idx)) {
            const elapsed = now - this.stoneAnims.get(idx);
            if (elapsed < 150) {
              const t = elapsed / 150;
              scale = 0.72 + 0.28 * (1 - Math.pow(1 - t, 3));
            } else {
              this.stoneAnims.delete(idx);
            }
          }

          const isDead = this.engine.scoringPhase && this.engine.deadStones.has(idx);
          ctx.save();
          if (isDead) ctx.globalAlpha = 0.42;
          this.drawStone(ctx, px, py, stoneRadius * scale, val === BLACK, theme);
          ctx.restore();

          // Dead stone cross mark in scoring phase
          if (isDead) {
            const r = stoneRadius * 0.45;
            ctx.strokeStyle = '#ef4444';
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.moveTo(px - r, py - r);
            ctx.lineTo(px + r, py + r);
            ctx.moveTo(px + r, py - r);
            ctx.lineTo(px - r, py + r);
            ctx.stroke();
          }
        }
      }

      // 8. Atari Warnings (groups with 1 liberty)
      if (this.showAtari && !this.engine.scoringPhase && !this.engine.gameOver) {
        const ataris = this.engine.getAtariGroups();
        const pulse = 0.5 + 0.5 * Math.sin(this.pulsePhase * Math.PI * 2);
        for (const grp of ataris) {
          for (const idx of grp.stones) {
            const [ax, ay] = this.engine.xy(idx);
            const { px, py } = this.gridToPixel(ax, ay);
            ctx.strokeStyle = `rgba(245, 92, 66, ${0.45 + pulse * 0.45})`;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.arc(px, py, stoneRadius * 0.96, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      }

      // 9. Last Move Marker
      if (this.engine.lastMove && !this.engine.lastMove.pass && !this.engine.scoringPhase) {
        const { x, y, color } = this.engine.lastMove;
        if (this.engine.get(x, y) === color) {
          const { px, py } = this.gridToPixel(x, y);
          ctx.strokeStyle = color === BLACK ? '#f5c26b' : '#d96b27';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.arc(px, py, stoneRadius * 0.36, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // 10. Territory Overlay (Scoring phase, Finished game, or Tutorial)
      const territoryMap =
        this.forceTerritoryMap ||
        (this.engine.scoringPhase ? this.engine.calculateScore().territoryMap : null) ||
        (this.engine.gameOver && this.engine.finalScore ? this.engine.finalScore.territoryMap : null);

      if (territoryMap) {
        const sq = Math.max(6, this.cellSize * 0.32);
        for (let i = 0; i < territoryMap.length; i++) {
          const owner = territoryMap[i];
          if (owner === EMPTY) continue;
          const [tx, ty] = this.engine.xy(i);
          const { px, py } = this.gridToPixel(tx, ty);
          ctx.save();
          if (owner === BLACK) {
            ctx.fillStyle = 'rgba(15, 18, 24, 0.85)';
            ctx.strokeStyle = 'rgba(230, 180, 103, 0.7)';
          } else {
            ctx.fillStyle = 'rgba(252, 249, 240, 0.92)';
            ctx.strokeStyle = 'rgba(40, 32, 20, 0.45)';
          }
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.roundRect(px - sq / 2, py - sq / 2, sq, sq, 3);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }

      // 11. Liberty Highlights (Tutorial)
      if (this.libertyHighlights.length > 0) {
        const pulse = 0.65 + 0.35 * Math.sin(this.pulsePhase * Math.PI * 2);
        for (const pt of this.libertyHighlights) {
          const { px, py } = this.gridToPixel(pt.x, pt.y);
          ctx.save();
          ctx.fillStyle = `rgba(34, 197, 94, ${0.28 * pulse})`;
          ctx.beginPath();
          ctx.arc(px, py, this.cellSize * 0.34, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#22c55e';
          ctx.beginPath();
          ctx.arc(px, py, this.cellSize * 0.14, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // 12. Custom Tutorial Markers
      for (const m of this.customMarkers) {
        const { px, py } = this.gridToPixel(m.x, m.y);
        const pulse = 0.7 + 0.3 * Math.sin(this.pulsePhase * Math.PI * 2);
        ctx.save();
        ctx.strokeStyle = `rgba(245, 158, 11, ${pulse})`;
        ctx.fillStyle = 'rgba(245, 158, 11, 0.22)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(px, py, this.cellSize * 0.34, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (m.text) {
          ctx.fillStyle = '#1f1407';
          ctx.font = `700 ${Math.round(this.cellSize * 0.38)}px system-ui`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(m.text, px, py + 1);
        }
        ctx.restore();
      }

      // 13. Hint Highlight
      if (this.hintCoord) {
        const { px, py } = this.gridToPixel(this.hintCoord.x, this.hintCoord.y);
        const pulse = 0.55 + 0.45 * Math.sin(this.pulsePhase * Math.PI * 2);
        ctx.save();
        ctx.strokeStyle = `rgba(16, 185, 129, ${0.65 + pulse * 0.35})`;
        ctx.fillStyle = `rgba(16, 185, 129, ${0.18 + pulse * 0.12})`;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.arc(px, py, stoneRadius * (0.85 + pulse * 0.12), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#065f46';
        ctx.beginPath();
        ctx.arc(px, py, stoneRadius * 0.22, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 14. Hover Preview Stone
      if (this.interactive && this.hoverCoord && !this.engine.gameOver && !this.engine.scoringPhase) {
        const { x, y } = this.hoverCoord;
        if (this.engine.get(x, y) === EMPTY) {
          const check = this.engine.checkMove(x, y, this.engine.turn);
          const { px, py } = this.gridToPixel(x, y);
          ctx.save();
          if (check.valid) {
            ctx.globalAlpha = 0.48;
            this.drawStone(ctx, px, py, stoneRadius * 0.96, this.engine.turn === BLACK, theme, true);
          } else {
            // Illegal move indicator (suicide or Ko)
            const r = stoneRadius * 0.34;
            ctx.strokeStyle = 'rgba(239, 68, 68, 0.9)';
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            ctx.moveTo(px - r, py - r);
            ctx.lineTo(px + r, py + r);
            ctx.moveTo(px + r, py - r);
            ctx.lineTo(px - r, py + r);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // 15. Capture Burst Particles
      if (this.particles.length > 0) {
        const remaining = [];
        for (const p of this.particles) {
          const age = now - p.birth;
          if (age >= p.life) continue;
          const t = age / p.life;
          p.x += p.vx;
          p.y += p.vy;
          ctx.save();
          ctx.globalAlpha = 1 - t;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius * (1 - t * 0.5), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          remaining.push(p);
        }
        this.particles = remaining;
      }

      ctx.restore();
    }

    /**
     * Draw a realistic 3D-shaded Go stone (Slate Black or Clam-Shell White)
     */
    drawStone(ctx, px, py, r, isBlack, theme, isGhost = false) {
      // Soft contact shadow
      if (!isGhost) {
        ctx.save();
        ctx.fillStyle = isBlack ? theme.blackShadow : theme.whiteShadow;
        ctx.beginPath();
        ctx.arc(px + r * 0.14, py + r * 0.18, r * 0.98, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (isBlack) {
        // Slate Black stone with subtle cool specular sheen
        const grad = ctx.createRadialGradient(
          px - r * 0.32,
          py - r * 0.32,
          r * 0.08,
          px,
          py,
          r
        );
        grad.addColorStop(0, '#4f5561');
        grad.addColorStop(0.28, '#23262d');
        grad.addColorStop(0.75, '#111317');
        grad.addColorStop(1, '#08090b');

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();

        // Subtle rim reflection
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      } else {
        // Clam Shell White stone (warm ivory with pearlescent glow)
        const grad = ctx.createRadialGradient(
          px - r * 0.3,
          py - r * 0.3,
          r * 0.06,
          px,
          py,
          r
        );
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.45, '#f6f2e9');
        grad.addColorStop(0.82, '#dfd8c8');
        grad.addColorStop(1, '#bcb3a2');

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(90, 78, 60, 0.25)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }
  }

  global.GoRenderer = GoRenderer;
  global.GoBoardThemes = BOARD_THEMES;
})(window);

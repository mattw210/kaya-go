/**
 * Customizable Multi-Level Go (Cờ Vây) AI Engine
 * Combines tactical heuristics, local shape analysis, and time-sliced MCTS (UCT)
 * with adjustable difficulty (Level 1-10), play style, and thinking time.
 */
(function (global) {
  'use strict';

  const { EMPTY, BLACK, WHITE, DIRS, opponent } = global.GoConstants;

  const LEVEL_PROFILES = {
    1:  { name: 'Nhập môn',     rank: '25 Kyu', noise: 38, mctsMs: 0,    maxPlayouts: 0,    topK: 18, blindChance: 0.35 },
    2:  { name: 'Tập sự',       rank: '20 Kyu', noise: 24, mctsMs: 0,    maxPlayouts: 0,    topK: 14, blindChance: 0.20 },
    3:  { name: 'Sơ cấp',       rank: '15 Kyu', noise: 12, mctsMs: 0,    maxPlayouts: 0,    topK: 10, blindChance: 0.08 },
    4:  { name: 'Cơ bản',       rank: '12 Kyu', noise: 5,  mctsMs: 120,  maxPlayouts: 40,   topK: 10, blindChance: 0.0 },
    5:  { name: 'Trung bình',   rank: '9 Kyu',  noise: 2.5,mctsMs: 280,  maxPlayouts: 110,  topK: 12, blindChance: 0.0 },
    6:  { name: 'Khá',          rank: '6 Kyu',  noise: 1.2,mctsMs: 480,  maxPlayouts: 210,  topK: 14, blindChance: 0.0 },
    7:  { name: 'Nâng cao',     rank: '3 Kyu',  noise: 0.6,mctsMs: 750,  maxPlayouts: 360,  topK: 16, blindChance: 0.0 },
    8:  { name: 'Kỳ thủ',       rank: '1 Kyu',  noise: 0.3,mctsMs: 1100, maxPlayouts: 550,  topK: 18, blindChance: 0.0 },
    9:  { name: 'Chuyên nghiệp',rank: '1 Dan',  noise: 0.1,mctsMs: 1600, maxPlayouts: 850,  topK: 20, blindChance: 0.0 },
    10: { name: 'Đại sư',       rank: '3 Dan',  noise: 0.0,mctsMs: 2400, maxPlayouts: 1300, topK: 24, blindChance: 0.0 },
  };

  class GoAI {
    constructor() {
      this.cancelled = false;
      this.hopelessStreak = 0;
    }

    static getProfile(level) {
      const lv = Math.max(1, Math.min(10, Math.round(level)));
      return { level: lv, ...LEVEL_PROFILES[lv] };
    }

    cancel() {
      this.cancelled = true;
    }

    resetState() {
      this.hopelessStreak = 0;
    }

    /**
     * Estimate live score balance from aiColor's perspective (positive = AI ahead, negative = AI behind).
     * Combines stones on board, enclosed territory, open-point influence, and Komi.
     */
    estimateScoreDiff(engine, aiColor) {
      const size = engine.size;
      const area = engine.calculateScore();
      const inf = engine.estimateInfluence();

      let blackEst = area.blackStones + area.blackTerritory;
      let whiteEst = area.whiteStones + area.whiteTerritory + engine.komi;

      // Add soft influence credit for unenclosed empty points
      for (let i = 0; i < engine.board.length; i++) {
        if (engine.board[i] !== EMPTY || area.territoryMap[i] !== EMPTY) continue;
        const v = inf[i];
        if (v > 0.45) blackEst += Math.min(0.85, (v - 0.3) * 0.45);
        else if (v < -0.45) whiteEst += Math.min(0.85, (-v - 0.3) * 0.45);
      }

      const blackMinusWhite = blackEst - whiteEst;
      return aiColor === BLACK ? blackMinusWhite : -blackMinusWhite;
    }

    /**
     * Determine whether AI should resign gracefully when hopelessly behind.
     */
    evaluateResignation(engine, aiColor, topCandidateScore, mctsWinRate = null, mctsRealVisits = 0) {
      // Never resign if opponent just passed (let normal pass + scoring show full score)
      if (engine.consecutivePasses >= 1) {
        this.hopelessStreak = 0;
        return null;
      }

      const size = engine.size;
      const minMoves = size === 9 ? 24 : size === 13 ? 44 : 76;
      const severeDeficit = size === 9 ? 18 : size === 13 ? 28 : 42;
      const landslideDeficit = size === 9 ? 29 : size === 13 ? 44 : 64;

      const stoneCount = this.countStones(engine.board);
      const opp = opponent(aiColor);
      const captureDeficit = engine.captures[opp] - engine.captures[aiColor];

      // Allow slightly earlier resignation if massive capture blowout occurred
      const earlyBlowout = engine.moveNumber >= Math.floor(minMoves * 0.72) && captureDeficit >= 10;
      if (engine.moveNumber < minMoves && !earlyBlowout) {
        this.hopelessStreak = 0;
        return null;
      }

      // Don't resign if a huge tactical capture/save is immediately available
      if (topCandidateScore >= 130) {
        this.hopelessStreak = 0;
        return null;
      }

      const diff = this.estimateScoreDiff(engine, aiColor); // negative = AI losing
      const deficit = -diff;

      if (deficit < severeDeficit) {
        this.hopelessStreak = 0;
        return null;
      }

      // Confirm hopelessness via rollout win rate
      let winRate = mctsWinRate;
      if (winRate === null || mctsRealVisits < 16) {
        // Quick 24-playout verification for low-level AI or low-visit nodes
        let wins = 0;
        const trials = 24;
        for (let i = 0; i < trials; i++) {
          const sim = engine.clone();
          wins += this.runPlayout(sim, aiColor);
        }
        winRate = wins / trials;
      }

      const isHopeless = winRate <= 0.06;
      const isLandslide = deficit >= landslideDeficit && winRate <= 0.03;

      if (isHopeless) {
        this.hopelessStreak += 1;
      } else {
        this.hopelessStreak = 0;
      }

      if (isLandslide || this.hopelessStreak >= 2) {
        this.hopelessStreak = 0;
        const colorName = aiColor === BLACK ? 'Đen' : 'Trắng';
        return {
          resign: true,
          pass: false,
          reason: `Máy (${colorName}) nhận thấy cách biệt quá lớn (~${Math.round(deficit)} điểm) và đã xin đầu hàng!`,
        };
      }

      return null;
    }

    /**
     * Evaluate all legal non-eye moves and return sorted candidates with scores & reasons.
     */
    evaluateCandidates(engine, color, style = 'balanced') {
      const size = engine.size;
      const opp = opponent(color);
      const candidates = [];
      const stoneCount = this.countStones(engine.board);
      const totalCells = size * size;
      const fillRatio = stoneCount / totalCells;

      const styleAggro = style === 'aggressive' ? 1.35 : style === 'territorial' ? 0.8 : 1.0;
      const styleTerr = style === 'territorial' ? 1.35 : style === 'aggressive' ? 0.85 : 1.0;

      // Precompute existing Atari groups for fast lookup
      const ownAtariLibs = new Map(); // libIdx -> total stones saved
      const oppAtariLibs = new Map(); // libIdx -> total stones captured
      const visited = new Uint8Array(totalCells);

      for (let i = 0; i < totalCells; i++) {
        const c = engine.board[i];
        if (c === EMPTY || visited[i]) continue;
        const [gx, gy] = engine.xy(i);
        const grp = engine.getGroup(gx, gy);
        for (const s of grp.stones) visited[s] = 1;
        if (grp.liberties.size === 1) {
          const lib = grp.liberties.values().next().value;
          if (c === color) {
            ownAtariLibs.set(lib, (ownAtariLibs.get(lib) || 0) + grp.stones.length);
          } else {
            oppAtariLibs.set(lib, (oppAtariLibs.get(lib) || 0) + grp.stones.length);
          }
        }
      }

      const lastMove = engine.lastMove && !engine.lastMove.pass ? engine.lastMove : null;

      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const idx = y * size + x;
          if (engine.board[idx] !== EMPTY || idx === engine.koPoint) continue;

          // Never fill own true eye
          if (engine.isSimpleEye(x, y, color)) continue;

          const check = engine.checkMove(x, y, color);
          if (!check.valid) continue;

          let score = 0;
          let reason = 'Phát triển hình cờ & mở rộng ảnh hưởng';

          // 1. Direct Capture!
          if (check.capturedIndices.length > 0) {
            score += (55 + check.capturedIndices.length * 28) * styleAggro;
            reason = `Ăn ${check.capturedIndices.length} quân đối phương!`;
          }

          // Simulate move locally to inspect resulting liberties and opponent ataris
          engine.board[idx] = color;
          for (const cap of check.capturedIndices) engine.board[cap] = EMPTY;

          const ownGroup = engine.getGroup(x, y);
          const ownLibs = ownGroup.liberties.size;

          // Check if we put opponent groups into Atari (or reduce to 2 liberties)
          let putOppInAtariStones = 0;
          let reduceOppTo2 = 0;
          let adjOwnGroups = new Set();
          let adjOppCount = 0;
          let adjOwnCount = 0;

          for (const [dx, dy] of DIRS) {
            const nx = x + dx;
            const ny = y + dy;
            if (!engine.inBounds(nx, ny)) continue;
            const nVal = engine.get(nx, ny);
            if (nVal === opp) {
              adjOppCount++;
              const oppGrp = engine.getGroup(nx, ny);
              if (oppGrp.liberties.size === 1) {
                putOppInAtariStones += oppGrp.stones.length;
              } else if (oppGrp.liberties.size === 2) {
                reduceOppTo2 += oppGrp.stones.length;
              }
            } else if (nVal === color) {
              adjOwnCount++;
              adjOwnGroups.add(nx + ',' + ny);
            }
          }

          // Revert temporary board changes
          engine.board[idx] = EMPTY;
          for (const cap of check.capturedIndices) engine.board[cap] = opp;

          // 2. Self-Atari penalty (unless capturing)
          if (ownLibs === 1 && check.capturedIndices.length === 0) {
            // If saving a bigger group but still only 1 liberty, that's throwing stones in!
            score -= 42 + ownGroup.stones.length * 8;
            if (score < -20) reason = 'Nước đi rủi ro (tự đưa vào Atari)';
          } else if (ownAtariLibs.has(idx)) {
            // 3. Successfully escaping Atari (now has >= 2 liberties)
            const saved = ownAtariLibs.get(idx);
            const bonus = (45 + saved * 22) * (ownLibs >= 3 ? 1.15 : 1.0);
            score += bonus;
            if (check.capturedIndices.length === 0) {
              reason = `Cứu nhóm ${saved} quân đang bị Atari!`;
            }
          }

          // 4. Putting opponent in Atari
          if (putOppInAtariStones > 0 && ownLibs >= 2) {
            score += (26 + putOppInAtariStones * 10) * styleAggro;
            if (check.capturedIndices.length === 0 && !ownAtariLibs.has(idx)) {
              reason = 'Đe dọa ăn quân đối phương (Atari)!';
            }
          } else if (reduceOppTo2 > 0 && ownLibs >= 2) {
            score += Math.min(14, reduceOppTo2 * 3.5) * styleAggro;
          }

          // 5. Prevent opponent from filling their own eye? No - check if this destroys opponent's eye!
          if (engine.isSimpleEye(x, y, opp)) {
            score += 18 * styleAggro;
            if (score > 20 && check.capturedIndices.length === 0) {
              reason = 'Phá mắt đối phương!';
            }
          }

          // 6. Local shape: Cut & Connect (diagonal & orthogonal synergy)
          let diagOwn = 0;
          let diagOpp = 0;
          const diags = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
          for (const [dx, dy] of diags) {
            const nx = x + dx;
            const ny = y + dy;
            if (!engine.inBounds(nx, ny)) continue;
            const v = engine.get(nx, ny);
            if (v === color) diagOwn++;
            else if (v === opp) diagOpp++;
          }

          // Connecting two separate friendly groups
          if (adjOwnCount >= 2 && ownLibs >= 2) {
            score += 9 * styleTerr;
            if (score < 35 && adjOppCount > 0) reason = 'Nối liền nhóm quân vững chắc';
          }
          // Cutting opponent diagonals (cross-cut / wedge)
          if (adjOppCount >= 2 && ownLibs >= 2) {
            score += 12 * styleAggro;
            if (score < 35) reason = 'Cắt đứt liên kết quân đối phương';
          }
          // Knight's move / diagonal support (good shape, avoids clumping)
          if (adjOwnCount === 0 && diagOwn >= 1 && ownLibs >= 3) {
            score += 6.5 * styleTerr;
          }
          // Penalize ugly "empty triangle" / excessive clumping when no enemies nearby
          if (adjOwnCount >= 3 && adjOppCount === 0 && diagOpp === 0 && !ownAtariLibs.has(idx)) {
            score -= 14;
          }

          // 7. Line / Positional evaluation (Corner -> Side -> Center)
          const distEdgeX = Math.min(x, size - 1 - x);
          const distEdgeY = Math.min(y, size - 1 - y);
          const minEdge = Math.min(distEdgeX, distEdgeY);
          const maxEdge = Math.max(distEdgeX, distEdgeY);

          if (fillRatio < 0.28) {
            // Opening phase: strongly prefer corners (3rd/4th line intersections) and star points
            const isCornerZone =
              (distEdgeX === 2 || distEdgeX === 3) && (distEdgeY === 2 || distEdgeY === 3);
            if (isCornerZone && adjOwnCount === 0 && adjOppCount === 0 && diagOwn === 0 && diagOpp === 0) {
              score += (16 + (distEdgeX === 2 && distEdgeY === 2 ? 2 : 0)) * styleTerr;
              if (score < 30) reason = 'Chiếm góc chiến lược (Điểm Sao / Komoku)';
            } else if (minEdge === 2 || minEdge === 3) {
              score += 7 * styleTerr;
              if (score < 22 && maxEdge >= 4) reason = 'Mở rộng biên chiến lược';
            } else if (minEdge === 0) {
              score -= 14; // Avoid 1st line early
            } else if (minEdge === 1) {
              score -= 5; // Avoid 2nd line early unless fighting
            }
          } else {
            // Midgame / Endgame
            if (minEdge === 0 && adjOppCount === 0) score -= 7;
            else if (minEdge === 2 || minEdge === 3) score += 3.5 * styleTerr;
          }

          // 8. Local response near opponent's last move
          if (lastMove) {
            const distLast = Math.abs(x - lastMove.x) + Math.abs(y - lastMove.y);
            if (distLast === 1) score += 8 * styleAggro;
            else if (distLast === 2) score += 6.5;
            else if (distLast === 3) score += 3.0;
          }

          // 9. Bonus for claiming open neutral territory (not already deeply owned)
          if (adjOwnCount === 0 && adjOppCount === 0 && fillRatio > 0.15) {
            // Slight bonus for empty space with decent liberties
            score += Math.min(5, ownLibs * 1.1) * styleTerr;
          }

          // 10. Slight center tie-breaker on small boards early
          if (size === 9 && x === 4 && y === 4 && stoneCount <= 2) {
            score += 11;
            reason = 'Chiếm Thiên Nguyên (trung tâm bàn 9×9)';
          }

          candidates.push({ x, y, idx, score, reason });
        }
      }

      candidates.sort((a, b) => b.score - a.score);
      return candidates;
    }

    countStones(board) {
      let n = 0;
      for (let i = 0; i < board.length; i++) if (board[i] !== EMPTY) n++;
      return n;
    }

    /**
     * Fast heuristic-guided playout for MCTS
     */
    runPlayout(simEngine, rootColor) {
      const size = simEngine.size;
      const total = size * size;
      const maxSteps = size === 9 ? 54 : size === 13 ? 72 : 80;
      let passes = 0;

      for (let step = 0; step < maxSteps && passes < 2; step++) {
        const cur = simEngine.turn;
        let played = false;

        // Sample random empty spots with quick eye-protection & tactical preference
        const tries = Math.min(28, total);
        let bestIdx = -1;
        let bestQuick = -999;

        for (let t = 0; t < tries; t++) {
          const idx = Math.floor(Math.random() * total);
          if (simEngine.board[idx] !== EMPTY || idx === simEngine.koPoint) continue;
          const x = idx % size;
          const y = (idx - x) / size;
          if (simEngine.isSimpleEye(x, y, cur)) continue;

          // Quick local score: prefer adjacent to enemy or 3rd line
          let q = Math.random() * 4;
          const opp = cur === BLACK ? WHITE : BLACK;
          if (x > 0 && simEngine.board[idx - 1] === opp) q += 2.5;
          if (x < size - 1 && simEngine.board[idx + 1] === opp) q += 2.5;
          if (y > 0 && simEngine.board[idx - size] === opp) q += 2.5;
          if (y < size - 1 && simEngine.board[idx + size] === opp) q += 2.5;

          if (q > bestQuick) {
            bestQuick = q;
            bestIdx = idx;
          }
        }

        if (bestIdx !== -1 && simEngine.playMoveFast(bestIdx)) {
          played = true;
          passes = 0;
        }

        if (!played) {
          simEngine.turn = cur === BLACK ? WHITE : BLACK;
          simEngine.koPoint = -1;
          passes++;
        }
      }

      // Fast Chinese Area Score evaluation
      const score = simEngine.calculateScore();
      const winner = score.winner;
      if (winner === rootColor) return 1.0;
      if (winner === 'DRAW') return 0.5;
      return 0.0;
    }

    /**
     * Choose the best move asynchronously (time-sliced so UI stays responsive).
     * Options: { level: 1..10, style: 'balanced'|'aggressive'|'territorial', thinkTimeMs?: number }
     */
    async chooseMove(engine, options = {}) {
      this.cancelled = false;
      const level = Math.max(1, Math.min(10, Math.round(options.level || 5)));
      const style = options.style || 'balanced';
      const profile = GoAI.getProfile(level);
      const color = engine.turn;

      const candidates = this.evaluateCandidates(engine, color, style);

      // Should AI pass?
      if (candidates.length === 0) {
        return { pass: true, reason: 'Không còn nước đi hợp lệ.' };
      }

      const stoneCount = this.countStones(engine.board);
      const fillRatio = stoneCount / (engine.size * engine.size);
      const topScore = candidates[0].score;

      // Pass if opponent passed and we have no genuinely valuable moves left
      if (engine.consecutivePasses >= 1 && topScore < 6 && fillRatio > 0.35) {
        const curScore = engine.calculateScore();
        const aiAhead = color === BLACK ? curScore.diff > 0 : curScore.diff < 0;
        if (aiAhead || topScore < 2) {
          return { pass: true, reason: 'Bàn cờ đã ổn định, Máy chọn bỏ lượt.' };
        }
      }
      // Pass if board is very full and best move is negative
      if (fillRatio > 0.72 && topScore < -4) {
        return { pass: true, reason: 'Không còn nước đi có lợi.' };
      }

      // Small delay for natural pacing on low levels
      const targetTimeMs =
        typeof options.thinkTimeMs === 'number'
          ? options.thinkTimeMs
          : profile.mctsMs;

      const allowResign = options.allowResign !== false;

      // Levels 1-3 (pure heuristic + beginner imperfection)
      if (level <= 3 || targetTimeMs <= 50 || profile.maxPlayouts === 0) {
        await new Promise((r) => setTimeout(r, 220 + Math.random() * 180));
        if (this.cancelled) return null;

        if (allowResign) {
          const resignDecision = this.evaluateResignation(engine, color, topScore, null, 0);
          if (resignDecision) return resignDecision;
        }

        // Beginners sometimes miss tactical captures (blindChance)
        if (Math.random() < profile.blindChance && candidates.length > 3) {
          const pool = candidates.slice(0, Math.min(profile.topK, candidates.length));
          const pick = pool[Math.floor(Math.random() * pool.length)];
          return { x: pick.x, y: pick.y, pass: false, reason: pick.reason };
        }

        // Add Gaussian-like noise to top candidates
        const pool = candidates.slice(0, Math.min(profile.topK, candidates.length));
        let best = pool[0];
        let bestVal = -Infinity;
        for (const c of pool) {
          const jitter = (Math.random() - 0.5) * 2 * profile.noise;
          const v = c.score + jitter;
          if (v > bestVal) {
            bestVal = v;
            best = c;
          }
        }
        return { x: best.x, y: best.y, pass: false, reason: best.reason };
      }

      // Levels 4-10: Heuristic-initialized MCTS (Flat/1-ply UCT with progressive playouts)
      // Scale candidate pool and playout budget by board size so 19x19 stays fast
      const sizeScale = engine.size === 9 ? 1.0 : engine.size === 13 ? 0.65 : 0.35;
      const topK = Math.min(profile.topK, candidates.length);
      const pool = candidates.slice(0, topK);

      // Normalize heuristic scores into prior win-rate bonus [0..1]
      const maxH = pool[0].score;
      const minH = pool[pool.length - 1].score;
      const spanH = Math.max(10, maxH - minH);

      const nodes = pool.map((c) => {
        const prior = (c.score - minH) / spanH; // 0..1
        // Seed virtual visits with heuristic knowledge so AI never plays absurd moves
        const priorWeight = engine.size === 19 ? 14 : engine.size === 13 ? 10 : 6;
        return {
          candidate: c,
          visits: priorWeight,
          wins: prior * priorWeight,
          realVisits: 0,
          realWins: 0,
          prior,
        };
      });

      const budgetMs = Math.max(120, targetTimeMs);
      const maxPlayouts = Math.max(
        35,
        Math.round((profile.maxPlayouts * (budgetMs / Math.max(120, profile.mctsMs))) * sizeScale)
      );

      const startTime = performance.now();
      let totalVisits = nodes.reduce((acc, n) => acc + n.visits, 0);
      let completedPlayouts = 0;
      const C = 1.15;

      // Time-sliced loop: run small batches, yield to event loop every ~14ms
      while (completedPlayouts < maxPlayouts && performance.now() - startTime < budgetMs) {
        if (this.cancelled) return null;

        const batchEnd = performance.now() + 14;
        while (
          completedPlayouts < maxPlayouts &&
          performance.now() < batchEnd &&
          performance.now() - startTime < budgetMs
        ) {
          // UCT selection
          let chosen = nodes[0];
          let bestUct = -Infinity;
          const logTotal = Math.log(totalVisits + 1);

          for (let i = 0; i < nodes.length; i++) {
            const n = nodes[i];
            const uct = n.wins / n.visits + C * Math.sqrt(logTotal / n.visits);
            if (uct > bestUct) {
              bestUct = uct;
              chosen = n;
            }
          }

          // Clone board, apply candidate move, simulate playout
          const sim = engine.clone();
          sim.playMoveFast(chosen.candidate.idx);
          const result = this.runPlayout(sim, color);

          chosen.visits += 1;
          chosen.realVisits += 1;
          chosen.wins += result;
          chosen.realWins += result;
          totalVisits += 1;
          completedPlayouts += 1;
        }

        // Yield to UI thread so animations & clicks stay butter smooth
        await new Promise((r) => setTimeout(r, 0));
      }

      if (this.cancelled) return null;

      // Check resignation based on actual MCTS rollout win rate across all real playouts
      if (allowResign && completedPlayouts > 0) {
        let totalRealWins = 0;
        let maxNodeWinRate = 0;
        for (const n of nodes) {
          totalRealWins += n.realWins;
          if (n.realVisits >= 6) {
            const nr = n.realWins / n.realVisits;
            if (nr > maxNodeWinRate) maxNodeWinRate = nr;
          }
        }
        const overallWinRate = Math.max(maxNodeWinRate, totalRealWins / completedPlayouts);
        const resignDecision = this.evaluateResignation(
          engine,
          color,
          topScore,
          overallWinRate,
          completedPlayouts
        );
        if (resignDecision) return resignDecision;
      }

      // Select best node combining MCTS winrate + heuristic tie-break + slight level noise
      let bestNode = nodes[0];
      let bestFinal = -Infinity;
      for (const n of nodes) {
        const winRate = n.wins / n.visits;
        const jitter = (Math.random() - 0.5) * 0.04 * profile.noise;
        const score = winRate + n.prior * 0.12 + jitter;
        if (score > bestFinal) {
          bestFinal = score;
          bestNode = n;
        }
      }

      return {
        x: bestNode.candidate.x,
        y: bestNode.candidate.y,
        pass: false,
        reason: bestNode.candidate.reason,
        winRate: Math.round((bestNode.wins / bestNode.visits) * 100),
        playouts: completedPlayouts,
      };
    }

    /**
     * Quick synchronous hint for learners with clear explanation
     */
    getHint(engine) {
      const candidates = this.evaluateCandidates(engine, engine.turn, 'balanced');
      if (candidates.length === 0) {
        return { pass: true, reason: 'Không còn nước đi có lợi — bạn nên Bỏ lượt (Pass) để tính điểm.' };
      }
      const best = candidates[0];
      if (best.score < -3) {
        return { pass: true, reason: 'Các nước đi còn lại đều bất lợi — bạn nên Bỏ lượt (Pass).' };
      }
      return {
        x: best.x,
        y: best.y,
        pass: false,
        reason: best.reason,
      };
    }
  }

  global.GoAI = GoAI;
  global.GoAILevels = LEVEL_PROFILES;
})(window);

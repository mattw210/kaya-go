/**
 * Main Application Controller for Kaya Go (Cờ Vây)
 * Wires together GoEngine, GoAI, GoRenderer, GoSound, and GoTutorialLessons.
 */
(function (global) {
  'use strict';

  const { EMPTY, BLACK, WHITE, coordToLabel } = global.GoConstants;

  const state = {
    mode: 'pvai',         // 'pvai' | 'pvp'
    boardSize: 9,         // 9 | 13 | 19
    humanColor: BLACK,    // BLACK (1) | WHITE (2) when mode === 'pvai'
    aiLevel: 5,           // 1..10
    aiStyle: 'balanced',  // 'balanced' | 'aggressive' | 'territorial'
    aiAutoResign: true,   // AI resigns gracefully when hopelessly behind
    thinkTimeMs: 0,       // 0 = auto by level
    komi: 6.5,
    boardTheme: 'kaya',
    isAiThinking: false,
    sessionId: 0,
    moveLog: [],

    // Tutorial state
    tutIndex: 0,
    tutSolved: false,
    tutCompleted: new Set(),
  };

  // Load saved tutorial progress
  try {
    const saved = JSON.parse(localStorage.getItem('kaya_go_tut_done') || '[]');
    if (Array.isArray(saved)) saved.forEach((id) => state.tutCompleted.add(id));
  } catch (_) {}

  const engine = new global.GoEngine(state.boardSize, state.komi);
  const ai = new global.GoAI();
  let renderer = null;

  let tutEngine = null;
  let tutRenderer = null;
  let toastTimer = null;

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function showToast(message, type = 'info', duration = 3200) {
    const el = $('board-toast');
    if (!el) return;
    clearTimeout(toastTimer);
    el.textContent = message;
    el.className = 'board-toast' + (type !== 'info' ? ` ${type}` : '');
    toastTimer = setTimeout(() => {
      el.classList.add('hidden');
    }, duration);
  }

  function isHumanTurn() {
    if (engine.gameOver || engine.scoringPhase) return false;
    if (state.mode === 'pvp') return true;
    return engine.turn === state.humanColor;
  }

  // ==================== GAME LIFECYCLE ====================

  function startNewGame() {
    state.sessionId++;
    ai.cancel();
    ai.resetState();
    state.isAiThinking = false;
    state.moveLog = [];

    engine.reset(state.boardSize, state.komi);
    renderer.setEngine(engine);
    renderer.hintCoord = null;
    renderer.hoverCoord = null;

    $('modal-result').classList.add('hidden');
    updateUI();

    // If PvAI and human chose White, trigger AI's first move as Black
    if (state.mode === 'pvai' && state.humanColor === WHITE) {
      triggerAiMove();
    }
  }

  function handleBoardClick(e) {
    const coord = renderer.pixelToGrid(e.clientX, e.clientY);
    if (!coord) return;

    // Scoring phase: toggle dead stones
    if (engine.scoringPhase) {
      if (engine.toggleDeadGroup(coord.x, coord.y)) {
        global.GoSound.playStone(true);
        renderer.draw();
        updateUI();
      }
      return;
    }

    if (!isHumanTurn() || state.isAiThinking) return;

    const result = engine.playMove(coord.x, coord.y);
    if (!result.valid) {
      global.GoSound.playError();
      showToast(result.reason, 'error', 2600);
      return;
    }

    renderer.hintCoord = null;
    renderer.triggerStoneAnim(coord.x, coord.y);
    global.GoSound.playStone(result.move.color === BLACK);

    if (result.captured.length > 0) {
      renderer.triggerCaptureBurst(result.captured);
      global.GoSound.playCapture(result.captured.length);
    }

    pushMoveLog(result.move);
    renderer.draw();
    updateUI();

    if (state.mode === 'pvai' && !engine.gameOver && !engine.scoringPhase) {
      triggerAiMove();
    }
  }

  async function triggerAiMove() {
    if (engine.gameOver || engine.scoringPhase) return;
    if (state.mode !== 'pvai' || engine.turn === state.humanColor) return;

    const mySession = state.sessionId;
    state.isAiThinking = true;
    renderer.interactive = false;
    updateUI();

    const aiOptions = {
      level: state.aiLevel,
      style: state.aiStyle,
      allowResign: state.aiAutoResign,
      thinkTimeMs: state.thinkTimeMs > 0 ? state.thinkTimeMs : undefined,
    };

    try {
      const choice = await ai.chooseMove(engine, aiOptions);
      if (mySession !== state.sessionId || !choice) return;

      state.isAiThinking = false;
      renderer.interactive = true;

      if (choice.resign) {
        const aiColor = engine.turn;
        engine.resign(aiColor, choice.reason);
        state.moveLog.push({
          num: engine.moveNumber + 1,
          color: aiColor,
          label: 'Đầu hàng',
          captured: 0,
        });
        global.GoSound.playSuccess();
        showToast(`🏳️ ${choice.reason}`, 'hint', 4500);
        renderer.draw();
        updateUI();
        openResultModal(null);
        return;
      }

      if (choice.pass) {
        engine.pass();
        global.GoSound.playPass();
        pushMoveLog(engine.lastMove);
        showToast(
          engine.scoringPhase
            ? 'Cả 2 bên đã bỏ lượt — bước vào giai đoạn Tính điểm!'
            : 'Máy đã Bỏ lượt (Pass).',
          'info',
          3200
        );
      } else {
        const res = engine.playMove(choice.x, choice.y);
        if (res.valid) {
          renderer.triggerStoneAnim(choice.x, choice.y);
          global.GoSound.playStone(res.move.color === BLACK);
          if (res.captured.length > 0) {
            renderer.triggerCaptureBurst(res.captured);
            global.GoSound.playCapture(res.captured.length);
          }
          pushMoveLog(res.move);
        } else {
          // Fallback safety pass
          engine.pass();
          pushMoveLog(engine.lastMove);
        }
      }

      renderer.draw();
      updateUI();
    } catch (err) {
      console.error('AI error:', err);
      state.isAiThinking = false;
      renderer.interactive = true;
      updateUI();
    }
  }

  function handlePass() {
    if (!isHumanTurn() || state.isAiThinking) return;
    renderer.hintCoord = null;
    engine.pass();
    global.GoSound.playPass();
    pushMoveLog(engine.lastMove);
    renderer.draw();
    updateUI();

    if (engine.scoringPhase) {
      showToast('Cả 2 bên đã bỏ lượt! Click vào quân chết nếu có, rồi bấm Chốt điểm.', 'info', 4500);
    } else {
      const who = engine.lastMove.color === BLACK ? 'Đen' : 'Trắng';
      showToast(`${who} đã Bỏ lượt (Pass).`, 'info', 2200);
      if (state.mode === 'pvai') {
        triggerAiMove();
      }
    }
  }

  function handleUndo() {
    if (engine.history.length === 0) return;

    // Cancel any ongoing AI move
    state.sessionId++;
    ai.cancel();
    ai.resetState();
    state.isAiThinking = false;
    renderer.interactive = true;
    renderer.hintCoord = null;

    // In PvAI, undo back to human's turn (usually 2 plies, or 1 if AI was thinking / human just lost)
    let steps = 1;
    if (state.mode === 'pvai' && engine.turn === state.humanColor && engine.history.length >= 2) {
      steps = 2;
    }

    if (engine.undo(steps)) {
      state.moveLog.splice(Math.max(0, state.moveLog.length - steps));
      $('modal-result').classList.add('hidden');
      global.GoSound.playPass();
      renderer.draw();
      updateUI();
    }
  }

  function handleHint() {
    if (!isHumanTurn() || state.isAiThinking) return;
    const hint = ai.getHint(engine);
    if (hint.pass) {
      renderer.hintCoord = null;
      showToast(`💡 Gợi ý: ${hint.reason}`, 'hint', 4200);
    } else {
      renderer.hintCoord = { x: hint.x, y: hint.y };
      const label = coordToLabel(hint.x, hint.y, engine.size);
      showToast(`💡 Gợi ý tại ${label}: ${hint.reason}`, 'hint', 4500);
      renderer.draw();
    }
  }

  function handleResign() {
    if (engine.gameOver) return;
    state.sessionId++;
    ai.cancel();
    state.isAiThinking = false;
    renderer.interactive = true;
    renderer.hintCoord = null;

    const resignColor = state.mode === 'pvai' ? state.humanColor : engine.turn;
    engine.resign(resignColor);
    global.GoSound.playPass();
    renderer.draw();
    updateUI();
    openResultModal(null);
  }

  function handleConfirmScore() {
    if (!engine.scoringPhase) return;
    const score = engine.finalizeScoring();
    global.GoSound.playSuccess();
    renderer.draw();
    updateUI();
    openResultModal(score);
  }

  function handleResumeFromScoring() {
    if (!engine.scoringPhase) return;
    engine.scoringPhase = false;
    engine.consecutivePasses = 0;
    engine.deadStones.clear();
    renderer.draw();
    updateUI();
    if (state.mode === 'pvai' && engine.turn !== state.humanColor) {
      triggerAiMove();
    }
  }

  function openResultModal(score) {
    const titleEl = $('result-title');
    const subEl = $('result-subtitle');
    const breakdownEl = $('result-breakdown');

    if (engine.winner === BLACK) {
      titleEl.textContent = 'Quân Đen Chiến Thắng!';
    } else if (engine.winner === WHITE) {
      titleEl.textContent = 'Quân Trắng Chiến Thắng!';
    } else {
      titleEl.textContent = 'Hòa Cờ!';
    }
    subEl.textContent = engine.endReason;

    if (score) {
      breakdownEl.classList.remove('hidden');
      $('res-b-stones').textContent = score.blackStones;
      $('res-b-terr').textContent = score.blackTerritory;
      $('res-b-total').textContent = score.blackTotal;
      $('res-w-stones').textContent = score.whiteStones;
      $('res-w-terr').textContent = score.whiteTerritory;
      $('res-w-komi').textContent = `+${score.komi}`;
      $('res-w-total').textContent = score.whiteTotal;
    } else {
      breakdownEl.classList.add('hidden');
    }

    $('modal-result').classList.remove('hidden');
  }

  function pushMoveLog(move) {
    if (!move) return;
    state.moveLog.push({
      num: engine.moveNumber,
      color: move.color,
      label: move.label,
      captured: move.captured ? move.captured.length : 0,
    });
  }

  // ==================== UI SYNC ====================

  function updateUI() {
    const profile = global.GoAI.getProfile(state.aiLevel);

    // Player Names
    if (state.mode === 'pvai') {
      const aiLabel = `Máy · Mức ${state.aiLevel} (${profile.name})`;
      $('name-black').textContent = state.humanColor === BLACK ? 'Bạn (Đen)' : aiLabel;
      $('name-white').textContent = state.humanColor === WHITE ? 'Bạn (Trắng)' : aiLabel;
      $('mode-tag').textContent = `Đấu Máy · Mức ${state.aiLevel}`;
    } else {
      $('name-black').textContent = 'Người chơi 1 (Đen)';
      $('name-white').textContent = 'Người chơi 2 (Trắng)';
      $('mode-tag').textContent = '2 Người (1 máy)';
    }

    // Captures & Komi
    $('cap-black').textContent = engine.captures[BLACK];
    $('cap-white').textContent = engine.captures[WHITE];
    $('komi-display').textContent = engine.komi;
    $('move-counter-badge').textContent = `Nước ${engine.moveNumber}`;

    // Active Player Card highlight
    $('card-black').classList.toggle('active', !engine.gameOver && !engine.scoringPhase && engine.turn === BLACK);
    $('card-white').classList.toggle('active', !engine.gameOver && !engine.scoringPhase && engine.turn === WHITE);

    // Live score chips during scoring/endgame
    const liveB = $('live-score-black');
    const liveW = $('live-score-white');
    if (engine.scoringPhase || (engine.gameOver && engine.finalScore)) {
      const sc = engine.finalScore || engine.calculateScore();
      liveB.textContent = `${sc.blackTotal}đ`;
      liveW.textContent = `${sc.whiteTotal}đ`;
      liveB.classList.remove('hidden');
      liveW.classList.remove('hidden');
    } else {
      liveB.classList.add('hidden');
      liveW.classList.add('hidden');
    }

    // Status Banner
    const indicator = $('status-stone-indicator');
    const statusText = $('status-text');
    const aiBadge = $('ai-thinking-badge');

    aiBadge.classList.toggle('hidden', !state.isAiThinking);

    if (engine.gameOver) {
      indicator.className = 'mini-stone ' + (engine.winner === WHITE ? 'white' : 'black');
      statusText.textContent = `Kết thúc: ${engine.endReason}`;
    } else if (engine.scoringPhase) {
      indicator.className = 'mini-stone black';
      statusText.textContent = 'Giai đoạn Tính điểm — Đánh dấu quân chết rồi Chốt điểm';
    } else {
      const isBlack = engine.turn === BLACK;
      indicator.className = 'mini-stone ' + (isBlack ? 'black' : 'white');
      if (state.mode === 'pvai') {
        statusText.textContent =
          engine.turn === state.humanColor
            ? `Lượt của bạn (${isBlack ? 'Đen' : 'Trắng'})`
            : `Lượt của Máy (${isBlack ? 'Đen' : 'Trắng'})`;
      } else {
        statusText.textContent = isBlack ? 'Lượt Người chơi 1 (Đen)' : 'Lượt Người chơi 2 (Trắng)';
      }
    }

    // Action Docks
    $('action-dock-play').classList.toggle('hidden', engine.scoringPhase);
    $('action-dock-scoring').classList.toggle('hidden', !engine.scoringPhase);

    $('btn-undo').disabled = engine.history.length === 0;
    $('btn-pass').disabled = !isHumanTurn() || state.isAiThinking;
    $('btn-hint').disabled = !isHumanTurn() || state.isAiThinking;
    $('btn-resign').disabled = engine.gameOver || engine.scoringPhase;

    // Move Log
    renderMoveLog();
  }

  function renderMoveLog() {
    const container = $('move-log');
    $('log-count').textContent = `${state.moveLog.length} nước`;

    if (state.moveLog.length === 0) {
      container.innerHTML = '<div class="log-empty">Đặt quân lên bàn cờ để bắt đầu ván đấu.</div>';
      return;
    }

    const recent = state.moveLog.slice(-30).reverse();
    container.innerHTML = recent
      .map(
        (m) => `
      <div class="log-item">
        <div class="log-left">
          <span class="log-num">#${m.num}</span>
          <span class="mini-stone ${m.color === BLACK ? 'black' : 'white'}"></span>
          <span>${m.color === BLACK ? 'Đen' : 'Trắng'} · <strong>${m.label}</strong></span>
        </div>
        ${m.captured > 0 ? `<span class="log-cap">+${m.captured} ăn quân</span>` : ''}
      </div>`
      )
      .join('');
  }

  function updateDifficultyReadout() {
    const profile = global.GoAI.getProfile(state.aiLevel);
    $('difficulty-readout').textContent = `Mức ${profile.level} · ${profile.name} (${profile.rank})`;
    $('slider-difficulty').value = state.aiLevel;
    document.querySelectorAll('.preset-pill').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.level) === state.aiLevel);
    });
  }

  function updateThinkTimeReadout() {
    const ms = state.thinkTimeMs;
    $('think-time-readout').textContent = ms === 0 ? 'Tự động theo mức' : `${(ms / 1000).toFixed(2)} giây`;
  }

  // ==================== INTERACTIVE TUTORIAL ====================

  function updateTutorialBadge() {
    const total = global.GoTutorialLessons.length;
    $('tutorial-progress-badge').textContent = `${state.tutCompleted.size}/${total}`;
  }

  function renderTutorialNav() {
    const strip = $('tut-lesson-dots');
    strip.innerHTML = global.GoTutorialLessons.map((lesson, idx) => {
      const done = state.tutCompleted.has(lesson.id);
      const active = idx === state.tutIndex;
      return `<button class="lesson-step-btn ${active ? 'active' : ''} ${done ? 'done' : ''}" data-tut-idx="${idx}" title="${lesson.title}">
        <span>Bài ${idx + 1}</span>
        <span>${done ? '✓' : '•'}</span>
      </button>`;
    }).join('');

    strip.querySelectorAll('.lesson-step-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        loadTutorialLesson(Number(btn.dataset.tutIdx));
      });
    });
  }

  function loadTutorialLesson(index) {
    const lessons = global.GoTutorialLessons;
    state.tutIndex = Math.max(0, Math.min(lessons.length - 1, index));
    state.tutSolved = false;
    const lesson = lessons[state.tutIndex];

    tutEngine = new global.GoEngine(lesson.boardSize, 6.5);
    for (const s of lesson.initialStones) {
      tutEngine.set(s.x, s.y, s.color);
    }
    tutEngine.turn = BLACK;

    if (!tutRenderer) {
      tutRenderer = new global.GoRenderer($('tut-canvas'), tutEngine, {
        theme: state.boardTheme,
        showCoords: true,
        showAtari: true,
        interactive: true,
      });
    } else {
      tutRenderer.setEngine(tutEngine);
      tutRenderer.setTheme(state.boardTheme);
    }

    tutRenderer.interactive = true;
    tutRenderer.hintCoord = null;
    tutRenderer.forceTerritoryMap = null;
    tutRenderer.customMarkers = lesson.targetMarkers ? [...lesson.targetMarkers] : [];
    tutRenderer.libertyHighlights = [];

    if (lesson.highlightLibertiesOf) {
      const grp = tutEngine.getGroup(lesson.highlightLibertiesOf.x, lesson.highlightLibertiesOf.y);
      tutRenderer.libertyHighlights = Array.from(grp.liberties).map((idx) => {
        const [lx, ly] = tutEngine.xy(idx);
        return { x: lx, y: ly };
      });
    }

    tutRenderer.resize();
    tutRenderer.draw();

    // Update lesson text UI
    $('tut-step-badge').textContent = lesson.stepLabel;
    $('tut-lesson-num').textContent = lesson.stepLabel;
    $('tut-title').textContent = lesson.title;
    $('tut-subtitle').textContent = lesson.subtitle;
    $('tut-explanation').innerHTML = lesson.explanation.map((p) => `<p>${p}</p>`).join('');
    $('tut-task-text').textContent = lesson.task;

    const fb = $('tut-feedback');
    fb.classList.add('hidden');
    fb.className = 'lesson-feedback hidden';

    const isLast = state.tutIndex === lessons.length - 1;
    $('btn-tut-prev').disabled = state.tutIndex === 0;
    $('btn-tut-next').classList.toggle('hidden', isLast);
    $('btn-tut-play-now').classList.toggle('hidden', !isLast);

    renderTutorialNav();
    updateTutorialBadge();
  }

  function handleTutorialClick(e) {
    if (!tutRenderer || !tutEngine || state.tutSolved) return;
    const coord = tutRenderer.pixelToGrid(e.clientX, e.clientY);
    if (!coord) return;

    const lesson = global.GoTutorialLessons[state.tutIndex];
    const res = tutEngine.playMove(coord.x, coord.y);
    if (!res.valid) {
      global.GoSound.playError();
      showTutFeedback(res.reason, 'retry');
      return;
    }

    tutRenderer.triggerStoneAnim(coord.x, coord.y);
    global.GoSound.playStone(true);
    if (res.captured.length > 0) {
      tutRenderer.triggerCaptureBurst(res.captured);
      global.GoSound.playCapture(res.captured.length);
    }

    const check = lesson.validate(tutEngine, coord.x, coord.y, res);
    if (check.passed) {
      state.tutSolved = true;
      tutRenderer.interactive = false;
      tutRenderer.hintCoord = null;
      tutRenderer.customMarkers = [];
      tutRenderer.libertyHighlights = [];

      if (lesson.showTerritoryOnPass) {
        tutRenderer.forceTerritoryMap = tutEngine.calculateScore().territoryMap;
      }

      state.tutCompleted.add(lesson.id);
      try {
        localStorage.setItem('kaya_go_tut_done', JSON.stringify(Array.from(state.tutCompleted)));
      } catch (_) {}

      global.GoSound.playSuccess();
      showTutFeedback(`✓ ${check.message}`, 'success');
      renderTutorialNav();
      updateTutorialBadge();
    } else {
      global.GoSound.playError();
      showTutFeedback(check.message, 'retry');
      // Undo incorrect move after brief moment so learner can retry immediately
      setTimeout(() => {
        if (!state.tutSolved && tutEngine) {
          tutEngine.undo(1);
          tutRenderer.draw();
        }
      }, 480);
    }

    tutRenderer.draw();
  }

  function showTutFeedback(msg, kind) {
    const fb = $('tut-feedback');
    fb.textContent = msg;
    fb.className = `lesson-feedback ${kind}`;
  }

  // ==================== EVENT WIRING ====================

  function switchTab(tabName) {
    const isPlay = tabName === 'play';
    $('tab-play').classList.toggle('active', isPlay);
    $('tab-play').setAttribute('aria-selected', String(isPlay));
    $('tab-tutorial').classList.toggle('active', !isPlay);
    $('tab-tutorial').setAttribute('aria-selected', String(!isPlay));

    $('view-play').classList.toggle('active', isPlay);
    $('view-tutorial').classList.toggle('active', !isPlay);

    if (isPlay) {
      setTimeout(() => renderer && renderer.resize(), 20);
    } else {
      if (!tutRenderer) {
        loadTutorialLesson(state.tutIndex);
      } else {
        setTimeout(() => tutRenderer.resize(), 20);
      }
    }
  }

  function applyTheme(themeKey) {
    state.boardTheme = themeKey;
    document.body.setAttribute('data-ui-theme', themeKey === 'hinoki' ? 'light' : 'dark');
    document.querySelectorAll('.theme-dot').forEach((dot) => {
      dot.classList.toggle('active', dot.dataset.boardTheme === themeKey);
    });
    if (renderer) renderer.setTheme(themeKey);
    if (tutRenderer) tutRenderer.setTheme(themeKey);
  }

  function bindEvents() {
    // Main Canvas pointer events (skip sticky hover preview on touchscreens)
    const goCanvas = $('go-canvas');
    goCanvas.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      const coord = renderer.pixelToGrid(e.clientX, e.clientY);
      const prev = renderer.hoverCoord;
      if ((coord && (!prev || prev.x !== coord.x || prev.y !== coord.y)) || (!coord && prev)) {
        renderer.hoverCoord = coord;
        renderer.draw();
      }
    });
    goCanvas.addEventListener('pointerleave', () => {
      renderer.hoverCoord = null;
      renderer.draw();
    });
    goCanvas.addEventListener('click', handleBoardClick);

    // Tutorial Canvas pointer events
    const tutCanvas = $('tut-canvas');
    tutCanvas.addEventListener('pointermove', (e) => {
      if (!tutRenderer || e.pointerType === 'touch') return;
      const coord = tutRenderer.pixelToGrid(e.clientX, e.clientY);
      const prev = tutRenderer.hoverCoord;
      if ((coord && (!prev || prev.x !== coord.x || prev.y !== coord.y)) || (!coord && prev)) {
        tutRenderer.hoverCoord = coord;
        tutRenderer.draw();
      }
    });
    tutCanvas.addEventListener('pointerleave', () => {
      if (!tutRenderer) return;
      tutRenderer.hoverCoord = null;
      tutRenderer.draw();
    });
    tutCanvas.addEventListener('click', handleTutorialClick);

    // Navigation Tabs
    $('tab-play').addEventListener('click', () => switchTab('play'));
    $('tab-tutorial').addEventListener('click', () => switchTab('tutorial'));

    // Theme Switcher
    document.querySelectorAll('.theme-dot').forEach((dot) => {
      dot.addEventListener('click', () => applyTheme(dot.dataset.boardTheme));
    });

    // Sound Toggle
    $('btn-sound').addEventListener('click', () => {
      const next = !global.GoSound.enabled;
      global.GoSound.setEnabled(next);
      $('btn-sound').classList.toggle('active', next);
      $('icon-sound-on').classList.toggle('hidden', !next);
      $('icon-sound-off').classList.toggle('hidden', next);
      if (next) global.GoSound.playStone(true);
    });

    // Quick Rules Modal
    $('btn-quick-rules').addEventListener('click', () => $('modal-rules').classList.remove('hidden'));
    $('btn-close-rules').addEventListener('click', () => $('modal-rules').classList.add('hidden'));
    $('btn-close-rules-2').addEventListener('click', () => $('modal-rules').classList.add('hidden'));
    $('btn-goto-academy').addEventListener('click', () => {
      $('modal-rules').classList.add('hidden');
      switchTab('tutorial');
    });

    // Action Dock Buttons
    $('btn-undo').addEventListener('click', handleUndo);
    $('btn-pass').addEventListener('click', handlePass);
    $('btn-hint').addEventListener('click', handleHint);
    $('btn-resign').addEventListener('click', handleResign);
    $('btn-new-game').addEventListener('click', startNewGame);
    $('btn-apply-new-game').addEventListener('click', startNewGame);
    $('btn-confirm-score').addEventListener('click', handleConfirmScore);
    $('btn-resume-from-scoring').addEventListener('click', handleResumeFromScoring);

    // Result Modal Buttons
    $('btn-result-review').addEventListener('click', () => $('modal-result').classList.add('hidden'));
    $('btn-result-rematch').addEventListener('click', startNewGame);

    // Mode selection (PvAI vs PvP)
    document.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.mode = btn.dataset.mode;
        document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('active', b === btn));
        $('ai-settings-block').classList.toggle('hidden', state.mode === 'pvp');
        startNewGame();
      });
    });

    // Board Size selection
    document.querySelectorAll('[data-size]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.boardSize = Number(btn.dataset.size);
        document.querySelectorAll('[data-size]').forEach((b) => b.classList.toggle('active', b === btn));
        startNewGame();
      });
    });

    // Human Color selection (in PvAI)
    document.querySelectorAll('[data-human-color]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.humanColor = Number(btn.dataset.humanColor);
        document.querySelectorAll('[data-human-color]').forEach((b) => b.classList.toggle('active', b === btn));
        startNewGame();
      });
    });

    // Difficulty Slider & Presets (apply live immediately!)
    $('slider-difficulty').addEventListener('input', (e) => {
      state.aiLevel = Number(e.target.value);
      updateDifficultyReadout();
      updateUI();
    });
    document.querySelectorAll('.preset-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.aiLevel = Number(btn.dataset.level);
        updateDifficultyReadout();
        updateUI();
      });
    });

    // AI Style
    document.querySelectorAll('[data-style]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.aiStyle = btn.dataset.style;
        document.querySelectorAll('[data-style]').forEach((b) => b.classList.toggle('active', b === btn));
        showToast(`Đã đổi phong cách AI: ${btn.textContent}`, 'info', 2000);
      });
    });

    // Think time slider
    $('slider-think-time').addEventListener('input', (e) => {
      state.thinkTimeMs = Number(e.target.value);
      updateThinkTimeReadout();
    });

    // Komi selection
    document.querySelectorAll('[data-komi]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.komi = Number(btn.dataset.komi);
        document.querySelectorAll('[data-komi]').forEach((b) => b.classList.toggle('active', b === btn));
        engine.komi = state.komi;
        updateUI();
      });
    });

    // AI Auto-Resign toggle
    $('toggle-ai-resign').addEventListener('change', (e) => {
      state.aiAutoResign = e.target.checked;
      showToast(
        state.aiAutoResign
          ? 'Đã bật: Máy sẽ tự đầu hàng khi không còn cơ hội thắng.'
          : 'Đã tắt: Máy sẽ đánh đến hết bàn cờ.',
        'info',
        2600
      );
    });

    // Visual Assist Toggles
    $('toggle-atari').addEventListener('change', (e) => {
      renderer.showAtari = e.target.checked;
      renderer.draw();
    });
    $('toggle-coords').addEventListener('change', (e) => {
      renderer.showCoords = e.target.checked;
      renderer.computeMetrics();
      renderer.draw();
    });
    $('toggle-influence').addEventListener('change', (e) => {
      renderer.showInfluence = e.target.checked;
      renderer.draw();
    });

    // Tutorial Controls
    $('btn-tut-reset').addEventListener('click', () => loadTutorialLesson(state.tutIndex));
    $('btn-tut-hint').addEventListener('click', () => {
      const lesson = global.GoTutorialLessons[state.tutIndex];
      if (lesson.hintCoord && tutRenderer) {
        tutRenderer.hintCoord = lesson.hintCoord;
        tutRenderer.draw();
      }
      showTutFeedback(`💡 Gợi ý: ${lesson.hintText}`, 'hint');
    });
    $('btn-tut-prev').addEventListener('click', () => loadTutorialLesson(state.tutIndex - 1));
    $('btn-tut-next').addEventListener('click', () => loadTutorialLesson(state.tutIndex + 1));
    $('btn-tut-play-now').addEventListener('click', () => {
      switchTab('play');
      showToast('Chào mừng kỳ thủ mới! Chúc bạn có những ván cờ thật hay!', 'hint', 3500);
    });

    // Close modals on backdrop click or ESC
    ['modal-result', 'modal-rules'].forEach((id) => {
      $(id).addEventListener('click', (e) => {
        if (e.target === $(id)) $(id).classList.add('hidden');
      });
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        $('modal-result').classList.add('hidden');
        $('modal-rules').classList.add('hidden');
      }
    });

    // Resize observer
    window.addEventListener('resize', () => {
      if (renderer) renderer.resize();
      if (tutRenderer) tutRenderer.resize();
    });
  }

  // ==================== INIT ====================

  function init() {
    renderer = new global.GoRenderer($('go-canvas'), engine, {
      theme: state.boardTheme,
      showCoords: true,
      showAtari: true,
      interactive: true,
    });

    updateDifficultyReadout();
    updateThinkTimeReadout();
    updateTutorialBadge();
    bindEvents();
    updateUI();

    // Register offline Service Worker when hosted over HTTP(S) (for iPhone Add-to-Home-Screen PWA)
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.protocol === 'http:')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);

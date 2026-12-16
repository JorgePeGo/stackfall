/* stackfall-build-4 */
/* Stackfall UI: modes, rendering, keyboard, on-screen buttons, swipe gestures, settings. */
(function () {
  'use strict';

  const { Game, COLS, VISIBLE, HIDDEN, CLEAR_DELAY, SHAPES } = window.Stackfall;

  const COLORS = {
    I: '#ff6b6b', O: '#ffd166', T: '#c77dff', S: '#06d6a0',
    Z: '#ef476f', J: '#4cc9f0', L: '#f8961e',
  };
  const BOARD_BG = '#11152b';
  const NEXT_COUNT = 3;

  const SPRINT_LINES = 40;
  const ULTRA_MS = 3 * 60 * 1000;

  const SETTINGS_KEY = 'stackfall.settings';
  const BESTS_KEY = 'stackfall.bests';
  const OLD_BEST_KEY = 'stackfall.best';

  const $ = (id) => document.getElementById(id);
  const boardCanvas = $('board');
  const holdCanvas = $('holdCanvas');
  const nextCanvas = $('nextCanvas');
  const bctx = boardCanvas.getContext('2d');
  const hctx = holdCanvas.getContext('2d');
  const nctx = nextCanvas.getContext('2d');

  // ---------- Formatting ----------
  const num = (n) => n.toLocaleString();
  function fmtTime(ms) { // 1:23.45
    const cs = Math.floor(ms / 10);
    const m = Math.floor(cs / 6000), s = Math.floor(cs / 100) % 60, c = cs % 100;
    return `${m}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
  }
  function fmtClock(ms) { // 2:59, rounded up so it reads 0:00 only at the end
    const t = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  }

  // ---------- Storage ----------
  function load(key, fallback) {
    try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); }
    catch { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
  }

  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const DEFAULTS = {
    buttons: coarse, gestures: true, vibrate: true, ghost: true,
    startLevel: 1,
    das: 160,  // ms held before a sideways move starts repeating
    arr: 45,   // ms per repeated sideways step (0 = instant)
    sdf: 35,   // ms per row while soft dropping (0 = instant)
    lastMode: 'marathon',
  };
  const settings = Object.assign({}, DEFAULTS, load(SETTINGS_KEY, {}));

  // Best per mode: highest score for Marathon/Ultra, fastest time (ms) for Sprint.
  const bests = Object.assign({ marathon: 0, sprint: 0, ultra: 0 }, load(BESTS_KEY, {}));
  const oldBest = Number(load(OLD_BEST_KEY, 0)) || 0;
  if (oldBest > bests.marathon) { bests.marathon = oldBest; save(BESTS_KEY, bests); }

  // ---------- Modes ----------
  const MODES = {
    marathon: {
      title: 'Marathon',
      options: () => ({ startLevel: settings.startLevel }),
      hud: (g) => [
        ['Score', num(g.score)], ['Level', g.level], ['Lines', g.lines],
        ['Best', num(Math.max(bests.marathon, g.score))],
      ],
      bestText: () => (bests.marathon ? 'Best ' + num(bests.marathon) : ''),
    },
    sprint: {
      title: 'Sprint',
      options: () => ({ goalLines: SPRINT_LINES }),
      hud: (g) => [
        ['Time', fmtTime(g.time)], ['Left', Math.max(0, SPRINT_LINES - g.lines)], ['Level', g.level],
        ['Best', bests.sprint ? fmtTime(bests.sprint) : '—'],
      ],
      bestText: () => (bests.sprint ? 'Best ' + fmtTime(bests.sprint) : ''),
    },
    ultra: {
      title: 'Ultra',
      options: () => ({ timeLimit: ULTRA_MS }),
      hud: (g) => [
        ['Score', num(g.score)], ['Time', fmtClock(ULTRA_MS - g.time)], ['Lines', g.lines],
        ['Best', num(Math.max(bests.ultra, g.score))],
      ],
      bestText: () => (bests.ultra ? 'Best ' + num(bests.ultra) : ''),
    },
  };

  // ---------- State ----------
  let game = null;
  let modeKey = MODES[settings.lastMode] ? settings.lastMode : 'marathon';
  let mode = 'menu'; // menu | playing | paused | over
  let cell = 24;     // CSS px per board cell
  let mini = 14;     // CSS px per preview cell
  let dpr = 1;
  let updateReady = false; // a newer build is installed; reload at the title
  let settingsReturn = 'menuPanel';

  function onGameEvent(type, data) {
    if (type === 'action') onAction(data);
    else if (type === 'clear') vibrate(data >= 4 ? [30, 40, 60] : 15 + data * 10);
    else if (type === 'hardDrop') vibrate(8);
    else if (type === 'gameOver') endGame(data);
  }

  function vibrate(pattern) {
    if (settings.vibrate && navigator.vibrate) {
      try { navigator.vibrate(pattern); } catch { /* ignore */ }
    }
  }

  // ---------- Bonus messages ----------
  const LINE_NAMES = ['', 'Single', 'Double', 'Triple', 'Quad'];
  const toast = $('toast');

  function onAction(a) {
    const rows = [];
    if (a.b2b) rows.push(['Back-to-Back', '']);
    if (a.tspin) {
      const name = (a.tspin === 'mini' ? 'Mini ' : '') + 'T-Spin' + (a.lines ? ' ' + LINE_NAMES[a.lines] : '');
      rows.push([name, 'big']);
    } else if (a.lines === 4) {
      rows.push(['Quad', 'big']);
    }
    if (a.combo > 0) rows.push(['Combo ×' + a.combo, '']);
    if (a.perfect) rows.push(['Perfect Clear', 'big']);
    if (!rows.length) return; // plain singles/doubles/triples need no message
    if (a.points > 0) rows.push(['+' + num(a.points), 'pts']);

    toast.replaceChildren(...rows.map(([text, cls]) => {
      const d = document.createElement('div');
      d.textContent = text;
      if (cls) d.className = cls;
      return d;
    }));
    toast.classList.remove('show');
    void toast.offsetWidth; // restart the animation
    toast.classList.add('show');
    if (a.tspin || a.perfect) vibrate([20, 30, 20]);
  }

  // ---------- Layout ----------
  function sizeCanvas(c, ctx, w, h) {
    c.style.width = w + 'px';
    c.style.height = h + 'px';
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    const wrap = $('boardWrap');
    cell = Math.max(8, Math.floor(Math.min(wrap.clientWidth / COLS, wrap.clientHeight / VISIBLE)));
    sizeCanvas(boardCanvas, bctx, cell * COLS, cell * VISIBLE);

    const sideW = $('holdPanel').clientWidth;
    mini = Math.max(6, Math.min(Math.floor((sideW - 8) / 4), Math.floor(cell * 0.8)));
    const boxW = mini * 4 + 4;
    sizeCanvas(holdCanvas, hctx, boxW, mini * 2.8);
    sizeCanvas(nextCanvas, nctx, boxW, mini * 3 * NEXT_COUNT);
    render();
  }

  // ---------- Drawing ----------
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawBlock(ctx, px, py, size, color, alpha = 1) {
    const g = Math.max(1, size * 0.06);
    const r = size * 0.2;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    roundRect(ctx, px + g, py + g, size - 2 * g, size - 2 * g, r);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    roundRect(ctx, px + g * 2.5, py + g * 2.5, size - g * 5, (size - g * 5) * 0.35, r * 0.6);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  function drawGhost(ctx, px, py, size, color) {
    const g = Math.max(1, size * 0.08);
    ctx.globalAlpha = 0.15;
    ctx.fillStyle = color;
    roundRect(ctx, px + g, py + g, size - 2 * g, size - 2 * g, size * 0.2);
    ctx.fill();
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, size * 0.07);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function drawBoard() {
    const ctx = bctx;
    const w = cell * COLS, h = cell * VISIBLE;
    ctx.fillStyle = BOARD_BG;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(255,255,255,0.045)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 1; x < COLS; x++) { ctx.moveTo(x * cell + 0.5, 0); ctx.lineTo(x * cell + 0.5, h); }
    for (let y = 1; y < VISIBLE; y++) { ctx.moveTo(0, y * cell + 0.5); ctx.lineTo(w, y * cell + 0.5); }
    ctx.stroke();

    if (!game) return;

    const board = game.board;
    for (let y = HIDDEN; y < board.length; y++) {
      for (let x = 0; x < COLS; x++) {
        const t = board[y][x];
        if (t) drawBlock(ctx, x * cell, (y - HIDDEN) * cell, cell, COLORS[t], game.over ? 0.45 : 1);
      }
    }

    if (game.clearing) {
      const k = 1 - game.clearing.t / CLEAR_DELAY;
      ctx.fillStyle = `rgba(255,255,255,${0.85 * Math.max(0, k)})`;
      for (const y of game.clearing.rows) {
        if (y >= HIDDEN) ctx.fillRect(0, (y - HIDDEN) * cell, w, cell);
      }
    }

    if (game.piece && !game.over) {
      const color = COLORS[game.piece.type];
      if (settings.ghost) {
        const ghost = game.ghost();
        if (ghost.y !== game.piece.y) {
          for (const [x, y] of game.cells(ghost)) {
            if (y >= HIDDEN) drawGhost(ctx, x * cell, (y - HIDDEN) * cell, cell, color);
          }
        }
      }
      for (const [x, y] of game.cells()) {
        if (y >= HIDDEN) drawBlock(ctx, x * cell, (y - HIDDEN) * cell, cell, color);
      }
    }
  }

  function drawMini(ctx, type, cx, cy, size, alpha) {
    const cells = SHAPES[type][0];
    const xs = cells.map((c) => c[0]), ys = cells.map((c) => c[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    const ox = cx - ((maxX - minX + 1) * size) / 2 - minX * size;
    const oy = cy - ((maxY - minY + 1) * size) / 2 - minY * size;
    for (const [x, y] of cells) drawBlock(ctx, ox + x * size, oy + y * size, size, COLORS[type], alpha);
  }

  function drawSides() {
    const hw = holdCanvas.width / dpr, hh = holdCanvas.height / dpr;
    hctx.clearRect(0, 0, hw, hh);
    if (game && game.held) drawMini(hctx, game.held, hw / 2, hh / 2, mini, game.canHold ? 1 : 0.35);

    const nw = nextCanvas.width / dpr, nh = nextCanvas.height / dpr;
    nctx.clearRect(0, 0, nw, nh);
    if (game) {
      const slot = nh / NEXT_COUNT;
      for (let i = 0; i < NEXT_COUNT; i++) {
        const s = i === 0 ? mini : mini * 0.85;
        drawMini(nctx, game.queue[i], nw / 2, slot * i + slot / 2, s, i === 0 ? 1 : 0.8);
      }
    }
  }

  const hudEls = [0, 1, 2, 3].map((i) => [$('l' + i), $('v' + i)]);
  const EMPTY_GAME = { score: 0, level: 1, lines: 0, time: 0 };
  function setText(el, v) { const s = String(v); if (el.textContent !== s) el.textContent = s; }
  function drawHud() {
    const values = MODES[modeKey].hud(game || EMPTY_GAME);
    values.forEach(([label, value], i) => {
      setText(hudEls[i][0], label);
      setText(hudEls[i][1], value);
    });
  }

  function render() {
    drawBoard();
    drawSides();
    drawHud();
  }

  // ---------- Game flow ----------
  const PANELS = ['menuPanel', 'pausePanel', 'overPanel', 'settingsPanel'];
  function showPanel(id) {
    $('overlay').hidden = !id;
    for (const p of PANELS) $(p).hidden = p !== id;
  }
  function visiblePanel() { return PANELS.find((p) => !$(p).hidden) || null; }

  function refreshModeBests() {
    document.querySelectorAll('[data-best]').forEach((el) => {
      el.textContent = MODES[el.dataset.best].bestText();
    });
  }

  function showTitle() {
    refreshModeBests();
    showPanel('menuPanel');
  }

  function startGame(key = modeKey) {
    modeKey = key;
    if (settings.lastMode !== key) { settings.lastMode = key; save(SETTINGS_KEY, settings); }
    game = new Game(Object.assign({ onEvent: onGameEvent }, MODES[key].options()));
    clearInputs();
    toast.classList.remove('show');
    mode = 'playing';
    showPanel(null);
  }

  function pause() {
    if (mode !== 'playing') return;
    mode = 'paused';
    clearInputs();
    showPanel('pausePanel');
  }

  function resume() {
    if (mode !== 'paused') return;
    mode = 'playing';
    last = performance.now();
    showPanel(null);
  }

  // Leave the current game and show the title. A Marathon score still counts
  // as a best; an unfinished Sprint or Ultra doesn't.
  function toTitle() {
    if (game && modeKey === 'marathon' && game.score > bests.marathon) {
      bests.marathon = game.score;
      save(BESTS_KEY, bests);
    }
    game = null;
    mode = 'menu';
    clearInputs();
    showTitle();
    if (updateReady) location.reload();
  }

  function summaryItem(label, value) {
    const d = document.createElement('div');
    const l = document.createElement('span');
    const b = document.createElement('b');
    l.className = 'label';
    l.textContent = label;
    b.textContent = value;
    d.append(l, b);
    return d;
  }

  function endGame(result) {
    mode = 'over';
    clearInputs();
    const g = game;
    let title = 'Game over';
    let isBest = false;
    let items;

    if (modeKey === 'sprint') {
      if (result === 'complete') {
        title = 'Sprint complete!';
        isBest = !bests.sprint || g.time < bests.sprint;
        if (isBest) bests.sprint = g.time;
      }
      items = [['Time', fmtTime(g.time)], ['Lines', `${Math.min(g.lines, SPRINT_LINES)}/${SPRINT_LINES}`], ['Score', num(g.score)]];
    } else {
      if (modeKey === 'ultra' && result === 'timeup') title = "Time's up!";
      isBest = g.score > bests[modeKey];
      if (isBest) bests[modeKey] = g.score;
      items = [['Score', num(g.score)], ['Lines', g.lines], ['Level', g.level]];
    }
    if (isBest) save(BESTS_KEY, bests);

    $('overTitle').textContent = title;
    $('newBest').hidden = !isBest;
    $('summary').replaceChildren(...items.map(([l, v]) => summaryItem(l, v)));
    setTimeout(() => { if (mode === 'over') showPanel('overPanel'); }, 500);
  }

  // ---------- Input: shared actions ----------
  let hStack = [];   // held horizontal directions, most recent last
  let hDir = 0, dasTimer = 0, arrTimer = 0;
  let downHeld = false, softTimer = 0;

  function clearInputs() {
    hStack = []; hDir = 0; downHeld = false;
    document.querySelectorAll('.controls button.active').forEach((b) => b.classList.remove('active'));
  }

  function press(action) {
    if (mode !== 'playing') return;
    switch (action) {
      case 'left':
      case 'right': {
        const d = action === 'left' ? -1 : 1;
        hStack = hStack.filter((v) => v !== d);
        hStack.push(d);
        hDir = d; dasTimer = 0; arrTimer = 0;
        game.move(d);
        break;
      }
      case 'down':
        downHeld = true; softTimer = 0;
        if (settings.sdf === 0) { while (game.softDrop()); } else game.softDrop();
        break;
      case 'cw': game.rotate(1); break;
      case 'ccw': game.rotate(-1); break;
      case 'drop': game.hardDrop(); break;
      case 'hold': game.holdPiece(); break;
    }
  }

  function release(action) {
    if (action === 'left' || action === 'right') {
      const d = action === 'left' ? -1 : 1;
      hStack = hStack.filter((v) => v !== d);
      const nd = hStack.length ? hStack[hStack.length - 1] : 0;
      if (nd !== hDir) { hDir = nd; dasTimer = 0; arrTimer = 0; }
    } else if (action === 'down') {
      downHeld = false;
    }
  }

  function handleRepeat(dt) {
    if (hDir) {
      dasTimer += dt;
      if (dasTimer >= settings.das) {
        if (settings.arr === 0) {
          while (game.move(hDir));
        } else {
          arrTimer += dt;
          while (arrTimer >= settings.arr) {
            arrTimer -= settings.arr;
            if (!game.move(hDir)) { arrTimer = 0; break; }
          }
        }
      }
    }
    if (downHeld) {
      if (settings.sdf === 0) {
        while (game.softDrop());
      } else {
        softTimer += dt;
        while (softTimer >= settings.sdf) {
          softTimer -= settings.sdf;
          if (!game.softDrop()) { softTimer = 0; break; }
        }
      }
    }
  }

  // ---------- Keyboard ----------
  const KEYMAP = {
    ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'down',
    ArrowUp: 'cw', KeyX: 'cw', KeyZ: 'ccw', ControlLeft: 'ccw', ControlRight: 'ccw',
    Space: 'drop', KeyC: 'hold', ShiftLeft: 'hold', ShiftRight: 'hold',
  };

  window.addEventListener('keydown', (e) => {
    if (e.target.closest && e.target.closest('input')) return;
    if (e.code === 'KeyP' || e.code === 'Escape') {
      e.preventDefault();
      if (visiblePanel() === 'settingsPanel') closeSettings();
      else if (mode === 'playing') pause();
      else if (mode === 'paused') resume();
      return;
    }
    if (e.code === 'Enter' && (mode === 'menu' || mode === 'over') && visiblePanel() !== 'settingsPanel') {
      e.preventDefault();
      startGame();
      return;
    }
    const action = KEYMAP[e.code];
    if (!action) return;
    e.preventDefault();
    if (!e.repeat) press(action);
  });
  window.addEventListener('keyup', (e) => {
    const action = KEYMAP[e.code];
    if (action) release(action);
  });

  // ---------- On-screen buttons ----------
  document.querySelectorAll('.controls button').forEach((btn) => {
    const action = btn.dataset.action;
    let pointer = null;
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (pointer !== null) return;
      pointer = e.pointerId;
      try { btn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      btn.classList.add('active');
      press(action);
    });
    const up = (e) => {
      if (e.pointerId !== pointer) return;
      pointer = null;
      btn.classList.remove('active');
      release(action);
    };
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('lostpointercapture', up);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  });

  // ---------- Swipe gestures on the play area ----------
  const play = $('play');
  let gest = null;

  play.addEventListener('pointerdown', (e) => {
    if (mode !== 'playing' || gest) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const onHold = !!e.target.closest('#holdPanel');
    if (!settings.gestures && !onHold) return;
    const now = performance.now();
    gest = {
      id: e.pointerId, x0: e.clientX, y0: e.clientY, ax: e.clientX, ay: e.clientY,
      t0: now, axis: null, onHold, samples: [{ y: e.clientY, t: now }],
    };
    try { play.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  });

  play.addEventListener('pointermove', (e) => {
    if (!gest || e.pointerId !== gest.id || mode !== 'playing') return;
    const x = e.clientX, y = e.clientY;
    const now = performance.now();
    gest.samples.push({ y, t: now });
    while (gest.samples.length > 2 && now - gest.samples[0].t > 120) gest.samples.shift();
    if (!settings.gestures) return;

    const dx = x - gest.x0, dy = y - gest.y0;
    if (!gest.axis && Math.hypot(dx, dy) > 12) gest.axis = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';

    const step = Math.max(14, cell * 0.85);
    if (gest.axis === 'h') {
      while (x - gest.ax >= step) { game.move(1); gest.ax += step; }
      while (gest.ax - x >= step) { game.move(-1); gest.ax -= step; }
    } else if (gest.axis === 'v') {
      while (y - gest.ay >= step) { game.softDrop(); gest.ay += step; }
    }
  });

  function endGesture(e, cancelled) {
    if (!gest || e.pointerId !== gest.id) return;
    const g = gest;
    gest = null;
    if (cancelled || mode !== 'playing') return;

    const now = performance.now();
    const dy = e.clientY - g.y0;
    const step = Math.max(14, cell * 0.85);

    if (!g.axis) {
      if (now - g.t0 < 300) {
        if (g.onHold) game.holdPiece();
        else if (settings.gestures) game.rotate(1);
      }
      return;
    }
    if (g.axis === 'v') {
      const s = g.samples[0];
      const vy = (e.clientY - s.y) / Math.max(1, now - s.t); // px per ms, recent
      if (dy > step && vy > 0.6) game.hardDrop();
      else if (dy < -step * 1.5) game.holdPiece();
    }
  }
  play.addEventListener('pointerup', (e) => endGesture(e, false));
  play.addEventListener('pointercancel', (e) => endGesture(e, true));
  play.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------- Settings ----------
  const SETTING_TEXT = {
    startLevel: (v) => String(v),
    das: (v) => v + ' ms',
    arr: (v) => (v === 0 ? 'Instant' : v + ' ms'),
    sdf: (v) => (v === 0 ? 'Instant' : v + ' ms'),
  };

  function applySettings() {
    document.body.classList.toggle('no-buttons', !settings.buttons);
    document.querySelectorAll('[data-setting]').forEach((input) => {
      const key = input.dataset.setting;
      if (input.type === 'checkbox') input.checked = !!settings[key];
      else input.value = settings[key];
    });
    document.querySelectorAll('[data-out]').forEach((out) => {
      const key = out.dataset.out;
      out.textContent = SETTING_TEXT[key](settings[key]);
    });
    resize();
  }

  document.querySelectorAll('[data-setting]').forEach((input) => {
    const key = input.dataset.setting;
    input.addEventListener(input.type === 'range' ? 'input' : 'change', () => {
      settings[key] = input.type === 'checkbox' ? input.checked : Number(input.value);
      save(SETTINGS_KEY, settings);
      applySettings();
    });
  });

  function openSettings() {
    settingsReturn = visiblePanel() || 'menuPanel';
    showPanel('settingsPanel');
  }
  function closeSettings() {
    if (settingsReturn === 'menuPanel') showTitle(); else showPanel(settingsReturn);
  }

  // ---------- Overlay buttons ----------
  document.querySelectorAll('[data-mode]').forEach((b) => {
    b.addEventListener('click', () => startGame(b.dataset.mode));
  });
  document.querySelectorAll('[data-cmd]').forEach((b) => {
    b.addEventListener('click', () => {
      switch (b.dataset.cmd) {
        case 'restart': startGame(); break;
        case 'resume': resume(); break;
        case 'menu': toTitle(); break;
        case 'settings': openSettings(); break;
        case 'back': closeSettings(); break;
        case 'resetSettings': {
          const keep = settings.lastMode;
          Object.assign(settings, DEFAULTS, { lastMode: keep });
          save(SETTINGS_KEY, settings);
          applySettings();
          break;
        }
      }
    });
  });
  $('pauseBtn').addEventListener('click', () => {
    if (mode === 'playing') pause(); else if (mode === 'paused') resume();
  });

  // Pause automatically when the app goes to the background.
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  window.addEventListener('blur', pause);

  // ---------- Main loop ----------
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(now - last, 100);
    last = now;
    if (mode === 'playing') {
      handleRepeat(dt);
      game.update(dt);
    }
    render();
    requestAnimationFrame(frame);
  }

  window.addEventListener('resize', resize);
  if (window.ResizeObserver) new ResizeObserver(resize).observe($('boardWrap'));

  applySettings();
  showTitle();
  requestAnimationFrame(frame);

  // ---------- Offline support ----------
  // When a new build takes over, reload into it at a safe moment: right away on
  // the title screen, otherwise the next time the player returns to the title.
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) return; // first install, nothing to update
      updateReady = true;
      if (mode === 'menu') location.reload();
    });
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => { /* offline support unavailable */ });
    });
  }
})();

/* stackfall-build-3 */
/*
 * Stackfall game engine: pure game rules, no DOM.
 * Board is COLS x ROWS; the top HIDDEN rows sit above the visible field.
 */
(function (root) {
  'use strict';

  const COLS = 10;
  const VISIBLE = 20;
  const HIDDEN = 2;
  const ROWS = VISIBLE + HIDDEN;
  const LOCK_DELAY = 500;      // ms a grounded piece waits before locking
  const MAX_LOCK_RESETS = 15;  // moves/rotations that may restart the lock timer
  const CLEAR_DELAY = 220;     // ms the line-clear flash lasts
  const LINES_PER_LEVEL = 10;
  const LINE_SCORES = [0, 100, 300, 500, 800];
  const QUEUE_SIZE = 5;

  const TYPES = ['I', 'J', 'L', 'O', 'S', 'T', 'Z'];

  // Spawn orientation of each piece inside its rotation box (y grows downward).
  const BASE = {
    I: { size: 4, cells: [[0, 1], [1, 1], [2, 1], [3, 1]] },
    J: { size: 3, cells: [[0, 0], [0, 1], [1, 1], [2, 1]] },
    L: { size: 3, cells: [[2, 0], [0, 1], [1, 1], [2, 1]] },
    O: { size: 2, cells: [[0, 0], [1, 0], [0, 1], [1, 1]] },
    S: { size: 3, cells: [[1, 0], [2, 0], [0, 1], [1, 1]] },
    T: { size: 3, cells: [[1, 0], [0, 1], [1, 1], [2, 1]] },
    Z: { size: 3, cells: [[0, 0], [1, 0], [1, 1], [2, 1]] },
  };

  // SHAPES[type][rotation] -> cells. Rotation 0..3 = spawn, right, 180, left.
  const SHAPES = {};
  for (const t of TYPES) {
    const { size, cells } = BASE[t];
    const states = [cells];
    for (let r = 1; r < 4; r++) {
      const prev = states[r - 1];
      states.push(t === 'O' ? prev : prev.map(([x, y]) => [size - 1 - y, x]));
    }
    SHAPES[t] = states;
  }

  // Wall-kick offsets (x right, y UP), tried in order.
  const KICKS = {
    '0>1': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    '1>0': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
    '1>2': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
    '2>1': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    '2>3': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
    '3>2': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    '3>0': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    '0>3': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  };
  const KICKS_I = {
    '0>1': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
    '1>0': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
    '1>2': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
    '2>1': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
    '2>3': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
    '3>2': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
    '3>0': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
    '0>3': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
  };

  function shuffle(arr, rng) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  // Milliseconds per row of gravity at a given level.
  function gravityMs(level) {
    const l = Math.min(level, 20);
    return Math.max(1, Math.pow(0.8 - (l - 1) * 0.007, l - 1) * 1000);
  }

  class Game {
    constructor(opts = {}) {
      this.rng = opts.rng || Math.random;
      this.onEvent = opts.onEvent || (() => {});
      this.startLevel = opts.startLevel || 1;
      this.reset();
    }

    reset() {
      this.board = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
      this.bag = [];
      this.queue = [];
      this.held = null;
      this.canHold = true;
      this.piece = null;
      this.score = 0;
      this.lines = 0;
      this.level = this.startLevel;
      this.over = false;
      this.clearing = null;
      this.fallAcc = 0;
      this.lockTimer = 0;
      this.lockResets = 0;
      this.lowestY = 0;
      this.fillQueue();
      this.spawn(this.takeNext());
    }

    emit(type, data) { this.onEvent(type, data); }

    fillQueue() {
      while (this.queue.length < QUEUE_SIZE) {
        if (!this.bag.length) this.bag = shuffle(TYPES.slice(), this.rng);
        this.queue.push(this.bag.pop());
      }
    }

    takeNext() {
      const t = this.queue.shift();
      this.fillQueue();
      return t;
    }

    cells(p = this.piece) {
      return SHAPES[p.type][p.rot].map(([x, y]) => [p.x + x, p.y + y]);
    }

    collides(p) {
      for (const [x, y] of this.cells(p)) {
        if (x < 0 || x >= COLS || y >= ROWS) return true;
        if (y >= 0 && this.board[y][x]) return true;
      }
      return false;
    }

    active() { return !this.over && !this.clearing && !!this.piece; }

    spawn(type) {
      const p = { type, rot: 0, x: type === 'O' ? 4 : 3, y: 0 };
      this.piece = p;
      if (this.collides(p)) { this.gameOver(); return false; }
      if (!this.collides({ ...p, y: p.y + 1 })) p.y++;
      this.fallAcc = 0;
      this.lockTimer = 0;
      this.lockResets = 0;
      this.lowestY = p.y;
      return true;
    }

    // Reaching a new lowest row gives a fresh lock timer and reset budget.
    trackLowest() {
      if (this.piece.y > this.lowestY) {
        this.lowestY = this.piece.y;
        this.lockTimer = 0;
        this.lockResets = 0;
      }
    }

    // A successful move/rotate while the lock timer runs restarts it (limited).
    afterShift() {
      this.trackLowest();
      if (this.lockTimer > 0 && this.lockResets < MAX_LOCK_RESETS) {
        this.lockTimer = 0;
        this.lockResets++;
      }
    }

    move(dx) {
      if (!this.active()) return false;
      const np = { ...this.piece, x: this.piece.x + dx };
      if (this.collides(np)) return false;
      this.piece = np;
      this.afterShift();
      return true;
    }

    rotate(dir) {
      if (!this.active()) return false;
      const p = this.piece;
      if (p.type === 'O') return true;
      const to = (p.rot + dir + 4) % 4;
      const table = p.type === 'I' ? KICKS_I : KICKS;
      for (const [kx, ky] of table[p.rot + '>' + to]) {
        const np = { ...p, rot: to, x: p.x + kx, y: p.y - ky };
        if (!this.collides(np)) {
          this.piece = np;
          this.afterShift();
          this.emit('rotate');
          return true;
        }
      }
      return false;
    }

    softDrop() {
      if (!this.active()) return false;
      const np = { ...this.piece, y: this.piece.y + 1 };
      if (this.collides(np)) return false;
      this.piece = np;
      this.score += 1;
      this.fallAcc = 0;
      this.trackLowest();
      return true;
    }

    hardDrop() {
      if (!this.active()) return;
      let n = 0;
      while (!this.collides({ ...this.piece, y: this.piece.y + 1 })) {
        this.piece = { ...this.piece, y: this.piece.y + 1 };
        n++;
      }
      this.score += 2 * n;
      this.emit('hardDrop', n);
      this.lock();
    }

    holdPiece() {
      if (!this.active() || !this.canHold) return false;
      const cur = this.piece.type;
      const next = this.held || this.takeNext();
      this.held = cur;
      this.canHold = false;
      this.emit('hold');
      this.spawn(next);
      return true;
    }

    ghost() {
      if (!this.piece) return null;
      let g = this.piece;
      while (!this.collides({ ...g, y: g.y + 1 })) g = { ...g, y: g.y + 1 };
      return g;
    }

    gravityMs() { return gravityMs(this.level); }

    update(dt) {
      if (this.over) return;
      if (this.clearing) {
        this.clearing.t += dt;
        if (this.clearing.t >= CLEAR_DELAY) this.finishClear();
        return;
      }
      if (!this.piece) return;

      const grounded = this.collides({ ...this.piece, y: this.piece.y + 1 });
      if (grounded) {
        this.fallAcc = 0;
        this.lockTimer += dt;
        if (this.lockTimer >= LOCK_DELAY) this.lock();
        return;
      }

      this.fallAcc += dt;
      const g = this.gravityMs();
      while (this.fallAcc >= g) {
        this.fallAcc -= g;
        const np = { ...this.piece, y: this.piece.y + 1 };
        if (this.collides(np)) { this.fallAcc = 0; break; }
        this.piece = np;
        this.trackLowest();
      }
    }

    lock() {
      let allHidden = true;
      for (const [x, y] of this.cells()) {
        if (y >= 0) this.board[y][x] = this.piece.type;
        if (y >= HIDDEN) allHidden = false;
      }
      this.piece = null;
      this.emit('lock');
      if (allHidden) { this.gameOver(); return; }

      const full = [];
      for (let y = 0; y < ROWS; y++) {
        if (this.board[y].every(Boolean)) full.push(y);
      }
      if (full.length) {
        const n = full.length;
        this.score += LINE_SCORES[n] * this.level;
        this.lines += n;
        const newLevel = this.startLevel + Math.floor(this.lines / LINES_PER_LEVEL);
        if (newLevel > this.level) {
          this.level = newLevel;
          this.emit('levelUp', newLevel);
        }
        this.clearing = { rows: full, t: 0 };
        this.emit('clear', n);
      } else {
        this.spawnNext();
      }
    }

    finishClear() {
      const rows = this.clearing.rows;
      this.board = this.board.filter((_, y) => !rows.includes(y));
      while (this.board.length < ROWS) this.board.unshift(Array(COLS).fill(null));
      this.clearing = null;
      this.spawnNext();
    }

    spawnNext() {
      this.canHold = true;
      this.spawn(this.takeNext());
    }

    gameOver() {
      if (this.over) return;
      this.over = true;
      this.emit('gameOver');
    }
  }

  const api = { Game, COLS, ROWS, VISIBLE, HIDDEN, CLEAR_DELAY, SHAPES, TYPES, gravityMs };
  root.Stackfall = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

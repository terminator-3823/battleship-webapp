'use strict';

/* =========================================================
   МОРСКОЙ БОЙ — игровая логика (client-side)
   ========================================================= */

const SIZE = 10;
const LETTERS = ['А','Б','В','Г','Д','Е','Ж','З','И','К'];

const CELL = { EMPTY: 0, SHIP: 1, HIT: 2, MISS: 3, SUNK: 4 };

const FLEET = [
  { size: 4, count: 1 },
  { size: 3, count: 2 },
  { size: 2, count: 3 },
  { size: 1, count: 4 },
];

/* ---------- Telegram WebApp bootstrap ---------- */
const tg = window.Telegram ? window.Telegram.WebApp : null;
if (tg) {
  tg.ready();
  tg.expand();
  try { tg.setHeaderColor('#0A1628'); } catch (e) {}
  try { tg.setBackgroundColor('#0A1628'); } catch (e) {}
  tg.MainButton.hide();
}

/* ---------- Utility: board / ship model ---------- */
function createEmptyBoard() {
  return Array.from({ length: SIZE }, () => Array(SIZE).fill(CELL.EMPTY));
}

function inBounds(r, c) { return r >= 0 && r < SIZE && c >= 0 && c < SIZE; }

function shipCells(row, col, size, horizontal) {
  const cells = [];
  for (let i = 0; i < size; i++) {
    cells.push(horizontal ? [row, col + i] : [row + i, col]);
  }
  return cells;
}

// Checks placement validity, enforcing the "no touching" classic rule
function canPlace(board, row, col, size, horizontal) {
  const cells = shipCells(row, col, size, horizontal);
  for (const [r, c] of cells) {
    if (!inBounds(r, c)) return false;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const nr = r + dr, nc = c + dc;
        if (inBounds(nr, nc) && board[nr][nc] === CELL.SHIP) return false;
      }
    }
  }
  return true;
}

function placeShip(board, row, col, size, horizontal) {
  const cells = shipCells(row, col, size, horizontal);
  cells.forEach(([r, c]) => { board[r][c] = CELL.SHIP; });
  return cells;
}

function randomFleet() {
  let board, ships;
  let attempts = 0;
  do {
    board = createEmptyBoard();
    ships = [];
    let ok = true;
    for (const group of FLEET) {
      for (let i = 0; i < group.count; i++) {
        let placed = false;
        for (let tries = 0; tries < 200 && !placed; tries++) {
          const horizontal = Math.random() < 0.5;
          const row = Math.floor(Math.random() * SIZE);
          const col = Math.floor(Math.random() * SIZE);
          if (canPlace(board, row, col, group.size, horizontal)) {
            const cells = placeShip(board, row, col, group.size, horizontal);
            ships.push({ size: group.size, cells, hits: 0, sunk: false });
            placed = true;
          }
        }
        if (!placed) { ok = false; break; }
      }
      if (!ok) break;
    }
    attempts++;
    if (ok) return { board, ships };
  } while (attempts < 50);
  return { board, ships }; // fallback (should not normally happen)
}

/* ---------- Fleet tracking helper ---------- */
function findShipAt(ships, r, c) {
  return ships.find(s => s.cells.some(([sr, sc]) => sr === r && sc === c));
}

function markSunkSurroundings(board, ship) {
  // mark the ring around a sunk ship as MISS, per naval-battle convention
  ship.cells.forEach(([r, c]) => {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const nr = r + dr, nc = c + dc;
        if (inBounds(nr, nc) && board[nr][nc] === CELL.EMPTY) board[nr][nc] = CELL.MISS;
      }
    }
  });
  ship.cells.forEach(([r, c]) => { board[r][c] = CELL.SUNK; });
}

/* =========================================================
   GAME STATE
   ========================================================= */
const state = {
  phase: 'setup', // setup | battle | over
  playerBoard: createEmptyBoard(),
  playerShips: [],
  enemyBoard: createEmptyBoard(),
  enemyShips: [],
  selectedShipSize: null,
  horizontal: true,
  fleetQueue: [], // remaining ships to place: [{size}]
  turn: 'player', // player | ai
  stats: { shots: 0, hits: 0, startedAt: null, timerId: null },
  ai: {
    mode: 'hunt', // hunt | target
    lastHits: [],   // stack of [r,c] hits belonging to the currently targeted ship
    direction: null, // [dr, dc] once established
    triedDirs: [],
  },
  aiShotsMade: new Set(),
};

function buildFleetQueue() {
  const q = [];
  FLEET.forEach(g => { for (let i = 0; i < g.count; i++) q.push(g.size); });
  return q; // largest first
}

/* =========================================================
   DOM RENDERING
   ========================================================= */
const $ = sel => document.querySelector(sel);
const els = {
  boardSetup: $('#boardSetup'),
  boardEnemy: $('#boardEnemy'),
  boardOwn: $('#boardOwn'),
  coordsTopSetup: $('#coordsTopSetup'),
  coordsLeftSetup: $('#coordsLeftSetup'),
  coordsTopEnemy: $('#coordsTopEnemy'),
  coordsLeftEnemy: $('#coordsLeftEnemy'),
  dockList: $('#dockList'),
  rotateBtn: $('#rotateBtn'),
  randomBtn: $('#randomBtn'),
  resetBtn: $('#resetBtn'),
  startBtn: $('#startBtn'),
  screenSetup: $('#screen-setup'),
  screenBattle: $('#screen-battle'),
  screenResult: $('#screen-result'),
  phaseLabel: $('#phaseLabel'),
  battleLog: $('#battleLog'),
  statShots: $('#statShots'),
  statHits: $('#statHits'),
  statAcc: $('#statAcc'),
  statTime: $('#statTime'),
  resultCard: $('#resultCard'),
  resultIcon: $('#resultIcon'),
  resultTitle: $('#resultTitle'),
  resultText: $('#resultText'),
  resultStats: $('#resultStats'),
  playAgainBtn: $('#playAgainBtn'),
  closeBtn: $('#closeBtn'),
};

function buildCoordLabels(topEl, leftEl) {
  topEl.innerHTML = '';
  for (let c = 0; c < SIZE; c++) {
    const s = document.createElement('span');
    s.textContent = c + 1;
    topEl.appendChild(s);
  }
  leftEl.innerHTML = '';
  for (let r = 0; r < SIZE; r++) {
    const s = document.createElement('span');
    s.textContent = LETTERS[r];
    leftEl.appendChild(s);
  }
}

function buildGrid(container, extraClass) {
  container.querySelectorAll('.cell').forEach(c => c.remove());
  const frag = document.createDocumentFragment();
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.dataset.r = r;
      cell.dataset.c = c;
      frag.appendChild(cell);
    }
  }
  container.appendChild(frag);
}

function cellEl(container, r, c) {
  return container.querySelector(`.cell[data-r="${r}"][data-c="${c}"]`);
}

/* =========================================================
   SETUP SCREEN
   ========================================================= */
function initSetup() {
  state.phase = 'setup';
  state.playerBoard = createEmptyBoard();
  state.playerShips = [];
  state.fleetQueue = buildFleetQueue();
  state.selectedShipSize = state.fleetQueue[0];
  state.horizontal = true;

  buildCoordLabels(els.coordsTopSetup, els.coordsLeftSetup);
  buildGrid(els.boardSetup, 'board--setup');
  renderDock();
  renderSetupBoard();
  els.startBtn.disabled = true;

  els.screenSetup.hidden = false;
  els.screenBattle.hidden = true;
  els.screenResult.hidden = true;
  els.phaseLabel.textContent = 'РАССТАНОВКА';
}

function renderDock() {
  els.dockList.innerHTML = '';
  const remainingBySize = {};
  state.fleetQueue.forEach(sz => { remainingBySize[sz] = (remainingBySize[sz] || 0) + 1; });

  FLEET.map(g => g.size).forEach(size => {
    const row = document.createElement('div');
    const remaining = remainingBySize[size] || 0;
    row.className = 'dock-ship' + (remaining === 0 ? ' is-done' : '') +
      (size === state.selectedShipSize && remaining > 0 ? ' is-selected' : '');
    row.dataset.size = size;

    const cellsWrap = document.createElement('div');
    cellsWrap.className = 'dock-ship__cells';
    for (let i = 0; i < size; i++) {
      const c = document.createElement('div');
      c.className = 'dock-ship__cell';
      cellsWrap.appendChild(c);
    }

    const countEl = document.createElement('div');
    countEl.className = 'dock-ship__count';
    countEl.textContent = `×${remaining}`;

    row.appendChild(cellsWrap);
    row.appendChild(countEl);
    row.addEventListener('click', () => {
      if (remaining === 0) return;
      state.selectedShipSize = size;
      renderDock();
    });
    els.dockList.appendChild(row);
  });
}

function renderSetupBoard() {
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      const el = cellEl(els.boardSetup, r, c);
      el.className = 'cell' + (state.playerBoard[r][c] === CELL.SHIP ? ' is-ship' : '');
    }
  }
}

function clearPreview() {
  els.boardSetup.querySelectorAll('.cell').forEach(c => {
    c.classList.remove('is-preview-ok', 'is-preview-bad');
  });
}

function previewAt(r, c) {
  clearPreview();
  if (state.selectedShipSize == null) return;
  const cells = shipCells(r, c, state.selectedShipSize, state.horizontal);
  const ok = canPlace(state.playerBoard, r, c, state.selectedShipSize, state.horizontal);
  cells.forEach(([cr, cc]) => {
    if (!inBounds(cr, cc)) return;
    const el = cellEl(els.boardSetup, cr, cc);
    if (el) el.classList.add(ok ? 'is-preview-ok' : 'is-preview-bad');
  });
}

els.boardSetup.addEventListener('mouseover', e => {
  const cell = e.target.closest('.cell');
  if (!cell) return;
  previewAt(+cell.dataset.r, +cell.dataset.c);
});
els.boardSetup.addEventListener('mouseleave', clearPreview);

els.boardSetup.addEventListener('click', e => {
  const cell = e.target.closest('.cell');
  if (!cell || state.selectedShipSize == null) return;
  const r = +cell.dataset.r, c = +cell.dataset.c;
  if (!canPlace(state.playerBoard, r, c, state.selectedShipSize, state.horizontal)) {
    haptic('error');
    return;
  }
  const cells = placeShip(state.playerBoard, r, c, state.selectedShipSize, state.horizontal);
  state.playerShips.push({ size: state.selectedShipSize, cells, hits: 0, sunk: false });

  const idx = state.fleetQueue.indexOf(state.selectedShipSize);
  if (idx !== -1) state.fleetQueue.splice(idx, 1);
  state.selectedShipSize = state.fleetQueue.length ? state.fleetQueue[0] : null;

  renderSetupBoard();
  renderDock();
  clearPreview();
  haptic('light');

  els.startBtn.disabled = state.fleetQueue.length !== 0;
});

function toggleRotation() {
  state.horizontal = !state.horizontal;
  haptic('light');
}
els.rotateBtn.addEventListener('click', toggleRotation);
document.addEventListener('keydown', e => {
  if (state.phase === 'setup' && (e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К')) {
    toggleRotation();
  }
});

els.randomBtn.addEventListener('click', () => {
  const result = randomFleet();
  state.playerBoard = result.board;
  state.playerShips = result.ships;
  state.fleetQueue = [];
  state.selectedShipSize = null;
  renderSetupBoard();
  renderDock();
  els.startBtn.disabled = false;
  haptic('medium');
});

els.resetBtn.addEventListener('click', () => {
  initSetup();
  haptic('light');
});

els.startBtn.addEventListener('click', () => {
  if (state.fleetQueue.length !== 0) return;
  startBattle();
});

/* =========================================================
   BATTLE SCREEN
   ========================================================= */
function startBattle() {
  state.phase = 'battle';
  const enemy = randomFleet();
  state.enemyBoard = enemy.board;
  state.enemyShips = enemy.ships;
  state.turn = 'player';
  state.stats = { shots: 0, hits: 0, startedAt: Date.now(), timerId: null };
  state.ai = { mode: 'hunt', lastHits: [], direction: null, triedDirs: [] };
  state.aiShotsMade = new Set();

  buildCoordLabels(els.coordsTopEnemy, els.coordsLeftEnemy);
  buildGrid(els.boardEnemy, 'board--enemy');
  // re-append radar sweep (buildGrid clears only .cell nodes, sweep stays, but ensure order)
  buildGrid(els.boardOwn, 'board--mini');
  renderOwnBoard();
  renderEnemyBoard();

  els.battleLog.innerHTML = '';
  logMessage('Бой начался. Первый выстрел за вами.', 'enemy');

  els.screenSetup.hidden = true;
  els.screenBattle.hidden = false;
  els.screenResult.hidden = true;
  els.phaseLabel.textContent = 'БОЙ';

  startTimer();
  updateStats();
}

function startTimer() {
  clearInterval(state.stats.timerId);
  state.stats.timerId = setInterval(() => {
    const elapsed = Math.floor((Date.now() - state.stats.startedAt) / 1000);
    const m = String(Math.floor(elapsed / 60)).padStart(2, '0');
    const s = String(elapsed % 60).padStart(2, '0');
    els.statTime.textContent = `${m}:${s}`;
  }, 1000);
}

function renderOwnBoard() {
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      const v = state.playerBoard[r][c];
      const el = cellEl(els.boardOwn, r, c);
      if (!el) continue;
      el.className = 'cell' +
        (v === CELL.SHIP ? ' is-ship' : '') +
        (v === CELL.HIT ? ' is-hit' : '') +
        (v === CELL.MISS ? ' is-miss' : '') +
        (v === CELL.SUNK ? ' is-sunk' : '');
    }
  }
}

function renderEnemyBoard() {
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      const v = state.enemyBoard[r][c];
      const el = cellEl(els.boardEnemy, r, c);
      if (!el) continue;
      const known = v === CELL.HIT || v === CELL.MISS || v === CELL.SUNK;
      el.className = 'cell' +
        (v === CELL.HIT ? ' is-hit' : '') +
        (v === CELL.MISS ? ' is-miss' : '') +
        (v === CELL.SUNK ? ' is-sunk' : '') +
        (known ? ' is-disabled' : '');
    }
  }
}

function logMessage(text, kind) {
  const p = document.createElement('p');
  p.className = 'battle-log__entry' + (kind ? ` battle-log__entry--${kind}` : '');
  p.textContent = text;
  els.battleLog.appendChild(p);
  els.battleLog.scrollTop = els.battleLog.scrollHeight;
}

function updateStats() {
  els.statShots.textContent = state.stats.shots;
  els.statHits.textContent = state.stats.hits;
  const acc = state.stats.shots ? Math.round((state.stats.hits / state.stats.shots) * 100) : 0;
  els.statAcc.textContent = `${acc}%`;
}

function haptic(type) {
  if (!tg || !tg.HapticFeedback) return;
  try {
    if (type === 'error') tg.HapticFeedback.notificationOccurred('error');
    else if (type === 'success') tg.HapticFeedback.notificationOccurred('success');
    else tg.HapticFeedback.impactOccurred(type);
  } catch (e) {}
}

function coordLabel(r, c) { return `${LETTERS[r]}${c + 1}`; }

/* ---- Player fires at enemy board ---- */
els.boardEnemy.addEventListener('click', e => {
  if (state.phase !== 'battle' || state.turn !== 'player') return;
  const cell = e.target.closest('.cell');
  if (!cell) return;
  const r = +cell.dataset.r, c = +cell.dataset.c;
  const v = state.enemyBoard[r][c];
  if (v === CELL.HIT || v === CELL.MISS || v === CELL.SUNK) return;

  state.stats.shots++;
  const isHit = v === CELL.SHIP;

  if (isHit) {
    state.enemyBoard[r][c] = CELL.HIT;
    state.stats.hits++;
    const ship = findShipAt(state.enemyShips, r, c);
    ship.hits++;
    haptic('success');
    if (ship.hits === ship.size) {
      ship.sunk = true;
      markSunkSurroundings(state.enemyBoard, ship);
      logMessage(`${coordLabel(r, c)} — потоплен корабль (${ship.size}-палубный)!`, 'sunk');
    } else {
      logMessage(`${coordLabel(r, c)} — попадание!`, 'hit');
    }
    renderEnemyBoard();
    updateStats();

    if (checkWin(state.enemyShips)) {
      endGame(true);
      return;
    }
    // player continues on hit
    return;
  } else {
    state.enemyBoard[r][c] = CELL.MISS;
    logMessage(`${coordLabel(r, c)} — мимо.`, null);
    renderEnemyBoard();
    updateStats();
    state.turn = 'ai';
    setTimeout(aiTurn, 550);
  }
});

function checkWin(ships) { return ships.every(s => s.sunk); }

/* =========================================================
   AI — hunt & target strategy
   ========================================================= */
function aiKey(r, c) { return `${r},${c}`; }

function aiPickHuntCell() {
  // Checkerboard-priority random hunting (parity pattern maximizes hit probability
  // against ships of length >= 2, since every ship must occupy a parity cell).
  const candidates = [];
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if ((r + c) % 2 !== 0) continue;
      if (!state.aiShotsMade.has(aiKey(r, c))) candidates.push([r, c]);
    }
  }
  if (candidates.length === 0) {
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        if (!state.aiShotsMade.has(aiKey(r, c))) candidates.push([r, c]);
      }
    }
  }
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function aiPickTargetCell() {
  const ai = state.ai;
  const [baseR, baseC] = ai.lastHits[0];

  if (ai.direction) {
    // continue along the established direction from the most recent hit
    const [dr, dc] = ai.direction;
    const [lr, lc] = ai.lastHits[ai.lastHits.length - 1];
    let nr = lr + dr, nc = lc + dc;
    if (inBounds(nr, nc) && !state.aiShotsMade.has(aiKey(nr, nc))) return [nr, nc];
    // hit the end — try the opposite direction from the very first hit
    const [odr, odc] = [-dr, -dc];
    if (!ai.triedDirs.includes(`${odr},${odc}`)) {
      const [fr, fc] = ai.lastHits[0];
      let onr = fr + odr, onc = fc + odc;
      if (inBounds(onr, onc) && !state.aiShotsMade.has(aiKey(onr, onc))) {
        ai.direction = [odr, odc];
        return [onr, onc];
      }
    }
    // dead end — fall back to adjacent probing from first hit
    ai.direction = null;
  }

  // no direction yet: probe orthogonal neighbours of the first (or only) hit
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (const [dr, dc] of dirs) {
    const key = `${dr},${dc}`;
    if (ai.triedDirs.includes(key)) continue;
    const nr = baseR + dr, nc = baseC + dc;
    if (inBounds(nr, nc) && !state.aiShotsMade.has(aiKey(nr, nc))) {
      return [nr, nc];
    }
  }
  return null; // exhausted — should not usually happen
}

function aiTurn() {
  if (state.phase !== 'battle') return;
  const ai = state.ai;
  let target;

  if (ai.mode === 'target' && ai.lastHits.length > 0) {
    target = aiPickTargetCell();
    if (!target) { // exhausted target attempts, reset to hunt
      ai.mode = 'hunt'; ai.lastHits = []; ai.direction = null; ai.triedDirs = [];
      target = aiPickHuntCell();
    }
  } else {
    target = aiPickHuntCell();
  }

  const [r, c] = target;
  state.aiShotsMade.add(aiKey(r, c));
  const v = state.playerBoard[r][c];
  const isHit = v === CELL.SHIP;

  if (isHit) {
    state.playerBoard[r][c] = CELL.HIT;
    haptic('error');
    const ship = findShipAt(state.playerShips, r, c);
    ship.hits++;

    if (ai.mode === 'hunt') {
      ai.mode = 'target';
      ai.lastHits = [[r, c]];
      ai.direction = null;
      ai.triedDirs = [];
    } else {
      ai.lastHits.push([r, c]);
      if (!ai.direction && ai.lastHits.length >= 2) {
        const [pr, pc] = ai.lastHits[ai.lastHits.length - 2];
        ai.direction = [r - pr, c - pc];
      }
      if (ai.direction) {
        const [dr, dc] = ai.direction;
        const key = `${dr},${dc}`;
        if (!ai.triedDirs.includes(key)) ai.triedDirs.push(key);
      }
    }

    if (ship.hits === ship.size) {
      ship.sunk = true;
      markSunkSurroundings(state.playerBoard, ship);
      logMessage(`Противник потопил ваш ${ship.size}-палубный корабль (${coordLabel(r, c)}).`, 'sunk');
      ai.mode = 'hunt'; ai.lastHits = []; ai.direction = null; ai.triedDirs = [];
    } else {
      logMessage(`Противник поразил ${coordLabel(r, c)}.`, 'hit');
    }

    renderOwnBoard();
    updateStats();

    if (checkWin(state.playerShips)) {
      endGame(false);
      return;
    }
    setTimeout(aiTurn, 650); // AI continues on hit, like the player
  } else {
    state.playerBoard[r][c] = CELL.MISS;
    logMessage(`Противник промахнулся: ${coordLabel(r, c)}.`, 'enemy');
    renderOwnBoard();
    state.turn = 'player';
  }
}

/* =========================================================
   RESULT SCREEN
   ========================================================= */
function endGame(won) {
  state.phase = 'over';
  clearInterval(state.stats.timerId);

  const elapsedSec = Math.floor((Date.now() - state.stats.startedAt) / 1000);
  const acc = state.stats.shots ? Math.round((state.stats.hits / state.stats.shots) * 100) : 0;

  els.resultCard.classList.toggle('is-win', won);
  els.resultCard.classList.toggle('is-lose', !won);
  els.resultIcon.textContent = won ? '🏆' : '💥';
  els.resultTitle.textContent = won ? 'Победа' : 'Поражение';
  els.resultText.textContent = won
    ? 'Флот противника уничтожен.'
    : 'Ваш флот уничтожен противником.';

  els.resultStats.innerHTML = `
    <span>Выстрелов</span><b>${state.stats.shots}</b>
    <span>Попаданий</span><b>${state.stats.hits}</b>
    <span>Точность</span><b>${acc}%</b>
    <span>Время боя</span><b>${String(Math.floor(elapsedSec/60)).padStart(2,'0')}:${String(elapsedSec%60).padStart(2,'0')}</b>
  `;

  els.screenBattle.hidden = true;
  els.screenResult.hidden = false;
  els.phaseLabel.textContent = won ? 'ПОБЕДА' : 'ПОРАЖЕНИЕ';

  haptic(won ? 'success' : 'error');

  // Report result back to the bot (works when launched via a web_app keyboard button)
  if (tg) {
    try {
      tg.sendData(JSON.stringify({
        result: won ? 'win' : 'lose',
        shots: state.stats.shots,
        hits: state.stats.hits,
        accuracy: acc,
        durationSec: elapsedSec,
      }));
    } catch (e) { /* sendData may be unavailable outside the expected launch context */ }
  }
}

els.playAgainBtn.addEventListener('click', () => {
  initSetup();
});
els.closeBtn.addEventListener('click', () => {
  if (tg) tg.close();
});

/* =========================================================
   BOOT
   ========================================================= */
initSetup();

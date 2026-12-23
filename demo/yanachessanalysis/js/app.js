import { Chess } from '../vendor/chess.js';
import { Engine } from './engine.js';
import { Board } from './board.js';
import { CLASSES, RETRYABLE, buildReview, forSide, formatScore, moveFromUci, pvToSan, toUci, winPercent } from './analysis.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const SAMPLE = `[White "Paul Morphy"]
[Black "Duke Karl and Count Isouard"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;

const state = {
  fens: [new Chess().fen()],
  moves: [],
  headers: {},
  ply: 0,
  line: [],        // side line explored from `ply`: [{ move, fen }]
  results: [],     // engine result per game position
  report: null,
  selected: null,
  retry: null,     // { index, message, solved, queue }
};

let live = null;       // engine for the position on screen
let liveAbort = null;
let liveResult = null; // latest result for the position on screen
let reviewAbort = null;

const board = new Board($('board'), onSquare);

const currentFen = () => (state.line.length ? state.line.at(-1).fen : state.fens[state.ply]);

function load(pgn) {
  const game = new Chess();
  game.loadPgn(pgn.trim());
  const moves = game.history({ verbose: true });
  if (!moves.length) throw new Error('No moves found in that PGN.');
  reviewAbort?.abort();
  Object.assign(state, {
    headers: game.getHeaders(),
    moves,
    fens: [moves[0].before, ...moves.map((m) => m.after)],
    ply: 0, line: [], results: [], report: null, selected: null, retry: null,
  });
  $('import').open = false;
  goTo(0);
  runReview();
}

async function runReview() {
  reviewAbort?.abort();
  const abort = new AbortController();
  reviewAbort = abort;
  const depth = Number($('depth').value);
  const { fens, moves } = state;
  const results = [];
  const count = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1, fens.length));
  const engines = Array.from({ length: count }, () => new Engine());
  let next = 0;
  let done = 0;
  $('progress').hidden = false;
  $('summary').innerHTML = '';
  const tick = () => {
    $('progress-bar').style.width = `${(100 * done) / fens.length}%`;
    $('progress-text').textContent = `Reviewing position ${done} of ${fens.length}`;
  };
  tick();
  try {
    await Promise.all(engines.map(async (engine) => {
      while (next < fens.length && !abort.signal.aborted) {
        const i = next++;
        results[i] = await engine.analyse(fens[i], { depth, multipv: 2, signal: abort.signal });
        done++;
        if (!abort.signal.aborted) tick();
      }
    }));
    if (abort.signal.aborted) return;
    state.results = results;
    state.report = buildReview(fens, moves, results);
    $('progress').hidden = true;
    renderAll();
  } catch (err) {
    if (!abort.signal.aborted) $('progress-text').textContent = err.message;
  } finally {
    engines.forEach((e) => e.destroy());
  }
}

async function analyseCurrent() {
  liveAbort?.abort();
  liveAbort = new AbortController();
  const { signal } = liveAbort;
  const fen = currentFen();
  liveResult = null;
  renderLines();
  live ||= new Engine();
  const show = (result) => {
    if (signal.aborted || !result) return;
    liveResult = { ...result, fen };
    renderLines();
    renderEval();
    renderBoard();
  };
  try {
    show(await live.analyse(fen, { depth: 18, multipv: 3, signal, onUpdate: show }));
  } catch (err) {
    $('lines').textContent = err.message;
  }
}

function goTo(ply) {
  if (state.retry) board.flipped = state.retry.flippedBefore;
  state.ply = Math.max(0, Math.min(state.moves.length, ply));
  state.line = [];
  state.selected = null;
  state.retry = null;
  renderAll();
  analyseCurrent();
}

function step(delta) {
  if (state.retry) return goTo(state.ply + delta);
  if (state.line.length && delta < 0) {
    state.line.pop();
    state.selected = null;
    renderAll();
    return analyseCurrent();
  }
  goTo(state.ply + delta);
}

function playOnBoard(move) {
  const after = new Chess(currentFen());
  after.move(move);
  state.line.push({ move, fen: after.fen() });
  state.selected = null;
  renderAll();
  if (state.retry) checkRetry(move);
  else analyseCurrent();
}

function onSquare(square) {
  if (state.retry && (state.retry.solved || state.line.length)) return;
  const chess = new Chess(currentFen());
  if (state.selected) {
    const options = chess.moves({ square: state.selected, verbose: true }).filter((m) => m.to === square);
    if (options.length) {
      // Promotion: take the piece chosen in the selector.
      return playOnBoard(options.find((m) => !m.promotion || m.promotion === $('promotion').value));
    }
  }
  const piece = chess.get(square);
  state.selected = piece && piece.color === chess.turn() && state.selected !== square ? square : null;
  renderBoard();
}

function startRetry(index, queue = []) {
  goTo(index);
  const flippedBefore = board.flipped;
  liveAbort?.abort();
  const side = state.moves[index].color === 'w' ? 'White' : 'Black';
  state.retry = { index, queue, flippedBefore, solved: false, message: `${side} to move. ${state.moves[index].san} was played. Find something better.` };
  board.flipped = state.moves[index].color === 'b';
  renderAll();
}

async function checkRetry(move) {
  const retry = state.retry;
  const { index } = retry;
  const before = state.results[index];
  const fen = state.line.at(-1).fen;
  let correct = toUci(move) === before.lines[0].pv[0];
  if (!correct) {
    retry.message = 'Checking…';
    renderCoach();
    live ||= new Engine();
    const after = await live.analyse(fen, { depth: Number($('depth').value), multipv: 1 });
    if (state.retry !== retry || !after) return;
    correct = forSide(before.score, move.color) - forSide(after.score, move.color) <= 3;
  }
  if (correct) {
    retry.solved = true;
    retry.message = `${move.san} works. Well found.`;
  } else {
    retry.message = `${move.san} is not the one. Try again.`;
    setTimeout(() => {
      if (state.retry !== retry) return;
      state.line = [];
      renderAll();
    }, 700);
  }
  renderCoach();
}

function renderBoard() {
  const chess = new Chess(currentFen());
  const inGame = !state.line.length;
  const move = inGame ? state.moves[state.ply - 1] : state.line.at(-1).move;
  const review = inGame && !state.retry && state.report?.reviews[state.ply - 1];
  const arrows = [];
  if ($('arrows').checked && !state.retry && liveResult?.fen === currentFen() && liveResult.lines[0]) {
    const uci = liveResult.lines[0].pv[0];
    arrows.push({ from: uci.slice(0, 2), to: uci.slice(2, 4), colour: '#3f8fd6' });
  }
  if ($('arrows').checked && review && RETRYABLE.includes(review.type)) {
    arrows.push({ from: review.bestUci.slice(0, 2), to: review.bestUci.slice(2, 4), colour: '#5fa02c' });
  }
  board.render({
    chess,
    lastMove: move,
    selected: state.selected,
    targets: state.selected ? chess.moves({ square: state.selected, verbose: true }).map((m) => m.to) : [],
    badge: review ? { square: move.to, ...CLASSES[review.type] } : null,
    arrows,
  });
}

function renderEval() {
  const stored = !state.line.length && state.results[state.ply];
  const current = liveResult?.fen === currentFen() ? liveResult : null;
  const score = state.retry ? null : (stored || current)?.score;
  const percent = score ? winPercent(score) : 50;
  $('evalbar').classList.toggle('flipped', board.flipped);
  $('evalfill').style.height = `${percent}%`;
  $('evaltext').textContent = formatScore(score);
}

function renderLines() {
  if (state.retry) return void ($('lines').innerHTML = '<p class="muted">Engine lines are hidden while you retry.</p>');
  const fen = currentFen();
  if (!liveResult || liveResult.fen !== fen) {
    const over = new Chess(fen).isGameOver();
    return void ($('lines').innerHTML = `<p class="muted">${over ? 'Game over.' : 'Thinking…'}</p>`);
  }
  $('lines').innerHTML =
    `<p class="muted">Stockfish, depth ${liveResult.depth}</p>` +
    liveResult.lines
      .map((l) => `<button type="button" class="line" data-uci="${l.pv[0]}"><b>${formatScore(l.score)}</b> ${esc(pvToSan(fen, l.pv).join(' '))}</button>`)
      .join('');
}

function renderCoach() {
  const box = $('coach');
  const review = state.report?.reviews[state.ply - 1];
  if (state.retry) {
    const best = state.results[state.retry.index].lines[0].pv[0];
    box.innerHTML =
      `<p>${esc(state.retry.message)}</p><div class="row">` +
      (state.retry.solved ? '' : `<button type="button" data-act="hint" data-square="${best.slice(0, 2)}">Hint</button><button type="button" data-act="solve">Show answer</button>`) +
      (state.retry.queue.length ? '<button type="button" data-act="next-mistake">Next mistake</button>' : '') +
      '<button type="button" data-act="leave">Back to game</button></div>';
  } else if (state.line.length) {
    box.innerHTML = `<p>Exploring: ${esc(state.line.map((s) => s.move.san).join(' '))}</p><div class="row"><button type="button" data-act="leave">Back to game</button></div>`;
  } else if (review) {
    const c = CLASSES[review.type];
    box.innerHTML =
      `<p><span class="chip" style="background:${c.colour}">${c.symbol}</span> ${esc(review.text)}</p>` +
      (RETRYABLE.includes(review.type) ? '<div class="row"><button type="button" data-act="retry">Retry this move</button></div>' : '');
  } else if (state.report) {
    box.innerHTML = `<p>${esc(state.report.opening ? `Opening: ${state.report.opening}. ` : '')}Step through with the arrow keys.</p>`;
  } else {
    box.innerHTML = `<p class="muted">${state.moves.length ? 'Move notes appear when the review finishes.' : 'Import a game to review it, or just move the pieces to analyse.'}</p>`;
  }
}

function renderPlayers() {
  const { White = 'White', Black = 'Black', WhiteElo, BlackElo, Result = '' } = state.headers;
  const tag = (name, elo) => `${esc(name)}${elo && elo !== '?' ? ` <span class="muted">(${esc(elo)})</span>` : ''}`;
  const top = board.flipped ? tag(White, WhiteElo) : tag(Black, BlackElo);
  const bottom = board.flipped ? tag(Black, BlackElo) : tag(White, WhiteElo);
  $('player-top').innerHTML = top;
  $('player-bottom').innerHTML = `${bottom} <span class="muted">${esc(Result)}</span>`;
}

function renderSummary() {
  const report = state.report;
  if (!report) return void ($('summary').innerHTML = '');
  const { White = 'White', Black = 'Black' } = state.headers;
  const figure = (v) => (v === null ? '–' : v.toFixed(1));
  const rows = Object.entries(CLASSES)
    .map(([key, c]) => `<tr><td>${report.players.w.counts[key]}</td><th scope="row"><span class="chip" style="background:${c.colour}">${c.symbol}</span> ${c.label}</th><td>${report.players.b.counts[key]}</td></tr>`)
    .join('');
  const retryable = report.reviews.filter((r) => RETRYABLE.includes(r.type)).length;
  $('summary').innerHTML =
    `<table><thead><tr><th>${esc(White)}</th><th></th><th>${esc(Black)}</th></tr></thead><tbody>` +
    `<tr class="big"><td>${figure(report.players.w.accuracy)}</td><th scope="row">Accuracy</th><td>${figure(report.players.b.accuracy)}</td></tr>` +
    `<tr><td>${report.players.w.rating ?? '–'}</td><th scope="row">Game rating (rough)</th><td>${report.players.b.rating ?? '–'}</td></tr>` +
    rows + '</tbody></table>' +
    (retryable ? `<button type="button" id="practise">Practise ${retryable} mistake${retryable > 1 ? 's' : ''}</button>` : '');
}

function renderGraph() {
  const svg = $('graph');
  if (!state.report) return void (svg.innerHTML = '');
  const n = state.results.length - 1;
  const x = (i) => (600 * i) / Math.max(1, n);
  const y = (i) => 100 - winPercent(state.results[i].score);
  const points = state.results.map((_, i) => `${x(i)},${y(i)}`).join(' ');
  const marks = state.report.reviews
    .map((r, i) => (['brilliant', 'great', ...RETRYABLE].includes(r.type) ? `<circle cx="${x(i + 1)}" cy="${y(i + 1)}" r="3.5" fill="${CLASSES[r.type].colour}"/>` : ''))
    .join('');
  svg.innerHTML =
    `<polygon points="0,100 ${points} 600,100" class="area"/><line x1="0" y1="50" x2="600" y2="50" class="mid"/>` +
    marks + `<line x1="${x(state.ply)}" y1="0" x2="${x(state.ply)}" y2="100" class="cursor"/>`;
}

function renderMoves() {
  const items = state.moves.map((move, i) => {
    const review = state.report?.reviews[i];
    const number = move.color === 'w' || i === 0 ? `<span class="number">${move.before.split(' ')[5]}${move.color === 'w' ? '.' : '…'}</span>` : '';
    const chip = review ? `<span class="dot" style="color:${CLASSES[review.type].colour}" title="${CLASSES[review.type].label}">${CLASSES[review.type].symbol}</span>` : '';
    return `${number}<button type="button" data-ply="${i + 1}" class="${state.ply === i + 1 ? 'on' : ''}">${esc(move.san)} ${chip}</button>`;
  });
  $('moves').innerHTML = items.join('');
  $('moves').querySelector('.on')?.scrollIntoView({ block: 'nearest' });
}

function renderAll() {
  renderPlayers();
  renderBoard();
  renderEval();
  renderCoach();
  renderLines();
  renderSummary();
  renderGraph();
  renderMoves();
}

// Game import from the public APIs of chess.com and Lichess.
async function fetchGames(site, user) {
  const name = encodeURIComponent(user.toLowerCase());
  const get = async (url, options) => {
    const res = await fetch(url, options);
    if (!res.ok) throw new Error(res.status === 404 ? 'No player with that name.' : `The site answered ${res.status}. Try again shortly.`);
    return res;
  };
  if (site === 'lichess') {
    const res = await get(`https://lichess.org/api/games/user/${name}?max=20&pgnInJson=true`, { headers: { Accept: 'application/x-ndjson' } });
    return (await res.text()).trim().split('\n').filter(Boolean).map((line) => {
      const g = JSON.parse(line);
      const who = (c) => g.players[c].user?.name || 'Anonymous';
      return { label: `${who('white')} v ${who('black')} · ${g.speed} · ${new Date(g.createdAt).toLocaleDateString()}`, pgn: g.pgn };
    });
  }
  const { archives } = await (await get(`https://api.chess.com/pub/player/${name}/games/archives`)).json();
  const games = [];
  for (const url of archives.slice(-3).reverse()) {
    if (games.length >= 20) break;
    const month = await (await get(url)).json();
    games.push(...month.games.filter((g) => g.rules === 'chess' && g.pgn).reverse());
  }
  return games.slice(0, 20).map((g) => ({
    label: `${g.white.username} v ${g.black.username} · ${g.time_class} · ${new Date(g.end_time * 1000).toLocaleDateString()}`,
    pgn: g.pgn,
    black: g.black.username.toLowerCase() === user.toLowerCase(),
  }));
}

function tryLoad(pgn, flipped = false) {
  try {
    board.flipped = flipped;
    load(pgn);
    $('import-message').textContent = '';
  } catch (err) {
    $('import-message').textContent = `Could not read that game. ${err.message}`;
    $('import').open = true;
  }
}

let fetched = [];
$('fetch').addEventListener('submit', async (e) => {
  e.preventDefault();
  const user = $('username').value.trim();
  if (!user) return;
  $('import-message').textContent = 'Fetching games…';
  $('games').innerHTML = '';
  try {
    fetched = await fetchGames($('site').value, user);
    $('games').innerHTML = fetched.map((g, i) => `<button type="button" data-game="${i}">${esc(g.label)}</button>`).join('');
    $('import-message').textContent = fetched.length ? '' : 'No games found.';
    try { localStorage.setItem('yca-user', JSON.stringify([$('site').value, user])); } catch {}
  } catch (err) {
    $('import-message').textContent = err.message;
  }
});
$('games').addEventListener('click', (e) => {
  const button = e.target.closest('[data-game]');
  if (button) tryLoad(fetched[button.dataset.game].pgn, fetched[button.dataset.game].black);
});
$('load-pgn').addEventListener('click', () => tryLoad($('pgn').value));
$('sample').addEventListener('click', () => tryLoad(SAMPLE));
$('file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (file) tryLoad(await file.text());
});

$('first').addEventListener('click', () => goTo(0));
$('prev').addEventListener('click', () => step(-1));
$('next').addEventListener('click', () => step(1));
$('last').addEventListener('click', () => goTo(state.moves.length));
$('flip').addEventListener('click', () => { board.flipped = !board.flipped; renderAll(); });
$('arrows').addEventListener('change', renderBoard);
$('depth').addEventListener('change', () => { if (state.moves.length) { state.report = null; state.results = []; goTo(state.ply); runReview(); } });

$('moves').addEventListener('click', (e) => {
  const button = e.target.closest('[data-ply]');
  if (button) goTo(Number(button.dataset.ply));
});
$('graph').addEventListener('click', (e) => {
  const box = $('graph').getBoundingClientRect();
  goTo(Math.round(((e.clientX - box.left) / box.width) * state.moves.length));
});
$('lines').addEventListener('click', (e) => {
  const button = e.target.closest('[data-uci]');
  if (!button) return;
  const move = moveFromUci(new Chess(currentFen()), button.dataset.uci);
  if (move) playOnBoard(move);
});
$('summary').addEventListener('click', (e) => {
  if (e.target.id !== 'practise') return;
  const all = state.report.reviews.flatMap((r, i) => (RETRYABLE.includes(r.type) ? [i] : []));
  startRetry(all[0], all.slice(1));
  $('board').scrollIntoView({ block: 'nearest' });
});
$('coach').addEventListener('click', (e) => {
  const button = e.target.closest('[data-act]');
  if (!button) return;
  const { act, square } = button.dataset;
  const retry = state.retry;
  if (act === 'retry') startRetry(state.ply - 1);
  if (act === 'leave') goTo(retry ? retry.index + 1 : state.ply);
  if (act === 'hint') { state.selected = square; renderBoard(); }
  if (act === 'next-mistake') startRetry(retry.queue[0], retry.queue.slice(1));
  if (act === 'solve') {
    state.line = [];
    const move = moveFromUci(new Chess(currentFen()), state.results[retry.index].lines[0].pv[0]);
    retry.solved = true;
    retry.message = `The answer was ${move.san}.`;
    const after = new Chess(currentFen());
    after.move(move);
    state.line = [{ move, fen: after.fen() }];
    renderAll();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select')) return;
  const action = { ArrowLeft: () => step(-1), ArrowRight: () => step(1), Home: () => goTo(0), End: () => goTo(state.moves.length), f: () => $('flip').click() }[e.key];
  if (action) { e.preventDefault(); action(); }
});

try {
  const [site, user] = JSON.parse(localStorage.getItem('yca-user')) || [];
  if (user) { $('site').value = site; $('username').value = user; }
} catch {}
renderAll();
analyseCurrent();

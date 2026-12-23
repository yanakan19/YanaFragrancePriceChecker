// Pure game review rules: no DOM, no engine. Scores are always from White's side:
// { cp } for centipawns, { mate } for a forced mate (mate 0 carries `win`).
import { Chess } from '../vendor/chess.js';
import { findOpening } from './openings.js';

export const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

export const CLASSES = {
  brilliant: { label: 'Brilliant', symbol: '!!', colour: '#1fb5a8' },
  great: { label: 'Great', symbol: '!', colour: '#4f8fd6' },
  book: { label: 'Book', symbol: '≡', colour: '#a88865' },
  best: { label: 'Best', symbol: '★', colour: '#7fae3f' },
  excellent: { label: 'Excellent', symbol: '✓', colour: '#8fbf5a' },
  good: { label: 'Good', symbol: '·', colour: '#90a884' },
  forced: { label: 'Forced', symbol: '→', colour: '#8b8f96' },
  inaccuracy: { label: 'Inaccuracy', symbol: '?!', colour: '#e8b93a' },
  mistake: { label: 'Mistake', symbol: '?', colour: '#e8862f' },
  miss: { label: 'Miss', symbol: '✕', colour: '#e2604f' },
  blunder: { label: 'Blunder', symbol: '??', colour: '#d63a3a' },
};
export const RETRYABLE = ['inaccuracy', 'mistake', 'miss', 'blunder'];

/** White's winning chances, 0 to 100 (the logistic curve Lichess publishes). */
export function winPercent(score) {
  if (score.mate !== undefined) {
    if (score.mate === 0) return score.win === 'w' ? 100 : 0;
    return score.mate > 0 ? 100 : 0;
  }
  const cp = Math.max(-1500, Math.min(1500, score.cp));
  return 100 / (1 + Math.exp(-0.00368208 * cp));
}

export const forSide = (score, side) => (side === 'w' ? winPercent(score) : 100 - winPercent(score));

export function formatScore(score) {
  if (!score) return '';
  if (score.mate !== undefined) {
    if (score.mate === 0) return score.win === 'w' ? '1-0' : '0-1';
    return (score.mate > 0 ? '' : '-') + 'M' + Math.abs(score.mate);
  }
  const v = score.cp / 100;
  return (v > 0 ? '+' : '') + v.toFixed(2);
}

export const toUci = (m) => m.from + m.to + (m.promotion || '');

export function moveFromUci(chess, uci) {
  return chess.moves({ verbose: true }).find((m) => toUci(m) === uci) || null;
}

export function pvToSan(fen, pv, limit = 10) {
  const chess = new Chess(fen);
  const out = [];
  for (const uci of pv.slice(0, limit)) {
    const move = moveFromUci(chess, uci);
    if (!move) break;
    chess.move(move);
    out.push(move.san);
  }
  return out;
}

/** Material the side to move can win by capturing on `square`, in pawns. */
export function exchangeGain(chess, square) {
  const captures = chess.moves({ verbose: true }).filter((m) => m.to === square && m.captured);
  if (!captures.length) return 0;
  captures.sort((a, b) => VALUE[a.piece] - VALUE[b.piece]);
  chess.move(captures[0]);
  const gain = VALUE[captures[0].captured] - exchangeGain(chess, square);
  chess.undo();
  return Math.max(0, gain);
}

/** Does the move give up at least two points of material on its landing square? */
export function isSacrifice(fen, move) {
  if (move.piece === 'p' || move.piece === 'k') return false;
  const chess = new Chess(fen);
  chess.move(move);
  return exchangeGain(chess, move.to) - (move.captured ? VALUE[move.captured] : 0) >= 2;
}

/**
 * @param i ctx: fen, move (verbose), before/after (engine results for the positions
 * either side of the move), previousLoss (the opponent's last loss, 0 to 1), inBook.
 */
export function classify({ fen, move, before, after, previousLoss = 0, previousMove = null, inBook = false }) {
  const side = move.color;
  const bestUci = before.lines[0]?.pv[0];
  const isBest = toUci(move) === bestUci;
  const winBefore = forSide(before.score, side);
  const winAfter = forSide(after.score, side);
  const mated = after.score.mate === 0 && after.score.win === side;
  const loss = isBest || mated ? 0 : Math.max(0, winBefore - winAfter) / 100;
  const result = (type) => ({ type, loss, isBest, winBefore, winAfter, bestUci });

  if (inBook) return { ...result('book'), loss: 0 };
  if (new Chess(fen).moves().length === 1) return result('forced');

  if (loss <= 0.02 && winAfter >= 45 && winBefore <= 97 && isSacrifice(fen, move)) return result('brilliant');

  if (isBest) {
    const second = before.lines[1];
    const recapture = previousMove?.captured && previousMove.to === move.to;
    if (second && !recapture && winBefore - forSide(second.score, side) >= 15 && winAfter >= 35) {
      return result('great');
    }
    return result('best');
  }
  if (mated) return result('best');

  const hadMate = before.score.mate !== undefined && forSide(before.score, side) === 100;
  const keptMate = after.score.mate !== undefined && forSide(after.score, side) === 100;
  if (hadMate && !keptMate && winAfter >= 50) return result('miss');
  if (previousLoss >= 0.1 && loss >= 0.1 && winAfter >= 40) return result('miss');

  if (loss <= 0.02) return result('excellent');
  if (loss <= 0.05) return result('good');
  if (loss <= 0.1) return result('inaccuracy');
  if (loss <= 0.2) return result('mistake');
  return result('blunder');
}

export function moveAccuracy(loss) {
  const acc = 103.1668 * Math.exp(-0.04354 * loss * 100) - 3.1668;
  return Math.max(0, Math.min(100, acc));
}

/** Mean of the arithmetic and harmonic means, so one bad move weighs more. */
export function gameAccuracy(values) {
  if (!values.length) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const harmonic = values.length / values.reduce((a, b) => a + 1 / Math.max(b, 10), 0);
  return Math.min(100, (mean + harmonic) / 2);
}

/** A rough single game performance figure read off the accuracy. Not a rating. */
export function estimateRating(accuracy) {
  if (accuracy === null) return null;
  const points = [[0, 100], [50, 400], [60, 700], [70, 1100], [80, 1600], [90, 2200], [95, 2600], [100, 2900]];
  const i = points.findIndex(([a]) => a >= accuracy);
  if (i <= 0) return points[0][1];
  const [a0, r0] = points[i - 1];
  const [a1, r1] = points[i];
  return Math.round((r0 + ((accuracy - a0) / (a1 - a0)) * (r1 - r0)) / 50) * 50;
}

/** The most valuable pieces the moved piece now attacks and can profit from. */
function forkTargets(fenAfter, square, side) {
  const chess = new Chess(fenAfter);
  const attacker = chess.get(square);
  const enemy = side === 'w' ? 'b' : 'w';
  return chess
    .board()
    .flat()
    .filter((p) => p && p.color === enemy && p.type !== 'p')
    .filter((p) => chess.attackers(p.square, side).includes(square))
    .filter((p) => p.type === 'k' || VALUE[p.type] > VALUE[attacker.type] || !chess.attackers(p.square, enemy).length);
}

/** What a move does, in a few words, from the position it was played in. */
export function describeMove(fen, move) {
  const chess = new Chess(fen);
  const gain = move.captured ? exchangeGain(new Chess(fen), move.to) : 0;
  chess.move(move);
  if (chess.isCheckmate()) return 'gives checkmate';
  if (move.captured && gain >= 2) return `wins the ${NAME[move.captured]} on ${move.to}`;
  const targets = forkTargets(chess.fen(), move.to, move.color);
  if (targets.length >= 2 && !exchangeGain(new Chess(chess.fen()), move.to)) {
    return `forks the ${NAME[targets[0].type]} and ${NAME[targets[1].type]}`;
  }
  if (move.san.startsWith('O-O')) return 'gets the king to safety';
  if (move.promotion) return `promotes to a ${NAME[move.promotion]}`;
  if (move.captured) return `takes the ${NAME[move.captured]}`;
  if (chess.inCheck()) return 'gives check';
  if ((move.piece === 'n' || move.piece === 'b') && /[18]$/.test(move.from)) return 'develops a piece';
  return '';
}

/** A short coach line for a classified move. */
export function explain({ fen, move, before, after, review }) {
  const { type, bestUci } = review;
  const head = `${move.san} is ${type === 'best' || type === 'forced' ? '' : type === 'excellent' || type === 'inaccuracy' ? 'an ' : 'a '}${type === 'book' ? 'book move' : type === 'forced' ? 'forced' : type === 'best' ? 'the best move' : type === 'miss' ? 'missed chance' : type + (['brilliant', 'great', 'excellent', 'good'].includes(type) ? ' move' : '')}.`;
  const does = describeMove(fen, move);
  if (type === 'book') return head;
  if (type === 'brilliant') return `${head} It gives up material and still holds up.`;
  if (type === 'great') return `${head} It was the only move that kept things this good${does ? `, and it ${does}` : ''}.`;
  if (!RETRYABLE.includes(type)) return does ? `${head} It ${does}.` : head;

  const parts = [head];
  const chess = new Chess(fen);
  chess.move(move);
  const reply = after.lines[0]?.pv[0] ? moveFromUci(chess, after.lines[0].pv[0]) : null;
  const enemyMates = after.score.mate && forSide(after.score, move.color) === 0;
  if (enemyMates) {
    parts.push(`It allows mate in ${Math.abs(after.score.mate)}.`);
  } else if (reply?.captured && exchangeGain(new Chess(chess.fen()), reply.to) >= 2) {
    parts.push(`It lets ${reply.san} win your ${NAME[reply.captured]}.`);
  } else if (reply) {
    const does2 = describeMove(chess.fen(), reply);
    if (does2.startsWith('forks')) parts.push(`It allows ${reply.san}, which ${does2}.`);
  }
  const best = bestUci ? moveFromUci(new Chess(fen), bestUci) : null;
  if (best) {
    const mate = before.score.mate && forSide(before.score, move.color) === 100;
    const why = mate ? `forces mate in ${Math.abs(before.score.mate)}` : describeMove(fen, best);
    parts.push(why ? `${best.san} was best: it ${why}.` : `${best.san} was best.`);
  }
  return parts.join(' ');
}

/**
 * Turns a game and one engine result per position into the full report.
 * `moves` are chess.js verbose moves, `fens` has one more entry than `moves`.
 */
export function buildReview(fens, moves, results) {
  const reviews = [];
  let opening = null;
  const sans = [];
  let inBook = fens[0] === new Chess().fen();
  moves.forEach((move, i) => {
    sans.push(move.san);
    const found = inBook ? findOpening(sans) : null;
    inBook = !!found;
    if (found) opening = found.name;
    const previous = reviews[i - 1];
    const review = classify({
      fen: fens[i], move, before: results[i], after: results[i + 1],
      previousLoss: previous ? previous.loss : 0, previousMove: moves[i - 1] || null, inBook,
    });
    review.accuracy = moveAccuracy(review.loss);
    review.text = explain({ fen: fens[i], move, before: results[i], after: results[i + 1], review });
    reviews.push(review);
  });

  const players = {};
  for (const side of ['w', 'b']) {
    const own = reviews.filter((_, i) => moves[i].color === side);
    const accuracy = gameAccuracy(own.map((r) => r.accuracy));
    const counts = Object.fromEntries(Object.keys(CLASSES).map((k) => [k, own.filter((r) => r.type === k).length]));
    players[side] = { accuracy, rating: estimateRating(accuracy), counts };
  }
  return { reviews, players, opening };
}

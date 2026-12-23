import { describe, expect, it } from 'vitest';

// Plain browser modules with no types, so they are imported by address.
const load = (name: string) => import(new URL(`../demo/yanachessanalysis/${name}`, import.meta.url).href);
const { buildReview, classify, estimateRating, gameAccuracy, isSacrifice, winPercent } = await load('js/analysis.js');
const { parseInfo } = await load('js/engine.js');
const { findOpening } = await load('js/openings.js');
const { Chess } = await load('vendor/chess.js');

const result = (cp: number, ...best: string[]) => ({ score: { cp }, lines: best.map((uci) => ({ score: { cp }, pv: [uci] })) });
const play = (sans: string) => {
  const chess = new Chess();
  for (const san of sans.split(' ')) chess.move(san);
  return chess.history({ verbose: true });
};

describe('yana chess analysis', () => {
  it('turns scores into winning chances', () => {
    expect(winPercent({ cp: 0 })).toBe(50);
    expect(winPercent({ cp: 300 })).toBeGreaterThan(70);
    expect(winPercent({ mate: -2 })).toBe(0);
    expect(winPercent({ mate: 0, win: 'w' })).toBe(100);
  });

  it('reads a UCI info line from the side to move', () => {
    const info = parseInfo('info depth 10 multipv 2 score cp 35 nodes 1 pv e7e5 g1f3', -1);
    expect(info).toMatchObject({ depth: 10, multipv: 2, score: { cp: -35 }, pv: ['e7e5', 'g1f3'] });
    expect(parseInfo('info depth 10 score cp 35 lowerbound pv e2e4', 1)).toBeNull();
  });

  it('rates a move by the winning chances it gives away', () => {
    const [move] = play('e4');
    const rate = (after: number) => classify({ fen: move.before, move, before: result(30, 'd2d4'), after: result(after) }).type;
    expect(rate(30)).toBe('excellent');
    expect(rate(-10)).toBe('good');
    expect(rate(-60)).toBe('inaccuracy');
    expect(rate(-140)).toBe('mistake');
    expect(rate(-500)).toBe('blunder');
  });

  it('calls a mating move best', () => {
    const moves = play('f3 e5 g4 Qh4#');
    const move = moves[3];
    const after = { score: { mate: 0, win: 'b' }, lines: [] };
    const before = { score: { mate: -1 }, lines: [{ score: { mate: -1 }, pv: ['d8h4'] }] };
    expect(classify({ fen: move.before, move, before, after }).type).toBe('best');
  });

  it('spots a piece sacrifice', () => {
    const chess = new Chess('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4');
    const move = chess.move('Qxe5+');
    expect(isSacrifice(move.before, move)).toBe(true);
    const [quiet] = play('Nf3');
    expect(isSacrifice(quiet.before, quiet)).toBe(false);
  });

  it('builds a report with book moves, counts and accuracy', () => {
    const moves = play('e4 e5 Nf3 Nc6');
    const fens = [moves[0].before, ...moves.map((m: { after: string }) => m.after)];
    const report = buildReview(fens, moves, fens.map(() => result(20, 'a2a3')));
    expect(report.reviews.every((r: { type: string }) => r.type === 'book')).toBe(true);
    expect(report.opening).toBeTruthy();
    expect(report.players.w.counts.book).toBe(2);
    expect(report.players.w.accuracy).toBeCloseTo(100, 0);
    expect(findOpening(['a4'])).toBeNull();
  });

  it('keeps accuracy and the rough rating in order', () => {
    expect(gameAccuracy([])).toBeNull();
    expect(gameAccuracy([100, 100, 20])).toBeLessThan((100 + 100 + 20) / 3);
    expect(estimateRating(95)).toBeGreaterThan(estimateRating(70));
  });
});

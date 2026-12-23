// A thin UCI wrapper around the Stockfish worker.
import { Chess } from '../vendor/chess.js';

const ENGINE_URL = new URL('../vendor/stockfish-19-lite-single.js', import.meta.url);

export class Engine {
  constructor() {
    this.worker = new Worker(ENGINE_URL);
    this.listener = null;
    this.queue = Promise.resolve();
    this.worker.onmessage = (e) => this.listener?.(String(e.data));
    this.ready = new Promise((resolve, reject) => {
      this.worker.onerror = () => reject(new Error('The engine could not start in this browser.'));
      this.listener = (line) => {
        if (line === 'uciok') this.worker.postMessage('isready');
        if (line === 'readyok') resolve();
      };
      this.worker.postMessage('uci');
    });
  }

  stop() {
    this.worker.postMessage('stop');
  }

  destroy() {
    this.worker.terminate();
  }

  /** Searches one position. Returns { score, lines, depth } with scores from White's side. */
  analyse(fen, { depth = 14, multipv = 2, onUpdate, signal } = {}) {
    const run = async () => {
      await this.ready;
      const chess = new Chess(fen);
      if (chess.isCheckmate()) return { score: { mate: 0, win: chess.turn() === 'w' ? 'b' : 'w' }, lines: [], depth: 0 };
      if (chess.isGameOver()) return { score: { cp: 0 }, lines: [], depth: 0 };
      if (signal?.aborted) return null;
      const sign = chess.turn() === 'w' ? 1 : -1;
      const lines = [];
      return new Promise((resolve) => {
        const abort = () => this.stop();
        signal?.addEventListener('abort', abort, { once: true });
        this.listener = (text) => {
          if (text.startsWith('bestmove')) {
            signal?.removeEventListener('abort', abort);
            const found = lines.filter(Boolean);
            resolve(signal?.aborted || !found.length ? null : { score: found[0].score, lines: found, depth: found[0].depth });
            return;
          }
          const info = parseInfo(text, sign);
          if (!info) return;
          lines[info.multipv - 1] = info;
          if (info.multipv === 1) onUpdate?.({ score: info.score, lines: lines.filter(Boolean), depth: info.depth });
        };
        this.worker.postMessage(`setoption name MultiPV value ${multipv}`);
        this.worker.postMessage(`position fen ${fen}`);
        this.worker.postMessage(`go depth ${depth}`);
      });
    };
    const result = this.queue.then(run);
    this.queue = result.catch(() => {});
    return result;
  }
}

export function parseInfo(text, sign) {
  if (!text.startsWith('info ') || !text.includes(' pv ') || /bound /.test(text)) return null;
  const score = text.match(/ score (cp|mate) (-?\d+)/);
  if (!score) return null;
  return {
    depth: Number(text.match(/ depth (\d+)/)[1]),
    multipv: Number(text.match(/ multipv (\d+)/)?.[1] || 1),
    score: { [score[1]]: Number(score[2]) * sign },
    pv: text.split(' pv ')[1].trim().split(' '),
  };
}

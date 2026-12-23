// The board: squares, pieces, highlights, one move badge and best move arrows.
const FILES = 'abcdefgh';
const PIECE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

export class Board {
  constructor(root, onSquare) {
    this.root = root;
    this.flipped = false;
    this.onSquare = onSquare;
    root.addEventListener('click', (e) => {
      const square = e.target.closest('[data-square]');
      if (square) this.onSquare(square.dataset.square);
    });
  }

  point(square) {
    const x = FILES.indexOf(square[0]);
    const y = 8 - Number(square[1]);
    return this.flipped ? [7 - x, 7 - y] : [x, y];
  }

  render({ chess, lastMove, selected, targets = [], badge, arrows = [] }) {
    const cells = [];
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const file = this.flipped ? 7 - col : col;
        const rank = this.flipped ? row + 1 : 8 - row;
        const square = FILES[file] + rank;
        const piece = chess.get(square);
        const classes = ['square', (file + rank) % 2 ? 'dark' : 'light'];
        if (lastMove && (square === lastMove.from || square === lastMove.to)) classes.push('last');
        if (square === selected) classes.push('selected');
        if (targets.includes(square)) classes.push(piece ? 'capture' : 'target');
        const label = `${square}${piece ? ` ${piece.color === 'w' ? 'white' : 'black'} ${PIECE[piece.type]}` : ''}`;
        cells.push(
          `<button type="button" class="${classes.join(' ')}" data-square="${square}" aria-label="${label}">` +
            (piece ? `<piece class="${PIECE[piece.type]} ${piece.color === 'w' ? 'white' : 'black'}"></piece>` : '') +
            (badge?.square === square ? `<span class="badge" style="background:${badge.colour}">${badge.symbol}</span>` : '') +
            (col === 0 ? `<span class="rank">${rank}</span>` : '') +
            (row === 7 ? `<span class="file">${FILES[file]}</span>` : '') +
            '</button>',
        );
      }
    }
    const shapes = arrows.map(({ from, to, colour }) => {
      const [x1, y1] = this.point(from).map((v) => v + 0.5);
      const [x2, y2] = this.point(to).map((v) => v + 0.5);
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const tip = [x2 - 0.1 * Math.cos(angle), y2 - 0.1 * Math.sin(angle)];
      const base = [x2 - 0.45 * Math.cos(angle), y2 - 0.45 * Math.sin(angle)];
      const side = [0.22 * Math.sin(angle), -0.22 * Math.cos(angle)];
      return (
        `<g fill="${colour}" stroke="${colour}" opacity=".75">` +
        `<line x1="${x1}" y1="${y1}" x2="${base[0]}" y2="${base[1]}" stroke-width=".16" stroke-linecap="round"/>` +
        `<polygon stroke="none" points="${tip} ${base[0] + side[0]},${base[1] + side[1]} ${base[0] - side[0]},${base[1] - side[1]}"/></g>`
      );
    });
    this.root.innerHTML = cells.join('') + `<svg class="arrows" viewBox="0 0 8 8" aria-hidden="true">${shapes.join('')}</svg>`;
    this.root.classList.add('cg-wrap');
  }
}

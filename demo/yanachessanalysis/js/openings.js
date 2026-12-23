// A small opening book: main lines only. A move counts as "book" while the game
// is still a prefix of one of these.
const LINES = `
King's Pawn|e4 e5
Open Game|e4 e5 Nf3 Nc6
Ruy Lopez|e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3
Ruy Lopez, Berlin|e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6
Ruy Lopez, Exchange|e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6 O-O f6
Italian Game|e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O
Italian Game, Giuoco Piano|e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4 cxd4 Bb4+
Evans Gambit|e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4 c3 Ba5
Two Knights Defence|e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5
Scotch Game|e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nxc6 bxc6
Four Knights Game|e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5 Bb4
Petrov Defence|e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4 d5
Philidor Defence|e4 e5 Nf3 d6 d4 Nf6 Nc3 Nbd7
Vienna Game|e4 e5 Nc3 Nf6 f4 d5
King's Gambit|e4 e5 f4 exf4 Nf3 g5
Sicilian Defence|e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3
Sicilian, Najdorf|e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6
Sicilian, Dragon|e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3 O-O
Sicilian, Sveshnikov|e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5 Ndb5 d6
Sicilian, Taimanov|e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6 Nc3 Qc7
Sicilian, Alapin|e4 c5 c3 d5 exd5 Qxd5 d4 Nf6
Sicilian, Closed|e4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7
French Defence|e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7 e5 Nfd7
French, Winawer|e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+ bxc3
French, Advance|e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6
French, Tarrasch|e4 e6 d4 d5 Nd2 Nf6 e5 Nfd7
Caro-Kann Defence|e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6
Caro-Kann, Advance|e4 c6 d4 d5 e5 Bf5 Nf3 e6
Scandinavian Defence|e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6
Pirc Defence|e4 d6 d4 Nf6 Nc3 g6 Nf3 Bg7
Modern Defence|e4 g6 d4 Bg7 Nc3 d6
Alekhine's Defence|e4 Nf6 e5 Nd5 d4 d6 Nf3
Queen's Pawn|d4 d5
London System|d4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2
London System|d4 Nf6 Nf3 d5 Bf4 c5 e3 Nc6 c3
Queen's Gambit|d4 d5 c4
Queen's Gambit Declined|d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3
Queen's Gambit Accepted|d4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4 c5
Slav Defence|d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5
Semi-Slav Defence|d4 d5 c4 c6 Nc3 Nf6 Nf3 e6 e3 Nbd7
Indian Defence|d4 Nf6 c4 e6
King's Indian Defence|d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5
Grünfeld Defence|d4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7
Nimzo-Indian Defence|d4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5
Queen's Indian Defence|d4 Nf6 c4 e6 Nf3 b6 g3 Bb7 Bg2 Be7
Benoni Defence|d4 Nf6 c4 c5 d5 e6 Nc3 exd5 cxd5 d6
Dutch Defence|d4 f5 g3 Nf6 Bg2 e6
English Opening|c4 e5 Nc3 Nf6 Nf3 Nc6 g3
English, Symmetrical|c4 c5 Nf3 Nf6 Nc3 Nc6 g3 g6
Réti Opening|Nf3 d5 c4 e6 g3 Nf6 Bg2
King's Indian Attack|Nf3 d5 g3 Nf6 Bg2 c6 O-O
`.trim().split('\n').map((line) => {
  const [name, moves] = line.split('|');
  return { name, moves: moves.split(' ') };
});

/** The opening these moves are still inside, preferring the shortest (most general) line. */
export function findOpening(sans) {
  const matches = LINES.filter((l) => sans.every((s, i) => l.moves[i] === s));
  if (!matches.length) return null;
  matches.sort((a, b) => a.moves.length - b.moves.length);
  return matches[0];
}

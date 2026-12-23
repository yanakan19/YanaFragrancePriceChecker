# Yana Chess Analysis

A free game review tool served at https://pricesniffs.space/yanachessanalysis/.
Plain HTML, CSS and ES modules: no build step. It is separate from the price
checker and `demo/sw.js` deliberately ignores this folder.

- `js/analysis.js`: move ratings, accuracy and coach text (tested by
  `tests/yanaChessAnalysis.test.ts`).
- `js/engine.js`: the Stockfish worker wrapper.
- `js/app.js`, `js/board.js`: the page.

## Third party files (`vendor/`)

| File | From | Licence |
| --- | --- | --- |
| `stockfish-19-lite-single.{js,wasm}` | npm `stockfish` 19.0.2, source at https://github.com/nmrugg/stockfish.js | GPL v3 (`STOCKFISH-LICENSE.txt`) |
| `chess.js` | npm `chess.js` 1.4.0 | BSD 2-Clause (`CHESSJS-LICENSE.txt`) |
| `pieces.css` | npm `chessground`, `assets/chessground.cburnett.css`; pieces by Colin M.L. Burnett | GPL / BSD / CC BY-SA |

## Run it locally

    npx http-server demo

then open `/yanachessanalysis/`. It needs a server: workers do not start from `file://`.

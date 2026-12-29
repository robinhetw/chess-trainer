# Robin's Chess Review Room

[繁體中文](README.md) | **English**

Learn from your own games. The site fetches games from Chess.com, uses Stockfish to find the mistakes, and turns them into puzzles that come back a few days later.

**Live site: https://robinhetw.github.io/chess-trainer/**

This is a personal tool built for Robin (`RobinTWno1` on Chess.com). It is a static site on GitHub Pages, with no backend and no sign-up. The interface is in Traditional Chinese only.

## Features

- **Today's practice**: a daily set of past mistakes, a weak opening and one game to review, about 10 to 15 minutes in total.
- **Mistake book**: every puzzle comes from a real game. Wrong answers return the next day; correct ones return after 1, 3, 7 and then 14 days.
- **See why a move is better**: after the answer is revealed, step through the best line with plain-language notes and arrows, and compare how the two moves turn out.
- **Game review**: replay a full game with mistakes, best moves and the opponent's replies marked. Games that haven't been analysed yet can be analysed in the browser.
- **Overview**: ratings, results, best and worst openings, accuracy trend and game list.
- **Sync across devices**: connect Dropbox to start on a computer and continue on a phone. This is optional.
- **Move animation and sound**: sound can be turned off, and animations are skipped when the system is set to reduce motion.

## How mistakes are found

- The engine is the single-threaded lite build of Stockfish 19. It scans the whole game at depth 12, then checks suspicious moves at depth 16.
- Losing 0.7 pawns counts as an inaccuracy, 1.5 as a mistake and 3 as a blunder. The level drops by one if the player is still clearly winning afterwards.
- Moves that lose 1.5 pawns or more go into the mistake book, except those lowered to an inaccuracy because the player is still clearly winning. Any answer within 0.5 pawns of the best move is accepted.
- Explanations are worked out by rules from the board and the analysis, not written by AI. When the reason isn't clear, the site says so instead of guessing.

Some smaller mistakes may be missed. If a line ends in the middle of an exchange, the final material result may be uncertain.

## Where data is stored

| Data | Location |
|---|---|
| Bundled games and analysis | `public/data/` in this repo, which is public |
| Newly fetched games and analysis done in the browser | IndexedDB in that browser, not synced |
| Practice progress | localStorage in that browser, with export and import |
| Synced practice progress | The app's own folder in your Dropbox |

Without sync or an exported file, clearing the site's data deletes your practice progress.

When Dropbox is connected, the site can only read and write its own app folder, not your other files. The authorisation is kept in the browser and expires after 180 days. You can disconnect at any time.

## Run it locally

Requires Node.js 22 or later.

```bash
npm ci
npm run dev
```

Open the address shown in the terminal, usually http://localhost:5173/chess-trainer/.

| Command | What it does |
|---|---|
| `npm run typecheck` | Type checking |
| `npm test` | Unit tests |
| `npm run test:e2e` | Builds the site, then tests it in headless Chromium. Run `npx playwright install chromium` once first |
| `npm run build` | Creates `dist/` |
| `npm run analyze` | Analyses any standard games in `public/data/` that are not done yet and saves them to `analyses.json`. Stop with Ctrl+C and it resumes next time |
| `npm run fixture` | Refreshes the 17 test games from `analyses.json`. Only needed after changing the analysis rules |

Built with React, TypeScript, Vite, Tailwind CSS, chess.js, react-chessboard, Dexie, Vitest and Playwright.

## Main folders

| Path | Contents |
|---|---|
| `src/engine/` | Engine, mistake detection and analysis lines |
| `src/practice/` | Puzzles, review dates, daily plan and move explanations |
| `src/sync/` | Dropbox sync |
| `src/components/`, `src/pages/` | User interface |
| `public/data/` | Games and analysis used by the site |
| `seed/` | The original 119 games, also used by tests. Do not edit |
| `e2e/` | End-to-end tests |

See [SPEC.md](SPEC.md) for the specification and [DEVLOG.md](DEVLOG.md) for the development log. Both are in Chinese.

## Deployment

Pushing to `main` runs type checking, unit tests and a build in GitHub Actions, and deploys only if they all pass. End-to-end tests are run locally.

Before the first deployment, open Settings → Pages in the repo and set Source to GitHub Actions.

## Using it for your own games

There is no setting for changing the account, so you need to edit the code:

1. Change `USERNAME` in `src/lib/games.ts` to your Chess.com username.
2. Replace the games and stats in `public/data/`, then run `npm run analyze`. Also update the file names and specific games referenced in the code and tests.
3. For sync, create your own Dropbox app with App folder access, replace `APP_KEY` in `src/sync/dropbox.ts`, and register your site's address.
4. If your repo has a different name, update `base` in `vite.config.ts`.

## Licence

`public/engine/` contains the unmodified single-threaded lite build of [Stockfish.js](https://github.com/nmrugg/stockfish.js) 19.0.2, licensed under GPL-3.0. The full text is in [Copying.txt](public/engine/Copying.txt).

- Stockfish.js source: https://github.com/nmrugg/stockfish.js
- Stockfish source: https://github.com/official-stockfish/Stockfish

No licence has been chosen yet for this project's own code.

Games and ratings come from public Chess.com data. This is a personal practice site and is not affiliated with Chess.com or Dropbox.

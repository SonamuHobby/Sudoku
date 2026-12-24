# Sonamu Sudoku (소나무 스도쿠)

[한국어](README.md) | **English** | [简体中文](README.zh-CN.md) | [日本語](README.ja.md)

> **Think one cell at a time. Grow one game at a time.**

Sonamu Sudoku is an offline Sudoku game for Windows 11 and the web. You can play in Korean, English, Simplified Chinese or Japanese. It is built around the fun of getting past the hard parts on your own. Every game you finish leaves its own growth ring, and your tree grows with it. (*Sonamu* is Korean for pine tree.)

To see the screen mockups, open [docs/design/screens.html](docs/design/screens.html) in a browser. The [design review](docs/09_DESIGN_REVIEW.md) explains how the design was tested.

**Every planned feature (P0 to P8) is now in the game.** The [test log](docs/08_QA_AND_TEST_PLAN.md) lists what has been checked, how, and what has not been checked yet.

- **New game:** Classic, Diagonal and Killer puzzles are made on the spot in five difficulty levels. Before you start, you see how many knots to expect. A knot is a stretch where the easy moves run out. In Classic, choose `For You` to get a puzzle that suits the games you have played so far.
- **Challenges:** The Daily Challenge has two puzzles a day. The Weekly Challenge is one Expert puzzle, and the Monthly Challenge is one Master puzzle. You can also play past challenges from the calendar.
- **Forest Trail:** Learn 11 techniques along a trail of lessons and gates.
- **Quick input:** Right-click a cell and a number pad opens right there. You can also lock a digit, drag to add notes, and use keyboard shortcuts.
- **Hints and the Magic Wand:** Hints help in four steps: where to look, why it works, a chance to try it yourself, and applying the move. The Magic Wand (`F`) shows the next move straight away. Press it again to play the move.
- **Titles:** Finished games earn pinecones, and you grow through 12 titles from Seed to Thousand-Year Pine. The home and game screens show how far you are from the next one.
- **Wrong digits:** For each game, choose `Find them myself` or `Tell me right away`. If you choose to be told, each mistake costs you some pinecones.
- **Four languages:** The game starts in your device's language. In Settings you can switch between 한국어, English, 简体中文 and 日本語. Your records and titles stay the same.
- **Eight themes:** Pine, Paper, Clear Sky, Sunset, Ocean, Blossom, Night and Contrast.
- **Records:** Every finished game becomes a growth ring, and you can replay how you solved it. Records are saved on your device.
- **Google sign-in:** Sign in from the home screen of the Windows app to save your stats, titles and current game to your Google account, then carry on from any PC. If you build the app yourself, you need to [register it with Google once](docs/10_GOOGLE_LOGIN_SETUP.md) before building to turn this on. You can also move your data by hand with a backup file.
- **Automatic updates:** The Windows app downloads new versions in the background and only mentions them on the home screen. Update right away, or let it install quietly when you close the game. You can turn this off in Settings.

## Running the game

You need Node 24 and pnpm 10.

```powershell
pnpm install
```

```powershell
pnpm dev
```

To build the Windows app, first install stable Rust and the Visual Studio C++ build tools. The app is created at `src-tauri/target/release/sonamu-sudoku.exe`, and the installer goes in `bundle/nsis` under the same `release` folder.

```powershell
pnpm tauri build
```

Versions look like `1.0.<commit count>`. The first two numbers come from `package.json`. The last one is the number of commits so far, filled in at build time. Commit first, then build, so the number matches what is inside.

To update by hand, just run the new installer. There is no need to uninstall. If an older version is there, it is replaced without asking and the game starts. If the game is open, the installer only asks whether it can close it.

### Editing the text

All the text on screen lives in `src/locales`, one JSON file per language. You don't need to know the code. Just edit the sentences inside the quotes. If `pnpm dev` is running, your changes show up as soon as you save.

| File | Language |
| :--- | :--- |
| [ko.json](src/locales/ko.json) | 한국어 (Korean, the reference) |
| [en.json](src/locales/en.json) | English |
| [zh-CN.json](src/locales/zh-CN.json) | 简体中文 (Simplified Chinese) |
| [ja.json](src/locales/ja.json) | 日本語 (Japanese) |

- `{days}` is a spot where the game fills in a value. Don't delete or rename it. Moving it within the sentence is fine.
- `{digit:을/를}` and `{count:한}판` are for Korean only. The first picks the particle that fits the sound before it (을 after a consonant, 를 after a vowel). The second counts games the way Korean does: `한 판` (1 game), `열 판` (10 games), `11판` (11 games).
- `{ "one": …, "other": … }` is for sentences that differ between one and many. Only English uses it.

After editing, run `pnpm exec vitest run tests/unit/locales.test.ts`. It tells you about missing translations and any fill-in spots deleted by mistake. The installer's text is kept separately in `src-tauri/nsis`.

### Releasing

```powershell
pnpm release
```

This runs every check, then puts the signed installer and the update information in `site`. Uploading is up to you. Section 3 of the [public release plan](docs/12_PUBLIC_RELEASE_PLAN.md) covers the signing key and the full steps.

### Running the checks

The checks are `pnpm typecheck`, `pnpm test:unit`, `pnpm build` and `pnpm test:e2e`. Before running the browser tests for the first time, run `pnpm exec playwright install chromium`.

## Development order

1. **First playable (P0 to P2):** Solve a Classic puzzle with keyboard and mouse, and pick up where you left off.
2. **Complete Classic (P3 to P5):** Five levels of puzzles, four-step coaching, themes, sound, the growth ring finish screen, daily, weekly and monthly challenges, records, titles, the Windows app, and offline play on the web.
3. **Expansion (P6 to P8):** The Forest Trail and progress analysis, imported puzzles and backups, and Diagonal and Killer Sudoku.

## Core design

- Every generated puzzle is checked for two separate things: it has exactly one solution, and it can be finished using only the allowed logical techniques. Difficulty is set by the hardest technique the solution needs. The number of givens and the position of the knots also have to meet set conditions.
- The game tells you about knots in advance. When you finish, it shows where you spent the longest and what got you through. Each game leaves a growth ring and up to three seals, and the pinecones you collect move your title up.
- Your notes are kept apart from the engine's candidates. Coaching goes in order: point to the area, find the reason, explain and let you try, then apply the move only when you ask. Games solved without hints are counted separately.
- Classic games and daily challenges are saved separately. Replays keep your own moves apart from the engine's suggested solution.
- In all eight themes, selections, conflicts and notes can be told apart by more than color. Lines are drawn to match physical pixels at any display scaling.

---

## Design documents (`/docs`)

These documents are in Korean only.

If you are about to work on the code for the first time, read the [starting guide](docs/00_START_HERE.md) and the [completion criteria for each stage](docs/07_IMPLEMENTATION_ROADMAP.md) first.

| Document | What it covers |
| :--- | :--- |
| [docs/00_START_HERE.md](docs/00_START_HERE.md) | How the project runs, document index, main development principles, environment requirements |
| [docs/01_PRODUCT_SPEC.md](docs/01_PRODUCT_SPEC.md) | Product goals, user scenarios, feature requirements (`FR-*`), what is out of scope |
| [docs/02_ARCHITECTURE.md](docs/02_ARCHITECTURE.md) | Layered architecture with React, Web Worker, IndexedDB and Tauri 2, plus the state machine |
| [docs/03_PUZZLE_ENGINE_AND_HINTS.md](docs/03_PUZZLE_ENGINE_AND_HINTS.md) | 9-bit bitmask solver, puzzle conditions for each level, four-step hints, knot and growth ring calculations, variants |
| [docs/04_UI_UX_AND_DESIGN_SYSTEM.md](docs/04_UI_UX_AND_DESIGN_SYSTEM.md) | Screens, responsive layout, design tokens for eight themes, input and shortcuts, accessibility |
| [docs/05_AUDIO_AND_MOTION_SPEC.md](docs/05_AUDIO_AND_MOTION_SPEC.md) | Physics-based animation timelines and procedural sound with the `Web Audio API` |
| [docs/06_DATA_AND_STORAGE.md](docs/06_DATA_AND_STORAGE.md) | `IndexedDB` structure, autosave and failure handling, stats and achievement rules, JSON backup integrity |
| [docs/07_IMPLEMENTATION_ROADMAP.md](docs/07_IMPLEMENTATION_ROADMAP.md) | Work for each stage from `P0` to `P8` and completion criteria (`G0` to `G8`) |
| [docs/08_QA_AND_TEST_PLAN.md](docs/08_QA_AND_TEST_PLAN.md) | Test plan and log for `Vitest`, `Playwright`, `axe`, high-DPI screens and the native Tauri build |
| [docs/09_DESIGN_REVIEW.md](docs/09_DESIGN_REVIEW.md) | Results of testing the design assumptions, decisions that changed and why, what is left to check |
| [docs/10_GOOGLE_LOGIN_SETUP.md](docs/10_GOOGLE_LOGIN_SETUP.md) | The one-time Google registration for whoever builds the game |
| [docs/11_FIT_PUZZLE_DESIGN.md](docs/11_FIT_PUZZLE_DESIGN.md) | The design of `For You`, which picks a puzzle to suit your records |
| [docs/12_PUBLIC_RELEASE_PLAN.md](docs/12_PUBLIC_RELEASE_PLAN.md) | Plans for the public release, automatic updates and four languages, plus the release steps |

---

## Tech stack

| Area | Technology | Role |
| :--- | :--- | :--- |
| **Languages** | `TypeScript 5.x` (Frontend/Core) · `Rust` (Host) | Type-safe puzzle core and native Tauri host |
| **UI / State** | `React 19` + `Vite` + `Zustand` | Responsive declarative board UI, with state split by domain |
| **Styles / Motion** | CSS variables + plain CSS, Web Animations | Eight themes built out from the mockup's tokens, and spring physics |
| **Desktop** | `Tauri 2` (`window-state`, `updater`) | Small Windows `.exe` packaging, restoring the window's size and position, automatic updates |
| **Storage** | `IndexedDB` | The same storage code on the web and Windows |
| **Sound** | `Web Audio API` | Sound effects generated in real time, with no audio files |
| **Automated testing** | `Vitest` + `Playwright` + `@axe-core/playwright` | Engine unit tests, end-to-end interaction, accessibility and responsive layout tests |

## Licenses

The source code is released under the [MIT License](LICENSE). Fonts and third-party software keep their own licenses.

Licenses for the fonts and software in the game are in [src/licenses.txt](src/licenses.txt), and you can also read them in Settings. After adding or updating a library, run `node scripts/notices.ts` to rebuild the file.

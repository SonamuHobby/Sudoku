# Sonamu Sudoku（소나무 스도쿠）

[한국어](README.md) | [English](README.en.md) | **简体中文** | [日本語](README.ja.md)

> **一格一格地想，一局一局地成长。**

一款可以离线玩的数独游戏，支持 Windows 11 和网页，提供韩语、英语、简体中文和日语四种语言。它看重的是靠自己突破卡点的乐趣：每一局的解法都会化作独一无二的年轮，让属于你的树慢慢长大。

用浏览器打开 [docs/design/screens.html](docs/design/screens.html) 可以查看界面设计稿。设计是如何验证的，见[设计验证记录](docs/09_DESIGN_REVIEW.md)。

**计划中的功能（P0～P8）已全部实现。** 哪些内容验证过、怎么验证的、还有哪些没验证，见[测试执行记录](docs/08_QA_AND_TEST_PLAN.md)。

- **新的一局**：经典、对角线、杀手三种玩法，各有五档难度，题目即时生成。开局前会告诉你这一局有几个“木节”，也就是容易卡住的地方。在经典玩法中选择`推荐`，会根据你以往的记录挑选合适的题目。
- **挑战**：每日挑战每天两局，每周挑战是一局专家难度，每月挑战是一局大师难度。错过的挑战可以在日历里补做。
- **林间小路**：通过学习和关卡，逐一掌握 11 种技巧。
- **快捷输入**：右键点击格子，数字盘就在原处弹出。还支持锁定数字、拖动记笔记和键盘快捷键。
- **提示与魔法棒**：提示分四步帮你：看哪里、依据、自己试、应用。魔法棒（`F`）直接显示下一步，再按一次就会填入。
- **称号**：每完成一局都能收集松果，从种子到千年松，一共成长 12 级。距离下一个称号还差多少，在主页和对局界面都能看到。
- **填错的数字**：每局可以选择`自己检查`或`立即指出`。选择立即指出时，每错一次，得到的松果就会减少。
- **四种语言**：首次启动时跟随设备语言，之后可以在设置中选择 한국어、English、简体中文或日本語。切换语言不影响记录和称号。
- **8 款主题**：松绿、纸张、晴空、晚霞、大海、樱花、夜色、高对比度。
- **记录**：完成的每一局都会成为一圈年轮，解题过程可以随时回放。记录保存在本机。
- **Google 登录**：在 Windows 版的主页登录后，统计、称号和没做完的题目会保存到你的 Google 账号，换一台电脑也能接着玩。如果你自己构建应用，需要事先[在 Google 注册一次](docs/10_GOOGLE_LOGIN_SETUP.md)才能启用这项功能。也可以用备份文件手动迁移。
- **自动更新**：Windows 版会在后台下载新版本，并且只在主页提醒。你可以立即更新，也可以等退出游戏时让它静默安装。不需要的话，可以在设置中关闭。

## 运行

需要 Node 24 和 pnpm 10。

```powershell
pnpm install
```

```powershell
pnpm dev
```

要构建 Windows 可执行文件，请先安装 Rust stable 和 Visual Studio C++ 生成工具。构建结果是 `src-tauri/target/release/sonamu-sudoku.exe`，安装程序位于同一目录下的 `bundle/nsis`。

```powershell
pnpm tauri build
```

版本号的格式是 `1.0.<提交序号>`。前两位在 `package.json` 中设定，最后一位在构建时取当前的提交总数。请先提交再构建，这样版本号才与内容一致。

手动更新时不必卸载旧版，直接运行新的安装程序即可。如果已装有旧版本，安装程序会直接覆盖并启动游戏，不再询问；只有游戏正在运行时，才会问你是否可以关闭。

### 修改界面文字

界面上的所有文字都在 `src/locales` 中，每种语言一个 JSON。不懂代码也没关系，只改引号里的句子就行。如果 `pnpm dev` 正在运行，保存后界面会立即更新。

| 文件 | 语言 |
| :--- | :--- |
| [ko.json](src/locales/ko.json) | 한국어（基准） |
| [en.json](src/locales/en.json) | English |
| [zh-CN.json](src/locales/zh-CN.json) | 简体中文 |
| [ja.json](src/locales/ja.json) | 日本語 |

- `{days}` 是游戏填入数值的位置。不要删除或改名，但可以在句子里移动。
- `{digit:을/를}` 会根据韩语收音选择正确的助词，`{count:한}판` 会按韩语习惯计数，例如 `한 판`、`열 판`、`11판`。这两种写法只用于韩语。
- `{ "one": …, "other": … }` 用于单数和复数句子不同的情况，只用于英语。

改完后运行 `pnpm exec vitest run tests/unit/locales.test.ts`，它会指出漏译的条目和误删的占位符。安装界面的文字单独放在 `src-tauri/nsis` 中。

### 发布

```powershell
pnpm release
```

这条命令会运行全部检查，并把签名后的安装程序和更新信息放进 `site`。上传需要自己动手。签名密钥和详细步骤见[公开发布计划](docs/12_PUBLIC_RELEASE_PLAN.md)第 3 章。

### 检查

检查命令有 `pnpm typecheck`、`pnpm test:unit`、`pnpm build` 和 `pnpm test:e2e`。第一次运行浏览器测试前，需要先执行 `pnpm exec playwright install chromium`。

## 开发顺序

1. **初次可玩（P0～P2）**：用键盘和鼠标解完一局经典数独，中断后可以从原处继续。
2. **完善经典玩法（P3～P5）**：五档难度出题、四步提示、主题、音效与年轮完成画面、每日/每周/每月挑战与记录、称号、Windows 可执行文件和网页离线支持。
3. **扩展（P6～P8）**：林间小路与成长分析、导入题目与备份、对角线和杀手数独。

## 核心设计

- 每道题都会分别验证两点：是否只有唯一解，以及能否只用允许的逻辑技巧解完。难度取决于解题所需的最难技巧，同时也会考虑已知数的数量和卡点的位置。
- 开局前会告诉你有几个木节，也就是容易卡住的地方；完成后会显示你在哪里停留最久、用什么技巧解开。每局会留下年轮和三枚印章，收集到的松果会让称号不断成长。
- 玩家的笔记和引擎计算的候选数彼此独立。提示按“指出区域 → 寻找依据 → 讲解并自己尝试 → 由你确认后应用”的顺序进行，不用提示完成的记录单独统计。
- 经典对局和每日挑战分开保存。复盘时，你自己的操作记录与引擎的推荐解法也分开显示。
- 在 8 款主题中，选中、冲突和笔记都不只靠颜色区分。无论屏幕缩放比例是多少，线条都会对齐物理像素。

---

## 设计文档（`/docs`）

第一次参与开发时，请先阅读[入门说明](docs/00_START_HERE.md)和[各阶段完成标准](docs/07_IMPLEMENTATION_ROADMAP.md)。以下文档目前只有韩语版。

| 文档 | 主要内容 |
| :--- | :--- |
| [docs/00_START_HERE.md](docs/00_START_HERE.md) | 整体推进方式、文档索引、核心开发原则、环境要求 |
| [docs/01_PRODUCT_SPEC.md](docs/01_PRODUCT_SPEC.md) | 产品目标、用户场景、功能需求（`FR-*`）、不做的内容 |
| [docs/02_ARCHITECTURE.md](docs/02_ARCHITECTURE.md) | React · Web Worker · IndexedDB · Tauri 2 分层架构与状态机 |
| [docs/03_PUZZLE_ENGINE_AND_HINTS.md](docs/03_PUZZLE_ENGINE_AND_HINTS.md) | 9 位位掩码求解器、各难度出题条件、四步提示、木节与年轮的计算、变体玩法 |
| [docs/04_UI_UX_AND_DESIGN_SYSTEM.md](docs/04_UI_UX_AND_DESIGN_SYSTEM.md) | 界面结构、响应式布局、8 款主题的设计令牌、输入与快捷键体系、无障碍规范 |
| [docs/05_AUDIO_AND_MOTION_SPEC.md](docs/05_AUDIO_AND_MOTION_SPEC.md) | 物理动画时间线与 `Web Audio API` 程序化音效规格 |
| [docs/06_DATA_AND_STORAGE.md](docs/06_DATA_AND_STORAGE.md) | `IndexedDB` 结构、自动保存与失败处理、统计与成就判定、JSON 备份完整性 |
| [docs/07_IMPLEMENTATION_ROADMAP.md](docs/07_IMPLEMENTATION_ROADMAP.md) | `P0`～`P8` 各阶段任务与完成标准（`G0`～`G8`） |
| [docs/08_QA_AND_TEST_PLAN.md](docs/08_QA_AND_TEST_PLAN.md) | `Vitest` · `Playwright` · `axe` · 高 DPI · Tauri 原生构建的验证计划与执行记录 |
| [docs/09_DESIGN_REVIEW.md](docs/09_DESIGN_REVIEW.md) | 设计假设的实验结果、变更的决定及原因、尚待确认的事项 |
| [docs/10_GOOGLE_LOGIN_SETUP.md](docs/10_GOOGLE_LOGIN_SETUP.md) | 构建游戏的一方需要做一次的 Google 注册 |
| [docs/11_FIT_PUZZLE_DESIGN.md](docs/11_FIT_PUZZLE_DESIGN.md) | 根据记录挑选题目的`推荐`功能设计 |
| [docs/12_PUBLIC_RELEASE_PLAN.md](docs/12_PUBLIC_RELEASE_PLAN.md) | 公开发布、自动更新、四种语言的计划与发布流程 |

---

## 技术栈

| 领域 | 采用技术 | 作用 |
| :--- | :--- | :--- |
| **语言** | `TypeScript 5.x`（Frontend/Core）· `Rust`（Host） | 类型安全的数独核心与 Tauri 原生宿主 |
| **UI / 状态** | `React 19` + `Vite` + `Zustand` | 响应迅速的声明式棋盘界面，按领域拆分状态 |
| **样式 / 动效** | CSS 变量 + 普通 CSS、Web Animations | 由设计稿的令牌扩展出的 8 款主题，以及弹簧物理动效 |
| **桌面端** | `Tauri 2`（`window-state`、`updater`） | 小体积 Windows `.exe` 打包、恢复窗口状态、自动更新 |
| **数据存储** | `IndexedDB` | 网页版和 Windows 版共用同一套存储代码 |
| **声音** | `Web Audio API` | 不用音频素材，实时程序化合成音效 |
| **自动化验证** | `Vitest` + `Playwright` + `@axe-core/playwright` | 引擎单元测试、E2E 交互测试、无障碍与响应式测试 |

## 许可

源代码以 [MIT 许可证](LICENSE)发布。字体和第三方软件遵循各自的许可。

游戏所用字体和软件的许可内容见 [src/licenses.txt](src/licenses.txt)，也可以在游戏的设置中查看。添加或更新库之后，请运行 `node scripts/notices.ts` 重新生成。

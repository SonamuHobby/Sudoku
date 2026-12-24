# Sonamu Sudoku (소나무 스도쿠)

**한국어** | [English](README.en.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md)

> **한 칸씩 생각하고, 한 판씩 성장합니다.**

Windows 11과 웹에서 오프라인으로 즐기는 스도쿠입니다. 한국어, 영어, 중국어 간체, 일본어로 할 수 있습니다. 막히는 구간을 스스로 넘는 재미에 집중했고, 한 판의 풀이가 고유한 나이테로 남아 내 나무가 자랍니다.

화면 시안은 [docs/design/screens.html](docs/design/screens.html)을 브라우저로 열어 볼 수 있습니다. 설계를 어떻게 검증했는지는 [설계 검증 기록](docs/09_DESIGN_REVIEW.md)에 있습니다.

**설계한 기능(P0~P8)을 모두 구현했습니다.** 무엇을 어떻게 확인했고 무엇을 아직 확인하지 못했는지는 [실행 기록](docs/08_QA_AND_TEST_PLAN.md)에 있습니다.

- **새 판** — 클래식, 대각선, 킬러를 다섯 난이도로 즉석에서 만듭니다. 시작하기 전에 막히는 구간인 옹이가 몇 개인지 알려 줍니다. 클래식에서 `맞춤`을 고르면 지금까지 푼 기록에 맞는 판이 나옵니다.
- **도전** — 오늘의 도전은 날마다 두 판, 주간 도전은 전문가 한 판, 월간 도전은 마스터 한 판입니다. 달력에서 지난 도전도 풀 수 있습니다.
- **숲길** — 기법 11개를 배우기와 관문으로 익히는 길입니다.
- **빠른 입력** — 칸을 오른쪽 클릭하면 그 자리에서 숫자판이 열립니다. 숫자 고정, 드래그 메모, 키보드 단축키도 있습니다.
- **힌트와 마법봉** — 힌트는 볼 곳, 근거, 직접 도전, 적용의 네 단계로 돕습니다. 마법봉(`F`)은 다음 한 수를 바로 보여 주고 한 번 더 누르면 놓습니다.
- **칭호** — 완주하면 솔방울이 모이고 씨앗에서 천년송까지 12단계로 자랍니다. 다음 칭호까지 남은 양이 홈과 플레이 화면에 보입니다.
- **틀린 숫자** — 판마다 `스스로 찾기`와 `바로 알려 주기` 중에서 고릅니다. 바로 알려 주는 판은 실수할 때마다 솔방울이 줄어듭니다.
- **네 언어** — 처음에는 기기의 언어로 켜지고, 설정에서 한국어, English, 简体中文, 日本語 가운데 고릅니다. 바꿔도 기록과 칭호는 그대로입니다.
- **테마 8종** — 솔, 종이, 맑음, 노을, 바다, 벚꽃, 밤, 고대비.
- **기록** — 완주한 판은 나이테가 되고, 풀이를 다시 볼 수 있습니다. 기록은 이 기기에 저장됩니다.
- **구글 로그인** — Windows 앱의 첫 화면에서 로그인하면 통계와 칭호, 풀던 판이 구글 계정에 저장되어 어느 PC에서나 이어집니다. 이 기능을 켜려면 앱을 만들기 전에 [구글에 한 번 등록](docs/10_GOOGLE_LOGIN_SETUP.md)해야 합니다. 백업 파일로 직접 옮길 수도 있습니다.
- **자동 업데이트** — Windows 앱은 새 버전을 뒤에서 받아 두고 첫 화면에서만 알립니다. 바로 업데이트하거나, 게임을 끌 때 조용히 설치되게 둘 수 있습니다. 설정에서 끌 수 있습니다.

## 실행

Node 24와 pnpm 10이 필요합니다.

```powershell
pnpm install
```

```powershell
pnpm dev
```

Windows 실행 파일은 Rust stable과 Visual Studio C++ 빌드 도구를 갖춘 뒤 만듭니다. 결과는 `src-tauri/target/release/sonamu-sudoku.exe`이고, 설치 파일은 그 아래 `bundle/nsis`에 생깁니다.

```powershell
pnpm tauri build
```

버전은 `1.0.<커밋 순번>`입니다. 앞의 두 자리는 `package.json`에서 정하고, 마지막 번호는 빌드할 때 지금까지의 커밋 수로 넣습니다. 커밋한 뒤에 만들어야 번호와 내용이 맞습니다.

직접 업데이트할 때는 지울 필요 없이 새 설치 파일을 실행하면 됩니다. 이전 버전이 있으면 묻지 않고 덮어쓴 뒤 게임을 켭니다. 게임이 켜져 있으면 닫아도 되는지만 묻습니다.

### 문구 고치기

화면에 나오는 문구는 모두 `src/locales`에 언어별 JSON으로 있습니다. 코드를 몰라도 따옴표 안의 문장만 고치면 되고, `pnpm dev`를 켜 두었으면 저장하는 대로 화면에 나옵니다.

| 파일 | 언어 |
| :--- | :--- |
| [ko.json](src/locales/ko.json) | 한국어(기준) |
| [en.json](src/locales/en.json) | English |
| [zh-CN.json](src/locales/zh-CN.json) | 简体中文 |
| [ja.json](src/locales/ja.json) | 日本語 |

- `{days}`는 게임이 값을 넣는 자리입니다. 지우거나 이름을 바꾸지 않고, 문장 안에서 옮기는 것은 괜찮습니다.
- `{digit:을/를}`은 받침에 맞는 조사를 붙이고, `{count:한}판`은 `한 판`, `열 판`, `11판`처럼 셉니다. 한국어에서만 씁니다.
- `{ "one": …, "other": … }`는 하나와 여럿이 다른 문장입니다. 영어에서만 씁니다.

고친 뒤 `pnpm exec vitest run tests/unit/locales.test.ts`를 돌리면 빠진 번역과 잘못 지운 자리를 알려 줍니다. 설치 화면의 문구는 `src-tauri/nsis`에 따로 있습니다.

### 배포하기

```powershell
pnpm release
```

검사를 모두 돌리고 서명한 설치 파일과 업데이트 정보를 `site`에 놓습니다. 올리는 것은 직접 합니다. 서명 키와 자세한 절차는 [공개 계획](docs/12_PUBLIC_RELEASE_PLAN.md) 3장에 있습니다.

### 검사하기

검사는 `pnpm typecheck`, `pnpm test:unit`, `pnpm build`, `pnpm test:e2e`로 합니다. 브라우저 검사를 처음 돌릴 때는 `pnpm exec playwright install chromium`이 필요합니다.

## 개발 순서

1. **첫 플레이(P0~P2)** — 클래식 한 판을 키보드와 마우스로 풀고, 중단한 자리에서 이어갑니다.
2. **클래식 완성(P3~P5)** — 5단계 출제, 4단계 코칭, 테마·음향·나이테 완주 화면, 오늘·주간·월간 도전과 기록, 칭호, Windows 실행 파일과 웹 오프라인.
3. **확장(P6~P8)** — 숲길과 성장 분석, 외부 문제·백업, 대각선·킬러 스도쿠.

## 핵심 설계

- 모든 출제 문제는 유일해와 허용된 논리 기법만으로 완주 가능한지 각각 검증합니다. 난이도는 풀이에 필요한 가장 어려운 기법으로 정하고, 단서 수와 막히는 구간의 위치까지 조건으로 봅니다.
- 막히는 구간인 옹이를 미리 알려 주고, 완주하면 어디에서 오래 머물렀고 무엇으로 풀었는지 보여 줍니다. 나이테와 세 도장으로 남기고, 모은 솔방울로 칭호가 자랍니다.
- 사용자 메모와 엔진 후보를 분리합니다. 구역 안내 → 근거 찾기 → 설명과 직접 도전 → 명시적 적용 순으로 코칭하고 무힌트 기록을 따로 집계합니다.
- 클래식과 일일 도전을 따로 저장합니다. 사용자 입력 기록과 엔진의 추천 풀이를 구분해 복기합니다.
- 8종 테마에서 선택·충돌·메모를 색상 외의 단서로도 구별합니다. 화면 배율이 달라도 선이 물리 픽셀에 맞게 그려집니다.

---

## 설계 문서 패키지 (`/docs`)

처음 구현할 때는 [시작 안내](docs/00_START_HERE.md)와 [단계별 완료 기준](docs/07_IMPLEMENTATION_ROADMAP.md)을 먼저 읽습니다.

| 문서 | 핵심 내용 |
| :--- | :--- |
| [docs/00_START_HERE.md](docs/00_START_HERE.md) | 전체 진행 방식, 문서 색인, 핵심 개발 원칙, 환경 기준 |
| [docs/01_PRODUCT_SPEC.md](docs/01_PRODUCT_SPEC.md) | 제품 목표, 사용자 시나리오, 기능 요구사항(`FR-*`), 제외 범위 |
| [docs/02_ARCHITECTURE.md](docs/02_ARCHITECTURE.md) | React · Web Worker · IndexedDB · Tauri 2 계층 아키텍처 및 상태 머신 |
| [docs/03_PUZZLE_ENGINE_AND_HINTS.md](docs/03_PUZZLE_ENGINE_AND_HINTS.md) | 9-bit 비트마스크 솔버, 등급별 출제 조건, 4단계 힌트, 옹이·나이테 계산 및 변형 모드 |
| [docs/04_UI_UX_AND_DESIGN_SYSTEM.md](docs/04_UI_UX_AND_DESIGN_SYSTEM.md) | 화면 구성, 반응형 레이아웃, 8종 테마 디자인 토큰, 입력·단축키 체계, 접근성 규격 |
| [docs/05_AUDIO_AND_MOTION_SPEC.md](docs/05_AUDIO_AND_MOTION_SPEC.md) | 물리 애니메이션 타임라인 및 `Web Audio API` 프로시저럴 음향 명세 |
| [docs/06_DATA_AND_STORAGE.md](docs/06_DATA_AND_STORAGE.md) | `IndexedDB` 구조, 자동 저장과 실패 처리, 통계·업적 판정, JSON 백업 무결성 |
| [docs/07_IMPLEMENTATION_ROADMAP.md](docs/07_IMPLEMENTATION_ROADMAP.md) | `P0`~`P8` 단계별 작업과 완료 기준(`G0`~`G8`) |
| [docs/08_QA_AND_TEST_PLAN.md](docs/08_QA_AND_TEST_PLAN.md) | `Vitest` · `Playwright` · `axe` · 고DPI · Tauri 네이티브 빌드 검증 계획과 실행 기록 |
| [docs/09_DESIGN_REVIEW.md](docs/09_DESIGN_REVIEW.md) | 설계 가정의 실험 결과, 달라진 결정과 이유, 남은 확인 항목 |
| [docs/10_GOOGLE_LOGIN_SETUP.md](docs/10_GOOGLE_LOGIN_SETUP.md) | 게임을 만드는 쪽이 한 번 하는 구글 등록 |
| [docs/11_FIT_PUZZLE_DESIGN.md](docs/11_FIT_PUZZLE_DESIGN.md) | 기록에 맞는 판을 고르는 `맞춤`의 설계 |
| [docs/12_PUBLIC_RELEASE_PLAN.md](docs/12_PUBLIC_RELEASE_PLAN.md) | 공개, 자동 업데이트, 네 언어의 계획과 배포 절차 |

---

## 기술 스택

| 영역 | 채택 기술 | 역할 |
| :--- | :--- | :--- |
| **언어** | `TypeScript 5.x` (Frontend/Core) · `Rust` (Host) | 타입 안전 퍼즐 코어 및 Tauri 네이티브 호스트 |
| **UI / 상태** | `React 19` + `Vite` + `Zustand` | 고응답성 선언형 보드 UI 및 도메인별 상태 분리 |
| **스타일 / 모션** | CSS 변수 + 일반 CSS, Web Animations | 시안의 토큰에서 넓힌 8종 테마 및 스프링 물리 연출 |
| **데스크톱** | `Tauri 2` (`window-state`, `updater`) | 저용량 Windows `.exe` 패키징, 창 상태 복원, 자동 업데이트 |
| **데이터 저장** | `IndexedDB` | 웹과 Windows가 같은 저장 코드 사용 |
| **사운드** | `Web Audio API` | 무에셋 실시간 프로시저럴 효과음 합성 |
| **자동화 검증** | `Vitest` + `Playwright` + `@axe-core/playwright` | 엔진 단위 검증, E2E 상호작용, 접근성 및 반응형 테스트 |

## 라이선스

소스는 [MIT 라이선스](LICENSE)로 공개합니다. 글꼴과 다른 사람이 만든 소프트웨어는 각자의 라이선스를 따릅니다.

게임에 든 글꼴과 소프트웨어의 라이선스는 [src/licenses.txt](src/licenses.txt)에 있고, 게임의 설정에서도 볼 수 있습니다. 라이브러리를 더하거나 올린 뒤에는 `node scripts/notices.ts`로 다시 만듭니다.

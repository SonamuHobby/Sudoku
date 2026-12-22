# 00. 개발 실행 안내서 (Start Here)

> **문서 버전**: 1.0 · **기준일**: 2026-12-23 · **대상 환경**: Windows 11 데스크톱 (`Tauri 2`) 및 모던 웹 브라우저 · **언어**: 한국어

---

## 1. 문서 패키지의 목적과 사용 방법

`docs/` 디렉터리의 문서들은 **Sonamu Sudoku (소나무 스도쿠)**를 설계부터 테스트·패키징까지 흔들림 없이 완성하기 위한 **실행 설계 기준서(Single Source of Truth)**입니다.

1. 구현을 시작하기 전 본 문서(`00`)와 제품 명세(`01`), 시스템 아키텍처(`02`)를 먼저 확인합니다.
2. 실제 코드 작성은 [07_IMPLEMENTATION_ROADMAP.md](07_IMPLEMENTATION_ROADMAP.md)에 정의된 **`P0` ~ `P6` 단계 순서**를 따르며, 각 단계는 GitHub Issue 생성 → 작업 브랜치 분기 → 자동·수동 테스트 통과(`G0`~`G6` 게이트) → 커밋·푸시 및 이슈 종료로 완결합니다.
3. 코드 구현 중 설계 문서와 충돌하거나 미확정 선택지가 발견되면 임의로 우회하지 않고 변경 사유를 이슈 및 문서에 명확히 기록합니다.

---

## 2. 문서 색인 (읽는 순서)

| 파일 | 핵심 주제 | 연결 단계 |
| :--- | :--- | :--- |
| [00_START_HERE.md](00_START_HERE.md) | 프로젝트 정의, 7대 개발 원칙, 환경 및 워크플로 기준 | 전 단계 공통 |
| [01_PRODUCT_SPEC.md](01_PRODUCT_SPEC.md) | 사용자 시나리오, 기능 요구사항 ID(`FR-*`), 우선순위, 제외 범위 | 전 단계 기준 |
| [02_ARCHITECTURE.md](02_ARCHITECTURE.md) | 계층 구조, 디렉터리 설계, 세션 상태 머신, Worker·Storage 경계 | `P0`, `P1`, `P3` |
| [03_PUZZLE_ENGINE_AND_HINTS.md](03_PUZZLE_ENGINE_AND_HINTS.md) | 9-bit 비트마스크 솔버, 유일해 생성기, 난이도 채점, 4단계 코칭 힌트, 변형 규칙 | `P1`, `P5` |
| [04_UI_UX_AND_DESIGN_SYSTEM.md](04_UI_UX_AND_DESIGN_SYSTEM.md) | 반응형 레이아웃, 정수 `px` 보드, 4종 테마 토큰, 입력·단축키, 색약·ARIA 접근성 | `P2`, `P4` |
| [05_AUDIO_AND_MOTION_SPEC.md](05_AUDIO_AND_MOTION_SPEC.md) | `Motion` 스프링 물리 애니메이션 및 `Web Audio API` 프로시저럴 음향 합성 | `P2` |
| [06_DATA_AND_STORAGE.md](06_DATA_AND_STORAGE.md) | `SQLite` / `IndexedDB` 스키마, 자동 저장·복원, 프리페치 풀, JSON 백업 | `P3`, `P4` |
| [07_IMPLEMENTATION_ROADMAP.md](07_IMPLEMENTATION_ROADMAP.md) | `P0`~`P6` 단계별 구현 범위, 산출물, 완료 승인 게이트(`G0`~`G6`) | 실행 로드맵 |
| [08_QA_AND_TEST_PLAN.md](08_QA_AND_TEST_PLAN.md) | `Vitest` 단위 검증, `Playwright` E2E·접근성·고DPI 시나리오, 릴리스 체크리스트 | 전 단계 QA / `P6` |

---

## 3. 제품 한 문장 정의

**Sonamu Sudoku**는 추측 없이 논리만으로 풀리는 정밀 검증 퍼즐 위에, 종이 인쇄물 수준의 단정한 가독성·감각적인 물리 애니메이션과 사운드·4단계 사고력 코칭 힌트를 결합한 Windows 데스크톱 중심 프리미엄 스도쿠 게임입니다.

---

## 4. 7대 핵심 개발 원칙

1. **추측(Guessing) 제로 & 유일해 100% 보장**
   - 앱이 제공하거나 생성하는 모든 퍼즐은 `ExactSolver` 기준 해가 정확히 1개여야 하며, 해당 난이도에 허용된 `LogicalSolver` 인간 풀이 기법만으로 끝까지 풀려야 합니다.
2. **힌트의 '논리 코칭'과 '정답 공개' 철저 분리**
   - 힌트는 1단계(주목 단위) → 2단계(관련 셀·후보 포커스) → 3단계(기법 원리 해설, 정답 미노출) → 4단계(직접 적용/정답 공개)로 엄격히 분리합니다. 1~3단계까지만 참고하고 스스로 푼 경우와 4단계 직접 공개를 사용한 경우를 통계에서 구분하고, 무힌트 완주(`No-Hint Clear`) 기록을 별도 관리합니다.
3. **데이터 중심 색채 절제(Color Budget)와 비색상 접근성**
   - 배경과 주변 크롬(툴바·패널)은 차분하게 물러나고, 색상은 오직 **선택 셀·입력 숫자·충돌 경고·논리 힌트 연결선**에만 절제하여 사용합니다. 색각 이상 사용자도 모든 상태를 즉시 구분할 수 있도록 굵기, 테두리 패턴, 아이콘(`!`, 점선 링, 취소선)을 색상과 반드시 병행합니다.
4. **메인 UI 스레드 0ms 블로킹**
   - 퍼즐 생성, 유일해 검증, 난이도 시뮬레이션은 모두 **Web Worker**에서 비동기로 수행하고 난이도별 프리페치 풀(Pre-generated Buffer)을 유지하여, 사용자가 '새 게임'을 누르는 즉시 `0ms` 대기 없이 보드가 열려야 합니다.
5. **Dual Persistence (네이티브 영속성 + 웹 고속 검증)**
   - 저장소 계층을 `ISudokuRepository` 인터페이스로 추상화하여 Tauri 데스크톱 실행 시에는 로컬 **SQLite**에 안전하게 영구 저장하고, 일반 브라우저 개발 서버 및 Playwright 테스트 환경에서는 **IndexedDB**로 동일하게 동작해야 합니다.
6. **Windows 11 고해상도·다중 DPI 무결성**
   - FHD(`1920×1080 @ 100%`)와 UHD(`3840×2160 @ 150%`) 모니터 간 창 이동 및 크기 조절 시, 격자선 두께(`1px` 셀 경계 vs `2px` 3×3 박스 경계)가 뭉개지거나 숫자가 잘리지 않도록 정수 픽셀 기반 보드 크기 계산을 적용합니다.
7. **이슈 기반 원자적 개발 및 실측 검증**
   - 모든 작업은 GitHub Issue 생성 후 분기 브랜치에서 진행하며, `pnpm test:unit`, `pnpm test:e2e`, `cargo check` 등 자동화 검증을 통과한 뒤에만 병합하고 이슈를 종료합니다.

---

## 5. 프로젝트 기본 환경 정보

```text
제품명             Sonamu Sudoku (소나무 스도쿠)
원격 저장소        https://github.com/SonamuHobby/Sudoku (Private)
로컬 워크스페이스  D:\MyCode\myhobby\Sudoku
앱 식별자          com.sonamuhobby.sudoku
프론트엔드         React 19, TypeScript 5.x, Vite, Tailwind CSS v4, Motion, Zustand
데스크톱 호스트    Tauri 2 (Rust 1.98+, WebView2, tauri-plugin-sql, tauri-plugin-window-state)
패키지 매니저      pnpm 10.x (Node.js 24 LTS 이상)
테스트 도구        Vitest (단위/통합), Playwright + @axe-core/playwright (E2E/접근성)
대상 OS / 화면     Windows 11 (FHD 100% · UHD 150% 검증 필수) 및 최신 Chromium/Edge 웹
```

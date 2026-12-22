# 07. 단계별 구현 로드맵 및 작업 계약 (Implementation Roadmap)

> **실행 규칙**: 모든 단계(`P0` ~ `P6`)는 순서대로 진행하며, 매 단계 시작 전 반드시 **GitHub Issue 생성(What / Why / How / 영향 범위 / 테스트 방법 + 체크리스트)** 및 **기능 브랜치 분기**를 선행합니다. 승인 게이트(`G0` ~ `G6`)를 모두 통과하기 전에는 이슈를 닫거나 다음 단계로 넘어가지 않습니다.

---

## 단계별 전체 흐름 요약

```mermaid
flowchart LR
    P0["P0: 스캐폴딩 & Tauri 2 기반"] --> P1["P1: 코어 엔진 & 4단계 힌트"]
    P1 --> P2["P2: 보드 UI · 4종 테마 · 모션/사운드"]
    P2 --> P3["P3: Dual 저장소 · 일일 도전 · 통계"]
    P3 --> P4["P4: 외부 문제 스튜디오 · 도감 · 백업"]
    P4 --> P5["P5: 변형 모드 (대각선 · 킬러)"]
    P5 --> P6["P6: 고DPI · 접근성 · Windows 릴리스"]
```

---

## P0. 프로젝트 스캐폴딩 및 Tauri 2 · 테스트 파이프라인 구축

- **연결 요구사항**: 아키텍처 기반 (`00`, `02`)
- **세부 작업**:
  1. `pnpm` 기반 `Vite + React 19 + TypeScript (strict)` 프론트엔드 초기화 및 `Tailwind CSS v4`, `Motion`, `Zustand` 구성.
  2. `src-tauri/` Tauri 2(Rust) 프로젝트 초기화, 앱 식별자(`com.sonamuhobby.sudoku`), 기본 창 규격(`1280×860`, 최소 `420×680`), `tauri-plugin-sql`(SQLite), `tauri-plugin-window-state` 연결.
  3. `Vitest` 단위 테스트 및 `Playwright` + `@axe-core/playwright` E2E 테스트 러너 구성.
  4. 기본 레이아웃 셸 및 헬스체크 화면 렌더링 확인.
- **완료 승인 게이트 (`G0`)**:
  - [ ] `pnpm typecheck` (`tsc --noEmit`) 오류 0건
  - [ ] `pnpm test:unit` 샘플 테스트 통과
  - [ ] `cargo check --manifest-path src-tauri/Cargo.toml` 컴파일 성공 및 `pnpm tauri dev` 네이티브 창 기동 확인

---

## P1. 순수 TS 퍼즐 코어 엔진 · 난이도 채점기 · 4단계 힌트 · Web Worker

- **연결 요구사항**: `FR-CORE-01~06`, `FR-HINT-01~02`
- **세부 작업**:
  1. `bitmask.ts`, `topology.ts`, `prng.ts` (`xmur3` + `mulberry32`) 구현.
  2. `exactSolver.ts` (MRV 백트래킹 + `countSolutions(grid, 2)` 유일해 검증기) 구현.
  3. `techniques/` 5개 등급 15종 인간 풀이 기법 모듈 및 `logicalSolver.ts` 난이도 평가기 구현.
  4. `hintBuilder.ts` (오기입 선행 감지 + 1~3단계 정답 은닉 코칭 및 4단계 적용 페이로드 분리) 구현.
  5. `generator.ts` (180° 회전 대칭 구멍 뚫기, 목표 난이도 정제, 날짜 시드 일일 퍼즐 생성) 및 `sudoku.worker.ts` 백그라운드 프리페치 컨트롤러 구현.
- **완료 승인 게이트 (`G1`)**:
  - [ ] 0해 / 1해 / 다중해 테스트 보드에 대해 `ExactSolver` 100% 정확 판별
  - [ ] 초급~마스터 5단계 표준 픽스처 보드에서 기대 기법 검출 및 1~3단계 페이로드 내 정답 미노출 단위 테스트 통과
  - [ ] 동일 날짜 시드 100회 반복 호출 시 100% 동일 보드 생성 확인
  - [ ] 초급~전문가 퍼즐 각 10개 생성 시 전수 유일해(`countSolutions === 1`) 및 논리 완주(`solved === true`) 통과

---

## P2. 프리미엄 보드 UI · 4종 감성 테마 · 양방향 조작 · 모션 및 사운드

- **연결 요구사항**: `FR-PLAY-01~07`, `FR-HINT-01`, `FR-UI-01~05`, `FR-AUDIO-01~02`
- **세부 작업**:
  1. `tokens.css` 4종 감성 테마(`Editorial Paper`, `Minimal Clean`, `Starry Midnight`, `Pine Ink`) 및 `computeBoardPx` 정수 픽셀 반응형 레이아웃(`GameWorkspace`) 구현.
  2. `SudokuBoard`, `SudokuCell`, `CandidateGrid`(3×3 고정 메모), `HintOverlaySvg`(유닛 강조·원인 셀 이중 링·소거 후보 취소선) 구현.
  3. `useGameStore` (`Cell-First` / `Digit-First`, 키보드 단축키, 자동 메모 소거, 가역적 `BoardDelta` Undo/Redo, 포커스 이탈 자동 일시정지) 구현.
  4. `HintCoachPanel` 4단계 인터랙션 및 비색상 접근성 배지(`!`, `✓`, ARIA 한국어 셀 라벨) 적용.
  5. `Motion` 스프링 착지·유닛 완성 순차 물결(`Unit Ripple`) 연출 및 `Web Audio API` 무에셋 `ProceduralSoundEngine` 연동.
- **완료 승인 게이트 (`G2`)**:
  - [ ] 마우스 전용 및 키보드 전용으로 각각 퍼즐 시작~올클리어까지 막힘 없이 플레이 가능
  - [ ] 자동 메모 소거 후 `Ctrl+Z` 실행 시 주변 피어 셀의 기존 메모가 100% 원상 복원됨
  - [ ] 4종 테마 실시간 전환 시 상태 유실 0건 및 명도 대비·비색상 경고 표시 정상 동작
  - [ ] `Playwright` + `axe` 접근성 검사에서 심각/중대(`critical`/`serious`) 위반 0건

---

## P3. Dual 영구 저장소 · 오늘의 스도쿠 · 통계 및 업적 시스템

- **연결 요구사항**: `FR-MODE-01~02`, `FR-HINT-03`, `FR-DATA-01~02`
- **세부 작업**:
  1. `ISudokuRepository`, `SqliteRepository` (`@tauri-apps/plugin-sql`), `IndexedDbRepository` 및 자동 마이그레이션 구현.
  2. 셀 입력 단위 직렬 즉시 자동 저장 및 앱 재실행 시 `이어하기` 복원, `puzzle_pool` 영구 캐시 연동.
  3. `DailyCalendarModal` (월간 스탬프 달력, 연속 출석 Streak, 지난 날짜 도전) 구현.
  4. `StatsModal` (난이도별 완주율, 최단/평균 시간, **무힌트 완주 기록 별도 집계**) 및 10종 업적 해금 토스트 알림 구현.
- **완료 승인 게이트 (`G3`)**:
  - [ ] 플레이 도중 새로고침(웹) 및 창 종료 후 재실행(Tauri) 시 입력값·메모·경과 시간·Undo 스택이 그대로 복원됨
  - [ ] 힌트 1단계라도 열람한 게임과 무힌트 완주 게임이 통계 DB에 정확히 분리 집계됨
  - [ ] 웹(`IndexedDB`)과 Tauri 데스크톱(`SQLite`) 양쪽 런타임에서 동일한 저장·조회 테스트 통과

---

## P4. 외부 문제 스튜디오 · 북마크 체크포인트 · 기법 도감 · JSON 백업 (`P2` 고도화)

- **연결 요구사항**: `FR-PLAY-04(북마크)`, `FR-PLAY-08`, `FR-HINT-04`, `FR-MODE-03`, `FR-DATA-03`
- **세부 작업**:
  1. 다중 셀 드래그 선택 일괄 메모 기능 및 추론 분기점 북마크(체크포인트 저장/되돌아가기) 추가.
  2. 외부 81자 문제 붙여넣기·직접 출제 후 유일해 여부와 요구 기법·난이도를 즉시 진단해 주는 **스튜디오 분석기(`Custom Puzzle Studio`)** 구현.
  3. 15종 풀이 기법 원리와 시각 예시를 담은 **인앱 기법 미니 도감** 연동.
  4. 스키마 선검증 및 자동 롤백을 갖춘 **JSON 백업 내보내기 / 가져오기** 구현.
- **완료 승인 게이트 (`G4`)**:
  - [ ] 다중해·무해 외부 문자열 입력 시 정확한 진단 경고 표시, 유효 문제 입력 시 난이도 판정 후 즉시 플레이 가능
  - [ ] 손상된 JSON 가져오기 시도 시 기존 기록이 100% 보존되고 오류 안내가 표시됨

---

## P5. 변형 스도쿠 모드 확장 — 대각선(X) 및 킬러 스도쿠 (`P3` 확장)

- **연결 요구사항**: `FR-MODE-04`
- **세부 작업**:
  1. `X-Sudoku` 대각선 토폴로지 제약, 대각선 시각 가이드 라인, 대각선 전용 생성·힌트 연동.
  2. `Killer Sudoku` 케이지 파티션 생성기, 점선 케이지 + 좌상단 목표 합계 SVG 렌더링, 케이지 합계 조합 도우미(`예: 2칸 합 16 -> {7,9}`) 패널 구현.
- **완료 승인 게이트 (`G5`)**:
  - [ ] 대각선 및 킬러 스도쿠 퍼즐 생성·유일해 검증·힌트·완료 재검증 단위 및 E2E 테스트 통과

---

## P6. Windows 고DPI 실측 · 성능 최적화 · 네이티브 릴리스 패키징

- **연결 요구사항**: 전 항목 최종 통합 및 배포 준비
- **세부 작업**:
  1. Windows 11 FHD(`1920×1080 @ 100%`) 및 UHD(`3840×2160 @ 150%`) 배율에서 격자선 균일도, 창 크기 복원, 최소 창(`420×680`) 반응형 전환 최종 점검.
  2. `pnpm tauri build` Windows Release 실행 파일 및 설치 패키지 빌드 검증.
  3. `.github/workflows/ci.yml` (`typecheck` + `Vitest` + `Playwright` + `cargo check`) 자동 검증 워크플로 정리.
- **완료 승인 게이트 (`G6`)**:
  - [ ] 단위 테스트·E2E 테스트·타입 체크·Rust `cargo clippy` 경고/오류 0건
  - [ ] Windows Release 바이너리 단독 실행 시 초기 구동, 새 퍼즐 즉시 시작, 사운드, SQLite 저장/재실행 복원 정상 확인

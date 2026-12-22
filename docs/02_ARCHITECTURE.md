# 02. 시스템 아키텍처 및 모듈 설계 (System Architecture)

---

## 1. 전체 계층 구조

```mermaid
flowchart TB
    subgraph Host["Tauri 2 Native Host (Windows / Rust)"]
        WinState["tauri-plugin-window-state (창 위치·크기·최대화 복원)"]
        SqlPlugin["tauri-plugin-sql (SQLite 로컬 DB 연결)"]
        FsDialog["파일 다이얼로그 (JSON 백업 내보내기/가져오기 - P2)"]
    end

    subgraph Frontend["WebView2 / Browser Frontend (React 19 + TypeScript)"]
        subgraph Views["Presentation Layer"]
            Shell["AppShell & ThemeRoot (CSS Custom Properties)"]
            Home["Home / Daily / Custom Puzzle Entry"]
            Play["GameWorkspace (SudokuBoard + HintOverlaySvg + Controls)"]
            Modals["StatsModal / TechniqueGuide / SettingsModal / VictoryModal"]
        end

        subgraph Stores["State & Feedback Layer (Zustand)"]
            GameStore["useGameStore (보드 세션, 선택, Undo 스택, 완성 이벤트)"]
            TimerHook["TimerTicker (1초 단위 격리 구독, 전체 보드 리렌더 방지)"]
            SettingsStore["useSettingsStore (테마, 입력 모드, 보조 토글, 음량)"]
            StatsStore["useStatsStore (전적, 일일 스탬프, 업적)"]
            Sound["ProceduralSoundEngine (Web Audio API 단일 AudioContext)"]
        end

        subgraph Storage["Dual Persistence Layer"]
            RepoFactory["createRepository() (isTauri 런타임 감지)"]
            SqliteRepo["SqliteRepository (Desktop Native)"]
            IdbRepo["IndexedDbRepository (Web / Playwright E2E)"]
        end
    end

    subgraph WorkerThread["Dedicated Web Worker (src/engine/sudoku.worker.ts)"]
        PoolMgr["PuzzlePrefetchController"]
        Gen["SymmetricGenerator + SeededPRNG"]
        Exact["ExactSolver (9-Bit Bitmask Backtracking, limit=2)"]
        Logical["LogicalSolver (Human Techniques + 4-Stage Hint Builder)"]
        VariantRules["ConstraintGraph (Classic / Diagonal / Killer)"]
    end

    Views --> Stores
    GameStore <-->|"Typed RPC Message"| WorkerThread
    Stores --> Sound
    Stores --> RepoFactory
    RepoFactory --> SqliteRepo
    RepoFactory --> IdbRepo
    SqliteRepo --> SqlPlugin
    Shell --> WinState
```

---

## 2. 필수 아키텍처 불변식 (Architectural Invariants)

1. **코어 엔진의 순수성 유지 (`src/engine/`)**
   - `src/engine/` 내부의 모든 파일은 `React`, `DOM`, `window`, `Tauri API`를 절대 import하지 않습니다.
   - 덕분에 동일한 엔진 코드를 Web Worker, `Vitest` 노드 환경, 향후 CLI 퍼즐 검증 스크립트에서 수정 없이 그대로 실행할 수 있습니다.
2. **타이머 상태와 보드 렌더링 완전 분리**
   - 1초마다 증가하는 `elapsedSec` 상태가 81개의 `SudokuCell` 컴포넌트를 매초 리렌더링하지 않도록, 타이머 표시는 `useGameStore`의 `elapsedSec` 슬라이스만 구독하는 `GameTimerBadge` 컴포넌트로 격리하고 각 `SudokuCell`은 `React.memo`와 셀 인덱스별 세분화 셀렉터를 사용합니다.
3. **단일 `AudioContext` 지연 초기화**
   - 브라우저 및 WebView2 자동 재생 정책을 준수하기 위해 `ProceduralSoundEngine`은 앱 부팅 시점이 아니라 **첫 사용자 포인터/키보드 입력 시점에 단 하나의 `AudioContext`를 생성·resume**하고 앱 종료까지 재사용합니다.
4. **불변 스냅샷 기반 Undo / Redo**
   - 자동 메모 소거가 켜진 상태에서 숫자를 입력하면 대상 셀의 값뿐만 아니라 주변 최대 20개 피어(Peer) 셀의 후보 비트마스크가 함께 변합니다. 따라서 히스토리 스택에는 단순 단일 셀 변경이 아닌 **`BoardDelta` (변경된 셀들의 `{ index, prevValue, nextValue, prevNotes, nextNotes }` 배열)**를 기록하여 `Undo`와 `Redo`가 항상 100% 가역적(Reversible)이 되도록 보장합니다.
5. **Dual Storage 단일 인터페이스 계약**
   - UI와 Zustand 스토어는 지금 실행 중인 환경이 Tauri인지 브라우저인지 몰라야 합니다. 오직 `ISudokuRepository` 비동기 메서드(`saveActiveSession`, `loadActiveSession`, `recordCompletedGame`, `takeCachedPuzzle` 등)만 호출합니다.
6. **Worker 요청 취소 및 레이스 방지**
   - 모든 Worker 요청에는 단조 증가하는 `requestId`를 부여합니다. 사용자가 난이도를 빠르게 바꿔 재요청했을 때 이전 요청의 늦은 응답이 현재 보드를 덮어쓰지 않도록 `requestId` 일치 여부를 검증합니다.

---

## 3. 확정 디렉터리 및 모듈 구조

```text
d:/MyCode/myhobby/Sudoku/
├── docs/                              # 실행 설계 문서 패키지 (00 ~ 08)
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── vitest.config.ts
├── playwright.config.ts
├── src/
│   ├── main.tsx                       # 앱 엔트리, 저장소 부트스트랩
│   ├── App.tsx                        # 최상위 테마 루트, 키보드 글로벌 바인딩, 화면 전환
│   ├── styles/
│   │   ├── tokens.css                 # 4종 테마 색상·타이포그래피·보더 위계 CSS 변수
│   │   └── animations.css             # 저모션(prefers-reduced-motion) 미디어 쿼리 규칙
│   ├── engine/                        # 순수 TypeScript 퍼즐·솔버·힌트 코어 (UI 의존성 0%)
│   │   ├── types.ts                   # 도메인 타입 (Grid81, CandidateMask, Difficulty, HintPayload)
│   │   ├── bitmask.ts                 # 9-bit 비트 연산, popcount, bitToDigit, digitToBit
│   │   ├── topology.ts                # 81셀 행·열·박스·대각선·케이지 피어(Peers) 사전 계산 테이블
│   │   ├── prng.ts                    # Mulberry32 / xmur3 결정론적 시드 난수 생성기
│   │   ├── exactSolver.ts             # MRV(최소 잔여 후보) 휴리스틱 백트래킹 & 해 개수 카운터
│   │   ├── techniques/                # 인간 풀이 기법 모듈별 분리
│   │   │   ├── index.ts               # 난이도 순서 기법 파이프라인 레지스트리
│   │   │   ├── singles.ts             # Full House, Naked Single, Hidden Single
│   │   │   ├── intersections.ts       # Pointing Pair/Triple, Box/Line Reduction
│   │   │   ├── subsets.ts             # Naked/Hidden Pair, Triple, Quad
│   │   │   ├── fishes.ts              # X-Wing, Swordfish
│   │   │   └── wings.ts               # XY-Wing, Simple Coloring
│   │   ├── logicalSolver.ts           # 인간 기법 기반 전체 풀이 시뮬레이터 & 난이도 점수 산출
│   │   ├── hintBuilder.ts             # 현재 플레이어 보드 상태 분석(오기입 검사 + 4단계 힌트 생성)
│   │   ├── generator.ts               # 대칭 빈칸 생성, 유일해 정제, 목표 난이도 필터링
│   │   ├── workerProtocol.ts          # Main <-> Worker 메시지 유니온 타입
│   │   └── sudoku.worker.ts           # 백그라운드 생성·검증·프리페치 전용 Worker 엔트리
│   ├── state/
│   │   ├── useGameStore.ts            # 현재 게임 상태, 입력 액션, Undo/Redo, 힌트 단계, 완성 판정
│   │   ├── useSettingsStore.ts        # 테마, 입력 방식, 보조 기능 ON/OFF, 사운드 설정
│   │   ├── useStatsStore.ts           # 난이도별 기록, 일일 달력, 업적 해금 평가
│   │   └── workerClient.ts            # Web Worker 싱글톤 래퍼 및 Promise RPC 브리지
│   ├── storage/
│   │   ├── types.ts                   # 영구 저장 엔티티 및 백업 JSON 스키마 타입
│   │   ├── repository.ts              # ISudokuRepository 인터페이스 및 런타임 선택기
│   │   ├── migrations.ts              # SQLite 스키마 버전별 DDL 마이그레이션
│   │   ├── sqliteRepository.ts        # Tauri SQLite 구현체
│   │   └── indexedDbRepository.ts     # 브라우저 IndexedDB 구현체
│   ├── audio/
│   │   └── soundEngine.ts             # Web Audio API 프로시저럴 신디사이저
│   └── components/
│       ├── layout/
│       │   ├── TopHeader.tsx          # 브랜드 마크, 현재 모드/난이도, 일일 도전·통계·설정 진입
│       │   └── GameWorkspace.tsx      # 반응형 2열/1열 워크스페이스 및 정수 px 보드 컨테이너
│       ├── board/
│       │   ├── SudokuBoard.tsx        # role="grid", 포인터/드래그/키보드 포커스 관리
│       │   ├── SudokuCell.tsx         # role="gridcell", 확정 숫자, 충돌 배지, Ripple 애니메이션
│       │   ├── CandidateGrid.tsx      # 3×3 고정 위치 후보 메모 렌더링 (강조/소거 취소선 포함)
│       │   └── HintOverlaySvg.tsx     # SVG non-scaling-stroke 기반 유닛 박스·포커스 링·연결선
│       ├── controls/
│       │   ├── StatusStrip.tsx        # GameTimerBadge, 실수 카운트, 연속 콤보, 일시정지 버튼
│       │   ├── ActionToolbar.tsx      # 되돌리기, 다시실행, 지우기, 메모 토글, 자동메모, 힌트 버튼
│       │   ├── NumberPad.tsx          # 1~9 입력 패드, 잔여 개수 표시, Digit-First 잠금 배지
│       │   └── HintCoachPanel.tsx     # 4단계 코칭 카드 (1→2→3→4 단계 이동 및 직접 적용)
│       └── modals/
│           ├── HomeModal.tsx          # 이어하기, 오늘의 퍼즐, 난이도 선택, 외부 문제 입력
│           ├── DailyCalendarModal.tsx # 월간 일일 도전 스탬프 달력 및 연속 달성 현황
│           ├── StatsModal.tsx         # 난이도별 기록(무힌트 별도 표기) 및 업적 컬렉션
│           ├── SettingsModal.tsx      # 4종 테마 미리보기, 조작·보조 옵션, JSON 백업/복원
│           └── VictoryModal.tsx       # 완주 결과 요약, 신기록 배지, 다음 퍼즐 즉시 시작
├── src-tauri/
│   ├── Cargo.toml
│   ├── tauri.conf.json
│   ├── capabilities/default.json      # 최소 권한 원칙(sql, window-state 허용)
│   └── src/
│       ├── main.rs
│       └── lib.rs
└── tests/
    ├── unit/                          # Vitest: bitmask, exactSolver, techniques, generator, store
    └── e2e/                           # Playwright: gameplay, hints, persistence, themes, a11y
```

---

## 4. 게임 세션 상태 머신 (Game Lifecycle State Machine)

```mermaid
stateDiagram-v2
    [*] --> Booting
    Booting --> Idle_Home: 저장된 진행 세션 없음
    Booting --> Paused_ResumeReady: active_session 존재
    Idle_Home --> Loading_Puzzle: 새 게임 / 오늘의 퍼즐 선택
    Paused_ResumeReady --> Playing: 이어하기 클릭
    Loading_Puzzle --> Playing: 프리페치 히트(0ms) 또는 Worker 생성 완료
    Playing --> Paused: 일시정지 / 창 비활성화 / 모달 열림
    Paused --> Playing: 재개 클릭
    Playing --> Hint_Coaching: 힌트 요청 (Stage 1..3 탐색, 타이머 유지)
    Hint_Coaching --> Playing: 플레이어 직접 입력 또는 Stage 4 적용
    Playing --> Mistake_Limit_Reached: 실수 제한 모드에서 한도 초과 시
    Mistake_Limit_Reached --> Playing: 마지막 실수 되돌리고 계속하기 (기록에 실수 반영)
    Mistake_Limit_Reached --> Idle_Home: 새 퍼즐 시작
    Playing --> Completed: 81칸 채움 + 전체 행·열·박스·변형 규칙 재검증 통과
    Completed --> Loading_Puzzle: 다음 퍼즐 바로 시작
    Completed --> Idle_Home: 홈으로 이동
```

### 완료 판정 이중 검증 규칙
마지막 빈칸이 채워졌을 때 단순히 저장된 `solution` 문자열과만 비교하지 않고, **`validateCompleteBoard(values, variantConstraints)`로 모든 행·열·3×3 박스(및 변형 제약)에 `1~9`가 중복 없이 충족되었는지 독립 재검증**한 뒤 `Completed` 상태로 전이합니다.

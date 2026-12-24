# 02. 시스템 아키텍처 및 모듈 설계 (System Architecture)

---

## 1. 전체 계층 구조

```mermaid
flowchart TB
    subgraph Host["Tauri 2 Native Host (Windows / Rust)"]
        WinState["tauri-plugin-window-state (창 위치·크기·최대화 복원)"]
        CloseGuard["닫기 요청 보류 (저장이 끝난 뒤 창을 닫음)"]
    end

    subgraph Frontend["WebView2 / Browser Frontend (React 19 + TypeScript)"]
        subgraph Views["Presentation Layer"]
            Shell["AppShell & ThemeRoot (CSS Custom Properties)"]
            Home["Home (나무 단면) / Trail / Guide / Practice / Custom"]
            Play["GameWorkspace (SudokuBoard + HintOverlaySvg + Controls)"]
            Result["ResultView (이번 판의 나이테, 옹이, 세 도장)"]
            Records["Records (나이테·도전·통계·칭호와 업적) / Replay / Settings"]
        end

        subgraph Stores["State & Feedback Layer (Zustand)"]
            GameStore["useGameStore (보드 세션, 선택, Undo 스택, 완성 이벤트)"]
            TimerHook["TimerTicker (1초 단위 격리 구독, 전체 보드 리렌더 방지)"]
            SettingsStore["useSettingsStore (테마, 입력 모드, 보조 토글, 음량)"]
            Supply["puzzleSupply (예비 문제, 오늘의 도전, 변형)"]
            Sound["ProceduralSoundEngine (Web Audio API 단일 AudioContext)"]
        end

        subgraph Storage["Persistence Layer"]
            Repo["ISudokuRepository"]
            IdbRepo["IndexedDbRepository (웹·Windows 공통)"]
        end
    end

    subgraph WorkerThread["Web Workers (검증·코칭 / 생성)"]
        PoolMgr["생성 전용 Worker (한 번에 하나)"]
        Gen["SymmetricGenerator + SeededPRNG"]
        Exact["ExactSolver (9-Bit Bitmask Backtracking, limit=2)"]
        Analysis["GameAnalysis (이벤트 재생 → 옹이·나이테·도장)"]
        Logical["대화형 Worker (힌트, 외부 문제 채점)"]
        VariantRules["ConstraintGraph (Classic / Diagonal / Killer)"]
    end

    Views --> Stores
    GameStore <-->|"Typed RPC Message"| WorkerThread
    Stores --> Sound
    Stores --> Repo
    Repo --> IdbRepo
    Shell --> WinState
```

---

## 2. 필수 아키텍처 불변식 (Architectural Invariants)

1. **코어 엔진의 순수성 유지 (`src/engine/`)**
   - `src/engine/` 내부의 계산 모듈은 `React`, `DOM`, `window`, `Tauri API`를 절대 import하지 않습니다.
   - 덕분에 동일한 엔진 코드를 Web Worker, `Vitest` 노드 환경, 향후 CLI 퍼즐 검증 스크립트에서 수정 없이 그대로 실행할 수 있습니다.
2. **타이머 상태와 보드 렌더링 완전 분리**
   - 1초마다 증가하는 `elapsedSec` 상태가 81개의 `SudokuCell` 컴포넌트를 매초 리렌더링하지 않도록, 타이머 표시는 `useGameStore`의 `elapsedSec` 슬라이스만 구독하는 `GameTimerBadge` 컴포넌트로 격리하고 각 `SudokuCell`은 `React.memo`와 셀 인덱스별 세분화 셀렉터를 사용합니다.
3. **단일 `AudioContext` 지연 초기화**
   - 브라우저 및 WebView2 자동 재생 정책을 준수하기 위해 `ProceduralSoundEngine`은 앱 부팅 시점이 아니라 **첫 사용자 포인터/키보드 입력 시점에 단 하나의 `AudioContext`를 생성·resume**하고 앱 종료까지 재사용합니다.
4. **한 번의 사용자 동작을 하나의 변경으로 처리**
   - `BoardDelta`는 바뀐 셀의 `index, prevValue, nextValue, prevNotes, nextNotes`와 소거 근거의 추가·제거를 담습니다. 여러 셀 메모, 자동 소거, 힌트 적용, 체크포인트 복귀도 하나의 변경입니다. 선택·포커스는 기록 대상에서 제외합니다.
5. **저장 경계**
   - UI는 [저장소 계약](06_DATA_AND_STORAGE.md)만 호출합니다. 저장 실패 시 변경 내용을 메모리에 유지하고 저장 대기 표시와 재시도를 제공합니다. DB를 열지 못했을 때 빈 저장소로 조용히 시작하지 않습니다.
6. **Worker 응답과 취소**
   - 힌트와 외부 문제 채점은 대화형 Worker가, 생성은 별도 Worker 한 개가 맡습니다. 유일해, 완주 분석과 연습의 답 판정은 한 번에 몇 ms라 화면 스레드에서 계산합니다. 생성 요청은 한 번에 하나만 처리합니다. 사용자가 다른 문제를 요청하면 진행 중인 생성 Worker를 종료하고 새로 만들어 요청합니다. 판을 시작하면 방금 쓴 난이도의 예비 문제 1개를 보충합니다. 앱이 비활성이면 보충하지 않습니다.
   - `requestId`는 작업 종류별 최신 요청을 식별합니다. 보드 의존 요청은 `sessionId, revision`도 확인합니다. 값 변경·Undo·복귀·세션 교체·힌트 닫기 때 무효화하고 늦은 응답은 버립니다. 오류·취소 시 대기 중인 Promise도 종료합니다.

## 3. 모듈 구성

실제 배치입니다. 단순한 기능은 인접 모듈에 두고 테스트와 재사용 경계가 뚜렷해지면 분리합니다. 파일별 세부 사항은 각 파일의 첫 주석에 있습니다.

```text
d:/MyCode/myhobby/Sudoku/
├── docs/                      # 설계 문서와 화면 시안
├── public/                    # 아이콘, 웹 앱 매니페스트
├── scripts/                   # 문제를 만드는 스크립트와, 커밋 순번을 버전에 넣는 tauri.ts
├── src/
│   ├── main.tsx               # 앱 엔트리, 저장소와 설정 불러오기
│   ├── App.tsx                # 화면 전환, 테마와 소리 연결, 닫기 안내
│   ├── engine/                # 순수 TypeScript 코어 (React·DOM 의존 없음)
│   │   ├── types·bitmask·board·topology·prng.ts
│   │   ├── exactSolver.ts     # 유일해 판정 (대각선·케이지 규칙 포함)
│   │   ├── techniques/        # 기법 15종과 변형 기법, 쉬운 순서의 목록
│   │   ├── logicalSolver.ts   # 기법만으로 푸는 표준 풀이, 등급, 예상 옹이 수
│   │   ├── coach.ts·coachTypes.ts  # 보드 상태 진단과 4단계 힌트
│   │   ├── explain.ts         # 기법별 한국어 설명과 조사
│   │   ├── practice.ts        # 한 수 연습의 답 판정
│   │   ├── recommend.ts       # 난이도와 복습할 기법 추천
│   │   ├── weight.ts·fit.ts   # 판의 무게, 기록에 맞는 등급과 무게
│   │   ├── generateNear.ts    # 여러 판 중 원하는 무게에 가장 가까운 판
│   │   ├── gameAnalysis.ts    # 입력 기록으로 옹이·나이테·도장 계산
│   │   ├── seed.ts·generateFromSeed.ts·generator.ts  # 버전 있는 시드와 클래식 생성
│   │   ├── killer.ts·variantGenerator.ts  # 케이지 합 조합과 변형 생성
│   │   ├── customPuzzle.ts    # 외부 문제 검증과 채점
│   │   └── sudoku.worker.ts·generator.worker.ts·serveWorker.ts
│   ├── data/                  # 내장 문제, 오늘의 도전 대체 문제, 숲길, 연습, 기법 설명, 변형 문제
│   ├── state/
│   │   ├── gameModel.ts       # 보드 변경 계산, 기록 재생, Undo/Redo (순수 함수)
│   │   ├── createGameStore.ts·gameTypes.ts  # 판의 모든 동작과 상태
│   │   ├── saveQueue.ts       # 직렬 저장, 재시도, 충돌 처리
│   │   ├── puzzleSupply.ts·supply.ts·startGame.ts  # 예비 문제, 오늘의 도전, 새 판 열기
│   │   ├── workerClient.ts·coachClient.ts  # Worker 요청과 취소
│   │   ├── createSettingsStore.ts·presets.ts·useReducedMotion.ts
│   │   ├── createSync.ts·sync.ts  # 로그인, 로그아웃, 계정에 저장하는 순서와 때
│   │   ├── nav.ts             # 지금 화면
│   │   └── stores.ts          # 실제 저장소를 연결한 스토어
│   ├── storage/
│   │   ├── repository.ts      # ISudokuRepository 계약, 공통 계산, 메모리 구현
│   │   ├── indexedDbRepository.ts  # IndexedDB 구현과 버전 이전
│   │   ├── stats.ts·growth.ts·achievements.ts·backup.ts·merge.ts·types.ts  # growth.ts는 솔방울과 칭호
│   │   ├── sync.worker.ts·syncRecords.ts·syncFile.ts  # 계정의 기록 파일 읽기, 검사, 합치기
│   ├── platform/              # Windows 창 닫기 보류, 구글 로그인과 저장 명령, 서비스 워커와 오프라인 등록
│   ├── audio/                 # 효과음 합성과 화면 연결
│   ├── styles/                # tokens.css(8종 테마), base.css, 화면별 CSS
│   ├── assets/fonts/          # 마루 부리 부분 글꼴과 출처
│   └── components/
│       ├── common/            # 아이콘, 이름과 시간 표기, 닫기 안내
│       ├── board/             # 읽기 전용 보드, 힌트 표시, 대각선과 케이지 선
│       ├── play/              # 플레이 화면, 보드, 입력, 칸 옆 숫자판, 힌트와 마법봉 카드, 완성 효과, 합 조합 도우미
│       ├── rings/             # 플레이·완주·홈의 나이테 그림
│       └── home·result·records·replay·trail·guide·practice·custom·settings/
├── src-tauri/                 # 창 상태 복원과 구글 로그인을 맡는 Tauri 2 셸
│   ├── src/sync.rs            # 화면에 여는 로그인과 저장 명령
│   ├── src/google.rs          # 구글 로그인, 드라이브의 앱 전용 공간 읽기와 쓰기
│   ├── src/windows.rs         # 자격 증명 관리자, 기본 브라우저 열기
│   ├── build.rs               # 구글에 등록한 앱 정보를 실행 파일에 넣기
│   ├── nsis/                  # 이전 버전에 바로 덮어쓰는 설치 동작과 한국어 설치 문구
│   ├── tauri.conf.json        # 창 크기, 앱 식별자, CSP, 설치 파일
│   └── capabilities/default.json  # 닫기 요청 듣기, 창 숨기기와 닫기 권한만 허용
└── tests/
    ├── contract/              # 메모리와 IndexedDB가 함께 쓰는 저장 계약 시나리오
    ├── unit/                  # Vitest
    └── e2e/                   # Playwright, axe
```

백업 파일은 웹 표준 내려받기와 파일 선택으로 처리하므로 Tauri의 파일 접근 권한을 쓰지 않습니다. 구글 로그인과 저장에 쓰는 인터넷 연결은 모두 Rust가 맡고, 화면의 CSP에는 구글 주소를 열지 않습니다. 화면은 토큰을 받지 않습니다. 목록에 나온 기록만 읽고, 이 PC의 파일 하나에만 쓸 수 있습니다. 로그인은 기본 브라우저에서 하고, 이 PC의 주소(127.0.0.1)와 PKCE로 답을 받습니다. 토큰은 Windows 자격 증명 관리자에 두고, 앱 데이터 폴더의 `sync.json`에는 계정 이름과 PC 번호만 둡니다.

## 4. 화면과 세션

```mermaid
stateDiagram-v2
    [*] --> Booting
    Booting --> Home: 슬롯 목록과 설정 로드
    Booting --> Recovery: 초기화 오류
    Recovery --> Booting: 재시도
    Home --> Loading: 슬롯 재개 또는 새 판
    Loading --> Home: 취소 또는 실패
    Loading --> Active: 검증 및 시작 저장 완료
    state Active {
        [*] --> Playing
        Playing --> Coaching: 힌트 요청
        Coaching --> Playing: 닫기 또는 보드 변경
    }
    Active --> Paused: 포커스 이탈 또는 모달
    Paused --> Active: 재개 후 이전 힌트 복원
    Paused --> Home: 저장 후 홈
    Active --> Finishing: 마지막 수 검증 통과
    Finishing --> Finishing: 저장 실패 후 재시도
    Finishing --> Completed: 완주 트랜잭션 성공
    Completed --> Home: 닫기
    Completed --> Loading: 다음 퍼즐
```

- 홈에는 슬롯마다 난이도, 진행률, 시간과 재개 버튼을 표시합니다. 같은 슬롯을 교체할 때는 확인하고 새 보드가 준비된 뒤 기존 판의 포기와 새 판 시작을 함께 저장합니다. 취소·실패하면 이전 판을 유지합니다.
- 보드 동작은 입력 검증 → 변경 계산 → 후보·충돌·완료 판정 → `revision` 증가 → 저장 요청과 화면 갱신 순으로 처리합니다. 마지막 수에는 `givens` 불변, 81칸 범위, 모든 유닛과 추가 제약을 독립 검증합니다. 마지막 힌트 적용도 같은 경로를 거칩니다.
- 완주 저장 전에 이벤트를 재생해 옹이·나이테·도장을 계산합니다. 분석에 실패해도 완주 저장은 진행하고 나이테는 고른 결로 그립니다. 스스로 찾는 판에서는 정답 여부를 소리나 완성 효과로 유출하지 않습니다.
- 타이머는 플레이와 코칭 중 단조 시계 차이를 누적합니다. 표시용 1초 틱을 시간의 원본으로 쓰지 않습니다. 포커스 이탈·숨김·모달 중에는 정지, 보드와 접근성 트리를 숨기고 재개 시 포커스를 복원합니다. 재실행으로 닫힌 시간을 더하지 않습니다.
- Undo/Redo는 보드 변경만 되감습니다. 새 동작은 Redo 분기를 비우되 실제 복기용 이벤트는 남깁니다. 도움 열람·실수·경과 시간·메모 사용 여부는 되돌리지 않습니다. 저장 시점과 중복 방지는 [저장 명세](06_DATA_AND_STORAGE.md)를 따릅니다.
- 웹은 첫 정상 로드 후 앱 셸·Worker·글꼴·검증 퍼즐을 버전 단위로 로컬 캐시합니다. 새 버전의 필수 자원이 모두 준비된 후 전환하며 활성 게임 중 강제 재로드하지 않습니다. 캐시 준비 전에는 오프라인 준비 완료를 표시하지 않습니다.

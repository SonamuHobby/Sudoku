# 06. 데이터 모델 및 영구 저장소 설계 (Data & Storage Specification)

---

## 1. Dual Persistence 아키텍처

Windows 데스크톱 앱(`Tauri 2`)으로서의 견고한 파일 영속성과, 웹 브라우저·`Playwright` 자동화 환경에서의 빠른 실행·검증을 동시에 달성하기 위해 **`ISudokuRepository` 단일 인터페이스 아래 두 개의 저장소 어댑터**를 둡니다.

- **Tauri 네이티브 런타임 (`isTauri() === true`)**: `@tauri-apps/plugin-sql`을 통해 앱 전용 데이터 경로(`%APPDATA%/com.sonamuhobby.sudoku/sonamu_sudoku.db`)의 **SQLite** 데이터베이스에 저장합니다 (`WAL` 저널 모드 활성화).
- **웹 브라우저 / E2E 테스트 런타임 (`isTauri() === false`)**: 브라우저 표준 **IndexedDB**(`sonamu_sudoku_v1`)에 동일한 엔티티 구조로 저장합니다.

```typescript
export interface ISudokuRepository {
  init(): Promise<void>;

  // 진행 중 세션 (즉시 자동 저장 & 이어하기)
  loadActiveSession(): Promise<ActiveSessionRecord | null>;
  saveActiveSession(session: ActiveSessionRecord): Promise<void>;
  clearActiveSession(): Promise<void>;

  // 프리페치 퍼즐 캐시 풀
  takeCachedPuzzle(mode: GameMode, difficulty: Difficulty): Promise<CachedPuzzleRecord | null>;
  putCachedPuzzle(puzzle: CachedPuzzleRecord): Promise<void>;
  countCachedPuzzles(mode: GameMode, difficulty: Difficulty): Promise<number>;

  // 완주 기록, 일일 도전, 통계 및 업적
  recordCompletedGame(record: CompletedGameRecord): Promise<void>;
  getStatsSummary(mode?: GameMode): Promise<StatsSummary>;
  getDailyMonthRecords(yearMonth: string): Promise<DailyChallengeRecord[]>;
  getAchievements(): Promise<AchievementRecord[]>;
  upsertAchievement(record: AchievementRecord): Promise<void>;

  // 사용자 환경 설정 및 백업
  loadSettings(): Promise<PersistedSettings | null>;
  saveSettings(settings: PersistedSettings): Promise<void>;
  exportBackupBundle(): Promise<SudokuBackupBundleV1>;
  importBackupBundle(bundle: unknown): Promise<void>;
}
```

---

## 2. SQLite 스키마 정의 및 마이그레이션 (`src/storage/migrations.ts`)

앱 부팅 시 `schema_migrations` 테이블을 확인하여 트랜잭션 단위로 순차 마이그레이션을 적용합니다.

```sql
-- 마이그레이션 버전 추적
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);

-- 1. 현재 진행 중인 단일 활성 게임 세션 (id = 'current' 고정 슬롯)
CREATE TABLE IF NOT EXISTS active_session (
  id TEXT PRIMARY KEY CHECK (id = 'current'),
  puzzle_id TEXT NOT NULL,
  seed TEXT NOT NULL,
  mode TEXT NOT NULL,                 -- 'classic' | 'daily' | 'custom' | 'diagonal' | 'killer'
  difficulty TEXT NOT NULL,           -- 'easy' | 'medium' | 'hard' | 'expert' | 'master'
  daily_date TEXT,                    -- 'YYYY-MM-DD' (daily 모드일 때만 값 존재)
  givens TEXT NOT NULL,               -- 81자 숫자 문자열 ('0' = 빈칸)
  solution_hash TEXT NOT NULL,        -- SHA-256 / FNV 해시 (평문 노출 최소화 및 무결성 대조)
  values_str TEXT NOT NULL,           -- 현재 보드 81자 상태
  notes_json TEXT NOT NULL,           -- 길이 81의 9-bit 정수 배열 JSON
  variant_payload_json TEXT,          -- Killer 케이지 등 변형 규칙 메타데이터
  elapsed_sec INTEGER NOT NULL DEFAULT 0,
  mistakes INTEGER NOT NULL DEFAULT 0,
  hints_used INTEGER NOT NULL DEFAULT 0,
  direct_reveals_used INTEGER NOT NULL DEFAULT 0, -- 4단계 직접 공개 횟수 별도 기록
  history_json TEXT NOT NULL,         -- Undo/Redo BoardDelta 스택 및 북마크
  updated_at TEXT NOT NULL
);

-- 2. 완주 게임 이력 (통계 산출의 원본 원장)
CREATE TABLE IF NOT EXISTS game_records (
  id TEXT PRIMARY KEY,
  puzzle_id TEXT NOT NULL,
  seed TEXT NOT NULL,
  mode TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  daily_date TEXT,
  elapsed_sec INTEGER NOT NULL,
  mistakes INTEGER NOT NULL,
  hints_used INTEGER NOT NULL,        -- 0이면 순수 무힌트 완주(Pure Solve)
  direct_reveals_used INTEGER NOT NULL,
  used_notes INTEGER NOT NULL,        -- 0 또는 1 (무메모 클리어 업적 판정용)
  score INTEGER NOT NULL,
  completed_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_game_records_mode_diff
  ON game_records(mode, difficulty, hints_used, elapsed_sec);

-- 3. 일일 도전 달성 현황 (날짜별 최단 기록 및 무힌트 달성 여부)
CREATE TABLE IF NOT EXISTS daily_challenges (
  daily_date TEXT PRIMARY KEY,        -- 'YYYY-MM-DD' (현지 달력 기준)
  difficulty TEXT NOT NULL,
  seed TEXT NOT NULL,
  best_elapsed_sec INTEGER NOT NULL,
  pure_no_hint INTEGER NOT NULL,      -- 1 = 무힌트 클리어 달성
  completed_at TEXT NOT NULL
);

-- 4. 즉시 시작용 백그라운드 프리페치 퍼즐 풀
CREATE TABLE IF NOT EXISTS puzzle_pool (
  id TEXT PRIMARY KEY,
  seed TEXT NOT NULL,
  mode TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  givens TEXT NOT NULL,
  max_technique TEXT NOT NULL,
  logic_score INTEGER NOT NULL,
  variant_payload_json TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_puzzle_pool_lookup
  ON puzzle_pool(mode, difficulty, created_at);

-- 5. 업적 달성 상태
CREATE TABLE IF NOT EXISTS achievements (
  code TEXT PRIMARY KEY,
  progress INTEGER NOT NULL DEFAULT 0,
  target INTEGER NOT NULL,
  unlocked_at TEXT
);

-- 6. 사용자 설정 (단일 행 id = 'default')
CREATE TABLE IF NOT EXISTS user_settings (
  id TEXT PRIMARY KEY CHECK (id = 'default'),
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

---

## 3. 실시간 자동 저장 및 쓰기 안전 정책

1. **지연 없는 직렬화 큐 (Write-Through Serial Queue)**
   - `setTimeout` 디바운스 대기 중 사용자가 창을 닫아 마지막 입력이 유실되는 일이 없도록, 매 보드 액션마다 즉시 저장 큐에 밀어 넣고 직렬 Promise 체인으로 순서 역전 없이 기록합니다.
2. **해답 재계산 및 무결성 검증 (`solution_hash`)**
   - 디스크나 IndexedDB에 정답 문자열을 평문으로 남기지 않고도 `ExactSolver.solve(givens)`가 `1ms` 이내에 유일해를 재계산할 수 있으므로, 저장소에는 `solution_hash`만 보관하고 로드 시 해시를 대조해 손상된 세션을 감지합니다.
3. **JSON 백업 내보내기 / 가져오기 안전장치 (`P2`)**
   - 가져오기(`importBackupBundle`) 실행 시 **① JSON 파싱 → ② `schemaVersion === 1` 및 모든 필수 필드·81자 포맷 스키마 선검증 → ③ 현재 데이터를 메모리/임시 테이블에 자동 백업 → ④ 단일 트랜잭션 교체** 순서로 수행합니다. 검증이나 쓰기 중 한 단계라도 실패하면 기존 데이터를 100% 그대로 유지하고 한국어 오류 원인을 안내합니다.

---

## 4. 기본 업적(Achievements) 카탈로그

| 업적 코드 | 명칭 | 해금 조건 |
| :--- | :--- | :--- |
| `FIRST_STEP` | 첫 번째 한 판 | 난이도와 무관하게 첫 스도쿠 퍼즐 완주 |
| `PURE_MIND_HARD` | 순수 논리의 힘 | **상급(Hard)** 이상 퍼즐을 힌트 0회·실수 0회로 완주 |
| `MENTAL_MATH` | 머릿속의 격자 | 후보 메모를 한 번도 쓰지 않고(`used_notes = 0`) 중급 이상 퍼즐 완주 |
| `SPEED_BREEZE` | 바람 같은 손끝 | 초급 퍼즐을 3분(`180초`) 이내에 무실수로 완주 |
| `WING_TAMER` | 날개를 읽는 눈 | `X-Wing` 또는 `XY-Wing`이 포함된 전문가 퍼즐을 무힌트로 완주 |
| `MASTER_SUMMIT` | 마스터의 경지 | **마스터(Master)** 난이도 퍼즐 첫 완주 |
| `DAILY_STREAK_3` | 사흘의 습관 | 오늘의 스도쿠 3일 연속 완주 |
| `DAILY_STREAK_7` | 일주일의 루틴 | 오늘의 스도쿠 7일 연속 완주 |
| `DAILY_MONTH_15` | 보름달 스탬프 | 한 달 동안 오늘의 스도쿠 15회 이상 달성 |
| `THEME_EXPLORER` | 네 가지 계절 | 4종 감성 테마에서 각각 최소 1판 이상 완주 |

# 03. 퍼즐 엔진 · 난이도 평가 · 4단계 코칭 힌트 설계

---

## 1. 9-Bit 비트마스크 보드 표현

스도쿠의 모든 연산(솔버 백트래킹, 후보 소거, 패턴 매칭)을 고속화하기 위해 각 셀의 후보 숫자 집합(`{1..9}`)은 배열이나 `Set` 대신 **9비트 부호 없는 정수(`0 ~ 0x1FF`)**로 표현합니다.

- 숫자 $d \in \{1, \dots, 9\}$의 비트 표현: $\text{bit}(d) = 1 \ll (d - 1)$
  - `1` $\rightarrow$ `0b000000001` (`1`), `9` $\rightarrow$ `0b100000000` (`256`), 전체 후보 $\rightarrow$ `0b111111111` (`0x1FF = 511`)
- 행 $r$, 열 $c$, 박스 $b = 3\lfloor r/3 \rfloor + \lfloor c/3 \rfloor$에 이미 확정된 숫자 마스크가 각각 `rowUsed[r]`, `colUsed[c]`, `boxUsed[b]`일 때, 빈칸 $(r, c)$의 초기 허용 후보 마스크는 단 한 번의 비트 연산으로 결정됩니다:

$$\text{candidates}[i] = \neg(\text{rowUsed}[r] \mid \text{colUsed}[c] \mid \text{boxUsed}[b]) \ \& \ \text{0x1FF}$$

- **핵심 유틸리티 (`src/engine/bitmask.ts`)**:
  - `popcount9(mask)`: 룩업 테이블(`Uint8Array(512)`)로 $O(1)$에 후보 개수 반환.
  - `singleBitToDigit(mask)`: 후보가 1개일 때 해당 숫자(`1~9`)를 $O(1)$에 반환.
  - `digitsFromMask(mask)`: UI 렌더링 및 힌트 문구 생성을 위한 오름차순 숫자 배열 변환.

---

## 2. ExactSolver — 유일해 검증 엔진

퍼즐 생성과 외부 문제 검증의 절대 기준은 **해가 정확히 1개인지(`countSolutions(grid, 2) === 1`)** 판별하는 것입니다.

### 알고리즘 규칙 (`src/engine/exactSolver.ts`)
1. **제약 전파 선행**: 초기 보드에서 규칙 위반(동일 유닛 중복 숫자)이 있으면 즉시 `0`을 반환합니다.
2. **MRV (Minimum Remaining Values) 셀 선택**: 빈칸 중 허용 후보 개수(`popcount9(mask)`)가 가장 적은 셀을 다음 분기 대상으로 선택합니다.
   - 후보 개수가 `0`인 빈칸이 하나라도 발견되면 즉시 백트래킹(가지치기)합니다.
   - 후보 개수가 `1`인 빈칸은 분기 없이 즉시 전파합니다.
3. **조기 종료 (`limit = 2`)**: 탐색 중 두 번째 해가 발견되는 즉시 탐색을 멈추고 `2`를 반환하여 불필요한 전체 트리 탐색을 차단합니다.

---

## 3. 대칭 퍼즐 생성기 및 결정론적 일일 시드

### 3.1 시드 기반 난수 생성기 (`src/engine/prng.ts`)
- `Math.random()` 직접 호출을 금지하고, 문자열 시드를 32비트 해시로 변환하는 **`xmur3` + `mulberry32` PRNG**를 사용합니다.
- **오늘의 스도쿠 시드 규격**: `daily:classic:${YYYY-MM-DD}:${difficulty}` (기본 일일 도전 난이도는 요일별 리듬 적용: 월·화 `중급`, 수·목·금 `상급`, 토·일 `전문가` + 초급 보조 트랙 선택 가능).

### 3.2 대칭 구멍 뚫기 및 난이도 정제 파이프라인 (`src/engine/generator.ts`)
1. **완성 해답 보드(Full Grid) 생성**: 시드 PRNG로 첫 박스/행을 셔플한 뒤 `ExactSolver`(무작위 후보 순서)를 실행해 유효한 81칸 완성 보드를 생성합니다.
2. **대칭 쌍(Symmetric Pairs) 구성**:
   - 기본 `180° 회전 대칭`: 셀 $i$와 대칭 셀 $80 - i$를 한 쌍으로 묶어 41개 그룹(중앙 셀 `40` 포함)을 무작위 순서로 순회합니다.
3. **유일해 보존 제거(Digging)**:
   - 대칭 쌍의 숫자를 임시 제거한 뒤 `countSolutions(grid, 2) === 1`이면 제거를 확정하고, `2` 이상이면 원상 복구합니다.
   - 목표 빈칸 범위에 도달하면 `LogicalSolver`를 실행해 실제 요구 기법 등급을 측정합니다.
4. **목표 난이도 필터링**:
   - 측정된 등급이 목표 난이도와 일치하고 **추측 없이 100% 논리 풀이 성공(`solved === true`)**한 보드만 채택합니다.
   - 불일치 시 다음 시드 오프셋으로 재시도하며, 모든 작업은 **Web Worker**에서 수행되어 UI 프레임을 전혀 방해하지 않습니다.

---

## 4. LogicalSolver — 인간 풀이 기법 및 5단계 난이도 평가

`LogicalSolver`는 매 스텝마다 **가장 쉬운 기법부터 오름차순으로 스캔**하여 사람이 실제로 푸는 경로를 그대로 시뮬레이션합니다.

### 4.1 기법 카탈로그 및 가중치 테이블

| 등급(Tier) | 기법 코드 | 한국어 명칭 | 기본 점수 | 재사용 점수 | 핵심 논리 요약 |
| :---: | :--- | :--- | :---: | :---: | :--- |
| **1 (초급)** | `FULL_HOUSE` | 마지막 한 칸 (Full House) | 10 | 4 | 행·열·박스 중 빈칸이 딱 1개 남은 유닛 확정 |
| **1 (초급)** | `HIDDEN_SINGLE_BOX` | 박스 내 유일 후보 | 15 | 6 | 3×3 박스 안에서 특정 숫자가 들어갈 수 있는 칸이 1곳뿐임 |
| **1 (초급)** | `NAKED_SINGLE` | 단일 후보 셀 (Naked Single) | 20 | 8 | 한 셀에 가능한 후보 숫자가 1개만 남음 |
| **2 (중급)** | `HIDDEN_SINGLE_LINE` | 행·열 내 유일 후보 | 30 | 12 | 행 또는 열 안에서 특정 숫자가 가능한 칸이 1곳뿐임 |
| **2 (중급)** | `POINTING_PAIR` | 교차 소거 — 포인팅 (Pointing) | 50 | 25 | 박스 내 특정 숫자 후보가 한 행/열에만 모여 있어 박스 밖 같은 줄 후보 제거 |
| **3 (상급)** | `BOX_LINE_REDUCTION` | 교차 소거 — 박스/라인 축소 | 65 | 30 | 행/열 내 특정 숫자 후보가 한 박스 안에만 있어 해당 박스의 나머지 칸 후보 제거 |
| **3 (상급)** | `NAKED_PAIR` | 드러난 쌍 (Naked Pair) | 80 | 40 | 같은 유닛의 두 칸이 동일한 2개 후보만 공유하여 다른 칸에서 두 숫자 제거 |
| **3 (상급)** | `HIDDEN_PAIR` | 숨겨진 쌍 (Hidden Pair) | 100 | 50 | 같은 유닛에서 두 숫자 후보가 오직 같은 두 칸에만 존재하여 그 두 칸의 다른 후보 제거 |
| **3 (상급)** | `NAKED_TRIPLE` | 드러난 삼중쌍 (Naked Triple) | 120 | 60 | 세 칸의 후보 합집합이 숫자 3개뿐이어서 유닛 내 나머지 칸에서 제거 |
| **4 (전문가)** | `HIDDEN_TRIPLE` | 숨겨진 삼중쌍 (Hidden Triple) | 150 | 75 | 세 숫자 후보가 세 칸에만 제한되어 해당 세 칸의 타 후보 제거 |
| **4 (전문가)** | `NAKED_QUAD` | 드러난 사중쌍 (Naked Quad) | 170 | 85 | 네 칸의 후보 합집합이 숫자 4개뿐이어서 유닛 내 타 칸 후보 제거 |
| **4 (전문가)** | `X_WING` | X-윙 (X-Wing) | 220 | 120 | 두 행(또는 두 열)에서 특정 숫자 후보가 정확히 같은 두 열(행)에만 위치해 교차 열(행) 소거 |
| **4 (전문가)** | `XY_WING` | XY-윙 (XY-Wing) | 260 | 140 | 피벗(`XY`)과 두 날개(`XZ`, `YZ`)가 모두 보이는 공통 셀에서 후보 `Z` 소거 |
| **5 (마스터)** | `SWORDFISH` | 소드피시 (Swordfish) | 340 | 180 | 3개 행·3개 열 격자 정렬을 이용한 `X-Wing`의 3×3 확장 후보 소거 |
| **5 (마스터)** | `SIMPLE_COLORING` | 단일 숫자 컬러링 (Simple Coloring) | 380 | 200 | 특정 숫자의 강한 연결(켤레 쌍) 체인을 두 색으로 칠해 모순/동시 감시 후보 소거 |

### 4.2 5단계 난이도 확정 규칙
단일 기법이 우연히 한 번 나왔다고 과대 평가되거나, 쉬운 기법만 60번 반복되는데 피로도가 높은 문제를 과소 평가하지 않도록 **최고 요구 기법 등급(`maxTier`)**과 **누적 추론 점수(`totalScore`)**를 함께 적용합니다.

- **초급 (Easy)**: `maxTier === 1` 이고 `totalScore ≤ 450`
- **중급 (Medium)**: `maxTier === 2` (또는 `maxTier === 1` 이고 `totalScore > 450`)
- **상급 (Hard)**: `maxTier === 3`
- **전문가 (Expert)**: `maxTier === 4`
- **마스터 (Master)**: `maxTier === 5`

---

## 5. 4단계 코칭 힌트 시스템 (`Teach, Don't Spoil`)

힌트 엔진(`src/engine/hintBuilder.ts`)은 플레이어의 현재 입력 상태(`values`, `notes`)를 받아 **정답 스포일러 없이 스스로 원리를 깨닫게 하는 4단계 구조화 페이로드**를 생성합니다.

### 5.1 오기입 선행 점검 (Conflict / Wrong Entry Guard)
플레이어가 이미 정답(`solution`)과 다른 숫자를 확정해 두어 이후 논리가 성립하지 않는 경우, 엉뚱한 힌트를 생성하지 않고 **`WRONG_VALUE_DETECTED` 교정 힌트**를 우선 반환합니다:
- 1단계: *"현재 보드에 논리적 모순을 일으키는 숫자가 있습니다."*
- 2단계: 오류가 있는 행/열 구역 표시
- 3단계: 점검해야 할 셀 포커스 (정답 숫자는 아직 숨김)
- 4단계: 잘못 기입된 셀을 지워 올바른 추론 상태로 복구

### 5.2 `HintPayload` 인터페이스 규격

```typescript
export interface HintPayload {
  technique: TechniqueCode;
  techniqueNameKo: string;
  actionType: 'PLACE_DIGIT' | 'ELIMINATE_NOTES' | 'FIX_ERROR';
  /** 1~3단계에서는 클라이언트가 실수로라도 정답을 미리 그리지 않도록 단계별 표시 데이터 분리 */
  stages: {
    /** 1단계: 주목할 행/열/박스 유닛 및 대상 숫자 방향 제시 */
    stage1: {
      headline: string;          // 예: "2번 박스와 1행을 함께 살펴보세요."
      highlightUnits: UnitRef[]; // [{ type: 'box', index: 1 }, { type: 'row', index: 0 }]
    };
    /** 2단계: 기법의 근거가 되는 원인 셀(Focus Cells) 강조 */
    stage2: {
      headline: string;          // 예: "2번 박스 안에서 숫자 4가 들어갈 수 있는 칸을 찾아보세요."
      focusCells: number[];      // 보드 위 실선 SVG 링으로 표시할 셀 인덱스
      focusDigit?: number;
    };
    /** 3단계: 논리 기법 원리 상세 설명 (아직 보드 값 변경 없음, 스스로 입력 유도) */
    stage3: {
      techniqueTitle: string;    // 예: "교차 소거 (Pointing Pair)"
      explanation: string;       // 예: "2번 박스에서 후보 4는 모두 1행에만 놓여 있습니다. 따라서 1행의 다른 박스 칸에는 4가 들어갈 수 없습니다."
      chainLinks?: SvgLink[];    // X-Wing, XY-Wing 등의 시각적 연결 화살표/보조선
      targetCellsPreview: number[]; // 변화가 일어날 대상 셀 위치 암시
    };
    /** 4단계: 직접 적용 (사용자가 '적용하기'를 명시적으로 눌렀을 때만 실행) */
    stage4: {
      summary: string;           // 예: "1행 7열·9열에서 후보 4를 제거했습니다."
      placements: Array<{ cell: number; digit: number }>;
      eliminations: Array<{ cell: number; digitsMask: number }>;
    };
  };
}
```

> [!IMPORTANT]
> 플레이어가 **1~3단계 설명만 보고 보드에서 직접 숫자를 입력해 맞히면** 코칭 패널은 즉시 *"정확합니다!"* 피드백과 함께 자동으로 닫힙니다. 단, 1단계라도 힌트를 열람한 세션은 통계에서 `hintsUsed > 0`으로 기록되어 **순수 무힌트 완주(`Pure No-Hint Record`)**와 엄격히 구분됩니다.

---

## 6. 변형 스도쿠 확장 아키텍처 (`P3`)

엔진의 토폴로지 계층(`src/engine/topology.ts`)은 기본 27개 유닛(9행 + 9열 + 9박스)을 일반화된 `ConstraintUnit[]` 그래프로 추상화하여 변형 모드를 코드 중복 없이 수용합니다.

1. **대각선 스도쿠 (`X-Sudoku`)**
   - 주대각선 2개(`diagMain: [0,10,20,30,40,50,60,70,80]`, `diagAnti: [8,16,24,32,40,48,56,64,72]`)를 `ConstraintUnit`에 추가합니다.
   - 피어(Peer) 테이블에 대각선 이웃이 자동 편입되므로 기존의 `ExactSolver`, `Singles`, `Intersections`, `Subsets` 기법이 **코드 수정 없이 대각선 위에서도 그대로 동작**하고 힌트까지 자동 생성됩니다.
2. **킬러 스도쿠 (`Killer Sudoku`)**
   - `Cage { id: number; sum: number; cells: number[] }` 배열을 추가 제약으로 유지합니다.
   - 케이지 내 중복 금지(클리크 피어 추가)와 함께, 케이지 크기 $k$와 목표 합 $S$에 대해 가능한 숫자 조합 마스크(`KILLER_COMBINATIONS[k][S]`) 테이블로 불가능한 후보 비트를 자동 소거하는 `CageSumElimination` 기법을 파이프라인에 추가합니다.

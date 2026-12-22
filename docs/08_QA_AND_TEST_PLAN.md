# 08. QA 및 자동화 테스트 계획서 (QA & Test Plan)

---

## 1. 검증 철학 및 테스트 피라미드

스도쿠 게임에서 가장 치명적인 결함은 **① 풀 수 없거나 답이 두 개인 잘못된 퍼즐 출제**, **② 힌트가 엉뚱한 설명을 하거나 조기에 답을 스포일러하는 현상**, **③ 열심히 푼 진행 상황이 창 종료 후 날아가는 데이터 유실**, **④ 고해상도 모니터에서 격자선이 짝짝이로 보이는 렌더링 결함**입니다. 이를 3단계 테스트 피라미드로 방어합니다.

1. **Engine & Store Unit Tests (`Vitest`)**: 실행 시간 수 초 이내. 솔버 수학적 무결성, 15종 논리 기법 정확도, 시드 결정론, Undo/Redo 가역성, 백업 검증기를 전수 검사합니다.
2. **Browser E2E & Accessibility Tests (`Playwright` + `axe-core`)**: 실제 렌더링된 DOM/SVG 위에서 마우스·키보드 플레이, 4단계 힌트 UI, IndexedDB 새로고침 복원, 4종 테마 전환, 반응형 뷰포트 및 접근성을 자동 검증합니다.
3. **Native Desktop Verification (`Tauri 2 / Windows 11`)**: Rust 플러그인(`SQLite`, `window-state`) 연동과 FHD 100% / UHD 150% DPI 실측을 검증합니다.

---

## 2. 단위·통합 테스트 매트릭스 (`Vitest` — `tests/unit/`)

| 테스트 ID | 검증 대상 (`FR-*`) | 구체적 검증 시나리오 및 합격 기준 |
| :--- | :--- | :--- |
| **TC-UNIT-01** | `bitmask.ts` (`FR-CORE-01`) | `1~9` 비트 변환, `popcount9(0..511)` 전수 정확성, 피어 마스크 소거 연산 검증 |
| **TC-UNIT-02** | `exactSolver.ts` (`FR-CORE-01`) | 알려진 유일해 보드(`1` 반환), 빈 보드/다중해 보드(`2` 조기 반환), 규칙 모순/무해 보드(`0` 반환) 검증 |
| **TC-UNIT-03** | `techniques/*` (`FR-CORE-02,03`) | `Full House`, `Naked/Hidden Single`, `Pointing Pair`, `Box/Line`, `Naked/Hidden Pair·Triple`, `X-Wing`, `XY-Wing`, `Swordfish` 각각의 표준 골든 보드에서 정확한 타겟 셀과 소거 후보 마스크 반환 확인 |
| **TC-UNIT-04** | `logicalSolver.ts` (`FR-CORE-03`) | 초급~마스터 대표 퍼즐 채점 시 등급 역전 없이 목표 `Difficulty`로 일관되게 분류되는지 확인 |
| **TC-UNIT-05** | `generator.ts` (`FR-CORE-01,04`) | 생성된 퍼즐의 180° 회전 대칭 성립 여부, `countSolutions === 1`, `logicalSolver.solved === true` 전수 통과 |
| **TC-UNIT-06** | `prng.ts` (`FR-CORE-06`, `FR-MODE-02`) | `daily:classic:2026-12-23:hard` 시드로 50회 생성 시 초기 `givens` 81자가 100% 동일한지 검증 |
| **TC-UNIT-07** | `hintBuilder.ts` (`FR-HINT-01`) | **스포일러 방지 불변식**: `stage1`, `stage2`, `stage3` 객체 어디에도 확정 정답 숫자(`stage4.placements`)가 평문 노출되지 않는지 검증 |
| **TC-UNIT-08** | `hintBuilder.ts` (`FR-HINT-02`) | 플레이어가 오답 숫자를 하나 기입한 보드에서 `hintBuilder` 호출 시 일반 기법 대신 `FIX_ERROR` 교정 힌트가 최우선 반환되는지 검증 |
| **TC-UNIT-09** | `useGameStore.ts` (`FR-PLAY-03,04`) | 빈칸 주변 5개 셀에 메모 `7`을 적어둔 뒤 해당 칸에 `7`을 확정 입력하면 주변 메모 `7`이 자동 소거되고, `undo()` 호출 시 5개 셀의 메모 `7`이 모두 정확히 되살아나는지 검증 |
| **TC-UNIT-10** | `useStatsStore.ts` (`FR-HINT-03`) | 힌트를 1단계만 열어보고 직접 푼 세션(`hintsUsed = 1, directReveals = 0`)이 순수 무힌트 최단 기록(`pureBestSec`)을 덮어쓰지 않는지 검증 |
| **TC-UNIT-11** | `repository.ts` (`FR-DATA-03`) | 버전 불일치·필드 누락·잘못된 81자 문자열이 섞인 손상 JSON `importBackupBundle` 호출 시 예외 반환 및 기존 저장 데이터 무손실 확인 |
| **TC-UNIT-12** | `variants/*` (`FR-MODE-04`) | 대각선 스도쿠에서 대각선 중복 위반 감지 및 킬러 스도쿠 케이지 목표 합계 불일치 시 완료 판정 거부 확인 |

---

## 3. E2E · 반응형 · 접근성 테스트 매트릭스 (`Playwright` — `tests/e2e/`)

| 테스트 ID | 검증 대상 (`FR-*`) | 자동화 시나리오 및 합격 기준 |
| :--- | :--- | :--- |
| **TC-E2E-01** | 키보드 완주 플로우 (`FR-PLAY-02`) | 테스트용 고정 시드 퍼즐 로드 → 마우스 없이 방향키, `1~9`, `N`(메모), `Backspace`, `Ctrl+Z`만으로 마지막 칸까지 채워 `VictoryModal` 등장 확인 |
| **TC-E2E-02** | `Digit-First` 연속 입력 (`FR-PLAY-01,06`) | 숫자 패드 `5` 고정 잠금 → 빈칸 3곳 연속 클릭 시 `5` 입력 확인 → 보드에 `5`가 9개 모두 채워지면 숫자 패드 `5`가 완료(`✓`) 상태로 전환되는지 확인 |
| **TC-E2E-03** | 4단계 코칭 힌트 UI (`FR-HINT-01`) | `[힌트]` 클릭 → 1단계 구역 강조 → `[다음 단계]` 2단계 SVG 포커스 링 렌더링 → 3단계 기법 설명 표시(보드 값 불변 확인) → 4단계 `[적용]` 클릭 시에만 보드 반영 확인 |
| **TC-E2E-04** | 즉시 자동 저장 & 복원 (`FR-DATA-01`) | 숫자 3개 기입 및 메모 2개 작성 직후 대기 없이 즉시 `page.reload()` → 이어하기 보드에서 입력 숫자·메모·경과 시간 복원 확인 |
| **TC-E2E-05** | 오늘의 스도쿠 & 달력 (`FR-MODE-02`) | 오늘의 스도쿠 진입 → 완주 후 `DailyCalendarModal`에 오늘 날짜 완료 스탬프 및 연속 일수(`1일`) 표시 확인 |
| **TC-E2E-06** | 4종 테마 & 콘솔 클린 (`FR-UI-01`) | `Editorial Paper` → `Minimal Clean` → `Starry Midnight` → `Pine Ink` 순차 전환 시 보드 상태 유지 및 `pageerror` / `console.error` `0건` 확인 |
| **TC-E2E-07** | 정수 `px` 보드 & 다중 뷰포트 (`FR-UI-02,03`) | `1920×1080`, `1280×860`, `960×800`, `390×844` 4개 뷰포트에서 81개 모든 셀의 `getBoundingClientRect()` 폭·높이가 동일한 정수(오차 `≤ 0.5px`)이고 가로 스크롤바·잘림이 없는지 검증 |
| **TC-E2E-08** | 색약 비색상 단서 & ARIA (`FR-UI-04,05`) | 중복 숫자 입력 시 충돌 셀에 `!` 경고 배지 DOM 노출 확인 + `@axe-core/playwright` 스캔 `critical`/`serious` 위반 `0건` 확인 |

---

## 4. 표준 검증 명령어 규격 (`package.json` 기준)

구현 단계(`P0` 이후)에서 모든 커밋·푸시 전 아래 명령어를 순서대로 실행해 통과를 확인합니다.

```powershell
# 1. TypeScript 엄격 타입 검사
pnpm typecheck

# 2. 코어 엔진·상태·저장소 단위 테스트
pnpm test:unit

# 3. 프로덕션 프론트엔드 번들 빌드 검증
pnpm build

# 4. Playwright 브라우저 E2E 및 접근성 검증
pnpm test:e2e

# 5. Tauri 2 (Rust) 호스트 정적 검사 및 컴파일 확인
cargo check --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
```

---

## 5. 출고 전 최종 체크리스트 (Release Readiness Checklist)

- [ ] 모든 단위 테스트(`TC-UNIT-*`) 및 E2E 테스트(`TC-E2E-*`) 100% 통과
- [ ] Windows 11 FHD(`100%`) 및 UHD(`150%`) 환경에서 Tauri 네이티브 창 기동, 창 크기/위치 재실행 복원 확인
- [ ] 오프라인(네트워크 차단) 상태에서 앱 실행, 새 퍼즐 생성, 오늘의 스도쿠, 사운드 합성, SQLite 저장/복원 100% 정상 동작 확인
- [ ] 음소거 토글 및 `prefers-reduced-motion` 활성화 시 사운드 무발음·모션 축소 즉시 반영 확인
- [ ] `git status` 워킹 트리 클린 상태 및 GitHub Issue 체크리스트 완료 확인

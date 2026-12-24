# 00. 개발 실행 안내서 (Start Here)

> 설계 v1.2 · Windows 11 데스크톱(Tauri 2) 및 Chromium 계열 웹 · 한국어, 영어, 중국어 간체, 일본어
> P0~P8을 구현했습니다. 실제로 확인한 결과와 남은 확인은 [QA 문서 8장](08_QA_AND_TEST_PLAN.md)에 있습니다.

## 1. 작업 시작 방법

1. 사용자 요청과 적용되는 AGENTS.md를 확인하고 현재 브랜치와 미커밋 변경을 확인합니다. 이 문서 자체는 구현, 외부 의존성 설치, GitHub 작업, 브랜치 변경, 커밋, 푸시 또는 배포를 승인하지 않습니다.
2. [제품 명세](01_PRODUCT_SPEC.md)에서 해당 요구사항을 찾고 [로드맵](07_IMPLEMENTATION_ROADMAP.md)에서 선행 단계와 완료 기준을 확인합니다. `P0~P8`은 개발 순서이고 `G0~G8`은 검증 기준입니다. 완료 기준마다 별도의 사용자 승인 절차를 두지 않습니다.
3. 첫 구현은 P0부터 시작합니다. 빈 저장소에서 모든 예정 파일을 미리 생성하지 않습니다. 현재 단계에 필요한 모듈과 테스트를 함께 추가하고, 실제 실행 결과와 미검증 항목을 구분해 보고합니다.
4. 기본 작업 위치는 현재 브랜치입니다. 이슈 생성, 브랜치 작업, 커밋·푸시, PR, 외부 배포는 명시적 요청 범위에서만 진행합니다. 전역 정책에 따라 런타임 의존성 추가와 주요 구조 변경은 착수 전에 확인합니다.

## 2. 설계 기준과 문서별 책임

같은 규칙이 여러 곳에 등장하면 아래 담당 문서의 상세 정의를 따릅니다. 규칙 변경 시 제품 요구사항, 단계별 완료 기준, 대응 테스트를 함께 맞춥니다.

| 파일 | 핵심 주제 | 주요 적용 단계 |
| :--- | :--- | :--- |
| [00_START_HERE.md](00_START_HERE.md) | 진행 방식과 문서별 책임 | 전체 |
| [01_PRODUCT_SPEC.md](01_PRODUCT_SPEC.md) | 사용자 시나리오, 요구사항 ID와 범위 | 전체 |
| [02_ARCHITECTURE.md](02_ARCHITECTURE.md) | 상태 전이, 입력 처리, Worker 경계 | P0~P5 |
| [03_PUZZLE_ENGINE_AND_HINTS.md](03_PUZZLE_ENGINE_AND_HINTS.md) | 후보·기법·출제·코칭·옹이와 나이테 규칙 | P1·P3·P4·P6~P8 |
| [04_UI_UX_AND_DESIGN_SYSTEM.md](04_UI_UX_AND_DESIGN_SYSTEM.md) | 화면 구성, DPI, 입력, 테마, 접근성 | P2~P6 |
| [05_AUDIO_AND_MOTION_SPEC.md](05_AUDIO_AND_MOTION_SPEC.md) | 모션 시간과 음향 파라미터 | P4 |
| [06_DATA_AND_STORAGE.md](06_DATA_AND_STORAGE.md) | 저장 계약, 통계 산식, 백업·복구 | P2~P8 |
| [07_IMPLEMENTATION_ROADMAP.md](07_IMPLEMENTATION_ROADMAP.md) | 작업 순서, 요구사항별 인수 조건 | 전체 |
| [08_QA_AND_TEST_PLAN.md](08_QA_AND_TEST_PLAN.md) | 테스트 ID, 실패 사례, 측정 조건 | 전체 |
| [09_DESIGN_REVIEW.md](09_DESIGN_REVIEW.md) | 설계 가정의 실험 결과와 결정 이유 | 참고 |
| [10_GOOGLE_LOGIN_SETUP.md](10_GOOGLE_LOGIN_SETUP.md) | 게임을 만드는 쪽이 한 번 하는 구글 등록 | P7 |
| [11_FIT_PUZZLE_DESIGN.md](11_FIT_PUZZLE_DESIGN.md) | 맞춤 판을 고르는 규칙과 근거, [화면 시안](design/fit-puzzle.html) | P6 |
| [12_PUBLIC_RELEASE_PLAN.md](12_PUBLIC_RELEASE_PLAN.md) | 공개, 자동 업데이트, 네 언어의 설계와 배포 절차 | 공개 |
| [design/screens.html](design/screens.html) | 홈·플레이·완주·숲길 화면 시안. 배치와 색의 기준이며 수치 규칙은 04를 따름 | P2·P4·P6 |

## 3. 반드시 지킬 원칙

- 출제 전에 유일해와 논리 완주를 별도로 검증합니다. 판정 불가나 생성 실패를 정상 출제로 처리하지 않습니다.
- 메모가 비어 있거나 틀려도 올바른 힌트를 제공합니다. 1~3단계는 읽고 직접 시도할 수 있게 하고 자동 변경은 4단계에서만 실행합니다.
- 한 동작의 숫자·메모·논리 후보 변경은 함께 되돌립니다. 이미 열람한 힌트와 실수 이력은 유지합니다.
- 첫 실행에도 준비된 문제를 제공합니다. 생성 작업이 플레이와 힌트 요청을 지연시키지 않게 하고 실제 지연 시간을 측정합니다.
- 다른 모드로 이동해도 진행 상황을 보존합니다. 저장을 요청한 상태와 저장이 끝난 상태를 구분합니다.
- 키보드만으로 완주할 수 있어야 합니다. 작은 창, 고DPI, 색각 차이, 모션 축소 환경을 첫 보드부터 고려합니다.
- 실력 평가는 관찰된 입력·연습 결과만 사용합니다. 엔진의 풀이 경로를 사용자가 실제로 사용한 기술로 간주하지 않습니다.
- 재미 요소를 추가하기 전에 지금 화면에서 뺄 것이 있는지 먼저 봅니다. 새 보상, 배지, 알림은 옹이·나이테·숲길·세 도장·칭호 중 하나를 더 좋게 만들 때만 추가합니다.
- 정답 여부를 간접적으로 알려 주는 연출을 넣지 않습니다. 결정적 한 수와 옹이 통과는 완주 화면에서만 보여 줍니다.

## 4. 개발 환경

```text
제품명             Sonamu Sudoku (소나무 스도쿠)
원격 저장소        https://github.com/SonamuHobby/Sudoku (Private)
로컬 워크스페이스  D:\MyCode\myhobby\Sudoku
앱 식별자          com.sonamuhobby.sudoku
프론트엔드         React 19, TypeScript 5.x, Vite, Zustand, 일반 CSS(변수 토큰, 스프링은 linear() 이징)
저장소             IndexedDB (웹과 Windows 공통)
글꼴               Pretendard(화면 글자), 마루 부리(보드 숫자·제품명). 앱에 포함하고 외부에서 내려받지 않음
데스크톱 호스트    Tauri 2 (Rust stable, WebView2, tauri-plugin-window-state). 버전은 src-tauri/Cargo.lock
패키지 매니저      pnpm 10.x (Node.js 24 LTS 이상)
테스트 도구        Vitest (단위/통합), Playwright + @axe-core/playwright (E2E/접근성)
대상 OS / 화면     Windows 11 (100·125·150·200%) 및 최신 Chromium/Edge 웹
```

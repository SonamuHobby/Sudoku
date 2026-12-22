# Sonamu Sudoku (소나무 스도쿠)

> **종이 퍼즐의 단정한 조판 감성과 현대적인 손맛, 그리고 논리적 추론 실력이 성장하는 코칭 경험을 담은 프리미엄 스도쿠 스튜디오**  
> Windows 11 네이티브 데스크톱(`Tauri 2`) & 웹 브라우저 겸용 · `TypeScript + React 19`

---

## 핵심 지향점

1. **추측(찍기) 없는 100% 논리 퍼즐 엔진**
   - 단순 빈칸 개수가 아니라 인간 풀이 기법(`Full House`, `Naked/Hidden Single`, `Pointing Pair`, `Box/Line Reduction`, `Naked/Hidden Pair·Triple`, `X-Wing`, `XY-Wing`, `Swordfish`) 시뮬레이션으로 **5단계 실제 체감 난이도**를 정밀 판정하고 **유일해(Unique Solution)**를 보장합니다.
2. **생각하는 재미를 지키는 4단계 코칭 힌트**
   - 정답 숫자를 곧바로 노출해 퍼즐의 재미를 깨뜨리지 않습니다. **① 주목할 구역 안내 → ② 후보·관계 포커스 → ③ 논리 기법 원리 설명(스스로 풀 기회) → ④ 직접 적용/공개**의 4단계로 분리하며, 무힌트 완주 기록을 별도로 보존합니다.
3. **장시간 집중해도 눈이 편안한 4종 감성 테마**
   - `Editorial Paper`(인쇄 종이와 먹색 잉크), `Minimal Clean`(모던 라이트), `Starry Midnight`(야간 저피로 다크), `Pine Ink`(소나무 딥 세이지 & 웜 크림) 테마와 색약 친화 비색상 단서를 함께 제공합니다.
4. **절제되면서도 경쾌한 손맛 (Motion & Procedural Audio)**
   - 스프링 물리 기반 숫자 착지감, 행·열·3×3 박스 완성 시 순차 물결(Ripple) 연출, 외부 오디오 파일 없이 `Web Audio API`로 실시간 합성하는 부드러운 타건음·펜타토닉 완성 화음을 제공합니다.
5. **Windows 고해상도 데스크톱 최적화 & 즉시 이어하기**
   - FHD(`1920×1080 @ 100%`)부터 UHD(`3840×2160 @ 150%`)까지 선 번짐 없는 정수 `px` 보드 렌더링과 셀 입력 단위의 즉시 자동 저장(`SQLite` / `IndexedDB` 듀얼 어댑터)을 지원합니다.

---

## 설계 문서 패키지 (`/docs`)

구현 전 아키텍처, 알고리즘, UI/UX 토큰, 저장소 스키마, 단계별 승인 게이트를 `/docs` 아래에 체계화했습니다. 개발 및 검증은 아래 문서 순서를 기준으로 진행합니다.

| 문서 | 핵심 내용 |
| :--- | :--- |
| [docs/00_START_HERE.md](docs/00_START_HERE.md) | 전체 진행 방식, 문서 색인, 7대 핵심 개발 원칙, 환경 기준 |
| [docs/01_PRODUCT_SPEC.md](docs/01_PRODUCT_SPEC.md) | 제품 목표, 사용자 시나리오, 기능 요구사항(`FR-*`), 제외 범위 |
| [docs/02_ARCHITECTURE.md](docs/02_ARCHITECTURE.md) | Tauri 2 · React · Web Worker · Dual Storage 계층 아키텍처 및 상태 머신 |
| [docs/03_PUZZLE_ENGINE_AND_HINTS.md](docs/03_PUZZLE_ENGINE_AND_HINTS.md) | 9-bit 비트마스크 솔버, 대칭 생성기, 난이도 평가 수식, 4단계 힌트 및 변형 모드 |
| [docs/04_UI_UX_AND_DESIGN_SYSTEM.md](docs/04_UI_UX_AND_DESIGN_SYSTEM.md) | 반응형 레이아웃, 4종 테마 디자인 토큰, 입력·단축키 체계, 접근성 규격 |
| [docs/05_AUDIO_AND_MOTION_SPEC.md](docs/05_AUDIO_AND_MOTION_SPEC.md) | `Motion` 물리 애니메이션 타임라인 및 `Web Audio API` 프로시저럴 음향 명세 |
| [docs/06_DATA_AND_STORAGE.md](docs/06_DATA_AND_STORAGE.md) | `SQLite` / `IndexedDB` 스키마, 마이그레이션, 자동 저장·JSON 백업 무결성 |
| [docs/07_IMPLEMENTATION_ROADMAP.md](docs/07_IMPLEMENTATION_ROADMAP.md) | `P0`~`P6` 단계별 구현 작업 계약 및 완료 승인 게이트(`G0`~`G6`) |
| [docs/08_QA_AND_TEST_PLAN.md](docs/08_QA_AND_TEST_PLAN.md) | `Vitest` · `Playwright` · `axe` · 고DPI · Tauri 네이티브 빌드 검증 계획 |

---

## 기술 스택 요약

| 영역 | 채택 기술 | 역할 |
| :--- | :--- | :--- |
| **언어** | `TypeScript 5.x` (Frontend/Core) · `Rust` (Host) | 타입 안전 퍼즐 코어 및 Tauri 네이티브 호스트 |
| **UI / 상태** | `React 19` + `Vite` + `Zustand` | 고응답성 선언형 보드 UI 및 도메인별 상태 분리 |
| **스타일 / 모션** | `Tailwind CSS v4` + `Motion` | CSS 변수 기반 4종 테마 토큰 및 스프링 물리 연출 |
| **데스크톱** | `Tauri 2` (`sql`, `window-state`) | 저용량 Windows `.exe` 패키징, 창 상태 복원, 로컬 SQLite |
| **데이터 저장** | `SQLite` (Desktop) / `IndexedDB` (Web Fallback) | 런타임 자동 감지 Dual Storage Adapter |
| **사운드** | `Web Audio API` | 무에셋 실시간 프로시저럴 효과음 합성 |
| **자동화 검증** | `Vitest` + `Playwright` + `@axe-core/playwright` | 엔진 단위 검증, E2E 상호작용, 접근성 및 반응형 테스트 |

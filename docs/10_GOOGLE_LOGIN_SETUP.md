# 10. 구글 로그인 준비

이 문서는 게임을 하는 방법이 아니라, 게임을 만드는 쪽이 처음 한 번만 하는 준비입니다. 게임을 하는 사람은 첫 화면에서 `구글로 로그인`만 누르면 됩니다.

구글은 등록한 앱에만 로그인을 열어 줍니다. 등록 정보를 넣지 않고 만든 앱에서는 로그인을 눌러도 등록하지 않은 앱이라고 알리고, 나머지는 그대로 됩니다. 회사 계정은 관리자가 막아 두었을 수 있으므로 개인 구글 계정으로 합니다. 화면의 메뉴 이름은 조금 다를 수 있습니다.

## 1. 구글에 등록하기

구글 계정이 있는 누구나 로그인하도록 `외부`로 등록하고 게시합니다. 2026-12-24에 `sonamu-sudoku-518701` 프로젝트로 등록을 마쳤으므로, 처음부터 다시 만들 때만 아래를 따릅니다.

앱을 게시하려면 홈페이지와 개인정보처리방침이 먼저 인터넷에 있어야 합니다. 이 게임은 [sudoku.sonamudev.com](https://sudoku.sonamudev.com)을 쓰고, 원본은 `site/`에 있습니다. 도메인은 [Search Console](https://search.google.com/search-console)에서 같은 구글 계정으로 확인합니다.

1. [새 프로젝트](https://console.cloud.google.com/projectcreate)를 만듭니다. 이어지는 화면마다 위쪽 프로젝트가 이것인지 봅니다.
2. [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com)에서 `사용`을 누릅니다. 켜지 않으면 브라우저에서는 로그인했다고 나오지만 게임에서는 저장 기능이 꺼져 있다고 알립니다.
3. [Google 인증 플랫폼](https://console.cloud.google.com/auth/overview)에서 시작하고 대상은 `외부`로 합니다.
4. [브랜딩](https://console.cloud.google.com/auth/branding)에 홈페이지, 개인정보처리방침(`/privacy`), 승인된 도메인 `sonamudev.com`을 넣습니다. 도메인을 빠뜨리면 저장되지 않습니다. 서비스 약관은 비워 둡니다.
5. [데이터 액세스](https://console.cloud.google.com/auth/scopes)에 `https://www.googleapis.com/auth/drive.appdata` 하나만 넣습니다.
6. [클라이언트](https://console.cloud.google.com/auth/clients)에서 `데스크톱 앱`을 만들고 바로 **JSON 다운로드**를 누릅니다. 이 파일은 이때만 온전히 받을 수 있습니다.
7. [대상](https://console.cloud.google.com/auth/audience)에서 `앱 게시`를 누릅니다. 테스트 상태로 두면 정해 둔 사람만 쓸 수 있고 7일마다 로그인이 풀립니다.
8. 브랜딩으로 돌아가 `브랜딩 확인`을 받습니다. 받기 전에는 로그인 화면에 게임 이름 대신 도메인이 나올 수 있습니다.

### 등록을 바꿀 때

앱 전용 공간은 등록마다 따로라, 새 등록의 앱은 예전 등록으로 저장한 기록을 보지 못합니다. 기록이 PC에 남아 있으면 새 등록으로 로그인할 때 다시 올라갑니다. 그래서 바꾸기 전에 백업을 만들고, **예전 앱에서 로그아웃하지 않은 채** 새 앱을 설치해 로그인합니다.

2026-12-23까지는 `개인용` 등록을 썼습니다. 만든 계정 하나로만 로그인할 수 있고 `외부`로 바꿀 수 없어 새로 등록했습니다.

## 2. 앱에 넣기

내려받은 파일을 `src-tauri\google-client.json`으로 저장하고 앱을 만듭니다.

```powershell
pnpm tauri build
```

다른 등록으로 시험할 때는 파일을 바꾸지 않고 환경 변수 `SUDOKU_GOOGLE_CLIENT`에 그 JSON의 위치를 넣어 만듭니다.

이 파일은 `.gitignore`에 있어 저장소에 올라가지 않습니다. 데스크톱 앱의 클라이언트 보안 비밀번호는 실행 파일에서 꺼낼 수 있어 구글도 비밀로 여기지 않습니다. 이 값만으로는 누구의 기록도 볼 수 없고, 사용자가 브라우저에서 직접 허용해야 합니다. 그래도 공개된 곳에는 올리지 않습니다.

## 3. 그만 쓰기

- 한 PC에서만 그만두려면 설정의 `내 계정`에서 `로그아웃`을 누릅니다. 계정에 저장한 뒤 그 PC의 기록을 비웁니다.
- 구글에 둔 기록을 지우려면 구글 드라이브 웹의 설정에서 `앱 관리`를 열고 소나무 스도쿠의 숨겨진 앱 데이터를 삭제합니다. 로그인한 PC가 있으면 그 PC의 기록이 다시 올라갑니다.
- 구글 계정의 서드 파티 연결에서 접근 권한을 지우면 모든 PC의 로그인이 풀립니다.

## 근거

- [앱 전용 데이터](https://developers.google.com/workspace/drive/api/guides/appdata): 이 앱만 볼 수 있는 숨은 공간입니다.
- [드라이브 권한의 종류](https://developers.google.com/workspace/drive/api/guides/api-specific-auth): `drive.appdata`는 민감하지 않은 권한입니다.
- [개인용 등록](https://support.google.com/cloud/answer/15549945?hl=en): 만든 계정만 쓸 수 있고, 인증 절차와 7일 제한이 없습니다. 한 번 정하면 바꿀 수 없습니다.
- [게시 단추가 꺼져 있던 사례](https://discuss.google.dev/t/cannot-publish-due-to-error-message-your-apps-oauth-configuration-is-incomplete-you-must-enter-the-missing-information-to-proceed-please-visit-the-branding-page-to-finish-configuring-your-app-even-though-all-required-fields-are-complete/392229): 홈페이지, 개인정보처리방침, 도메인을 채워 해결했다는 사용자 글입니다.
- [인증 절차가 필요한 경우](https://support.google.com/cloud/answer/13463073): 민감하지 않은 권한만 쓰는 앱에는 필수가 아닙니다.
- [데스크톱 앱의 로그인](https://developers.google.com/identity/protocols/oauth2/native-app): 브라우저, 이 PC의 주소, PKCE를 씁니다.
- [토큰의 만료](https://developers.google.com/identity/protocols/oauth2): 테스트 상태에서는 7일, 그 밖에는 6개월 동안 쓰지 않으면 끝납니다.

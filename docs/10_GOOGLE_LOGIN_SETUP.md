# 10. 구글 로그인 준비

이 문서는 게임을 하는 방법이 아니라, 게임을 만드는 쪽이 처음 한 번만 하는 준비입니다. 게임을 하는 사람은 첫 화면에서 `구글로 로그인`만 누르면 됩니다.

구글은 등록한 앱에만 로그인을 열어 줍니다. 등록 정보를 넣지 않고 만든 앱에서는 로그인을 눌러도 등록하지 않은 앱이라고 알리고, 나머지는 그대로 됩니다. 회사 계정은 관리자가 막아 두었을 수 있으므로 개인 구글 계정으로 합니다. 화면의 메뉴 이름은 조금 다를 수 있습니다.

## 1. 구글에 등록하기

혼자 쓰는 앱을 위한 `개인용`(Personal) 등록을 씁니다. 홈페이지나 앱 게시가 필요 없고, 7일마다 로그인이 풀리지도 않습니다. 대신 **등록한 구글 계정 하나로만 로그인할 수 있습니다.**

1. [개인용 등록 화면](https://console.cloud.google.com/auth/overview/personal)을 엽니다. 게임에 로그인할 바로 그 구글 계정이어야 합니다.
2. 프로젝트는 새로 만들고, 애플리케이션 유형은 `데스크톱 앱`으로 합니다. 약관에 동의하면 `계속`을 누릅니다.
3. 바로 뜨는 창에서 **JSON 다운로드**를 누릅니다. 이 파일은 이때만 온전히 받을 수 있습니다. 못 받았으면 [클라이언트](https://console.cloud.google.com/auth/clients)에서 데스크톱 앱을 하나 더 만듭니다.
4. [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) 화면에서 위쪽 프로젝트를 방금 만든 것으로 바꾸고 `사용`을 누릅니다. 켜지 않으면 브라우저에서는 로그인했다고 나오지만 게임에서는 저장 기능이 꺼져 있다고 알립니다.

### 다른 사람도 로그인하게 하려면

개인용은 나중에 바꿀 수 없으므로 `외부`로 새로 등록해야 합니다. 테스트 상태에서는 정해 둔 사람만 쓸 수 있고 7일마다 로그인이 풀립니다. 이를 피하려면 `앱 게시`를 해야 하는데, 앱 이름과 이메일만 채운 상태에서는 단추가 켜지지 않았습니다(2026-12-23). 본인 도메인의 홈페이지와 개인정보처리방침 주소를 브랜딩 페이지에 넣어 켰다는 사례가 있습니다.

## 2. 앱에 넣기

내려받은 파일을 `src-tauri\google-client.json`으로 저장하고 앱을 만듭니다.

```powershell
pnpm tauri build
```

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

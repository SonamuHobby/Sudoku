; 이전 버전이 있으면 지울지 묻지 않고 바로 덮어쓴다. 처음 설치하거나 더 낮은 버전을 설치할 때는
; Tauri의 기본 화면을 그대로 쓴다.
;
; 모든 안내 화면은 PassiveMode에서 건너뛰고, UpdateMode에서는 지우지 않고 덮어쓰며 바로 가기도 그대로 둔다.
;
; 게임이 스스로 업데이트할 때는 여기서 아무것도 하지 않는다. /P로 열면 아래 함수가 바로 끝나고,
; /S로 열면 화면이 없어 함수가 불리지 않는다. 다시 켜는 것은 Tauri가 /R을 보고 한 번만 한다.

!define MUI_CUSTOMFUNCTION_GUIINIT UpdateInPlace
Var Overwriting

; 위의 두 변수가 선언된 뒤에 놓이는 자리라 함수를 여기에 둔다.
!macro NSIS_HOOK_PREFINISHPAGE
  Function UpdateInPlace
    ${IfThen} $PassiveMode = 1 ${|} Return ${|}
    ReadRegStr $ExistingVersion SHCTX "${UNINSTKEY}" "DisplayVersion"
    ${IfThen} $ExistingVersion == "" ${|} Return ${|}
    nsis_tauri_utils::SemverCompare "${VERSION}" $ExistingVersion
    Pop $VersionCompareResult
    ${If} $VersionCompareResult >= 0
      StrCpy $Overwriting 1
      StrCpy $PassiveMode 1
      StrCpy $UpdateMode 1
    ${EndIf}
  FunctionEnd
!macroend

; PassiveMode에서는 켜져 있는 게임을 묻지 않고 끄므로, 복사하는 동안만 풀어 닫아도 되는지 묻게 한다.
!macro NSIS_HOOK_PREINSTALL
  ${IfThen} $Overwriting = 1 ${|} StrCpy $PassiveMode 0 ${|}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ${If} $Overwriting = 1
    StrCpy $PassiveMode 1
    nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" ""
  ${EndIf}
!macroend

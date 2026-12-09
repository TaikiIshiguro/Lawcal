; =====================================================================
; Lawcal インストーラー／アンインストーラーの追加処理（Tauri の NSIS フック）
;
; 1. 既にインストールされている場合、このインストーラーの方が新しいバージョンのときだけインストールする
; 2. 「すべてのユーザー」にインストールした場合、data フォルダに一般ユーザーの書き込み権限を付ける
; 3. アンインストール時は、保存データ（data フォルダ・WebView2 のキャッシュ）もすべて削除する
;    ただし、バージョンアップのために旧バージョンをアンインストールする場合はデータを残す
; =====================================================================

; インストーラーの画面が表示される直前にバージョンを確認する
!define MUI_CUSTOMFUNCTION_GUIINIT LawcalOnGuiInit
; インストーラーの画面が閉じるとき（完了・キャンセルとも）
!define MUI_CUSTOMFUNCTION_GUIEND LawcalOnGuiEnd

; このファイルは Tauri のテンプレート内で VERSION・UNINSTKEY の定義より前に読み込まれるため、
; 関数内で使う値はここで定義する（バージョンは tauri.conf.json から読み取る）
!searchparse /file "${__FILEDIR__}\..\tauri.conf.json" '"version": "' LAWCAL_VERSION '"'
!define LAWCAL_UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Lawcal"

; バージョンアップ中であることを旧バージョンのアンインストーラーに伝える目印ファイル
!define LAWCAL_UPGRADE_MARKER "data\.lawcal-upgrading"

Var LawcalOldDir
Var LawcalUpgrade

; インストール済みのバージョンを確認する。新しくなければ中止する。
; バージョンアップなら $LawcalUpgrade = 1、旧バージョンのフォルダを $LawcalOldDir に入れる
Function LawcalCheckVersion
  StrCpy $LawcalOldDir ""
  StrCpy $LawcalUpgrade 0
  ; 現在のユーザー用・すべてのユーザー用の両方を確認する
  ${ForEach} $R9 0 1 + 1
    ${If} $R9 = 0
      ReadRegStr $R0 HKCU "${LAWCAL_UNINSTKEY}" "DisplayVersion"
      ReadRegStr $R2 HKCU "${LAWCAL_UNINSTKEY}" "UninstallString"
    ${Else}
      ReadRegStr $R0 HKLM "${LAWCAL_UNINSTKEY}" "DisplayVersion"
      ReadRegStr $R2 HKLM "${LAWCAL_UNINSTKEY}" "UninstallString"
    ${EndIf}
    ${If} $R0 != ""
      nsis_tauri_utils::SemverCompare "${LAWCAL_VERSION}" $R0
      Pop $R1
      ${If} $R1 <> 1
        MessageBox MB_ICONINFORMATION|MB_OK "Lawcal バージョン $R0 がすでにインストールされています。$\r$\n$\r$\nこのインストーラー（バージョン ${LAWCAL_VERSION}）は、インストール済みのものより新しくないため、インストールを中止します。" /SD IDOK
        Quit
      ${EndIf}
      ; 旧バージョンのフォルダ（UninstallString の "…\uninstall.exe" から取り出す）
      StrCpy $R3 $R2 1
      ${If} $R3 == '"'
        StrCpy $R2 $R2 "" 1
        StrCpy $R2 $R2 -1
      ${EndIf}
      ${GetParent} $R2 $LawcalOldDir
      StrCpy $LawcalUpgrade 1
    ${EndIf}
  ${Next}
FunctionEnd

Function LawcalOnGuiInit
  Call LawcalCheckVersion
  ; バージョンアップの場合は、旧バージョンのアンインストーラーがデータを消さないよう目印を置く
  ${If} $LawcalUpgrade = 1
  ${AndIf} $LawcalOldDir != ""
  ${AndIf} ${FileExists} "$LawcalOldDir\data\*.*"
    FileOpen $R6 "$LawcalOldDir\${LAWCAL_UPGRADE_MARKER}" w
    FileClose $R6
  ${EndIf}
FunctionEnd

Function LawcalOnGuiEnd
  ${If} $LawcalOldDir != ""
    Delete "$LawcalOldDir\${LAWCAL_UPGRADE_MARKER}"
  ${EndIf}
FunctionEnd

!macro NSIS_HOOK_PREINSTALL
  ; 画面を表示しないインストール（/S）の場合もバージョンを確認する
  ${If} ${Silent}
    Call LawcalCheckVersion
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  CreateDirectory "$INSTDIR\data"
  Delete "$INSTDIR\${LAWCAL_UPGRADE_MARKER}"
  ; すべてのユーザー用（Program Files）の場合、一般ユーザー（Users: S-1-5-32-545）が data に書き込めるようにする
  ${If} $MultiUser.InstallMode == "AllUsers"
    nsExec::Exec 'icacls "$INSTDIR\data" /grant *S-1-5-32-545:(OI)(CI)M /T /Q'
    Pop $R0
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ; バージョンアップ中（/UPDATE または目印ファイルあり）はデータを残す
  ${If} $UpdateMode <> 1
  ${AndIfNot} ${FileExists} "$INSTDIR\${LAWCAL_UPGRADE_MARKER}"
    ; 法令データ・ブックマーク等のユーザーデータ
    RMDir /r "$INSTDIR\data"
    ; WebView2 のキャッシュ等（アンインストールを実行したユーザーの分）
    SetShellVarContext current
    RMDir /r "$LOCALAPPDATA\${BUNDLEID}"
    RMDir /r "$APPDATA\${BUNDLEID}"
    RMDir "$INSTDIR"
  ${EndIf}
!macroend

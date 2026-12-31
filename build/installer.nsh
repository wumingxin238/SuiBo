; Explorer context-menu integration for the per-user 随播 installation.
; Only verbs owned by SuiBo are written; file associations are never changed.
!macro SuiBoWritePlayVerb ROOTKEY KEYPATH ICONPATH COMMAND
  WriteRegStr ${ROOTKEY} "${KEYPATH}" "MUIVerb" "用随播播放"
  WriteRegStr ${ROOTKEY} "${KEYPATH}" "Icon" "${ICONPATH},0"
  WriteRegStr ${ROOTKEY} "${KEYPATH}" "NeverDefault" ""
  WriteRegStr ${ROOTKEY} "${KEYPATH}\command" "" "${COMMAND}"
!macroend

!macro SuiBoDeletePlayVerb ROOTKEY KEYPATH
  DeleteRegKey ${ROOTKEY} "${KEYPATH}"
!macroend

; Register Suibo as an Open With candidate for one media type.  These are the
; per-user equivalents of the HKEY_CLASSES_ROOT entries documented by Microsoft:
; the Applications key describes the app and its executable; the ProgID provides
; the open command referenced by each extension's OpenWithProgids list.
; Nothing here selects a default handler for the extension.
!macro SuiBoWriteOpenWithType EXT
  WriteRegStr HKCU "Software\Classes\Applications\随播.exe\SupportedTypes" "${EXT}" ""
  WriteRegStr HKCU "Software\Classes\${EXT}\OpenWithProgids" "SuiBo.MediaFile" ""
!macroend

!macro SuiBoDeleteOpenWithType EXT
  DeleteRegValue HKCU "Software\Classes\Applications\随播.exe\SupportedTypes" "${EXT}"
  DeleteRegValue HKCU "Software\Classes\${EXT}\OpenWithProgids" "SuiBo.MediaFile"
  ; Delete only our named value. Never delete the extension or its
  ; OpenWithProgids key here: other applications' candidates live in it too.
!macroend

!macro customInstall
  SetShellVarContext current
  StrCpy $0 "$INSTDIR\随播.exe"
  StrCpy $1 '$\"$INSTDIR\随播.exe$\" $\"%1$\"'
  StrCpy $2 '$\"$INSTDIR\随播.exe$\" $\"%V$\"'

  ; "Open with" / "Choose another app" registration. The executable name is
  ; kept identical to the installed exe so the Shell recognises this as the
  ; same app as the shortcut and its registered verbs.
  WriteRegStr HKCU "Software\Classes\Applications\随播.exe" "" "随播"
  WriteRegStr HKCU "Software\Classes\Applications\随播.exe" "FriendlyAppName" "随播"
  WriteRegStr HKCU "Software\Classes\Applications\随播.exe" "ApplicationName" "随播"
  WriteRegStr HKCU "Software\Classes\Applications\随播.exe" "ApplicationDescription" "本地音视频播放器，支持文件夹自动连播、重播与随机播放。"
  WriteRegStr HKCU "Software\Classes\Applications\随播.exe" "DefaultIcon" "$0,0"
  WriteRegStr HKCU "Software\Classes\Applications\随播.exe" "ApplicationIcon" "$0,0"
  WriteRegStr HKCU "Software\Classes\Applications\随播.exe\shell\open\command" "" "$1"

  WriteRegStr HKCU "Software\Classes\SuiBo.MediaFile" "" "随播媒体文件"
  WriteRegStr HKCU "Software\Classes\SuiBo.MediaFile" "FriendlyTypeName" "随播媒体文件"
  WriteRegStr HKCU "Software\Classes\SuiBo.MediaFile\DefaultIcon" "" "$0,0"
  WriteRegStr HKCU "Software\Classes\SuiBo.MediaFile\Application" "ApplicationName" "随播"
  WriteRegStr HKCU "Software\Classes\SuiBo.MediaFile\Application" "ApplicationIcon" "$0,0"
  WriteRegStr HKCU "Software\Classes\SuiBo.MediaFile\shell\open\command" "" "$1"
  WriteRegStr HKCU "Software\Classes\SuiBo.MediaFile\shell\play\command" "" "$1"

  !insertmacro SuiBoWriteOpenWithType ".mp3"
  !insertmacro SuiBoWriteOpenWithType ".m4a"
  !insertmacro SuiBoWriteOpenWithType ".aac"
  !insertmacro SuiBoWriteOpenWithType ".flac"
  !insertmacro SuiBoWriteOpenWithType ".wav"
  !insertmacro SuiBoWriteOpenWithType ".ogg"
  !insertmacro SuiBoWriteOpenWithType ".oga"
  !insertmacro SuiBoWriteOpenWithType ".opus"
  !insertmacro SuiBoWriteOpenWithType ".mp4"
  !insertmacro SuiBoWriteOpenWithType ".m4v"
  !insertmacro SuiBoWriteOpenWithType ".webm"
  !insertmacro SuiBoWriteOpenWithType ".mov"
  !insertmacro SuiBoWriteOpenWithType ".mkv"
  !insertmacro SuiBoWriteOpenWithType ".ogv"

  ; Directories, including right-clicking the background of an open folder.
  !insertmacro SuiBoWritePlayVerb HKCU "Software\Classes\Directory\shell\SuiBoPlay" "$0" "$1"
  !insertmacro SuiBoWritePlayVerb HKCU "Software\Classes\Directory\Background\shell\SuiBoPlay" "$0" "$2"

  ; Supported media formats. Each extension is a separate verb owned by SuiBo.
  !insertmacro SuiBoWritePlayVerb HKCU "Software\Classes\SystemFileAssociations\.mp3\shell\SuiBoPlay" "$0" "$1"
  !insertmacro SuiBoWritePlayVerb HKCU "Software\Classes\SystemFileAssociations\.m4a\shell\SuiBoPlay" "$0" "$1"
  !insertmacro SuiBoWritePlayVerb HKCU "Software\Classes\SystemFileAssociations\.aac\shell\SuiBoPlay" "$0" "$1"
  !insertmacro SuiBoWritePlayVerb HKCU "Software\Classes\SystemFileAssociations\.flac\shell\SuiBoPlay" "$0" "$1"
  !insertmacro SuiBoWritePlayVerb HKCU "Software\Classes\SystemFileAssociations\.wav\shell\SuiBoPlay" "$0" "$1"
  !insertmacro SuiBoWritePlayVerb HKCU "Software\Classes\SystemFileAssociations\.ogg\shell\SuiBoPlay" "$0" "$1"
  !insertmacro SuiBoWritePlayVerb HKCU "Software\Classes\SystemFileAssociations\.oga\shell\SuiBoPlay" "$0" "$1"
  !insertmacro SuiBoWritePlayVerb HKCU "Software\Classes\SystemFileAssociations\.opus\shell\SuiBoPlay" "$0" "$1"
  !insertmacro SuiBoWritePlayVerb HKCU "Software\Classes\SystemFileAssociations\.mp4\shell\SuiBoPlay" "$0" "$1"
  !insertmacro SuiBoWritePlayVerb HKCU "Software\Classes\SystemFileAssociations\.m4v\shell\SuiBoPlay" "$0" "$1"
  !insertmacro SuiBoWritePlayVerb HKCU "Software\Classes\SystemFileAssociations\.webm\shell\SuiBoPlay" "$0" "$1"
  !insertmacro SuiBoWritePlayVerb HKCU "Software\Classes\SystemFileAssociations\.mov\shell\SuiBoPlay" "$0" "$1"
  !insertmacro SuiBoWritePlayVerb HKCU "Software\Classes\SystemFileAssociations\.mkv\shell\SuiBoPlay" "$0" "$1"
  !insertmacro SuiBoWritePlayVerb HKCU "Software\Classes\SystemFileAssociations\.ogv\shell\SuiBoPlay" "$0" "$1"

  ; Ask Explorer to re-read associations so the new Open With entries are
  ; visible immediately, without forcing Explorer to restart.
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  SetShellVarContext current
  ; Remove every key written above. Explorer rebuilds the menu automatically.
  !insertmacro SuiBoDeletePlayVerb HKCU "Software\Classes\Directory\shell\SuiBoPlay"
  !insertmacro SuiBoDeletePlayVerb HKCU "Software\Classes\Directory\Background\shell\SuiBoPlay"
  !insertmacro SuiBoDeletePlayVerb HKCU "Software\Classes\SystemFileAssociations\.mp3\shell\SuiBoPlay"
  !insertmacro SuiBoDeletePlayVerb HKCU "Software\Classes\SystemFileAssociations\.m4a\shell\SuiBoPlay"
  !insertmacro SuiBoDeletePlayVerb HKCU "Software\Classes\SystemFileAssociations\.aac\shell\SuiBoPlay"
  !insertmacro SuiBoDeletePlayVerb HKCU "Software\Classes\SystemFileAssociations\.flac\shell\SuiBoPlay"
  !insertmacro SuiBoDeletePlayVerb HKCU "Software\Classes\SystemFileAssociations\.wav\shell\SuiBoPlay"
  !insertmacro SuiBoDeletePlayVerb HKCU "Software\Classes\SystemFileAssociations\.ogg\shell\SuiBoPlay"
  !insertmacro SuiBoDeletePlayVerb HKCU "Software\Classes\SystemFileAssociations\.oga\shell\SuiBoPlay"
  !insertmacro SuiBoDeletePlayVerb HKCU "Software\Classes\SystemFileAssociations\.opus\shell\SuiBoPlay"
  !insertmacro SuiBoDeletePlayVerb HKCU "Software\Classes\SystemFileAssociations\.mp4\shell\SuiBoPlay"
  !insertmacro SuiBoDeletePlayVerb HKCU "Software\Classes\SystemFileAssociations\.m4v\shell\SuiBoPlay"
  !insertmacro SuiBoDeletePlayVerb HKCU "Software\Classes\SystemFileAssociations\.webm\shell\SuiBoPlay"
  !insertmacro SuiBoDeletePlayVerb HKCU "Software\Classes\SystemFileAssociations\.mov\shell\SuiBoPlay"
  !insertmacro SuiBoDeletePlayVerb HKCU "Software\Classes\SystemFileAssociations\.mkv\shell\SuiBoPlay"
  !insertmacro SuiBoDeletePlayVerb HKCU "Software\Classes\SystemFileAssociations\.ogv\shell\SuiBoPlay"

  ; Remove only Open With data owned by Suibo; user choices and other apps'
  ; registrations are deliberately left untouched.
  !insertmacro SuiBoDeleteOpenWithType ".mp3"
  !insertmacro SuiBoDeleteOpenWithType ".m4a"
  !insertmacro SuiBoDeleteOpenWithType ".aac"
  !insertmacro SuiBoDeleteOpenWithType ".flac"
  !insertmacro SuiBoDeleteOpenWithType ".wav"
  !insertmacro SuiBoDeleteOpenWithType ".ogg"
  !insertmacro SuiBoDeleteOpenWithType ".oga"
  !insertmacro SuiBoDeleteOpenWithType ".opus"
  !insertmacro SuiBoDeleteOpenWithType ".mp4"
  !insertmacro SuiBoDeleteOpenWithType ".m4v"
  !insertmacro SuiBoDeleteOpenWithType ".webm"
  !insertmacro SuiBoDeleteOpenWithType ".mov"
  !insertmacro SuiBoDeleteOpenWithType ".mkv"
  !insertmacro SuiBoDeleteOpenWithType ".ogv"
  DeleteRegKey HKCU "Software\Classes\Applications\随播.exe"
  DeleteRegKey HKCU "Software\Classes\SuiBo.MediaFile"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

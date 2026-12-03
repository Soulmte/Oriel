; Tauri NSIS hooks.
;
; A silent install (/S) never reaches the finish page, so the updater would
; leave the user with no window. Reuse the template's own "run as the original
; user" function instead of a raw Exec: the installer can be started from an
; elevated Oriel, where a plain Exec would run the app elevated (and a bad
; INSTDIR produced the Windows "cannot find" dialog). The file check keeps a
; stale/incomplete install from ever launching an invalid path.
!macro NSIS_HOOK_POSTINSTALL
  ${If} ${Silent}
  ${AndIf} ${FileExists} "$INSTDIR\oriel.exe"
    Call RunMainBinary
  ${EndIf}
!macroend

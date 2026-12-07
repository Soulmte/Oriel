; Tauri NSIS hooks.
;
; A silent install (/S) never reaches the finish page, so the updater would
; leave the user with no window. Reuse the template's own "run as the original
; user" function instead of a raw Exec: the installer can be started from an
; elevated Oriel, where a plain Exec would run the app elevated (and a bad
; INSTDIR produced the Windows "cannot find" dialog). The file check keeps a
; stale/incomplete install from ever launching an invalid path.
!macro NSIS_HOOK_PREUNINSTALL
  ; Oriel may have redirected ShellExecute("explorer.exe") and the folder
  ; verbs. Remove the overrides so a removed Oriel cannot leave "show in
  ; folder" pointing at a missing exe.
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\App Paths\explorer.exe"
  DeleteRegKey HKCU "Software\Classes\Directory\shell\open"
  DeleteRegKey HKCU "Software\Classes\Drive\shell\open"
  DeleteRegKey HKCU "Software\Classes\Folder\shell\open"
  DeleteRegKey HKCU "Software\Classes\Folder\shell\explore"
  DeleteRegKey HKCU "Software\Classes\Oriel.Folder"
  DeleteRegValue HKCU "Software\Classes\Directory\OpenWithProgids" "Oriel.Folder"
  DeleteRegValue HKCU "Software\Classes\Drive\OpenWithProgids" "Oriel.Folder"
  DeleteRegKey HKCU "Software\Classes\Applications\Oriel.exe"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ${If} ${Silent}
  ${AndIf} ${FileExists} "$INSTDIR\oriel.exe"
    Call RunMainBinary
  ${EndIf}
!macroend

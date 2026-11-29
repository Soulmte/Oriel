; Tauri NSIS hooks.
;
; A silent install (/S) never reaches the finish page, so the updater would
; leave the user with no window. Launch the freshly installed build ourselves;
; interactive installs still use the finish-page "Run Oriel" checkbox.
!macro NSIS_HOOK_POSTINSTALL
  IfSilent 0 +2
  Exec '"$INSTDIR\oriel.exe"'
!macroend

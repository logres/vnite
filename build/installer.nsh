!define VNITE_KEY "Software\Classes\vnite"
!define VNITE_COMMAND '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'

!macro customInstall
  WriteRegStr HKCU "${VNITE_KEY}" "" "URL:Vnite Protocol"
  WriteRegStr HKCU "${VNITE_KEY}" "URL Protocol" ""
  WriteRegStr HKCU "${VNITE_KEY}\DefaultIcon" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}",0'
  WriteRegStr HKCU "${VNITE_KEY}\shell\open\command" "" '${VNITE_COMMAND}'
!macroend

!macro customUnInstall
  Push $R0
  ReadRegStr $R0 HKCU "${VNITE_KEY}\shell\open\command" ""
  ${If} $R0 == '${VNITE_COMMAND}'
    DeleteRegKey HKCU "${VNITE_KEY}"
  ${EndIf}
  Pop $R0
!macroend

; Preserve portable databases stored beside the executable.
!macro customRemoveFiles
  Push $R1
  Push $R2

  FindFirst $R1 $R2 "$INSTDIR\*.*"

  ;IfFileExists "$INSTDIR\app\*.*" loop not_app
  ;not_app:
  ;  RMDir /r $INSTDIR
  ;  Goto done

  loop:
    StrCmp $R2 "" done

    StrCmp $R2 "." continue
    StrCmp $R2 ".." continue
    StrCmp $R2 "app" continue

    Delete "$INSTDIR\$R2"
    RMDir /r "$INSTDIR\$R2"

    Goto continue

    continue:
      FindNext $R1 $R2
      Goto loop

  done:
    FindClose $R1
    Pop $R1
    Pop $R2
!macroend

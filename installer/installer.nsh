; SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
; Public so it can be read and checked, not open source. No copying, changing
; or reuse, in whole or in part, without written permission from Bear112006.
; Let setup render its native controls and 2x artwork at the system DPI.
!ifndef BUILD_UNINSTALLER
  ManifestDPIAware true
!endif
; The SCRP Overlay installer's own look, on top of electron-builder's NSIS
; installer: the seal fading in, a slideshow of SCRP photos on the welcome
; page, and the finish page's wording. Updates run it silently (/S), so
; none of this shows then.

!macro customInit
  ${IfNot} ${Silent}
    InitPluginsDir
    File "/oname=$PLUGINSDIR\splash.bmp" "${BUILD_RESOURCES_DIR}\build\splash.bmp"
    File "/oname=$PLUGINSDIR\slide1.bmp" "${BUILD_RESOURCES_DIR}\build\slide1.bmp"
    File "/oname=$PLUGINSDIR\slide2.bmp" "${BUILD_RESOURCES_DIR}\build\slide2.bmp"
    File "/oname=$PLUGINSDIR\slide3.bmp" "${BUILD_RESOURCES_DIR}\build\slide3.bmp"
    File "/oname=$PLUGINSDIR\slide4.bmp" "${BUILD_RESOURCES_DIR}\build\slide4.bmp"
    File "/oname=$PLUGINSDIR\installing.bmp" "${BUILD_RESOURCES_DIR}\build\installing.bmp"
    ; show 1.3 s, fade in 0.6 s, fade out 0.4 s, no see-through colour
    advsplash::show 1300 600 400 -1 "$PLUGINSDIR\splash"
    Pop $0
  ${EndIf}
!macroend

!macro customWelcomePage
  ; The welcome page covers the whole window; its own picture and text are
  ; hidden and the slides fill it instead, changing every few seconds.
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW scrpSlidesShow
  !define MUI_PAGE_CUSTOMFUNCTION_LEAVE scrpSlidesLeave
  !insertmacro MUI_PAGE_WELCOME

  Var scrpSlide
  Var scrpSlideN
  Var scrpSlideBmp

  Function scrpSlidesShow
    ShowWindow $mui.WelcomePage.Image ${SW_HIDE}
    ShowWindow $mui.WelcomePage.Title ${SW_HIDE}
    ShowWindow $mui.WelcomePage.Text ${SW_HIDE}
    ${NSD_CreateBitmap} 0 0 100% 100% ""
    Pop $scrpSlide
    StrCpy $scrpSlideN 1
    ${NSD_SetStretchedImage} $scrpSlide "$PLUGINSDIR\slide1.bmp" $scrpSlideBmp
    ${NSD_CreateTimer} scrpSlideNext 3800
  FunctionEnd

  Function scrpSlideNext
    IntOp $scrpSlideN $scrpSlideN + 1
    ${If} $scrpSlideN > 4
      StrCpy $scrpSlideN 1
    ${EndIf}
    ${NSD_FreeImage} $scrpSlideBmp
    ${NSD_SetStretchedImage} $scrpSlide "$PLUGINSDIR\slide$scrpSlideN.bmp" $scrpSlideBmp
  FunctionEnd

  Function scrpSlidesLeave
    ${NSD_KillTimer} scrpSlideNext
    ${NSD_FreeImage} $scrpSlideBmp
  FunctionEnd

  ; Read by the finish page, which comes later.
  !define MUI_FINISHPAGE_TITLE "You're all set"
  !define MUI_FINISHPAGE_TEXT "When SCRP Overlay opens, a short setup guide walks you through everything, one step at a time.$\r$\n$\r$\nAfter that it lives in the tray by the clock. Right-click its icon for Settings."
  !define MUI_FINISHPAGE_RUN_TEXT "Open SCRP Overlay now"
!macroend

; Always just for this Windows user: no admin prompt, and updates can
; install themselves quietly.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; The installing page: a picture where the list of files would be.
!macro customPageAfterChangeDir
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW scrpInstallingShow

  Function scrpInstallingShow
    ${If} ${Silent}
      Return
    ${EndIf}
    FindWindow $0 "#32770" "" $HWNDPARENT
    GetDlgItem $1 $0 1016
    GetDlgItem $2 $0 1027
    ShowWindow $1 ${SW_HIDE}
    ShowWindow $2 ${SW_HIDE}
    ; where the list is, in the page's own coordinates
    System::Call "*(i,i,i,i)p.r3"
    System::Call "user32::GetWindowRect(p r1, p r3)"
    System::Call "user32::MapWindowPoints(p 0, p r0, p r3, i 2)"
    System::Call "*$3(i.r4, i.r5, i.r6, i.r7)"
    System::Free $3
    IntOp $6 $6 - $4
    IntOp $7 $7 - $5
    ; a STATIC holding the picture (WS_CHILD | WS_VISIBLE | SS_BITMAP)
    System::Call "user32::CreateWindowEx(i 0, t 'STATIC', t '', i 0x5000000E, i r4, i r5, i r6, i r7, p r0, p 0, p 0, p 0)p.r8"
    ; IMAGE_BITMAP, LR_LOADFROMFILE, sized to fit
    System::Call "user32::LoadImage(p 0, t '$PLUGINSDIR\installing.bmp', i 0, i r6, i r7, i 0x10)p.r9"
    SendMessage $8 0x172 0 $9
  FunctionEnd
!macroend

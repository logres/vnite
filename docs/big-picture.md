# Big Picture

Open the gamepad button in the title bar or press **Start** while Vnite has focus. A controller must be exposed by Chromium with the standard button layout. If the controller has just been connected, press a button once to make it visible.

| Controller | Keyboard | Action |
| --- | --- | --- |
| Start / Options | F11 | Enter or leave Big Picture |
| D-pad or left stick | Arrow keys | Browse the shelf or move through the grid |
| Y / Triangle or Up | Y or Up | Open the grid from the shelf |
| A / Cross | Enter | Select a game in the grid or launch it from the shelf |
| B / Circle | Right-click | Leave the grid or hide and restore the controls |
| LB / RB | Q / E or Page Up / Page Down | Jump along the shelf or switch groups in the grid |
| X / Square | X | Switch between background and poster |
| R3 | M | Toggle music |
| | Esc | Close the current view or leave Big Picture |

The shelf follows library visibility rules and shows locally playable titles. Opening from a game’s details selects that title when available. Navigation works during entry. A launch requires a fresh confirmation once the window has switched to fullscreen.

Once the visible desktop has settled on a game for 750 ms, Vnite uses an idle callback to prepare one preview and up to five shelf thumbnails. The hidden view shares the shelf’s filters and artwork privacy settings. It has no keyboard focus, music or clock timer. Hiding or minimizing the window, starting a game or backing up stops preparation. Opening early follows the normal loading path without waiting for the idle callback.

The illustration keeps its position on screen across the native window resize. Its full resolution loads once the window is ready. With reduced motion enabled in the OS, Vnite skips the animated reveal.

On Windows, test a small window in the light theme under rendering load. Check the right and bottom edges as the frame expands. Newly exposed pixels should match the dark canvas until the illustration fills them. The desktop should keep its original colors both during idle preparation and after exit.

Vnite hands input to the launched game. Exit through the game’s own menu to return to the selected title. Big Picture restores its window after Vnite’s monitor detects the exit, even if the desktop setting for showing the window on exit is off. Some launchers keep a process alive after the game closes. Use the existing per-game monitor settings to select the process that represents the game session.

## Verification

On Node 24, run `node --test tests/*.test.mjs`. Run `pnpm typecheck` after building the native module.

For a manual smoke test, add two local games with different artwork. Enter immediately, then repeat after a few seconds on the desktop. Check that the same illustration stays in place when resizing. Try reversing the transition with F11. Minimize, restore, change games and check that entry shows the latest selection. Browse both views, hold confirm while launching, and check that there is one session. Exit the game and check fullscreen, focus and the selected game. Test both the title-bar control and Start. Repeat with reduced motion, a missing executable and an empty filtered library.

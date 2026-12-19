# Big Picture

Open the gamepad button in the title bar or press **Start** while Vnite has focus. A controller must be exposed by Chromium with the standard button layout. If the controller has just been connected, press a button once to make it visible.

| Controller | Keyboard | Action |
| --- | --- | --- |
| Start / Options | F11 | Enter or leave Big Picture |
| D-pad or left stick | Arrow keys | Browse games horizontally. Down selects the command row and Up returns to the artwork. |
| A / Cross | Enter | Launch the selected game or activate a command |
| B / Circle | Right-click | Hide or restore the controls |
| LB / RB | Page Up / Page Down | Switch between the library and recently played games |
| | Esc | Leave Big Picture |

The shelf follows the library’s visibility rules and shows locally playable titles. The first background sets a quiet corner for the controls. The layout button cycles through four positions. The dock stays in place as you browse.

Vnite hands input to the launched game. Exit through the game’s own menu to return to the selected title. Big Picture restores its window after Vnite’s monitor detects the exit, even if the desktop setting for showing the window on exit is off. Some launchers keep a process alive after the game closes. Use the existing per-game monitor settings to select the process that represents the game session.

## Verification

On Node 22.12 or later, run `node --experimental-strip-types --test tests/big-picture-input.test.mjs`. Run `pnpm typecheck` after building the native module.

For a manual smoke test, add two local games with different artwork. Browse both shelves, hold confirm while launching, and check that there is one session. Exit the game and check fullscreen, focus and the selected game. Hold a button during the transition and verify that another launch requires a new press. Test both the title-bar control and Start. Repeat with a missing executable and with an empty filtered library.

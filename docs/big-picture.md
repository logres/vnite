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
| L3 | S | Cycle interface sounds through Soft, Normal and Off |
| R3 | M | Toggle music |
| | Esc | Close the current view or leave Big Picture |

### Touch

Swipe left or right on the artwork or covers to browse. Swipe up or down to change groups. Each group remembers the selection during this visit. Tap a cover to select it, then tap Play to launch. Tapping the selected cover again leaves it selected.

In the grid, swipe horizontally to turn pages when more than one page is available. Tap a cover to return to the shelf with that title selected. The back arrow returns to the original shelf. Tap the main artwork to hide the controls and tap again to bring them back.

An extra finger cancels the current one-finger gesture. Lift all fingers before trying again. Touch handling is scoped to the Big Picture view. For streaming, send native touch events from the client. A client that translates a tap into a mouse click uses the mouse controls instead.

The shelf follows library visibility rules and shows locally playable titles. Opening from a game’s details selects that title when available. Navigation works during entry. A launch requires a fresh confirmation once the window has switched to fullscreen.

Once the visible desktop has settled on a game for 750 ms, Vnite uses an idle callback to prepare one preview and up to five shelf thumbnails. The hidden view shares the shelf’s filters and artwork privacy settings. It has no keyboard focus, music or clock timer. Hiding or minimizing the window, starting a game or backing up stops preparation. Opening early follows the normal loading path without waiting for the idle callback.

The illustration keeps its position on screen across the native window resize. Its full resolution loads once the window is ready. With reduced motion enabled in the OS, Vnite skips the animated reveal.

On Windows, test a small window in the light theme under rendering load. Check the right and bottom edges as the frame expands. Newly exposed pixels should match the dark canvas until the illustration fills them. The desktop should keep its original colors both during idle preparation and after exit.

Vnite hands input to the launched game. Exit through the game’s own menu to return to the selected title. Big Picture restores its window after Vnite’s monitor detects the exit, even if the desktop setting for showing the window on exit is off. Some launchers keep a process alive after the game closes. Use the existing per-game monitor settings to select the process that represents the game session.

## Interface sounds

The speaker controls navigation sounds. The music note controls the soundtrack. On the first entry after upgrading, an existing music mute keeps both silent. After that, the two settings are saved independently on this computer.

Moving between tiles, changing views or groups, confirming and going back have distinct cues. A held direction gets quieter. Hovering for 75 ms previews a softer tick. Unchanged selections, automatic focus changes and opening Big Picture are silent. If the audio device is still starting, navigation continues and old sounds are discarded.

The local [stereo audio bank](../src/renderer/assets/navigation.wav) uses four samples from Kenney’s [Interface Sounds](https://kenney.nl/assets/interface-sounds) ([CC0](https://creativecommons.org/publicdomain/zero/1.0/)). The glass, click and opening sounds (`glass_001`, `glass_006`, `click_002` and `open_003`) were trimmed, retuned, filtered and layered with short stereo reflections. The tones rise on confirmation and descend on return. The four clips start at 0, 160, 400 and 720 ms. The file ends at 1000 ms.

## Verification

On Node 24, run `node --test tests/*.test.mjs`. Run `pnpm typecheck` after building the native module.

With music and effects enabled, start on the desktop and wait for the hidden preview. Check that it stays silent. Minimize or hide Big Picture while a track is playing. Both the music and the effects output should stop even if Chromium reports a visible page. Restore the window, let music resume and exit Big Picture. Refocus the desktop and wait past the 1.6-second preview delay. Neither music nor effects should resume.

With music muted and effects enabled, hold a direction, change groups, confirm a tile and back out. Compare the two sound levels. Check that rapidly crossing tiles, moving over the same tile and navigating a single-item row produce no extra ticks. Leave and reopen the view, then verify that the two sound settings persist. Test with the device unavailable and make sure the first fullscreen frame still appears promptly.

For a manual smoke test, add two local games with different artwork. Enter immediately, then repeat after a few seconds on the desktop. Check that the same illustration stays in place when resizing. Try reversing the transition with F11. Minimize, restore, change games and check that entry shows the latest selection. Browse both views, hold confirm while launching, and check that there is one session. Exit the game and check fullscreen, focus and the selected game. Test both the title-bar control and Start. Repeat with reduced motion, a missing executable and an empty filtered library.

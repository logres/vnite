# Big Picture

Click the TV button in the title bar or press **Start** while Vnite has focus. A controller must be exposed by Chromium with the standard button layout. If the controller has just been connected, press a button once to make it visible.

| Controller | Keyboard | Action |
| --- | --- | --- |
| Start / Options | F11 | Enter or leave Big Picture |
| D-pad or left stick | Arrow keys | Browse the shelf or move through the grid |
| Y / Triangle or Up | Y or Up | Open the grid from the shelf |
| A / Cross | Enter | Select in the grid, play or resume from the shelf |
| B / Circle | Right-click | Leave the grid or hide and restore the controls |
| LB / RB | Q / E or Page Up / Page Down | Jump along the shelf or switch groups in the grid |
| LT / RT or L2 / R2 | `[` / `]` | Switch groups on the shelf or in the grid |
| X / Square | X | Switch between background and poster |
| L3 | S | Cycle interface sounds through Soft, Normal and Off |
| R3 | M | Toggle music |
| | Esc | Close the current view or leave Big Picture |

### Covers and touch

Recent shows up to five games in order of last play. Frequent shows up to five by total playtime. Both respect library visibility and the setting to hide a game from recent games. Empty groups are skipped.

Click or tap a shelf cover once to select it in place. Double-click or double-tap the same cover to launch. You can also select a cover and press Play. Swipe left or right on the artwork or covers to browse. Swipe up or down to change groups. Each group remembers the selection during this visit.

In the grid, swipe horizontally to turn pages when more than one page is available. Confirm a cover with a tap, click, A or Enter to return to the shelf in the chosen group. Back restores the original group and selection. Tap the main artwork to hide the controls and tap again to bring them back.

An extra finger cancels the current one-finger gesture. Lift all fingers before trying again. Touch handling is scoped to the Big Picture view. For streaming, send native touch events from the client. A client that translates a tap into a mouse click uses the mouse controls instead.

The shelf follows library visibility rules and shows locally playable titles. Opening from a game’s details selects that title when available. Navigation works during entry. A launch requires a fresh confirmation once the window has switched to fullscreen.

Once the visible desktop has settled on a game for 750 ms, Vnite uses an idle callback to prepare one preview and up to five shelf thumbnails. The hidden view shares the shelf’s filters and artwork privacy settings. It has no keyboard focus, music or clock timer. Hiding or minimizing the window, starting a game or backing up stops preparation. Opening early follows the normal loading path without waiting for the idle callback.

The illustration keeps its position on screen across the native window resize. Its full resolution loads once the window is ready. With reduced motion enabled in the OS, Vnite skips the animated reveal.

On Windows, test a small window in the light theme under rendering load. Check the right and bottom edges as the frame expands. Newly exposed pixels should match the dark canvas until the illustration fills them. The desktop should keep its original colors both during idle preparation and after exit.

When you launch a game from Big Picture, the controls fade and the artwork stays fullscreen behind the game, even during a slow start. The desktop preference to hide Vnite after launch still applies in the regular view. If you return to Vnite while the game is running, click or tap the artwork, press Back or use Esc to recover the controls.

Exit through the game’s own menu to return to the selected title. Big Picture restores its window after Vnite’s monitor detects the exit, even if the desktop setting for showing the window on exit is off. Some launchers keep a process alive after the game closes. Use the existing per-game monitor settings to select the process that represents the game session.

## Returning to a running game

A small play badge marks running games. Choose **Resume**, double-tap the cover, or confirm with the controller. Vnite looks for an existing window belonging to that game. A blocking dialog takes priority over the main window. If Windows cannot activate it, the shelf remains available and Vnite never starts another copy.

When a stream opens Big Picture, the current running game is selected if available. Otherwise the most recent eligible running game is preferred. Games excluded from recent play are skipped for this shortcut. Opening Big Picture locally keeps the desktop selection. The shelf stays put if a process starts or exits while you are browsing.

Ending the stream cancels pending launch requests. A game that already started keeps running. Reconnecting and choosing **Resume** leaves its save files alone. If the game was already open when Vnite started, the shelf uses the initial process list once it is available.

On Windows, normal monitoring checks the known game processes while Big Picture or a stream is active. An exit prompts an early refresh of the process list, so the controls can return without waiting for the regular five-second scan. The existing monitor still determines when the last process has stopped, saves playtime and handles backups. Enhanced monitoring already receives process events.

## Touch input for Kirikiri Z

For supported Windows file launchers, look under **Properties → Launcher → Touch input**. Vnite reads the product name and numeric version in the executable. The [Kirikiri Z touch option](https://wamsoft.github.io/krkrz_dev/en/guide/CommandLine/) requires version 1.3 or newer. Detection is limited to the 1.x family.

| Mode | Next launch |
| --- | --- |
| Auto | Emulate mouse clicks only when launching from Big Picture opened for streaming. Keep the game's settings if the adjacent `.cf`, `.cfu` or `savedata` user config specifies touch handling or a custom data path. |
| Emulate mouse clicks | Pass `-ignoretouch=true` for this game, including local launches. |
| Native touch | Pass `-ignoretouch=false` for this game. |

Only an explicit mode change is saved to the local library. No game files are written. The setting is hidden for older engines, unidentified files, shortcuts, custom arguments, scripts and URLs. Vnite's menu gestures, Windows input settings and Magpie profiles are unaffected.

## Touch gestures in older games

Open **Properties → Launcher → Game gestures** for a Windows game. Streaming clients must transmit native touch contacts. These controls are separate from swipes in the Big Picture menu.

For a shortcut, keep the launch path and set tracking to **File**. Select the game executable that receives input. A folder or process name alone cannot identify a shortcut's target. URL and script launchers can also use an explicitly tracked executable and require per-game opt-in.

| Gesture | Initial action |
| --- | --- |
| Tap | Left click on release. Enable **Extend taps** to hold it for about 64 ms. |
| Swipe up | Wheel up. If the game uses a key for its backlog, select Backspace or Page Up. |
| Swipe down | Off. Assign wheel down or a key if needed. |
| Two-finger tap | Right click at the midpoint. Both fingers must lift within 240 ms. |

The local library default under **Settings → Advanced** starts off. Each game can override it, including an explicit opt-out. Use the restore icon to clear a game's override. Reconfirm the override after changing executables. Games explicitly configured for native KiriKiri touch skip the library default.

While the matched executable is in front, a non-activating input window covers its client area. Vnite reads touch contacts there and uses a low-level mouse hook to distinguish mouse activity. It waits for release before sending a click, wheel event or key, so swiping up does not also advance the dialogue. Horizontal slider drags begin after a short delay. Clicks and drags move the pointer. Wheel messages go directly to the game window under the touch. Switching focus or resizing the game cancels the current gesture. Vnite stores no input history.

Leave this off for games that need native multitouch, pen or long-press input. A streaming device that releases both contacts in one injected frame may look like a cancelled gesture. Exclusive fullscreen and scaling overlays can prevent the input window from receiving touches. Elevated games, swapped primary buttons and clients smaller than 480 × 320 are skipped.

## Taps that only highlight a button

On Windows, open **Properties → Launcher → Extend taps** for the affected game. Leave this off for titles that already handle taps. The setting is local, applies to a single saved executable and works in desktop and streaming sessions. The process monitor must see that executable. A launcher that hands off to a different game process will need a direct file entry.

Some games sample the left button once per frame. Windows can deliver both mouse events for a touch between frames. With **Extend taps** alone, Vnite uses a desktop-wide low-level mouse hook while the opted-in game is in front to identify a stationary touch-generated mouse press and release in that game's client area. If they arrive within 24 ms of each other, Vnite passes the original press through and delays just the release by about 64 ms. The worker ignores mouse and pen clicks and leaves the cursor in place. It stores no input history. Switching applications, exiting the game or disabling the setting removes the hook.

This option requires Windows touch-to-mouse promotion. It skips elevated games, swapped primary buttons and windows smaller than 480 × 320. Use it for missed taps. It cannot correct misaligned coordinates, fix duplicated images or make a remote client send touch events. If a game relies on rapid repeated taps, turn this option off and compare.

## Interface sounds

The speaker controls navigation sounds. The music note controls the soundtrack. On the first entry after upgrading, an existing music mute keeps both silent. After that, the two settings are saved independently on this computer.

Entering and leaving Big Picture, moving between tiles, changing views or groups, confirming, going back and launching a game have distinct cues. A held direction gets quieter. Hovering for 75 ms previews a softer tick. Unchanged selections, automatic focus changes and idle preparation are silent. If the audio device is still starting, navigation continues and stale cues are discarded.

The local [stereo audio bank](../src/renderer/assets/navigation.wav) uses Kenney’s [Interface Sounds](https://kenney.nl/assets/interface-sounds) ([CC0](https://creativecommons.org/publicdomain/zero/1.0/)). Retuned water drops and plucked notes sit over soft button sounds with short stereo reflections. The seven clips start at 0, 160, 400, 720, 1000, 1680 and 2550 ms in the order move, section, confirm, back, launch, enter and exit. The file ends at 3000 ms.

## Verification

On Node 24, run `node --test tests/*.test.mjs`. Run `pnpm typecheck` after building the native module.

With music and effects enabled, start on the desktop and wait for the hidden preview. Check that it stays silent. Minimize or hide Big Picture while a track is playing. Both the music and the effects output should stop even if Chromium reports a visible page. Restore the window, let music resume and exit Big Picture. Refocus the desktop and wait past the 1.6-second preview delay. Neither music nor effects should resume.

With music muted and effects enabled, hold a direction, change groups, confirm a tile and back out. Compare the two sound levels. Check that rapidly crossing tiles, moving over the same tile and navigating a single-item row produce no extra ticks. Leave and reopen the view, then verify that the two sound settings persist. Test with the device unavailable and make sure the first fullscreen frame still appears promptly.

For a manual smoke test, add two local games with different artwork. Enter immediately, then repeat after a few seconds on the desktop. Check that the same illustration stays in place when resizing. Try reversing the transition with F11. Minimize, restore, change games and check that entry shows the latest selection. Browse both views, hold confirm while launching, and check that there is one session. Exit the game and check fullscreen, focus and the selected game. Test both the title-bar control and Start. Repeat with reduced motion, a missing executable and an empty filtered library.

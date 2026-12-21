//! A non-activating input surface immediately above the selected client.
//! Windows only gives full touch contacts to the hit-tested window. A mouse
//! hook alone sees at most the promoted primary contact, too late to tell
//! whether a second finger joined. No UIAccess, remote code or system setting.
use super::{
  game_at,
  gesture::{Action, Gesture, Map, Output, Pos},
  Focus, GATE,
};
use std::{
  cell::Cell,
  mem::size_of,
  sync::OnceLock,
  time::{Duration, Instant},
};
use windows::{
  core::w,
  Win32::{
    Foundation::{COLORREF, HWND, LPARAM, LRESULT, POINT, RECT, WAIT_TIMEOUT, WPARAM},
    Graphics::Gdi::{ClientToScreen, ScreenToClient},
    System::{
      LibraryLoader::GetModuleHandleW, SystemInformation::GetTickCount,
      Threading::WaitForSingleObject,
    },
    UI::{
      Input::{
        GetCurrentInputMessageSource,
        KeyboardAndMouse::*,
        Pointer::{
          GetPointerFrameInfo, GetPointerInfo, POINTER_FLAG_CANCELED, POINTER_FLAG_CAPTURECHANGED,
          POINTER_FLAG_PRIMARY, POINTER_FLAG_UP, POINTER_INFO,
        },
        IMDT_MOUSE, IMO_INJECTED, INPUT_MESSAGE_SOURCE,
      },
      WindowsAndMessaging::*,
    },
  },
};

pub(super) const TAG: usize = 0x564e_2101;
const CLASS: windows::core::PCWSTR = w!("Vnite.GameTouch");
const RELEASE: Duration = Duration::from_millis(64);
const FIRST_FRAME: Duration = Duration::from_millis(17);
const DRAG_TIMEOUT: Duration = Duration::from_secs(3);
// MK_LBUTTON | MK_RBUTTON | MK_MBUTTON | MK_XBUTTON1 | MK_XBUTTON2
const BUTTON_MASK: usize = 0x73;

#[derive(Clone, Copy, PartialEq)]
enum Button {
  Left,
  Right,
}

thread_local! {
  static SHOWN: Cell<HWND> = Cell::default();
  static LAST_MOUSE: Cell<Option<Instant>> = const { Cell::new(None) };
  static OWNED: Cell<Option<Button>> = const { Cell::new(None) };
  static INTERRUPTED: Cell<bool> = const { Cell::new(false) };
}

// Called on our own window thread before an unrelated mouse event is delivered.
// A real button action always supersedes our delayed release for that button.
pub(super) fn mouse_activity(message: u32) {
  match (OWNED.get(), message) {
    (Some(Button::Left), WM_LBUTTONDOWN | WM_LBUTTONUP)
    | (Some(Button::Right), WM_RBUTTONDOWN | WM_RBUTTONUP) => OWNED.set(None),
    _ => {}
  }
  if message == WM_MOUSEMOVE
    && (SHOWN.get().is_invalid()
      || ![VK_LBUTTON, VK_RBUTTON, VK_MBUTTON, VK_XBUTTON1, VK_XBUTTON2]
        .into_iter()
        .any(down))
  {
    LAST_MOUSE.set(Some(Instant::now()));
    let hwnd = SHOWN.take();
    if !hwnd.is_invalid() {
      unsafe {
        let _ = ShowWindow(hwnd, SW_HIDE);
      }
    }
  }
}

unsafe extern "system" fn procedure(hwnd: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
  match msg {
    WM_POINTERACTIVATE => LRESULT(PA_NOACTIVATE as isize),
    WM_MOUSEACTIVATE => LRESULT(MA_NOACTIVATE as isize),
    // Modal loops can interrupt a pointer via a sent message, before the next
    // queued update. Do not borrow the surface during a reentrant callback.
    WM_CANCELMODE | WM_POINTERCAPTURECHANGED => {
      INTERRUPTED.set(true);
      DefWindowProcW(hwnd, msg, w, l)
    }
    _ => DefWindowProcW(hwnd, msg, w, l),
  }
}

fn bounds(focus: Focus) -> Option<RECT> {
  unsafe {
    if GetForegroundWindow() != focus.window
      || WaitForSingleObject(focus.process, 0) != WAIT_TIMEOUT
      || IsIconic(focus.window).as_bool()
      || !IsWindowVisible(focus.window).as_bool()
      || IsHungAppWindow(focus.window).as_bool()
    {
      return None;
    }
    let mut rect = RECT::default();
    GetClientRect(focus.window, &mut rect).ok()?;
    if rect.right < 480 || rect.bottom < 320 {
      return None;
    }
    let mut p = POINT::default();
    if !ClientToScreen(focus.window, &mut p).as_bool() {
      return None;
    }
    Some(RECT {
      left: p.x,
      top: p.y,
      right: p.x + rect.right,
      bottom: p.y + rect.bottom,
    })
  }
}

fn down(key: VIRTUAL_KEY) -> bool {
  unsafe { GetAsyncKeyState(key.0 as i32) < 0 }
}
fn busy() -> bool {
  [
    VK_LBUTTON,
    VK_RBUTTON,
    VK_MBUTTON,
    VK_XBUTTON1,
    VK_XBUTTON2,
    VK_MENU,
    VK_CONTROL,
    VK_SHIFT,
    VK_LWIN,
    VK_RWIN,
  ]
  .into_iter()
  .any(down)
    || GATE.get().deadline().is_some()
}

fn coordinates(p: POINT) -> LPARAM {
  LPARAM(((p.x as u16 as u32) | ((p.y as u16 as u32) << 16)) as isize)
}

fn mouse_input(flags: MOUSE_EVENT_FLAGS) -> INPUT {
  INPUT {
    r#type: INPUT_MOUSE,
    Anonymous: INPUT_0 {
      mi: MOUSEINPUT {
        dwFlags: flags,
        dwExtraInfo: TAG,
        ..Default::default()
      },
    },
  }
}

fn move_to(p: Pos) -> Option<INPUT> {
  unsafe {
    // Address the center of the requested physical pixel on a virtual desktop
    // which may have a negative origin, or a different DPI on another screen.
    fn axis(value: i32, origin: i32, span: i32) -> Option<i32> {
      let rel = value.checked_sub(origin)?;
      if !(0..span).contains(&rel) || span > 65536 {
        return None;
      }
      Some((((rel as i64) * 65536 + 32768) / span as i64) as i32)
    }
    let mut input = mouse_input(MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK | MOUSEEVENTF_MOVE);
    input.Anonymous.mi.dx = axis(
      p.x,
      GetSystemMetrics(SM_XVIRTUALSCREEN),
      GetSystemMetrics(SM_CXVIRTUALSCREEN),
    )?;
    input.Anonymous.mi.dy = axis(
      p.y,
      GetSystemMetrics(SM_YVIRTUALSCREEN),
      GetSystemMetrics(SM_CYVIRTUALSCREEN),
    )?;
    Some(input)
  }
}

fn send(inputs: &[INPUT]) -> bool {
  unsafe { SendInput(inputs, size_of::<INPUT>() as i32) as usize == inputs.len() }
}

fn send_key(key: VIRTUAL_KEY) {
  if down(key) {
    return;
  }
  let flags = if matches!(key, VK_PRIOR | VK_NEXT) {
    KEYEVENTF_EXTENDEDKEY
  } else {
    KEYBD_EVENT_FLAGS(0)
  };
  let input = |flags| INPUT {
    r#type: INPUT_KEYBOARD,
    Anonymous: INPUT_0 {
      ki: KEYBDINPUT {
        wVk: key,
        wScan: unsafe { MapVirtualKeyW(key.0 as u32, MAPVK_VK_TO_VSC) } as u16,
        dwFlags: flags,
        dwExtraInfo: TAG,
        ..Default::default()
      },
    },
  };
  let up = input(flags | KEYEVENTF_KEYUP);
  if unsafe { SendInput(&[input(flags), up], size_of::<INPUT>() as i32) } == 1 {
    send(&[up]);
  }
}

pub(super) struct Surface {
  hwnd: HWND,
  focus: Focus,
  mapping: Map,
  rect: RECT,
  gesture: Gesture,
  release: Option<Instant>,
  restore: Option<Instant>,
  pressed_window: HWND,
}

impl Surface {
  pub fn open(focus: Focus, mapping: Map) -> Option<Self> {
    unsafe {
      let instance = GetModuleHandleW(None).ok()?.into();
      static REGISTERED: OnceLock<bool> = OnceLock::new();
      if !*REGISTERED.get_or_init(|| {
        RegisterClassW(&WNDCLASSW {
          hInstance: instance,
          lpfnWndProc: Some(procedure),
          lpszClassName: CLASS,
          ..Default::default()
        }) != 0
      }) {
        return None;
      }
      let hwnd = CreateWindowExW(
        WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_LAYERED,
        CLASS,
        w!(""),
        WS_POPUP,
        0,
        0,
        1,
        1,
        None,
        None,
        Some(instance),
        None,
      )
      .ok()?;
      // Alpha zero would also make the window transparent to touch hit tests.
      if SetLayeredWindowAttributes(hwnd, COLORREF(0), 1, LWA_ALPHA).is_err() {
        let _ = DestroyWindow(hwnd);
        return None;
      }
      LAST_MOUSE.set(None);
      INTERRUPTED.set(false);
      Some(Self {
        hwnd,
        focus,
        mapping,
        rect: RECT::default(),
        gesture: Gesture::new(mapping, 0),
        release: None,
        restore: None,
        pressed_window: HWND::default(),
      })
    }
  }

  fn cancel(&mut self) {
    self.gesture.cancel();
    self.release_button();
  }

  fn hide(&mut self) {
    self.cancel();
    self.restore = None;
    if !SHOWN.take().is_invalid() {
      unsafe {
        let _ = ShowWindow(self.hwnd, SW_HIDE);
      }
    }
  }

  pub fn refresh(&mut self) {
    let Some(rect) = bounds(self.focus) else {
      self.hide();
      return;
    };
    if LAST_MOUSE
      .get()
      .is_some_and(|t| t.elapsed() < Duration::from_millis(300))
    {
      self.hide();
      return;
    }
    if rect != self.rect {
      self.hide();
      let short = (rect.right - rect.left).min(rect.bottom - rect.top);
      self.gesture = Gesture::new(self.mapping, short as u32);
      self.rect = rect;
    }
    if SHOWN.get() == self.hwnd || busy() {
      return;
    }
    unsafe {
      // Insert just above the game rather than forcing a desktop-wide topmost
      // surface over other applications, menus or the streaming controls.
      let above = GetWindow(self.focus.window, GW_HWNDPREV).unwrap_or(HWND_TOP);
      let insert = if above == self.hwnd || above == HWND_TOP {
        if (GetWindowLongW(self.focus.window, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST.0) != 0 {
          HWND_TOPMOST
        } else {
          HWND_TOP
        }
      } else {
        above
      };
      self.transparent(false);
      if SetWindowPos(
        self.hwnd,
        Some(insert),
        rect.left,
        rect.top,
        rect.right - rect.left,
        rect.bottom - rect.top,
        SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_NOOWNERZORDER,
      )
      .is_ok()
      {
        SHOWN.set(self.hwnd);
      }
    }
  }

  fn transparent(&mut self, on: bool) {
    unsafe {
      let style = GetWindowLongW(self.hwnd, GWL_EXSTYLE) as u32;
      let desired = if on {
        style | WS_EX_TRANSPARENT.0
      } else {
        style & !WS_EX_TRANSPARENT.0
      };
      if style != desired {
        SetWindowLongW(self.hwnd, GWL_EXSTYLE, desired as i32);
      }
    }
  }

  // Vibepollo normally lifts one contact per packet. On cancel-all the
  // synthetic device lifts the entire frame at once, and some Windows
  // versions clear POINTER_FLAG_CANCELED. Never interpret that as a tap.
  fn aborted_pair(id: u32) -> bool {
    unsafe {
      let mut source = INPUT_MESSAGE_SOURCE::default();
      let mut frame = [POINTER_INFO::default(); 2];
      let mut n = 2;
      GetCurrentInputMessageSource(&mut source).is_ok()
        && source.originId == IMO_INJECTED
        && GetPointerFrameInfo(id, &mut n, Some(frame.as_mut_ptr())).is_ok()
        && n == 2
        && frame
          .iter()
          .all(|f| f.pointerFlags.0 & POINTER_FLAG_UP.0 != 0)
    }
  }

  fn destination(&mut self, point: POINT) -> Option<HWND> {
    // Temporarily skip the surface only for the hit test. Closing it during
    // an extended click would let a rapid second contact reach the game.
    let pass = self.restore.is_some();
    self.transparent(true);
    let child = game_at(self.focus, point);
    self.transparent(pass);
    child
  }

  fn pass_button(&mut self, msg: &MSG) {
    // A stationary mouse may hit the surface with no preceding move. Let
    // Windows keep its original button state. Forward only a message that
    // actually reached us. Do not hide the window mid-drag, or Windows
    // can discard the corresponding release before it reaches the game.
    let mut source = INPUT_MESSAGE_SOURCE::default();
    if unsafe { GetCurrentInputMessageSource(&mut source) }.is_err()
      || source.deviceType != IMDT_MOUSE
    {
      return;
    }
    if unsafe { GetMessageExtraInfo() }.0 as usize == TAG {
      if matches!(msg.message, WM_LBUTTONUP | WM_RBUTTONUP) {
        return;
      }
    } else {
      self.cancel();
    }
    let Some(child) = self.destination(msg.pt) else {
      return;
    };
    unsafe {
      let mut p = msg.pt;
      if !matches!(msg.message, WM_MOUSEWHEEL | WM_MOUSEHWHEEL)
        && !ScreenToClient(child, &mut p).as_bool()
      {
        return;
      }
      let _ = PostMessageW(Some(child), msg.message, msg.wParam, coordinates(p));
    }
  }

  pub fn message(&mut self, msg: &MSG) {
    if INTERRUPTED.take() {
      self.cancel();
    }
    if msg.hwnd != self.hwnd {
      return;
    }
    match msg.message {
      WM_POINTERCAPTURECHANGED | WM_CANCELMODE => self.cancel(),
      WM_MOUSEMOVE
        if msg.wParam.0 & BUTTON_MASK != 0
          || unsafe { GetMessageExtraInfo() }.0 as usize == TAG =>
      {
        self.pass_button(msg)
      }
      WM_LBUTTONDOWN | WM_LBUTTONUP | WM_MBUTTONDOWN | WM_MBUTTONUP | WM_RBUTTONDOWN
      | WM_RBUTTONUP | WM_XBUTTONDOWN | WM_XBUTTONUP | WM_MOUSEWHEEL | WM_MOUSEHWHEEL => {
        self.pass_button(msg)
      }
      WM_POINTERDOWN | WM_POINTERUPDATE | WM_POINTERUP => {
        let id = msg.wParam.0 as u32 & 0xffff;
        let mut info = POINTER_INFO::default();
        if unsafe { GetPointerInfo(id, &mut info) }.is_err()
          || (unsafe { GetTickCount() }.wrapping_sub(info.dwTime) as i32) > 350
          || (msg.message == WM_POINTERUP && Self::aborted_pair(id))
          || info.pointerType != PT_TOUCH
          || info.hwndTarget != self.hwnd
          || (info.pointerFlags.0 & (POINTER_FLAG_CANCELED.0 | POINTER_FLAG_CAPTURECHANGED.0)) != 0
          || SHOWN.get() != self.hwnd
          || bounds(self.focus) != Some(self.rect)
        {
          self.cancel();
          return;
        }
        let p = Pos {
          x: info.ptPixelLocation.x,
          y: info.ptPixelLocation.y,
        };
        if !(self.rect.left..self.rect.right).contains(&p.x)
          || !(self.rect.top..self.rect.bottom).contains(&p.y)
        {
          self.cancel();
          return;
        }
        // A fresh primary contact also recovers from a missing final UP.
        if msg.message == WM_POINTERDOWN
          && info.pointerFlags.0 & POINTER_FLAG_PRIMARY.0 != 0
          && !self.gesture.idle()
        {
          self.cancel();
        }
        let output = match msg.message {
          WM_POINTERDOWN
            if info.pointerFlags.0 & POINTER_FLAG_PRIMARY.0 == 0 && self.gesture.idle() =>
          {
            Output::None
          }
          WM_POINTERDOWN => self.gesture.down(id, p, info.dwTime),
          WM_POINTERUPDATE => self.gesture.update(id, p, info.dwTime),
          _ => self.gesture.up(id, p, info.dwTime),
        };
        self.perform(output);
      }
      _ => unsafe {
        let _ = DispatchMessageW(msg);
      },
    }
  }

  // When a game captures the mouse it owns the release even if an input
  // surface has reappeared. For an uncaptured press Windows drops the up
  // message if a different window covers the pointer at release. Restore
  // that message only when the covering window is our own.
  fn covered_release(&self, button: Button) -> Option<(HWND, u32, LPARAM)> {
    if self.restore.is_some() || SHOWN.get() != self.hwnd {
      return None;
    }
    unsafe {
      let mut info = GUITHREADINFO {
        cbSize: size_of::<GUITHREADINFO>() as u32,
        ..Default::default()
      };
      GetGUIThreadInfo(GetWindowThreadProcessId(self.focus.window, None), &mut info).ok()?;
      let mut point = POINT::default();
      GetPhysicalCursorPos(&mut point).ok()?;
      if !info.hwndCapture.is_invalid() || WindowFromPhysicalPoint(point) != self.hwnd {
        return None;
      }
      let child = self.pressed_window;
      let mut pid = 0;
      if GetWindowThreadProcessId(child, Some(&mut pid)) == 0
        || pid != self.focus.pid
        || GetAncestor(child, GA_ROOT) != self.focus.window
        || bounds(self.focus) != Some(self.rect)
      {
        return None;
      }
      if !ScreenToClient(child, &mut point).as_bool() {
        return None;
      }
      let msg = if button == Button::Left {
        WM_LBUTTONUP
      } else {
        WM_RBUTTONUP
      };
      Some((child, msg, coordinates(point)))
    }
  }

  fn release_button(&mut self) {
    self.release = None;
    if let Some(button) = OWNED.take() {
      let up = match button {
        Button::Left => MOUSEEVENTF_LEFTUP,
        Button::Right => MOUSEEVENTF_RIGHTUP,
      };
      let covered = self.covered_release(button);
      let sent = send(&[mouse_input(up)]);
      if !sent {
        crate::log::error("Game touch release unavailable");
      } else if let Some((child, msg, pos)) = covered {
        unsafe {
          if GetForegroundWindow() == self.focus.window {
            let _ = PostMessageW(Some(child), msg, WPARAM(0), pos);
          }
        }
      }
    }
  }

  fn press(&mut self, child: HWND, at: INPUT, button: Button, drag: bool) {
    let flag = match button {
      Button::Left => MOUSEEVENTF_LEFTDOWN,
      Button::Right => MOUSEEVENTF_RIGHTDOWN,
    };
    // Some engines check the window under the pointer on the first frame
    // of a press. Leave that frame to the game, then accept the next contact
    // without waiting for the full button hold to expire.
    self.transparent(true);
    self.restore = Some(Instant::now() + FIRST_FRAME);
    if send(&[at, mouse_input(flag)]) {
      self.pressed_window = child;
      OWNED.set(Some(button));
      if !drag {
        if self.focus.extend || button == Button::Right {
          self.release = Some(Instant::now() + RELEASE);
        } else {
          self.release_button();
        }
      }
    }
  }

  fn perform(&mut self, output: Output) {
    let point = match output {
      Output::None => return,
      Output::DragEnd => {
        self.release_button();
        return;
      }
      Output::Tap(at) | Output::Fire(_, at) | Output::DragStart(at, _) | Output::DragMove(at) => at,
    };
    if matches!(output, Output::DragMove(_)) {
      if OWNED.get() != Some(Button::Left) {
        self.cancel();
        return;
      }
    } else {
      self.release_button();
      if busy() {
        self.cancel();
        return;
      }
    }
    // Revalidate the actual window under the touch, including child ownership.
    let hit = POINT {
      x: point.x,
      y: point.y,
    };
    let Some(child) = self.destination(hit) else {
      self.cancel();
      return;
    };
    let Some(at) = move_to(point) else {
      self.cancel();
      return;
    };
    match output {
      Output::Tap(_) => self.press(child, at, Button::Left, false),
      Output::DragStart(_, dest) => {
        self.press(child, at, Button::Left, true);
        self.perform(Output::DragMove(dest));
      }
      Output::DragMove(_) => {
        // Recover even when a streaming client disappears in mid-drag.
        self.release = Some(Instant::now() + DRAG_TIMEOUT);
        send(&[at]);
      }
      Output::Fire(action, _) => match action {
        Action::WheelUp | Action::WheelDown => {
          let delta = if action == Action::WheelUp {
            WHEEL_DELTA
          } else {
            WHEEL_DELTA.wrapping_neg()
          };
          // Wheel routing varies with Windows' scroll-inactive-windows
          // preference. Deliver one detent directly to the checked game
          // client without moving the system pointer.
          unsafe {
            let _ = PostMessageW(
              Some(child),
              WM_MOUSEWHEEL,
              WPARAM((delta << 16) as usize),
              coordinates(hit),
            );
          }
        }
        Action::RightClick => self.press(child, at, Button::Right, false),
        Action::Backspace => send_key(VK_BACK),
        Action::Escape => send_key(VK_ESCAPE),
        Action::PageUp => send_key(VK_PRIOR),
        Action::PageDown => send_key(VK_NEXT),
        Action::Off => {}
      },
      _ => {}
    }
  }

  pub fn tick(&mut self) -> u32 {
    let now = Instant::now();
    if INTERRUPTED.take() {
      self.cancel();
    } else if self.release.is_some_and(|at| now >= at) {
      self.release_button();
    }
    if self.restore.is_some_and(|at| now >= at) {
      self.restore = None;
      self.transparent(false);
    }
    self
      .release
      .into_iter()
      .chain(self.restore)
      .min()
      .map_or(50, |at| {
        at.saturating_duration_since(now).as_millis().min(49) as u32 + 1
      })
  }
}

impl Drop for Surface {
  fn drop(&mut self) {
    self.hide();
    unsafe {
      let _ = DestroyWindow(self.hwnd);
    }
    LAST_MOUSE.set(None);
  }
}

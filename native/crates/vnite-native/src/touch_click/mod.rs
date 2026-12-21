//! Per-executable game touch controls. Tap extension alone only delays a matching
//! promoted release. A separately enabled gesture surface owns touch contacts.
mod gesture;
mod layer;
mod policy;

use policy::{from_touch, ClickGate, Contact, ReleaseOrder};
use std::{
  cell::Cell,
  mem::size_of,
  sync::{mpsc, Mutex},
  thread,
  time::{Duration, Instant},
};
use vnite_win32::{query_process_path, HandleGuard};
use windows::Win32::{
  Foundation::{HANDLE, HWND, LPARAM, LRESULT, POINT, RECT, WAIT_FAILED, WAIT_TIMEOUT, WPARAM},
  Graphics::Gdi::ScreenToClient,
  Security::{GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY},
  System::{
    LibraryLoader::GetModuleHandleW,
    Threading::{
      OpenProcess, OpenProcessToken, WaitForSingleObject, PROCESS_QUERY_LIMITED_INFORMATION,
      PROCESS_SYNCHRONIZE,
    },
  },
  UI::{
    HiDpi::{SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2},
    Input::KeyboardAndMouse::{
      GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_LEFTUP, MOUSEINPUT,
      VK_LBUTTON,
    },
    WindowsAndMessaging::*,
  },
};

#[napi_derive::napi(object)]
pub struct TouchClickTarget {
  pub pid: u32,
  pub path: String,
  pub extend_taps: Option<bool>,
  pub swipe_up: Option<String>,
  pub swipe_down: Option<String>,
  pub two_finger_tap: Option<String>,
}

type Targets = Vec<TouchClickTarget>;

struct Worker {
  send: mpsc::Sender<Targets>,
  thread: thread::JoinHandle<()>,
}
static ORDER: ReleaseOrder = ReleaseOrder::new();
const RELEASE_TAG: usize = 0x564e_172a;
static WORKER: Mutex<Option<Worker>> = Mutex::new(None);

// The monitor only publishes changes. No thread or hook exists with the option off.
#[napi_derive::napi(js_name = "setTouchClickTargets")]
pub fn set_targets(targets: Vec<TouchClickTarget>) -> napi::Result<()> {
  let mut current = WORKER
    .lock()
    .map_err(|_| napi::Error::from_reason("Touch worker unavailable"))?;
  if targets.is_empty() {
    if let Some(worker) = current.take() {
      drop(worker.send);
      let _ = worker.thread.join();
    }
    return Ok(());
  }
  let targets = if let Some(worker) = current.as_ref() {
    match worker.send.send(targets) {
      Ok(()) => return Ok(()),
      Err(stopped) => stopped.0,
    }
  } else {
    targets
  };
  let (send, receive) = mpsc::channel();
  let thread = thread::Builder::new()
    .name("vnite-tap".into())
    .spawn(move || run(receive, targets))
    .map_err(|e| napi::Error::from_reason(e.to_string()))?;
  *current = Some(Worker { send, thread });
  Ok(())
}

struct Game {
  pid: u32,
  process: HandleGuard,
  extend: bool,
  gestures: Option<gesture::Map>,
}

impl Game {
  // Keep the process handle to distinguish an exit followed by PID reuse.
  fn open(target: TouchClickTarget) -> Option<Self> {
    if target.pid == 0 || !target.path.to_lowercase().ends_with(".exe") {
      return None;
    }
    // Older callers provide just pid + path for tap extension.
    let extend = target.extend_taps.unwrap_or(
      target.swipe_up.is_none() && target.swipe_down.is_none() && target.two_finger_tap.is_none(),
    );
    let gestures = gesture::Map::parse(
      target.swipe_up.as_deref().unwrap_or("off"),
      target.swipe_down.as_deref().unwrap_or("off"),
      target.two_finger_tap.as_deref().unwrap_or("off"),
    );
    if !extend && gestures.is_none() {
      return None;
    }
    unsafe {
      let handle = OpenProcess(
        PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE,
        false,
        target.pid,
      )
      .ok()?;
      let process = HandleGuard::new(handle);
      if query_process_path(handle).ok()?.to_lowercase() != target.path.to_lowercase() {
        return None;
      }
      // Never swallow a release for an elevated game. UIPI could prevent replacement.
      let mut token = HANDLE::default();
      OpenProcessToken(handle, TOKEN_QUERY, &mut token).ok()?;
      let token = HandleGuard::new(token);
      let mut elevation = TOKEN_ELEVATION::default();
      let mut len = 0;
      GetTokenInformation(
        token.0,
        TokenElevation,
        Some((&mut elevation as *mut TOKEN_ELEVATION).cast()),
        size_of::<TOKEN_ELEVATION>() as u32,
        &mut len,
      )
      .ok()?;
      (elevation.TokenIsElevated == 0).then_some(Self {
        pid: target.pid,
        process,
        extend,
        gestures,
      })
    }
  }
}

#[derive(Clone, Copy)]
struct Focus {
  window: HWND,
  process: HANDLE,
  pid: u32,
  extend: bool,
  gestures: Option<gesture::Map>,
}

thread_local! {
  static FOCUS: Cell<Option<Focus>> = const { Cell::new(None) };
  static GATE: Cell<ClickGate> = Cell::default();
}

fn match_window(games: &[Game]) -> Option<Focus> {
  unsafe {
    let window = GetForegroundWindow();
    let mut pid = 0;
    GetWindowThreadProcessId(window, Some(&mut pid));
    let game = games.iter().find(|g| g.pid == pid)?;
    let process = game.process.0;
    let mut rect = RECT::default();
    GetClientRect(window, &mut rect).ok()?;
    // Some engines give an input-indicator overlay the same size and PID as the game.
    if (GetWindowLongW(window, GWL_EXSTYLE) as u32 & WS_EX_NOACTIVATE.0) != 0
      || rect.right < 480
      || rect.bottom < 320
      || IsIconic(window).as_bool()
      || !IsWindowVisible(window).as_bool()
      || IsHungAppWindow(window).as_bool()
      || WaitForSingleObject(process, 0) != WAIT_TIMEOUT
      || GetSystemMetrics(SM_SWAPBUTTON) != 0
    {
      return None;
    }
    Some(Focus {
      window,
      process,
      pid,
      extend: game.extend,
      gestures: game.gestures,
    })
  }
}

// WH_MOUSE_LL supplies per-monitor coordinates. Windows can restore a
// different DPI context on callback entry even on a per-monitor thread.
fn game_at(focus: Focus, point: POINT) -> Option<HWND> {
  unsafe {
    if GetForegroundWindow() != focus.window
      || WaitForSingleObject(focus.process, 0) != WAIT_TIMEOUT
    {
      return None;
    }
    let previous = SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    if previous.0.is_null() {
      return None;
    }
    let hit = WindowFromPhysicalPoint(point);
    let mut pid = 0;
    let mut client = point;
    let mut rect = RECT::default();
    let ok = GetAncestor(hit, GA_ROOT) == focus.window
      && GetWindowThreadProcessId(hit, Some(&mut pid)) != 0
      && pid == focus.pid
      && ScreenToClient(focus.window, &mut client).as_bool()
      && GetClientRect(focus.window, &mut rect).is_ok()
      && (0..rect.right).contains(&client.x)
      && (0..rect.bottom).contains(&client.y);
    let _ = SetThreadDpiAwarenessContext(previous);
    ok.then_some(hit)
  }
}

fn touch(data: &MSLLHOOKSTRUCT) -> Option<Contact> {
  let source = data.dwExtraInfo as u32;
  let focus = FOCUS.get()?;
  if !focus.extend || !from_touch(source) || game_at(focus, data.pt).is_none() {
    return None;
  }
  Some(Contact {
    window: focus.window.0 as usize,
    source,
    x: data.pt.x,
    y: data.pt.y,
    time: data.time,
  })
}

// WH_MOUSE_LL runs on our message thread. No JS, I/O, timers or sleeps in the callback.
unsafe extern "system" fn mouse(code: i32, w: WPARAM, l: LPARAM) -> LRESULT {
  let message = w.0 as u32;
  if code == HC_ACTION as i32 && FOCUS.get().is_some_and(|focus| focus.gestures.is_some()) {
    let data = &*(l.0 as *const MSLLHOOKSTRUCT);
    if data.dwExtraInfo == layer::TAG {
      return CallNextHookEx(None, code, w, l);
    }
    if data.dwExtraInfo != RELEASE_TAG && !from_touch(data.dwExtraInfo as u32) {
      layer::mouse_activity(message);
    }
  }
  if code == HC_ACTION as i32 && matches!(message, WM_LBUTTONDOWN | WM_LBUTTONUP) {
    let data = &*(l.0 as *const MSLLHOOKSTRUCT);
    if message == WM_LBUTTONUP
      && data.dwExtraInfo == RELEASE_TAG
      && data.flags & LLMHF_INJECTED != 0
      && ORDER.stale_in_flight()
    {
      return LRESULT(1);
    }
    ORDER.advance();
    let contact = touch(data);
    let mut gate = GATE.get();
    let defer = gate.button(message == WM_LBUTTONDOWN, contact, Instant::now());
    GATE.set(gate);
    if defer {
      return LRESULT(1);
    }
  }
  CallNextHookEx(None, code, w, l)
}

fn flush(sender: Option<&mpsc::Sender<u64>>) {
  let mut gate = GATE.get();
  let Some(due) = gate.deadline() else { return };
  if !gate.take_release(if sender.is_none() {
    due
  } else {
    Instant::now()
  }) {
    return;
  }
  GATE.set(gate);
  if sender.is_some_and(|tx| tx.send(ORDER.ticket()).is_ok()) {
    return;
  }
  // The hook has already been removed at teardown.
  if !send_up() {
    crate::log::error("Touch click release unavailable");
  }
}

fn send_up() -> bool {
  unsafe {
    if GetAsyncKeyState(VK_LBUTTON.0 as i32) >= 0 {
      return true;
    }
    let up = INPUT {
      r#type: INPUT_MOUSE,
      Anonymous: INPUT_0 {
        mi: MOUSEINPUT {
          dwFlags: MOUSEEVENTF_LEFTUP,
          dwExtraInfo: RELEASE_TAG,
          ..Default::default()
        },
      },
    };
    SendInput(&[up], size_of::<INPUT>() as i32) == 1
  }
}

struct Hook(HHOOK, Option<layer::Surface>);
impl Hook {
  fn install(focus: Focus) -> Option<Self> {
    unsafe {
      let module = GetModuleHandleW(None).ok()?;
      let hook = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse), Some(module.into()), 0).ok()?;
      FOCUS.set(Some(focus));
      let surface = focus
        .gestures
        .and_then(|map| layer::Surface::open(focus, map));
      Some(Self(hook, surface))
    }
  }
}

impl Drop for Hook {
  fn drop(&mut self) {
    drop(self.1.take());
    unsafe {
      let _ = UnhookWindowsHookEx(self.0);
    }
    FOCUS.set(None);
    flush(None);
    GATE.set(ClickGate::default());
  }
}

// SendInput can synchronously call back into WH_MOUSE_LL. Keep pumping
// messages on the hook thread even while Windows is processing a release.
fn run(receive: mpsc::Receiver<Targets>, targets: Targets) {
  let (post, requests) = mpsc::channel();
  let (reject, failures) = mpsc::channel();
  let Ok(sender) = thread::Builder::new()
    .name("vnite-tap-up".into())
    .spawn(move || {
      while let Ok(ticket) = requests.recv() {
        if ORDER.begin(ticket) {
          let ok = send_up();
          ORDER.finish();
          if !ok {
            let _ = reject.send(ticket);
          }
        }
      }
    })
  else {
    crate::log::error("Could not start touch click sender");
    return;
  };
  pump(receive, targets, &post, failures);
  drop(post);
  let _ = sender.join();
}

fn pump(
  receive: mpsc::Receiver<Targets>,
  mut targets: Targets,
  post: &mpsc::Sender<u64>,
  failures: mpsc::Receiver<u64>,
) {
  unsafe {
    let _ = SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
  }
  loop {
    let games: Vec<_> = targets.into_iter().filter_map(Game::open).collect();
    if games.is_empty() {
      let Ok(next) = receive.recv() else { return };
      targets = next;
      continue;
    }
    let mut hook = None;
    let mut next_check = Instant::now();
    loop {
      // High-polling-rate mice can wake the message loop thousands of times
      // per second. Only touches need a fresh window hit test on each event.
      if Instant::now() >= next_check {
        let focus = match_window(&games);
        if FOCUS.get().map(|f| f.window) != focus.map(|f| f.window) {
          drop(hook.take());
          hook = focus.and_then(Hook::install);
        }
        if let Some(surface) = hook.as_mut().and_then(|h| h.1.as_mut()) {
          surface.refresh();
        }
        next_check = Instant::now() + Duration::from_millis(50);
      }

      if hook.is_none() {
        match receive.recv_timeout(Duration::from_millis(120)) {
          Ok(next) => {
            targets = next;
            break;
          }
          Err(mpsc::RecvTimeoutError::Timeout) => continue,
          Err(_) => return,
        }
      }

      unsafe {
        // PeekMessage dispatches the nonqueued low-level callbacks on this thread.
        let mut msg = MSG::default();
        let ready = PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool();
        let mut next_wake = 50;
        if let Some(surface) = hook.as_mut().and_then(|h| h.1.as_mut()) {
          if ready {
            surface.message(&msg);
          }
          next_wake = surface.tick();
        }
        for ticket in failures.try_iter() {
          if ticket == ORDER.ticket() {
            let mut gate = GATE.get();
            if !gate.retry_after_failure(Instant::now()) {
              crate::log::error("Touch click release unavailable");
            }
            GATE.set(gate);
          }
        }
        flush(Some(post));
        match receive.try_recv() {
          Ok(next) => {
            targets = next;
            break;
          }
          Err(mpsc::TryRecvError::Empty) => {}
          Err(_) => return,
        }
        let timeout = GATE.get().deadline().map_or(next_wake, |due| {
          due
            .saturating_duration_since(Instant::now())
            .as_millis()
            .min(next_wake.into()) as u32
            + 1
        });
        if MsgWaitForMultipleObjectsEx(None, timeout, QS_ALLINPUT, MWMO_INPUTAVAILABLE)
          == WAIT_FAILED
        {
          return;
        }
      }
    }
  }
}

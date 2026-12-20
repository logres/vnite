use windows::{
  core::BOOL,
  Win32::{
    Foundation::{HWND, LPARAM},
    UI::WindowsAndMessaging::{EnumWindows, GetWindowThreadProcessId},
  },
};

struct WindowQuery {
  pids: Vec<u32>,
  handles: Vec<i64>,
}

// Keep the per-window callback entirely native. No window titles or handles
// from other processes cross the JS boundary.
pub fn get_process_windows(pids: Vec<u32>) -> Vec<i64> {
  if pids.is_empty() {
    return Vec::new();
  }
  let mut query = WindowQuery {
    pids,
    handles: Vec::new(),
  };
  let context = LPARAM(&mut query as *mut WindowQuery as isize);
  // EnumWindows calls collect_window synchronously and never retains context.
  if unsafe { EnumWindows(Some(collect_window), context) }.is_err() {
    return Vec::new();
  }
  query.handles
}

unsafe extern "system" fn collect_window(hwnd: HWND, context: LPARAM) -> BOOL {
  // The caller keeps the query alive and grants exclusive access during enumeration.
  let query = unsafe { &mut *(context.0 as *mut WindowQuery) };
  let mut pid = 0;
  unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
  if pid != 0 && query.pids.contains(&pid) {
    query.handles.push(hwnd.0 as i64);
  }
  BOOL(1)
}

use crate::win32;

#[test]
fn test_get_process_path() {
  assert_eq!(
    win32::query_process_path_by_pid(std::process::id()).unwrap(),
    std::env::current_exe().unwrap().to_string_lossy()
  );
  assert!(win32::query_process_path_by_pid(0).is_err());
}

#[test]
fn test_send_notification() {
  win32::send_notification(
    "vnite".to_string(),
    Some("Notification Title".to_string()),
    Some("Line 1".to_string()),
    Some("Line 2".to_string()),
    None,
    Some(false),
  );

  crate::win32::send_notification(
    "vnite".to_string(),
    Some("Notification Title2".to_string()),
    Some("Line 1".to_string()),
    Some("Line 2".to_string()),
    Some(r"c:\\test.webp".to_string()),
    Some(false),
  );
}

#[test]
fn test_get_process_windows() {
  use windows::{
    core::w,
    Win32::UI::WindowsAndMessaging::{CreateWindowExW, DestroyWindow, WS_POPUP},
  };

  // A captionless, hidden popup exercises enumeration without showing UI.
  let hwnd = unsafe {
    CreateWindowExW(
      Default::default(),
      w!("STATIC"),
      w!(""),
      WS_POPUP,
      0,
      0,
      320,
      240,
      None,
      None,
      None,
      None,
    )
  }
  .unwrap();
  let own = std::process::id();
  let handle = hwnd.0 as i64;
  assert!(win32::get_process_windows(vec![]).is_empty());
  assert!(win32::get_process_windows(vec![0]).is_empty());
  for _ in 0..8 {
    let handles = win32::get_process_windows(vec![own, own]);
    assert_eq!(handles.iter().filter(|&&id| id == handle).count(), 1);
  }
  unsafe { DestroyWindow(hwnd).unwrap() };
  assert!(!win32::get_process_windows(vec![own]).contains(&handle));
}

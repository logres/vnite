use std::sync::atomic::{AtomicU64, Ordering::SeqCst};
use std::time::{Duration, Instant};

// One hook thread produces releases and one sender consumes them. A new
// button action can arrive either before dispatch or inside SendInput.
pub struct ReleaseOrder {
  current: AtomicU64,
  sending: AtomicU64,
}

impl ReleaseOrder {
  pub const fn new() -> Self {
    Self {
      current: AtomicU64::new(1),
      sending: AtomicU64::new(0),
    }
  }

  pub fn advance(&self) {
    self.current.fetch_add(1, SeqCst);
  }

  pub fn ticket(&self) -> u64 {
    self.current.load(SeqCst)
  }

  pub fn begin(&self, ticket: u64) -> bool {
    if ticket != self.ticket() {
      return false;
    }
    self.sending.store(ticket, SeqCst);
    true
  }

  pub fn stale_in_flight(&self) -> bool {
    let sent = self.sending.load(SeqCst);
    sent != 0 && sent != self.ticket()
  }

  pub fn finish(&self) {
    self.sending.store(0, SeqCst);
  }
}

const HOLD: Duration = Duration::from_millis(64);
const MAX_TAP_MS: u32 = 24;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Contact {
  pub window: usize,
  pub source: u32,
  pub x: i32,
  pub y: i32,
  pub time: u32,
}

// Windows marks mouse events promoted from touch with MI_WP_SIGNATURE
// and bit 7. The other seven bits distinguish contacts from one another.
pub fn from_touch(source: u32) -> bool {
  source & 0xffff_ff80 == 0xff51_5780
}

#[derive(Default, Clone, Copy)]
pub struct ClickGate {
  down: Option<Contact>,
  release: Option<Instant>,
  can_retry: bool,
}

impl ClickGate {
  pub fn button(&mut self, pressed: bool, contact: Option<Contact>, now: Instant) -> bool {
    // A later left-button action owns the button. Never let a delayed
    // release cut short a new physical press or another gesture.
    self.release = None;
    self.can_retry = false;
    if pressed {
      self.down = contact;
      return false;
    }
    if let (Some(down), Some(up)) = (self.down.take(), contact) {
      if from_touch(down.source)
        && down.source == up.source
        && down.window == up.window
        && (down.x, down.y) == (up.x, up.y)
        && up.time.wrapping_sub(down.time) <= MAX_TAP_MS
      {
        self.release = Some(now + HOLD);
        self.can_retry = true;
        return true;
      }
    }
    false
  }

  // Only for an explicit zero return from SendInput. Never replay an accepted up.
  pub fn retry_after_failure(&mut self, now: Instant) -> bool {
    if !self.can_retry || self.release.is_some() {
      return false;
    }
    self.can_retry = false;
    self.release = Some(now + Duration::from_millis(12));
    true
  }

  pub fn deadline(&self) -> Option<Instant> {
    self.release
  }

  pub fn take_release(&mut self, now: Instant) -> bool {
    if self.release.is_some_and(|time| time <= now) {
      self.release = None;
      return true;
    }
    false
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn tap(time: u32) -> Contact {
    Contact {
      window: 1,
      source: 0xff5157f1,
      x: 480,
      y: 500,
      time,
    }
  }

  #[test]
  fn one_stationary_tap_releases_once_even_across_a_clock_tick() {
    for gap in [0, 16] {
      let mut gate = ClickGate::default();
      let now = Instant::now();
      assert!(!gate.button(true, Some(tap(100)), now));
      assert!(gate.button(false, Some(tap(100 + gap)), now));
      assert!(!gate.take_release(now + Duration::from_millis(40)));
      assert!(gate.take_release(now + Duration::from_millis(65)));
      assert!(!gate.take_release(now + Duration::from_millis(90)));
    }
  }

  #[test]
  fn pass_through_mouse_pen_drag_hold_and_focus_changes() {
    let now = Instant::now();
    let mut gate = ClickGate::default();
    let first = tap(0);
    for end in [
      Contact { source: 0, ..first },
      Contact {
        source: 0xff515701,
        ..first
      },
      Contact {
        source: 0xff5157f2,
        ..first
      },
      Contact { window: 2, ..first },
      Contact { x: 490, ..first },
      Contact { y: 490, ..first },
      tap(50),
    ] {
      assert!(!gate.button(true, Some(first), now));
      assert!(!gate.button(false, Some(end), now));
    }
    for source in [0, 0xff515701, 0xff515700, 0x12345780] {
      let other = Some(Contact { source, ..first });
      assert!(!gate.button(true, other, now));
      assert!(!gate.button(false, other, now));
    }
    assert!(!gate.button(true, Some(first), now));
    assert!(!gate.button(false, None, now));
    assert!(!gate.button(false, Some(first), now));
    assert!(!gate.take_release(now + HOLD));
  }

  #[test]
  fn a_rejected_release_can_retry_once_unless_a_new_action_takes_over() {
    let now = Instant::now();
    let due = now + HOLD;
    for interrupt in [false, true] {
      let mut gate = ClickGate::default();
      assert!(!gate.button(true, Some(tap(50)), now));
      assert!(gate.button(false, Some(tap(50)), now));
      assert!(gate.take_release(due));
      assert!(gate.retry_after_failure(due));
      assert!(!gate.take_release(due));
      if interrupt {
        assert!(!gate.button(true, None, due));
      }
      assert_eq!(
        gate.take_release(due + Duration::from_millis(25)),
        !interrupt
      );
      assert!(!gate.retry_after_failure(due + Duration::from_millis(25)));
      assert!(gate.deadline().is_none());
    }
  }

  #[test]
  fn queued_or_in_flight_releases_must_not_end_a_new_press() {
    let order = ReleaseOrder::new();
    order.advance();
    let old = order.ticket();
    order.advance();
    assert!(
      !order.begin(old),
      "a stale queued release should not be sent"
    );

    let current = order.ticket();
    assert!(order.begin(current));
    assert!(!order.stale_in_flight());
    order.advance();
    assert!(
      order.stale_in_flight(),
      "ignore our own late release in the hook"
    );
    order.finish();
    assert!(!order.stale_in_flight());
    assert!(order.begin(order.ticket()));
    order.finish();
  }

  #[test]
  fn a_new_left_press_must_never_be_released_by_an_old_timer() {
    let now = Instant::now();
    let mut gate = ClickGate::default();
    assert!(!gate.button(true, Some(tap(u32::MAX - 4)), now));
    assert!(gate.button(false, Some(tap(3)), now));
    assert!(!gate.button(true, None, now + Duration::from_millis(20)));
    assert!(!gate.take_release(now + HOLD));
    assert!(!gate.button(false, None, now + Duration::from_secs(1)));
  }
}

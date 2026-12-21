//! Pointer contacts in, one verified game action out. No Win32 calls or wall-clock sleeps.

// A pair must have finished well before a streaming client's two-finger hold
// can take ownership. Compare packet times, not how fast the queue was drained.
const JOIN_MS: u32 = 155;
const PAIR_MS: u32 = 240;
const TAP_MS: u32 = 500;
const SWIPE_MS: u32 = 850;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Action {
  Off,
  WheelUp,
  WheelDown,
  Backspace,
  PageUp,
  PageDown,
  RightClick,
  Escape,
}

impl Action {
  fn parse(value: &str) -> Option<Self> {
    Some(match value {
      "off" => Self::Off,
      "wheelUp" => Self::WheelUp,
      "wheelDown" => Self::WheelDown,
      "backspace" => Self::Backspace,
      "pageUp" => Self::PageUp,
      "pageDown" => Self::PageDown,
      "rightClick" => Self::RightClick,
      "escape" => Self::Escape,
      _ => return None,
    })
  }
}

#[derive(Clone, Copy)]
pub(super) struct Map {
  up: Action,
  down: Action,
  pair: Action,
}

impl Map {
  pub fn parse(up: &str, down: &str, pair: &str) -> Option<Self> {
    let map = Self {
      up: Action::parse(up)?,
      down: Action::parse(down)?,
      pair: Action::parse(pair)?,
    };
    [map.up, map.down, map.pair]
      .iter()
      .any(|a| *a != Action::Off)
      .then_some(map)
  }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Pos {
  pub x: i32,
  pub y: i32,
}

impl Pos {
  fn distance(self, to: Self) -> u32 {
    self.x.abs_diff(to.x).max(self.y.abs_diff(to.y))
  }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Output {
  None,
  Tap(Pos),
  Fire(Action, Pos),
  DragStart(Pos, Pos),
  DragMove(Pos),
  DragEnd,
}

impl Output {
  fn fire(action: Action, point: Pos) -> Self {
    if action == Action::Off {
      Self::None
    } else {
      Self::Fire(action, point)
    }
  }
}

pub(super) struct Gesture {
  map: Map,
  slop: u32,
  swipe: u32,
  contacts: Vec<(u32, Pos)>,
  start: Pos,
  time: u32,
  moved: bool,
  vertical: bool,
  pair: Option<Pos>,
  dragging: bool,
  rejected: bool,
}

impl Gesture {
  pub fn new(map: Map, short_side: u32) -> Self {
    Self {
      map,
      slop: (short_side / 48).clamp(10, 42),
      swipe: (short_side / 12).clamp(36, 160),
      contacts: Vec::with_capacity(3),
      start: Pos { x: 0, y: 0 },
      time: 0,
      moved: false,
      vertical: false,
      pair: None,
      dragging: false,
      rejected: false,
    }
  }

  // Leave rejected contacts tracked until all of them lift. Losing one
  // finger must never turn the rest of a pinch into a fresh single tap.
  fn reject(&mut self) -> Output {
    self.rejected = true;
    if std::mem::take(&mut self.dragging) {
      Output::DragEnd
    } else {
      Output::None
    }
  }

  pub fn idle(&self) -> bool {
    self.contacts.is_empty()
  }

  pub fn cancel(&mut self) -> Output {
    self.contacts.clear();
    self.reject()
  }

  pub fn down(&mut self, id: u32, at: Pos, time: u32) -> Output {
    if self.contacts.iter().any(|(i, _)| *i == id) {
      return self.reject();
    }
    self.contacts.push((id, at));
    match self.contacts.len() {
      1 => {
        self.start = at;
        self.time = time;
        self.pair = None;
        self.moved = false;
        self.vertical = false;
        self.dragging = false;
        self.rejected = false;
      }
      2 if !self.rejected
        && self.pair.is_none()
        && !self.moved
        && time.wrapping_sub(self.time) <= JOIN_MS =>
      {
        self.pair = Some(Pos {
          x: self.start.x.midpoint(at.x),
          y: self.start.y.midpoint(at.y),
        });
      }
      _ => return self.reject(),
    }
    Output::None
  }

  pub fn update(&mut self, id: u32, at: Pos, time: u32) -> Output {
    let Some(&(_, origin)) = self.contacts.iter().find(|(i, _)| *i == id) else {
      return Output::None;
    };
    if self.rejected {
      return Output::None;
    }
    if self.dragging {
      return Output::DragMove(at);
    }
    let age = time.wrapping_sub(self.time);
    if self.pair.is_some() {
      if age > PAIR_MS || origin.distance(at) > self.slop {
        return self.reject();
      }
      return Output::None;
    }
    let dx = at.x.abs_diff(origin.x);
    let dy = at.y.abs_diff(origin.y);
    self.moved |= dx.max(dy) > self.slop;
    self.vertical |= dy > self.slop && dy >= dx;
    // Leave a short joining interval before initiating a slider drag.
    if !self.vertical && age >= JOIN_MS && dx >= 2 * self.slop && dx >= 2 * dy {
      self.dragging = true;
      return Output::DragStart(origin, at);
    }
    Output::None
  }

  pub fn up(&mut self, id: u32, at: Pos, time: u32) -> Output {
    let Some(index) = self.contacts.iter().position(|(i, _)| *i == id) else {
      return Output::None;
    };
    let (_, from) = self.contacts.swap_remove(index);
    if self.rejected {
      return Output::None;
    }
    if std::mem::take(&mut self.dragging) {
      return Output::DragEnd;
    }
    let age = time.wrapping_sub(self.time);
    if let Some(center) = self.pair {
      if age > PAIR_MS || from.distance(at) > self.slop {
        return self.reject();
      }
      if self.contacts.is_empty() {
        return Output::fire(self.map.pair, center);
      }
      return Output::None;
    }
    if !self.moved && age <= TAP_MS && from.distance(at) <= self.slop {
      return Output::Tap(from);
    }
    let dy = from.y.abs_diff(at.y);
    if age <= SWIPE_MS && dy >= self.swipe && dy * 2 >= from.x.abs_diff(at.x) * 3 {
      return Output::fire(
        if at.y < from.y {
          self.map.up
        } else {
          self.map.down
        },
        from,
      );
    }
    Output::None
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  const A: Pos = Pos { x: 400, y: 400 };
  const B: Pos = Pos { x: 490, y: 400 };
  const UP: Pos = Pos { x: 408, y: 230 };

  fn recognizer() -> Gesture {
    Gesture::new(
      Map {
        up: Action::WheelUp,
        down: Action::Off,
        pair: Action::RightClick,
      },
      1080,
    )
  }

  #[test]
  fn waits_for_release_and_never_advances_text_during_a_swipe() {
    let mut g = recognizer();
    assert_eq!(g.down(1, A, 0), Output::None);
    assert_eq!(g.update(1, UP, 100), Output::None);
    assert_eq!(g.up(1, UP, 120), Output::Fire(Action::WheelUp, A));
    assert_eq!(g.up(1, UP, 140), Output::None);
    g.down(2, A, 500);
    assert_eq!(g.up(2, Pos { x: 407, y: 395 }, 575), Output::Tap(A));
    g.down(2, UP, 600);
    assert_eq!(g.up(2, A, 700), Output::None);
  }

  #[test]
  fn requires_a_clear_vertical_swipe_and_uses_the_selected_mapping() {
    let mut g = recognizer();
    g.map.down = Action::PageDown;
    for (start, end, expected) in [
      (UP, A, Output::Fire(Action::PageDown, UP)),
      (A, Pos { x: 494, y: 303 }, Output::None),
      (A, Pos { x: 406, y: 345 }, Output::None),
    ] {
      g.down(4, start, 90);
      assert_eq!(g.up(4, end, 220), expected);
    }
    g.down(1, A, 1);
    g.update(1, UP, 90);
    assert_eq!(g.up(1, A, 140), Output::None);
    g.down(1, A, 1);
    assert_eq!(g.up(1, UP, 1001), Output::None);
  }

  #[test]
  fn two_fingers_release_in_either_order_once_even_across_clock_wrap() {
    for (id, other) in [(7, 11), (11, 7)] {
      let mut g = recognizer();
      g.down(7, A, u32::MAX - 55);
      g.down(11, B, 1);
      let pos = |i| if i == 7 { A } else { B };
      assert_eq!(g.up(id, pos(id), 46), Output::None);
      assert_eq!(
        g.up(other, pos(other), 75),
        Output::Fire(Action::RightClick, Pos { x: 445, y: 400 })
      );
      assert_eq!(g.up(other, pos(other), 76), Output::None);
    }
  }

  #[test]
  fn no_click_after_hold_late_join_pinch_cancel_or_third_finger() {
    for mode in ["hold", "late", "pinch", "cancel", "third", "late-release"] {
      let mut g = recognizer();
      g.down(1, A, 0);
      assert_eq!(
        g.down(2, B, if mode == "late" { 180 } else { 45 }),
        Output::None
      );
      if mode == "cancel" {
        assert_eq!(g.cancel(), Output::None)
      }
      if mode == "pinch" {
        g.update(2, UP, 58);
      }
      if mode == "third" {
        g.down(3, UP, 65);
        g.up(3, UP, 80);
      }
      assert_eq!(
        g.up(
          2,
          B,
          if mode == "hold" {
            370
          } else if mode == "late" {
            195
          } else {
            90
          }
        ),
        Output::None
      );
      assert_eq!(
        g.up(
          1,
          A,
          match mode {
            "hold" => 410,
            "late-release" => 300,
            _ => 205,
          }
        ),
        Output::None
      );
      g.down(4, A, 460);
      assert_eq!(g.up(4, A, 510), Output::Tap(A));
    }
  }

  #[test]
  fn horizontal_controls_drag_once_and_cancel_releases_owned_button() {
    let mut g = recognizer();
    g.down(1, A, 0);
    assert_eq!(g.update(1, B, 175), Output::DragStart(A, B));
    assert_eq!(g.update(1, A, 220), Output::DragMove(A));
    assert_eq!(g.up(1, A, 255), Output::DragEnd);
    g.down(1, A, 500);
    assert_eq!(g.update(1, B, 675), Output::DragStart(A, B));
    assert_eq!(g.down(2, B, 715), Output::DragEnd);
    assert_eq!(g.up(1, B, 770), Output::None);
    assert_eq!(g.up(2, B, 790), Output::None);
  }

  #[test]
  fn allowlist_rejects_malformed_configs_and_empty_profiles() {
    assert!(Map::parse("backspace", "off", "escape").is_some());
    assert!(Map::parse("off", "off", "off").is_none());
    assert!(Map::parse("wheelUp", "off", "alt+f4").is_none());
  }
}

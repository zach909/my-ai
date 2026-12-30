// The size of a window follows the screen it is on.
//
// The main window opens on most of the screen's free area (all of it on a small screen); a window with a size of its
// own (the popup) grows on a big screen and shrinks on a small one. When the window comes to another screen, or the
// screen changes (another resolution, a monitor plugged in or out, a panel), it takes the same share of the new one.
// What is inside is drawn larger in a very large window, so it can still be read on a big screen without scaling.
//
// Only sums here, in the desktop's own units (a screen set to 200% counts as half as many); gtk.rs does the asking.

use crate::screen_line::Rect;

/// Room for the title bar a desktop may put on top, which is not part of the size GTK is given.
const TITLE_BAR: i32 = 48;
/// Under this free area the main window fills the screen.
const SMALL: (i32, i32) = (1200, 700);
/// The screen height the popup's own size is meant for, and the largest that anything is drawn.
const PLAIN_HEIGHT: f64 = 1200.0;
const MAX_ZOOM: f64 = 2.5;
const MIN_ZOOM: f64 = 0.75;
/// A main window up to this size draws its page at the normal size.
const PLAIN_WINDOW: (f64, f64) = (1800.0, 1100.0);

fn share(whole: i32, part: f64) -> i32 {
    (f64::from(whole) * part).round() as i32
}

/// Never larger than the free area, title bar included, and never uselessly small.
pub fn inside(area: Rect, (w, h): (i32, i32)) -> (i32, i32) {
    (w.min(area.w).max(120), h.min(area.h - TITLE_BAR).max(80))
}

/// The size a window opens at. `own` is the size it was made for (`--size`), or None for the main window.
pub fn opening_size(area: Rect, own: Option<(i32, i32)>) -> (i32, i32) {
    let wanted = match own {
        Some((w, h)) => {
            let grow = (f64::from(area.h) / PLAIN_HEIGHT).clamp(1.0, MAX_ZOOM);
            (share(w, grow).min(share(area.w, 0.95)), share(h, grow))
        }
        None => (share(area.w, 0.82), share(area.h, 0.86)),
    };
    inside(area, wanted)
}

/// Does the main window fill this screen?
pub fn fills(area: Rect) -> bool {
    area.w < SMALL.0 || area.h < SMALL.1
}

/// The same share of the new free area as the window had of the old one.
pub fn moved_size(old: Rect, new: Rect, size: (i32, i32), own: Option<(i32, i32)>) -> (i32, i32) {
    if own.is_some() {
        return opening_size(new, own);
    }
    let part = |now: i32, of: i32| f64::from(now) / f64::from(of.max(1));
    inside(new, (share(new.w, part(size.0, old.w)), share(new.h, part(size.1, old.h))))
}

/// Where the window's top left corner goes so that all of it is on the screen.
pub fn moved_place(area: Rect, (x, y): (i32, i32), (w, h): (i32, i32)) -> (i32, i32) {
    let along = |at: i32, from: i32, room: i32, len: i32| at.min(from + room - len).max(from);
    (along(x, area.x, area.w, w), along(y, area.y, area.h, h + TITLE_BAR))
}

/// How large the page is drawn in a window of this size, in steps of 5%.
pub fn zoom(size: (i32, i32), own: Option<(i32, i32)>) -> f64 {
    let (w, h, least) = match own {
        Some((w, h)) => (f64::from(w), f64::from(h), MIN_ZOOM),
        None => (PLAIN_WINDOW.0, PLAIN_WINDOW.1, 1.0),
    };
    let z = (f64::from(size.0) / w).min(f64::from(size.1) / h).clamp(least, MAX_ZOOM);
    ((z * 20.0 + 1e-6).floor() / 20.0).max(least)
}

#[cfg(test)]
mod tests {
    use super::*;

    const POPUP: Option<(i32, i32)> = Some((360, 300));
    fn area(w: i32, h: i32) -> Rect {
        Rect { x: 0, y: 32, w, h: h - 32 }
    }

    #[test]
    fn every_window_fits_every_screen() {
        for (w, h) in [(320, 240), (640, 480), (800, 600), (1024, 600), (1366, 768), (1920, 1080), (1080, 1920), (3440, 1440), (3840, 2160), (7680, 4320)] {
            for own in [None, POPUP] {
                let a = area(w, h);
                let (ww, wh) = opening_size(a, own);
                assert!(ww <= a.w && wh + TITLE_BAR <= a.h, "{own:?} on {w}x{h} is {ww}x{wh}");
            }
        }
    }

    #[test]
    fn the_main_window_grows_with_the_screen_and_fills_a_small_one() {
        assert!(fills(area(1024, 600)) && fills(area(1280, 720)) && !fills(area(1366, 768)) && !fills(area(1920, 1080)));
        let sizes: Vec<_> = [(1366, 768), (1920, 1080), (2560, 1440), (3840, 2160)].iter().map(|&(w, h)| opening_size(area(w, h), None)).collect();
        assert!(sizes.windows(2).all(|p| p[0].0 < p[1].0 && p[0].1 < p[1].1), "{sizes:?}");
    }

    #[test]
    fn the_popup_keeps_its_size_on_an_ordinary_screen_and_grows_on_a_big_one() {
        assert_eq!(opening_size(area(1366, 768), POPUP), (360, 300));
        assert_eq!(opening_size(area(1920, 1080), POPUP), (360, 300));
        let big = opening_size(area(3840, 2160), POPUP);
        assert!(big.0 > 600 && big.1 > 500, "{big:?}");
        assert!(zoom(big, POPUP) > 1.6);
    }

    #[test]
    fn a_window_takes_the_same_share_of_another_screen() {
        let (small, big) = (area(1366, 768), area(3840, 2160));
        assert_eq!(moved_size(small, big, (683, 368), None), (1920, 1064));
        // Too large for the new screen: cut to what fits.
        let cut = moved_size(small, small, (5000, 5000), None);
        assert_eq!(cut, (1366, small.h - TITLE_BAR));
        assert_eq!(moved_size(big, small, (632, 526), POPUP), (360, 300));
    }

    #[test]
    fn a_window_left_outside_comes_back_in() {
        let a = Rect { x: 100, y: 32, w: 1000, h: 700 };
        assert_eq!(moved_place(a, (3000, 2000), (400, 300)), (700, 384));
        assert_eq!(moved_place(a, (0, 0), (400, 300)), (100, 32));
        assert_eq!(moved_place(a, (200, 60), (400, 300)), (200, 60));
    }

    #[test]
    fn pages_are_drawn_larger_only_in_very_large_windows() {
        assert_eq!(zoom((1100, 800), None), 1.0);
        assert_eq!(zoom((1920, 1040), None), 1.0);
        assert_eq!(zoom((400, 300), None), 1.0);
        assert_eq!(zoom((3148, 1830), None), 1.65);
        assert_eq!(zoom((360, 300), POPUP), 1.0);
        assert_eq!(zoom((240, 160), POPUP), MIN_ZOOM);
    }
}

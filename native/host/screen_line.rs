// The line around the screen while the Ctrl+Alt+Space popup is open.
//
// The popup starts this same program a second time with `--screen-line-only` (start_beside). It is a program of its own
// because it has to talk to the X server (Xwayland on a Wayland desktop): Wayland itself does not let a program choose
// where its window goes, and the popup must stay a normal Wayland window there. It ends when the popup does, however
// the popup ends, because the pipe the popup holds open closes with it.
//
// Each monitor gets four thin strips, one per side, never one window over the whole screen: desktops treat a
// screen-sized window as a full-screen app and hide their top bar. Clicks go straight through the strips.
// If it cannot be shown (no X server, no GTK) there is just no line; the popup is not affected.

use crate::gtk::{c, open_lib, sym, P};
use std::ffi::{c_char, c_int, c_uint, c_ulong};
use std::io::Read;
use std::process::{Command, Stdio};
use std::ptr::null_mut;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::OnceLock;

/// The silver line itself, in pixels, and how deep a strip reaches in with the soft shade that keeps the line
/// visible over a white window.
const LINE: i32 = 3;
const DEPTH: i32 = 14;
/// The app's soft silver, #d8d8d8 (AGENTS.md, "VISUAL STYLE").
const SILVER: f64 = 216.0 / 255.0;
const FADE_STEPS: u32 = 18;

#[derive(Clone, Copy, Debug, PartialEq)]
#[repr(C)]
pub struct Rect {
    pub x: c_int,
    pub y: c_int,
    pub w: c_int,
    pub h: c_int,
}

/// The four strips along the sides of a monitor: top and bottom full width, the sides between them, no overlap.
pub fn strips(m: Rect, depth: i32) -> [Rect; 4] {
    let d = depth.min(m.w / 2).min(m.h / 2).max(1);
    [
        Rect { x: m.x, y: m.y, w: m.w, h: d },
        Rect { x: m.x, y: m.y + m.h - d, w: m.w, h: d },
        Rect { x: m.x, y: m.y + d, w: d, h: (m.h - 2 * d).max(1) },
        Rect { x: m.x + m.w - d, y: m.y + d, w: d, h: (m.h - 2 * d).max(1) },
    ]
}

/// Grey level and opacity of the ring `inset` pixels in from the screen's edge.
pub fn ring(inset: i32) -> (f64, f64) {
    if inset < LINE {
        return (SILVER, 0.95);
    }
    let left = 1.0 - f64::from(inset - LINE) / f64::from(DEPTH - LINE);
    (0.0, 0.35 * left * left)
}

/// Start the line next to the popup. The returned pipe has to stay open for as long as the line should show.
pub fn start_beside() -> Option<std::process::ChildStdin> {
    let exe = std::env::current_exe().ok()?;
    let mut child = Command::new(exe)
        .arg("--screen-line-only")
        .env("GDK_BACKEND", "x11")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    child.stdin.take()
}

struct Api {
    cairo_set_source_rgba: unsafe extern "C" fn(P, f64, f64, f64, f64),
    cairo_set_operator: unsafe extern "C" fn(P, c_int),
    cairo_set_line_width: unsafe extern "C" fn(P, f64),
    cairo_paint: unsafe extern "C" fn(P),
    cairo_translate: unsafe extern "C" fn(P, f64, f64),
    cairo_new_sub_path: unsafe extern "C" fn(P),
    cairo_arc: unsafe extern "C" fn(P, f64, f64, f64, f64, f64),
    cairo_close_path: unsafe extern "C" fn(P),
    cairo_stroke: unsafe extern "C" fn(P),
    queue_draw: unsafe extern "C" fn(P),
}

struct Strip {
    window: usize,
    monitor: Rect,
    place: Rect,
}

struct Line {
    api: Api,
    strips: Vec<Strip>,
    /// Whether the desktop can show see-through windows. Without it the line is plain silver, LINE pixels thick.
    see_through: bool,
    step: AtomicU32,
}
static SHOWN: OnceLock<Line> = OnceLock::new();

unsafe extern "C" fn on_draw(_widget: P, cr: P, data: P) -> c_int {
    use std::f64::consts::{FRAC_PI_2, PI};
    let Some(line) = SHOWN.get() else { return 1 };
    let (a, strip) = (&line.api, &line.strips[data as usize]);
    if !line.see_through {
        (a.cairo_set_source_rgba)(cr, SILVER, SILVER, SILVER, 1.0);
        (a.cairo_paint)(cr);
        return 1;
    }
    (a.cairo_set_operator)(cr, 0); // CLEAR
    (a.cairo_paint)(cr);
    (a.cairo_set_operator)(cr, 2); // OVER
    let t = f64::from(line.step.load(Ordering::Relaxed)) / f64::from(FADE_STEPS);
    let shown = 1.0 - (1.0 - t).powi(3);
    let (m, p) = (strip.monitor, strip.place);
    (a.cairo_translate)(cr, f64::from(m.x - p.x), f64::from(m.y - p.y));
    (a.cairo_set_line_width)(cr, 1.0);
    let (w, h) = (f64::from(m.w), f64::from(m.h));
    // One-pixel rings from the edge inward, with round corners. Each strip draws them all and shows its own part.
    for inset in 0..DEPTH {
        let i = f64::from(inset) + 0.5;
        let (r, far) = (f64::from(DEPTH) - i, f64::from(DEPTH));
        let (grey, alpha) = ring(inset);
        (a.cairo_set_source_rgba)(cr, grey, grey, grey, alpha * shown);
        (a.cairo_new_sub_path)(cr);
        (a.cairo_arc)(cr, w - far, far, r, -FRAC_PI_2, 0.0);
        (a.cairo_arc)(cr, w - far, h - far, r, 0.0, FRAC_PI_2);
        (a.cairo_arc)(cr, far, h - far, r, FRAC_PI_2, PI);
        (a.cairo_arc)(cr, far, far, r, PI, PI + FRAC_PI_2);
        (a.cairo_close_path)(cr);
        (a.cairo_stroke)(cr);
    }
    1
}

unsafe extern "C" fn on_fade(_data: P) -> c_int {
    let Some(line) = SHOWN.get() else { return 0 };
    let step = line.step.fetch_add(1, Ordering::Relaxed) + 1;
    for s in &line.strips {
        (line.api.queue_draw)(s.window as P);
    }
    c_int::from(step < FADE_STEPS)
}

/// The `--screen-line-only` program: show the line until stdin closes.
pub fn run() {
    std::thread::spawn(|| {
        let mut buf = [0u8; 64];
        while matches!(std::io::stdin().read(&mut buf), Ok(n) if n > 0) {}
        std::process::exit(0);
    });
    unsafe {
        let _ = show();
    }
}

unsafe fn show() -> Option<()> {
    let lib = open_lib("libgtk-3.so.0");
    if lib.is_null() {
        return None;
    }
    let libs = [lib];
    macro_rules! f {
        ($name:ident : $ty:ty) => {
            let $name: $ty = sym(&libs, stringify!($name))?;
        };
    }
    f!(gtk_init_check: unsafe extern "C" fn(*mut c_int, P) -> c_int);
    f!(gtk_window_new: unsafe extern "C" fn(c_int) -> P);
    f!(gtk_window_move: unsafe extern "C" fn(P, c_int, c_int));
    f!(gtk_widget_set_size_request: unsafe extern "C" fn(P, c_int, c_int));
    f!(gtk_widget_set_app_paintable: unsafe extern "C" fn(P, c_int));
    f!(gtk_widget_set_visual: unsafe extern "C" fn(P, P));
    f!(gtk_widget_input_shape_combine_region: unsafe extern "C" fn(P, P));
    f!(gtk_widget_show_all: unsafe extern "C" fn(P));
    f!(gtk_main: unsafe extern "C" fn());
    f!(gtk_settings_get_default: unsafe extern "C" fn() -> P);
    f!(g_object_get: unsafe extern "C" fn(P, *const c_char, ...));
    f!(g_signal_connect_data: unsafe extern "C" fn(P, *const c_char, P, P, P, c_int) -> c_ulong);
    f!(g_timeout_add: unsafe extern "C" fn(c_uint, unsafe extern "C" fn(P) -> c_int, P) -> c_uint);
    f!(gdk_display_get_default: unsafe extern "C" fn() -> P);
    f!(gdk_display_get_n_monitors: unsafe extern "C" fn(P) -> c_int);
    f!(gdk_display_get_monitor: unsafe extern "C" fn(P, c_int) -> P);
    f!(gdk_monitor_get_geometry: unsafe extern "C" fn(P, *mut Rect));
    f!(gdk_screen_get_default: unsafe extern "C" fn() -> P);
    f!(gdk_screen_is_composited: unsafe extern "C" fn(P) -> c_int);
    f!(gdk_screen_get_rgba_visual: unsafe extern "C" fn(P) -> P);
    f!(cairo_region_create: unsafe extern "C" fn() -> P);
    let api = Api {
        cairo_set_source_rgba: sym(&libs, "cairo_set_source_rgba")?,
        cairo_set_operator: sym(&libs, "cairo_set_operator")?,
        cairo_set_line_width: sym(&libs, "cairo_set_line_width")?,
        cairo_paint: sym(&libs, "cairo_paint")?,
        cairo_translate: sym(&libs, "cairo_translate")?,
        cairo_new_sub_path: sym(&libs, "cairo_new_sub_path")?,
        cairo_arc: sym(&libs, "cairo_arc")?,
        cairo_close_path: sym(&libs, "cairo_close_path")?,
        cairo_stroke: sym(&libs, "cairo_stroke")?,
        queue_draw: sym(&libs, "gtk_widget_queue_draw")?,
    };
    if gtk_init_check(null_mut(), null_mut()) == 0 {
        return None;
    }
    let screen = gdk_screen_get_default();
    let visual = gdk_screen_get_rgba_visual(screen);
    let see_through = !visual.is_null() && gdk_screen_is_composited(screen) != 0;

    let display = gdk_display_get_default();
    let mut monitors: Vec<Rect> = Vec::new();
    for i in 0..gdk_display_get_n_monitors(display) {
        let mut m = Rect { x: 0, y: 0, w: 0, h: 0 };
        gdk_monitor_get_geometry(gdk_display_get_monitor(display, i), &mut m);
        if m.w > 0 && m.h > 0 && !monitors.contains(&m) {
            monitors.push(m); // two mirrored monitors are one place
        }
    }

    let nothing = cairo_region_create();
    let mut shown = Vec::new();
    for m in monitors {
        for place in strips(m, if see_through { DEPTH } else { LINE }) {
            let window = gtk_window_new(1); // GTK_WINDOW_POPUP: no frame, no focus, not in the task switcher
            gtk_widget_set_app_paintable(window, 1);
            if see_through {
                gtk_widget_set_visual(window, visual);
            }
            gtk_widget_set_size_request(window, place.w, place.h);
            gtk_window_move(window, place.x, place.y);
            gtk_widget_input_shape_combine_region(window, nothing);
            g_signal_connect_data(window, c("draw").as_ptr(), on_draw as P, shown.len() as P, null_mut(), 0);
            shown.push(Strip { window: window as usize, monitor: m, place });
        }
    }

    // It fades in, unless the desktop's animations are turned off.
    let mut animations: c_int = 1;
    g_object_get(gtk_settings_get_default(), c("gtk-enable-animations").as_ptr(), &mut animations as *mut c_int, null_mut::<c_char>());
    let fade = see_through && animations != 0;
    let line = SHOWN.get_or_init(|| Line { api, strips: shown, see_through, step: AtomicU32::new(if fade { 0 } else { FADE_STEPS }) });
    for s in &line.strips {
        gtk_widget_show_all(s.window as P);
    }
    if fade {
        g_timeout_add(16, on_fade, null_mut());
    }
    gtk_main();
    Some(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_go_all_the_way_round_without_overlapping() {
        let m = Rect { x: 100, y: 50, w: 40, h: 30 };
        let s = strips(m, 5);
        for y in m.y..m.y + m.h {
            for x in m.x..m.x + m.w {
                let edge = (x - m.x).min(m.x + m.w - 1 - x).min(y - m.y).min(m.y + m.h - 1 - y);
                let over = s.iter().filter(|r| x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h).count();
                assert_eq!(over, usize::from(edge < 5), "at {x},{y}");
            }
        }
    }

    #[test]
    fn no_strip_is_the_size_of_the_screen() {
        // A window the size of a monitor makes the desktop hide its top bar.
        let m = Rect { x: 0, y: 0, w: 1920, h: 1080 };
        assert!(strips(m, DEPTH).iter().all(|r| r.w == DEPTH || r.h == DEPTH));
    }

    #[test]
    fn the_line_is_silver_and_the_shade_fades_out() {
        assert!((0..LINE).all(|i| ring(i) == (SILVER, 0.95)));
        assert!((LINE..DEPTH - 1).all(|i| ring(i).1 > ring(i + 1).1));
        assert!(ring(DEPTH - 1).1 < 0.01);
    }
}

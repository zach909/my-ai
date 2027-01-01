// The rim around the screen while the AI is being talked to (the Ctrl+Alt+Space popup, or woken by voice).
//
// Owner, 2026-12-31: "an outside rim around the screen of orange and green. Green is the AI. When it talks, it blows up,
// it like ripples. And then when human talks, the orange ripples." At rest the rim runs from orange to green and back
// around the screen and stands still (nothing is redrawn). While one of the two talks the rim swells in that colour, with
// the loudness, and rings run inward from the edge. The popup's page says who is talking, over the pipe (`parse`).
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
use std::io::BufRead;
use std::process::{Command, Stdio};
use std::ptr::null_mut;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Instant;

/// The rim at rest, in pixels, and how far in from the edge the rings run.
const LINE: i32 = 5;
const DEPTH: i32 = 96;
/// Within this of a corner the rim and its rings are rounded.
const CORNER: f64 = 120.0;
/// The person's colour and the AI's, red green blue (AGENTS.md, "VISUAL STYLE": the one place with orange).
const ORANGE: [f64; 3] = [1.0, 0.50, 0.10];
const GREEN: [f64; 3] = [0.25, 0.88, 0.48];
/// Milliseconds: one picture, one loudness digit, how long a ring runs, how long the rim takes to fade in.
const FRAME: u32 = 33;
const DIGIT: f64 = 100.0;
const RING: f64 = 1100.0;
const FADE: f64 = 300.0;
/// Steps from orange to green, and steps per pixel of depth, in the table each picture is painted from.
const MIXES: usize = 32;
const FINE: usize = 2;
const DEEP: usize = DEPTH as usize * FINE;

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

/// How far in from the rounded edge of the monitor a point is. Below 0 is outside the round corner.
pub fn inset(m: Rect, x: i32, y: i32) -> f64 {
    let dx = f64::from((x - m.x).min(m.x + m.w - 1 - x)) + 0.5;
    let dy = f64::from((y - m.y).min(m.y + m.h - 1 - y)) + 0.5;
    if dx < CORNER && dy < CORNER {
        // Between a circle and a square, so that the rim keeps close to the corner and the rings further in are round too.
        return CORNER - ((CORNER - dx).powi(5) + (CORNER - dy).powi(5)).powf(0.2);
    }
    dx.min(dy)
}

/// 0 is orange, 1 is green: two corners of the screen are the person's, two are the AI's.
pub fn mix(m: Rect, x: i32, y: i32) -> f64 {
    let along = f64::from(x - m.x) / f64::from(m.w) + f64::from(y - m.y) / f64::from(m.h);
    0.5 - 0.5 * (std::f64::consts::PI * along).cos()
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Who {
    Ai,
    Person,
}

fn colour(who: Who) -> [f64; 3] {
    if who == Who::Ai { GREEN } else { ORANGE }
}

fn blend(a: [f64; 3], b: [f64; 3], t: f64) -> [f64; 3] {
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

/// `ai 0369` or `me 5`: how loud somebody is from now on, one digit per 100 ms. No digits: silent now.
pub fn parse(line: &str) -> Option<(Who, Vec<u8>)> {
    let (who, digits) = line.trim_end().split_once(' ').unwrap_or((line.trim_end(), ""));
    let who = match who {
        "ai" => Who::Ai,
        "me" => Who::Person,
        _ => return None,
    };
    digits.bytes().all(|b| b.is_ascii_digit()).then(|| (who, digits.bytes().map(|b| b - b'0').collect()))
}

/// Everything that moves. Times are milliseconds from the start of the program.
#[derive(Default)]
pub struct Motion {
    ai: Option<(f64, Vec<u8>)>,
    person: Option<(f64, Vec<u8>)>,
    /// Born when, how strong, whose.
    rings: Vec<(f64, f64, Who)>,
    /// How far the rim has swollen (0 to 1), and how much of it is the talker's colour.
    swell: f64,
    tint: f64,
    talker: Option<Who>,
    last: f64,
}

impl Motion {
    pub fn hear(&mut self, now: f64, who: Who, digits: Vec<u8>) {
        let slot = if who == Who::Ai { &mut self.ai } else { &mut self.person };
        *slot = (!digits.is_empty()).then_some((now, digits));
    }

    /// Who is talking now and how loud, 0 to 1. While the AI talks a microphone hears it too, so the AI comes first.
    fn talking(&mut self, now: f64) -> Option<(Who, f64)> {
        for who in [Who::Ai, Who::Person] {
            let slot = if who == Who::Ai { &mut self.ai } else { &mut self.person };
            if let Some((from, digits)) = slot {
                match digits.get(((now - *from).max(0.0) / DIGIT) as usize) {
                    Some(&d) => return Some((who, f64::from(d) / 9.0)),
                    None => *slot = None,
                }
            }
        }
        None
    }

    /// One step on. False when nothing moves any more.
    pub fn step(&mut self, now: f64) -> bool {
        let dt = (now - self.last).clamp(0.0, 100.0);
        self.last = now;
        self.rings.retain(|r| now - r.0 < RING);
        let (talks, loud) = match self.talking(now) {
            Some((who, loud)) => {
                if self.talker != Some(who) && self.talker.is_some() {
                    self.tint *= 0.4;
                }
                self.talker = Some(who);
                let since = self.rings.last().map_or(f64::MAX, |r| now - r.0);
                if loud > 0.05 && since > 380.0 - 200.0 * loud {
                    self.rings.push((now, 0.3 + 0.7 * loud, who));
                }
                (1.0, loud)
            }
            None => (0.0, 0.0),
        };
        // Swells at once, comes down slowly.
        self.swell += (loud - self.swell) * (dt / if loud > self.swell { 50.0 } else { 220.0 }).min(1.0);
        self.tint += (talks - self.tint) * (dt / if talks > 0.0 { 90.0 } else { 350.0 }).min(1.0);
        if talks == 0.0 && self.rings.is_empty() && self.swell < 0.01 && self.tint < 0.01 {
            (self.swell, self.tint, self.talker) = (0.0, 0.0, None);
            return false;
        }
        true
    }

    /// The colour of every (mix, depth) as premultiplied ARGB, which is what Cairo's pictures hold.
    pub fn table(&self, now: f64, shown: f64, see_through: bool) -> Vec<u32> {
        let talker = self.talker.map_or(GREEN, colour);
        // The rings are the same all the way round, so they are worked out once per depth.
        let rings: Vec<([f64; 3], f64)> = (0..DEEP).map(|k| {
            let d = k as f64 / FINE as f64;
            let (mut c, mut sum) = ([0.0; 3], 0.0);
            for &(born, strength, who) in &self.rings {
                let t = ((now - born) / RING).clamp(0.0, 1.0);
                let (at, wide) = (f64::from(DEPTH) * (1.0 - (1.0 - t) * (1.0 - t)), 3.5 + 9.0 * t);
                let edge = (1.0 - d / f64::from(DEPTH)).max(0.0).sqrt();
                let a = strength * (1.0 - t) * edge * (-((d - at) / wide).powi(2)).exp();
                for (sum, part) in c.iter_mut().zip(colour(who)) { *sum += part * a; }
                sum += a;
            }
            (if sum > 0.0 { c.map(|v| v / sum) } else { c }, sum.min(0.85))
        }).collect();
        let (line, glow) = (f64::from(LINE) + 11.0 * self.swell, 4.0 + 22.0 * self.swell);
        let mut out = Vec::with_capacity((MIXES + 1) * DEEP);
        for m in 0..=MIXES {
            let rim = blend(blend(ORANGE, GREEN, m as f64 / MIXES as f64), talker, self.tint);
            for (k, &(ring, ring_a)) in rings.iter().enumerate() {
                let d = k as f64 / FINE as f64;
                if !see_through {
                    out.push(argb(rim, 1.0));
                    continue;
                }
                // The rim over the rings: solid to `line`, then a glow that runs out.
                let a = 0.96 * (line + 1.0 - d).clamp(0.0, 1.0);
                let a = a.max((0.35 + 0.3 * self.swell) * (-(d - line).max(0.0) / glow).exp() * (1.0 - d / f64::from(DEPTH)));
                let all = a + ring_a * (1.0 - a);
                let c = if all > 0.0 { blend(ring, rim, a / all) } else { rim };
                out.push(argb(c, all * shown));
            }
        }
        out
    }
}

fn argb(c: [f64; 3], a: f64) -> u32 {
    let byte = |v: f64| (v.clamp(0.0, 1.0) * 255.0).round() as u32;
    byte(a) << 24 | byte(c[0] * a) << 16 | byte(c[1] * a) << 8 | byte(c[2] * a)
}

/// Which table entry each pixel of a strip takes; `CLEAR` outside the round corners.
const CLEAR: u16 = u16::MAX;
fn places(m: Rect, strip: Rect) -> Vec<u16> {
    let mut out = Vec::with_capacity((strip.w * strip.h) as usize);
    for y in strip.y..strip.y + strip.h {
        for x in strip.x..strip.x + strip.w {
            let d = inset(m, x, y);
            let k = ((d * FINE as f64).round().max(0.0) as usize).min(DEEP - 1);
            let mixed = (mix(m, x, y) * MIXES as f64).round() as usize;
            out.push(if d < 0.0 { CLEAR } else { (mixed * DEEP + k) as u16 });
        }
    }
    out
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
    cairo_image_surface_create_for_data: unsafe extern "C" fn(P, c_int, c_int, c_int, c_int) -> P,
    cairo_surface_destroy: unsafe extern "C" fn(P),
    cairo_set_source_surface: unsafe extern "C" fn(P, P, f64, f64),
    cairo_set_source_rgb: unsafe extern "C" fn(P, f64, f64, f64),
    cairo_set_operator: unsafe extern "C" fn(P, c_int),
    cairo_paint: unsafe extern "C" fn(P),
    queue_draw: unsafe extern "C" fn(P),
    timeout_add: unsafe extern "C" fn(c_uint, unsafe extern "C" fn(P) -> c_int, P) -> c_uint,
    idle_add: unsafe extern "C" fn(unsafe extern "C" fn(P) -> c_int, P) -> c_uint,
}

struct Strip {
    window: usize,
    place: Rect,
    places: Vec<u16>,
}

struct Rim {
    api: Api,
    strips: Vec<Strip>,
    /// Whether the desktop can show see-through windows. Without it the rim is LINE pixels thick and has no rings.
    see_through: bool,
    /// The desktop's animations are on. Without them the rim only changes colour.
    moves: bool,
    started: Instant,
    motion: Mutex<Motion>,
    table: Mutex<Vec<u32>>,
    running: AtomicBool,
}
static SHOWN: OnceLock<Rim> = OnceLock::new();

impl Rim {
    fn now(&self) -> f64 {
        self.started.elapsed().as_secs_f64() * 1000.0
    }
}

unsafe extern "C" fn on_draw(_widget: P, cr: P, data: P) -> c_int {
    let Some(rim) = SHOWN.get() else { return 1 };
    let (a, strip) = (&rim.api, &rim.strips[data as usize]);
    let table = rim.table.lock().unwrap();
    let mut picture: Vec<u32> = strip.places.iter().map(|&p| if p == CLEAR { 0 } else { table[p as usize] }).collect();
    let surface = (a.cairo_image_surface_create_for_data)(picture.as_mut_ptr() as P, 0, strip.place.w, strip.place.h, strip.place.w * 4); // ARGB32
    (a.cairo_set_operator)(cr, 1); // SOURCE
    (a.cairo_set_source_surface)(cr, surface, 0.0, 0.0);
    (a.cairo_paint)(cr);
    (a.cairo_set_source_rgb)(cr, 0.0, 0.0, 0.0); // lets go of the picture
    (a.cairo_surface_destroy)(surface);
    1
}

/// One picture. Runs only while something moves.
unsafe extern "C" fn on_frame(_data: P) -> c_int {
    let Some(rim) = SHOWN.get() else { return 0 };
    let now = rim.now();
    let shown = if rim.moves { 1.0 - (1.0 - (now / FADE).min(1.0)).powi(3) } else { 1.0 };
    let more = {
        let mut m = rim.motion.lock().unwrap();
        let more = m.step(now) || shown < 1.0;
        if !rim.moves {
            m.rings.clear();
            m.swell = 0.0;
        }
        *rim.table.lock().unwrap() = m.table(now, shown, rim.see_through);
        more
    };
    for s in &rim.strips {
        (rim.api.queue_draw)(s.window as P);
    }
    if !more {
        rim.running.store(false, Ordering::Relaxed);
    }
    c_int::from(more)
}

/// Somebody started to talk (main thread): the pictures start again if they had stopped.
unsafe extern "C" fn on_heard(data: P) -> c_int {
    let (who, digits) = *Box::from_raw(data as *mut (Who, Vec<u8>));
    if let Some(rim) = SHOWN.get() {
        let now = rim.now();
        {
            let mut m = rim.motion.lock().unwrap();
            if !rim.running.load(Ordering::Relaxed) { m.last = now; }
            m.hear(now, who, digits);
        }
        if !rim.running.swap(true, Ordering::Relaxed) {
            (rim.api.timeout_add)(FRAME, on_frame, null_mut());
        }
    }
    0
}

/// The `--screen-line-only` program: show the rim until stdin closes.
pub fn run() {
    std::thread::spawn(|| {
        for line in std::io::stdin().lock().lines() {
            let Ok(line) = line else { break };
            if let (Some(heard), Some(rim)) = (parse(&line), SHOWN.get()) {
                unsafe { (rim.api.idle_add)(on_heard, Box::into_raw(Box::new(heard)) as P) };
            }
        }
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
    f!(gdk_display_get_default: unsafe extern "C" fn() -> P);
    f!(gdk_display_get_n_monitors: unsafe extern "C" fn(P) -> c_int);
    f!(gdk_display_get_monitor: unsafe extern "C" fn(P, c_int) -> P);
    f!(gdk_monitor_get_geometry: unsafe extern "C" fn(P, *mut Rect));
    f!(gdk_screen_get_default: unsafe extern "C" fn() -> P);
    f!(gdk_screen_is_composited: unsafe extern "C" fn(P) -> c_int);
    f!(gdk_screen_get_rgba_visual: unsafe extern "C" fn(P) -> P);
    f!(cairo_region_create: unsafe extern "C" fn() -> P);
    let api = Api {
        cairo_image_surface_create_for_data: sym(&libs, "cairo_image_surface_create_for_data")?,
        cairo_surface_destroy: sym(&libs, "cairo_surface_destroy")?,
        cairo_set_source_surface: sym(&libs, "cairo_set_source_surface")?,
        cairo_set_source_rgb: sym(&libs, "cairo_set_source_rgb")?,
        cairo_set_operator: sym(&libs, "cairo_set_operator")?,
        cairo_paint: sym(&libs, "cairo_paint")?,
        queue_draw: sym(&libs, "gtk_widget_queue_draw")?,
        timeout_add: sym(&libs, "g_timeout_add")?,
        idle_add: sym(&libs, "g_idle_add")?,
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
            shown.push(Strip { window: window as usize, place, places: places(m, place) });
        }
    }

    // It fades in and moves, unless the desktop's animations are turned off.
    let mut animations: c_int = 1;
    g_object_get(gtk_settings_get_default(), c("gtk-enable-animations").as_ptr(), &mut animations as *mut c_int, null_mut::<c_char>());
    let moves = see_through && animations != 0;
    let motion = Motion::default();
    let table = motion.table(0.0, if moves { 0.0 } else { 1.0 }, see_through);
    let rim = SHOWN.get_or_init(|| Rim {
        api, strips: shown, see_through, moves, started: Instant::now(), motion: Mutex::new(motion), table: Mutex::new(table), running: AtomicBool::new(true),
    });
    for s in &rim.strips {
        gtk_widget_show_all(s.window as P);
    }
    (rim.api.timeout_add)(FRAME, on_frame, null_mut());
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

    /// Red, green, blue and opacity of a pixel, no longer premultiplied.
    fn seen(m: &Motion, now: f64, mix: usize, depth: usize) -> ([f64; 3], f64) {
        let v = m.table(now, 1.0, true)[mix * DEEP + depth * FINE];
        let a = f64::from(v >> 24) / 255.0;
        ([16, 8, 0].map(|s| f64::from(v >> s & 255) / 255.0 / a.max(0.001)), a)
    }
    fn is(c: [f64; 3], want: [f64; 3]) -> bool {
        c.iter().zip(want).all(|(a, b)| (a - b).abs() < 0.12)
    }

    #[test]
    fn at_rest_it_is_a_thin_rim_from_orange_to_green() {
        let m = Motion::default();
        assert!(is(seen(&m, 0.0, 0, 1).0, ORANGE) && is(seen(&m, 0.0, MIXES, 1).0, GREEN));
        assert!(seen(&m, 0.0, 0, 1).1 > 0.9 && seen(&m, 0.0, 0, 40).1 < 0.02);
        let s = Rect { x: 0, y: 0, w: 1920, h: 1080 };
        assert!(mix(s, 0, 0) < 0.01 && mix(s, 1919, 1079) < 0.01 && mix(s, 1919, 0) > 0.99 && mix(s, 0, 1079) > 0.99);
        assert!(inset(s, 0, 0) < 0.0 && inset(s, 900, 0) == 0.5 && inset(s, 900, 1079) == 0.5);
    }

    #[test]
    fn green_rings_run_in_while_the_ai_talks_and_orange_ones_while_the_person_does() {
        for (line, colour, other) in [("ai 99999999", GREEN, 0), ("me 99999999", ORANGE, MIXES)] {
            let mut m = Motion::default();
            let (who, digits) = parse(line).unwrap();
            m.hear(0.0, who, digits);
            let mut t = 0.0;
            while t < 700.0 { t += 33.0; assert!(m.step(t)); }
            assert!(is(seen(&m, t, other, 1).0, colour), "the whole rim takes the colour of {line}");
            assert!(seen(&m, t, 0, 12).1 > 0.8, "and swells");
            let far = (30..90).map(|d| seen(&m, t, other, d)).max_by(|a, b| a.1.total_cmp(&b.1)).unwrap();
            assert!(far.1 > 0.2 && is(far.0, colour), "a ring further in: {far:?}");
            while m.step(t) { t += 33.0; assert!(t < 5000.0, "it comes to rest"); }
            assert_eq!(m.table(t, 1.0, true), Motion::default().table(t, 1.0, true), "as it was before");
        }
    }

    #[test]
    fn the_ai_comes_first_and_silence_stops_it() {
        let mut m = Motion::default();
        m.hear(0.0, Who::Person, vec![9; 50]);
        m.hear(0.0, Who::Ai, vec![5; 50]);
        assert_eq!(m.talking(10.0).unwrap().0, Who::Ai);
        m.hear(20.0, Who::Ai, vec![]);
        assert_eq!(m.talking(30.0), Some((Who::Person, 1.0)));
        assert_eq!(m.talking(6000.0), None);
        for bad in ["", "you 5", "ai x", "ai 5 5", "ai -1"] { assert_eq!(parse(bad), None, "{bad}"); }
        assert_eq!(parse("ai"), Some((Who::Ai, vec![])));
    }
}

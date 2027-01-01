// The Linux window: GTK 3 + WebKitGTK, loaded with dlopen so the program has no link-time dependency on either.
// If they are missing it says so and exits with code 3; the launcher turns that into a plain message.

use crate::common::*;
use crate::screen_fit;
use crate::screen_line::Rect;
use std::collections::HashMap;
use std::ffi::{c_char, c_int, c_uint, c_ulong, c_void, CStr, CString};
use std::ptr::null_mut;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Mutex, OnceLock};

pub type P = *mut c_void;

extern "C" {
    fn dlopen(file: *const c_char, flags: c_int) -> P;
    fn dlsym(handle: P, name: *const c_char) -> P;
}
const RTLD_NOW: c_int = 2;
const RTLD_GLOBAL: c_int = 0x100;

pub unsafe fn sym<T: Copy>(libs: &[P], name: &str) -> Option<T> {
    let c = CString::new(name).ok()?;
    for &l in libs {
        let p = dlsym(l, c.as_ptr());
        if !p.is_null() {
            return Some(std::mem::transmute_copy::<P, T>(&p));
        }
    }
    None
}

/// Null when the library is not on this computer.
pub unsafe fn open_lib(name: &str) -> P {
    dlopen(c(name).as_ptr(), RTLD_NOW | RTLD_GLOBAL)
}

macro_rules! api {
    ($($name:ident : $ty:ty),* $(,)?) => {
        struct Api { $($name: $ty,)* }
        impl Api {
            unsafe fn load(libs: &[P]) -> Result<Api, String> {
                Ok(Api { $($name: sym::<$ty>(libs, stringify!($name)).ok_or_else(|| format!("missing function {}", stringify!($name)))?,)* })
            }
        }
    };
}

api! {
    gtk_init_check: unsafe extern "C" fn(*mut c_int, P) -> c_int,
    gtk_window_new: unsafe extern "C" fn(c_int) -> P,
    gtk_window_set_title: unsafe extern "C" fn(P, *const c_char),
    gtk_window_set_default_size: unsafe extern "C" fn(P, c_int, c_int),
    gtk_container_add: unsafe extern "C" fn(P, P),
    gtk_widget_show_all: unsafe extern "C" fn(P),
    gtk_main: unsafe extern "C" fn(),
    gtk_main_quit: unsafe extern "C" fn(),
    g_signal_connect_data: unsafe extern "C" fn(P, *const c_char, P, P, P, c_int) -> c_ulong,
    g_idle_add: unsafe extern "C" fn(unsafe extern "C" fn(P) -> c_int, P) -> c_uint,
    g_malloc: unsafe extern "C" fn(usize) -> P,
    g_free: unsafe extern "C" fn(P),
    g_object_ref: unsafe extern "C" fn(P) -> P,
    g_object_unref: unsafe extern "C" fn(P),
    g_memory_input_stream_new_from_data: unsafe extern "C" fn(P, isize, P) -> P,
    g_input_stream_read_all: unsafe extern "C" fn(P, P, usize, *mut usize, P, P) -> c_int,
    g_get_user_special_dir: unsafe extern "C" fn(c_int) -> *const c_char,
    webkit_web_view_new: unsafe extern "C" fn() -> P,
    webkit_web_view_get_context: unsafe extern "C" fn(P) -> P,
    webkit_web_view_load_uri: unsafe extern "C" fn(P, *const c_char),
    webkit_web_view_load_html: unsafe extern "C" fn(P, *const c_char, *const c_char),
    webkit_web_context_register_uri_scheme: unsafe extern "C" fn(P, *const c_char, P, P, P),
    webkit_web_context_get_security_manager: unsafe extern "C" fn(P) -> P,
    webkit_security_manager_register_uri_scheme_as_secure: unsafe extern "C" fn(P, *const c_char),
    webkit_security_manager_register_uri_scheme_as_cors_enabled: unsafe extern "C" fn(P, *const c_char),
    webkit_uri_scheme_request_get_uri: unsafe extern "C" fn(P) -> *const c_char,
    webkit_uri_scheme_request_finish: unsafe extern "C" fn(P, P, i64, *const c_char),
    webkit_policy_decision_ignore: unsafe extern "C" fn(P),
    webkit_policy_decision_download: unsafe extern "C" fn(P),
    webkit_navigation_policy_decision_get_navigation_action: unsafe extern "C" fn(P) -> P,
    webkit_navigation_action_get_request: unsafe extern "C" fn(P) -> P,
    webkit_uri_request_get_uri: unsafe extern "C" fn(P) -> *const c_char,
    webkit_response_policy_decision_get_response: unsafe extern "C" fn(P) -> P,
    webkit_uri_response_get_http_headers: unsafe extern "C" fn(P) -> P,
    webkit_download_set_destination: unsafe extern "C" fn(P, *const c_char),
    soup_message_headers_new: unsafe extern "C" fn(c_int) -> P,
    soup_message_headers_append: unsafe extern "C" fn(P, *const c_char, *const c_char),
    soup_message_headers_get_one: unsafe extern "C" fn(P, *const c_char) -> *const c_char,
}

/// Newer WebKitGTK only: request method, headers and body, and real status codes on answers. Without them
/// pages still load, but a POST cannot carry its body and every answer shows as 200.
struct Optional {
    request_method: Option<unsafe extern "C" fn(P) -> *const c_char>,
    request_headers: Option<unsafe extern "C" fn(P) -> P>,
    request_body: Option<unsafe extern "C" fn(P) -> P>,
    finish_with_response: Option<unsafe extern "C" fn(P, P)>,
    response_new: Option<unsafe extern "C" fn(P, i64) -> P>,
    response_set_status: Option<unsafe extern "C" fn(P, c_uint, *const c_char)>,
    response_set_content_type: Option<unsafe extern "C" fn(P, *const c_char)>,
    response_set_http_headers: Option<unsafe extern "C" fn(P, P)>,
    /// These three together let a page start sound by itself (a reply read aloud), which WebKit otherwise blocks.
    policies_new: Option<unsafe extern "C" fn(*const c_char, ...) -> P>,
    view_type: Option<unsafe extern "C" fn() -> usize>,
    object_new: Option<unsafe extern "C" fn(usize, *const c_char, ...) -> P>,
    set_background_color: Option<unsafe extern "C" fn(P, *const [f64; 4])>,
    set_prgname: Option<unsafe extern "C" fn(*const c_char)>,
    set_application_name: Option<unsafe extern "C" fn(*const c_char)>,
    set_icon_name: Option<unsafe extern "C" fn(P, *const c_char)>,
    keep_above: Option<unsafe extern "C" fn(P, c_int)>,
    fullscreen: Option<unsafe extern "C" fn(P)>,
    set_decorated: Option<unsafe extern "C" fn(P, c_int)>,
    present: Option<unsafe extern "C" fn(P)>,
    hide: Option<unsafe extern "C" fn(P)>,
    get_settings: Option<unsafe extern "C" fn(P) -> P>,
    enable_media_stream: Option<unsafe extern "C" fn(P, c_int)>,
    view_uri: Option<unsafe extern "C" fn(P) -> *const c_char>,
    user_media_type: Option<unsafe extern "C" fn() -> usize>,
    is_a: Option<unsafe extern "C" fn(P, usize) -> c_int>,
    permission_allow: Option<unsafe extern "C" fn(P)>,
}

/// What it takes to follow the screen's size (screen_fit.rs). Without one of these the window opens at a fixed size.
struct Screens {
    display: unsafe extern "C" fn() -> P,
    seat: unsafe extern "C" fn(P) -> P,
    pointer: unsafe extern "C" fn(P) -> P,
    pointer_at: unsafe extern "C" fn(P, *mut P, *mut c_int, *mut c_int),
    monitor_at_point: unsafe extern "C" fn(P, c_int, c_int) -> P,
    monitor_at_window: unsafe extern "C" fn(P, P) -> P,
    workarea: unsafe extern "C" fn(P, *mut Rect),
    gdk_window: unsafe extern "C" fn(P) -> P,
    window_state: unsafe extern "C" fn(P) -> c_uint,
    get_size: unsafe extern "C" fn(P, *mut c_int, *mut c_int),
    resize: unsafe extern "C" fn(P, c_int, c_int),
    get_position: unsafe extern "C" fn(P, *mut c_int, *mut c_int),
    move_to: unsafe extern "C" fn(P, c_int, c_int),
    maximize: unsafe extern "C" fn(P),
    set_zoom: unsafe extern "C" fn(P, f64),
    timeout_add: unsafe extern "C" fn(c_uint, unsafe extern "C" fn(P) -> c_int, P) -> c_uint,
    default_screen: unsafe extern "C" fn() -> P,
}

impl Screens {
    unsafe fn load(libs: &[P]) -> Option<Screens> {
        Some(Screens {
            display: sym(libs, "gdk_display_get_default")?,
            seat: sym(libs, "gdk_display_get_default_seat")?,
            pointer: sym(libs, "gdk_seat_get_pointer")?,
            pointer_at: sym(libs, "gdk_device_get_position")?,
            monitor_at_point: sym(libs, "gdk_display_get_monitor_at_point")?,
            monitor_at_window: sym(libs, "gdk_display_get_monitor_at_window")?,
            workarea: sym(libs, "gdk_monitor_get_workarea")?,
            gdk_window: sym(libs, "gtk_widget_get_window")?,
            window_state: sym(libs, "gdk_window_get_state")?,
            get_size: sym(libs, "gtk_window_get_size")?,
            resize: sym(libs, "gtk_window_resize")?,
            get_position: sym(libs, "gtk_window_get_position")?,
            move_to: sym(libs, "gtk_window_move")?,
            maximize: sym(libs, "gtk_window_maximize")?,
            set_zoom: sym(libs, "webkit_web_view_set_zoom_level")?,
            timeout_add: sym(libs, "g_timeout_add")?,
            default_screen: sym(libs, "gdk_screen_get_default")?,
        })
    }

    unsafe fn area(&self, monitor: P) -> Option<Rect> {
        if monitor.is_null() { return None; }
        let mut r = Rect { x: 0, y: 0, w: 0, h: 0 };
        (self.workarea)(monitor, &mut r);
        (r.w > 0 && r.h > 0).then_some(r)
    }

    /// The free area of the screen the mouse is on: where the desktop is about to put the window.
    unsafe fn area_to_open_on(&self) -> Option<Rect> {
        let display = (self.display)();
        let (mut x, mut y) = (0, 0);
        let seat = (self.seat)(display);
        let pointer = if seat.is_null() { null_mut() } else { (self.pointer)(seat) };
        if !pointer.is_null() { (self.pointer_at)(pointer, null_mut(), &mut x, &mut y); }
        self.area((self.monitor_at_point)(display, x, y))
    }
}

/// What a window needs to show only what its page draws (`--bare`). Without one of these, or on a desktop with no
/// see-through windows, it is an ordinary dark window.
struct Bare {
    set_visual: unsafe extern "C" fn(P, P),
    set_app_paintable: unsafe extern "C" fn(P, c_int),
    input_shape: unsafe extern "C" fn(P, P),
    region_create: unsafe extern "C" fn() -> P,
    region_create_rectangle: unsafe extern "C" fn(*const Rect) -> P,
    region_destroy: unsafe extern "C" fn(P),
    skip_taskbar: unsafe extern "C" fn(P, c_int),
    set_position: unsafe extern "C" fn(P, c_int),
    get_size: unsafe extern "C" fn(P, *mut c_int, *mut c_int),
}

impl Bare {
    unsafe fn load(libs: &[P]) -> Option<(Bare, P)> {
        let default_screen: unsafe extern "C" fn() -> P = sym(libs, "gdk_screen_get_default")?;
        let composited: unsafe extern "C" fn(P) -> c_int = sym(libs, "gdk_screen_is_composited")?;
        let rgba_visual: unsafe extern "C" fn(P) -> P = sym(libs, "gdk_screen_get_rgba_visual")?;
        let screen = default_screen();
        let visual = rgba_visual(screen);
        if visual.is_null() || composited(screen) == 0 { return None; }
        Some((Bare {
            set_visual: sym(libs, "gtk_widget_set_visual")?,
            set_app_paintable: sym(libs, "gtk_widget_set_app_paintable")?,
            input_shape: sym(libs, "gtk_widget_input_shape_combine_region")?,
            region_create: sym(libs, "cairo_region_create")?,
            region_create_rectangle: sym(libs, "cairo_region_create_rectangle")?,
            region_destroy: sym(libs, "cairo_region_destroy")?,
            skip_taskbar: sym(libs, "gtk_window_set_skip_taskbar_hint")?,
            set_position: sym(libs, "gtk_window_set_position")?,
            get_size: sym(libs, "gtk_window_get_size")?,
        }, visual))
    }

    /// Clicks reach only this part of the window (thousandths of its size); the rest of it lets them through.
    unsafe fn clicks_in(&self, window: P, [x, y, w, h]: [i32; 4]) {
        let (mut ww, mut wh) = (0, 0);
        (self.get_size)(window, &mut ww, &mut wh);
        let r = Rect { x: ww * x / 1000, y: wh * y / 1000, w: ww * w / 1000, h: wh * h / 1000 };
        let region = if w == 0 || h == 0 { (self.region_create)() } else { (self.region_create_rectangle)(&r) };
        (self.input_shape)(window, region);
        (self.region_destroy)(region);
    }
}

/// GDK_WINDOW_STATE_ withdrawn, iconified, maximized, fullscreen, tiled: the desktop decides the size, not this program.
const PLACED_BY_DESKTOP: c_uint = 1 | 2 | 4 | 16 | 256;

/// The window or a screen changed: look a moment later, once, when it has settled (a window being dragged changes all the time).
unsafe fn look_soon() {
    let Some(s) = STATE.get() else { return };
    if let Some(screens) = &s.screens {
        if !s.looking.swap(true, Ordering::Relaxed) { (screens.timeout_add)(200, on_look, null_mut()); }
    }
}

unsafe extern "C" fn on_window_changed(_window: P, _event: P, _data: P) -> c_int {
    look_soon();
    0
}

unsafe extern "C" fn on_screens_changed(_screen: P, _data: P) {
    look_soon();
}

/// Draws the page at the size that fits the window, and gives the window the same share of a new screen as of the last.
unsafe extern "C" fn on_look(_data: P) -> c_int {
    let s = st();
    let Some(screens) = &s.screens else { return 0 };
    let window = s.window as P;
    let (mut w, mut h) = (0, 0);
    (screens.get_size)(window, &mut w, &mut h);
    let mut seen = s.seen.lock().unwrap();
    if seen.size != (w, h) {
        // Still being resized: look again when it has stopped.
        seen.size = (w, h);
        return 1;
    }
    s.looking.store(false, Ordering::Relaxed);
    (screens.set_zoom)(s.view as P, screen_fit::zoom((w, h), s.own_size));
    let gdk_window = (screens.gdk_window)(window);
    if gdk_window.is_null() || (screens.window_state)(gdk_window) & PLACED_BY_DESKTOP != 0 { return 0; }
    let Some(area) = screens.area((screens.monitor_at_window)((screens.display)(), gdk_window)) else { return 0 };
    let before = seen.area.replace(area);
    let Some(before) = before.filter(|b| (b.w, b.h) != (area.w, area.h)) else { return 0 };
    let size = screen_fit::moved_size(before, area, (w, h), s.own_size);
    if size != (w, h) { (screens.resize)(window, size.0, size.1); }
    let (mut x, mut y) = (0, 0);
    (screens.get_position)(window, &mut x, &mut y);
    let place = screen_fit::moved_place(area, (x, y), size);
    if place != (x, y) { (screens.move_to)(window, place.0, place.1); } // Wayland places windows itself and ignores this
    0
}

/// What the window's size was last fitted to.
struct Seen {
    area: Option<Rect>,
    size: (c_int, c_int),
}

struct State {
    api: Api,
    opt: Optional,
    screens: Option<Screens>,
    own_size: Option<(i32, i32)>,
    seen: Mutex<Seen>,
    looking: std::sync::atomic::AtomicBool,
    view: usize,
    window: usize,
    page: String,
    bare: Option<Bare>,
    /// The rim around the screen, told who is talking. It starts when the page is there to take keys, so that a key
    /// pressed once the rim shows is never lost, and shows for as long as this end of its pipe is open.
    screen_line: bool,
    rim: Mutex<Option<std::process::ChildStdin>>,
    close_to_tray: std::sync::atomic::AtomicBool,
    pending: Mutex<HashMap<u32, usize>>,
    next: AtomicU32,
}
// Only function pointers and addresses; every call into GTK is made on the main thread.
unsafe impl Send for State {}
unsafe impl Sync for State {}

static STATE: OnceLock<State> = OnceLock::new();
fn st() -> &'static State {
    STATE.get().expect("window not started")
}

unsafe fn cstr(p: *const c_char) -> String {
    if p.is_null() { String::new() } else { CStr::from_ptr(p).to_string_lossy().into_owned() }
}
pub fn c(s: &str) -> CString {
    CString::new(s.replace('\0', "")).unwrap_or_default()
}

enum Msg {
    In(Incoming),
    Quit,
}

fn post(msg: Msg) {
    let s = STATE.get().expect("window not started");
    unsafe { (s.api.g_idle_add)(on_idle, Box::into_raw(Box::new(msg)) as P) };
}

/// Answer one custom-scheme request (main thread only).
unsafe fn finish(req: P, status: u16, headers: &[(String, String)], body: &[u8]) {
    let s = st();
    let buf = (s.api.g_malloc)(body.len().max(1));
    std::ptr::copy_nonoverlapping(body.as_ptr(), buf as *mut u8, body.len());
    let stream = (s.api.g_memory_input_stream_new_from_data)(buf, body.len() as isize, s.api.g_free as P);
    let ctype = c(header(headers, "content-type").unwrap_or("application/octet-stream"));
    let o = &s.opt;
    if let (Some(new), Some(set_status), Some(set_type), Some(set_headers), Some(fin)) =
        (o.response_new, o.response_set_status, o.response_set_content_type, o.response_set_http_headers, o.finish_with_response)
    {
        let resp = new(stream, body.len() as i64);
        set_status(resp, status as c_uint, std::ptr::null());
        set_type(resp, ctype.as_ptr());
        let hs = (s.api.soup_message_headers_new)(1); // SOUP_MESSAGE_HEADERS_RESPONSE
        for (k, v) in headers {
            if k.eq_ignore_ascii_case("content-length") {
                continue;
            }
            // Content-Type stays in: WebKitGTK reads the type again from these headers, and with none there it
            // refuses every stylesheet and script file of a page sent with "nosniff" (no ring, no shared look).
            (s.api.soup_message_headers_append)(hs, c(k).as_ptr(), c(v).as_ptr());
        }
        set_headers(resp, hs); // the response takes ownership of the headers
        fin(req, resp);
        (s.api.g_object_unref)(resp);
    } else {
        (s.api.webkit_uri_scheme_request_finish)(req, stream, body.len() as i64, ctype.as_ptr());
    }
    (s.api.g_object_unref)(stream);
}

unsafe extern "C" fn on_scheme(req: P, _data: P) {
    let s = st();
    let uri = cstr((s.api.webkit_uri_scheme_request_get_uri)(req));
    let Some(target) = target_of(&uri) else {
        finish(req, 404, &[("Content-Type".into(), "text/plain".into())], &not_found_body());
        return;
    };
    if s.page != "/" {
        if let Some(ask) = window_ask(&target) {
            match ask {
                Ask::Shape(part) => if let Some(b) = &s.bare { b.clicks_in(s.window as P, part); },
                Ask::Rim(line) => {
                    let mut rim = s.rim.lock().unwrap();
                    if rim.is_none() && s.screen_line { *rim = crate::screen_line::start_beside(); }
                    if let Some(rim) = rim.as_mut() {
                        let _ = std::io::Write::write_all(rim, format!("{line}\n").as_bytes());
                    }
                }
            }
            finish(req, 200, &[("Content-Type".into(), "text/plain".into())], b"");
            return;
        }
    }
    let method = s.opt.request_method.map(|f| cstr(f(req))).filter(|m| !m.is_empty()).unwrap_or_else(|| "GET".to_string());
    let mut headers = Vec::new();
    if let Some(get) = s.opt.request_headers {
        let h = get(req);
        if !h.is_null() {
            for name in FORWARDED_HEADERS {
                let v = (s.api.soup_message_headers_get_one)(h, c(name).as_ptr());
                if !v.is_null() {
                    headers.push((name.to_string(), cstr(v)));
                }
            }
        }
    }
    let mut body = Vec::new();
    if method != "GET" && method != "HEAD" {
        match s.opt.request_body {
            Some(get) => {
                let stream = get(req);
                if !stream.is_null() {
                    let mut chunk = vec![0u8; 64 * 1024];
                    loop {
                        let mut n = 0usize;
                        let ok = (s.api.g_input_stream_read_all)(stream, chunk.as_mut_ptr() as P, chunk.len(), &mut n, null_mut(), null_mut());
                        body.extend_from_slice(&chunk[..n]);
                        if ok == 0 || n < chunk.len() {
                            break;
                        }
                    }
                    (s.api.g_object_unref)(stream);
                }
            }
            None => {
                finish(req, 501, &[("Content-Type".into(), "text/plain".into())], b"This WebKitGTK is too old to send a request body (it needs 2.40 or newer).");
                return;
            }
        }
    }
    let id = s.next.fetch_add(1, Ordering::Relaxed);
    (s.api.g_object_ref)(req);
    s.pending.lock().unwrap().insert(id, req as usize);
    send_request(id, &method, &target, &headers, &body);
}

unsafe extern "C" fn on_idle(data: P) -> c_int {
    let s = st();
    match *Box::from_raw(data as *mut Msg) {
        Msg::Quit => (s.api.gtk_main_quit)(),
        Msg::In(Incoming::Show) => {
            if let Some(present) = s.opt.present { present(s.window as P); }
        }
        Msg::In(Incoming::Go(path)) => {
            (s.api.webkit_web_view_load_uri)(s.view as P, c(&format!("{ORIGIN}{path}")).as_ptr());
            if let Some(present) = s.opt.present { present(s.window as P); }
        }
        Msg::In(Incoming::CloseToTray(on)) => s.close_to_tray.store(on, Ordering::Relaxed),
        Msg::In(Incoming::Ready) => (s.api.webkit_web_view_load_uri)(s.view as P, c(&format!("{ORIGIN}{}", s.page)).as_ptr()),
        Msg::In(Incoming::Failed(reason)) => {
            if let Some(b) = &s.bare { b.clicks_in(s.window as P, [0, 0, 1000, 1000]); }
            (s.api.webkit_web_view_load_html)(s.view as P, c(&failure_page(&reason)).as_ptr(), std::ptr::null());
        }
        Msg::In(Incoming::Response { id, status, headers, body }) => {
            if let Some(req) = s.pending.lock().unwrap().remove(&id) {
                finish(req as P, status, &headers, &body);
                (s.api.g_object_unref)(req as P);
            }
        }
        Msg::In(Incoming::Error { id, message }) => {
            if let Some(req) = s.pending.lock().unwrap().remove(&id) {
                finish(req as P, 502, &[("Content-Type".into(), "text/plain; charset=utf-8".into())], message.as_bytes());
                (s.api.g_object_unref)(req as P);
            }
        }
    }
    0
}

/// Pages that are not this app's open in the system's own browser, as links in any app do.
fn open_external(uri: &str) {
    let lower = uri.to_ascii_lowercase();
    if lower.starts_with("http://") || lower.starts_with("https://") || lower.starts_with("mailto:") {
        // browser-ok: a link to a page outside NeuroClaw opens in the browser; that is the link's whole job.
        let _ = std::process::Command::new("xdg-open").arg(uri).spawn();
    }
}

/// The pages with the share buttons (interface/screen-page.ts). No other page of the app may use a microphone or camera.
fn may_share(uri: &str) -> bool {
    let Some(rest) = uri.strip_prefix("nc://") else { return false };
    let path = rest.find('/').map_or("/", |i| &rest[i..]);
    matches!(path.split(['?', '#']).next(), Some("/") | Some("/screen"))
}

/// Sharing the screen, microphone and camera with the AI: those two pages may ask, and only after a button there is
/// pressed do they. For the screen the desktop still shows its own question. Every other page keeps WebKit's answer, no.
unsafe extern "C" fn on_permission(view: P, request: P, _data: P) -> c_int {
    let o = &st().opt;
    let (Some(uri), Some(kind), Some(is_a), Some(allow)) = (o.view_uri, o.user_media_type, o.is_a, o.permission_allow) else { return 0 };
    if !may_share(&cstr(uri(view))) || is_a(request, kind()) == 0 {
        return 0;
    }
    allow(request);
    1
}

/// The popup's right-click: no menu (returning TRUE stops WebKit's own).
unsafe extern "C" fn on_context_menu(_view: P, _menu: P, _event: P, _hit: P, _data: P) -> c_int {
    1
}

unsafe extern "C" fn on_policy(view: P, decision: P, kind: c_int, _data: P) -> c_int {
    let s = st();
    match kind {
        0 | 1 => {
            // 0 navigation, 1 new window
            let action = (s.api.webkit_navigation_policy_decision_get_navigation_action)(decision);
            let uri = cstr((s.api.webkit_uri_request_get_uri)((s.api.webkit_navigation_action_get_request)(action)));
            let ours = uri.starts_with("nc://") || uri.starts_with("about:") || uri.starts_with("data:") || uri.starts_with("blob:");
            // A window on one page (the Ctrl+Alt+Space popup) stays on it: no other page, no browser, nothing opened
            // from it (page_window_allows). Its pill asks the engine to bring up the main window instead.
            if s.page != "/" {
                if kind == 0 && page_window_allows(&s.page, &uri) {
                    return 0;
                }
                (s.api.webkit_policy_decision_ignore)(decision);
                return 1;
            }
            if ours && kind == 0 {
                return 0;
            }
            (s.api.webkit_policy_decision_ignore)(decision);
            if ours {
                (s.api.webkit_web_view_load_uri)(view, c(&uri).as_ptr());
            } else {
                open_external(&uri);
            }
            1
        }
        2 => {
            // A response that says "attachment" is a file to save (exporting chats), not a page.
            let resp = (s.api.webkit_response_policy_decision_get_response)(decision);
            let hs = (s.api.webkit_uri_response_get_http_headers)(resp);
            if !hs.is_null() {
                let d = cstr((s.api.soup_message_headers_get_one)(hs, c("Content-Disposition").as_ptr())).to_ascii_lowercase();
                if d.starts_with("attachment") {
                    (s.api.webkit_policy_decision_download)(decision);
                    return 1;
                }
            }
            0
        }
        _ => 0,
    }
}

fn percent_encode(path: &str) -> String {
    let mut out = String::new();
    for b in path.bytes() {
        if b.is_ascii_alphanumeric() || b"/-._~".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// Where a download goes: the person's Downloads folder, never overwriting a file that is already there.
fn download_path(dir: &str, suggested: &str) -> String {
    let name: String = suggested.rsplit(['/', '\\']).next().unwrap_or("").chars().filter(|c| !c.is_control()).collect();
    let name = if name.trim().is_empty() || name == "." || name == ".." { "download".to_string() } else { name };
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (name[..i].to_string(), name[i..].to_string()),
        _ => (name.clone(), String::new()),
    };
    let mut path = format!("{dir}/{name}");
    let mut n = 1;
    while std::path::Path::new(&path).exists() && n < 1000 {
        path = format!("{dir}/{stem} ({n}){ext}");
        n += 1;
    }
    path
}

unsafe extern "C" fn on_destination(_download: P, suggested: *const c_char, _data: P) -> c_int {
    let s = st();
    let dir = {
        let d = cstr((s.api.g_get_user_special_dir)(2)); // G_USER_DIRECTORY_DOWNLOAD
        if d.is_empty() { format!("{}/Downloads", std::env::var("HOME").unwrap_or_default()) } else { d }
    };
    let _ = std::fs::create_dir_all(&dir);
    let uri = format!("file://{}", percent_encode(&download_path(&dir, &cstr(suggested))));
    (s.api.webkit_download_set_destination)(_download, c(&uri).as_ptr());
    1
}

unsafe extern "C" fn on_download_started(_context: P, download: P, _data: P) {
    let s = st();
    (s.api.g_signal_connect_data)(download, c("decide-destination").as_ptr(), on_destination as P, null_mut(), null_mut(), 0);
}

/// Closing the window: with "keep running in the top bar" on (the launcher sends CLOSE_TO_TRAY 1) it only hides,
/// and the launcher hears HIDDEN; otherwise it closes as always.
unsafe extern "C" fn on_delete(window: P, _event: P, _data: P) -> c_int {
    let s = st();
    if s.close_to_tray.load(Ordering::Relaxed) {
        if let Some(hide) = s.opt.hide {
            hide(window);
            send_note("HIDDEN");
            return 1;
        }
    }
    0
}

unsafe extern "C" fn on_destroy(_widget: P, _data: P) {
    (st().api.gtk_main_quit)();
}

fn die(code: i32, message: &str) -> ! {
    eprintln!("{message}");
    std::process::exit(code)
}

pub fn run(options: &WindowOptions) {
    unsafe {
        let gtk_lib = open_lib("libgtk-3.so.0");
        if gtk_lib.is_null() {
            die(3, "GTK 3 (libgtk-3-0) is not installed");
        }
        let web_lib = ["libwebkit2gtk-4.1.so.0", "libwebkit2gtk-4.0.so.37"].iter().map(|n| open_lib(n)).find(|h| !h.is_null());
        let Some(web_lib) = web_lib else { die(3, "WebKitGTK (libwebkit2gtk-4.1-0) is not installed") };
        let libs = [web_lib, gtk_lib];
        let api = match Api::load(&libs) {
            Ok(a) => a,
            Err(e) => die(3, &format!("this WebKitGTK is too old or incompatible: {e}")),
        };
        let opt = Optional {
            request_method: sym(&libs, "webkit_uri_scheme_request_get_http_method"),
            request_headers: sym(&libs, "webkit_uri_scheme_request_get_http_headers"),
            request_body: sym(&libs, "webkit_uri_scheme_request_get_http_body"),
            finish_with_response: sym(&libs, "webkit_uri_scheme_request_finish_with_response"),
            response_new: sym(&libs, "webkit_uri_scheme_response_new"),
            response_set_status: sym(&libs, "webkit_uri_scheme_response_set_status"),
            response_set_content_type: sym(&libs, "webkit_uri_scheme_response_set_content_type"),
            response_set_http_headers: sym(&libs, "webkit_uri_scheme_response_set_http_headers"),
            policies_new: sym(&libs, "webkit_website_policies_new_with_policies"),
            view_type: sym(&libs, "webkit_web_view_get_type"),
            object_new: sym(&libs, "g_object_new"),
            set_background_color: sym(&libs, "webkit_web_view_set_background_color"),
            set_prgname: sym(&libs, "g_set_prgname"),
            set_application_name: sym(&libs, "g_set_application_name"),
            set_icon_name: sym(&libs, "gtk_window_set_icon_name"),
            keep_above: sym(&libs, "gtk_window_set_keep_above"),
            fullscreen: sym(&libs, "gtk_window_fullscreen"),
            set_decorated: sym(&libs, "gtk_window_set_decorated"),
            present: sym(&libs, "gtk_window_present"),
            hide: sym(&libs, "gtk_widget_hide"),
            get_settings: sym(&libs, "webkit_web_view_get_settings"),
            enable_media_stream: sym(&libs, "webkit_settings_set_enable_media_stream"),
            view_uri: sym(&libs, "webkit_web_view_get_uri"),
            user_media_type: sym(&libs, "webkit_user_media_permission_request_get_type"),
            is_a: sym(&libs, "g_type_check_instance_is_a"),
            permission_allow: sym(&libs, "webkit_permission_request_allow"),
        };
        // The window's application id and icon are the desktop entry's name (neuroclaw.desktop, Icon=neuroclaw), so the
        // desktop's Settings, dock and task switcher tie this window to the installed app and show its details and icon.
        if let Some(set_prgname) = opt.set_prgname { set_prgname(c("neuroclaw").as_ptr()); }
        if let Some(set_name) = opt.set_application_name { set_name(c("NeuroClaw").as_ptr()); }
        if (api.gtk_init_check)(null_mut(), null_mut()) == 0 {
            die(4, "there is no display to open a window on");
        }
        let window = (api.gtk_window_new)(0);
        let bare = if options.bare { Bare::load(&libs) } else { None };
        let (mut page, mut hidden) = (options.page.clone(), options.hidden);
        if let Some((b, visual)) = &bare {
            (b.set_app_paintable)(window, 1);
            (b.set_visual)(window, *visual);
            (b.skip_taskbar)(window, 1);
            (b.set_position)(window, 1); // GTK_WIN_POS_CENTER
        } else if options.bare {
            // Not see-through: woken by voice there is only the rim, and by hand the box is there from the start.
            if page.contains("voice=1") { hidden = true; } else { page.push_str(if page.contains('?') { "&solid=1" } else { "?solid=1" }); }
        }
        let bare = bare.map(|(b, _)| b);
        (api.gtk_window_set_title)(window, c(&options.title).as_ptr());
        if let Some(set_icon_name) = opt.set_icon_name { set_icon_name(window, c("neuroclaw").as_ptr()); }
        // The size comes from the screen (screen_fit.rs), and follows it from then on (on_look).
        let screens = Screens::load(&libs);
        let area = screens.as_ref().and_then(|s| s.area_to_open_on());
        let size = match area {
            Some(area) => screen_fit::opening_size(area, options.size),
            None => options.size.unwrap_or((1100, 800)),
        };
        (api.gtk_window_set_default_size)(window, size.0, size.1);
        if let (Some(s), Some(area)) = (&screens, area) {
            if options.size.is_none() && screen_fit::fills(area) { (s.maximize)(window); }
        }
        if options.keep_above { if let Some(f) = opt.keep_above { f(window, 1); } }
        if options.undecorated || options.bare { if let Some(f) = opt.set_decorated { f(window, 0); } }
        if options.fullscreen { if let Some(f) = opt.fullscreen { f(window); } }
        const AUTOPLAY_ALLOW: c_int = 0;
        let view = match (opt.policies_new, opt.view_type, opt.object_new) {
            (Some(policies_new), Some(view_type), Some(object_new)) => {
                let policies = policies_new(c("autoplay").as_ptr(), AUTOPLAY_ALLOW, null_mut::<c_void>());
                object_new(view_type(), c("website-policies").as_ptr(), policies, null_mut::<c_void>())
            }
            _ => (api.webkit_web_view_new)(),
        };
        if let Some(set_bg) = opt.set_background_color {
            set_bg(view, &if bare.is_some() { [0.0; 4] } else { [0.067, 0.047, 0.055, 1.0] });
        }
        let context = (api.webkit_web_view_get_context)(view);
        let scheme = c("nc");
        (api.webkit_web_context_register_uri_scheme)(context, scheme.as_ptr(), on_scheme as P, null_mut(), null_mut());
        let security = (api.webkit_web_context_get_security_manager)(context);
        (api.webkit_security_manager_register_uri_scheme_as_secure)(security, scheme.as_ptr());
        (api.webkit_security_manager_register_uri_scheme_as_cors_enabled)(security, scheme.as_ptr());
        (api.g_signal_connect_data)(view, c("decide-policy").as_ptr(), on_policy as P, null_mut(), null_mut(), 0);
        if !matches!(std::env::var("NEUROCLAW_SHARE").unwrap_or_default().trim().to_ascii_lowercase().as_str(), "0" | "off" | "false" | "no") {
            if let (Some(get), Some(enable)) = (opt.get_settings, opt.enable_media_stream) {
                enable(get(view), 1);
                (api.g_signal_connect_data)(view, c("permission-request").as_ptr(), on_permission as P, null_mut(), null_mut(), 0);
            }
        }
        // A page window (the popup) has no right-click menu: WebKit's own one is a browser's (Back, Forward, Reload,
        // Open Link in New Window).
        // It also closes itself (Escape, or after quiet seconds): window.close() only reaches this signal.
        if options.page != "/" {
            (api.g_signal_connect_data)(view, c("close").as_ptr(), on_destroy as P, null_mut(), null_mut(), 0);
            (api.g_signal_connect_data)(view, c("context-menu").as_ptr(), on_context_menu as P, null_mut(), null_mut(), 0);
        }
        (api.g_signal_connect_data)(context, c("download-started").as_ptr(), on_download_started as P, null_mut(), null_mut(), 0);
        (api.g_signal_connect_data)(window, c("destroy").as_ptr(), on_destroy as P, null_mut(), null_mut(), 0);
        (api.g_signal_connect_data)(window, c("delete-event").as_ptr(), on_delete as P, null_mut(), null_mut(), 0);
        if let Some(s) = &screens {
            (s.set_zoom)(view, screen_fit::zoom(size, options.size));
            for change in ["configure-event", "window-state-event"] {
                (api.g_signal_connect_data)(window, c(change).as_ptr(), on_window_changed as P, null_mut(), null_mut(), 0);
            }
            for change in ["size-changed", "monitors-changed"] {
                (api.g_signal_connect_data)((s.default_screen)(), c(change).as_ptr(), on_screens_changed as P, null_mut(), null_mut(), 0);
            }
        }
        (api.gtk_container_add)(window, view);
        if bare.is_none() { (api.webkit_web_view_load_html)(view, c(&starting_page()).as_ptr(), std::ptr::null()); }
        // Started at sign-in (--hidden): everything inside is ready, the window itself stays hidden until SHOW
        // (gtk_window_present shows it then).
        if let Some(b) = &bare { b.clicks_in(window, [0; 4]); }
        if hidden { (api.gtk_widget_show_all)(view); } else { (api.gtk_widget_show_all)(window); }

        let gtk_main = api.gtk_main;
        let _ = STATE.set(State { api, opt, screens, own_size: options.size, seen: Mutex::new(Seen { area, size }), looking: std::sync::atomic::AtomicBool::new(false), view: view as usize, window: window as usize, page, bare, screen_line: options.screen_line, rim: Mutex::new(None), close_to_tray: std::sync::atomic::AtomicBool::new(false), pending: Mutex::new(HashMap::new()), next: AtomicU32::new(1) });
        std::thread::spawn(|| {
            read_engine(|m| post(Msg::In(m)));
            post(Msg::Quit); // the launcher closed its end: the app is shutting down
        });
        gtk_main();
    }
    std::process::exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn downloads_never_overwrite_and_never_escape() {
        let dir = std::env::temp_dir().join(format!("nc-dl-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let d = dir.to_str().unwrap();
        assert_eq!(download_path(d, "../../etc/passwd"), format!("{d}/passwd"));
        assert_eq!(download_path(d, ""), format!("{d}/download"));
        std::fs::write(format!("{d}/chats.json"), "x").unwrap();
        assert_eq!(download_path(d, "chats.json"), format!("{d}/chats (1).json"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn paths_become_file_uris() {
        assert_eq!(percent_encode("/home/a b/ü.txt"), "/home/a%20b/%C3%BC.txt");
    }

    #[test]
    fn only_the_pages_with_share_buttons_get_the_microphone_and_camera() {
        for ok in ["nc://app/", "nc://app", "nc://app/screen", "nc://app/?chat=1", "nc://app/screen#its"] { assert!(may_share(ok), "{ok}"); }
        for no in ["https://example.com/", "nc://app/store", "nc://app/screen/x", "nc://app/x?a=/screen", "about:blank", ""] { assert!(!may_share(no), "{no}"); }
    }
}

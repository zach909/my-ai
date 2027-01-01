// What the Windows and Linux window programs share. Standard library only.
//
// The window is a dumb pipe between the system's web view and NeuroClaw's engine. Every request the page makes
// becomes one line on stdout (`Q <id> <METHOD> <target> <headers> <body>`, free text in base64, "-" for empty);
// every answer arrives as one line on stdin (`R <id> <status> <headers> <body>`, `E <id> <message>`,
// `READY`, `FAILED <message>`). The launcher (scripts/desktop-launcher.mjs) carries the lines to the engine.
// The format is documented in interface/platform/embedded-transport.ts.

use std::io::{BufRead, Write};
use std::sync::Mutex;

pub const ORIGIN: &str = "nc://app";

/// How the launcher wants this window: which of the app's pages it opens on, how big, and whether it stays on top
/// (the Ctrl+Alt+Space popup) or fills the screen (the live USB). Every NeuroClaw window is this program, never a
/// browser (AGENTS.md, "NO BROWSER").
#[derive(Debug, PartialEq)]
pub struct WindowOptions {
    pub title: String,
    pub page: String,
    /// The size this window was made for; the main window has none and takes its size from the screen (screen_fit.rs).
    pub size: Option<(i32, i32)>,
    pub keep_above: bool,
    pub fullscreen: bool,
    pub undecorated: bool,
    /// Start hidden: only the top bar icon shows until the launcher sends SHOW (the "Start at login" entry).
    pub hidden: bool,
    /// Draw a rim around the edge of the screen while this window is open (the popup; screen_line.rs).
    pub screen_line: bool,
    /// Only what the page draws is there: no frame, no background, and clicks beside it go through (the popup).
    pub bare: bool,
}

/// `--title <t> --page </path> --size <W>x<H> --keep-above --fullscreen --undecorated --hidden --screen-line --bare`; anything odd falls back to the
/// main window's defaults. A page has to be a path of this app (it starts with one `/`), so it can never point the
/// window somewhere else.
pub fn window_options(args: &[String]) -> WindowOptions {
    let value = |flag: &str| args.iter().position(|a| a == flag).and_then(|i| args.get(i + 1)).cloned();
    let page = value("--page")
        .filter(|p| p.starts_with('/') && !p.starts_with("//") && p.chars().all(|c| c.is_ascii_graphic()))
        .unwrap_or_else(|| "/".to_string());
    let size = value("--size")
        .and_then(|s| {
            let (w, h) = s.split_once('x')?;
            Some((w.parse::<i32>().ok()?, h.parse::<i32>().ok()?))
        })
        .filter(|&(w, h)| (120..=10000).contains(&w) && (80..=10000).contains(&h));
    WindowOptions {
        title: value("--title").unwrap_or_else(|| "NeuroClaw".to_string()),
        page,
        size,
        keep_above: args.iter().any(|a| a == "--keep-above"),
        fullscreen: args.iter().any(|a| a == "--fullscreen"),
        undecorated: args.iter().any(|a| a == "--undecorated"),
        hidden: args.iter().any(|a| a == "--hidden"),
        screen_line: args.iter().any(|a| a == "--screen-line"),
        bare: args.iter().any(|a| a == "--bare"),
    }
}

const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

pub fn b64_encode(data: &[u8]) -> String {
    if data.is_empty() {
        return "-".to_string();
    }
    let mut out = String::with_capacity((data.len() + 2) / 3 * 4);
    for chunk in data.chunks(3) {
        let n = (chunk[0] as u32) << 16 | (*chunk.get(1).unwrap_or(&0) as u32) << 8 | *chunk.get(2).unwrap_or(&0) as u32;
        out.push(ALPHABET[(n >> 18) as usize & 63] as char);
        out.push(ALPHABET[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { ALPHABET[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { ALPHABET[n as usize & 63] as char } else { '=' });
    }
    out
}

pub fn b64_decode(text: &str) -> Vec<u8> {
    if text == "-" {
        return Vec::new();
    }
    let mut out = Vec::with_capacity(text.len() / 4 * 3);
    let (mut acc, mut bits) = (0u32, 0u32);
    for c in text.bytes() {
        let v = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => continue, // '=' padding and anything else
        };
        acc = (acc << 6) | v as u32;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
            acc &= (1 << bits) - 1;
        }
    }
    out
}

/// A line from the engine.
#[derive(Debug, PartialEq)]
pub enum Incoming {
    Ready,
    Failed(String),
    Response { id: u32, status: u16, headers: Vec<(String, String)>, body: Vec<u8> },
    Error { id: u32, message: String },
    /// From the launcher, not the engine (the menu bar icon, scripts/tray/): bring the window up, even if hidden.
    Show,
    /// From the launcher: open another of the app's pages in this window (a path, like `--page`).
    Go(String),
    /// From the launcher: closing the window hides it (NeuroClaw keeps running in the top bar) or really closes it.
    CloseToTray(bool),
}

pub fn parse_incoming(line: &str) -> Option<Incoming> {
    let t: Vec<&str> = line.trim().split(' ').collect();
    match t.first().copied()? {
        "READY" => Some(Incoming::Ready),
        "SHOW" => Some(Incoming::Show),
        "GO" => {
            let p = String::from_utf8_lossy(&b64_decode(t.get(1).copied().unwrap_or("-"))).into_owned();
            // Only a path of this app, never another address.
            (p.starts_with('/') && !p.starts_with("//") && p.chars().all(|c| c.is_ascii_graphic())).then_some(Incoming::Go(p))
        }
        "CLOSE_TO_TRAY" => Some(Incoming::CloseToTray(t.get(1).copied() == Some("1"))),
        "FAILED" => Some(Incoming::Failed(String::from_utf8_lossy(&b64_decode(t.get(1).copied().unwrap_or("-"))).into_owned())),
        "E" if t.len() >= 2 => Some(Incoming::Error {
            id: t[1].parse().ok()?,
            message: String::from_utf8_lossy(&b64_decode(t.get(2).copied().unwrap_or("-"))).into_owned(),
        }),
        "R" if t.len() == 5 => {
            let block = String::from_utf8_lossy(&b64_decode(t[3])).into_owned();
            let headers = block
                .split('\n')
                .filter_map(|l| l.split_once(':').map(|(k, v)| (k.trim().to_string(), v.trim().to_string())))
                .collect();
            Some(Incoming::Response { id: t[1].parse().ok()?, status: t[2].parse().ok()?, headers, body: b64_decode(t[4]) })
        }
        _ => None,
    }
}

static OUT: Mutex<()> = Mutex::new(());

/// Write one request line to the engine (through the launcher). Safe to call from any thread.
pub fn send_request(id: u32, method: &str, target: &str, headers: &[(String, String)], body: &[u8]) {
    let block: String = headers.iter().map(|(k, v)| format!("{k}: {v}")).collect::<Vec<_>>().join("\n");
    let line = format!("Q {id} {method} {} {} {}\n", b64_encode(target.as_bytes()), b64_encode(block.as_bytes()), b64_encode(body));
    let _guard = OUT.lock().unwrap_or_else(|e| e.into_inner());
    let mut out = std::io::stdout().lock();
    let _ = out.write_all(line.as_bytes());
    let _ = out.flush();
}

/// Tell the launcher something that is not a request (`HIDDEN`: the window was closed into the top bar).
pub fn send_note(word: &str) {
    let _guard = OUT.lock().unwrap_or_else(|e| e.into_inner());
    let mut out = std::io::stdout().lock();
    let _ = out.write_all(format!("{word}\n").as_bytes());
    let _ = out.flush();
}

/// Read engine lines from stdin until it closes, handing each to `deliver`.
pub fn read_engine(mut deliver: impl FnMut(Incoming)) {
    let stdin = std::io::stdin();
    for line in stdin.lock().lines() {
        match line {
            Ok(l) => {
                if let Some(m) = parse_incoming(&l) {
                    deliver(m);
                }
            }
            Err(_) => break,
        }
    }
}

fn esc(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

const STYLE: &str = "body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0e0e0e;color:#f0f0f0;font-family:ui-rounded,'SF Pro Rounded',system-ui,-apple-system,'Segoe UI',sans-serif;padding:16px;box-sizing:border-box}main{max-width:34rem;padding:28px;border:1px solid rgba(235,235,235,.2);border-radius:32px;background:rgba(244,244,244,.08);text-align:center}h1{font-size:1.2rem;margin:0 0 .5rem}p{margin:.4rem 0;color:rgba(240,240,240,.75);overflow-wrap:anywhere}";

/// Shown until the engine says it is ready.
pub fn starting_page() -> String {
    format!("<!doctype html><meta charset=\"utf-8\"><title>NeuroClaw</title><style>{STYLE}</style><main><h1>Starting NeuroClaw</h1><p>One moment.</p></main>")
}

/// Shown when the engine could not start or stopped.
pub fn failure_page(reason: &str) -> String {
    format!("<!doctype html><meta charset=\"utf-8\"><title>NeuroClaw</title><style>{STYLE}</style><main><h1>NeuroClaw could not start</h1><p>{}</p><p>Close this window and open NeuroClaw again. If it keeps happening, send the log file named above with your report.</p></main>", esc(reason))
}

/// The page for an address the window cannot serve (anything not on this app).
pub fn not_found_body() -> Vec<u8> {
    b"Not found".to_vec()
}

/// "scheme://app/path?q" -> "/path?q", or None when the address is not this app's.
pub fn target_of(uri: &str) -> Option<String> {
    let rest = uri.strip_prefix(ORIGIN)?;
    let rest = rest.split('#').next().unwrap_or("");
    if rest.is_empty() {
        Some("/".to_string())
    } else if rest.starts_with('/') {
        Some(rest.to_string())
    } else {
        None
    }
}

/// Whether a window opened on one page (`--page`, like the Ctrl+Alt+Space popup on /pill) may load `uri` itself.
/// Such a window stays on its own page: no other page of the app loads in it (clicking around would turn the little
/// popup into a browser of the whole app), and no outside page or link opens from it. The main window (page "/")
/// allows every page of the app. Blank, data and blob pages are the window's own drawing and always allowed.
pub fn page_window_allows(page: &str, uri: &str) -> bool {
    if uri.starts_with("about:") || uri.starts_with("data:") || uri.starts_with("blob:") {
        return true;
    }
    let Some(target) = target_of(uri) else { return false };
    if page == "/" || page.is_empty() {
        return true;
    }
    let path = target.split('?').next().unwrap_or("");
    path == page.split('?').next().unwrap_or("")
}

/// What a bare window's page asks of the window itself. These addresses never reach the engine.
#[derive(Debug, PartialEq)]
pub enum Ask {
    /// The part of the window that is drawn, in thousandths of its size: x, y, width, height. Clicks beside it go through.
    Shape([i32; 4]),
    /// A line for the rim (screen_line.rs `parse`).
    Rim(String),
}

/// `/__window/shape?x,y,w,h` and `/__window/rim?ai=0369`; None for anything else.
pub fn window_ask(target: &str) -> Option<Ask> {
    let (what, with) = target.strip_prefix("/__window/")?.split_once('?')?;
    if what == "shape" {
        let n: Vec<i32> = with.split(',').map(|v| v.parse().ok().filter(|n| (0..=1000).contains(n))).collect::<Option<_>>()?;
        return Some(Ask::Shape(n.try_into().ok()?));
    }
    let (who, digits) = with.split_once('=')?;
    (what == "rim" && matches!(who, "ai" | "me") && digits.len() <= 20_000 && digits.bytes().all(|b| b.is_ascii_digit())).then(|| Ask::Rim(format!("{who} {digits}")))
}

/// Only these request headers are passed on: the engine's rules need Content-Type (CSRF guard) and Accept (page or API).
pub const FORWARDED_HEADERS: [&str; 2] = ["Content-Type", "Accept"];

pub fn header<'a>(headers: &'a [(String, String)], name: &str) -> Option<&'a str> {
    headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_str())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_window_stays_on_its_page() {
        assert!(page_window_allows("/pill", "nc://app/pill"));
        assert!(page_window_allows("/pill", "nc://app/pill?x=1#y"));
        assert!(page_window_allows("/pill", "about:blank"));
        assert!(!page_window_allows("/pill", "nc://app/"));
        assert!(!page_window_allows("/pill", "nc://app"));
        assert!(!page_window_allows("/pill", "nc://app/settings"));
        assert!(!page_window_allows("/pill", "https://example.com/"));
        assert!(page_window_allows("/", "nc://app/settings"));
        assert!(!page_window_allows("/", "https://example.com/"));
    }

    #[test]
    fn a_bare_window_takes_only_its_own_two_asks() {
        assert_eq!(window_ask("/__window/shape?0,10,1000,500"), Some(Ask::Shape([0, 10, 1000, 500])));
        assert_eq!(window_ask("/__window/rim?ai=059"), Some(Ask::Rim("ai 059".into())));
        assert_eq!(window_ask("/__window/rim?me="), Some(Ask::Rim("me ".into())));
        for bad in ["/pill", "/__window/shape?1,2,3", "/__window/shape?0,0,1001,5", "/__window/rim?ai=5%0Ame", "/__window/rim?you=5", "/__window/quit?1"] {
            assert_eq!(window_ask(bad), None, "{bad}");
        }
    }

    fn opts(a: &[&str]) -> WindowOptions {
        let mut v = vec!["neuroclaw-window".to_string()];
        v.extend(a.iter().map(|s| s.to_string()));
        window_options(&v)
    }

    #[test]
    fn window_options_default_to_the_main_window() {
        let o = opts(&[]);
        assert_eq!((o.title.as_str(), o.page.as_str(), o.size), ("NeuroClaw", "/", None));
        assert!(!o.keep_above && !o.fullscreen && !o.undecorated && !o.hidden && !o.screen_line && !o.bare);
        assert!(opts(&["--hidden"]).hidden, "the sign-in entry starts the window hidden");
    }

    #[test]
    fn window_options_open_the_popup_page() {
        let o = opts(&["--title", "NeuroClaw Popup", "--page", "/pill", "--size", "340x210", "--keep-above", "--screen-line", "--bare"]);
        assert!(o.screen_line && o.bare);
        assert_eq!((o.title.as_str(), o.page.as_str(), o.size, o.keep_above), ("NeuroClaw Popup", "/pill", Some((340, 210)), true));
    }

    #[test]
    fn window_options_never_leave_the_app() {
        for bad in ["//evil.example/", "https://evil.example/", "pill", "/a b", ""] {
            assert_eq!(opts(&["--page", bad]).page, "/", "{bad}");
        }
        assert_eq!((opts(&["--size", "5x5"]).size, opts(&["--size", "wide"]).size), (None, None));
    }

    #[test]
    fn base64_round_trips_every_length() {
        for n in 0..70usize {
            let data: Vec<u8> = (0..n).map(|i| (i * 37 + 11) as u8).collect();
            assert_eq!(b64_decode(&b64_encode(&data)), data, "length {n}");
        }
        assert_eq!(b64_encode(b""), "-");
        assert_eq!(b64_encode(b"Man"), "TWFu");
        assert_eq!(b64_encode(b"Ma"), "TWE=");
        assert_eq!(b64_decode("TWE="), b"Ma");
    }

    #[test]
    fn engine_lines_parse() {
        assert_eq!(parse_incoming("READY"), Some(Incoming::Ready));
        assert_eq!(parse_incoming(&format!("FAILED {}", b64_encode(b"boom"))), Some(Incoming::Failed("boom".into())));
        let line = format!("R 7 404 {} {}", b64_encode(b"Content-Type: text/plain\nSet-Cookie: a=1"), b64_encode(b"nope"));
        match parse_incoming(&line) {
            Some(Incoming::Response { id: 7, status: 404, headers, body }) => {
                assert_eq!(headers.len(), 2);
                assert_eq!(header(&headers, "content-type"), Some("text/plain"));
                assert_eq!(body, b"nope");
            }
            other => panic!("unexpected {other:?}"),
        }
        assert_eq!(parse_incoming("R 1 200 - -"), Some(Incoming::Response { id: 1, status: 200, headers: vec![], body: vec![] }));
        assert_eq!(parse_incoming(&format!("E 3 {}", b64_encode(b"bad"))), Some(Incoming::Error { id: 3, message: "bad".into() }));
        assert_eq!(parse_incoming("SHOW"), Some(Incoming::Show));
        assert_eq!(parse_incoming("CLOSE_TO_TRAY 1"), Some(Incoming::CloseToTray(true)));
        assert_eq!(parse_incoming("CLOSE_TO_TRAY 0"), Some(Incoming::CloseToTray(false)));
        assert_eq!(parse_incoming(&format!("GO {}", b64_encode(b"/pill"))), Some(Incoming::Go("/pill".into())));
        assert_eq!(parse_incoming(&format!("GO {}", b64_encode(b"//evil.example"))), None);
        assert_eq!(parse_incoming(&format!("GO {}", b64_encode(b"https://evil.example"))), None);
        assert_eq!(parse_incoming("garbage"), None);
    }

    #[test]
    fn only_this_apps_addresses_are_served() {
        assert_eq!(target_of("nc://app"), Some("/".into()));
        assert_eq!(target_of("nc://app/"), Some("/".into()));
        assert_eq!(target_of("nc://app/settings?x=1#top"), Some("/settings?x=1".into()));
        assert_eq!(target_of("nc://other/"), None);
        assert_eq!(target_of("nc://app.evil.example/"), None);
        assert_eq!(target_of("https://example.com/"), None);
    }

    #[test]
    fn failure_text_is_escaped() {
        assert!(failure_page("<script>x</script>").contains("&lt;script&gt;"));
    }
}

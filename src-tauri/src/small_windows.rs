//! The main window, and the small windows its page opens beside it. A small window starts as an
//! empty page linked to the main one, which draws into it: both share one JavaScript context,
//! and the small window makes no command calls of its own. The main page moves it and presses its
//! window buttons for it.

use tauri::utils::config::WindowConfig;
use tauri::webview::{NewWindowFeatures, NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::desktop_shell::MAIN_WINDOW;

/// What the label of every small window starts with. No capability file names it.
const LABEL_PREFIX: &str = "small-";

/// The most digits a small window's number has.
const MAX_DIGITS: usize = 9;

const WIDTH: f64 = 480.0;
const HEIGHT: f64 = 640.0;
const MIN_WIDTH: f64 = 360.0;
const MIN_HEIGHT: f64 = 420.0;
const MAX_SIDE: f64 = 4000.0;

/// What an address ends in when its window is to open without focus.
const UNFOCUSED: &str = "unfocused";

/// A small window the page asks for.
#[derive(Debug, PartialEq)]
struct Asked {
    label: String,
    /// Its width and height in logical pixels, within what a small window may have.
    size: (f64, f64),
    /// Whether it takes focus when it opens.
    focus: bool,
}

/// The small window the page asks for by opening `about:blank#small-<number>`, or `None` for any
/// other address. After the number may come `:<width>x<height>` and `:unfocused`. The size is in
/// the address because WebKitGTK does not pass on the one in the window features.
fn asked_by(url: &Url) -> Option<Asked> {
    if url.scheme() != "about" || url.path() != "blank" || url.query().is_some() {
        return None;
    }
    let mut parts = url.fragment()?.split(':');
    let label = parts.next()?;
    let digits = label.strip_prefix(LABEL_PREFIX)?;
    let numbered = (1..=MAX_DIGITS).contains(&digits.len())
        && digits.bytes().all(|byte| byte.is_ascii_digit());
    if !numbered {
        return None;
    }
    let options: Vec<&str> = parts.collect();
    Some(Asked {
        label: label.to_string(),
        size: size_from(options.iter().copied().find(|option| *option != UNFOCUSED)),
        focus: !options.contains(&UNFOCUSED),
    })
}

/// The size `asked` for as `<width>x<height>`, each side moved within its limits; the usual size
/// when none is asked for, or what is asked for is no size.
fn size_from(asked: Option<&str>) -> (f64, f64) {
    let side = |digits: &str| digits.parse::<u32>().ok().map(f64::from);
    asked
        .and_then(|size| size.split_once('x'))
        .and_then(|(width, height)| Some((side(width)?, side(height)?)))
        .map_or((WIDTH, HEIGHT), |(width, height)| {
            (
                width.clamp(MIN_WIDTH, MAX_SIDE),
                height.clamp(MIN_HEIGHT, MAX_SIDE),
            )
        })
}

/// The configuration of a small window: the main window's title bar and decorations, at the size
/// asked for.
fn config_of(asked: Asked, main: &WindowConfig) -> WindowConfig {
    WindowConfig {
        label: asked.label,
        url: WebviewUrl::External("about:blank".parse().expect("a valid address")),
        width: asked.size.0,
        height: asked.size.1,
        min_width: Some(MIN_WIDTH),
        min_height: Some(MIN_HEIGHT),
        focus: asked.focus,
        ..main.clone()
    }
}

/// Open the small window the page asked for, or refuse: a request for anything else, and for a
/// window already open, opens nothing.
fn open(
    app: &AppHandle,
    main: &WindowConfig,
    url: &Url,
    features: NewWindowFeatures,
) -> NewWindowResponse<tauri::Wry> {
    let Some(asked) = asked_by(url) else {
        log::warn!("refused a new window: its address names no small window");
        return NewWindowResponse::Deny;
    };
    if app.get_webview_window(&asked.label).is_some() {
        log::warn!("refused a new window: {} is already open", asked.label);
        return NewWindowResponse::Deny;
    }
    let config = config_of(asked, main);
    let built = WebviewWindowBuilder::from_config(app, &config).and_then(|builder| {
        builder
            .window_features(features)
            .inner_size(config.width, config.height)
            .on_navigation(|url| url.scheme() == "about")
            .on_new_window(|_, _| NewWindowResponse::Deny)
            .on_document_title_changed(|window, title| {
                let _ = window.set_title(&title);
            })
            .build()
    });
    match built {
        Ok(window) => NewWindowResponse::Create { window },
        Err(error) => {
            log::warn!("could not open {}: {error}", config.label);
            NewWindowResponse::Deny
        }
    }
}

/// Create the main window from the app's configuration. Its page may open small windows, and
/// loses them when it is loaded again.
///
/// # Errors
///
/// When the window cannot be made.
///
/// # Panics
///
/// When the configuration has no window labelled `main`.
pub fn create_main(app: &AppHandle) -> tauri::Result<()> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == MAIN_WINDOW)
        .cloned()
        .expect("the configuration has the main window");
    let handle = app.clone();
    let main_config = config.clone();
    let window = WebviewWindowBuilder::from_config(app, &config)?
        .on_new_window(move |url, features| open(&handle, &main_config, &url, features))
        .on_page_load(|window, payload| {
            if payload.event() == PageLoadEvent::Started {
                close_all(window.app_handle());
            }
        })
        .build()?;
    allow_windows_without_a_click(&window);
    Ok(())
}

/// Let the page open a window after waiting for something, when the click that asked for it is
/// over. Only WebKitGTK refuses that by itself.
#[cfg(target_os = "linux")]
fn allow_windows_without_a_click(window: &WebviewWindow) {
    use webkit2gtk::{SettingsExt, WebViewExt};

    let set = window.with_webview(|webview| {
        if let Some(settings) = webview.inner().settings() {
            settings.set_javascript_can_open_windows_automatically(true);
        }
    });
    if let Err(error) = set {
        log::warn!("small windows open only from a click: {error}");
    }
}

#[cfg(not(target_os = "linux"))]
fn allow_windows_without_a_click(_window: &WebviewWindow) {}

/// Close every small window.
pub fn close_all(app: &AppHandle) {
    for (label, window) in app.webview_windows() {
        if label.starts_with(LABEL_PREFIX) {
            if let Err(error) = window.destroy() {
                log::warn!("could not close {label}: {error}");
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asked(url: &str) -> Option<Asked> {
        asked_by(&url.parse().expect("url"))
    }

    fn label(url: &str) -> Option<String> {
        asked(url).map(|asked| asked.label)
    }

    #[test]
    fn a_numbered_blank_page_names_a_small_window() {
        for (url, expected) in [
            ("about:blank#small-1", "small-1"),
            ("about:blank#small-42", "small-42"),
            ("about:blank#small-999999999", "small-999999999"),
        ] {
            assert_eq!(label(url).as_deref(), Some(expected), "{url}");
        }
    }

    #[test]
    fn any_other_address_names_none() {
        for url in [
            "about:blank",
            "about:blank#",
            "about:blank#small-",
            "about:blank#small-1a",
            "about:blank#small--1",
            "about:blank#small-1#2",
            "about:blank#:800x600",
            "about:blank#small-:800x600",
            "about:blank#small-1%20",
            "about:blank#small-١",
            "about:blank#small-1000000000",
            "about:blank#Small-1",
            "about:blank#main",
            "about:blank#xsmall-1",
            "about:blank?a#small-1",
            "about:srcdoc#small-1",
            "about://blank#small-1",
            "https://example.com/blank#small-1",
            "https://example.com/#small-1",
            "data:blank#small-1",
        ] {
            assert_eq!(label(url), None, "{url}");
        }
    }

    #[test]
    fn a_small_window_opens_at_the_size_asked_for_within_limits() {
        for (size, expected) in [
            ("", (480.0, 640.0)),
            (":800x700", (800.0, 700.0)),
            (":360x420", (360.0, 420.0)),
            (":4000x4000", (4000.0, 4000.0)),
            (":1x1", (360.0, 420.0)),
            (":0x900", (360.0, 900.0)),
            (":800x4294967295", (800.0, 4000.0)),
            (":4294967296x700", (480.0, 640.0)),
            (":", (480.0, 640.0)),
            (":800", (480.0, 640.0)),
            (":800x", (480.0, 640.0)),
            (":x700", (480.0, 640.0)),
            (":-800x700", (480.0, 640.0)),
            (":800.5x700", (480.0, 640.0)),
            (":1e3x700", (480.0, 640.0)),
            (":NaNxinf", (480.0, 640.0)),
            (":800x700x600", (480.0, 640.0)),
        ] {
            let url = format!("about:blank#small-1{size}");
            let asked = asked(&url).expect("a small window");
            assert_eq!(asked.label, "small-1", "{url}");
            assert_eq!(asked.size, expected, "{url}");
            assert!(asked.focus, "{url}");
        }
    }

    #[test]
    fn a_small_window_opens_without_focus_when_asked_to() {
        for (url, size) in [
            ("about:blank#small-1:unfocused", (480.0, 640.0)),
            ("about:blank#small-1:800x700:unfocused", (800.0, 700.0)),
        ] {
            let asked = asked(url).expect("a small window");
            assert!(!asked.focus, "{url}");
            assert_eq!(asked.size, size, "{url}");
            assert!(!config_of(asked, &WindowConfig::default()).focus, "{url}");
        }
    }

    #[test]
    fn a_small_window_looks_like_the_main_one() {
        let main = WindowConfig {
            label: MAIN_WINDOW.into(),
            title: "RIM".into(),
            decorations: false,
            hidden_title: true,
            create: false,
            ..Default::default()
        };
        let small = config_of(
            asked("about:blank#small-1:800x700").expect("a small window"),
            &main,
        );
        assert_eq!(small.label, "small-1");
        assert_eq!(small.title, "RIM");
        assert!(!small.decorations && small.hidden_title);
        assert!(small.focus);
        assert_eq!((small.width, small.height), (800.0, 700.0));
        assert_eq!(
            (small.min_width, small.min_height),
            (Some(360.0), Some(420.0))
        );
    }
}

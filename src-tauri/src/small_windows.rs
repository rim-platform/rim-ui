//! The main window, and the small windows its page opens beside it. A small window starts as an
//! empty page linked to the main one, which draws into it: both share one JavaScript context,
//! and the small window makes no command calls of its own but those that move it.

use tauri::utils::config::WindowConfig;
use tauri::webview::{NewWindowFeatures, NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::desktop_shell::MAIN_WINDOW;

/// What the label of every small window starts with; `capabilities/small-windows.json` names it.
const LABEL_PREFIX: &str = "small-";

/// The most digits a small window's number has.
const MAX_DIGITS: usize = 9;

const WIDTH: f64 = 480.0;
const HEIGHT: f64 = 640.0;
const MIN_WIDTH: f64 = 360.0;
const MIN_HEIGHT: f64 = 420.0;

/// The label of the small window the page asks for by opening `about:blank#small-<number>`, or
/// `None` for any other address.
fn label_from(url: &Url) -> Option<String> {
    if url.scheme() != "about" || url.path() != "blank" || url.query().is_some() {
        return None;
    }
    let label = url.fragment()?;
    let digits = label.strip_prefix(LABEL_PREFIX)?;
    let numbered = (1..=MAX_DIGITS).contains(&digits.len())
        && digits.bytes().all(|byte| byte.is_ascii_digit());
    numbered.then(|| label.to_string())
}

/// The configuration of the small window `label`: the main window's title bar and decorations,
/// at a small window's size.
fn config_of(label: String, main: &WindowConfig) -> WindowConfig {
    WindowConfig {
        label,
        url: WebviewUrl::External("about:blank".parse().expect("a valid address")),
        width: WIDTH,
        height: HEIGHT,
        min_width: Some(MIN_WIDTH),
        min_height: Some(MIN_HEIGHT),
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
    let Some(label) = label_from(url) else {
        log::warn!("refused a new window: its address names no small window");
        return NewWindowResponse::Deny;
    };
    if app.get_webview_window(&label).is_some() {
        log::warn!("refused a new window: {label} is already open");
        return NewWindowResponse::Deny;
    }
    let config = config_of(label, main);
    let built = WebviewWindowBuilder::from_config(app, &config).and_then(|builder| {
        builder
            .window_features(features)
            .inner_size(WIDTH, HEIGHT)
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

    fn label(url: &str) -> Option<String> {
        label_from(&url.parse().expect("url"))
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
    fn a_small_window_looks_like_the_main_one() {
        let main = WindowConfig {
            label: MAIN_WINDOW.into(),
            title: "RIM".into(),
            decorations: false,
            hidden_title: true,
            create: false,
            ..Default::default()
        };
        let small = config_of("small-1".into(), &main);
        assert_eq!(small.label, "small-1");
        assert_eq!(small.title, "RIM");
        assert!(!small.decorations && small.hidden_title);
        assert_eq!((small.width, small.height), (480.0, 640.0));
        assert_eq!(
            (small.min_width, small.min_height),
            (Some(360.0), Some(420.0))
        );
    }
}

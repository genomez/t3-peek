use crate::types::{
    DisplayMonitorInfo, FloatingOffset, MonitorSettings, PlacementMode, ScreenAnchor, TaskbarMetrics,
    TaskbarSide,
};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, Position, Size, WebviewWindow};

#[derive(Debug, Clone, Copy)]
pub struct OverlayDimensions {
    pub width: f64,
    pub height: f64,
    pub popover_open: bool,
}

impl Default for OverlayDimensions {
    fn default() -> Self {
        Self {
            width: 560.0,
            height: 46.0,
            popover_open: false,
        }
    }
}

pub struct OverlayLayoutState {
    dims: Mutex<OverlayDimensions>,
    last_bounds: Mutex<Option<(i32, i32, u32, u32)>>,
    drag: Mutex<Option<OverlayDrag>>,
}

impl Default for OverlayLayoutState {
    fn default() -> Self {
        Self {
            dims: Mutex::new(OverlayDimensions::default()),
            last_bounds: Mutex::new(None),
            drag: Mutex::new(None),
        }
    }
}

fn sorted_monitors(app: &AppHandle) -> (Vec<tauri::Monitor>, Option<String>) {
    let primary_name = app
        .primary_monitor()
        .ok()
        .flatten()
        .and_then(|m| m.name().cloned());

    let mut monitors = app.available_monitors().unwrap_or_default();
    if let Some(ref p_name) = primary_name {
        monitors.sort_by_key(|m| {
            let is_primary = m.name().map(|n| n == p_name).unwrap_or(false);
            if is_primary { 0 } else { 1 }
        });
    }
    (monitors, primary_name)
}

fn display_name(monitor: &tauri::Monitor, index: usize) -> String {
    monitor
        .name()
        .cloned()
        .unwrap_or_else(|| format!("Display {}", index + 1))
}

fn selected_display(
    monitors: &[tauri::Monitor],
    index: usize,
) -> Option<(usize, &tauri::Monitor)> {
    let index = if index < monitors.len() { index } else { 0 };
    monitors.get(index).map(|monitor| (index, monitor))
}

pub fn list_monitors(app: &AppHandle) -> Vec<DisplayMonitorInfo> {
    let (monitors, primary_name) = sorted_monitors(app);

    monitors
        .into_iter()
        .enumerate()
        .map(|(index, m)| {
            let name = display_name(&m, index);
            let is_primary = primary_name
                .as_deref()
                .map(|p| p == name)
                .unwrap_or(index == 0);
            DisplayMonitorInfo {
                index,
                name,
                width: m.size().width,
                height: m.size().height,
                x: m.position().x,
                y: m.position().y,
                scale_factor: m.scale_factor(),
                is_primary,
            }
        })
        .collect()
}

pub fn apply_overlay_window_flags(win: &WebviewWindow, settings: &MonitorSettings) {
    let _ = win.set_always_on_top(true);
    let _ = win.set_shadow(false);
    let _ = win.set_ignore_cursor_events(settings.click_through_locked);

    #[cfg(target_os = "macos")]
    let _ = win.set_visible_on_all_workspaces(true);

    #[cfg(windows)]
    configure_win32_overlay_styles(win, settings.click_through_locked);

    if settings.overlay_visible {
        let _ = win.show();
    } else {
        let _ = win.hide();
    }
}

pub fn measure_taskbar_metrics(app: &AppHandle, settings: &MonitorSettings) -> TaskbarMetrics {
    let (monitors, _) = sorted_monitors(app);
    let monitor = monitors
        .get(settings.monitor_index)
        .or_else(|| monitors.first());
    let scale = monitor.map(|m| m.scale_factor()).unwrap_or(1.0).max(0.5);
    let mon_w = monitor.map(|m| m.size().width as f64).unwrap_or(1920.0);

    #[cfg(windows)]
    if let Some(tb) = detect_windows_taskbar() {
        let tb_w_phys = (tb.right - tb.left).max(400) as f64;
        let tb_h_logical = ((tb.bottom - tb.top).max(36) as f64 / scale).round() as u32;
        let tray_left = tb
            .tray_left
            .unwrap_or(tb.right - (220.0 * scale).round() as i32);

        // Estimate safe free pocket without crowding centered Windows 11 app icons or left edge
        let pocket_phys = match settings.taskbar_side {
            TaskbarSide::LeftOfTray => {
                let icons_right = tb.left as f64 + tb_w_phys * 0.64;
                (tray_left as f64 - icons_right - (settings.taskbar_offset_x as f64 * scale)).max(180.0 * scale)
            }
            TaskbarSide::LeftEdge => (tb_w_phys * 0.24).max(180.0 * scale),
            TaskbarSide::CenterRight => {
                let mid_right = tb.left as f64 + tb_w_phys * 0.5 + (160.0 * scale);
                (tray_left as f64 - mid_right).max(180.0 * scale)
            }
        };

        let available_logical = (pocket_phys / scale).round().clamp(180.0, 560.0) as u32;
        return TaskbarMetrics {
            available_width: available_logical,
            taskbar_height: tb_h_logical.clamp(36, 72),
            detected: true,
        };
    }

    let logical_w = mon_w / scale;
    let fallback_avail = (logical_w * 0.22).round().clamp(200.0, 480.0) as u32;
    TaskbarMetrics {
        available_width: fallback_avail,
        taskbar_height: 44,
        detected: false,
    }
}

pub fn apply_overlay_layout(app: &AppHandle, settings: &MonitorSettings) {
    let Some(win) = app.get_webview_window("overlay") else {
        return;
    };
    let dims = app
        .try_state::<OverlayLayoutState>()
        .and_then(|state| {
            if let Ok(mut drag) = state.drag.lock() {
                *drag = None;
            }
            if let Ok(mut last_bounds) = state.last_bounds.lock() {
                *last_bounds = None;
            }
            state.dims.lock().ok().map(|dims| *dims)
        })
        .unwrap_or_default();

    apply_overlay_layout_with_dims(app, &win, settings, dims);
}

pub fn update_overlay_dimensions(
    app: &AppHandle,
    settings: &MonitorSettings,
    width: f64,
    height: f64,
    popover_open: bool,
) {
    let dims = OverlayDimensions {
        width: width.clamp(96.0, 1400.0),
        height: height.clamp(28.0, 760.0),
        popover_open,
    };
    if let Some(state) = app.try_state::<OverlayLayoutState>() {
        if let Ok(mut guard) = state.dims.lock() {
            *guard = dims;
        }
        if state.drag.lock().is_ok_and(|drag| drag.is_some()) {
            return;
        }
    }
    if let Some(win) = app.get_webview_window("overlay") {
        apply_overlay_layout_with_dims(app, &win, settings, dims);
    }
}

fn apply_overlay_layout_with_dims(
    app: &AppHandle,
    win: &WebviewWindow,
    settings: &MonitorSettings,
    dims: OverlayDimensions,
) {
    let (monitors, _) = sorted_monitors(app);
    let Some((index, monitor)) = selected_display(&monitors, settings.monitor_index) else {
        return;
    };

    let scale = monitor.scale_factor();
    let phys_w = (dims.width * scale).round() as u32;
    let phys_h = (dims.height * scale).round() as u32;

    let m_x = monitor.position().x;
    let m_y = monitor.position().y;
    let m_w = monitor.size().width as i32;
    let m_h = monitor.size().height as i32;
    let w_i = phys_w as i32;
    let h_i = phys_h as i32;
    let position = match settings.placement_mode {
        PlacementMode::Taskbar => {
            let (x, y) = compute_taskbar_position(
                m_x,
                m_y,
                m_w,
                m_h,
                w_i,
                h_i,
                scale,
                &settings.taskbar_side,
                settings.taskbar_offset_x,
                dims.popover_open,
            );
            PhysicalPosition::new(x, y)
        }
        PlacementMode::Floating => {
            let size = PhysicalSize::new(phys_w, phys_h);
            match &settings.floating_offset {
                Some(offset) if offset.monitor_name == display_name(monitor, index) => {
                    let anchor =
                        floating_anchor_position(&offset.anchor, settings.pill_shadow, monitor, size);
                    let moved = PhysicalPosition::new(
                        anchor.x.saturating_add((offset.x * scale).round() as i32),
                        anchor.y.saturating_add((offset.y * scale).round() as i32),
                    );
                    clamp_to_work_area(monitor, size, moved)
                }
                _ => {
                    floating_anchor_position(&settings.anchor, settings.pill_shadow, monitor, size)
                }
            }
        }
    };

    let next_bounds = (position.x, position.y, phys_w, phys_h);
    let bounds_changed = app
        .try_state::<OverlayLayoutState>()
        .and_then(|s| {
            s.last_bounds.lock().ok().map(|mut prev| {
                if *prev == Some(next_bounds) {
                    false
                } else {
                    *prev = Some(next_bounds);
                    true
                }
            })
        })
        .unwrap_or(true);

    if !bounds_changed {
        return;
    }

    #[cfg(windows)]
    {
        apply_win32_bounds_atomic(
            win,
            position.x,
            position.y,
            phys_w as i32,
            phys_h as i32,
            settings.placement_mode == PlacementMode::Taskbar,
        );
    }

    #[cfg(not(windows))]
    {
        let _ = win.set_size(Size::Physical(PhysicalSize::new(phys_w, phys_h)));
        let _ = win.set_position(Position::Physical(position));
    }
}

fn floating_anchor_position(
    anchor: &ScreenAnchor,
    pill_shadow: bool,
    monitor: &tauri::Monitor,
    size: PhysicalSize<u32>,
) -> PhysicalPosition<i32> {
    let scale = monitor.scale_factor();
    let shadow_pad = (if pill_shadow { 16.0 } else { 4.0 } * scale).round() as i32;
    let margin = ((14.0 * scale).round() as i32 - shadow_pad).max(0);
    let (x, y) = (monitor.position().x, monitor.position().y);
    let room_x = monitor.size().width as i32 - size.width as i32;
    let room_y = monitor.size().height as i32 - size.height as i32;
    let x = x + match anchor {
        ScreenAnchor::TopLeft | ScreenAnchor::MiddleLeft | ScreenAnchor::BottomLeft => margin,
        ScreenAnchor::TopCenter | ScreenAnchor::BottomCenter => room_x / 2,
        ScreenAnchor::TopRight | ScreenAnchor::MiddleRight | ScreenAnchor::BottomRight => {
            room_x - margin
        }
    };
    let y = y + match anchor {
        ScreenAnchor::TopLeft | ScreenAnchor::TopCenter | ScreenAnchor::TopRight => {
            if cfg!(target_os = "macos") {
                ((34.0 * scale).round() as i32 - shadow_pad).max(0)
            } else {
                margin
            }
        }
        ScreenAnchor::MiddleLeft | ScreenAnchor::MiddleRight => room_y / 2,
        ScreenAnchor::BottomLeft | ScreenAnchor::BottomCenter | ScreenAnchor::BottomRight => {
            room_y - ((58.0 * scale).round() as i32 - shadow_pad).max(4)
        }
    };
    PhysicalPosition::new(x, y)
}

fn clamp_to_work_area(
    monitor: &tauri::Monitor,
    size: PhysicalSize<u32>,
    position: PhysicalPosition<i32>,
) -> PhysicalPosition<i32> {
    let area = monitor.work_area();
    PhysicalPosition::new(
        clamp_window_axis(position.x, area.position.x, area.size.width, size.width),
        clamp_window_axis(position.y, area.position.y, area.size.height, size.height),
    )
}

fn clamp_window_axis(position: i32, origin: i32, available: u32, size: u32) -> i32 {
    let end = origin.saturating_add(available.saturating_sub(size) as i32);
    position.clamp(origin, end)
}

fn drag_anchor(
    position: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
    area_origin: PhysicalPosition<i32>,
    area_size: PhysicalSize<u32>,
) -> ScreenAnchor {
    let x = f64::from(position.x) - f64::from(area_origin.x) + f64::from(size.width) / 2.0;
    let y = f64::from(position.y) - f64::from(area_origin.y) + f64::from(size.height) / 2.0;
    let bottom = y >= f64::from(area_size.height) / 2.0;
    let third = f64::from(area_size.width) / 3.0;
    match (bottom, x < third, x >= 2.0 * third) {
        (false, true, _) => ScreenAnchor::TopLeft,
        (false, _, true) => ScreenAnchor::TopRight,
        (false, _, _) => ScreenAnchor::TopCenter,
        (true, true, _) => ScreenAnchor::BottomLeft,
        (true, _, true) => ScreenAnchor::BottomRight,
        (true, _, _) => ScreenAnchor::BottomCenter,
    }
}

struct OverlayDrag {
    pointer_origin: PhysicalPosition<f64>,
    window_origin: PhysicalPosition<i32>,
    cursor_to_window_scale: f64,
}

impl OverlayDrag {
    fn pointer_delta(&self, pointer: PhysicalPosition<f64>) -> (f64, f64) {
        (
            (pointer.x - self.pointer_origin.x) * self.cursor_to_window_scale,
            (pointer.y - self.pointer_origin.y) * self.cursor_to_window_scale,
        )
    }
}

#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DragAction {
    Start,
    Move,
    Finish,
    Cancel,
}

pub fn drag_floating_overlay(
    app: &AppHandle,
    win: &WebviewWindow,
    settings: &MonitorSettings,
    action: DragAction,
) -> Result<Option<FloatingOffset>, String> {
    let state = app.state::<OverlayLayoutState>();
    let mut drag = state.drag.lock().map_err(|err| err.to_string())?;
    if matches!(action, DragAction::Cancel)
        || settings.click_through_locked
        || !settings.overlay_visible
        || settings.placement_mode != PlacementMode::Floating
    {
        let was_dragging = drag.take().is_some();
        drop(drag);
        if was_dragging {
            apply_overlay_layout(app, settings);
        }
        return Ok(None);
    }
    if matches!(action, DragAction::Start) {
        if state.dims.lock().map_err(|err| err.to_string())?.popover_open {
            return Ok(None);
        }
        // On macOS Tao reports cursor positions at the primary display's scale.
        #[cfg(target_os = "macos")]
        let cursor_to_window_scale = app
            .primary_monitor()
            .ok()
            .flatten()
            .zip(win.scale_factor().ok())
            .map_or(1.0, |(primary, window_scale)| {
                window_scale / primary.scale_factor()
            });
        #[cfg(not(target_os = "macos"))]
        let cursor_to_window_scale = 1.0;
        *drag = Some(OverlayDrag {
            pointer_origin: win.cursor_position().map_err(|err| err.to_string())?,
            window_origin: win.outer_position().map_err(|err| err.to_string())?,
            cursor_to_window_scale,
        });
        return Ok(None);
    }
    let Some(start) = drag.as_ref() else {
        return Ok(None);
    };
    let (monitors, _) = sorted_monitors(app);
    let (index, monitor) = selected_display(&monitors, settings.monitor_index)
        .ok_or("No display is available for the HUD.")?;
    let size = win.outer_size().map_err(|err| err.to_string())?;
    let pointer = win.cursor_position().map_err(|err| err.to_string())?;
    let (dx, dy) = start.pointer_delta(pointer);
    let scale = monitor.scale_factor();
    let moved = dx.abs().max(dy.abs()) >= 3.0 * scale;
    let desired = PhysicalPosition::new(
        start.window_origin.x.saturating_add(dx.round() as i32),
        start.window_origin.y.saturating_add(dy.round() as i32),
    );
    let position = clamp_to_work_area(monitor, size, desired);
    if matches!(action, DragAction::Move) {
        let position = if moved { position } else { start.window_origin };
        win.set_position(position).map_err(|err| err.to_string())?;
        if let Ok(mut last_bounds) = state.last_bounds.lock() {
            *last_bounds = None;
        }
        return Ok(None);
    }

    let moved = moved && position != clamp_to_work_area(monitor, size, start.window_origin);
    *drag = None;
    drop(drag);
    if !moved {
        apply_overlay_layout(app, settings);
        return Ok(None);
    }
    let area = monitor.work_area();
    let anchor = drag_anchor(position, size, area.position, area.size);
    let origin = floating_anchor_position(&anchor, settings.pill_shadow, monitor, size);
    Ok(Some(FloatingOffset {
        monitor_name: display_name(monitor, index),
        anchor,
        x: (f64::from(position.x) - f64::from(origin.x)) / scale,
        y: (f64::from(position.y) - f64::from(origin.y)) / scale,
    }))
}

#[cfg(test)]
mod tests {
    use super::{
        clamp_window_axis, drag_anchor, OverlayDrag, PhysicalPosition, PhysicalSize, ScreenAnchor,
    };

    #[test]
    fn pointer_delta_uses_the_window_scale() {
        let mut drag = OverlayDrag {
            pointer_origin: PhysicalPosition::new(600.0, -200.0),
            window_origin: PhysicalPosition::new(300, -100),
            cursor_to_window_scale: 0.5,
        };
        assert_eq!(
            drag.pointer_delta(PhysicalPosition::new(720.0, -260.0)),
            (60.0, -30.0)
        );

        drag.cursor_to_window_scale = 2.0;
        assert_eq!(
            drag.pointer_delta(PhysicalPosition::new(630.0, -215.0)),
            (60.0, -30.0)
        );
    }

    #[test]
    fn custom_hud_position_stays_in_the_work_area() {
        assert_eq!(clamp_window_axis(-1400, -1280, 1280, 200), -1280);
        assert_eq!(clamp_window_axis(-700, -1280, 1280, 200), -700);
        assert_eq!(clamp_window_axis(120, -1280, 1280, 200), -200);
        assert_eq!(clamp_window_axis(500, 40, 100, 200), 40);
    }

    #[test]
    fn custom_hud_uses_the_nearest_edge_when_resizing() {
        let origin = PhysicalPosition::new(-1200, 40);
        let area = PhysicalSize::new(1200, 900);
        let hud = PhysicalSize::new(200, 40);

        assert_eq!(
            drag_anchor(PhysicalPosition::new(-1190, 50), hud, origin, area),
            ScreenAnchor::TopLeft
        );
        assert_eq!(
            drag_anchor(PhysicalPosition::new(-700, 50), hud, origin, area),
            ScreenAnchor::TopCenter
        );
        assert_eq!(
            drag_anchor(PhysicalPosition::new(-220, 850), hud, origin, area),
            ScreenAnchor::BottomRight
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn compute_taskbar_position(
    m_x: i32,
    m_y: i32,
    m_w: i32,
    m_h: i32,
    w_i: i32,
    h_i: i32,
    scale: f64,
    side: &TaskbarSide,
    offset_x: i32,
    popover_open: bool,
) -> (i32, i32) {
    let scaled_offset = (offset_x as f64 * scale).round() as i32;

    #[cfg(windows)]
    if let Some(tb) = detect_windows_taskbar() {
        let tb_h = (tb.bottom - tb.top).max(36);
        let pill_h = (36.0 * scale).round() as i32;
        let pill_top = tb.top + (tb_h - pill_h) / 2;
        let y = if popover_open {
            // Keep bottom of window aligned with the pill's bottom inside the taskbar so popover expands UP
            (pill_top + pill_h) - h_i
        } else {
            tb.top + (tb_h - h_i) / 2
        };

        let x = match side {
            TaskbarSide::LeftOfTray => {
                let tray_left = tb.tray_left.unwrap_or(tb.right - (220.0 * scale) as i32);
                (tray_left - w_i - scaled_offset)
                    .min(tb.right - w_i - 8)
                    .max(tb.left + 8)
            }
            TaskbarSide::LeftEdge => {
                (tb.left + (12.0 * scale).round() as i32 + scaled_offset)
                    .min(tb.right - w_i - 8)
                    .max(tb.left + 8)
            }
            TaskbarSide::CenterRight => {
                let mid = tb.left + (tb.right - tb.left) / 2;
                (mid + (160.0 * scale).round() as i32 + scaled_offset)
                    .min(tb.right - w_i - 12)
                    .max(tb.left + 8)
            }
        };
        return (x, y);
    }

    // Fallback (macOS / non-Windows or when taskbar rect is unavailable):
    // macOS sits cleanly at top-right right below the menu bar; others sit at bottom-right.
    let margin = (14.0 * scale).round() as i32;
    if cfg!(target_os = "macos") {
        let x = match side {
            TaskbarSide::LeftEdge => m_x + margin + scaled_offset,
            TaskbarSide::CenterRight => m_x + (m_w - w_i) / 2 + scaled_offset,
            TaskbarSide::LeftOfTray => m_x + m_w - w_i - margin - scaled_offset,
        };
        let y = m_y + (32.0 * scale).round() as i32;
        (x, y)
    } else {
        let x = match side {
            TaskbarSide::LeftEdge => m_x + margin + scaled_offset,
            TaskbarSide::CenterRight => m_x + (m_w - w_i) / 2 + scaled_offset,
            TaskbarSide::LeftOfTray => m_x + m_w - w_i - (200.0 * scale).round() as i32 - scaled_offset,
        };
        let y = if popover_open {
            m_y + m_h - h_i - (6.0 * scale).round() as i32
        } else {
            m_y + m_h - h_i - (6.0 * scale).round() as i32
        };
        (x, y)
    }
}

#[cfg(windows)]
struct WindowsTaskbarRect {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
    tray_left: Option<i32>,
}

#[cfg(windows)]
fn detect_windows_taskbar() -> Option<WindowsTaskbarRect> {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::UI::WindowsAndMessaging::{FindWindowExW, FindWindowW, GetWindowRect};

    let shell_name: Vec<u16> = "Shell_TrayWnd\0".encode_utf16().collect();
    let tray_name: Vec<u16> = "TrayNotifyWnd\0".encode_utf16().collect();

    unsafe {
        let shell = FindWindowW(PCWSTR(shell_name.as_ptr()), PCWSTR::null()).ok()?;
        let mut rect = RECT::default();
        GetWindowRect(shell, &mut rect).ok()?;

        let tray_left = FindWindowExW(
            shell,
            HWND::default(),
            PCWSTR(tray_name.as_ptr()),
            PCWSTR::null(),
        )
        .ok()
        .and_then(|tray_hwnd| {
            let mut tray_rect = RECT::default();
            GetWindowRect(tray_hwnd, &mut tray_rect)
                .ok()
                .map(|_| tray_rect.left)
        });

        Some(WindowsTaskbarRect {
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
            tray_left,
        })
    }
}

#[cfg(windows)]
const OVERLAY_SUBCLASS_ID: usize = 0x5433_504B;

#[cfg(windows)]
unsafe extern "system" fn overlay_borderless_subclass_proc(
    hwnd: windows::Win32::Foundation::HWND,
    msg: u32,
    wparam: windows::Win32::Foundation::WPARAM,
    lparam: windows::Win32::Foundation::LPARAM,
    _uid_subclass: usize,
    _dw_ref_data: usize,
) -> windows::Win32::Foundation::LRESULT {
    use windows::Win32::Foundation::LRESULT;
    use windows::Win32::UI::Shell::DefSubclassProc;
    use windows::Win32::UI::WindowsAndMessaging::{WM_NCACTIVATE, WM_NCCALCSIZE, WM_NCPAINT};

    match msg {
        WM_NCCALCSIZE => LRESULT(0),
        WM_NCPAINT => LRESULT(0),
        // Returning 1 without DefWindowProc prevents Windows from painting a white caption bar on Alt+Tab
        WM_NCACTIVATE => LRESULT(1),
        _ => DefSubclassProc(hwnd, msg, wparam, lparam),
    }
}

#[cfg(windows)]
fn configure_win32_overlay_styles(win: &WebviewWindow, no_activate: bool) {
    use std::ffi::c_void;
    use std::mem::size_of;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE,
        DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND,
    };
    use windows::Win32::UI::Shell::SetWindowSubclass;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, GWL_STYLE,
        SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WS_BORDER,
        WS_CAPTION, WS_CLIPSIBLINGS, WS_EX_APPWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
        WS_MAXIMIZEBOX, WS_MINIMIZEBOX, WS_POPUP, WS_SYSMENU, WS_THICKFRAME,
    };

    if let Ok(raw_hwnd) = win.hwnd() {
        let hwnd = HWND(raw_hwnd.0);
        unsafe {
            // Install idempotent subclass to swallow WM_NCACTIVATE / WM_NCPAINT / WM_NCCALCSIZE
            let _ = SetWindowSubclass(
                hwnd,
                Some(overlay_borderless_subclass_proc),
                OVERLAY_SUBCLASS_ID,
                0,
            );

            // Strip any caption/border/frame bits so Windows has zero non-client area
            let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
            let frame_bits = (WS_CAPTION.0
                | WS_THICKFRAME.0
                | WS_BORDER.0
                | WS_SYSMENU.0
                | WS_MINIMIZEBOX.0
                | WS_MAXIMIZEBOX.0) as isize;
            let next_win_style = (style & !frame_bits) | ((WS_POPUP.0 | WS_CLIPSIBLINGS.0) as isize);
            if next_win_style != style {
                SetWindowLongPtrW(hwnd, GWL_STYLE, next_win_style);
            }

            let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let mut next_style =
                (ex_style | WS_EX_TOOLWINDOW.0 as isize) & !(WS_EX_APPWINDOW.0 as isize);
            if no_activate {
                next_style |= WS_EX_NOACTIVATE.0 as isize;
            } else {
                next_style &= !(WS_EX_NOACTIVATE.0 as isize);
            }
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, next_style);

            let _ = SetWindowPos(
                hwnd,
                HWND::default(),
                0,
                0,
                0,
                0,
                SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
            );

            // Disable Win11 automatic corner rounding and border outline on the transparent window
            let corner = DWMWCP_DONOTROUND.0 as u32;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &corner as *const u32 as *const c_void,
                size_of::<u32>() as u32,
            );
            let no_border = DWMWA_COLOR_NONE;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_BORDER_COLOR,
                &no_border as *const u32 as *const c_void,
                size_of::<u32>() as u32,
            );
        }
    }
}

#[cfg(windows)]
fn apply_win32_bounds_atomic(
    win: &WebviewWindow,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    reassert_topmost: bool,
) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOZORDER,
    };

    if let Ok(raw_hwnd) = win.hwnd() {
        let hwnd = HWND(raw_hwnd.0);
        let (insert_after, flags) = if reassert_topmost {
            (HWND_TOPMOST, SWP_NOACTIVATE)
        } else {
            (HWND::default(), SWP_NOACTIVATE | SWP_NOZORDER)
        };
        unsafe {
            let _ = SetWindowPos(hwnd, insert_after, x, y, width, height, flags);
        }
        return;
    }

    let _ = win.set_size(Size::Physical(PhysicalSize::new(width.max(1) as u32, height.max(1) as u32)));
    let _ = win.set_position(Position::Physical(PhysicalPosition::new(x, y)));
}

#[cfg(windows)]
pub fn reassert_win32_topmost(win: &WebviewWindow) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    };

    if let Ok(raw_hwnd) = win.hwnd() {
        let hwnd = HWND(raw_hwnd.0);
        unsafe {
            let _ = SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
        }
    }
}

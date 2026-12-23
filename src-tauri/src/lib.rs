mod google;
mod sync;
mod windows;

use tauri_plugin_window_state::{Builder, StateFlags};

pub fn run() {
    let remembered = StateFlags::POSITION | StateFlags::SIZE | StateFlags::MAXIMIZED;
    tauri::Builder::default()
        .plugin(Builder::new().with_state_flags(remembered).build())
        .plugin(sync::prepare())
        .invoke_handler(tauri::generate_handler![
            sync::sync_linked,
            sync::sync_login,
            sync::sync_refusal,
            sync::sync_confirm,
            sync::sync_cancel,
            sync::sync_unlink,
            sync::sync_list,
            sync::sync_read,
            sync::sync_write,
        ])
        .run(tauri::generate_context!())
        .expect("소나무 스도쿠 창을 열지 못했습니다");
}

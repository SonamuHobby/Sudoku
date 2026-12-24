mod google;
mod sync;
mod update;
mod windows;

use tauri_plugin_window_state::{Builder, StateFlags};

/// 다음에 켤 때 되살릴 창의 모습
const REMEMBERED: StateFlags = StateFlags::POSITION
    .union(StateFlags::SIZE)
    .union(StateFlags::MAXIMIZED);

pub fn run() {
    tauri::Builder::default()
        .plugin(Builder::new().with_state_flags(REMEMBERED).build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(sync::prepare())
        .manage(update::Updates::default())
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
            update::update_version,
            update::update_check,
            update::update_download,
            update::update_install,
        ])
        .run(tauri::generate_context!())
        .expect("소나무 스도쿠 창을 열지 못했습니다");
}

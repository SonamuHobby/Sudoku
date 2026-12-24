//! 새 버전을 확인해 내려받아 두었다가 설치한다. 언제 할지는 화면이 정한다(src/state/createUpdate.ts).
//!
//! 설치 프로그램을 띄우는 순간 앱은 바로 끝난다. 창 닫기 처리를 거치지 않으므로
//! 화면은 풀던 판과 계정을 먼저 저장하고, 여기서는 창 위치를 저장한 뒤에 띄운다.

use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::utils::platform::bundle_type;
use tauri::{AppHandle, Runtime, State};
use tauri_plugin_updater::{Error, Update, UpdaterBuilder, UpdaterExt};
use tauri_plugin_window_state::AppHandleExt;
use tokio::sync::Mutex as AsyncMutex;

use crate::REMEMBERED;
use crate::google::{FAILED, Failure, OFFLINE};

/// 게임을 하나 더 켜 두었다. 설치 프로그램은 남은 창을 묻지 않고 닫는다.
const BUSY: Failure = "busy";

struct Ready {
    update: Update,
    file: Vec<u8>,
}

#[derive(Default)]
pub struct Updates {
    found: Mutex<Option<Update>>,
    /// 내려받아 서명까지 확인한 설치 파일
    ready: AsyncMutex<Option<Ready>>,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Found {
    version: String,
    /// 언어별로 적은 달라진 점. 화면이 풀어서 고른다.
    notes: String,
}

#[tauri::command]
pub fn update_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

/// 더 새로운 버전이 있으면 그 버전. 설치하지 않고 켠 개발용 실행 파일은 확인하지 않는다.
#[tauri::command]
pub async fn update_check(
    app: AppHandle,
    updates: State<'_, Updates>,
) -> Result<Option<Found>, Failure> {
    if bundle_type().is_none() {
        return Ok(None);
    }
    check(&app, &updates).await
}

/// 찾은 버전을 내려받는다. 이미 받아 둔 버전이면 다시 받지 않는다.
#[tauri::command]
pub async fn update_download(updates: State<'_, Updates>) -> Result<(), Failure> {
    download(&updates).await
}

/// 받아 둔 버전을 설치한다. 설치를 시작하면 앱이 끝나므로 실패했을 때만 돌아온다.
/// restart면 진행 창을 보여 주고 다시 켜고, 아니면 아무것도 보이지 않고 켜지도 않는다.
#[tauri::command]
pub async fn update_install(
    app: AppHandle,
    restart: bool,
    updates: State<'_, Updates>,
) -> Result<(), Failure> {
    let ready = updates.ready.lock().await;
    let ready = ready.as_ref().ok_or(FAILED)?;
    if !process::alone() {
        return Err(BUSY);
    }
    let mut builder = builder(&app).restart_after_install(restart);
    if !restart {
        builder = builder.installer_arg("/S");
    }
    // 설치하는 방식은 확인할 때 정해지므로, 받아 둔 정보로 다시 만든다.
    let update = builder
        .build()
        .and_then(|updater| updater.restore_update(ready.update.raw_json.clone()))
        .map_err(|_| FAILED)?
        .ok_or(FAILED)?;
    save_window(&app).await;
    update.install(&ready.file).map_err(|_| FAILED)
}

fn builder<R: Runtime>(app: &AppHandle<R>) -> UpdaterBuilder {
    app.updater_builder().configure_client(|client| {
        client
            .connect_timeout(Duration::from_secs(10))
            .read_timeout(Duration::from_secs(30))
    })
}

async fn check<R: Runtime>(
    app: &AppHandle<R>,
    updates: &Updates,
) -> Result<Option<Found>, Failure> {
    let update = async { builder(app).build()?.check().await }
        .await
        .map_err(|error| match error {
            // 로그인 화면을 내미는 와이파이처럼 엉뚱한 답이 온 것은 끊긴 것과 나눈다.
            Error::Reqwest(error) if !error.is_decode() => OFFLINE,
            _ => FAILED,
        })?;
    let found = update.as_ref().map(|update| Found {
        version: update.version.clone(),
        notes: update.body.clone().unwrap_or_default(),
    });
    *updates.found.lock().unwrap() = update;
    Ok(found)
}

async fn download(updates: &Updates) -> Result<(), Failure> {
    // 화면을 다시 열어 겹쳐 불러도 하나씩 받는다.
    let mut ready = updates.ready.lock().await;
    let update = updates.found.lock().unwrap().clone().ok_or(FAILED)?;
    if ready
        .as_ref()
        .is_some_and(|ready| ready.update.version == update.version)
    {
        return Ok(());
    }
    let file = update
        .download(|_, _| (), || ())
        .await
        .map_err(|error| match error {
            Error::Reqwest(_) => OFFLINE,
            _ => FAILED,
        })?;
    *ready = Some(Ready { update, file });
    Ok(())
}

/// 창을 다루는 스레드에서 저장한다. 다른 스레드에서 하면 창을 옮기는 처리와 서로 기다릴 수 있다.
async fn save_window(app: &AppHandle) {
    let (done, saved) = tokio::sync::oneshot::channel();
    let handle = app.clone();
    let asked = app.run_on_main_thread(move || {
        let _ = handle.save_window_state(REMEMBERED);
        let _ = done.send(());
    });
    if asked.is_ok() {
        let _ = saved.await;
    }
}

mod process {
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW,
        TH32CS_SNAPPROCESS,
    };
    use windows_sys::Win32::System::Threading::{
        GetCurrentProcess, GetCurrentProcessId, OpenProcess, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
    };

    /// 같은 실행 파일로 켠 다른 프로세스가 없으면 true. 알아보지 못했으면 있는 것으로 본다.
    pub fn alone() -> bool {
        // SAFETY: 언제나 쓸 수 있는 자기 프로세스의 핸들이라 닫지 않는다.
        let Some(mine) = path_of(unsafe { GetCurrentProcess() }) else {
            return false;
        };
        others().is_some_and(|ids| {
            !ids.into_iter().any(|id| {
                // SAFETY: 열린 핸들은 아래에서 한 번만 닫는다.
                let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, id) };
                // 열 수 없는 것은 시스템이나 다른 사용자의 것이다. 사용자마다 따로 설치하므로 이 게임이 아니다.
                if handle.is_null() {
                    return false;
                }
                let path = path_of(handle);
                // SAFETY: 위에서 연 핸들이다.
                unsafe { CloseHandle(handle) };
                path.is_some_and(|path| path.eq_ignore_ascii_case(&mine))
            })
        })
    }

    /// 자기를 뺀 모든 프로세스
    fn others() -> Option<Vec<u32>> {
        // SAFETY: 크기를 적은 구조체에만 쓰게 하고, 핸들은 다 읽은 뒤 한 번 닫는다.
        unsafe {
            let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snapshot == INVALID_HANDLE_VALUE {
                return None;
            }
            let mut entry = PROCESSENTRY32W {
                dwSize: size_of::<PROCESSENTRY32W>() as u32,
                ..Default::default()
            };
            let me = GetCurrentProcessId();
            let mut ids = Vec::new();
            let mut more = Process32FirstW(snapshot, &mut entry);
            while more != 0 {
                if entry.th32ProcessID != me {
                    ids.push(entry.th32ProcessID);
                }
                more = Process32NextW(snapshot, &mut entry);
            }
            CloseHandle(snapshot);
            Some(ids)
        }
    }

    fn path_of(process: HANDLE) -> Option<String> {
        let mut path = [0u16; 1024];
        let mut length = path.len() as u32;
        // SAFETY: 버퍼의 길이를 함께 넘기고, 성공했을 때만 적힌 만큼 읽는다.
        let done = unsafe {
            QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, path.as_mut_ptr(), &mut length)
        };
        (done != 0).then(|| String::from_utf16_lossy(&path[..length as usize]))
    }
}

#[cfg(test)]
#[path = "update_tests.rs"]
mod tests;

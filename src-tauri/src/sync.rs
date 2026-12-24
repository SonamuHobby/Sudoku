//! 구글 드라이브의 이 앱 전용 공간에 기록 파일을 두고 다른 PC와 주고받는다.
//!
//! PC마다 자기 파일 하나에만 쓰므로 두 PC가 같은 파일을 동시에 고치는 일이 없다.
//! 토큰은 화면에 넘기지 않는다. 화면은 목록에 나온 기록만 읽고, 이 PC의 파일에만 쓸 수 있다.

use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::plugin::{self, TauriPlugin};
use tauri::{AppHandle, Manager, Runtime, State, WebviewWindow};
use tokio::sync::Notify;

use crate::google::{self, DriveFile, FAILED, Failure, Google, SIGNED_OUT, Session};
use crate::windows;

const PREFIX: &str = "sonamu-sudoku-";
const NOT_LINKED: Failure = "notLinked";
/// 구글에 등록한 앱 정보를 넣지 않고 만들었다.
const UNREGISTERED: Failure = "unregistered";

#[derive(Default, Serialize, Deserialize)]
struct Config {
    /// 이 PC의 파일 이름에 쓴다. 로그아웃했다 다시 로그인해도 같은 파일을 쓴다.
    device: String,
    /// 로그인한 구글 계정. 토큰은 여기에 두지 않는다.
    #[serde(default)]
    account: Option<String>,
}

/// 마지막으로 본 목록
struct Listed {
    ids: HashSet<String>,
    mine: Option<String>,
}

#[derive(Default)]
struct Inner {
    config: Config,
    session: Option<Arc<Session>>,
    /// 로그인했지만 아직 이 PC의 계정으로 정하지 않은 것. 읽기만 하고 쓰지 않는다.
    candidate: Option<Arc<Session>>,
    listed: Option<Listed>,
}

pub struct Sync {
    google: Option<Google>,
    inner: Mutex<Inner>,
    stop: Notify,
}

#[derive(Serialize)]
pub struct LinkInfo {
    account: String,
}

#[derive(Serialize)]
pub struct Entry {
    id: String,
    stamp: String,
    mine: bool,
}

impl Inner {
    fn file(&self) -> String {
        format!("{PREFIX}{}.json.gz", self.config.device)
    }
    fn secret(&self) -> String {
        format!("com.sonamuhobby.sudoku/google/{}", self.config.device)
    }
    fn linked(&self) -> Result<Arc<Session>, Failure> {
        match &self.config.account {
            Some(_) => self.session.clone().ok_or(SIGNED_OUT),
            None => Err(NOT_LINKED),
        }
    }
    fn reading(&self) -> Result<Arc<Session>, Failure> {
        self.candidate.clone().map_or_else(|| self.linked(), Ok)
    }
}

impl Sync {
    fn load<R: Runtime>(app: &AppHandle<R>) -> Self {
        let read = || serde_json::from_slice(&fs::read(config_path(app)?).ok()?).ok();
        let mut config: Config = read().unwrap_or_default();
        if !is_device(&config.device) {
            let mut id = [0; 8];
            // 실패하면 0이 이어진 번호가 되고, 그 번호는 아래에서 쓰지 않는다.
            let _ = getrandom::fill(&mut id);
            config = Config {
                device: format!("{:016x}", u64::from_be_bytes(id)),
                account: None,
            };
        }
        let mut inner = Inner {
            config,
            ..Default::default()
        };
        if let Some(account) = &inner.config.account {
            let token = windows::load(&inner.secret());
            inner.session = token.map(|token| Arc::new(Session::saved(account.clone(), token)));
        }
        let google = Google::new().filter(|_| inner.config.device != "0000000000000000");
        Self {
            google,
            inner: Mutex::new(inner),
            stop: Notify::new(),
        }
    }

    fn with<T>(&self, work: impl FnOnce(&mut Inner) -> T) -> T {
        work(
            &mut self
                .inner
                .lock()
                .unwrap_or_else(|broken| broken.into_inner()),
        )
    }

    fn google(&self) -> Result<&Google, Failure> {
        self.google.as_ref().ok_or(UNREGISTERED)
    }
}

/// 창보다 먼저 준비한다. 앱의 setup은 창을 만든 뒤에 불려서 화면의 첫 요청이 앞설 수 있다.
pub fn prepare<R: Runtime>() -> TauriPlugin<R> {
    plugin::Builder::new("sync-state")
        .setup(|app, _| {
            app.manage(Sync::load(app));
            Ok(())
        })
        .build()
}

fn is_device(id: &str) -> bool {
    id.len() == 16 && id.bytes().all(|b| b.is_ascii_hexdigit())
}

/// 기록(WebView 데이터)과 같은 곳에 둔다. 기록을 따로 쓰는 프로필은 로그인도 따로다.
fn config_path<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    let folder = match std::env::var_os("WEBVIEW2_USER_DATA_FOLDER") {
        Some(folder) => PathBuf::from(folder),
        None => app.path().app_local_data_dir().ok()?,
    };
    Some(folder.join("sync.json"))
}

fn save_config(app: &AppHandle, config: &Config) -> Result<(), Failure> {
    let path = config_path(app).ok_or(FAILED)?;
    let text = serde_json::to_vec(config).map_err(|_| FAILED)?;
    fs::create_dir_all(path.parent().ok_or(FAILED)?).map_err(|_| FAILED)?;
    // 다 쓴 다음에 이름을 바꾼다. 도중에 꺼져도 반만 쓴 파일이 남지 않는다.
    let temporary = path.with_extension("tmp");
    fs::write(&temporary, text).map_err(|_| FAILED)?;
    fs::rename(temporary, path).map_err(|_| FAILED)
}

/* ---------- 잇고 끊기 ---------- */

#[tauri::command]
pub fn sync_linked(sync: State<Sync>) -> Option<LinkInfo> {
    sync.with(|inner| {
        inner
            .config
            .account
            .clone()
            .map(|account| LinkInfo { account })
    })
}

/// 브라우저를 열고 로그인하기를 기다린다. 거절하거나 그만두면 null
#[tauri::command]
pub async fn sync_login(
    window: WebviewWindow,
    sync: State<'_, Sync>,
    pages: google::Texts,
) -> Result<Option<LinkInfo>, Failure> {
    let google = sync.google()?;
    google::take_refusal();
    let session = tokio::select! {
        session = google.login(windows::open_browser, &pages) => session?,
        () = sync.stop.notified() => None,
    };
    let _ = window.set_focus();
    Ok(session.map(|session| {
        let account = session.account.clone();
        sync.with(|inner| {
            inner.candidate = Some(Arc::new(session));
            inner.listed = None;
        });
        LinkInfo { account }
    }))
}

/// 로그인하지 못했을 때 화면에 함께 보여 줄 구글의 답
#[tauri::command]
pub fn sync_refusal() -> String {
    google::take_refusal()
}

#[tauri::command]
pub fn sync_confirm(app: AppHandle, sync: State<Sync>) -> Result<(), Failure> {
    sync.with(|inner| {
        let session = inner.candidate.clone().ok_or(NOT_LINKED)?;
        if !windows::save(&inner.secret(), &session.refresh) {
            return Err(FAILED);
        }
        let before = inner.config.account.replace(session.account.clone());
        if let Err(error) = save_config(&app, &inner.config) {
            inner.config.account = before;
            return Err(error);
        }
        inner.session = inner.candidate.take();
        Ok(())
    })
}

/// 로그인을 기다리는 중이면 그만 기다리고, 고른 계정은 잊는다.
#[tauri::command]
pub fn sync_cancel(sync: State<Sync>) {
    sync.stop.notify_waiters();
    sync.with(|inner| {
        inner.candidate = None;
        inner.listed = None;
    });
}

/// 이 PC에서만 로그아웃한다. 구글에서 허용을 거두면 다른 PC의 로그인까지 풀린다.
/// 올려 둔 파일도 지우지 않는다. 다른 PC가 아직 읽지 않았을 수 있다.
#[tauri::command]
pub fn sync_unlink(app: AppHandle, sync: State<Sync>) -> Result<(), Failure> {
    sync.with(|inner| {
        let before = inner.config.account.take();
        save_config(&app, &inner.config).inspect_err(|_| inner.config.account = before)?;
        windows::remove(&inner.secret());
        inner.session = None;
        inner.listed = None;
        Ok(())
    })
}

/* ---------- 파일 ---------- */

#[tauri::command]
pub async fn sync_list(sync: State<'_, Sync>) -> Result<Vec<Entry>, Failure> {
    let (session, own) = sync.with(|inner| Ok::<_, Failure>((inner.reading()?, inner.file())))?;
    let mut files = session.list(sync.google()?).await?;
    files.retain(|file| file.name.starts_with(PREFIX));
    let entries: Vec<Entry> = files.iter().map(|file| entry_of(file, &own)).collect();
    let mine = entries
        .iter()
        .find(|entry| entry.mine)
        .map(|entry| entry.id.clone());
    let ids = files.into_iter().map(|file| file.id).collect();
    sync.with(|inner| {
        // 기다리는 사이에 계정이 바뀌었으면 옛 목록이다.
        if inner.reading().is_ok_and(|now| Arc::ptr_eq(&now, &session)) {
            inner.listed = Some(Listed { ids, mine });
        }
    });
    Ok(entries)
}

fn entry_of(file: &DriveFile, own: &str) -> Entry {
    Entry {
        id: file.id.clone(),
        stamp: file.stamp(),
        mine: file.name == own,
    }
}

#[tauri::command]
pub async fn sync_read(id: String, sync: State<'_, Sync>) -> Result<Response, Failure> {
    let session = sync.with(|inner| {
        let known = inner
            .listed
            .as_ref()
            .is_some_and(|listed| listed.ids.contains(&id));
        if known { inner.reading() } else { Err(FAILED) }
    })?;
    session.read(sync.google()?, &id).await.map(Response::new)
}

/// 이 PC의 파일을 통째로 바꾼다. 목록을 보기 전에는 있던 파일을 모르므로 쓰지 않는다.
#[tauri::command]
pub async fn sync_write(request: Request<'_>, sync: State<'_, Sync>) -> Result<Entry, Failure> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(FAILED);
    };
    let (session, name, mine) = sync.with(|inner| {
        let listed = inner.listed.as_ref().ok_or(FAILED)?;
        Ok::<_, Failure>((inner.linked()?, inner.file(), listed.mine.clone()))
    })?;
    let file = session
        .write(sync.google()?, mine.as_deref(), &name, bytes.clone())
        .await?;
    sync.with(|inner| {
        if let Some(listed) = &mut inner.listed {
            listed.ids.insert(file.id.clone());
            listed.mine = Some(file.id.clone());
        }
    });
    Ok(Entry {
        mine: true,
        ..entry_of(&file, &name)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 파일_이름에_쓰는_번호는_정해진_꼴이다() {
        assert!(is_device("0123456789abcdef"));
        assert!(
            !is_device("") && !is_device("../../../../etc/x") && !is_device("0123456789abcdeg")
        );
    }

    #[test]
    fn 로그인하지_않은_것과_풀린_것을_나눈다() {
        let mut inner = Inner::default();
        assert_eq!(inner.linked().err(), Some(NOT_LINKED));
        inner.config.account = Some("a".into());
        assert_eq!(inner.reading().err(), Some(SIGNED_OUT));
        inner.candidate = Some(Arc::new(Session::saved("b".into(), "t".into())));
        assert_eq!(inner.reading().unwrap().account, "b");
        // 고르기만 한 계정에는 쓰지 않는다.
        assert_eq!(inner.linked().err(), Some(SIGNED_OUT));
    }
}

//! 구글 계정으로 로그인하고, 드라이브의 이 앱 전용 공간에 기록 파일을 둔다.
//! 이 권한으로는 이 앱이 만든 파일만 보인다. 사용자의 다른 파일은 목록도 볼 수 없다.

use std::time::{Duration, Instant};

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use reqwest::{Client, Method, RequestBuilder, Response, StatusCode, header};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tauri::Url;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::Mutex;
use tokio::time::timeout;

const SCOPE: &str = "https://www.googleapis.com/auth/drive.appdata";
const SPACE: &str = "appDataFolder";
const FIELDS: &str = "id,name,md5Checksum,modifiedTime";
/// 이보다 크면 기록 파일이 아니다. 하루 열 판씩 5년을 풀어도 넘지 않는다.
const MAX_BYTES: usize = 200 * 1024 * 1024;

/// 화면에 넘기는 오류. 화면은 이 말로 안내를 고른다.
pub type Failure = &'static str;
/// 로그인이 풀렸다. 사용자가 구글에서 허용을 거두었거나 오래 쓰지 않았다.
pub const SIGNED_OUT: Failure = "signedOut";
pub const OFFLINE: Failure = "offline";
/// 구글 계정의 저장 공간이 가득 찼다.
pub const FULL: Failure = "full";
/// 로그인은 했지만 저장 공간을 쓰도록 허용하지 않았다.
pub const DENIED: Failure = "denied";
/// 등록한 프로젝트에서 드라이브 API를 켜지 않았다.
pub const API_OFF: Failure = "apiOff";
pub const FAILED: Failure = "failed";

/// 구글이 받아 주지 않은 까닭. 화면에 그대로 보여 주므로 토큰과 계정은 담지 않는다.
static REFUSAL: std::sync::Mutex<String> = std::sync::Mutex::new(String::new());

fn refused(why: String) -> Failure {
    *REFUSAL.lock().unwrap() = why;
    FAILED
}

/// 마지막으로 남긴 까닭을 꺼내고 비운다.
pub fn take_refusal() -> String {
    std::mem::take(&mut REFUSAL.lock().unwrap())
}

/// 구글에 등록한 앱과 연결할 주소
pub struct Google {
    http: Client,
    id: String,
    /// 데스크톱 앱에서는 비밀이 아니지만, 구글이 토큰을 내줄 때 요구한다.
    secret: Option<String>,
    auth: String,
    token: String,
    api: String,
}

impl Google {
    /// 앱 정보를 넣지 않고 만들었으면 None
    #[cfg(not(feature = "fake-google"))]
    pub fn new() -> Option<Self> {
        let http = client().https_only(true).build().ok()?;
        Some(Self {
            http,
            id: option_env!("GOOGLE_CLIENT_ID")?.into(),
            secret: option_env!("GOOGLE_CLIENT_SECRET").map(Into::into),
            auth: "https://accounts.google.com/o/oauth2/v2/auth".into(),
            token: "https://oauth2.googleapis.com/token".into(),
            api: "https://www.googleapis.com".into(),
        })
    }

    #[cfg(feature = "fake-google")]
    pub fn new() -> Option<Self> {
        Self::fake(&std::env::var("SUDOKU_GOOGLE").ok()?)
    }

    #[cfg(any(test, feature = "fake-google"))]
    fn fake(base: &str) -> Option<Self> {
        Some(Self {
            http: client().no_proxy().build().ok()?,
            id: "fake-id".into(),
            secret: Some("fake-secret".into()),
            auth: format!("{base}/auth"),
            token: format!("{base}/token"),
            api: base.into(),
        })
    }

    async fn tokens(&self, form: &[(&str, &str)]) -> Result<Tokens, Failure> {
        let mut form = form.to_vec();
        form.push(("client_id", &self.id));
        if let Some(secret) = &self.secret {
            form.push(("client_secret", secret));
        }
        let response = self
            .http
            .post(&self.token)
            .form(&form)
            .send()
            .await
            .map_err(network)?;
        if response.status().is_success() {
            return response.json().await.map_err(network);
        }
        let status = response.status().as_u16();
        let body: Value = response.json().await.unwrap_or_default();
        let reason = body["error"].as_str().unwrap_or_default();
        // unauthorized_client는 앱을 구글에 새로 등록하기 전에 받은 로그인일 때 나온다.
        let expired = matches!(reason, "invalid_grant" | "unauthorized_client");
        Err(if expired {
            SIGNED_OUT
        } else {
            refused(format!("token {status} {reason}"))
        })
    }

    /// 브라우저에서 로그인하기를 기다린다. 사용자가 거절하면 None
    pub async fn login(
        &self,
        open: impl FnOnce(&str) -> bool,
        pages: &Texts,
    ) -> Result<Option<Session>, Failure> {
        let listener = TcpListener::bind(("127.0.0.1", 0))
            .await
            .map_err(|_| FAILED)?;
        let port = listener.local_addr().map_err(|_| FAILED)?.port();
        let back = format!("http://127.0.0.1:{port}");
        let (state, verifier) = (random()?, random()?);
        let params = [
            ("client_id", self.id.as_str()),
            ("redirect_uri", &back),
            ("response_type", "code"),
            ("scope", SCOPE),
            ("state", &state),
            ("code_challenge", &challenge(&verifier)),
            ("code_challenge_method", "S256"),
            // 브라우저에 다른 계정으로 로그인해 두었을 수 있어 늘 고르게 한다.
            ("prompt", "select_account consent"),
        ];
        let url = Url::parse_with_params(&self.auth, params).map_err(|_| FAILED)?;
        if !open(url.as_str()) {
            return Err(FAILED);
        }
        let Some(code) = answer(&listener, &state, pages).await? else {
            return Ok(None);
        };
        let tokens = self
            .tokens(&[
                ("grant_type", "authorization_code"),
                ("code", &code),
                ("code_verifier", &verifier),
                ("redirect_uri", &back),
            ])
            .await?;
        if !tokens.scope.split(' ').any(|scope| scope == SCOPE) {
            return Err(DENIED);
        }
        let refresh = tokens
            .refresh_token
            .clone()
            .ok_or_else(|| refused("refresh_token".into()))?;
        let mut session = Session::saved(String::new(), refresh);
        session.access = Mutex::new(Some(tokens.into()));
        session.account = session.account(self).await?;
        Ok(Some(session))
    }
}

fn client() -> reqwest::ClientBuilder {
    Client::builder()
        .user_agent("sonamu-sudoku")
        .connect_timeout(Duration::from_secs(10))
        .read_timeout(Duration::from_secs(30))
}

#[derive(Deserialize)]
struct Tokens {
    access_token: String,
    expires_in: u64,
    refresh_token: Option<String>,
    #[serde(default)]
    scope: String,
}

struct Access {
    token: String,
    until: Instant,
}

impl From<Tokens> for Access {
    fn from(tokens: Tokens) -> Self {
        // 보내는 사이에 끝나지 않도록 1분 일찍 바꾼다.
        let lasts = Duration::from_secs(tokens.expires_in.saturating_sub(60));
        Self {
            token: tokens.access_token,
            until: Instant::now() + lasts,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveFile {
    pub id: String,
    pub name: String,
    md5_checksum: Option<String>,
    modified_time: Option<String>,
}

impl DriveFile {
    /// 내용이 바뀌면 달라지는 값
    pub fn stamp(&self) -> String {
        self.md5_checksum
            .clone()
            .or_else(|| self.modified_time.clone())
            .unwrap_or_default()
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Page {
    #[serde(default)]
    files: Vec<DriveFile>,
    next_page_token: Option<String>,
}

/// 로그인한 계정 하나
pub struct Session {
    pub account: String,
    pub refresh: String,
    access: Mutex<Option<Access>>,
}

impl Session {
    pub fn saved(account: String, refresh: String) -> Self {
        Self {
            account,
            refresh,
            access: Mutex::new(None),
        }
    }

    /// 구글이 받지 않은 토큰을 stale로 주면 새로 받는다.
    async fn token(&self, google: &Google, stale: Option<&str>) -> Result<String, Failure> {
        let mut access = self.access.lock().await;
        if let Some(now) = access.as_ref()
            && now.until > Instant::now()
            && stale != Some(&now.token)
        {
            return Ok(now.token.clone());
        }
        let form = [
            ("grant_type", "refresh_token"),
            ("refresh_token", self.refresh.as_str()),
        ];
        let fresh = Access::from(google.tokens(&form).await?);
        Ok(access.insert(fresh).token.clone())
    }

    async fn send(
        &self,
        google: &Google,
        make: impl Fn(&Client) -> RequestBuilder,
    ) -> Result<Response, Failure> {
        let token = self.token(google, None).await?;
        let first = make(&google.http)
            .bearer_auth(&token)
            .send()
            .await
            .map_err(network)?;
        if first.status() != StatusCode::UNAUTHORIZED {
            return checked(first).await;
        }
        let token = self.token(google, Some(&token)).await?;
        checked(
            make(&google.http)
                .bearer_auth(token)
                .send()
                .await
                .map_err(network)?,
        )
        .await
    }

    async fn get<T: DeserializeOwned>(
        &self,
        google: &Google,
        path: &str,
        query: &[(&str, &str)],
    ) -> Result<T, Failure> {
        let url = format!("{}/drive/v3/{path}", google.api);
        let response = self
            .send(google, |http| http.get(&url).query(query))
            .await?;
        response.json().await.map_err(network)
    }

    /// 어느 계정인지 화면에 보여 줄 이름
    async fn account(&self, google: &Google) -> Result<String, Failure> {
        let about: Value = self
            .get(
                google,
                "about",
                &[("fields", "user(emailAddress,displayName)")],
            )
            .await?;
        let user = &about["user"];
        let name = user["emailAddress"]
            .as_str()
            .or_else(|| user["displayName"].as_str());
        Ok(name.unwrap_or("Google").into())
    }

    pub async fn list(&self, google: &Google) -> Result<Vec<DriveFile>, Failure> {
        let (mut found, mut next) = (Vec::new(), None::<String>);
        loop {
            let fields = format!("nextPageToken,files({FIELDS})");
            let mut query = vec![("spaces", SPACE), ("pageSize", "1000"), ("fields", &fields)];
            if let Some(token) = &next {
                query.push(("pageToken", token));
            }
            let page: Page = self.get(google, "files", &query).await?;
            found.extend(page.files);
            next = page.next_page_token;
            if next.is_none() {
                return Ok(found);
            }
        }
    }

    pub async fn read(&self, google: &Google, id: &str) -> Result<Vec<u8>, Failure> {
        let url = format!("{}/drive/v3/files/{id}?alt=media", google.api);
        let mut response = self.send(google, |http| http.get(&url)).await?;
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(network)? {
            if bytes.len() + chunk.len() > MAX_BYTES {
                return Err(FAILED);
            }
            bytes.extend_from_slice(&chunk);
        }
        Ok(bytes)
    }

    /// 있던 파일을 통째로 바꾸고, id가 없으면 새로 만든다. 끝까지 올라가야 바뀌므로 도중에 끊겨도 반만 남지 않는다.
    pub async fn write(
        &self,
        google: &Google,
        id: Option<&str>,
        name: &str,
        bytes: Vec<u8>,
    ) -> Result<DriveFile, Failure> {
        let files = format!("{}/upload/drive/v3/files", google.api);
        let (method, url, about) = match id {
            Some(id) => (Method::PATCH, format!("{files}/{id}"), json!({})),
            None => (
                Method::POST,
                files,
                json!({ "name": name, "parents": [SPACE] }),
            ),
        };
        let query = [("uploadType", "resumable"), ("fields", FIELDS)];
        let begun = self
            .send(google, |http| {
                http.request(method.clone(), &url)
                    .query(&query)
                    .json(&about)
            })
            .await?;
        let place = begun
            .headers()
            .get(header::LOCATION)
            .and_then(|value| value.to_str().ok());
        // 기록을 구글이 아닌 곳으로 보내지 않는다.
        let place = place
            .filter(|place| same_origin(place, &google.api))
            .ok_or(FAILED)?;
        let sent = google
            .http
            .put(place)
            .header(header::CONTENT_TYPE, "application/gzip")
            .body(bytes)
            .send()
            .await
            .map_err(network)?;
        checked(sent).await?.json().await.map_err(network)
    }
}

fn same_origin(a: &str, b: &str) -> bool {
    matches!((Url::parse(a), Url::parse(b)), (Ok(a), Ok(b)) if a.origin() == b.origin())
}

fn network(error: reqwest::Error) -> Failure {
    if error.is_decode() || error.is_builder() {
        refused("answer".into())
    } else {
        OFFLINE
    }
}

async fn checked(response: Response) -> Result<Response, Failure> {
    let status = response.status();
    if status.is_success() {
        return Ok(response);
    }
    let body: Value = response.json().await.unwrap_or_default();
    let error = &body["error"];
    let reason = error["errors"][0]["reason"].as_str().unwrap_or_default();
    let disabled = error["details"]
        .as_array()
        .is_some_and(|all| all.iter().any(|one| one["reason"] == "SERVICE_DISABLED"));
    Err(match (status, reason) {
        (StatusCode::UNAUTHORIZED, _) => SIGNED_OUT,
        (StatusCode::FORBIDDEN, "storageQuotaExceeded") => FULL,
        (StatusCode::FORBIDDEN, "accessNotConfigured") => API_OFF,
        (StatusCode::FORBIDDEN, _) if disabled => API_OFF,
        _ => refused(format!("drive {} {reason}", status.as_u16())),
    })
}

/* ---------- 브라우저에서 돌아오기 ---------- */

fn random() -> Result<String, Failure> {
    let mut bytes = [0; 32];
    getrandom::fill(&mut bytes).map_err(|_| FAILED)?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

/// 주소를 엿본 다른 프로그램이 코드를 써도 토큰을 받지 못하게 한다(PKCE).
fn challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier))
}

#[derive(Debug, PartialEq)]
enum Answer {
    Code(String),
    Declined,
}

/// 로그인을 마친 브라우저가 이 PC의 주소로 보내는 요청을 읽는다.
/// 로그인을 마친 브라우저에 보일 글. 언어는 화면이 정하므로 화면에서 받는다.
#[derive(Default, Deserialize)]
pub struct Texts {
    lang: String,
    done: Text,
    declined: Text,
    missing: Text,
}

#[derive(Default, Deserialize)]
struct Text {
    title: String,
    text: String,
}

async fn answer(
    listener: &TcpListener,
    state: &str,
    pages: &Texts,
) -> Result<Option<String>, Failure> {
    loop {
        let (stream, _) = listener.accept().await.map_err(|_| FAILED)?;
        // 브라우저는 쓰지 않을 연결을 미리 열어 두기도 한다.
        match timeout(Duration::from_secs(2), respond(stream, state, pages)).await {
            Ok(Some(Answer::Code(code))) => return Ok(Some(code)),
            Ok(Some(Answer::Declined)) => return Ok(None),
            _ => {}
        }
    }
}

async fn respond(mut stream: TcpStream, state: &str, pages: &Texts) -> Option<Answer> {
    let mut request = Vec::new();
    while !request.windows(4).any(|end| end == b"\r\n\r\n") {
        let mut part = [0; 2048];
        let read = stream.read(&mut part).await.ok().filter(|&read| read > 0)?;
        request.extend_from_slice(&part[..read]);
        if request.len() > 32 * 1024 {
            return None;
        }
    }
    let answer = parse(&String::from_utf8_lossy(&request), state);
    let (status, shown) = match answer {
        Some(Answer::Code(_)) => ("200 OK", &pages.done),
        Some(Answer::Declined) => ("200 OK", &pages.declined),
        None => ("404 Not Found", &pages.missing),
    };
    let page = PAGE
        .replace("{lang}", &escape(&pages.lang))
        .replace("{title}", &escape(&shown.title))
        .replace("{text}", &escape(&shown.text));
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\n\
         Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r\n\
         Referrer-Policy: no-referrer\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        page.len()
    );
    // 답을 보여 주지 못해도 로그인은 이미 되었다.
    let _ = stream.write_all((head + &page).as_bytes()).await;
    let _ = stream.shutdown().await;
    answer
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

const PAGE: &str = r#"<!doctype html><html lang="{lang}"><meta charset="utf-8"><title>{title}</title>
<meta name="viewport" content="width=device-width"><style>
body{margin:0;min-height:100vh;display:grid;place-content:center;text-align:center;
background:#17392f;color:#f1f5ef;font:1.125rem/1.6 system-ui,"Malgun Gothic",sans-serif}
h1{margin:0 0 .5rem;font-size:1.75rem}p{margin:0}</style>
<h1>{title}</h1><p>{text}</p></html>"#;

/// 내가 시작한 로그인의 답만 받는다. 다른 웹 페이지가 이 주소를 부를 수도 있다.
fn parse(request: &str, state: &str) -> Option<Answer> {
    let path = request.strip_prefix("GET ")?.split(' ').next()?;
    let url = Url::parse("http://127.0.0.1").ok()?.join(path).ok()?;
    let get = |key: &str| {
        url.query_pairs()
            .find(|(name, _)| name == key)
            .map(|(_, value)| value.into_owned())
    };
    if get("state")? != state {
        return None;
    }
    match get("code") {
        Some(code) => Some(Answer::Code(code)),
        None => get("error").map(|_| Answer::Declined),
    }
}

#[cfg(test)]
#[path = "google_tests.rs"]
mod tests;

use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener as Server, TcpStream as Socket};
use std::sync::{Arc, Mutex as Lock};
use std::thread;

use tauri::async_runtime::block_on;

use super::*;

/// 구글의 로그인과 드라이브에서 이 앱이 쓰는 만큼만 흉내 낸다.
#[derive(Default)]
struct Fake {
    /// id, 이름, 내용
    files: Vec<(String, String, Vec<u8>)>,
    challenge: String,
    scope: String,
    /// 지금 받아 주는 접근 토큰의 번호
    access: usize,
    revoked: bool,
    /// 다른 등록으로 받은 로그인
    foreign: bool,
    full: bool,
    /// 드라이브 API를 켜지 않은 프로젝트
    off: bool,
    page: usize,
    /// 올리기 시작한 파일
    begun: HashMap<String, String>,
    log: Vec<String>,
}

type Shared = Arc<Lock<Fake>>;
type Reply = (u16, String, Vec<u8>);

fn start() -> (Google, Shared) {
    let server = Server::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", server.local_addr().unwrap());
    let fake = Shared::default();
    fake.lock().unwrap().page = 1000;
    fake.lock().unwrap().scope = SCOPE.into();
    let (shared, here) = (fake.clone(), base.clone());
    thread::spawn(move || {
        for socket in server.incoming().flatten() {
            serve(socket, &shared, &here);
        }
    });
    (Google::fake(&base).unwrap(), fake)
}

fn serve(mut socket: Socket, fake: &Shared, base: &str) {
    let (mut data, mut part) = (Vec::new(), [0; 4096]);
    let split = loop {
        let read = socket.read(&mut part).unwrap_or(0);
        if read == 0 {
            return;
        }
        data.extend_from_slice(&part[..read]);
        if let Some(at) = data.windows(4).position(|end| end == b"\r\n\r\n") {
            break at + 4;
        }
    };
    let head = String::from_utf8_lossy(&data[..split]).to_lowercase();
    let field = |name: &str| {
        head.lines()
            .find_map(|line| line.strip_prefix(name))
            .map(str::trim)
    };
    let length: usize = field("content-length:").map_or(0, |value| value.parse().unwrap());
    while data.len() < split + length {
        let read = socket.read(&mut part).unwrap();
        data.extend_from_slice(&part[..read]);
    }
    let line = String::from_utf8_lossy(&data[..split])
        .lines()
        .next()
        .unwrap()
        .to_string();
    let mut words = line.split(' ');
    let (method, path) = (words.next().unwrap(), words.next().unwrap());
    let url = Url::parse(base).unwrap().join(path).unwrap();
    let token = field("authorization:").map(|value| value.replace("bearer ", ""));
    let (status, extra, body) = reply(
        &mut fake.lock().unwrap(),
        method,
        &url,
        token,
        &data[split..],
        base,
    );
    let head = format!(
        "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\n{extra}Connection: close\r\n\r\n",
        body.len()
    );
    let _ = socket.write_all(&[head.as_bytes(), &body].concat());
}

fn reply(
    fake: &mut Fake,
    method: &str,
    url: &Url,
    token: Option<String>,
    body: &[u8],
    base: &str,
) -> Reply {
    let query: HashMap<String, String> = url.query_pairs().into_owned().collect();
    let json = |status, value: Value| (status, String::new(), value.to_string().into_bytes());
    let refuse = |status, reason: &str| {
        json(
            status,
            json!({ "error": { "errors": [{ "reason": reason }] } }),
        )
    };
    let meta = |(id, name, bytes): &(String, String, Vec<u8>)| json!({ "id": id, "name": name, "md5Checksum": format!("{:x?}", Sha256::digest(bytes)) });
    let path = url.path();
    fake.log.push(format!("{method} {path}"));
    if path == "/token" {
        let form: HashMap<String, String> =
            Url::parse(&format!("http://x/?{}", String::from_utf8_lossy(body)))
                .unwrap()
                .query_pairs()
                .into_owned()
                .collect();
        assert_eq!(
            (form["client_id"].as_str(), form["client_secret"].as_str()),
            ("fake-id", "fake-secret")
        );
        let good = match form["grant_type"].as_str() {
            "authorization_code" => {
                form["code"] == "4/코드" && challenge(&form["code_verifier"]) == fake.challenge
            }
            _ => form["refresh_token"] == "1//refresh" && !fake.revoked,
        };
        if fake.foreign {
            return json(401, json!({ "error": "unauthorized_client" }));
        }
        if !good {
            return json(400, json!({ "error": "invalid_grant" }));
        }
        fake.access += 1;
        return json(
            200,
            json!({
                "access_token": format!("access-{}", fake.access),
                "expires_in": 3599,
                "refresh_token": (form["grant_type"] == "authorization_code").then_some("1//refresh"),
                "scope": fake.scope,
            }),
        );
    }
    if let Some(name) = path.strip_prefix("/session/") {
        let target = fake.begun[name].clone();
        let bytes = body.to_vec();
        let at = fake
            .files
            .iter()
            .position(|(id, _, _)| *id == target)
            .unwrap_or_else(|| {
                fake.files
                    .push((format!("id-{}", fake.files.len()), target, Vec::new()));
                fake.files.len() - 1
            });
        fake.files[at].2 = bytes;
        return json(200, meta(&fake.files[at]));
    }
    if token != Some(format!("access-{}", fake.access)) {
        return refuse(401, "authError");
    }
    if fake.off {
        // 구글이 실제로 돌려주는 모양에서 쓰는 부분만 옮겼다.
        return json(
            403,
            json!({ "error": { "code": 403, "status": "PERMISSION_DENIED",
                "errors": [{ "reason": "accessNotConfigured", "domain": "usageLimits" }],
                "details": [{ "reason": "SERVICE_DISABLED" }] } }),
        );
    }
    if path == "/drive/v3/about" {
        return json(
            200,
            json!({ "user": { "emailAddress": "pine@example.com" } }),
        );
    }
    if path == "/drive/v3/files" {
        assert_eq!(query["spaces"], "appDataFolder");
        let from: usize = query
            .get("pageToken")
            .map_or(0, |token| token.parse().unwrap());
        let files: Vec<Value> = fake
            .files
            .iter()
            .skip(from)
            .take(fake.page)
            .map(meta)
            .collect();
        let next = from + files.len();
        let more = (next < fake.files.len()).then(|| next.to_string());
        return json(200, json!({ "files": files, "nextPageToken": more }));
    }
    if let Some(id) = path.strip_prefix("/drive/v3/files/") {
        assert_eq!(query["alt"], "media");
        let found = fake.files.iter().find(|(known, _, _)| known == id);
        return found.map_or(refuse(404, "notFound"), |(_, _, bytes)| {
            (200, String::new(), bytes.clone())
        });
    }
    if let Some(id) = path.strip_prefix("/upload/drive/v3/files") {
        if fake.full {
            return refuse(403, "storageQuotaExceeded");
        }
        assert_eq!(query["uploadType"], "resumable");
        let about: Value = serde_json::from_slice(body).unwrap();
        let target = match id.strip_prefix('/') {
            Some(id) => id.to_string(),
            None => {
                assert_eq!(about["parents"], json!(["appDataFolder"]));
                about["name"].as_str().unwrap().to_string()
            }
        };
        let name = fake.begun.len().to_string();
        let place = format!("Location: {base}/session/{name}\r\n");
        fake.begun.insert(name, target);
        return (200, place, Vec::new());
    }
    refuse(404, "notFound")
}

/// 브라우저가 하는 일. 로그인 주소를 받아, 고른 답을 앱이 기다리는 주소로 보낸다.
fn browser(fake: &Shared, answer: &'static str) -> impl FnOnce(&str) -> bool {
    let fake = fake.clone();
    move |url| {
        let url = Url::parse(url).unwrap();
        let query: HashMap<String, String> = url.query_pairs().into_owned().collect();
        assert_eq!(
            (
                query["scope"].as_str(),
                query["code_challenge_method"].as_str()
            ),
            (SCOPE, "S256")
        );
        fake.lock().unwrap().challenge = query["code_challenge"].clone();
        let back = Url::parse(&query["redirect_uri"]).unwrap();
        let place = format!("127.0.0.1:{}", back.port().unwrap());
        let state = query["state"].clone();
        thread::spawn(move || {
            // 쓰지 않을 연결, 아이콘 요청, 남이 보낸 답이 먼저 와도 기다린다.
            let _idle = Socket::connect(&place).unwrap();
            assert!(visit(&place, "/favicon.ico").contains("404"));
            assert!(visit(&place, "/?state=other&code=stolen").contains("404"));
            let shown = visit(&place, &format!("/?state={state}&{answer}"));
            assert!(shown.contains("200 OK") && shown.contains("lang=\"ja\""));
            assert!(shown.contains("&lt;b&gt;") && !shown.contains("<b>"));
        });
        true
    }
}

/// 화면에서 받은 글은 꾸밈으로 읽히지 않아야 한다.
fn pages() -> Texts {
    let page = json!({ "title": "<b>ログイン</b>", "text": "<b>" });
    let all = json!({ "lang": "ja", "done": page, "declined": page, "missing": page });
    serde_json::from_value(all).unwrap()
}

fn visit(place: &str, path: &str) -> String {
    let mut socket = Socket::connect(place).unwrap();
    socket
        .write_all(format!("GET {path} HTTP/1.1\r\nHost: {place}\r\n\r\n").as_bytes())
        .unwrap();
    let mut page = String::new();
    socket.read_to_string(&mut page).unwrap();
    page
}

const CODE: &str = "code=4%2F%EC%BD%94%EB%93%9C&scope=x";

#[test]
fn 로그인하고_기록을_올리고_다시_읽는다() {
    let (google, fake) = start();
    block_on(async {
        let session = google
            .login(browser(&fake, CODE), &pages())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(
            (session.account.as_str(), session.refresh.as_str()),
            ("pine@example.com", "1//refresh")
        );
        assert!(session.list(&google).await.unwrap().is_empty());

        let first = session
            .write(&google, None, "sonamu-sudoku-a.json.gz", b"one".to_vec())
            .await
            .unwrap();
        let second = session
            .write(&google, Some(&first.id), "", b"second".to_vec())
            .await
            .unwrap();
        assert_eq!(first.id, second.id);
        assert_ne!(first.stamp(), second.stamp());
        assert_eq!(session.read(&google, &first.id).await.unwrap(), b"second");
        let listed = session.list(&google).await.unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(
            (listed[0].name.as_str(), listed[0].stamp()),
            ("sonamu-sudoku-a.json.gz", second.stamp())
        );
    });
}

#[test]
fn 목록이_여러_쪽이어도_모두_읽는다() {
    let (google, fake) = start();
    let files = (0..5).map(|i| (format!("id-{i}"), format!("sonamu-sudoku-{i}"), vec![i]));
    fake.lock().unwrap().files = files.collect();
    fake.lock().unwrap().page = 2;
    let session = Session::saved("a".into(), "1//refresh".into());
    let ids: Vec<String> = block_on(session.list(&google))
        .unwrap()
        .into_iter()
        .map(|file| file.id)
        .collect();
    assert_eq!(ids, ["id-0", "id-1", "id-2", "id-3", "id-4"]);
}

#[test]
fn 거절하면_조용히_끝나고_권한을_빼면_알린다() {
    let (google, fake) = start();
    assert!(
        block_on(google.login(browser(&fake, "error=access_denied"), &pages()))
            .unwrap()
            .is_none()
    );
    fake.lock().unwrap().scope = "openid".into();
    assert_eq!(
        block_on(google.login(browser(&fake, CODE), &pages())).err(),
        Some(DENIED)
    );
    assert_eq!(
        block_on(google.login(|_| false, &pages())).err(),
        Some(FAILED)
    );
}

#[test]
fn 접근_토큰은_다시_쓰고_받아_주지_않으면_한_번만_새로_받는다() {
    let (google, fake) = start();
    let session = Session::saved("a".into(), "1//refresh".into());
    let renewed = || {
        fake.lock()
            .unwrap()
            .log
            .iter()
            .filter(|line| line.ends_with("/token"))
            .count()
    };
    block_on(async {
        session.list(&google).await.unwrap();
        session.list(&google).await.unwrap();
        assert_eq!(renewed(), 1);
        // 구글이 먼저 끊었다.
        fake.lock().unwrap().access += 1;
        session.list(&google).await.unwrap();
        assert_eq!(renewed(), 2);
        fake.lock().unwrap().access += 1;
        fake.lock().unwrap().revoked = true;
        assert_eq!(session.list(&google).await.err(), Some(SIGNED_OUT));
        fake.lock().unwrap().revoked = false;
        fake.lock().unwrap().foreign = true;
        assert_eq!(session.list(&google).await.err(), Some(SIGNED_OUT));
    });
}

#[test]
fn 드라이브를_켜지_않은_프로젝트를_알아본다() {
    let (google, fake) = start();
    fake.lock().unwrap().off = true;
    let session = Session::saved("a".into(), "1//refresh".into());
    assert_eq!(block_on(session.list(&google)).err(), Some(API_OFF));
}

#[test]
fn 공간이_없는_것과_연결되지_않는_것을_나눈다() {
    let (google, fake) = start();
    fake.lock().unwrap().full = true;
    let session = Session::saved("a".into(), "1//refresh".into());
    assert_eq!(
        block_on(session.write(&google, None, "a", vec![1])).err(),
        Some(FULL)
    );
    assert_eq!(block_on(session.read(&google, "없음")).err(), Some(FAILED));
    assert_eq!(take_refusal(), "drive 404 notFound");
    // 아무도 듣지 않는 주소
    let closed = Server::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
    let nowhere = Google::fake(&format!("http://{closed}")).unwrap();
    let session = Session::saved("a".into(), "1//refresh".into());
    assert_eq!(block_on(session.list(&nowhere)).err(), Some(OFFLINE));
}

#[test]
fn 기록은_구글로만_보내고_검증값은_표준과_같다() {
    assert!(same_origin(
        "https://www.googleapis.com/upload/x?id=1",
        "https://www.googleapis.com"
    ));
    assert!(!same_origin(
        "https://www.googleapis.com.example.com/x",
        "https://www.googleapis.com"
    ));
    assert!(!same_origin(
        "http://www.googleapis.com/x",
        "https://www.googleapis.com"
    ));
    // RFC 7636 부록 B
    assert_eq!(
        challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
        "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
    );
    assert_ne!(random().unwrap(), random().unwrap());
}

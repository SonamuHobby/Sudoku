use std::io::{Read, Write};
use std::net::TcpListener;
use std::thread;

use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use tauri::test::{MockRuntime, mock_builder, mock_context, noop_assets};

use super::*;

/// 시험에만 쓰는 키로 `MZ sonamu`를 1.0.2로 서명했다.
const KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEVEOUNBREZBMTIwQjRBOUYKUldTZlNnc1MrcTJjN1gxcmFSNWRGSHNTMEh3U2xzQWIwVGVwcDZPMTVHNDE3bDB4L0ttekFUbkoK";
const SIGNATURE: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVTZlNnc1MrcTJjN1hnWWZiYjcrdThwYUd1L1ZwREtlcFpXU2dUM3Niek1Kc3pxN3hrYVd3dEFwNFBsaER4V3psK2NncE5BOXd4cHRoMW1CNUFQV2xkTWg1UDM1S2U0VkFRPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4MDc5OTIyCWZpbGU6ZmFrZS5leGUJdmVyc2lvbjoxLjAuMgoraGJpeWpuVXoxTzZSTVRpR3dPNG9CSXkwNE5tYy9LM2I0N0dZNUNFK0dHK05tb2NPbUhGSUdENnFZSmp2VDV6NnJyU3M2dFU0T3JaaGV6emswM3dCdz09Cg==";
const FILE: &[u8] = b"MZ sonamu";

/// 정해 둔 답만 하는 서버. 말한 길이보다 적게 보내면 도중에 끊긴 것이 된다.
fn serve(version: &str, file: &'static [u8], length: usize) -> String {
    let server = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", server.local_addr().unwrap());
    let latest = json!({
        "version": version,
        "notes": "{\"ko\":\"고침\"}",
        "platforms": { "windows-x86_64": { "url": format!("{base}/setup.exe"), "signature": SIGNATURE } },
    })
    .to_string();
    thread::spawn(move || {
        for socket in server.incoming() {
            let mut socket = socket.unwrap();
            let mut asked = [0; 2048];
            let size = socket.read(&mut asked).unwrap();
            let (body, length) = if asked[..size].starts_with(b"GET /setup.exe") {
                (file, length)
            } else {
                (latest.as_bytes(), latest.len())
            };
            let head =
                format!("HTTP/1.1 200 OK\r\nContent-Length: {length}\r\nConnection: close\r\n\r\n");
            socket.write_all(head.as_bytes()).unwrap();
            socket.write_all(body).unwrap();
        }
    });
    base
}

/// 지금 버전이 0.1.0인 앱
fn app(base: &str) -> tauri::App<MockRuntime> {
    let mut context = mock_context(noop_assets());
    let updater: Value = json!({
        "pubkey": KEY,
        "endpoints": [format!("{base}/latest.json")],
        "requireSignedVersion": true,
        "dangerousInsecureTransportProtocol": true,
    });
    context
        .config_mut()
        .plugins
        .0
        .insert("updater".into(), updater);
    mock_builder()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .build(context)
        .unwrap()
}

fn receive(base: &str) -> (Result<Option<Found>, Failure>, Result<(), Failure>, Updates) {
    let app = app(base);
    let updates = Updates::default();
    let found = block_on(check(app.handle(), &updates));
    let received = block_on(download(&updates));
    (found, received, updates)
}

#[test]
fn 새_버전을_찾아_내려받는다() {
    let (found, received, updates) = receive(&serve("1.0.2", FILE, FILE.len()));
    let version = "1.0.2".into();
    let notes = "{\"ko\":\"고침\"}".into();
    assert_eq!(found, Ok(Some(Found { version, notes })));
    assert_eq!(received, Ok(()));
    assert_eq!(block_on(updates.ready.lock()).as_ref().unwrap().file, FILE);
}

#[test]
fn 더_새롭지_않으면_받지_않는다() {
    let (found, received, _) = receive(&serve("0.1.0", FILE, FILE.len()));
    assert_eq!((found, received), (Ok(None), Err(FAILED)));
}

#[test]
fn 인터넷이_없거나_도중에_끊기면_남기지_않는다() {
    let (found, _, _) = receive("http://127.0.0.1:1");
    assert_eq!(found, Err(OFFLINE));
    let (_, received, updates) = receive(&serve("1.0.2", FILE, FILE.len() + 1));
    assert_eq!(received, Err(OFFLINE));
    assert!(block_on(updates.ready.lock()).is_none());
}

#[test]
fn 서명이_다르거나_번호를_바꿔_적은_파일은_버린다() {
    for (version, file) in [("1.0.2", &b"MZ other"[..]), ("1.0.3", FILE)] {
        let (_, received, updates) = receive(&serve(version, file, file.len()));
        assert_eq!(received, Err(FAILED));
        assert!(block_on(updates.ready.lock()).is_none());
    }
}

#[test]
fn 같은_실행_파일이_하나_더_켜져_있으면_안다() {
    assert!(process::alone());
    let mut other = std::process::Command::new(std::env::current_exe().unwrap())
        .args(["--exact", "update::tests::켜_둔_채_기다린다", "--ignored"])
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::null())
        .spawn()
        .unwrap();
    assert!(!process::alone());
    drop(other.stdin.take());
    other.wait().unwrap();
    assert!(process::alone());
}

/// 위의 시험이 따로 켜는 프로세스
#[test]
#[ignore]
fn 켜_둔_채_기다린다() {
    let _ = std::io::stdin().read(&mut [0]);
}

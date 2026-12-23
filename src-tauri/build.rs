use std::fs;

const CLIENT: &str = "google-client.json";

/// 구글에 등록한 앱 정보를 실행 파일에 넣는다. 저장소에는 올리지 않으며, 없으면 로그인할 수 없는 앱이 된다.
fn main() {
    println!("cargo:rerun-if-changed={CLIENT}");
    if let Ok(text) = fs::read(CLIENT) {
        let json: serde_json::Value =
            serde_json::from_slice(&text).expect("google-client.json이 JSON이 아닙니다");
        let app = &json["installed"];
        assert!(
            app["client_id"].is_string(),
            "google-client.json이 데스크톱 앱 유형으로 만든 것이 아닙니다"
        );
        for (key, name) in [
            ("client_id", "GOOGLE_CLIENT_ID"),
            ("client_secret", "GOOGLE_CLIENT_SECRET"),
        ] {
            if let Some(value) = app[key].as_str() {
                println!("cargo:rustc-env={name}={value}");
            }
        }
    }
    tauri_build::build()
}

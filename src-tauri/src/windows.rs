//! Windows에 맡기는 일. 토큰은 자격 증명 관리자에 둔다. 파일에 두면 백업이나 복사로 새어 나갈 수 있다.

use std::ptr::{null, null_mut};
use std::slice;

use windows_sys::Win32::Security::Credentials::{
    CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC, CREDENTIALW, CredDeleteW, CredFree, CredReadW,
    CredWriteW,
};

pub fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}

pub fn save(name: &str, secret: &str) -> bool {
    let (mut target, mut user) = (wide(name), wide("sonamu-sudoku"));
    let mut blob = secret.as_bytes().to_vec();
    let credential = CREDENTIALW {
        Type: CRED_TYPE_GENERIC,
        TargetName: target.as_mut_ptr(),
        UserName: user.as_mut_ptr(),
        CredentialBlobSize: blob.len() as u32,
        CredentialBlob: blob.as_mut_ptr(),
        // 회사 도메인 계정이어도 다른 PC로 따라가지 않게 한다.
        Persist: CRED_PERSIST_LOCAL_MACHINE,
        ..Default::default()
    };
    // SAFETY: 가리키는 값은 모두 이 함수가 끝날 때까지 살아 있다.
    unsafe { CredWriteW(&credential, 0) != 0 }
}

pub fn load(name: &str) -> Option<String> {
    let mut found: *mut CREDENTIALW = null_mut();
    // SAFETY: 성공했을 때만 읽고, Windows가 준 메모리는 한 번만 돌려준다.
    unsafe {
        if CredReadW(wide(name).as_ptr(), CRED_TYPE_GENERIC, 0, &mut found) == 0 {
            return None;
        }
        let CREDENTIALW {
            CredentialBlob: blob,
            CredentialBlobSize: size,
            ..
        } = *found;
        let bytes = if blob.is_null() {
            &[]
        } else {
            slice::from_raw_parts(blob, size as usize)
        };
        let secret = String::from_utf8(bytes.to_vec()).ok();
        CredFree(found.cast());
        secret
    }
}

pub fn remove(name: &str) {
    // SAFETY: 이름은 부르는 동안 살아 있다. 없는 이름이면 아무 일도 하지 않는다.
    unsafe { CredDeleteW(wide(name).as_ptr(), CRED_TYPE_GENERIC, 0) };
}

/// 기본 브라우저로 연다. 앱 안의 창에서 로그인하면 구글이 막고, 사용자도 주소를 확인할 수 없다.
pub fn open_browser(url: &str) -> bool {
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let (verb, target) = (wide("open"), wide(url));
    // SAFETY: 문자열은 부르는 동안 살아 있다. 32보다 크면 성공이다.
    let result = unsafe {
        ShellExecuteW(
            null_mut(),
            verb.as_ptr(),
            target.as_ptr(),
            null(),
            null(),
            SW_SHOWNORMAL,
        )
    };
    result as usize > 32
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 토큰을_넣고_꺼내고_지운다() {
        let name = format!("sonamu-sudoku-test-{}", std::process::id());
        assert_eq!(load(&name), None);
        assert!(save(&name, "첫 값") && save(&name, "1//둘째_값"));
        assert_eq!(load(&name).as_deref(), Some("1//둘째_값"));
        remove(&name);
        assert_eq!(load(&name), None);
    }
}

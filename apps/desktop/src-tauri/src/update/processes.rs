// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Finding and ending the processes that run one particular program, for the roll back.
//!
//! By full path, never by name: another copy of Notebarn in another folder (a portable one, say)
//! has the same file name and must be left alone. A process that has been created but not yet
//! allowed to run is found too. Windows only, because only Windows installs updates in place.

use std::path::Path;

#[cfg(windows)]
pub fn running(exe: &Path) -> Vec<u32> {
    let Ok(wanted) = std::fs::canonicalize(exe) else {
        return Vec::new();
    };
    // Only a file with the right name is opened to compare the paths.
    matching(|path| {
        path.file_name()
            .zip(wanted.file_name())
            .is_some_and(|(a, b)| a.eq_ignore_ascii_case(b))
            && std::fs::canonicalize(path).is_ok_and(|path| path == wanted)
    })
}

/// The processes whose program has this file name and is somewhere under this folder.
#[cfg(windows)]
pub fn named(name: &str, under: &Path) -> Vec<u32> {
    let Ok(folder) = std::fs::canonicalize(under) else {
        return Vec::new();
    };
    matching(|path| {
        path.file_name()
            .is_some_and(|file| file.eq_ignore_ascii_case(name))
            && std::fs::canonicalize(path).is_ok_and(|path| path.starts_with(&folder))
    })
}

#[cfg(windows)]
fn matching(wanted: impl Fn(&Path) -> bool) -> Vec<u32> {
    use windows_sys::Win32::System::ProcessStatus::K32EnumProcesses;

    // Far more room than a desktop uses.
    let mut pids = [0u32; 8192];
    let mut written = 0u32;
    // SAFETY: the buffer and its size in bytes describe the same array, and `written` is valid.
    let listed = unsafe {
        K32EnumProcesses(
            pids.as_mut_ptr(),
            std::mem::size_of_val(&pids) as u32,
            &mut written,
        )
    };
    if listed == 0 {
        return Vec::new();
    }
    let count = written as usize / std::mem::size_of::<u32>();
    pids[..count.min(pids.len())]
        .iter()
        .copied()
        .filter(|pid| *pid != std::process::id())
        .filter(|pid| program_of(*pid).is_some_and(|path| wanted(&path)))
        .collect()
}

#[cfg(windows)]
fn program_of(pid: u32) -> Option<std::path::PathBuf> {
    use std::os::windows::ffi::OsStringExt;
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };

    // SAFETY: a plain call; a null handle is checked before use.
    let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
    if process.is_null() {
        return None;
    }
    let mut name = [0u16; 1024];
    let mut length = name.len() as u32;
    // SAFETY: `process` is open, and `length` holds the size of `name` in characters.
    let found = unsafe {
        QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, name.as_mut_ptr(), &mut length)
    };
    // SAFETY: `process` was opened above and is closed once.
    unsafe { CloseHandle(process) };
    (found != 0).then(|| std::ffi::OsString::from_wide(&name[..length as usize]).into())
}

#[cfg(windows)]
pub fn terminate(pid: u32) {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE};

    // SAFETY: a plain call; a null handle is checked before use.
    let process = unsafe { OpenProcess(PROCESS_TERMINATE, 0, pid) };
    if process.is_null() {
        return;
    }
    // SAFETY: `process` is open and is closed once, right after.
    unsafe {
        TerminateProcess(process, 1);
        CloseHandle(process);
    }
}

#[cfg(not(windows))]
pub fn running(_exe: &Path) -> Vec<u32> {
    Vec::new()
}

#[cfg(not(windows))]
pub fn named(_name: &str, _under: &Path) -> Vec<u32> {
    Vec::new()
}

#[cfg(not(windows))]
pub fn terminate(_pid: u32) {}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use std::process::{Command, Stdio};

    #[test]
    fn only_the_program_at_that_path_is_found_and_ended() {
        let system = std::env::var_os("SystemRoot").expect("SystemRoot");
        let ping = Path::new(&system).join("System32").join("PING.EXE");
        let elsewhere = tempfile::tempdir().expect("folder");
        let namesake = elsewhere.path().join("PING.EXE");
        std::fs::write(&namesake, b"another program with the same name").expect("namesake");
        let mut child = Command::new(&ping)
            .args(["-n", "60", "127.0.0.1"])
            .stdout(Stdio::null())
            .spawn()
            .expect("start ping");

        assert!(running(&ping).contains(&child.id()));
        assert!(running(&namesake).is_empty());
        let system32 = ping.parent().expect("folder");
        assert!(named("ping.exe", system32).contains(&child.id()));
        assert!(named("ping.exe", elsewhere.path()).is_empty());
        assert!(named("other.exe", system32).is_empty());

        terminate(child.id());
        let status = child.wait().expect("wait");
        assert!(!status.success());
    }
}

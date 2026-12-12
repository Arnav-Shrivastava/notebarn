// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The list of hosts is the whole list. These tests read the source and fail when the code names an
//! internet host that Settings, Online lookups does not list, when a listed host has no wording,
//! or when a log line could carry a person's content.

use std::fs;
use std::path::{Path, PathBuf};

use notebarn_lib::net_hosts::{HOSTS, NOT_REQUESTED};

fn src() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("src")
}

fn rust_files(dir: &Path, out: &mut Vec<PathBuf>) {
    for entry in fs::read_dir(dir).expect("read dir") {
        let path = entry.expect("entry").path();
        if path.is_dir() {
            rust_files(&path, out);
        } else if path.extension().is_some_and(|e| e == "rs") {
            out.push(path);
        }
    }
}

/// The part of a file that is not test code: everything before the first `#[cfg(test)]`, and none
/// of a file that is itself only tests.
fn production_code(path: &Path) -> String {
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
    if name == "tests.rs" || path.components().any(|c| c.as_os_str() == "tests") {
        return String::new();
    }
    let text = fs::read_to_string(path).expect("read file");
    match text.find("#[cfg(test)]") {
        Some(at) => text[..at].to_string(),
        None => text,
    }
}

/// Every host named in a URL literal on a line that is not a comment.
fn hosts_named(code: &str) -> Vec<String> {
    let mut found = Vec::new();
    for line in code.lines() {
        if line.trim_start().starts_with("//") {
            continue;
        }
        for scheme in ["https://", "http://"] {
            let mut rest = line;
            while let Some(at) = rest.find(scheme) {
                rest = &rest[at + scheme.len()..];
                let end = rest
                    .find(|c: char| "/\"' \\?#)>}{:".contains(c))
                    .unwrap_or(rest.len());
                let host = &rest[..end];
                // A pattern or a placeholder is not a host name.
                if host.chars().any(|c| c.is_ascii_alphabetic()) {
                    found.push(host.to_ascii_lowercase());
                }
            }
        }
    }
    found
}

fn is_listed(host: &str) -> bool {
    let known = |candidate: &str| host == candidate || host.ends_with(&format!(".{candidate}"));
    HOSTS.iter().any(|h| known(h.host)) || NOT_REQUESTED.iter().any(|(h, _)| known(h))
}

#[test]
fn every_host_the_code_names_is_in_the_list_or_says_why_it_is_not_requested() {
    let mut files = Vec::new();
    rust_files(&src(), &mut files);
    let mut unlisted = Vec::new();
    for path in files {
        for host in hosts_named(&production_code(&path)) {
            if !is_listed(&host) {
                unlisted.push(format!("{} names {host}", path.display()));
            }
        }
    }
    assert!(
        unlisted.is_empty(),
        "Add these hosts to src/net_hosts.rs (HOSTS if the app requests them, NOT_REQUESTED with the \
         reason if it only stores or recognises them):\n{}",
        unlisted.join("\n")
    );
}

#[test]
fn every_listed_host_has_a_name_what_it_is_used_for_and_what_is_sent_in_the_interface() {
    let catalogue =
        fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/locales/en.ts"))
            .expect("read en.ts");
    for host in HOSTS {
        for part in ["name", "used", "sent"] {
            let key = format!("'net.host.{}.{part}'", host.id);
            assert!(
                catalogue.contains(&key),
                "{} has no wording: add {key} to apps/desktop/src/locales/en.ts",
                host.id
            );
        }
    }
}

#[test]
fn a_lookup_host_names_the_date_its_terms_were_read() {
    for host in HOSTS {
        if host.limits_key.is_some()
            && matches!(host.id, "crossref" | "openalex" | "pubmed" | "arxiv")
        {
            assert!(!host.terms_read_on.is_empty(), "{} has no date", host.id);
        }
    }
}

#[test]
fn a_log_line_about_a_lookup_carries_no_content_of_the_person() {
    let mut files = Vec::new();
    rust_files(&src().join("resolvers"), &mut files);
    rust_files(&src().join("integrity"), &mut files);
    let content_words = [
        "url", "title", "doi", "email", "author", "query", "name", "body", "text", "header",
        "token", "key",
    ];
    for path in files {
        let code = production_code(&path);
        let mut at = 0;
        while let Some(found) = code[at..].find("log::") {
            let start = at + found;
            let end = code[start..]
                .find(");")
                .map_or(code.len(), |e| start + e + 2);
            let call = &code[start..end];
            let placeholders: Vec<&str> = call
                .split('{')
                .skip(1)
                .filter_map(|p| p.split('}').next())
                .collect();
            for placeholder in &placeholders {
                let word = placeholder
                    .split(':')
                    .next()
                    .unwrap_or("")
                    .to_ascii_lowercase();
                assert!(
                    !content_words.iter().any(|w| word.contains(w)),
                    "{} logs `{placeholder}`; a log line may hold only the service, the kind, \
                     the status and the time:\n{call}",
                    path.display()
                );
            }
            at = end;
        }
    }
}

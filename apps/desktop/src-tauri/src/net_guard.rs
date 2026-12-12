// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Requests to addresses that other people wrote.
//!
//! A reference, a captured page or a lookup answer can name any address. A request to it must not
//! reach this computer or the person's own network (their router, a printer, a service listening
//! on loopback), and a download must not be able to fill the memory or the disk. This is the one
//! place those rules live.

use std::net::IpAddr;
use std::sync::Arc;
use std::time::Duration;

use url::{Host, Url};

use crate::error::AppError;
use crate::resolvers::transport::user_agent;

/// The largest PDF the app downloads.
pub const MAX_PDF_BYTES: u64 = 50 * 1024 * 1024;
/// The longest a PDF download may take, redirects included.
pub const PDF_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_REDIRECTS: usize = 5;

/// Whether an address points at this computer or the local network, going by the address itself.
/// A name that only resolves to one is caught by [`PublicNames`].
pub fn is_local(url: &Url) -> bool {
    match url.host() {
        Some(Host::Domain(name)) => {
            let name = name.trim_end_matches('.').to_ascii_lowercase();
            !name.contains('.')
                || [".localhost", ".local", ".internal", ".lan", ".home.arpa"]
                    .iter()
                    .any(|end| name.ends_with(end))
        }
        Some(Host::Ipv4(ip)) => is_local_ip(IpAddr::V4(ip)),
        Some(Host::Ipv6(ip)) => is_local_ip(IpAddr::V6(ip)),
        None => true,
    }
}

pub fn is_local_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let octets = v4.octets();
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_broadcast()
                || v4.is_multicast()
                // "This network" (0.0.0.0/8), which reaches this computer on some systems.
                || octets[0] == 0
                // Reserved (240.0.0.0/4).
                || octets[0] >= 240
                // Shared address space used inside some networks (100.64.0.0/10).
                || (octets[0] == 100 && (64..128).contains(&octets[1]))
                // Protocol assignments and benchmarking, not public hosts.
                || (octets[0] == 192 && octets[1] == 0 && octets[2] == 0)
                || (octets[0] == 198 && (octets[1] == 18 || octets[1] == 19))
        }
        IpAddr::V6(v6) => {
            let segments = v6.segments();
            let first = segments[0];
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || (first & 0xfe00) == 0xfc00
                || (first & 0xffc0) == 0xfe80
                // Old site-local addresses.
                || (first & 0xffc0) == 0xfec0
                // An IPv4 address written inside an IPv6 one: mapped, translated (NAT64) or
                // tunnelled (6to4) must pass the IPv4 rules.
                || v6
                    .to_ipv4_mapped()
                    .or_else(|| v6.to_ipv4())
                    .is_some_and(|v4| is_local_ip(IpAddr::V4(v4)))
                || (first == 0x0064 && segments[1] == 0xff9b && is_local_ip(embedded_v4(segments[6], segments[7])))
                || (first == 0x2002 && is_local_ip(embedded_v4(segments[1], segments[2])))
        }
    }
}

fn embedded_v4(high: u16, low: u16) -> IpAddr {
    let [a, b] = high.to_be_bytes();
    let [c, d] = low.to_be_bytes();
    IpAddr::V4(std::net::Ipv4Addr::new(a, b, c, d))
}

/// Looks a name up and drops every address on this computer or network. A name that looks public
/// but points inside (or a redirect to one) is then never connected to: with nothing public behind
/// it the lookup fails.
pub struct PublicNames;

impl reqwest::dns::Resolve for PublicNames {
    fn resolve(&self, name: reqwest::dns::Name) -> reqwest::dns::Resolving {
        let host = name.as_str().to_string();
        Box::pin(async move {
            let found = tokio::task::spawn_blocking(move || {
                std::net::ToSocketAddrs::to_socket_addrs(&(host.as_str(), 0))
                    .map(|found| found.collect::<Vec<_>>())
            })
            .await??;
            let public: Vec<std::net::SocketAddr> = found
                .into_iter()
                .filter(|address| !is_local_ip(address.ip()))
                .collect();
            if public.is_empty() {
                return Err("this name points to this computer or network".into());
            }
            Ok::<reqwest::dns::Addrs, Box<dyn std::error::Error + Send + Sync>>(Box::new(
                public.into_iter(),
            ))
        })
    }
}

/// What a download may do. The app uses [`Rules::default`]; only tests relax it, to talk to a
/// server on this computer.
#[derive(Debug, Clone, Copy)]
pub struct Rules {
    pub max_bytes: u64,
    pub timeout: Duration,
    #[cfg(test)]
    pub allow_loopback_http: bool,
}

impl Default for Rules {
    fn default() -> Self {
        Self {
            max_bytes: MAX_PDF_BYTES,
            timeout: PDF_TIMEOUT,
            #[cfg(test)]
            allow_loopback_http: false,
        }
    }
}

impl Rules {
    /// Whether a download may ask for `url`: `https`, to a public host.
    fn allows(&self, url: &Url) -> bool {
        #[cfg(test)]
        if self.allow_loopback_http && url.scheme() == "http" && url.host_str() == Some("127.0.0.1")
        {
            return true;
        }
        url.scheme() == "https"
            && url.username().is_empty()
            && url.password().is_none()
            && !is_local(url)
    }
}

fn refused() -> AppError {
    AppError::Validation("Notebarn only downloads PDFs from public https addresses.".to_string())
}

fn too_large() -> AppError {
    AppError::Validation("That PDF is too large to download.".to_string())
}

fn failed() -> AppError {
    AppError::Internal("The PDF could not be downloaded".to_string())
}

/// Whether the bytes start like a PDF. The format allows a little junk before the header.
pub fn looks_like_pdf(bytes: &[u8]) -> bool {
    bytes[..bytes.len().min(1024)]
        .windows(5)
        .any(|window| window == b"%PDF-")
}

/// Downloads a PDF from an address somebody else wrote. No cookies, no referrer.
pub async fn download_pdf(address: &str, rules: Rules) -> Result<Vec<u8>, AppError> {
    let url = Url::parse(address.trim()).map_err(|_| refused())?;
    if !rules.allows(&url) {
        return Err(refused());
    }

    // Every redirect must pass the same rules as the first address.
    let redirects = reqwest::redirect::Policy::custom(move |attempt| {
        if attempt.previous().len() > MAX_REDIRECTS || !rules.allows(attempt.url()) {
            attempt.error("redirect refused")
        } else {
            attempt.follow()
        }
    });
    let client = reqwest::Client::builder()
        .user_agent(user_agent(""))
        .timeout(rules.timeout)
        .redirect(redirects)
        .referer(false)
        .dns_resolver(Arc::new(PublicNames))
        .build()
        .map_err(|_| failed())?;

    let mut response = client.get(url).send().await.map_err(|_| failed())?;
    if !response.status().is_success() {
        return Err(failed());
    }
    if response
        .content_length()
        .is_some_and(|length| length > rules.max_bytes)
    {
        return Err(too_large());
    }

    // The length header can be missing or wrong, so count what arrives.
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| failed())? {
        if bytes.len() as u64 + chunk.len() as u64 > rules.max_bytes {
            return Err(too_large());
        }
        bytes.extend_from_slice(&chunk);
    }
    if !looks_like_pdf(&bytes) {
        return Err(AppError::Validation(
            "That address did not give a PDF.".to_string(),
        ));
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fetch(address: &str, rules: Rules) -> Result<Vec<u8>, AppError> {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
            .block_on(download_pdf(address, rules))
    }

    fn why(result: Result<Vec<u8>, AppError>) -> String {
        result.expect_err("refused").to_string()
    }

    #[test]
    fn anything_but_a_public_https_address_is_refused_before_any_request() {
        for address in [
            "http://example.com/a.pdf",
            "file:///C:/secret.pdf",
            "ftp://example.com/a.pdf",
            "data:application/pdf;base64,JVBERi0=",
            "https://localhost/a.pdf",
            "https://127.0.0.1/a.pdf",
            "https://127.1/a.pdf",
            "https://2130706433/a.pdf",
            "https://0.0.0.0/a.pdf",
            "https://10.0.0.8/a.pdf",
            "https://172.16.4.2/a.pdf",
            "https://192.168.1.1/a.pdf",
            "https://169.254.169.254/latest/meta-data",
            "https://100.64.0.1/a.pdf",
            "https://[::1]/a.pdf",
            "https://[fe80::1]/a.pdf",
            "https://[fd00::1]/a.pdf",
            "https://[::ffff:192.168.1.1]/a.pdf",
            "https://[64:ff9b::c0a8:101]/a.pdf",
            "https://[2002:c0a8:101::1]/a.pdf",
            "https://printer/a.pdf",
            "https://nas.local/a.pdf",
            "https://user:secret@example.com/a.pdf", // trufflehog:ignore (made-up, a refused address)
            "not an address",
        ] {
            assert!(
                why(fetch(address, Rules::default())).contains("public https"),
                "{address}"
            );
        }
    }

    #[test]
    fn public_addresses_are_not_mistaken_for_local_ones() {
        for address in [
            "https://arxiv.org/pdf/1706.03762",
            "https://93.184.216.34/a.pdf",
            "https://[2606:2800:220:1:248:1893:25c8:1946]/a.pdf",
        ] {
            assert!(
                Rules::default().allows(&Url::parse(address).unwrap()),
                "{address}"
            );
        }
    }

    /// A canned answer: status, headers and body.
    type Answer = (u16, Vec<(&'static str, String)>, Vec<u8>);

    /// Serves one canned answer per request on this computer, and says where.
    fn serve(answers: Vec<Answer>) -> String {
        let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
        let port = server.server_addr().to_ip().unwrap().port();
        std::thread::spawn(move || {
            for (status, headers, body) in answers {
                let Ok(request) = server.recv() else { return };
                let mut response = tiny_http::Response::from_data(body).with_status_code(status);
                for (name, value) in headers {
                    response.add_header(
                        tiny_http::Header::from_bytes(name.as_bytes(), value.as_bytes()).unwrap(),
                    );
                }
                let _ = request.respond(response);
            }
        });
        format!("http://127.0.0.1:{port}/a.pdf")
    }

    fn local_rules(max_bytes: u64) -> Rules {
        Rules {
            max_bytes,
            allow_loopback_http: true,
            ..Rules::default()
        }
    }

    #[test]
    fn a_pdf_within_the_limit_arrives() {
        let address = serve(vec![(200, vec![], b"%PDF-1.7\nhello".to_vec())]);
        assert_eq!(fetch(&address, local_rules(1000)).unwrap().len(), 14);
    }

    #[test]
    fn too_many_bytes_and_non_pdfs_are_refused() {
        let big = [b"%PDF-1.7\n".as_slice(), &vec![b'a'; 5000]].concat();
        let address = serve(vec![(200, vec![], big)]);
        assert!(why(fetch(&address, local_rules(1000))).contains("too large"));

        let address = serve(vec![(200, vec![], b"<html>not a paper</html>".to_vec())]);
        assert!(why(fetch(&address, local_rules(1000))).contains("did not give a PDF"));
    }

    #[test]
    fn a_redirect_into_the_local_network_is_not_followed() {
        for target in [
            "http://192.168.1.1/a.pdf",
            "https://192.168.1.1/a.pdf",
            "file:///C:/secret.pdf",
        ] {
            let address = serve(vec![(
                302,
                vec![("Location", target.to_string())],
                Vec::new(),
            )]);
            assert!(fetch(&address, local_rules(1000)).is_err(), "{target}");
        }
    }

    #[test]
    fn a_server_that_never_answers_is_given_up_on() {
        let silent = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = silent.local_addr().unwrap().port();
        let rules = Rules {
            timeout: Duration::from_millis(500),
            ..local_rules(1000)
        };
        let start = std::time::Instant::now();
        assert!(fetch(&format!("http://127.0.0.1:{port}/a.pdf"), rules).is_err());
        assert!(start.elapsed() < Duration::from_secs(10));
    }
}

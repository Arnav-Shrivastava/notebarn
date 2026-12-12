// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum IdentifierKind {
    Doi,
    Arxiv,
    Pmid,
    Pmcid,
    Isbn,
    Url,
}

impl IdentifierKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Doi => "doi",
            Self::Arxiv => "arxiv",
            Self::Pmid => "pmid",
            Self::Pmcid => "pmcid",
            Self::Isbn => "isbn",
            Self::Url => "url",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ParsedIdentifier {
    pub kind: IdentifierKind,
    pub raw: String,
    pub normalized: String,
    pub canonical_url: Option<String>,
}

/// Validates ISBN-10 with standard modulo-11 checksum (weights 10 down to 1).
pub fn validate_isbn10(raw: &str) -> bool {
    let clean: String = raw
        .chars()
        .filter(|c| c.is_ascii_digit() || *c == 'X' || *c == 'x')
        .collect();
    if clean.len() != 10 {
        return false;
    }
    let chars: Vec<char> = clean.chars().collect();
    let mut sum = 0;
    for (i, &ch) in chars[0..9].iter().enumerate() {
        if let Some(digit) = ch.to_digit(10) {
            sum += (10 - i as u32) * digit;
        } else {
            return false;
        }
    }
    let check_val = match chars[9] {
        'X' | 'x' => 10,
        d if d.is_ascii_digit() => d.to_digit(10).unwrap(),
        _ => return false,
    };
    sum += check_val;
    sum % 11 == 0
}

/// Validates ISBN-13 with EAN modulo-10 checksum (alternate weights 1 and 3).
pub fn validate_isbn13(raw: &str) -> bool {
    let clean: String = raw.chars().filter(|c| c.is_ascii_digit()).collect();
    if clean.len() != 13 {
        return false;
    }
    if !clean.starts_with("978") && !clean.starts_with("979") {
        return false;
    }
    let mut sum = 0;
    for (i, ch) in clean.chars().enumerate() {
        if let Some(digit) = ch.to_digit(10) {
            let weight = if i % 2 == 0 { 1 } else { 3 };
            sum += weight * digit;
        } else {
            return false;
        }
    }
    sum % 10 == 0
}

/// Converts a valid ISBN-10 to an ISBN-13.
pub fn isbn10_to_isbn13(isbn10: &str) -> Option<String> {
    if !validate_isbn10(isbn10) {
        return None;
    }
    let clean: String = isbn10
        .chars()
        .filter(|c| c.is_ascii_digit() || *c == 'X' || *c == 'x')
        .collect();
    let prefix = format!("978{}", &clean[0..9]);
    let mut sum = 0;
    for (i, ch) in prefix.chars().enumerate() {
        let digit = ch.to_digit(10)?;
        let weight = if i % 2 == 0 { 1 } else { 3 };
        sum += weight * digit;
    }
    let remainder = sum % 10;
    let check_digit = if remainder == 0 { 0 } else { 10 - remainder };
    Some(format!("{}{}", prefix, check_digit))
}

fn clean_trailing_punctuation(s: &str) -> &str {
    s.trim_end_matches(['.', ',', ';', ')', ']', '>'])
}

fn decode_percent(s: &str) -> String {
    let mut res = String::with_capacity(s.len());
    let bytes = s.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex_str) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(byte) = u8::from_str_radix(hex_str, 16) {
                    res.push(byte as char);
                    i += 3;
                    continue;
                }
            }
        }
        res.push(bytes[i] as char);
        i += 1;
    }
    res
}

/// Tries to parse a string as a DOI.
pub fn parse_doi(raw: &str) -> Option<ParsedIdentifier> {
    let trimmed = clean_trailing_punctuation(raw.trim());
    let decoded = decode_percent(trimmed);
    let mut candidate = decoded.as_str();

    // Strip common URL / protocol prefixes
    let prefixes = [
        "https://doi.org/",
        "http://doi.org/",
        "https://dx.doi.org/",
        "http://dx.doi.org/",
        "http://handle.net/",
        "https://handle.net/",
        "doi:",
        "DOI:",
    ];

    for prefix in prefixes {
        if let Some(stripped) = candidate.strip_prefix(prefix) {
            candidate = stripped.trim();
            break;
        }
    }

    // Sometimes query parameters or fragments are attached
    if let Some((base, _)) = candidate.split_once('?') {
        candidate = base.trim();
    }
    if let Some((base, _)) = candidate.split_once('#') {
        candidate = base.trim();
    }

    // A valid DOI prefix starts with 10. and has at least 4 digits
    if let Some(idx) = candidate.find("10.") {
        let sub = &candidate[idx..];
        // Must match 10.\d{4,9}/.+
        let parts: Vec<&str> = sub.splitn(2, '/').collect();
        if parts.len() == 2 {
            let registrant = parts[0];
            let suffix = parts[1].trim();
            if registrant.len() >= 6
                && registrant[3..].chars().all(|c| c.is_ascii_digit())
                && !suffix.is_empty()
            {
                let clean_suffix = clean_trailing_punctuation(suffix);
                let normalized = format!(
                    "{}/{}",
                    registrant.to_lowercase(),
                    clean_suffix.to_lowercase()
                );
                return Some(ParsedIdentifier {
                    kind: IdentifierKind::Doi,
                    raw: raw.trim().to_string(),
                    canonical_url: Some(format!("https://doi.org/{}", normalized)),
                    normalized,
                });
            }
        }
    }

    None
}

/// Tries to parse a string as an arXiv ID.
pub fn parse_arxiv(raw: &str) -> Option<ParsedIdentifier> {
    let trimmed = clean_trailing_punctuation(raw.trim());
    let mut candidate = trimmed;

    let prefixes = [
        "https://arxiv.org/abs/",
        "http://arxiv.org/abs/",
        "https://arxiv.org/pdf/",
        "http://arxiv.org/pdf/",
        "arxiv:",
        "arXiv:",
        "ARXIV:",
    ];

    for prefix in prefixes {
        if let Some(stripped) = candidate.strip_prefix(prefix) {
            candidate = stripped.trim();
            break;
        }
    }

    if let Some(stripped) = candidate.strip_suffix(".pdf") {
        candidate = stripped.trim();
    }

    // Strip trailing query/hash
    if let Some((base, _)) = candidate.split_once('?') {
        candidate = base.trim();
    }
    if let Some((base, _)) = candidate.split_once('#') {
        candidate = base.trim();
    }

    // 1. New arXiv format: YYMM.NNNNN[vV] (e.g., 2301.12345, 0704.0001, 1501.00001v2)
    let parts: Vec<&str> = candidate.split('.').collect();
    if parts.len() == 2 {
        let yymm = parts[0];
        let num_and_ver = parts[1];
        if (yymm.len() == 4 || yymm.len() == 5) && yymm.chars().all(|c| c.is_ascii_digit()) {
            let num: String = num_and_ver
                .chars()
                .take_while(|c| c.is_ascii_digit())
                .collect();
            if num.len() >= 4 && num.len() <= 5 {
                let normalized = candidate.to_lowercase();
                return Some(ParsedIdentifier {
                    kind: IdentifierKind::Arxiv,
                    raw: raw.trim().to_string(),
                    canonical_url: Some(format!("https://arxiv.org/abs/{}", normalized)),
                    normalized,
                });
            }
        }
    }

    // 2. Old / legacy format: archive.sub/YYMMNNN or archive/YYMMNNN (e.g. math/0211159, hep-th/9912001, math.RT/0309136)
    if candidate.contains('/') {
        let parts: Vec<&str> = candidate.splitn(2, '/').collect();
        let archive = parts[0];
        let num = parts[1];
        if !archive.is_empty() && num.len() >= 7 {
            let digits_part: String = num.chars().take_while(|c| c.is_ascii_digit()).collect();
            if digits_part.len() == 7 {
                let normalized = candidate.to_lowercase();
                return Some(ParsedIdentifier {
                    kind: IdentifierKind::Arxiv,
                    raw: raw.trim().to_string(),
                    canonical_url: Some(format!("https://arxiv.org/abs/{}", normalized)),
                    normalized,
                });
            }
        }
    }

    None
}

/// Tries to parse a string as a PubMed identifier (PMID or PMCID).
pub fn parse_pubmed(raw: &str) -> Option<ParsedIdentifier> {
    let trimmed = clean_trailing_punctuation(raw.trim());
    let mut candidate = trimmed;

    let prefixes = [
        "https://pubmed.ncbi.nlm.nih.gov/",
        "http://pubmed.ncbi.nlm.nih.gov/",
        "https://www.ncbi.nlm.nih.gov/pmc/articles/",
        "http://www.ncbi.nlm.nih.gov/pmc/articles/",
        "pmid:",
        "PMID:",
        "pmcid:",
        "PMCID:",
        "PMC:",
        "pmc:",
    ];

    for prefix in prefixes {
        if let Some(stripped) = candidate.strip_prefix(prefix) {
            candidate = stripped.trim();
            break;
        }
    }

    // Strip trailing slashes or queries
    candidate = candidate.trim_matches('/');
    if let Some((base, _)) = candidate.split_once('?') {
        candidate = base.trim().trim_matches('/');
    }

    // Check for PMCID
    if candidate.to_uppercase().starts_with("PMC") {
        let digits: String = candidate[3..]
            .chars()
            .filter(|c| c.is_ascii_digit())
            .collect();
        if !digits.is_empty() {
            let normalized = format!("PMC{}", digits);
            return Some(ParsedIdentifier {
                kind: IdentifierKind::Pmcid,
                raw: raw.trim().to_string(),
                canonical_url: Some(format!(
                    "https://www.ncbi.nlm.nih.gov/pmc/articles/{}/",
                    normalized
                )),
                normalized,
            });
        }
    }

    // Check for PMID (1 to 9 digits)
    let digits: String = candidate.chars().filter(|c| c.is_ascii_digit()).collect();
    if !digits.is_empty()
        && digits.len() <= 9
        && (candidate.chars().all(|c| c.is_ascii_digit())
            || raw.to_lowercase().contains("pmid")
            || raw.contains("pubmed.ncbi.nlm.nih.gov"))
    {
        return Some(ParsedIdentifier {
            kind: IdentifierKind::Pmid,
            raw: raw.trim().to_string(),
            canonical_url: Some(format!("https://pubmed.ncbi.nlm.nih.gov/{}/", digits)),
            normalized: digits,
        });
    }

    None
}

/// Tries to parse a string as an ISBN (10 or 13).
pub fn parse_isbn(raw: &str) -> Option<ParsedIdentifier> {
    let trimmed = clean_trailing_punctuation(raw.trim());
    let mut candidate = trimmed;

    let prefixes = [
        "isbn-13:", "isbn-10:", "isbn13:", "isbn10:", "isbn:", "ISBN:", "ISBN-13:", "ISBN-10:",
    ];
    for prefix in prefixes {
        if let Some(stripped) = candidate.strip_prefix(prefix) {
            candidate = stripped.trim();
            break;
        }
    }

    let clean: String = candidate
        .chars()
        .filter(|c| c.is_ascii_digit() || *c == 'X' || *c == 'x')
        .collect();

    if clean.len() == 13 && validate_isbn13(&clean) {
        return Some(ParsedIdentifier {
            kind: IdentifierKind::Isbn,
            raw: raw.trim().to_string(),
            canonical_url: None,
            normalized: clean,
        });
    }

    if clean.len() == 10 && validate_isbn10(&clean) {
        let isbn13 = isbn10_to_isbn13(&clean).unwrap_or_else(|| clean.to_uppercase());
        return Some(ParsedIdentifier {
            kind: IdentifierKind::Isbn,
            raw: raw.trim().to_string(),
            canonical_url: None,
            normalized: isbn13,
        });
    }

    None
}

/// Parses an arbitrary user input string, detecting whether it is a DOI, arXiv ID, PMID/PMCID, ISBN, or general URL.
pub fn parse_identifier(input: &str) -> Option<ParsedIdentifier> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return None;
    }

    // 1. Check for DOI (URL or string)
    if let Some(parsed) = parse_doi(trimmed) {
        return Some(parsed);
    }

    // 2. Check for arXiv (URL or string)
    if let Some(parsed) = parse_arxiv(trimmed) {
        return Some(parsed);
    }

    // 3. Check for PubMed / PMCID
    if let Some(parsed) = parse_pubmed(trimmed) {
        return Some(parsed);
    }

    // 4. Check for ISBN
    if let Some(parsed) = parse_isbn(trimmed) {
        return Some(parsed);
    }

    // 5. If it's a generic web URL
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        if let Ok(parsed_url) = url::Url::parse(trimmed) {
            return Some(ParsedIdentifier {
                kind: IdentifierKind::Url,
                raw: trimmed.to_string(),
                normalized: parsed_url.to_string(),
                canonical_url: Some(parsed_url.to_string()),
            });
        }
    }

    None
}

/// Helper that replaces models::reference::normalize_identifier with robust parsing.
pub fn normalize_identifier(identifier_type: &str, raw: &str) -> String {
    let trimmed = raw.trim();
    match identifier_type.to_lowercase().as_str() {
        "doi" => parse_doi(trimmed)
            .map(|p| p.normalized)
            .unwrap_or_else(|| trimmed.to_lowercase()),
        "arxiv" => parse_arxiv(trimmed)
            .map(|p| p.normalized)
            .unwrap_or_else(|| trimmed.to_lowercase()),
        "pmid" => parse_pubmed(trimmed)
            .filter(|p| p.kind == IdentifierKind::Pmid)
            .map(|p| p.normalized)
            .unwrap_or_else(|| trimmed.chars().filter(|c| c.is_ascii_digit()).collect()),
        "pmcid" => parse_pubmed(trimmed)
            .filter(|p| p.kind == IdentifierKind::Pmcid)
            .map(|p| p.normalized)
            .unwrap_or_else(|| trimmed.to_uppercase()),
        "isbn" => parse_isbn(trimmed)
            .map(|p| p.normalized)
            .unwrap_or_else(|| {
                trimmed
                    .chars()
                    .filter(|c| c.is_ascii_digit() || *c == 'X' || *c == 'x')
                    .collect::<String>()
                    .to_uppercase()
            }),
        _ => trimmed.to_lowercase(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_doi_parsing_various_formats() {
        let cases = [
            ("10.1038/nature12373", "10.1038/nature12373"),
            ("doi:10.1038/nature12373", "10.1038/nature12373"),
            ("DOI:10.1038/NATURE12373", "10.1038/nature12373"),
            ("https://doi.org/10.1038/nature12373", "10.1038/nature12373"),
            (
                "http://dx.doi.org/10.1038/nature12373",
                "10.1038/nature12373",
            ),
            ("https://doi.org/10.1000%2F182", "10.1000/182"),
            ("10.1145/3359591.3359737.", "10.1145/3359591.3359737"),
            (
                "https://doi.org/10.1038/s41586-020-2649-2?utm_source=feed",
                "10.1038/s41586-020-2649-2",
            ),
        ];

        for (input, expected) in cases {
            let parsed =
                parse_identifier(input).unwrap_or_else(|| panic!("Failed to parse DOI {}", input));
            assert_eq!(parsed.kind, IdentifierKind::Doi);
            assert_eq!(parsed.normalized, expected);
            assert_eq!(
                parsed.canonical_url,
                Some(format!("https://doi.org/{}", expected))
            );
        }
    }

    #[test]
    fn test_arxiv_parsing_new_and_old() {
        let cases = [
            ("2301.12345", "2301.12345"),
            ("arXiv:2301.12345v2", "2301.12345v2"),
            ("https://arxiv.org/abs/2301.12345", "2301.12345"),
            ("https://arxiv.org/pdf/2301.12345.pdf", "2301.12345"),
            ("hep-th/9912001", "hep-th/9912001"),
            ("arxiv:math.RT/0309136", "math.rt/0309136"),
            (
                "https://arxiv.org/abs/quant-ph/0612012v1",
                "quant-ph/0612012v1",
            ),
        ];

        for (input, expected) in cases {
            let parsed = parse_identifier(input)
                .unwrap_or_else(|| panic!("Failed to parse arXiv {}", input));
            assert_eq!(parsed.kind, IdentifierKind::Arxiv);
            assert_eq!(parsed.normalized, expected);
        }
    }

    #[test]
    fn test_pubmed_parsing() {
        let cases = [
            ("33242416", IdentifierKind::Pmid, "33242416"),
            ("PMID: 33242416", IdentifierKind::Pmid, "33242416"),
            (
                "https://pubmed.ncbi.nlm.nih.gov/33242416/",
                IdentifierKind::Pmid,
                "33242416",
            ),
            ("PMC7686884", IdentifierKind::Pmcid, "PMC7686884"),
            (
                "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7686884/",
                IdentifierKind::Pmcid,
                "PMC7686884",
            ),
        ];

        for (input, kind, expected) in cases {
            let parsed = parse_identifier(input)
                .unwrap_or_else(|| panic!("Failed to parse PubMed {}", input));
            assert_eq!(parsed.kind, kind);
            assert_eq!(parsed.normalized, expected);
        }
    }

    #[test]
    fn test_isbn_parsing_and_checksums() {
        // Valid ISBN-10 with number check digit
        assert!(validate_isbn10("0-306-40615-2"));
        // Valid ISBN-10 with 'X' check digit
        assert!(validate_isbn10("0-8044-2957-X"));
        // Invalid ISBN-10
        assert!(!validate_isbn10("0-306-40615-3"));

        // Valid ISBN-13
        assert!(validate_isbn13("978-0-306-40615-7"));
        assert!(validate_isbn13("978-3-16-148410-0"));
        // Invalid ISBN-13
        assert!(!validate_isbn13("978-3-16-148410-1"));

        // Conversion
        let converted = isbn10_to_isbn13("0-306-40615-2").unwrap();
        assert_eq!(converted, "9780306406157");

        // Parse identifier
        let parsed = parse_identifier("ISBN 978-0-306-40615-7").unwrap();
        assert_eq!(parsed.kind, IdentifierKind::Isbn);
        assert_eq!(parsed.normalized, "9780306406157");

        let parsed10 = parse_identifier("0-8044-2957-X").unwrap();
        assert_eq!(parsed10.kind, IdentifierKind::Isbn);
        assert_eq!(parsed10.normalized, "9780804429573");
    }

    #[test]
    fn test_arbitrary_url_fallback() {
        let parsed = parse_identifier("https://example.com/research-paper").unwrap();
        assert_eq!(parsed.kind, IdentifierKind::Url);
        assert_eq!(parsed.normalized, "https://example.com/research-paper");
    }
}

// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

const BASE_DIGITS: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
pub const START_KEY: &str = "a0";

pub struct FractionalIndex;

impl FractionalIndex {
    pub fn midpoint(prev: Option<&str>, next: Option<&str>) -> String {
        match (prev, next) {
            (None, None) => START_KEY.to_string(),
            (None, Some(next)) => Self::before(next),
            (Some(prev), None) => Self::after(prev),
            (Some(prev), Some(next)) => {
                if prev >= next {
                    return Self::after(prev);
                }
                Self::between(prev, next)
            }
        }
    }

    fn after(prev: &str) -> String {
        if prev.is_empty() {
            return START_KEY.to_string();
        }
        let bytes = prev.as_bytes();
        let last_char = bytes[bytes.len() - 1];
        if let Some(idx) = BASE_DIGITS.iter().position(|&c| c == last_char) {
            if idx < BASE_DIGITS.len() - 1 {
                let mut res = prev[..prev.len() - 1].to_string();
                res.push(BASE_DIGITS[idx + 1] as char);
                return res;
            }
        }
        format!("{prev}i")
    }

    fn before(next: &str) -> String {
        if next.is_empty() {
            return START_KEY.to_string();
        }
        let first_char = next.as_bytes()[0];
        if let Some(idx) = BASE_DIGITS.iter().position(|&c| c == first_char) {
            if idx > 1 {
                let mid_char = BASE_DIGITS[idx / 2] as char;
                return format!("{mid_char}0");
            }
        }
        format!("0{next}")
    }

    fn between(prev: &str, next: &str) -> String {
        let prev_bytes = prev.as_bytes();
        let next_bytes = next.as_bytes();
        let mut i = 0;
        while i < prev_bytes.len() && i < next_bytes.len() && prev_bytes[i] == next_bytes[i] {
            i += 1;
        }

        let common_prefix = &prev[..i];
        let prev_char = if i < prev_bytes.len() {
            prev_bytes[i]
        } else {
            b'0'
        };
        let next_char = if i < next_bytes.len() {
            next_bytes[i]
        } else {
            BASE_DIGITS[BASE_DIGITS.len() - 1]
        };

        let prev_idx = BASE_DIGITS
            .iter()
            .position(|&c| c == prev_char)
            .unwrap_or(0);
        let next_idx = BASE_DIGITS
            .iter()
            .position(|&c| c == next_char)
            .unwrap_or(BASE_DIGITS.len() - 1);

        if next_idx > prev_idx + 1 {
            let mid_idx = (prev_idx + next_idx) / 2;
            let mut res = common_prefix.to_string();
            res.push(BASE_DIGITS[mid_idx] as char);
            return res;
        }

        format!("{prev}i")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_fractional_midpoint_ordering() {
        let p0 = START_KEY;
        let p1 = FractionalIndex::midpoint(Some(p0), None);
        assert!(p0 < p1.as_str());

        let p_mid = FractionalIndex::midpoint(Some(p0), Some(&p1));
        assert!(p0 < p_mid.as_str());
        assert!(p_mid.as_str() < p1.as_str());

        let p_before = FractionalIndex::midpoint(None, Some(p0));
        assert!(p_before.as_str() < p0);
    }
}

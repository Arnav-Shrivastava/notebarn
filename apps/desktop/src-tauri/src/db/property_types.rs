// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Property types of the database engine: which settings each type accepts and how a cell value
//! is validated and normalised before it is stored in `row.values_json`.
//!
//! Cell shapes are documented in `docs/database-engine.md`.

use crate::error::AppError;
use crate::identifiers::parse_doi;
use chrono::{DateTime, NaiveDate, NaiveDateTime};
use serde_json::{json, Map, Value};
use std::collections::HashSet;

/// Option colours; each maps to the `--hl-<name>-bg` design tokens.
pub const COLOR_TOKENS: [&str; 10] = [
    "default", "gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red",
];

const MAX_TEXT_BYTES: usize = 200_000;
const MAX_OPTIONS: usize = 200;
const MAX_FILES: usize = 100;
const STATUS_GROUPS: [&str; 3] = ["todo", "in_progress", "done"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PropertyKind {
    Title,
    Text,
    Number,
    Select,
    MultiSelect,
    Status,
    Date,
    Checkbox,
    Url,
    Email,
    Phone,
    Files,
    CreatedTime,
    LastEditedTime,
    Id,
    Relation,
    Rollup,
    Formula,
    Citation,
    PageRange,
    Doi,
    Rating,
}

impl PropertyKind {
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        Ok(match raw {
            "title" => Self::Title,
            "text" => Self::Text,
            "number" => Self::Number,
            "select" => Self::Select,
            "multi_select" => Self::MultiSelect,
            "status" => Self::Status,
            "date" => Self::Date,
            "checkbox" => Self::Checkbox,
            "url" => Self::Url,
            "email" => Self::Email,
            "phone" => Self::Phone,
            "files" => Self::Files,
            "created_time" => Self::CreatedTime,
            "last_edited_time" => Self::LastEditedTime,
            "id" => Self::Id,
            "relation" => Self::Relation,
            "rollup" => Self::Rollup,
            "formula" => Self::Formula,
            "citation" => Self::Citation,
            "page_range" => Self::PageRange,
            "doi" => Self::Doi,
            "rating" => Self::Rating,
            other => {
                return Err(AppError::Validation(format!(
                    "Unknown property type '{other}'. Choose one of: title, text, number, select, multi_select, status, date, checkbox, url, email, phone, files, created_time, last_edited_time, id, relation, rollup, formula, citation, page_range, doi, rating."
                )))
            }
        })
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Title => "title",
            Self::Text => "text",
            Self::Number => "number",
            Self::Select => "select",
            Self::MultiSelect => "multi_select",
            Self::Status => "status",
            Self::Date => "date",
            Self::Checkbox => "checkbox",
            Self::Url => "url",
            Self::Email => "email",
            Self::Phone => "phone",
            Self::Files => "files",
            Self::CreatedTime => "created_time",
            Self::LastEditedTime => "last_edited_time",
            Self::Id => "id",
            Self::Relation => "relation",
            Self::Rollup => "rollup",
            Self::Formula => "formula",
            Self::Citation => "citation",
            Self::PageRange => "page_range",
            Self::Doi => "doi",
            Self::Rating => "rating",
        }
    }

    /// Types whose value is derived by the engine and can never be written by the user.
    pub fn is_computed(self) -> bool {
        matches!(
            self,
            Self::CreatedTime
                | Self::LastEditedTime
                | Self::Id
                | Self::Relation
                | Self::Rollup
                | Self::Formula
        )
    }

    /// Types that keep a list of choices in their settings.
    pub fn has_options(self) -> bool {
        matches!(self, Self::Select | Self::MultiSelect | Self::Status)
    }
}

fn invalid(message: impl Into<String>) -> AppError {
    AppError::Validation(message.into())
}

fn parse_config_object(config: Option<&str>) -> Result<Map<String, Value>, AppError> {
    match config.map(str::trim).filter(|c| !c.is_empty()) {
        None => Ok(Map::new()),
        Some(raw) => match serde_json::from_str::<Value>(raw) {
            Ok(Value::Object(map)) => Ok(map),
            _ => Err(invalid(
                "Property settings must be a JSON object. Check the settings and try again.",
            )),
        },
    }
}

fn default_status_options() -> Value {
    json!([
        {"id": "not-started", "name": "Not started", "color": "gray", "group": "todo"},
        {"id": "in-progress", "name": "In progress", "color": "blue", "group": "in_progress"},
        {"id": "done", "name": "Done", "color": "green", "group": "done"},
    ])
}

fn normalize_options(kind: PropertyKind, options: &Value) -> Result<Value, AppError> {
    let list = options
        .as_array()
        .ok_or_else(|| invalid("Options must be a list."))?;
    if list.len() > MAX_OPTIONS {
        return Err(invalid(format!(
            "A property can have at most {MAX_OPTIONS} options."
        )));
    }
    let mut ids = HashSet::new();
    let mut names = HashSet::new();
    let mut out = Vec::with_capacity(list.len());
    for option in list {
        let obj = option
            .as_object()
            .ok_or_else(|| invalid("Each option must be an object with a name."))?;
        let name = obj
            .get("name")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|n| !n.is_empty())
            .ok_or_else(|| invalid("Every option needs a name."))?;
        let id = obj
            .get("id")
            .and_then(Value::as_str)
            .map(str::to_string)
            .unwrap_or_else(crate::models::generate_uuidv7);
        let color = obj
            .get("color")
            .and_then(Value::as_str)
            .unwrap_or("default");
        if !COLOR_TOKENS.contains(&color) {
            return Err(invalid(format!(
                "Unknown option color '{color}'. Choose one of: {}.",
                COLOR_TOKENS.join(", ")
            )));
        }
        if !ids.insert(id.clone()) {
            return Err(invalid("Two options share the same id."));
        }
        if !names.insert(name.to_lowercase()) {
            return Err(invalid(format!("The option name '{name}' is used twice.")));
        }
        let mut normalized = json!({"id": id, "name": name, "color": color});
        if kind == PropertyKind::Status {
            let group = obj.get("group").and_then(Value::as_str).unwrap_or("todo");
            if !STATUS_GROUPS.contains(&group) {
                return Err(invalid(format!(
                    "Unknown status group '{group}'. Choose one of: {}.",
                    STATUS_GROUPS.join(", ")
                )));
            }
            normalized["group"] = json!(group);
        }
        out.push(normalized);
    }
    Ok(Value::Array(out))
}

/// Validates the settings of a property and fills in defaults. Returns the JSON to store.
pub fn normalize_config(
    kind: PropertyKind,
    config: Option<&str>,
) -> Result<Option<String>, AppError> {
    let mut map = parse_config_object(config)?;

    if kind.has_options() {
        let options = match map.get("options") {
            Some(options) => normalize_options(kind, options)?,
            None if kind == PropertyKind::Status => {
                normalize_options(kind, &default_status_options())?
            }
            None => Value::Array(Vec::new()),
        };
        map.insert("options".to_string(), options);
    }

    match kind {
        PropertyKind::Number => {
            if let Some(format) = map.get("format") {
                let ok = matches!(format.as_str(), Some("number" | "percent" | "currency"));
                if !ok {
                    return Err(invalid(
                        "Number format must be 'number', 'percent' or 'currency'.",
                    ));
                }
            }
        }
        PropertyKind::Formula => {
            let expression = map
                .get("expression")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|e| !e.is_empty())
                .ok_or_else(|| invalid("A formula property needs an expression."))?;
            if expression.len() > 10_000 {
                return Err(invalid(
                    "The formula is too long (limit 10,000 characters).",
                ));
            }
        }
        PropertyKind::Rollup | PropertyKind::Relation => {}
        _ => {}
    }

    if map.is_empty() {
        return Ok(None);
    }
    Ok(Some(Value::Object(map).to_string()))
}

/// Options of a select-like property, as stored in its settings.
pub fn option_ids(config: Option<&str>) -> HashSet<String> {
    let Some(raw) = config else {
        return HashSet::new();
    };
    let Ok(Value::Object(map)) = serde_json::from_str::<Value>(raw) else {
        return HashSet::new();
    };
    map.get("options")
        .and_then(Value::as_array)
        .map(|options| {
            options
                .iter()
                .filter_map(|o| o.get("id").and_then(Value::as_str).map(str::to_string))
                .collect()
        })
        .unwrap_or_default()
}

fn text_value(value: &Value, label: &str) -> Result<String, AppError> {
    let text = value
        .as_str()
        .ok_or_else(|| invalid(format!("{label} must be text.")))?;
    if text.len() > MAX_TEXT_BYTES {
        return Err(invalid(format!("{label} is too long.")));
    }
    Ok(text.to_string())
}

fn parse_date_part(raw: &str) -> Result<(), AppError> {
    let ok = NaiveDate::parse_from_str(raw, "%Y-%m-%d").is_ok()
        || DateTime::parse_from_rfc3339(raw).is_ok()
        || NaiveDateTime::parse_from_str(raw, "%Y-%m-%dT%H:%M:%S").is_ok()
        || NaiveDateTime::parse_from_str(raw, "%Y-%m-%dT%H:%M").is_ok();
    if ok {
        Ok(())
    } else {
        Err(invalid(format!(
            "'{raw}' is not a valid date. Use a format like 2026-11-18 or 2026-11-18T09:30."
        )))
    }
}

fn normalize_date(value: &Value) -> Result<Value, AppError> {
    let obj = match value {
        Value::String(s) => {
            let mut m = Map::new();
            m.insert("start".to_string(), Value::String(s.clone()));
            m
        }
        Value::Object(m) => m.clone(),
        _ => {
            return Err(invalid(
                "A date must be text or an object with a start date.",
            ))
        }
    };
    let start = obj
        .get("start")
        .and_then(Value::as_str)
        .ok_or_else(|| invalid("A date needs a start."))?
        .to_string();
    parse_date_part(&start)?;
    let end = match obj.get("end") {
        None | Some(Value::Null) => None,
        Some(Value::String(e)) => {
            parse_date_part(e)?;
            if e.as_str() < start.as_str() && e.len() == start.len() {
                return Err(invalid("The end date cannot be before the start date."));
            }
            Some(e.clone())
        }
        Some(_) => return Err(invalid("The end date must be text.")),
    };
    let include_time = obj
        .get("includeTime")
        .and_then(Value::as_bool)
        .unwrap_or(start.len() > 10);
    let reminder = match obj.get("reminderMinutes") {
        None | Some(Value::Null) => Value::Null,
        Some(v) => match v.as_i64() {
            Some(minutes) if (0..=525_600).contains(&minutes) => json!(minutes),
            _ => {
                return Err(invalid(
                    "A reminder must be a whole number of minutes before the date.",
                ))
            }
        },
    };
    Ok(json!({
        "start": start,
        "end": end,
        "includeTime": include_time,
        "reminderMinutes": reminder,
    }))
}

fn normalize_url(raw: &str) -> Result<String, AppError> {
    let trimmed = raw.trim();
    match url::Url::parse(trimmed) {
        Ok(parsed) if matches!(parsed.scheme(), "http" | "https") && parsed.host().is_some() => {
            Ok(trimmed.to_string())
        }
        _ => Err(invalid(
            "That is not a valid web address. Start it with http:// or https://.",
        )),
    }
}

fn normalize_email(raw: &str) -> Result<String, AppError> {
    let trimmed = raw.trim();
    let valid = !trimmed.contains(char::is_whitespace)
        && trimmed.split_once('@').is_some_and(|(local, domain)| {
            !local.is_empty()
                && !domain.contains('@')
                && domain.contains('.')
                && !domain.starts_with('.')
                && !domain.ends_with('.')
        });
    if valid {
        Ok(trimmed.to_string())
    } else {
        Err(invalid(
            "That is not a valid email address. Use a format like name@example.com.",
        ))
    }
}

fn normalize_phone(raw: &str) -> Result<String, AppError> {
    let trimmed = raw.trim();
    let digits = trimmed.chars().filter(char::is_ascii_digit).count();
    let allowed = trimmed
        .chars()
        .all(|c| c.is_ascii_digit() || " +-().".contains(c));
    if allowed && (3..=20).contains(&digits) {
        Ok(trimmed.to_string())
    } else {
        Err(invalid(
            "That is not a valid phone number. Use digits with optional +, spaces, dashes or brackets.",
        ))
    }
}

fn normalize_page_range(raw: &str) -> Result<String, AppError> {
    let cleaned = raw.trim().replace(['\u{2013}', '\u{2014}'], "-");
    let part_ok = |p: &str| {
        let p = p.trim();
        !p.is_empty()
            && p.len() <= 12
            && p.chars().all(|c| c.is_ascii_alphanumeric())
            && p.chars().any(|c| c.is_ascii_digit())
    };
    let valid = match cleaned.split_once('-') {
        Some((a, b)) => part_ok(a) && part_ok(b),
        None => part_ok(&cleaned),
    };
    if valid {
        Ok(cleaned
            .split('-')
            .map(str::trim)
            .collect::<Vec<_>>()
            .join("-"))
    } else {
        Err(invalid(
            "That is not a valid page range. Use a format like 12 or 12-15.",
        ))
    }
}

fn normalize_files(value: &Value) -> Result<Value, AppError> {
    let list = value
        .as_array()
        .ok_or_else(|| invalid("Files must be a list."))?;
    if list.len() > MAX_FILES {
        return Err(invalid(format!(
            "A cell can hold at most {MAX_FILES} files."
        )));
    }
    let mut out = Vec::with_capacity(list.len());
    for file in list {
        let obj = file
            .as_object()
            .ok_or_else(|| invalid("Each file must be an object with a name."))?;
        let name = obj
            .get("name")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|n| !n.is_empty())
            .ok_or_else(|| invalid("Every file needs a name."))?;
        let mut entry = Map::new();
        entry.insert("name".to_string(), json!(name));
        for key in ["attachmentId", "url", "blobHash", "mimeType"] {
            if let Some(v) = obj.get(key).and_then(Value::as_str) {
                entry.insert(key.to_string(), json!(v));
            }
        }
        out.push(Value::Object(entry));
    }
    Ok(Value::Array(out))
}

/// Validates a cell value for a stored property type and returns the normalised value.
/// `Value::Null` always means "clear the cell". Computed types never accept values.
pub fn normalize_cell(
    kind: PropertyKind,
    config: Option<&str>,
    property_name: &str,
    value: &Value,
) -> Result<Value, AppError> {
    if kind.is_computed() {
        return Err(invalid(format!(
            "'{property_name}' is calculated automatically and cannot be edited."
        )));
    }
    if value.is_null() {
        return Ok(Value::Null);
    }
    let label = property_name;
    match kind {
        PropertyKind::Title | PropertyKind::Text => Ok(Value::String(text_value(value, label)?)),
        PropertyKind::Number => match value.as_f64() {
            Some(n) if n.is_finite() => Ok(value.clone()),
            _ => Err(invalid(format!("'{label}' must be a number."))),
        },
        PropertyKind::Checkbox => match value {
            Value::Bool(_) => Ok(value.clone()),
            _ => Err(invalid(format!("'{label}' must be checked or unchecked."))),
        },
        PropertyKind::Select | PropertyKind::Status => {
            let id = value
                .as_str()
                .ok_or_else(|| invalid(format!("'{label}' must be one of its options.")))?;
            if option_ids(config).contains(id) {
                Ok(value.clone())
            } else {
                Err(invalid(format!(
                    "'{id}' is not an option of '{label}'. Add the option first."
                )))
            }
        }
        PropertyKind::MultiSelect => {
            let list = value
                .as_array()
                .ok_or_else(|| invalid(format!("'{label}' must be a list of options.")))?;
            let allowed = option_ids(config);
            let mut seen = HashSet::new();
            for item in list {
                let id = item
                    .as_str()
                    .ok_or_else(|| invalid(format!("'{label}' must be a list of options.")))?;
                if !allowed.contains(id) {
                    return Err(invalid(format!(
                        "'{id}' is not an option of '{label}'. Add the option first."
                    )));
                }
                if !seen.insert(id) {
                    return Err(invalid(format!("'{label}' lists the same option twice.")));
                }
            }
            Ok(value.clone())
        }
        PropertyKind::Date => normalize_date(value),
        PropertyKind::Url => Ok(Value::String(normalize_url(&text_value(value, label)?)?)),
        PropertyKind::Email => Ok(Value::String(normalize_email(&text_value(value, label)?)?)),
        PropertyKind::Phone => Ok(Value::String(normalize_phone(&text_value(value, label)?)?)),
        PropertyKind::Files => normalize_files(value),
        PropertyKind::Citation => {
            let id = text_value(value, label)?;
            if id.trim().is_empty() {
                return Err(invalid(format!("'{label}' must point to a reference.")));
            }
            Ok(Value::String(id))
        }
        PropertyKind::PageRange => Ok(Value::String(normalize_page_range(&text_value(
            value, label,
        )?)?)),
        PropertyKind::Doi => {
            let raw = text_value(value, label)?;
            match parse_doi(&raw) {
                Some(parsed) => Ok(Value::String(parsed.normalized)),
                None => Err(invalid(
                    "That is not a valid DOI. A DOI looks like 10.1000/xyz123.",
                )),
            }
        }
        PropertyKind::Rating => match value.as_i64() {
            Some(n) if (1..=5).contains(&n) => Ok(value.clone()),
            _ => Err(invalid(format!("'{label}' must be a rating from 1 to 5."))),
        },
        PropertyKind::CreatedTime
        | PropertyKind::LastEditedTime
        | PropertyKind::Id
        | PropertyKind::Relation
        | PropertyKind::Rollup
        | PropertyKind::Formula => unreachable!("computed kinds are rejected above"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_unknown_types_with_the_list_of_valid_ones() {
        let err = PropertyKind::parse("emoji").unwrap_err().to_string();
        assert!(err.contains("Unknown property type 'emoji'"));
        assert!(err.contains("multi_select"));
    }

    #[test]
    fn select_options_get_ids_and_validated_colors() {
        let cfg = normalize_config(
            PropertyKind::Select,
            Some(r#"{"options":[{"name":"Open","color":"green"},{"id":"x","name":"Closed"}]}"#),
        )
        .unwrap()
        .unwrap();
        let v: Value = serde_json::from_str(&cfg).unwrap();
        assert_eq!(v["options"][1]["id"], "x");
        assert_eq!(v["options"][1]["color"], "default");
        assert!(v["options"][0]["id"].as_str().unwrap().len() > 10);

        let bad = normalize_config(
            PropertyKind::Select,
            Some(r##"{"options":[{"name":"Open","color":"#ff0000"}]}"##),
        );
        assert!(bad
            .unwrap_err()
            .to_string()
            .contains("Unknown option color"));
    }

    #[test]
    fn duplicate_option_names_are_rejected_case_insensitively() {
        let bad = normalize_config(
            PropertyKind::MultiSelect,
            Some(r#"{"options":[{"name":"AI"},{"name":"ai"}]}"#),
        );
        assert!(bad.unwrap_err().to_string().contains("used twice"));
    }

    #[test]
    fn status_gets_default_options_in_three_groups() {
        let cfg = normalize_config(PropertyKind::Status, None)
            .unwrap()
            .unwrap();
        let v: Value = serde_json::from_str(&cfg).unwrap();
        let groups: Vec<&str> = v["options"]
            .as_array()
            .unwrap()
            .iter()
            .map(|o| o["group"].as_str().unwrap())
            .collect();
        assert_eq!(groups, ["todo", "in_progress", "done"]);
    }

    #[test]
    fn formula_requires_an_expression() {
        assert!(normalize_config(PropertyKind::Formula, None).is_err());
        assert!(normalize_config(PropertyKind::Formula, Some(r#"{"expression":"1+1"}"#)).is_ok());
    }

    #[test]
    fn computed_types_reject_values() {
        let err = normalize_cell(PropertyKind::Formula, None, "Total", &json!(1)).unwrap_err();
        assert!(err.to_string().contains("calculated automatically"));
    }

    #[test]
    fn research_types_validate() {
        let doi = normalize_cell(
            PropertyKind::Doi,
            None,
            "DOI",
            &json!("https://doi.org/10.1000/ABC.1"),
        )
        .unwrap();
        assert_eq!(doi, json!("10.1000/abc.1"));
        assert!(normalize_cell(PropertyKind::Doi, None, "DOI", &json!("not a doi")).is_err());
        assert_eq!(
            normalize_cell(
                PropertyKind::PageRange,
                None,
                "Pages",
                &json!("12\u{2013}15")
            )
            .unwrap(),
            json!("12-15")
        );
        assert!(normalize_cell(PropertyKind::PageRange, None, "Pages", &json!("a-b-c")).is_err());
        assert!(normalize_cell(PropertyKind::Rating, None, "Rating", &json!(6)).is_err());
        assert!(normalize_cell(PropertyKind::Rating, None, "Rating", &json!(0)).is_err());
        assert!(normalize_cell(PropertyKind::Rating, None, "Rating", &json!(4)).is_ok());
    }

    #[test]
    fn dates_accept_ranges_times_and_reminders() {
        let d = normalize_cell(
            PropertyKind::Date,
            None,
            "Deadline",
            &json!({"start": "2026-11-18T09:30", "end": "2026-11-18T11:00", "reminderMinutes": 30}),
        )
        .unwrap();
        assert_eq!(d["includeTime"], true);
        assert_eq!(d["reminderMinutes"], 30);
        let plain =
            normalize_cell(PropertyKind::Date, None, "Deadline", &json!("2026-11-18")).unwrap();
        assert_eq!(plain["includeTime"], false);
        assert!(
            normalize_cell(PropertyKind::Date, None, "Deadline", &json!("18/11/2026")).is_err()
        );
        assert!(normalize_cell(
            PropertyKind::Date,
            None,
            "Deadline",
            &json!({"start": "2026-11-18", "end": "2026-11-01"})
        )
        .is_err());
    }

    #[test]
    fn simple_text_types_validate_shape() {
        assert!(normalize_cell(
            PropertyKind::Url,
            None,
            "Link",
            &json!("javascript:alert(1)")
        )
        .is_err());
        assert!(normalize_cell(
            PropertyKind::Url,
            None,
            "Link",
            &json!("https://example.com/a")
        )
        .is_ok());
        assert!(normalize_cell(PropertyKind::Email, None, "Mail", &json!("a@b")).is_err());
        assert!(normalize_cell(PropertyKind::Email, None, "Mail", &json!("a@b.org")).is_ok());
        assert!(normalize_cell(
            PropertyKind::Phone,
            None,
            "Tel",
            &json!("+44 (0)20 7946 0958")
        )
        .is_ok());
        assert!(normalize_cell(PropertyKind::Phone, None, "Tel", &json!("call me")).is_err());
        assert!(normalize_cell(PropertyKind::Number, None, "N", &json!("5")).is_err());
        assert!(normalize_cell(PropertyKind::Checkbox, None, "C", &json!(1)).is_err());
    }

    #[test]
    fn select_cells_must_reference_existing_options() {
        let cfg = normalize_config(
            PropertyKind::Select,
            Some(r#"{"options":[{"id":"a","name":"A"}]}"#),
        )
        .unwrap();
        assert!(normalize_cell(PropertyKind::Select, cfg.as_deref(), "S", &json!("a")).is_ok());
        assert!(normalize_cell(PropertyKind::Select, cfg.as_deref(), "S", &json!("zzz")).is_err());
        assert_eq!(
            normalize_cell(PropertyKind::Select, cfg.as_deref(), "S", &Value::Null).unwrap(),
            Value::Null
        );
    }
}

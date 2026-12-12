// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use chrono::{NaiveDate, NaiveDateTime};
use notebarn_lib::formula::{
    compile, evaluate, rename_property_reference, with_formula_stack, EvalContext, FType, FValue,
    PropertyTypes, MAX_FORMULA_CHARS,
};
use std::collections::HashMap;

fn date(y: i32, m: u32, d: u32, h: u32, min: u32) -> NaiveDateTime {
    NaiveDate::from_ymd_opt(y, m, d)
        .unwrap()
        .and_hms_opt(h, min, 0)
        .unwrap()
}

struct Env {
    props: HashMap<&'static str, (FType, FValue)>,
}

impl Env {
    fn new() -> Self {
        let mut props = HashMap::new();
        props.insert("Amount", (FType::Number, FValue::Number(150_000.0)));
        props.insert("Small", (FType::Number, FValue::Number(40.0)));
        props.insert("Missing", (FType::Number, FValue::Null));
        props.insert("Title", (FType::Text, FValue::Text("Deep Learning".into())));
        props.insert("Notes", (FType::Text, FValue::Null));
        props.insert("Done", (FType::Bool, FValue::Bool(true)));
        props.insert("Due", (FType::Date, FValue::Date(date(2026, 1, 31, 0, 0))));
        props.insert("NoDate", (FType::Date, FValue::Null));
        props.insert(
            "Tags",
            (
                FType::List(Box::new(FType::Text)),
                FValue::List(vec![
                    FValue::Text("ml".into()),
                    FValue::Text("bio".into()),
                    FValue::Text("stats".into()),
                ]),
            ),
        );
        props.insert(
            "Scores",
            (
                FType::List(Box::new(FType::Number)),
                FValue::List(vec![FValue::Number(3.0), FValue::Number(9.0), FValue::Null]),
            ),
        );
        Self { props }
    }
}

impl PropertyTypes for Env {
    fn type_of(&self, name: &str) -> Result<FType, String> {
        self.props
            .get(name)
            .map(|(t, _)| t.clone())
            .ok_or_else(|| format!("There is no property named '{name}'."))
    }
}

impl EvalContext for Env {
    fn value_of(&self, name: &str) -> FValue {
        self.props
            .get(name)
            .map_or(FValue::Null, |(_, v)| v.clone())
    }
    fn now(&self) -> NaiveDateTime {
        date(2026, 11, 18, 9, 30)
    }
}

fn run(source: &str) -> FValue {
    let env = Env::new();
    let formula =
        compile(source, &env).unwrap_or_else(|e| panic!("{source:?} should compile: {e}"));
    evaluate(&formula, &env).unwrap_or_else(|e| panic!("{source:?} should evaluate: {e}"))
}

fn run_err(source: &str) -> String {
    let env = Env::new();
    let formula =
        compile(source, &env).unwrap_or_else(|e| panic!("{source:?} should compile: {e}"));
    evaluate(&formula, &env).unwrap_err().0
}

fn reject(source: &str) -> (String, usize, usize) {
    let env = Env::new();
    let err = compile(source, &env).expect_err(&format!("{source:?} should be rejected"));
    (err.message, err.span.start, err.span.end)
}

fn n(x: f64) -> FValue {
    FValue::Number(x)
}

fn t(s: &str) -> FValue {
    FValue::Text(s.to_string())
}

#[test]
fn arithmetic_follows_normal_precedence() {
    assert_eq!(run("1 + 2 * 3"), n(7.0));
    assert_eq!(run("(1 + 2) * 3"), n(9.0));
    assert_eq!(run("10 - 4 - 3"), n(3.0), "subtraction is left associative");
    assert_eq!(run("2 ^ 3 ^ 2"), n(512.0), "power is right associative");
    assert_eq!(run("-2 ^ 2"), n(-4.0));
    assert_eq!(run("2 ^ -1"), n(0.5));
    assert_eq!(run("7 / 2"), n(3.5));
    assert_eq!(run("10 % 4"), n(2.0));
    assert_eq!(run("round(2.675, 2)"), n(2.68));
    assert_eq!(run("round(-2.5)"), n(-3.0));
    assert_eq!(
        run("floor(-1.5) + ceil(1.2) + abs(-3)"),
        n(-2.0 + 2.0 + 3.0)
    );
}

#[test]
fn comparison_and_logic() {
    assert_eq!(run("1 < 2 && 2 <= 2"), FValue::Bool(true));
    assert_eq!(run("1 == 2 || 3 != 3"), FValue::Bool(false));
    assert_eq!(run("!(1 > 2)"), FValue::Bool(true));
    assert_eq!(run("\"apple\" < \"banana\""), FValue::Bool(true));
    assert_eq!(run("and(true, true, false)"), FValue::Bool(false));
    assert_eq!(run("or(false, false, true)"), FValue::Bool(true));
    assert_eq!(run("not(false)"), FValue::Bool(true));
    assert_eq!(run("true == true"), FValue::Bool(true));
}

#[test]
fn only_the_needed_branch_is_evaluated() {
    assert_eq!(run("if(true, 1, 1 / 0)"), n(1.0));
    assert_eq!(run("false && (1 / 0 > 1)"), FValue::Bool(false));
    assert_eq!(run("or(true, 1 / 0 > 1)"), FValue::Bool(true));
    assert_eq!(run_err("if(false, 1, 1 / 0)"), "Cannot divide by zero.");
}

#[test]
fn text_functions() {
    assert_eq!(run("concat(\"a\", 1, true, 2.5)"), t("a1true2.5"));
    assert_eq!(run("\"a\" + \"b\""), t("ab"));
    assert_eq!(run("lower(\"AbC\") + upper(\"AbC\")"), t("abcABC"));
    assert_eq!(run("replace(\"a-b-c\", \"-\", \"+\")"), t("a+b+c"));
    assert_eq!(run("substring(\"hello\", 1, 3)"), t("el"));
    assert_eq!(run("substring(\"hello\", -3)"), t("llo"));
    assert_eq!(run("substring(\"hello\", 4, 1)"), t(""));
    assert_eq!(
        run("length(\"h\u{e9}llo\")"),
        n(5.0),
        "length counts characters"
    );
    assert_eq!(
        run("contains(prop(\"Title\"), \"Learn\")"),
        FValue::Bool(true)
    );
    assert_eq!(
        run("contains(\"abc\", \"B\")"),
        FValue::Bool(false),
        "contains is case sensitive"
    );
    assert_eq!(run("\"line\\n\\\"quoted\\\"\""), t("line\n\"quoted\""));
}

#[test]
fn grant_example_from_the_stage_guide() {
    let formula = "if(prop(\"Amount\") > 100000, \"Major Grant\", \"Standard Grant\")";
    assert_eq!(run(formula), t("Major Grant"));
    let small = formula.replace("Amount", "Small");
    assert_eq!(run(&small), t("Standard Grant"));
    let missing = formula.replace("Amount", "Missing");
    assert_eq!(
        run(&missing),
        t("Standard Grant"),
        "an empty number counts as 0"
    );
}

#[test]
fn empty_cells_behave_predictably() {
    assert_eq!(run("empty(prop(\"Missing\"))"), FValue::Bool(true));
    assert_eq!(run("empty(prop(\"Notes\"))"), FValue::Bool(true));
    assert_eq!(run("empty(prop(\"Amount\"))"), FValue::Bool(false));
    assert_eq!(run("empty(\"\")"), FValue::Bool(true));
    assert_eq!(run("empty(0)"), FValue::Bool(false));
    assert_eq!(run("empty([])"), FValue::Bool(true));
    assert_eq!(run("prop(\"Missing\") + 5"), n(5.0));
    assert_eq!(run("prop(\"Missing\") + prop(\"Missing\")"), FValue::Null);
    assert_eq!(run("prop(\"Notes\") + \"x\""), t("x"));
    assert_eq!(run("length(prop(\"Notes\"))"), n(0.0));
    assert_eq!(run("prop(\"Missing\") == 0"), FValue::Bool(true));
    assert_eq!(run("formatDate(prop(\"NoDate\"), \"YYYY\")"), t(""));
    assert_eq!(run("dateAdd(prop(\"NoDate\"), 1, \"days\")"), FValue::Null);
}

#[test]
fn date_functions() {
    assert_eq!(
        run("dateAdd(prop(\"Due\"), 1, \"months\")"),
        FValue::Date(date(2026, 2, 28, 0, 0)),
        "month arithmetic clamps to the end of the month"
    );
    assert_eq!(
        run("dateAdd(prop(\"Due\"), -1, \"years\")"),
        FValue::Date(date(2025, 1, 31, 0, 0))
    );
    assert_eq!(
        run("dateAdd(now(), 90, \"minutes\")"),
        FValue::Date(date(2026, 11, 18, 11, 0))
    );
    assert_eq!(
        run("dateAdd(now(), 2, \"weeks\")"),
        FValue::Date(date(2026, 12, 2, 9, 30))
    );
    assert_eq!(run("dateBetween(now(), prop(\"Due\"), \"days\")"), n(291.0));
    assert_eq!(run("dateBetween(now(), prop(\"Due\"), \"months\")"), n(9.0));
    assert_eq!(
        run("dateBetween(prop(\"Due\"), now(), \"months\")"),
        n(-9.0)
    );
    assert_eq!(run("dateBetween(now(), prop(\"Due\"), \"years\")"), n(0.0));
    assert_eq!(run("dateBetween(now(), prop(\"Due\"), \"weeks\")"), n(41.0));
    assert_eq!(
        run("formatDate(now(), \"dddd, DD MMMM YYYY at HH:mm\")"),
        t("Wednesday, 18 November 2026 at 09:30")
    );
    assert_eq!(run("formatDate(now(), \"DD/MM/YYYY\")"), t("18/11/2026"));
    assert_eq!(run("now() > prop(\"Due\")"), FValue::Bool(true));
    assert_eq!(run("concat(prop(\"Due\"))"), t("2026-01-31"));
}

#[test]
fn list_functions() {
    assert_eq!(run("join(prop(\"Tags\"), \", \")"), t("ml, bio, stats"));
    assert_eq!(run("join(slice(prop(\"Tags\"), 1), \"/\")"), t("bio/stats"));
    assert_eq!(run("join(slice(prop(\"Tags\"), 0, 2), \"/\")"), t("ml/bio"));
    assert_eq!(run("join(slice(prop(\"Tags\"), -1), \"\")"), t("stats"));
    assert_eq!(run("length(prop(\"Tags\"))"), n(3.0));
    assert_eq!(run("contains(prop(\"Tags\"), \"bio\")"), FValue::Bool(true));
    assert_eq!(
        run("contains(prop(\"Tags\"), \"BIO\")"),
        FValue::Bool(false)
    );
    assert_eq!(
        run("sum(prop(\"Scores\"))"),
        n(12.0),
        "empty entries are skipped"
    );
    assert_eq!(run("max(prop(\"Scores\"))"), n(9.0));
    assert_eq!(run("min(4, 2, 8)"), n(2.0));
    assert_eq!(run("sum(1, 2, 3)"), n(6.0));
    assert_eq!(
        run("min(prop(\"Missing\"), prop(\"Missing\"))"),
        FValue::Null
    );
    assert_eq!(run("length([1, 2, 3])"), n(3.0));
    assert_eq!(run("join([], \",\")"), t(""));
}

#[test]
fn runtime_problems_are_reported_per_row_not_as_crashes() {
    assert_eq!(run_err("1 / 0"), "Cannot divide by zero.");
    assert_eq!(run_err("5 % 0"), "Cannot divide by zero.");
    assert!(run_err("10 ^ 1000").contains("too large or undefined"));
    assert!(run_err("(0 - 1) ^ 0.5").contains("too large or undefined"));
    assert!(run_err("dateAdd(now(), 99999999, \"years\")").contains("out of the supported range"));
    let mut env = Env::new();
    env.props
        .insert("Long", (FType::Text, FValue::Text("a".repeat(150_000))));
    let formula = compile("replace(prop(\"Long\"), \"a\", \"bbbb\")", &env).unwrap();
    assert!(evaluate(&formula, &env).unwrap_err().0.contains("too long"));
    let formula = compile("prop(\"Long\") + prop(\"Long\")", &env).unwrap();
    assert!(evaluate(&formula, &env).unwrap_err().0.contains("too long"));
}

#[test]
fn types_and_references_are_reported_after_compiling() {
    let env = Env::new();
    let f = compile(
        "if(prop(\"Done\"), prop(\"Amount\") * 2, 0) + length(prop(\"Tags\"))",
        &env,
    )
    .unwrap();
    assert_eq!(f.result_type(), &FType::Number);
    assert_eq!(f.references(), ["Done", "Amount", "Tags"]);
    assert_eq!(
        compile("slice(prop(\"Tags\"), 1)", &env)
            .unwrap()
            .result_type(),
        &FType::List(Box::new(FType::Text))
    );
    assert_eq!(
        compile("if(true, [], [\"a\"])", &env)
            .unwrap()
            .result_type(),
        &FType::List(Box::new(FType::Text))
    );
}

#[test]
fn syntax_errors_say_what_is_wrong_and_where() {
    let cases: &[(&str, &str, usize, usize)] = &[
        ("", "formula is empty", 0, 0),
        ("1 +", "Add a value after '+'", 2, 3),
        ("(1 + 2", "Missing ')'", 0, 1),
        ("1 + 2)", "'(' ", 0, 0), // placeholder replaced below
    ];
    // The last case is checked separately because its wording differs.
    for (source, needle, start, end) in &cases[..3] {
        let (message, s, e) = reject(source);
        assert!(message.contains(needle), "{source:?}: {message}");
        assert_eq!((s, e), (*start, *end), "{source:?}");
    }
    let (m, s, e) = reject("1 + 2)");
    assert!(m.contains("')' without a matching '('"), "{m}");
    assert_eq!((s, e), (5, 6));

    let (m, s, e) = reject("a = 1");
    assert!(m.contains("Use '=='"), "lexing errors come first: {m}");
    assert_eq!((s, e), (2, 3));
    let (m, s, e) = reject("a + 1");
    assert!(
        m.contains("Unknown name 'a'") && m.contains("prop(\"a\")"),
        "{m}"
    );
    assert_eq!((s, e), (0, 1));
    let (m, s, e) = reject("prop(\"Amount\") = 1");
    assert!(m.contains("Use '=='"), "{m}");
    assert_eq!((s, e), (15, 16));
    assert!(reject("1 & 2").0.contains("Use '&&'"));
    assert!(reject("1 | 2").0.contains("Use '||'"));
    assert!(reject("'x'").0.contains("double quotes"));
    assert!(reject("\"abc").0.contains("missing its closing quote"));
    assert!(reject("\"a\\qb\"").0.contains("not a valid escape"));
    assert!(reject("1.2.3").0.contains("only one decimal point"));
    assert!(reject("1.").0.contains("decimal point"));
    assert!(reject("1 2").0.contains("Unexpected the number 2"));
    assert!(reject("abs(1,)").0.contains("extra ','"));
    assert!(reject("abs(1 2)").0.contains("Expected ',' or ')'"));
    assert!(reject("abs(1").0.contains("Missing ')'"));
    assert!(reject("[1, 2").0.contains("Missing ']'"));
    assert!(reject("abs(,1)").0.contains("Unexpected ','"));
    assert!(reject("#").0.contains("not allowed in a formula"));
    assert!(reject("prop(1)")
        .0
        .contains("property name in double quotes"));
    assert!(reject("prop(\"a\", \"b\")")
        .0
        .contains("property name in double quotes"));
    assert!(reject("*2").0.contains("Unexpected '*'"));
}

#[test]
fn type_errors_explain_the_mismatch() {
    assert!(reject("1 + \"a\"")
        .0
        .contains("cannot be used with a number and text"));
    assert!(reject("1 + \"a\"").0.contains("concat()"));
    assert!(reject("\"a\" - 1")
        .0
        .contains("cannot be used with text and a number"));
    assert!(reject("1 == \"1\"").0.contains("same kind"));
    assert!(reject("true < false").0.contains("can compare two numbers"));
    assert!(reject("1 && true").0.contains("needs two checkbox"));
    assert!(reject("-\"a\"").0.contains("'-' needs a number"));
    assert!(reject("!1").0.contains("'!' needs a checkbox"));
    assert!(reject("if(1, 2, 3)").0.contains("expects a checkbox"));
    assert!(reject("if(true, 1, \"a\")")
        .0
        .contains("same kind of value in both branches"));
    assert!(reject("[1, \"a\"]").0.contains("one kind of value"));
    assert!(reject("round(\"a\")")
        .0
        .contains("round() expects a number for value 1 but got text"));
    assert!(reject("lower(1)").0.contains("expects text"));
    assert!(reject("concat(prop(\"Tags\"))")
        .0
        .contains("Use join() for lists"));
    assert!(reject("join(prop(\"Tags\"), 1)")
        .0
        .contains("join() expects text for value 2"));
    assert!(reject("slice(\"abc\", 1)").0.contains("expects a list"));
    assert!(reject("length(5)").0.contains("expects text or a list"));
    assert!(reject("sum(prop(\"Tags\"))")
        .0
        .contains("sum() expects a list"));
    assert!(reject("contains(prop(\"Tags\"), 5)")
        .0
        .contains("expects text for value 2"));
}

#[test]
fn function_errors_suggest_fixes() {
    let (m, s, e) = reject("rond(1)");
    assert!(
        m.contains("Unknown function 'rond'") && m.contains("Did you mean 'round'?"),
        "{m}"
    );
    assert_eq!((s, e), (0, 4));
    assert!(reject("formatdate(now(), \"YYYY\")")
        .0
        .contains("Did you mean 'formatDate'?"));
    assert!(reject("eval(\"1\")").0.contains("Unknown function 'eval'"));
    assert!(reject("system(\"ls\")")
        .0
        .contains("Unknown function 'system'"));
    assert!(reject("abs()")
        .0
        .contains("abs() needs 1 value(s) but got 0"));
    assert!(reject("abs(1, 2)")
        .0
        .contains("abs() needs 1 value(s) but got 2"));
    assert!(reject("round(1, 2, 3)").0.contains("needs 1 to 2"));
    assert!(reject("min()").0.contains("needs at least 1"));
    assert!(reject("dateAdd(now(), 1, \"fortnights\")")
        .0
        .contains("needs a unit in quotes"));
    assert!(reject("dateBetween(now(), now(), prop(\"Title\"))")
        .0
        .contains("needs a unit in quotes"));
}

#[test]
fn unknown_properties_point_at_the_name() {
    let (m, s, e) = reject("1 + prop(\"Nope\")");
    assert!(m.contains("no property named 'Nope'"), "{m}");
    assert_eq!((s, e), (9, 15), "the span covers the quoted name");
}

#[test]
fn nesting_and_size_are_bounded() {
    let deep = format!("{}1{}", "(".repeat(4000), ")".repeat(4000));
    assert!(reject(&deep).0.contains("nested too deeply"));
    let neg = format!("{}1", "-".repeat(4000));
    assert!(reject(&neg).0.contains("nested too deeply"));
    let chain = vec!["1"; 4000].join("+");
    assert!(reject(&chain).0.contains("too complex"));
    let calls = format!("{}1{}", "abs(".repeat(1900), ")".repeat(1900));
    assert!(reject(&calls).0.contains("nested too deeply"));
    let long = "1+".repeat(MAX_FORMULA_CHARS) + "1";
    assert!(reject(&long).0.contains("too long"));
    // A long but shallow formula is fine.
    let shallow = vec!["1"; 90].join("+");
    assert_eq!(run(&shallow), n(90.0));
}

#[test]
fn renaming_a_property_rewrites_references_only() {
    let source = "if(prop(\"Amount\") > 1, concat(prop(\"Amount\"), \"Amount\"), prop(\"Other\"))";
    assert_eq!(
        rename_property_reference(source, "Amount", "Budget \"EUR\"").unwrap(),
        "if(prop(\"Budget \\\"EUR\\\"\") > 1, concat(prop(\"Budget \\\"EUR\\\"\"), \"Amount\"), prop(\"Other\"))"
    );
    assert!(rename_property_reference(source, "Missing", "X").is_none());
    assert!(
        rename_property_reference("1 +", "Amount", "X").is_none(),
        "broken formulas are left alone"
    );
}

#[test]
fn random_arithmetic_matches_rust() {
    fn build(rng: &mut fastrand::Rng, depth: u32) -> (String, f64) {
        if depth == 0 || rng.u8(..10) < 3 {
            let v = rng.i32(-50..50);
            let text = if v < 0 {
                format!("(0 - {})", -v)
            } else {
                v.to_string()
            };
            return (text, f64::from(v));
        }
        let (ls, lv) = build(rng, depth - 1);
        let (rs, rv) = build(rng, depth - 1);
        match rng.u8(..4) {
            0 => (format!("({ls} + {rs})"), lv + rv),
            1 => (format!("({ls} - {rs})"), lv - rv),
            2 => (format!("({ls} * {rs})"), lv * rv),
            _ => (format!("max({ls}, {rs})"), lv.max(rv)),
        }
    }
    let mut rng = fastrand::Rng::with_seed(7);
    for _ in 0..500 {
        let (source, expected) = build(&mut rng, 5);
        assert_eq!(run(&source), n(expected), "{source}");
    }
}

fn fragments() -> Vec<&'static str> {
    vec![
        "(",
        ")",
        "[",
        "]",
        ",",
        "+",
        "-",
        "*",
        "/",
        "%",
        "^",
        "==",
        "!=",
        "<",
        "<=",
        ">",
        ">=",
        "&&",
        "||",
        "!",
        "=",
        "&",
        "|",
        "'",
        "\"",
        "\\",
        ".",
        "1",
        "2.5",
        "0",
        "99999999999999999999",
        "true",
        "false",
        "prop(",
        "prop(\"Amount\")",
        "prop(\"Tags\")",
        "if(",
        "concat(",
        "round(",
        "dateAdd(",
        "now()",
        "\"days\"",
        "\"x\"",
        "abs(",
        "slice(",
        "join(",
        "empty(",
        " ",
        "\t",
        "\n",
        "\u{e9}",
        "\u{1f600}",
        "\u{0}",
        "foo",
        "_",
        "#",
        "@",
        "$",
        "{",
        "}",
        ";",
        ":",
    ]
}

#[test]
fn fuzzing_never_panics_and_always_reports_valid_spans() {
    let env = Env::new();
    let pieces = fragments();
    let mut rng = fastrand::Rng::with_seed(20_261_118);
    let mut accepted = 0;
    for _ in 0..30_000 {
        let count = rng.usize(0..14);
        let source: String = (0..count)
            .map(|_| pieces[rng.usize(..pieces.len())])
            .collect();
        let length = source.chars().count();
        match compile(&source, &env) {
            Ok(formula) => {
                accepted += 1;
                let _ = evaluate(&formula, &env);
            }
            Err(e) => {
                assert!(!e.message.is_empty(), "{source:?}");
                assert!(
                    e.span.start <= e.span.end && e.span.end <= length,
                    "{source:?}: {:?}",
                    e.span
                );
            }
        }
    }
    assert!(
        accepted > 50,
        "the fuzzer should also reach valid formulas ({accepted})"
    );
}

#[test]
fn mutated_valid_formulas_never_panic() {
    let env = Env::new();
    let seeds = [
        "if(prop(\"Amount\") > 100000, \"Major\", \"Standard\")",
        "formatDate(dateAdd(now(), 3, \"days\"), \"DD MMMM YYYY\")",
        "join(slice(prop(\"Tags\"), 0, 2), \", \") + \"!\"",
        "round(sum(prop(\"Scores\")) / length(prop(\"Scores\")), 2)",
    ];
    let mut rng = fastrand::Rng::with_seed(99);
    for seed in seeds {
        for _ in 0..4_000 {
            let mut chars: Vec<char> = seed.chars().collect();
            for _ in 0..rng.usize(1..5) {
                if chars.is_empty() {
                    break;
                }
                let at = rng.usize(..chars.len());
                match rng.u8(..4) {
                    0 => {
                        chars.remove(at);
                    }
                    1 => chars.insert(
                        at,
                        *"()\",+-*/<>=!&|[]. 1a"
                            .chars()
                            .collect::<Vec<_>>()
                            .get(rng.usize(..20))
                            .unwrap_or(&'x'),
                    ),
                    2 => {
                        let c = chars[at];
                        chars.insert(at, c);
                    }
                    _ => chars.truncate(at),
                }
            }
            let source: String = chars.into_iter().collect();
            let length = source.chars().count();
            match compile(&source, &env) {
                Ok(formula) => {
                    let _ = evaluate(&formula, &env);
                }
                Err(e) => assert!(
                    e.span.start <= e.span.end && e.span.end <= length,
                    "{source:?}"
                ),
            }
        }
    }
}

/// The deepest formulas that are still accepted, and hostile ones far beyond the limits.
fn nesting_extremes() -> (Vec<String>, Vec<String>) {
    let accepted = vec![
        format!("{}1{}", "abs(".repeat(30), ")".repeat(30)),
        format!("{}1{}", "(".repeat(30), ")".repeat(30)),
        format!("{}1", "-".repeat(30)),
        vec!["1"; 90].join("+"),
    ];
    let hostile = vec![
        format!("{}1{}", "(".repeat(4000), ")".repeat(4000)),
        format!("{}1", "-".repeat(4000)),
        format!("{}1", "!".repeat(4000)),
        format!("{}1{}", "abs(".repeat(1900), ")".repeat(1900)),
        format!("{}1{}", "[".repeat(4000), "]".repeat(4000)),
        format!("1{}", "^1".repeat(4000)),
        vec!["1"; 4000].join("+"),
    ];
    (accepted, hostile)
}

#[test]
fn nesting_limits_keep_the_worst_case_within_a_default_thread_stack() {
    // No special stack here: a default 2 MiB test thread, in a debug build (largest frames).
    let (accepted, hostile) = nesting_extremes();
    let env = Env::new();
    for source in &accepted {
        let formula = compile(source, &env).expect("just inside the limit");
        evaluate(&formula, &env).expect("evaluates");
    }
    for source in &hostile {
        assert!(compile(source, &env).is_err());
    }
}

#[test]
fn formula_work_can_run_on_its_own_large_stack() {
    let (accepted, hostile) = nesting_extremes();
    let accepted_count = with_formula_stack(|| {
        let env = Env::new();
        for source in &hostile {
            assert!(compile(source, &env).is_err());
        }
        accepted.iter().filter(|s| compile(s, &env).is_ok()).count()
    })
    .expect("formula thread starts");
    assert_eq!(accepted_count, 4);
    assert_eq!(with_formula_stack(|| 7).unwrap(), 7);
}

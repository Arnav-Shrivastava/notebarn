# Formulas

A formula property computes a value for each row from that row's other properties. Formulas are read-only: they never change other cells.

```
if(prop("Amount") > 100000, "Major Grant", "Standard Grant")
formatDate(dateAdd(prop("Deadline"), 2, "weeks"), "DD MMMM YYYY")
join(slice(prop("Tags"), 0, 2), ", ")
```

## Values and types

| Type | Written as | Notes |
|---|---|---|
| Number | `12`, `3.5` | Whole or decimal. No exponent notation. |
| Text | `"like this"` | Double quotes only. Escapes: `\"`, `\\`, `\n`, `\t`. |
| Checkbox | `true`, `false` | |
| Date | from a date property, `now()` | Compared and shifted with the date functions. |
| List | `[1, 2]`, or a multi-select or files property | A list holds one kind of value. |

Types are checked before any row is evaluated, so a mistake is reported once, with its position, and not once per row.

`prop("Name")` reads a property of the same database. The name must be written in double quotes and match exactly. Select and status properties give the option's name; multi-select gives a list of names; files gives a list of file names. A formula can read another formula, but not itself, directly or through others.

When a property is renamed, `prop("...")` references in the database's formulas are updated automatically.

## Empty cells

An empty cell counts as 0 in arithmetic and comparisons, as empty text in text functions, as unchecked in logic, and is skipped by `sum`, `min` and `max`. Use `empty(x)` to test for it: it is true for a missing value, `""` and `[]`, and false for `0` and `false`. Empty plus empty stays empty. Date functions on an empty date give an empty result.

## Operators

From lowest to highest precedence:

| Operators | Meaning |
|---|---|
| `\|\|` | or |
| `&&` | and |
| `==` `!=` | equal, not equal. Both sides must be the same kind of value. |
| `<` `<=` `>` `>=` | numbers, text or dates |
| `+` `-` | add, subtract. `+` also joins two pieces of text. |
| `*` `/` `%` | multiply, divide, remainder |
| `-` `!` (prefix) | negate, not |
| `^` | power. Right to left: `2 ^ 3 ^ 2` is 512. |

`&&`, `||` and `if` only evaluate what they need, so `if(x != 0, 10 / x, 0)` never divides by zero. `+` does not mix text and numbers; use `concat()`.

## Functions

| Function | Result |
|---|---|
| `abs(n)`, `floor(n)`, `ceil(n)` | Number |
| `round(n)`, `round(n, digits)` | Number. Halves round away from zero. |
| `min(a, b, ...)`, `max(...)`, `sum(...)` | Number. Accept numbers or one list. Empty entries are skipped. `min` and `max` of nothing are empty. |
| `concat(a, b, ...)` | Text. Joins numbers, text, checkboxes and dates. |
| `contains(text, part)` | Checkbox. Case sensitive. |
| `contains(list, item)` | Checkbox |
| `substring(text, start)`, `substring(text, start, end)` | Text. Zero-based; `end` is not included; negative counts from the end. |
| `length(text)`, `length(list)` | Number of characters or items |
| `lower(text)`, `upper(text)` | Text |
| `replace(text, find, with)` | Text. Replaces every occurrence. |
| `now()` | Date |
| `dateAdd(date, n, unit)` | Date. Month and year arithmetic stops at the end of shorter months. |
| `dateBetween(a, b, unit)` | Number, `a - b`, whole units, truncated toward zero |
| `formatDate(date, pattern)` | Text. Pattern tokens: `YYYY` `MM` `DD` `HH` `mm` `ss` `MMM` `MMMM` `ddd` `dddd`. Other characters are kept. |
| `if(test, then, else)` | Both branches must be the same kind of value. |
| `and(a, b, ...)`, `or(a, b, ...)`, `not(a)` | Checkbox |
| `empty(x)` | Checkbox |
| `slice(list, start)`, `slice(list, start, end)` | List. Same positions as `substring`. |
| `join(list, separator)` | Text |

`unit` is written in quotes and is one of `"minutes"`, `"hours"`, `"days"`, `"weeks"`, `"months"`, `"years"`.

## Errors

Mistakes in the formula text are rejected when the property is saved, with a message and the position (character range) of the problem, for example:

- `1 +`: Add a value after '+' to finish the calculation.
- `rond(1)`: Unknown function 'rond'. Did you mean 'round'?
- `1 + "a"`: '+' cannot be used with a number and text. To join text with other values, use concat().
- `if(1, 2, 3)`: if() expects a checkbox (true or false) for value 1 but got a number.

Problems that depend on a row's data, such as dividing by zero, show an error in that row's cell and do not affect other rows.

## Limits and safety

- A formula is at most 10,000 characters, nested at most 32 levels, and its expression tree at most 100 levels high. Text results are limited to 200,000 bytes.
- Formulas run in a sandbox: they can only call the functions above. There is no `eval`, no file, network or system access, and no loops or user-defined functions, so a formula always finishes.
- Formula work runs on a thread with its own large stack, so even a hostile formula cannot crash the app.

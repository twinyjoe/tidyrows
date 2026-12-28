use chrono::NaiveDate;
use serde::Serialize;

const MISSING_MARKERS: [&str; 5] = ["NA", "N/A", "NULL", "NaN", "None"];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ColumnType {
    Empty,
    Number,
    Date,
    Text,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum DateFormat {
    /// 2026-09-01
    Iso,
    /// 01/09/2026, day-first or month-first
    Slashes,
    /// Sep 1, 2026
    MonthDayYear,
    /// 1 Sep 2026
    DayMonthYear,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ParsedDate {
    pub format: DateFormat,
    /// Empty when the value can be read as two different days.
    pub date: Option<NaiveDate>,
}

/// Finds the type that at least 80% of the filled cells fit.
pub fn detect_type<'a>(values: impl IntoIterator<Item = &'a str>) -> ColumnType {
    let (mut filled, mut numbers, mut dates) = (0_usize, 0_usize, 0_usize);
    let mut has_codes = false;

    for value in values.into_iter().filter(|value| !is_missing(value)) {
        filled += 1;
        numbers += usize::from(parse_number(value).is_some());
        dates += usize::from(parse_date(value).is_some());
        has_codes |= is_code(value);
    }

    let fits = |count: usize| count * 5 >= filled * 4;
    if filled == 0 {
        ColumnType::Empty
    } else if fits(numbers) && !has_codes {
        ColumnType::Number
    } else if fits(dates) {
        ColumnType::Date
    } else {
        ColumnType::Text
    }
}

pub fn is_missing(value: &str) -> bool {
    missing_marker(value).is_some()
}

/// Names the marker that makes a cell missing. Blank cells are `empty`.
pub fn missing_marker(value: &str) -> Option<&'static str> {
    let value = value.trim();
    if value.is_empty() {
        return Some("empty");
    }
    MISSING_MARKERS
        .into_iter()
        .find(|marker| marker.eq_ignore_ascii_case(value))
}

/// Accepts plain numbers such as `-4.50`. Currency, units and `1e5` are not.
pub fn parse_number(value: &str) -> Option<f64> {
    let value = value.trim();
    let digits = value.strip_prefix(['+', '-']).unwrap_or(value);
    let is_plain = match digits.split_once('.') {
        Some((whole, fraction)) => (whole.is_empty() || is_digits(whole)) && is_digits(fraction),
        None => is_digits(digits),
    };

    if is_plain {
        value.parse().ok().filter(|number: &f64| number.is_finite())
    } else {
        None
    }
}

pub fn parse_date(value: &str) -> Option<ParsedDate> {
    let value = value.trim();
    let certain = |format, date| ParsedDate {
        format,
        date: Some(date),
    };

    parse_iso(value)
        .map(|date| certain(DateFormat::Iso, date))
        .or_else(|| parse_slashes(value))
        .or_else(|| {
            let date = NaiveDate::parse_from_str(value, "%b %d, %Y").ok()?;
            Some(certain(DateFormat::MonthDayYear, date))
        })
        .or_else(|| {
            let date = NaiveDate::parse_from_str(value, "%d %b %Y").ok()?;
            Some(certain(DateFormat::DayMonthYear, date))
        })
}

fn parse_iso(value: &str) -> Option<NaiveDate> {
    let [year, month, day] = split_digits(value, '-')?;
    if (year.len(), month.len(), day.len()) != (4, 2, 2) {
        return None;
    }
    NaiveDate::from_ymd_opt(year.parse().ok()?, month.parse().ok()?, day.parse().ok()?)
}

fn parse_slashes(value: &str) -> Option<ParsedDate> {
    let [first, second, year] = split_digits(value, '/')?;
    if first.len() > 2 || second.len() > 2 || year.len() != 4 {
        return None;
    }
    let (first, second, year) = (
        first.parse().ok()?,
        second.parse().ok()?,
        year.parse().ok()?,
    );

    let day_first = NaiveDate::from_ymd_opt(year, second, first);
    let month_first = NaiveDate::from_ymd_opt(year, first, second);
    let date = match (day_first, month_first) {
        (None, None) => return None,
        (Some(a), Some(b)) if a != b => None,
        (a, b) => a.or(b),
    };
    Some(ParsedDate {
        format: DateFormat::Slashes,
        date,
    })
}

fn split_digits(value: &str, separator: char) -> Option<[&str; 3]> {
    let parts: Vec<&str> = value.split(separator).collect();
    let parts: [&str; 3] = parts.try_into().ok()?;
    parts.iter().all(|part| is_digits(part)).then_some(parts)
}

/// Codes such as `00123` look like numbers but would lose their zeros.
fn is_code(value: &str) -> bool {
    let value = value.trim();
    value.len() > 1 && value.starts_with('0') && is_digits(value)
}

fn is_digits(value: &str) -> bool {
    !value.is_empty() && value.bytes().all(|byte| byte.is_ascii_digit())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(year: i32, month: u32, day: u32) -> Option<NaiveDate> {
        NaiveDate::from_ymd_opt(year, month, day)
    }

    #[test]
    fn recognises_missing_values_in_any_letter_case() {
        for value in ["", "   ", "NA", "n/a", "null", "NaN", "none", " N/A "] {
            assert!(is_missing(value), "{value:?}");
        }
        for value in ["0", "-", "Nadia", "nil"] {
            assert!(!is_missing(value), "{value:?}");
        }
        assert_eq!(missing_marker(" n/a "), Some("N/A"));
        assert_eq!(missing_marker("  "), Some("empty"));
    }

    #[test]
    fn reads_plain_numbers_only() {
        for (value, expected) in [("3", 3.0), (" -4.50 ", -4.5), ("+1", 1.0), (".5", 0.5)] {
            assert_eq!(parse_number(value), Some(expected), "{value:?}");
        }
        for value in [
            "$4.50", "two", "1 cup", "1,200", "1e5", "inf", "5.", ".", "-", "1.2.3",
        ] {
            assert_eq!(parse_number(value), None, "{value:?}");
        }
        assert_eq!(parse_number(&"9".repeat(400)), None, "too large to hold");
    }

    #[test]
    fn reads_each_date_format() {
        for (value, format) in [
            ("2026-09-01", DateFormat::Iso),
            ("Sep 1, 2026", DateFormat::MonthDayYear),
            ("1 Sep 2026", DateFormat::DayMonthYear),
        ] {
            let parsed = parse_date(value).unwrap();
            assert_eq!((parsed.format, parsed.date), (format, day(2026, 9, 1)));
        }
    }

    #[test]
    fn never_guesses_a_date_with_two_readings() {
        let date = |value| parse_date(value).unwrap().date;
        assert_eq!(date("03/04/2026"), None);
        assert_eq!(date("25/09/2026"), day(2026, 9, 25));
        assert_eq!(date("09/25/2026"), day(2026, 9, 25));
        assert_eq!(date("04/04/2026"), day(2026, 4, 4));
    }

    #[test]
    fn rejects_days_that_do_not_exist() {
        for value in [
            "2026-09-31",
            "31/02/2026",
            "Feb 30, 2026",
            "2026-9-1",
            "hello",
        ] {
            assert_eq!(parse_date(value), None, "{value:?}");
        }
    }

    #[test]
    fn needs_80_percent_of_filled_cells() {
        assert_eq!(detect_type(["1", "2", "3", "4", "x"]), ColumnType::Number);
        assert_eq!(detect_type(["1", "2", "3", "x"]), ColumnType::Text);
        assert_eq!(detect_type(["1", "", "NA", " "]), ColumnType::Number);
    }

    #[test]
    fn detects_the_other_types() {
        assert_eq!(detect_type(["", "N/A"]), ColumnType::Empty);
        assert_eq!(detect_type([]), ColumnType::Empty);
        assert_eq!(detect_type(["001", "2", "3"]), ColumnType::Text);
        assert_eq!(detect_type(["0", "0.5", "10"]), ColumnType::Number);
        assert_eq!(detect_type(["2026-09-01", "03/04/2026"]), ColumnType::Date);
    }
}

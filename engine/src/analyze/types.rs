use chrono::NaiveDate;
use serde::Serialize;

pub const CURRENCIES: [char; 5] = ['$', '€', '£', '¥', '₹'];
/// Between the parts of a date in digits.
pub const DATE_SEPARATORS: [char; 3] = ['/', '-', '.'];
pub const MISSING_MARKERS: [&str; 7] = ["NA", "N/A", "NULL", "NaN", "None", "ERROR", "UNKNOWN"];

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
    /// 2026/09/01, 2026.09.01 or 2026-9-1, with the separator
    YearFirst(char),
    /// 01/09/2026, 01-09-2026 or 01.09.2026, day-first or month-first
    YearLast(char),
    /// Sep 1, 2026 or September 1, 2026
    MonthDayYear,
    /// 1 Sep 2026 or 1 September 2026
    DayMonthYear,
}

/// How a date in digits with the year at the end is written.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DateOrder {
    /// 25/09/2026
    DayFirst,
    /// 09/25/2026
    MonthFirst,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ParsedDate {
    pub format: DateFormat,
    /// Empty when the value can be read as two different days.
    pub date: Option<NaiveDate>,
    /// Only for dates with the year at the end that make sense in one order alone.
    pub order: Option<DateOrder>,
}

/// Finds the type that at least 80% of the filled cells fit. Numbers in words
/// count too, as long as more cells have digits.
pub fn detect_type<'a>(values: impl IntoIterator<Item = &'a str>) -> ColumnType {
    let (mut filled, mut numbers, mut words, mut dates) = (0_usize, 0_usize, 0_usize, 0_usize);
    let mut has_codes = false;

    for value in values.into_iter().filter(|value| !is_missing(value)) {
        filled += 1;
        numbers += usize::from(parse_number(value).is_some());
        words += usize::from(is_number_in_words(value));
        dates += usize::from(parse_date(value).is_some());
        has_codes |= is_code(value);
    }

    let fits = |count: usize| count * 5 >= filled * 4;
    if filled == 0 {
        ColumnType::Empty
    } else if numbers > words && fits(numbers + words) && !has_codes {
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

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ParsedNumber {
    pub value: f64,
    /// Empty for a plain number such as `4.50`.
    pub currency: Option<char>,
}

/// Accepts plain numbers such as `-4.50` and money such as `$1,200`. Units,
/// `1e5` and `1,200` are not numbers. The last one is 1.2 in some countries.
pub fn parse_number(value: &str) -> Option<ParsedNumber> {
    let value = without_footnotes(value.trim());
    let (value, currency) = match parse_money(value) {
        Some((amount, currency)) => (amount, Some(currency)),
        None => (parse_plain(value)?, None),
    };
    value
        .is_finite()
        .then_some(ParsedNumber { value, currency })
}

/// Reads `forty` as 40 and `One hundred and five` as 105. The highest is 999.
pub fn parse_number_words(value: &str) -> Option<u32> {
    const SMALL: [&str; 20] = [
        "zero",
        "one",
        "two",
        "three",
        "four",
        "five",
        "six",
        "seven",
        "eight",
        "nine",
        "ten",
        "eleven",
        "twelve",
        "thirteen",
        "fourteen",
        "fifteen",
        "sixteen",
        "seventeen",
        "eighteen",
        "nineteen",
    ];
    const TENS: [&str; 8] = [
        "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety",
    ];
    let small = |word: &str| (0..).zip(SMALL).find(|(_, name)| *name == word);
    let small = |word: &str| small(word).map(|(number, _)| number);
    let digit = |word: &str| small(word).filter(|number| (1..=9).contains(number));
    let tens = |word: &str| (2..).zip(TENS).find(|(_, name)| *name == word);
    let tens = |word: &str| tens(word).map(|(number, _)| number * 10);

    // No number is longer, and most cells of a large file are not one.
    if value.len() > 40 || !value.starts_with(|c: char| c.is_ascii_alphabetic()) {
        return None;
    }
    let value = value.to_ascii_lowercase();
    let words: Vec<&str> = value.split([' ', '-']).collect();
    let (hundreds, rest) = match words.as_slice() {
        [first, "hundred"] => return Some(digit(first)? * 100),
        [first, "hundred", "and", rest @ ..] | [first, "hundred", rest @ ..] => {
            (digit(first)? * 100, rest)
        }
        rest => (0, rest),
    };
    let below_hundred = match rest {
        [word] => small(word).or_else(|| tens(word))?,
        [first, second] => tens(first)? + digit(second)?,
        _ => return None,
    };
    // "One hundred zero" is not how people write 100.
    (hundreds == 0 || below_hundred > 0).then_some(hundreds + below_hundred)
}

pub fn is_number_in_words(value: &str) -> bool {
    parse_number_words(without_footnotes(value.trim())).is_some()
}

fn parse_plain(value: &str) -> Option<f64> {
    let digits = value.strip_prefix(['+', '-']).unwrap_or(value);
    let is_plain = match digits.split_once('.') {
        Some((whole, fraction)) => (whole.is_empty() || is_digits(whole)) && is_digits(fraction),
        None => is_digits(digits),
    };
    is_plain.then(|| value.parse().ok())?
}

/// Reads `$1,200.50`, `-$5`, `5 €` and `($5)`, which is how accountants write
/// a negative amount. Three digits after a dot, as in `€1.200`, can be read two
/// ways, so that is not a number.
fn parse_money(value: &str) -> Option<(f64, char)> {
    let (amount, currency) = split_money(value)?;
    Some((amount.parse().ok()?, currency))
}

/// Gives the amount as a plain number, still with the decimals as written.
fn split_money(value: &str) -> Option<(String, char)> {
    let in_brackets = value.strip_prefix('(').and_then(|v| v.strip_suffix(')'));
    let value = in_brackets.unwrap_or(value);
    let (value, minus_before) = strip_minus(value);

    let currency = value
        .chars()
        .next()
        .filter(|c| CURRENCIES.contains(c))
        .or_else(|| value.chars().last().filter(|c| CURRENCIES.contains(c)))?;
    let value = value
        .strip_prefix(currency)
        .or_else(|| value.strip_suffix(currency))?;
    let (value, minus_after) = strip_minus(value.trim());

    let (whole, fraction) = value.split_once('.').unwrap_or((value, "0"));
    let mut groups = whole.split(',');
    let first = groups.next()?;
    let has_groups = whole.contains(',');
    let is_amount = is_digits(first)
        && (!has_groups || first.len() <= 3)
        && groups.all(|group| group.len() == 3 && is_digits(group))
        && is_digits(fraction)
        && fraction.len() <= 2;
    // More than one minus is a mistake.
    let minus_count = [in_brackets.is_some(), minus_before, minus_after]
        .into_iter()
        .filter(|minus| *minus)
        .count();
    if !is_amount || minus_count > 1 {
        return None;
    }

    let mut amount = value.replace(',', "");
    if minus_count == 1 {
        amount.insert(0, '-');
    }
    Some((amount, currency))
}

/// Writes `$1,200.50` as `1200.50` and `($5)` as `-5`. Gives nothing for a value
/// that is not clearly money.
pub fn money_as_plain(value: &str) -> Option<String> {
    split_money(value).map(|(amount, _)| amount)
}

/// Every currency in a column, in the order of the list above.
pub fn currencies_in<'a>(values: impl IntoIterator<Item = &'a str>) -> Vec<char> {
    let mut found = [false; CURRENCIES.len()];
    for value in values {
        let currency = parse_number(value).and_then(|number| number.currency);
        if let Some(index) = CURRENCIES.iter().position(|c| Some(*c) == currency) {
            found[index] = true;
        }
    }
    let found = CURRENCIES.into_iter().zip(found);
    found.filter(|(_, found)| *found).map(|(c, _)| c).collect()
}

fn strip_minus(value: &str) -> (&str, bool) {
    match value.strip_prefix('-') {
        Some(rest) => (rest.trim_start(), true),
        None => (value, false),
    }
}

/// Tables copied from web pages keep marks such as `7[2]` or `Tour †`. Gives
/// the value without them, or the same value if it has none.
pub fn without_footnotes(value: &str) -> &str {
    let mut rest = value;
    while let Some(shorter) = strip_footnote(rest.trim_end()) {
        rest = shorter;
    }
    // A cell that is nothing but a mark, such as `[3]`, holds that on purpose.
    if rest.len() == value.len() || rest.trim().is_empty() {
        value
    } else {
        rest.trim_end()
    }
}

fn strip_footnote(value: &str) -> Option<&str> {
    if let Some(rest) = value.strip_suffix(['†', '‡', '*']) {
        return Some(rest);
    }
    let (rest, mark) = value.strip_suffix(']')?.rsplit_once('[')?;
    // Notes count from 1, so `items[0]` is not one.
    let is_number = is_digits(mark) && mark.len() <= 3 && !mark.starts_with('0');
    let is_letter = mark.len() == 1 && mark.bytes().all(|byte| byte.is_ascii_lowercase());
    (is_number || is_letter).then_some(rest)
}

pub fn parse_date(value: &str) -> Option<ParsedDate> {
    let value = without_footnotes(value.trim());
    let certain = |format, date| ParsedDate {
        format,
        date: Some(date),
        order: None,
    };

    parse_iso(value)
        .map(|date| certain(DateFormat::Iso, date))
        .or_else(|| {
            let (separator, date) = parse_year_first(value)?;
            Some(certain(DateFormat::YearFirst(separator), date))
        })
        .or_else(|| parse_year_last(value))
        .or_else(|| {
            let date = parse_with_month_name(value, "%B %d, %Y")?;
            Some(certain(DateFormat::MonthDayYear, date))
        })
        .or_else(|| {
            let date = parse_with_month_name(value, "%d %B %Y")?;
            Some(certain(DateFormat::DayMonthYear, date))
        })
}

/// Needs a year with four digits, because `Sep 1, 26` would be the year 26.
fn parse_with_month_name(value: &str, format: &str) -> Option<NaiveDate> {
    let year = value.rsplit([' ', ',']).next()?;
    if year.len() != 4 || !is_digits(year) {
        return None;
    }
    NaiveDate::parse_from_str(value, format).ok()
}

fn parse_iso(value: &str) -> Option<NaiveDate> {
    let [year, month, day] = split_digits(value, '-')?;
    if (year.len(), month.len(), day.len()) != (4, 2, 2) {
        return None;
    }
    NaiveDate::from_ymd_opt(year.parse().ok()?, month.parse().ok()?, day.parse().ok()?)
}

/// Nobody writes the day before the month after a year, so there is one reading.
fn parse_year_first(value: &str) -> Option<(char, NaiveDate)> {
    let (separator, [year, month, day]) = split_date(value)?;
    if year.len() != 4 || month.len() > 2 || day.len() > 2 {
        return None;
    }
    let date = NaiveDate::from_ymd_opt(year.parse().ok()?, month.parse().ok()?, day.parse().ok()?)?;
    Some((separator, date))
}

fn parse_year_last(value: &str) -> Option<ParsedDate> {
    let (separator, readings) = readings(value)?;
    let (date, order) = match readings {
        (None, None) => return None,
        (Some(date), None) => (Some(date), Some(DateOrder::DayFirst)),
        (None, Some(date)) => (Some(date), Some(DateOrder::MonthFirst)),
        // 04/04/2026 is the same day both ways, but does not show the order.
        (Some(a), Some(b)) => ((a == b).then_some(a), None),
    };
    Some(ParsedDate {
        format: DateFormat::YearLast(separator),
        date,
        order,
    })
}

/// Reads a date such as `03/04/2026` in the order that the user chose for it.
pub fn date_in_order(value: &str, order: DateOrder) -> Option<NaiveDate> {
    let (_, (day_first, month_first)) = readings(value)?;
    match order {
        DateOrder::DayFirst => day_first,
        DateOrder::MonthFirst => month_first,
    }
}

/// With the day first, and with the month first.
type Readings = (Option<NaiveDate>, Option<NaiveDate>);

/// The separator of a date with the year at the end, and the days it can mean.
fn readings(value: &str) -> Option<(char, Readings)> {
    let (separator, [first, second, year]) = split_date(value)?;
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
    Some((separator, (day_first, month_first)))
}

fn split_date(value: &str) -> Option<(char, [&str; 3])> {
    DATE_SEPARATORS
        .into_iter()
        .find_map(|separator| Some((separator, split_digits(value, separator)?)))
}

fn split_digits(value: &str, separator: char) -> Option<[&str; 3]> {
    let parts: Vec<&str> = value.split(separator).collect();
    let parts: [&str; 3] = parts.try_into().ok()?;
    parts.iter().all(|part| is_digits(part)).then_some(parts)
}

/// Codes such as `00123` look like numbers but would lose their zeros.
fn is_code(value: &str) -> bool {
    let value = without_footnotes(value.trim());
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
        for value in [
            "", "   ", "NA", "n/a", "null", "NaN", "none", " N/A ", "ERROR", "Error", "unknown",
        ] {
            assert!(is_missing(value), "{value:?}");
        }
        for value in ["0", "-", "Nadia", "nil", "Error 404", "Unknown City"] {
            assert!(!is_missing(value), "{value:?}");
        }
        assert_eq!(missing_marker(" n/a "), Some("N/A"));
        assert_eq!(missing_marker("  "), Some("empty"));
    }

    fn number(value: &str) -> Option<(f64, Option<char>)> {
        parse_number(value).map(|number| (number.value, number.currency))
    }

    #[test]
    fn reads_plain_numbers() {
        for (value, expected) in [("3", 3.0), (" -4.50 ", -4.5), ("+1", 1.0), (".5", 0.5)] {
            assert_eq!(number(value), Some((expected, None)), "{value:?}");
        }
        for value in [
            "two", "1 cup", "1,200", "1e5", "inf", "5.", ".", "-", "1.2.3",
        ] {
            assert_eq!(number(value), None, "{value:?}");
        }
        assert_eq!(number(&"9".repeat(400)), None, "too large to hold");
        assert_eq!(number(&format!("${}", "9".repeat(400))), None);
    }

    #[test]
    fn reads_money() {
        for (value, amount, currency) in [
            ("$4.50", 4.5, '$'),
            ("$780,000,000", 780_000_000.0, '$'),
            ("$1200", 1200.0, '$'),
            (" € 5 ", 5.0, '€'),
            ("1,200.5 €", 1200.5, '€'),
            ("-£5", -5.0, '£'),
            ("£-5", -5.0, '£'),
            ("($1,200.50)", -1200.5, '$'),
            ("$229,100,000[b]", 229_100_000.0, '$'),
        ] {
            assert_eq!(number(value), Some((amount, Some(currency))), "{value:?}");
        }
    }

    #[test]
    fn never_guesses_an_amount() {
        for value in [
            "€1.200",
            "€4,50",
            "€1.200,50",
            "$1,20",
            "$1234,567",
            "$,500",
            "$",
            "$ ",
            "$$5",
            "$5$",
            "-($5)",
            "-$-5",
            "(5)",
            "$5 each",
            "US$5",
            "$.5",
            "$5.",
        ] {
            assert_eq!(number(value), None, "{value:?}");
        }
    }

    #[test]
    fn finds_footnote_marks_at_the_end() {
        for (value, rest) in [
            ("7[2]", "7"),
            ("Tour ‡[4][a]", "Tour"),
            ("Tour †", "Tour"),
            ("Tour *", "Tour"),
            ("12* ", "12"),
        ] {
            assert_eq!(without_footnotes(value), rest, "{value:?}");
        }
        for value in [
            "[3]",
            "[15][16]",
            "*",
            "**",
            "Tour",
            "Tour ",
            "items[0]",
            "a[12",
            "Anna [Lee]",
            "[2] Tour",
            "x[1234]",
            "x[]",
            "M*A*S*H",
            "",
        ] {
            assert_eq!(without_footnotes(value), value, "{value:?}");
        }
    }

    #[test]
    fn footnote_marks_do_not_change_the_type() {
        assert_eq!(detect_type(["1", "2[4]", "3[a]"]), ColumnType::Number);
        assert_eq!(detect_type(["2026-09-01[1]"]), ColumnType::Date);
        assert_eq!(detect_type(["[1]", "[2]"]), ColumnType::Text);
        assert_eq!(detect_type(["007[1]", "8"]), ColumnType::Text);
    }

    #[test]
    fn reads_each_date_format() {
        for (value, format) in [
            ("2026-09-01", DateFormat::Iso),
            ("Sep 1, 2026", DateFormat::MonthDayYear),
            ("1 Sep 2026", DateFormat::DayMonthYear),
            ("September 1, 2026", DateFormat::MonthDayYear),
            ("1 september 2026", DateFormat::DayMonthYear),
            ("2026/09/01", DateFormat::YearFirst('/')),
            ("2026.09.01", DateFormat::YearFirst('.')),
            ("2026-9-1", DateFormat::YearFirst('-')),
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
        // The separator does not show the order.
        for value in ["03-04-2026", "03.04.2026"] {
            assert_eq!(date(value), None, "{value:?}");
        }
        assert_eq!(date("25.09.2026"), day(2026, 9, 25));
        assert_eq!(date("09-25-2026"), day(2026, 9, 25));
    }

    #[test]
    fn knows_the_order_only_when_one_reading_is_possible() {
        let order = |value| parse_date(value).unwrap().order;
        assert_eq!(order("25/09/2026"), Some(DateOrder::DayFirst));
        assert_eq!(order("09/25/2026"), Some(DateOrder::MonthFirst));
        for value in ["03/04/2026", "04/04/2026", "2026-09-25", "25 Sep 2026"] {
            assert_eq!(order(value), None, "{value:?}");
        }
    }

    #[test]
    fn rejects_days_that_do_not_exist() {
        for value in [
            "2026-09-31",
            "31/02/2026",
            "Feb 30, 2026",
            "2026/25/09",
            "2026.09",
            "26.09.01",
            "25/09.2026",
            "555-123-4567",
            "1.2.3",
            "hello",
            "Sep 1, 26",
            "Septembre 1, 2026",
            "September 31, 2026",
            "1 Sep 226",
            "25/09/26",
        ] {
            assert_eq!(parse_date(value), None, "{value:?}");
        }
    }

    #[test]
    fn needs_80_percent_of_filled_cells() {
        assert_eq!(detect_type(["1", "2", "3", "4", "x"]), ColumnType::Number);
        assert_eq!(detect_type(["1", "2", "3", "x"]), ColumnType::Text);
        assert_eq!(detect_type(["1", "", "NA", " "]), ColumnType::Number);
        assert_eq!(detect_type(["1", "ERROR", "UNKNOWN"]), ColumnType::Number);
    }

    #[test]
    fn reads_numbers_in_words() {
        for (value, number) in [
            ("zero", 0),
            ("two", 2),
            ("Forty", 40),
            ("NINETEEN", 19),
            ("forty-five", 45),
            ("forty five", 45),
            ("one hundred", 100),
            ("one hundred five", 105),
            ("One hundred and twenty-one", 121),
        ] {
            assert_eq!(parse_number_words(value), Some(number), "{value:?}");
        }
        for value in [
            "",
            "40",
            "forty cats",
            "someone",
            "forty-eleven",
            "forty-zero",
            "five forty",
            "hundred",
            "ten hundred",
            "one hundred and",
            "one hundred zero",
            "and five",
            "one two",
            "forty  five",
            "vierzig",
        ] {
            assert_eq!(parse_number_words(value), None, "{value:?}");
        }
    }

    #[test]
    fn words_count_as_numbers_when_most_cells_have_digits() {
        let ages = ["25", "35", "60", "forty", "forty[1]", "nan"];
        assert_eq!(detect_type(ages), ColumnType::Number);
        assert_eq!(detect_type(["1", "two"]), ColumnType::Text);
        assert_eq!(detect_type(["one", "two"]), ColumnType::Text);
        assert_eq!(detect_type(["1", "2", "two", "x"]), ColumnType::Text);
    }

    #[test]
    fn dates_in_many_formats_are_dates() {
        let dates = [
            "01/15/2020",
            "April 5, 2018",
            "2019.12.01",
            "2020/02/20",
            "03-25-2019",
        ];
        assert_eq!(detect_type(dates), ColumnType::Date);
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

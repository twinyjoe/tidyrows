use std::collections::HashMap;

use polars::prelude::*;
use serde::Serialize;

use super::{
    problems::{Example, Examples, ProblemKind, Problems},
    statistics::{DateStatistics, NumberStatistics, Statistics, TextStatistics},
    types::{
        CURRENCIES, ColumnType, DATE_SEPARATORS, DateFormat, DateOrder, ParsedDate, ParsedNumber,
        currencies_in, detect_type, is_missing, is_number_in_words, missing_marker, parse_date,
        parse_number, without_footnotes,
    },
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ColumnReport {
    name: String,
    #[serde(rename = "type")]
    column_type: ColumnType,
    missing_count: usize,
    distinct_count: usize,
    outlier_count: usize,
    format_count: usize,
    statistics: Option<Statistics>,
    examples: Vec<Example>,
}

/// Describes one column and adds what it finds to the totals for the file.
pub fn analyze_column(name: &str, cells: &StringChunked, problems: &mut Problems) -> ColumnReport {
    let values = || cells.iter().map(Option::unwrap_or_default);
    let filled = || values().filter(|value| !is_missing(value));

    let column_type = detect_type(values());
    let mut counts: HashMap<&str, usize> = HashMap::new();
    for value in filled() {
        *counts.entry(value).or_default() += 1;
    }

    let mut limits = None;
    let mut date_format = None;
    let mut rare_order = None;
    let mut currency = None;
    let statistics = match column_type {
        ColumnType::Empty => None,
        ColumnType::Number => {
            let comparable;
            (comparable, currency) = comparable_numbers(filled());
            let mut numbers = NumberStatistics::new(comparable, currency);
            numbers.currencies = currencies_in(filled());
            numbers.word_count = filled().filter(|value| is_number_in_words(value)).count();
            limits = numbers.outlier_limits;
            if limits.is_none() {
                problems.outliers.skipped_columns.push(name.to_owned());
            }
            Some(Statistics::Number(numbers))
        }
        ColumnType::Date => {
            let dates: Vec<ParsedDate> = filled().filter_map(parse_date).collect();
            date_format = most_common_format(&dates);
            let dates = DateStatistics::new(&dates);
            rare_order = less_common_order(&dates);
            Some(Statistics::Date(dates))
        }
        ColumnType::Text => Some(Statistics::Text(TextStatistics::new(&counts))),
    };

    let (mut missing_count, mut outlier_count, mut format_count) = (0, 0, 0);
    let mut examples = Examples::default();

    for (index, value) in values().enumerate() {
        if let Some(marker) = missing_marker(value) {
            missing_count += 1;
            problems.missing.add(marker);
            examples.add(ProblemKind::Missing, index, value);
            continue;
        }

        let number = parse_number(value);
        let comparable = number.filter(|number| number.currency == currency);
        if let (Some(limits), Some(number)) = (limits, comparable) {
            problems.outliers.checked_count += 1;
            if limits.exclude(number.value) {
                outlier_count += 1;
                examples.add(ProblemKind::Outlier, index, value);
            }
        }

        let type_problem = match column_type {
            ColumnType::Number => match number {
                Some(number) if number.currency == currency => None,
                Some(_) => Some(ProblemKind::MixedNumbers),
                None if is_number_in_words(value) => Some(ProblemKind::MixedNumbers),
                None => Some(ProblemKind::WrongType),
            },
            ColumnType::Date => match parse_date(value) {
                Some(date) if Some(date.format) != date_format => Some(ProblemKind::MixedDates),
                Some(date) if date.order.is_some() && date.order == rare_order => {
                    Some(ProblemKind::MixedDates)
                }
                Some(_) => None,
                None => Some(ProblemKind::WrongType),
            },
            ColumnType::Text | ColumnType::Empty => None,
        };
        let trimmed = value.trim();
        let has_footnote = without_footnotes(trimmed) != trimmed;
        let found = [
            has_extra_spaces(value).then_some(ProblemKind::Spaces),
            type_problem,
            has_footnote.then_some(ProblemKind::Footnote),
        ];

        for kind in found.into_iter().flatten() {
            problems.format.add(kind);
            examples.add(kind, index, value);
        }
        if found.iter().any(Option::is_some) {
            format_count += 1;
        }
    }

    problems.outliers.cell_count += outlier_count;
    problems.format.cell_count += format_count;

    ColumnReport {
        name: name.to_owned(),
        column_type,
        missing_count,
        distinct_count: counts.len(),
        outlier_count,
        format_count,
        statistics,
        examples: examples.into_list(),
    }
}

fn has_extra_spaces(value: &str) -> bool {
    value.trim() != value || value.contains("  ")
}

/// The numbers in the main format of a column, and its currency. Dollars and
/// euros cannot be compared, so the others are left out.
pub fn comparable_numbers<'a>(values: impl Iterator<Item = &'a str>) -> (Vec<f64>, Option<char>) {
    let numbers: Vec<ParsedNumber> = values.filter_map(parse_number).collect();
    let currency = most_common_currency(&numbers);
    let comparable = numbers.iter().filter(|n| n.currency == currency);
    (comparable.map(|number| number.value).collect(), currency)
}

/// A tie goes to plain numbers, then to the earlier currency in the list.
fn most_common_currency(numbers: &[ParsedNumber]) -> Option<char> {
    std::iter::once(None)
        .chain(CURRENCIES.map(Some))
        .rev() // `max_by_key` keeps the last of equal counts.
        .max_by_key(|currency| numbers.iter().filter(|n| n.currency == *currency).count())
        .flatten()
}

/// A tie goes to the earlier format in the list, so `2026-09-01` comes first.
fn most_common_format(dates: &[ParsedDate]) -> Option<DateFormat> {
    std::iter::once(DateFormat::Iso)
        .chain(DATE_SEPARATORS.map(DateFormat::YearLast))
        .chain([DateFormat::MonthDayYear, DateFormat::DayMonthYear])
        .chain(DATE_SEPARATORS.map(DateFormat::YearFirst))
        .collect::<Vec<_>>()
        .into_iter()
        .rev() // `max_by_key` keeps the last of equal counts.
        .max_by_key(|format| dates.iter().filter(|date| date.format == *format).count())
}

/// The order to report when a column has both `25/09/2026` and `09/25/2026`. A
/// tie reports the month-first dates.
fn less_common_order(dates: &DateStatistics) -> Option<DateOrder> {
    let (day_first, month_first) = (dates.day_first_count, dates.month_first_count);
    if day_first == 0 || month_first == 0 {
        None
    } else if day_first < month_first {
        Some(DateOrder::DayFirst)
    } else {
        Some(DateOrder::MonthFirst)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn analyze(values: &[&str]) -> (ColumnReport, Problems) {
        let cells = StringChunked::from_slice("column".into(), values);
        let mut problems = Problems::default();
        let report = analyze_column("column", &cells, &mut problems);
        (report, problems)
    }

    #[test]
    fn counts_a_cell_with_two_format_problems_once() {
        let (report, problems) = analyze(&["1", "2", "3", "4", " x "]);
        assert_eq!(report.format_count, 1);
        assert_eq!(problems.format.cell_count, 1);
        assert_eq!((problems.format.spaces, problems.format.wrong_type), (1, 1));
    }

    #[test]
    fn missing_cells_are_not_format_problems_or_distinct_values() {
        let (report, _) = analyze(&["a", " N/A ", "  ", "a"]);
        assert_eq!((report.missing_count, report.distinct_count), (2, 1));
        assert_eq!(report.format_count, 0);
    }

    #[test]
    fn iso_wins_a_tie_between_date_formats() {
        let (report, problems) = analyze(&["Sep 1, 2026", "2026-09-02"]);
        assert_eq!(problems.format.mixed_dates, 1);
        let examples = serde_json::to_value(report.examples).unwrap();
        assert_eq!(examples[0]["value"], "Sep 1, 2026");
    }

    /// The dates that are reported as written differently from the rest.
    fn mixed_dates(values: &[&str]) -> Vec<String> {
        let (report, problems) = analyze(values);
        let examples = serde_json::to_value(report.examples).unwrap();
        let examples = examples.as_array().unwrap().iter();
        let found: Vec<_> = examples
            .filter(|example| example["problem"] == "mixedDates")
            .map(|example| example["value"].as_str().unwrap().to_owned())
            .collect();
        assert_eq!(problems.format.mixed_dates, found.len());
        found
    }

    #[test]
    fn reports_the_less_common_order_of_slash_dates() {
        let day_first = ["25/09/2026", "26/09/2026", "09/27/2026"];
        assert_eq!(mixed_dates(&day_first), ["09/27/2026"]);
        let month_first = ["25/09/2026", "09/26/2026", "09/27/2026"];
        assert_eq!(mixed_dates(&month_first), ["25/09/2026"]);
        let tie = ["09/25/2026", "25/09/2026"];
        assert_eq!(mixed_dates(&tie), ["09/25/2026"]);
    }

    #[test]
    fn slash_dates_in_one_order_are_not_mixed() {
        // The second has two readings and the third is the same day both ways.
        for clear in ["25/09/2026", "09/25/2026"] {
            assert!(mixed_dates(&[clear, "03/04/2026", "04/04/2026"]).is_empty());
        }
        let mixed = ["25/09/2026", "26/09/2026", "09/27/2026", "03/04/2026"];
        assert_eq!(mixed_dates(&mixed), ["09/27/2026"]);
    }

    #[test]
    fn a_slash_date_among_other_dates_is_one_problem() {
        let dates = [
            "2026-09-01",
            "2026-09-02",
            "2026-09-03",
            "25/09/2026",
            "09/25/2026",
        ];
        assert_eq!(mixed_dates(&dates), ["25/09/2026", "09/25/2026"]);
        assert_eq!(analyze(&dates).0.format_count, 2);
    }

    #[test]
    fn counts_both_orders_for_the_cleaning_page() {
        let (report, _) = analyze(&["25/09/2026", "26/09/2026", "09/27/2026", "03/04/2026"]);
        let statistics = serde_json::to_value(report.statistics).unwrap();
        assert_eq!(statistics["dayFirstCount"], 2);
        assert_eq!(statistics["monthFirstCount"], 1);
        assert_eq!(statistics["ambiguousCount"], 1);
    }

    #[test]
    fn error_and_unknown_are_missing_values() {
        let (report, problems) = analyze(&["Rome", "ERROR", "unknown", "Paris"]);
        assert_eq!((report.missing_count, report.distinct_count), (2, 2));
        let missing = serde_json::to_value(problems.missing).unwrap();
        assert_eq!(missing["markers"][0]["marker"], "ERROR");
        assert_eq!(missing["markers"][1]["marker"], "UNKNOWN");
    }

    #[test]
    fn compares_only_numbers_in_the_main_format() {
        let (report, problems) = analyze(&["$1", "$2", "$3", "$4", "€900", "900", "two?"]);
        assert_eq!(report.column_type, ColumnType::Number);
        let format = &problems.format;
        assert_eq!((format.mixed_numbers, format.wrong_type), (2, 1));
        assert_eq!(report.outlier_count, 0);
        assert_eq!(problems.outliers.checked_count, 4);

        let statistics = serde_json::to_value(report.statistics).unwrap();
        assert_eq!(
            (&statistics["max"], &statistics["currency"]),
            (&4.0.into(), &"$".into())
        );
        assert_eq!(statistics["currencies"], serde_json::json!(["$", "€"]));
    }

    #[test]
    fn numbers_in_words_are_a_format_problem_and_stay_out_of_the_statistics() {
        let (report, problems) = analyze(&["25", "35", "60", "forty", "nan"]);
        assert_eq!(report.column_type, ColumnType::Number);
        let format = &problems.format;
        assert_eq!((format.mixed_numbers, format.wrong_type), (1, 0));
        let statistics = serde_json::to_value(report.statistics).unwrap();
        assert_eq!(
            (&statistics["wordCount"], &statistics["mean"]),
            (&1.into(), &40.0.into())
        );
    }

    #[test]
    fn dates_with_other_separators_are_mixed() {
        let dates = [
            "2026-09-01",
            "2026-09-02",
            "2026/09/03",
            "25.09.2026",
            "2026-9-4",
        ];
        assert_eq!(
            mixed_dates(&dates),
            ["2026/09/03", "25.09.2026", "2026-9-4"]
        );
        // The order counts whatever the separator is.
        assert_eq!(
            mixed_dates(&["25-09-2026", "09-26-2026", "27-09-2026"]),
            ["09-26-2026"]
        );
    }

    #[test]
    fn plain_numbers_win_a_tie_with_money() {
        let (report, _) = analyze(&["$1", "2"]);
        let examples = serde_json::to_value(report.examples).unwrap();
        assert_eq!(examples[0]["value"], "$1");
    }

    #[test]
    fn a_footnote_is_a_problem_but_its_number_still_counts() {
        let (report, problems) = analyze(&["1", "2", "3", "4 ", "900[a] "]);
        assert_eq!((report.outlier_count, report.format_count), (1, 2));
        let format = &problems.format;
        assert_eq!((format.footnotes, format.spaces), (1, 2));
        assert_eq!(format.wrong_type, 0);
    }

    #[test]
    fn a_column_without_rows_is_empty() {
        let (report, _) = analyze(&[]);
        assert_eq!(report.column_type, ColumnType::Empty);
        assert!(report.statistics.is_none() && report.examples.is_empty());
    }
}

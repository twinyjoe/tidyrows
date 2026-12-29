use std::collections::HashMap;

use polars::prelude::*;
use serde::Serialize;

use super::{
    problems::{Example, Examples, ProblemKind, Problems},
    statistics::{DateStatistics, NumberStatistics, Statistics, TextStatistics},
    types::{
        CURRENCIES, ColumnType, DateFormat, ParsedDate, ParsedNumber, detect_type, is_missing,
        missing_marker, parse_date, parse_number, without_footnotes,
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
    let mut currency = None;
    let statistics = match column_type {
        ColumnType::Empty => None,
        ColumnType::Number => {
            let numbers: Vec<ParsedNumber> = filled().filter_map(parse_number).collect();
            currency = most_common_currency(&numbers);
            // Dollars and euros cannot be compared, so only the main format counts.
            let comparable = numbers.iter().filter(|number| number.currency == currency);
            let numbers =
                NumberStatistics::new(comparable.map(|number| number.value).collect(), currency);
            limits = numbers.outlier_limits;
            if limits.is_none() {
                problems.outliers.skipped_columns.push(name.to_owned());
            }
            Some(Statistics::Number(numbers))
        }
        ColumnType::Date => {
            let dates: Vec<ParsedDate> = filled().filter_map(parse_date).collect();
            date_format = most_common_format(&dates);
            Some(Statistics::Date(DateStatistics::new(&dates)))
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
                None => Some(ProblemKind::WrongType),
            },
            ColumnType::Date => match parse_date(value) {
                Some(date) if Some(date.format) == date_format => None,
                Some(_) => Some(ProblemKind::MixedDates),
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
    [
        DateFormat::Iso,
        DateFormat::Slashes,
        DateFormat::MonthDayYear,
        DateFormat::DayMonthYear,
    ]
    .into_iter()
    .rev() // `max_by_key` keeps the last of equal counts.
    .max_by_key(|format| dates.iter().filter(|date| date.format == *format).count())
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

    #[test]
    fn compares_only_numbers_in_the_main_format() {
        let (report, problems) = analyze(&["$1", "$2", "$3", "$4", "€900", "900", "two"]);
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

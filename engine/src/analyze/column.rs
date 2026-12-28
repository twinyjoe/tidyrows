use std::collections::HashMap;

use polars::prelude::*;
use serde::Serialize;

use super::{
    problems::{Example, Examples, ProblemKind, Problems},
    statistics::{DateStatistics, NumberStatistics, Statistics, TextStatistics},
    types::{
        ColumnType, DateFormat, ParsedDate, detect_type, is_missing, missing_marker, parse_date,
        parse_number,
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
    let statistics = match column_type {
        ColumnType::Empty => None,
        ColumnType::Number => {
            let numbers = NumberStatistics::new(filled().filter_map(parse_number).collect());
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
        if let (Some(limits), Some(number)) = (limits, number) {
            problems.outliers.checked_count += 1;
            if limits.exclude(number) {
                outlier_count += 1;
                examples.add(ProblemKind::Outlier, index, value);
            }
        }

        let spaces = has_extra_spaces(value);
        let (wrong_type, mixed_dates) = match column_type {
            ColumnType::Number => (number.is_none(), false),
            ColumnType::Date => match parse_date(value) {
                Some(date) => (false, Some(date.format) != date_format),
                None => (true, false),
            },
            ColumnType::Text | ColumnType::Empty => (false, false),
        };

        if spaces {
            problems.format.spaces += 1;
            examples.add(ProblemKind::Spaces, index, value);
        }
        if wrong_type {
            problems.format.wrong_type += 1;
            examples.add(ProblemKind::WrongType, index, value);
        }
        if mixed_dates {
            problems.format.mixed_dates += 1;
            examples.add(ProblemKind::MixedDates, index, value);
        }
        if spaces || wrong_type || mixed_dates {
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
    fn a_column_without_rows_is_empty() {
        let (report, _) = analyze(&[]);
        assert_eq!(report.column_type, ColumnType::Empty);
        assert!(report.statistics.is_none() && report.examples.is_empty());
    }
}

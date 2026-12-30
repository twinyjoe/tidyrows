use std::borrow::Cow;

use polars::prelude::*;
use serde::Deserialize;

use super::{
    cell::{Parts, change_cells},
    missing::MissingMarkers,
};
use crate::analyze::types::{DateOrder, date_in_order, parse_date};

/// What the user wants for dates such as `03/04/2026`, which have two readings.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum UnclearDates {
    DayFirst,
    MonthFirst,
    Keep,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Result {
    pub changed: usize,
    /// Dates with two readings that kept their value.
    pub unclear: usize,
    /// Filled cells that are not a date and kept their value.
    pub not_dates: usize,
}

/// Writes every date as `YYYY-MM-DD`. A date with one reading never depends on
/// what the user chose for the others.
pub fn fix(column: &mut StringChunked, unclear: UnclearDates, markers: &MissingMarkers) -> Result {
    let (mut unclear_count, mut not_dates) = (0, 0);
    for cell in column
        .iter()
        .flatten()
        .filter(|cell| !markers.match_cell(cell))
    {
        match parse_date(cell) {
            None => not_dates += 1,
            Some(date) => unclear_count += usize::from(date.date.is_none()),
        }
    }

    let changed = change_cells(column, |cell| {
        let parts = Parts::of(cell);
        match converted(parts.text, unclear) {
            Some(date) if date != parts.text => Cow::Owned(parts.with_text(&date)),
            _ => Cow::Borrowed(cell),
        }
    });
    Result {
        changed,
        unclear: match unclear {
            UnclearDates::Keep => unclear_count,
            _ => 0,
        },
        not_dates,
    }
}

fn converted(text: &str, unclear: UnclearDates) -> Option<String> {
    let date = parse_date(text)?.date.or_else(|| {
        let order = match unclear {
            UnclearDates::DayFirst => DateOrder::DayFirst,
            UnclearDates::MonthFirst => DateOrder::MonthFirst,
            UnclearDates::Keep => return None,
        };
        date_in_order(text, order)
    })?;
    Some(date.format("%Y-%m-%d").to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixed(cells: &[&str], unclear: UnclearDates) -> (Vec<String>, Result) {
        let mut column = StringChunked::from_slice("a".into(), cells);
        let result = fix(&mut column, unclear, &MissingMarkers::default());
        let cells = column.iter().flatten().map(str::to_owned).collect();
        (cells, result)
    }

    #[test]
    fn writes_every_clear_date_the_same_way() {
        let cells = ["2026-09-25", "25/09/2026", "09/25/2026", "Sep 25, 2026"];
        // The choice is wrong for one of the dates, and must not matter.
        for unclear in [
            UnclearDates::DayFirst,
            UnclearDates::MonthFirst,
            UnclearDates::Keep,
        ] {
            let (fixed, result) = fixed(&cells, unclear);
            assert_eq!(fixed, ["2026-09-25"; 4]);
            assert_eq!(result.changed, 3);
        }
    }

    #[test]
    fn a_date_with_two_readings_follows_the_choice() {
        let read = |unclear| {
            let (fixed, result) = fixed(&["03/04/2026", "4/4/2026"], unclear);
            assert_eq!(fixed[1], "2026-04-04");
            (fixed[0].clone(), result.changed, result.unclear)
        };
        let day_first = read(UnclearDates::DayFirst);
        assert_eq!(day_first, ("2026-04-03".into(), 2, 0));
        let month_first = read(UnclearDates::MonthFirst);
        assert_eq!(month_first, ("2026-03-04".into(), 2, 0));
        assert_eq!(read(UnclearDates::Keep), ("03/04/2026".into(), 1, 1));
    }

    #[test]
    fn reads_dates_with_other_separators() {
        let cells = [
            "2019.12.01",
            "2020/02/20",
            "03-25-2019",
            "2026-9-1",
            "03.04.2026",
        ];
        let (fixed, result) = fixed(&cells, UnclearDates::DayFirst);
        let expected = [
            "2019-12-01",
            "2020-02-20",
            "2019-03-25",
            "2026-09-01",
            "2026-04-03",
        ];
        assert_eq!(fixed, expected);
        assert_eq!((result.changed, result.not_dates), (5, 0));
    }

    #[test]
    fn what_is_not_a_date_stays_and_is_counted() {
        let cells = ["soon", "31/02/2026", "Sep 1, 26", "", "N/A", "ERROR"];
        let (fixed, result) = fixed(&cells, UnclearDates::DayFirst);
        assert_eq!(fixed, cells);
        let expected = Result {
            changed: 0,
            unclear: 0,
            not_dates: 3,
        };
        assert_eq!(result, expected);
    }

    #[test]
    fn keeps_what_surrounds_the_date() {
        let (fixed, _) = fixed(&[" 25/09/2026 [1] "], UnclearDates::Keep);
        assert_eq!(fixed, [" 2026-09-25 [1] "]);
    }
}

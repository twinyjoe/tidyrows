use std::{borrow::Cow, collections::HashMap};

use polars::prelude::*;
use serde::Deserialize;

use super::{cell::change_cells, numbers::Numbers};
use crate::analyze::types::{MISSING_MARKERS, missing_marker};

/// The markers, such as `NA`, that count as missing. In some files one of them is
/// real data, so the user can take it out. A blank cell is always missing.
#[derive(Deserialize)]
pub struct MissingMarkers(pub Vec<String>);

impl Default for MissingMarkers {
    fn default() -> Self {
        Self(MISSING_MARKERS.map(str::to_owned).to_vec())
    }
}

impl MissingMarkers {
    pub fn match_cell(&self, cell: &str) -> bool {
        missing_marker(cell)
            .is_some_and(|marker| marker == "empty" || self.0.iter().any(|m| m == marker))
    }
}

/// What to do with a missing value.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", tag = "action")]
pub enum MissingValues {
    DropRow,
    Median,
    Mean,
    MostCommon,
    Text { text: String },
}

/// The value that fills the gaps of a column. Gives nothing if it has no value to
/// start from.
pub fn value_for(
    column: &StringChunked,
    action: &MissingValues,
    markers: &MissingMarkers,
) -> Option<String> {
    let calculated = |pick: fn(&Numbers) -> f64| {
        let numbers = Numbers::of(column);
        let number = pick(&numbers);
        number.is_finite().then(|| numbers.write(number))
    };
    match action {
        MissingValues::DropRow => None,
        MissingValues::Median => calculated(|numbers| numbers.statistics.median),
        MissingValues::Mean => calculated(|numbers| numbers.statistics.mean),
        MissingValues::MostCommon => most_common(column, markers),
        MissingValues::Text { text } => Some(text.clone()),
    }
}

/// Equal counts go in alphabetical order, as in the report.
fn most_common(column: &StringChunked, markers: &MissingMarkers) -> Option<String> {
    let mut counts: HashMap<&str, usize> = HashMap::new();
    for cell in column.iter().flatten() {
        if !markers.match_cell(cell) {
            *counts.entry(cell).or_default() += 1;
        }
    }
    let best = counts
        .into_iter()
        .max_by(|a, b| a.1.cmp(&b.1).then(b.0.cmp(a.0)))?;
    Some(best.0.to_owned())
}

pub fn count(column: &StringChunked, markers: &MissingMarkers) -> usize {
    let cells = column.iter().flatten();
    cells.filter(|cell| markers.match_cell(cell)).count()
}

/// Gives the number of cells that were filled.
pub fn fill(column: &mut StringChunked, value: &str, markers: &MissingMarkers) -> usize {
    change_cells(column, |cell| {
        if markers.match_cell(cell) && cell != value {
            Cow::Owned(value.to_owned())
        } else {
            Cow::Borrowed(cell)
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn value(cells: &[&str], action: MissingValues) -> Option<String> {
        let column = StringChunked::from_slice("a".into(), cells);
        value_for(&column, &action, &MissingMarkers::default())
    }

    #[test]
    fn calculates_with_the_numbers_of_the_column() {
        let cells = ["1", "2", "", "9", "NA", "two"];
        assert_eq!(value(&cells, MissingValues::Mean).unwrap(), "4");
        assert_eq!(value(&cells, MissingValues::Median).unwrap(), "2");
        let prices = ["$1.00", "$2.50", "€900"];
        assert_eq!(value(&prices, MissingValues::Mean).unwrap(), "$1.75");
    }

    #[test]
    fn finds_the_most_common_value() {
        let cells = ["b", "a", "NA", "NA", "NA", "b", "a", "c"];
        assert_eq!(value(&cells, MissingValues::MostCommon).unwrap(), "a");
    }

    #[test]
    fn an_empty_column_has_nothing_to_fill_with() {
        for action in [
            MissingValues::Mean,
            MissingValues::Median,
            MissingValues::MostCommon,
        ] {
            assert_eq!(value(&["", "NA"], action), None);
        }
    }

    #[test]
    fn fills_blank_cells_and_ticked_markers() {
        let markers = MissingMarkers(vec!["NA".into()]);
        let cells = ["", " ", "na", "NULL", "x"];
        let mut column = StringChunked::from_slice("a".into(), &cells);
        assert_eq!(count(&column, &markers), 3);
        assert_eq!(fill(&mut column, "-", &markers), 3);
        let filled: Vec<_> = column.iter().flatten().collect();
        assert_eq!(filled, ["-", "-", "-", "NULL", "x"]);
    }
}

use std::borrow::Cow;

use polars::prelude::*;
use serde::Deserialize;

use super::{
    cell::{Parts, change_cells},
    missing::MissingMarkers,
    numbers::Numbers,
};
use crate::analyze::{statistics::rounded, types::parse_number};

/// Every scaled number may have this many decimals.
const DECIMALS: usize = 6;
/// A decimal number holds about 15 digits exactly. More would be noise.
const MOST_DECIMALS: usize = 15;

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Scaling {
    /// The lowest number becomes 0 and the highest 1.
    MinMax,
    /// How many standard deviations a number is above the average. Uses the
    /// deviation of the whole column, not the one for a sample.
    ZScore,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Result {
    pub changed: usize,
    /// Filled cells that kept their value, because they are not a number in the
    /// main format of the column.
    pub not_scaled: usize,
    /// Every number was the same, so all became 0.
    pub all_equal: bool,
}

/// Scales the numbers of a column and writes them without a currency. Missing
/// values stay as they are.
pub fn fix(column: &mut StringChunked, scaling: Scaling, markers: &MissingMarkers) -> Result {
    let numbers = Numbers::of(column);
    let statistics = &numbers.statistics;
    // Not the deviation, which can be a little above 0 for equal decimals.
    let all_equal = statistics.min == statistics.max;
    let (start, width) = match scaling {
        Scaling::MinMax => (statistics.min, statistics.max - statistics.min),
        Scaling::ZScore => (statistics.mean, statistics.standard_deviation),
    };
    let decimals = decimals_for(statistics.max - statistics.min, numbers.decimals);

    let scaled = |text: &str| {
        let number = parse_number(text).filter(|number| number.currency == numbers.currency)?;
        let result = if all_equal {
            0.0
        } else {
            rounded((number.value - start) / width, decimals)
        };
        // Numbers with hundreds of digits can be too far apart to calculate.
        result.is_finite().then(|| result.to_string())
    };
    let is_left = |cell: &&str| !markers.match_cell(cell) && scaled(cell).is_none();
    let not_scaled = column.iter().flatten().filter(is_left).count();

    let changed = change_cells(column, |cell| {
        let parts = Parts::of(cell);
        match scaled(parts.text) {
            Some(number) if number != parts.text => Cow::Owned(parts.with_text(&number)),
            _ => Cow::Borrowed(cell),
        }
    });
    Result {
        changed,
        not_scaled,
        all_equal,
    }
}

/// Six decimals, or more when different numbers would become the same.
fn decimals_for(range: f64, decimals: usize) -> usize {
    // How many steps of the smallest difference fit between lowest and highest.
    let digits_of_steps = range.log10() + decimals as f64;
    let needed = digits_of_steps.ceil() + 1.0;
    // Turning a float into a whole number never fails in Rust. NaN gives 0.
    (needed as usize).clamp(DECIMALS, MOST_DECIMALS)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scaled(cells: &[&str], scaling: Scaling) -> (Vec<String>, Result) {
        let mut column = StringChunked::from_slice("a".into(), cells);
        let result = fix(&mut column, scaling, &MissingMarkers::default());
        let cells = column.iter().flatten().map(str::to_owned).collect();
        (cells, result)
    }

    #[test]
    fn min_max_goes_from_0_to_1() {
        let (cells, result) = scaled(&["-10", "0", "5", "20"], Scaling::MinMax);
        assert_eq!(cells, ["0", "0.333333", "0.5", "1"]);
        assert_eq!((result.changed, result.not_scaled), (4, 0));
    }

    #[test]
    fn z_score_uses_the_deviation_of_the_whole_column() {
        // Average 5, deviation 2. With the one for a sample it would be 2.138.
        let cells = ["2", "4", "4", "4", "5", "5", "7", "9"];
        let (scaled, _) = scaled(&cells, Scaling::ZScore);
        assert_eq!(scaled, ["-1.5", "-0.5", "-0.5", "-0.5", "0", "0", "1", "2"]);
    }

    #[test]
    fn equal_values_become_0_and_never_nan() {
        // The average of three times 0.1 is not exactly 0.1 for a computer.
        for cells in [&["0.1", "0.1", "0.1"][..], &["7"], &["-3", "-3.0"]] {
            for scaling in [Scaling::MinMax, Scaling::ZScore] {
                let (scaled, result) = scaled(cells, scaling);
                assert!(scaled.iter().all(|cell| cell == "0"), "{scaled:?}");
                assert!(result.all_equal);
            }
        }
    }

    #[test]
    fn what_is_not_a_number_stays_and_is_counted() {
        let cells = ["$1", "$3", "two", "€2", "", "NA", " $2 [1]"];
        let (scaled, result) = scaled(&cells, Scaling::MinMax);
        assert_eq!(scaled, ["0", "1", "two", "€2", "", "NA", " 0.5 [1]"]);
        assert_eq!((result.changed, result.not_scaled), (3, 2));
        assert!(!result.all_equal);
    }

    #[test]
    fn different_numbers_stay_different() {
        let cells = ["0", "1", "2", "1000000000"];
        for scaling in [Scaling::MinMax, Scaling::ZScore] {
            let (scaled, _) = scaled(&cells, scaling);
            assert!(
                scaled[0] != scaled[1] && scaled[1] != scaled[2],
                "{scaled:?}"
            );
        }
    }

    #[test]
    fn numbers_too_large_to_calculate_with_stay() {
        let huge = "9".repeat(308);
        let cells = [huge.as_str(), &format!("-{huge}"), "1"];
        for scaling in [Scaling::MinMax, Scaling::ZScore] {
            let (scaled, _) = scaled(&cells, scaling);
            assert!(
                !scaled
                    .iter()
                    .any(|c| c.contains("NaN") || c.contains("inf"))
            );
        }
    }
}

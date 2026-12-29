use std::borrow::Cow;

use polars::prelude::*;
use serde::Deserialize;

use super::{
    cell::{Parts, change_cells},
    numbers::Numbers,
};
use crate::analyze::{statistics::OutlierLimits, types::parse_number};

/// What to do with a number outside the limits that the report explains.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Outliers {
    /// Replace it with the nearest limit.
    Cap,
    Blank,
    DropRow,
}

pub struct Limits {
    limits: OutlierLimits,
    currency: Option<char>,
    // As text, ready to be written.
    lower: String,
    upper: String,
}

impl Limits {
    /// Gives nothing when at least half of the numbers are the same.
    pub fn of(column: &StringChunked) -> Option<Self> {
        let numbers = Numbers::of(column);
        let limits = numbers.statistics.outlier_limits?;
        // Money is rounded to cents, which must not end up outside the limits.
        let written = |limit: f64, cent: f64| {
            let text = numbers.write(limit);
            match parse_number(&text) {
                Some(number) if limits.exclude(number.value) => numbers.write(number.value + cent),
                _ => text,
            }
        };
        Some(Self {
            lower: written(limits.lower, 0.01),
            upper: written(limits.upper, -0.01),
            currency: numbers.currency,
            limits,
        })
    }

    pub fn exclude(&self, cell: &str) -> bool {
        self.nearest(cell).is_some()
    }

    /// The limit that an outlier goes over. Gives nothing for other cells.
    fn nearest(&self, cell: &str) -> Option<&str> {
        let number = parse_number(cell).filter(|number| number.currency == self.currency)?;
        if !self.limits.exclude(number.value) {
            None
        } else if number.value < self.limits.lower {
            Some(&self.lower)
        } else {
            Some(&self.upper)
        }
    }
}

/// Caps or blanks the outliers. Gives the number of cells that changed.
pub fn fix(column: &mut StringChunked, action: Outliers, limits: &Limits) -> usize {
    change_cells(column, |cell| match (limits.nearest(cell), action) {
        (Some(limit), Outliers::Cap) => Cow::Owned(Parts::of(cell).with_text(limit)),
        (Some(_), Outliers::Blank) => Cow::Owned(String::new()),
        _ => Cow::Borrowed(cell),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixed(cells: &[&str], action: Outliers) -> (Vec<String>, usize) {
        let mut column = StringChunked::from_slice("a".into(), cells);
        let limits = Limits::of(&column).unwrap();
        let count = fix(&mut column, action, &limits);
        let cells: Vec<_> = column.iter().flatten().map(str::to_owned).collect();

        // The quartiles stay, so what is left has no outliers.
        let limits = Limits::of(&column).unwrap();
        assert!(!cells.iter().any(|cell| limits.exclude(cell)));
        (cells, count)
    }

    #[test]
    fn caps_to_the_nearest_limit() {
        // Quartiles 2 and 4, so the limits are -1 and 7.
        let cells = ["-50", "2", "3", "4", "900[1]"];
        let (capped, count) = fixed(&cells, Outliers::Cap);
        assert_eq!(capped, ["-1", "2", "3", "4", "7[1]"]);
        assert_eq!(count, 2);
    }

    #[test]
    fn blanks_the_whole_cell() {
        let cells = ["1", "2", "3", "4", "900[1]", "two", "NA"];
        let (blanked, count) = fixed(&cells, Outliers::Blank);
        assert_eq!(blanked, ["1", "2", "3", "4", "", "two", "NA"]);
        assert_eq!(count, 1);
    }

    #[test]
    fn capped_money_stays_within_the_limits() {
        // Quartiles 1.0125 and 1.0375, so the upper limit is 1.075.
        let cells = [
            "$1.00", "$1.01", "$1.02", "$1.03", "$1.04", "$1.06", "$9", "€9",
        ];
        let (capped, count) = fixed(&cells, Outliers::Cap);
        assert!(capped[6].starts_with("$1.") && capped[7] == "€9");
        assert_eq!(count, 1);
    }

    #[test]
    fn equal_numbers_have_no_limits() {
        let column = StringChunked::from_slice("a".into(), &["5", "5", "5", "5", "900"]);
        assert!(Limits::of(&column).is_none());
    }
}

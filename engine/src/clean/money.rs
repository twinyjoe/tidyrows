use std::borrow::Cow;

use polars::prelude::*;

use super::{
    cell::{Parts, change_cells},
    missing::MissingMarkers,
};
use crate::analyze::types::{currencies_in, money_as_plain, parse_number};

#[derive(Debug, PartialEq, Eq)]
pub struct Result {
    pub changed: usize,
    /// Filled cells that are not a number and kept their value.
    pub not_numbers: usize,
}

/// Without their symbols, $5 and 5 € would look like the same amount.
pub fn has_several_currencies(column: &StringChunked) -> bool {
    currencies_in(column.iter().flatten()).len() > 1
}

/// Writes money as plain numbers, such as `$1,200.50` as `1200.50`.
pub fn fix(column: &mut StringChunked, markers: &MissingMarkers) -> Result {
    let is_other = |cell: &&str| !markers.match_cell(cell) && parse_number(cell).is_none();
    let not_numbers = column.iter().flatten().filter(is_other).count();
    let changed = change_cells(column, |cell| {
        let parts = Parts::of(cell);
        match money_as_plain(parts.text) {
            Some(amount) => Cow::Owned(parts.with_text(&amount)),
            None => Cow::Borrowed(cell),
        }
    });
    Result {
        changed,
        not_numbers,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn column(cells: &[&str]) -> StringChunked {
        StringChunked::from_slice("a".into(), cells)
    }

    #[test]
    fn writes_money_as_plain_numbers() {
        let mut column = column(&["$1,200.50", "($5)", "-$5", "$ 4.50 ", "$5[2]", "7.10"]);
        let result = fix(&mut column, &MissingMarkers::default());
        let fixed: Vec<_> = column.iter().flatten().collect();
        assert_eq!(fixed, ["1200.50", "-5", "-5", "4.50 ", "5[2]", "7.10"]);
        assert_eq!((result.changed, result.not_numbers), (5, 0));
    }

    #[test]
    fn never_guesses_an_amount() {
        let cells = ["€1.200", "€4,50", "two", "", "NULL"];
        let mut column = column(&cells);
        let result = fix(&mut column, &MissingMarkers::default());
        let fixed: Vec<_> = column.iter().flatten().collect();
        assert_eq!(fixed, cells);
        assert_eq!((result.changed, result.not_numbers), (0, 3));
    }

    #[test]
    fn notices_several_currencies() {
        assert!(has_several_currencies(&column(&["$5", "1", "5 €"])));
        assert!(!has_several_currencies(&column(&["$5", "1", "$6"])));
    }
}

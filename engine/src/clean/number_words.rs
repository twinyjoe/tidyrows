use std::borrow::Cow;

use polars::prelude::*;

use super::cell::{Parts, change_cells};
use crate::analyze::types::parse_number_words;

/// Writes numbers in words as digits, such as `forty` as `40`, and counts them.
pub fn fix(column: &mut StringChunked) -> usize {
    change_cells(column, |cell| {
        let parts = Parts::of(cell);
        match parse_number_words(parts.text) {
            Some(number) => Cow::Owned(parts.with_text(&number.to_string())),
            None => Cow::Borrowed(cell),
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_words_as_digits_and_keeps_the_rest() {
        let cells = ["forty", " Two [1]", "40", "forty cats", "nan", ""];
        let mut column = StringChunked::from_slice("a".into(), &cells);
        assert_eq!(fix(&mut column), 2);
        let fixed: Vec<_> = column.iter().flatten().collect();
        assert_eq!(fixed, ["40", " 2 [1]", "40", "forty cats", "nan", ""]);
    }
}

use polars::prelude::*;

use crate::analyze::repeated_rows;

/// Marks every row that is the same as an earlier one with `false`.
pub fn rows_to_keep(columns: &[StringChunked], row_count: usize) -> Vec<bool> {
    let columns: Vec<_> = columns.iter().collect();
    let mut keep = vec![true; row_count];
    for index in repeated_rows(&columns, row_count) {
        keep[index] = false;
    }
    keep
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_first_of_each_repeated_row() {
        let columns = [
            StringChunked::from_slice("a".into(), &["x", "y", "x", "x"]),
            StringChunked::from_slice("b".into(), &["1", "1", "1", "2"]),
        ];
        assert_eq!(rows_to_keep(&columns, 4), [true, true, false, true]);
    }
}

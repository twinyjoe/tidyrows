use std::borrow::Cow;

use polars::prelude::*;

use super::cell::{Parts, change_cells};

/// Removes marks such as `[2]` or `*` at the end. Gives the number of cells that
/// changed.
pub fn fix(column: &mut StringChunked) -> usize {
    change_cells(column, |cell| {
        let parts = Parts::of(cell);
        if parts.has_note() {
            Cow::Owned(parts.without_note())
        } else {
            Cow::Borrowed(cell)
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn removes_marks_but_not_a_cell_that_is_only_a_mark() {
        let cells = ["7[2]", "Tour †[4]", "[3]", "*", "7", "", " 5* "];
        let mut column = StringChunked::from_slice("a".into(), &cells);
        assert_eq!(fix(&mut column), 3);
        let fixed: Vec<_> = column.iter().flatten().collect();
        assert_eq!(fixed, ["7", "Tour", "[3]", "*", "7", "", " 5 "]);
    }
}

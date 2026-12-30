use std::borrow::Cow;

use polars::prelude::*;

use crate::analyze::types::without_footnotes;

/// Gives every cell its new value, and counts the ones that got one. A column
/// where nothing changes is not copied.
pub fn change_cells(
    column: &mut StringChunked,
    change: impl for<'a> Fn(&'a str) -> Cow<'a, str> + Copy,
) -> usize {
    let changes = |value: &&str| matches!(change(value), Cow::Owned(_));
    let count = column.iter().flatten().filter(changes).count();
    if count > 0 {
        *column = column.apply_values(change);
    }
    count
}

/// A cell such as ` $5 [2] `, taken apart. A fix changes only the text, so it
/// does not also remove spaces or a footnote mark that the user wants to keep.
pub struct Parts<'a> {
    before: &'a str,
    pub text: &'a str,
    /// The footnote marks with the spaces in front of them.
    note: &'a str,
    after: &'a str,
}

impl<'a> Parts<'a> {
    pub fn of(cell: &'a str) -> Self {
        let rest = cell.trim_start();
        let trimmed = rest.trim_end();
        let text = without_footnotes(trimmed);
        Self {
            before: &cell[..cell.len() - rest.len()],
            text,
            note: &trimmed[text.len()..],
            after: &rest[trimmed.len()..],
        }
    }

    pub fn has_note(&self) -> bool {
        !self.note.is_empty()
    }

    pub fn without_note(&self) -> String {
        [self.before, self.text, self.after].concat()
    }

    pub fn with_text(&self, text: &str) -> String {
        [self.before, text, self.note, self.after].concat()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_a_cell_apart_and_puts_it_together() {
        for cell in ["", "  ", "Tour", " $5 [2][a] ", "[3]", "\tTour *", " é† "] {
            let parts = Parts::of(cell);
            assert_eq!(parts.with_text(parts.text), cell, "{cell:?}");
        }
        let parts = Parts::of(" $5 [2] ");
        assert_eq!((parts.text, parts.note), ("$5", " [2]"));
        assert_eq!(parts.without_note(), " $5 ");
    }
}

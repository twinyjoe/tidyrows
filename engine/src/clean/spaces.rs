use std::borrow::Cow;

use polars::prelude::*;

/// Trims every cell and makes repeated spaces one. Gives the number of cells
/// that changed. A column without extra spaces is not copied.
pub fn fix(columns: &mut [StringChunked]) -> usize {
    let mut total = 0;
    for column in columns {
        let changes = |value: &str| matches!(without_extra_spaces(value), Cow::Owned(_));
        let count = column.iter().flatten().filter(|v| changes(v)).count();
        if count > 0 {
            *column = column.apply_values(without_extra_spaces);
            total += count;
        }
    }
    total
}

/// Gives a new value only if there is something to fix. Line breaks and tabs
/// inside a value stay, because they can be there on purpose.
fn without_extra_spaces(value: &str) -> Cow<'_, str> {
    let trimmed = value.trim();
    if trimmed == value && !value.contains("  ") {
        return Cow::Borrowed(value);
    }
    let mut fixed = String::with_capacity(trimmed.len());
    for c in trimmed.chars() {
        if c != ' ' || !fixed.ends_with(' ') {
            fixed.push(c);
        }
    }
    Cow::Owned(fixed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fixes_what_the_report_calls_extra_spaces() {
        for (value, expected) in [
            (" Ann ", "Ann"),
            ("Old    Town", "Old Town"),
            ("  Old  Town\t", "Old Town"),
            ("\u{a0}Ann\u{a0}", "Ann"),
            ("   ", ""),
        ] {
            assert_eq!(without_extra_spaces(value), expected, "{value:?}");
        }
    }

    #[test]
    fn leaves_other_values_alone() {
        for value in ["", "Ann Lee", "007", "one\ntwo", "a\tb", "José"] {
            let result = without_extra_spaces(value);
            assert!(matches!(result, Cow::Borrowed(same) if same == value));
        }
    }

    #[test]
    fn counts_the_cells_that_changed() {
        let column = |values: &[&str]| StringChunked::from_slice("a".into(), values);
        let mut columns = [column(&[" a", "b", "c  d"]), column(&["1", "2", "3"])];
        assert_eq!(fix(&mut columns), 2);
        assert_eq!(columns[0].get(2), Some("c d"));
        assert_eq!(columns[1].get(2), Some("3"));
    }
}

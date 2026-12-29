use std::borrow::Cow;

use polars::prelude::*;

use super::cell::{Parts, change_cells};
use crate::analyze::types::is_missing;

/// Writes people's names in title case when they are all upper or all lower
/// case. Mixed case, such as `McDonald`, is there on purpose and stays. Gives
/// the number of cells that changed.
pub fn fix(column: &mut StringChunked) -> usize {
    change_cells(column, |cell| {
        let parts = Parts::of(cell);
        // `NULL` is not somebody's name.
        if is_missing(cell) || has_mixed_case(parts.text) {
            return Cow::Borrowed(cell);
        }
        let name = title_case(parts.text);
        if name == parts.text {
            Cow::Borrowed(cell)
        } else {
            Cow::Owned(parts.with_text(&name))
        }
    })
}

fn has_mixed_case(name: &str) -> bool {
    name.chars().any(char::is_uppercase) && name.chars().any(char::is_lowercase)
}

fn title_case(name: &str) -> String {
    let lower = name.to_lowercase();
    let mut result = String::with_capacity(lower.len());
    for word in lower.split_inclusive([' ', '-', '.', '(', '"']) {
        // `john smith iii` has a number at the end.
        if matches!(word, "ii" | "iii" | "iv") {
            result.push_str(&word.to_uppercase());
            continue;
        }
        let mut start = true;
        for (at, letter) in word.char_indices() {
            if start {
                result.extend(letter.to_uppercase());
            } else {
                result.push(letter);
            }
            // `o'brien` has two capital letters, but `john's` has one.
            let after = word[at + letter.len_utf8()..].chars();
            start =
                matches!(letter, '\'' | '’') && after.take_while(|c| c.is_alphabetic()).count() > 1;
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixed(name: &str) -> String {
        let mut column = StringChunked::from_slice("a".into(), &[name]);
        fix(&mut column);
        column.get(0).unwrap().to_owned()
    }

    #[test]
    fn writes_names_in_title_case() {
        for (name, expected) in [
            ("TOM TORRES", "Tom Torres"),
            ("maria lind", "Maria Lind"),
            ("JEAN-LUC O'BRIEN", "Jean-Luc O'Brien"),
            ("j.r. d’angelo", "J.R. D’Angelo"),
            ("josé ÁLVAREZ", "josé ÁLVAREZ"),
            ("ÉMILE ZOLA", "Émile Zola"),
            ("jose\u{301}e lind", "Jose\u{301}e Lind"),
            ("john smith iii", "John Smith III"),
            ("JOHN'S", "John's"),
            (" tom  torres ", " Tom  Torres "),
            ("ANNA LEE[a]", "Anna Lee[a]"),
        ] {
            assert_eq!(fixed(name), expected, "{name:?}");
        }
    }

    #[test]
    fn leaves_other_values_alone() {
        for name in [
            "McDonald",
            "Tom Torres",
            "J. Smith",
            "NULL",
            "n/a",
            "UNKNOWN",
            "",
            "  ",
            "123",
            "李雷",
        ] {
            assert_eq!(fixed(name), name);
        }
    }
}

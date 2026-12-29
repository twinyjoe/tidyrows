use std::{
    io::{self, Write},
    ops::Range,
};

use polars::prelude::*;

/// Writes the column names as UTF-8 text.
///
/// `with_mark` puts a byte order mark in front. Excel needs it to show letters
/// such as `é` correctly.
pub fn write_header(
    out: &mut impl Write,
    names: &[String],
    separator: u8,
    with_mark: bool,
) -> io::Result<()> {
    if with_mark {
        out.write_all("\u{feff}".as_bytes())?;
    }
    // Programs look at the header to find the separator, so every character that
    // could be one is quoted there.
    write_row(out, names.iter().map(String::as_str), separator, b",;\t")
}

/// Writes some rows of a table, with one `\n` after each.
pub fn write_rows(
    out: &mut impl Write,
    columns: &[StringChunked],
    rows: Range<usize>,
    separator: u8,
) -> io::Result<()> {
    let columns: Vec<_> = columns
        .iter()
        .map(|column| column.slice(rows.start as i64, rows.len()))
        .collect();
    let mut cells: Vec<_> = columns.iter().map(|column| column.iter()).collect();
    for _ in rows {
        let row = cells
            .iter_mut()
            .map(|column| column.next().flatten().unwrap_or_default());
        write_row(out, row, separator, &[separator])?;
    }
    Ok(())
}

fn write_row<'a>(
    out: &mut impl Write,
    values: impl ExactSizeIterator<Item = &'a str>,
    separator: u8,
    quoted_separators: &[u8],
) -> io::Result<()> {
    let is_only_value = values.len() == 1;
    for (index, value) in values.enumerate() {
        if index > 0 {
            out.write_all(&[separator])?;
        }
        let needs_quotes = value
            .bytes()
            .any(|byte| matches!(byte, b'"' | b'\n' | b'\r') || quoted_separators.contains(&byte))
            // Otherwise this would be a blank line, which many programs skip.
            || (is_only_value && value.trim().is_empty());
        if needs_quotes {
            write!(out, "\"{}\"", value.replace('"', "\"\""))?;
        } else {
            out.write_all(value.as_bytes())?;
        }
    }
    out.write_all(b"\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::csv::read_csv;

    fn rewritten(file: &[u8]) -> Vec<u8> {
        let table = read_csv(file).unwrap();
        let columns: Vec<_> = table
            .cells
            .columns()
            .iter()
            .map(|column| column.str().unwrap().clone())
            .collect();
        let mut out = Vec::new();
        write_header(&mut out, &table.names, table.separator, table.needs_mark).unwrap();
        // In two parts, which must not show.
        let rows = table.cells.height();
        for part in [0..rows / 2, rows / 2..rows] {
            write_rows(&mut out, &columns, part, table.separator).unwrap();
        }

        // Whatever the file looks like, reading it again gives the same table.
        let again = read_csv(&out).unwrap();
        assert_eq!(again.names, table.names);
        assert_eq!(again.separator, table.separator);
        assert!(again.cells.equals(&table.cells));
        out
    }

    #[test]
    fn a_simple_file_stays_the_same() {
        for file in [
            "code,name\n00123,Ann\n7,\n",
            "a;b\n1,5;2\n",
            "a\tb\n1\t2\n",
            "a,a,\n1,2,3\n",
        ] {
            assert_eq!(rewritten(file.as_bytes()), file.as_bytes(), "{file:?}");
        }
    }

    #[test]
    fn quotes_only_what_needs_it() {
        let file = "a,b\n\"x,y\",\"say \"\"hi\"\"\"\n\"one\ntwo\",\"plain\"\n";
        let expected = "a,b\n\"x,y\",\"say \"\"hi\"\"\"\n\"one\ntwo\",plain\n";
        assert_eq!(rewritten(file.as_bytes()), expected.as_bytes());
    }

    #[test]
    fn a_header_cannot_be_taken_for_another_separator() {
        let file = b"\"x,y,z\";b\n1;2\n";
        assert_eq!(rewritten(file), file);
        rewritten(b"\"a;b\"\n1\n");
    }

    #[test]
    fn blank_cells_in_a_single_column_stay_rows() {
        assert_eq!(rewritten(b"a\n1\n\n3\n\"\"\n"), b"a\n1\n\"\"\n3\n\"\"\n");
        rewritten(b"a\n1\n\"  \"\n");
    }

    #[test]
    fn every_line_end_becomes_the_usual_one() {
        assert_eq!(rewritten(b"a,b\r\n1,2\r\n"), b"a,b\n1,2\n");
        assert_eq!(rewritten(b"a,b\r1,2\r"), b"a,b\n1,2\n");
    }

    #[test]
    fn marks_the_encoding_when_the_original_was_not_plain_utf_8() {
        let plain = "a\nJosé\n".as_bytes();
        let marked = "\u{feff}a\nJosé\n".as_bytes();
        assert_eq!(rewritten(plain), plain);
        assert_eq!(rewritten(marked), marked);
        assert_eq!(rewritten(b"a\nJos\xe9\n"), marked);
    }
}

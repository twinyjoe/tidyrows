use std::io::Cursor;

use polars::prelude::*;

use super::{
    decode::{Encoding, decode},
    layout::Layout,
};
use crate::error::EngineError;

pub struct Table {
    /// The header as written. Names can repeat, which Polars does not allow.
    pub names: Vec<String>,
    pub cells: DataFrame,
    pub encoding: Encoding,
    pub separator: u8,
    /// Whether a new version of the file should start with a byte order mark.
    /// Plain UTF-8 did without one. Other files would lose letters in Excel.
    pub needs_mark: bool,
}

/// Reads a file with every column as text, so `00123` keeps its zeros.
pub fn read_csv(bytes: &[u8]) -> Result<Table, EngineError> {
    let (text, encoding) = decode(bytes)?;
    let layout = Layout::check(&text)?;

    let cells = CsvReadOptions::default()
        // Looking at 0 rows means Polars guesses no types and keeps text.
        .with_infer_schema_length(Some(0))
        .map_parse_options(|options| {
            options
                .with_separator(layout.separator)
                .with_eol_char(layout.line_end)
                .with_missing_is_null(false)
        })
        .into_reader_with_file_handle(Cursor::new(layout.text.as_bytes()))
        .finish()?;

    // If the two disagree about the file, a report could be wrong.
    if cells.shape() != (layout.row_count, layout.names.len()) {
        return Err(EngineError::UnreadableCsv(polars_err!(
            ShapeMismatch: "the table has another size than the file"
        )));
    }
    Ok(Table {
        names: layout.names,
        cells,
        encoding,
        separator: layout.separator,
        needs_mark: encoding != Encoding::Utf8 || bytes.starts_with("\u{feff}".as_bytes()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cells(table: &Table, column: &str) -> Vec<String> {
        let column = table.cells.column(column).unwrap().str().unwrap();
        column.iter().map(|v| v.unwrap().to_string()).collect()
    }

    #[test]
    fn keeps_every_value_exactly_as_written() {
        let table = read_csv(b"code,name,note\n00123, Ann ,\n7,\"Lee, Jo\",NA\n").unwrap();

        assert_eq!(table.cells.height(), 2);
        assert_eq!(cells(&table, "code"), ["00123", "7"]);
        assert_eq!(cells(&table, "name"), [" Ann ", "Lee, Jo"]);
        assert_eq!(cells(&table, "note"), ["", "NA"]);
    }

    #[test]
    fn detects_commas_semicolons_and_tabs() {
        for separator in [",", ";", "\t"] {
            let file = format!("a{separator}b\n1{separator}2\n");
            let table = read_csv(file.as_bytes()).unwrap();
            assert_eq!(cells(&table, "b"), ["2"], "{separator:?}");
        }
    }

    #[test]
    fn ignores_separators_inside_quotes() {
        let table = read_csv(b"\"x,y,z\";b\n1;2\n").unwrap();
        assert_eq!(cells(&table, "b"), ["2"]);
    }

    #[test]
    fn reads_quoted_line_breaks_windows_line_ends_and_a_byte_order_mark() {
        let table = read_csv(b"\xef\xbb\xbfa,b\r\n\"one\ntwo\",3\r\n").unwrap();
        assert_eq!(cells(&table, "a"), ["one\ntwo"]);
        assert_eq!(cells(&table, "b"), ["3"]);
    }

    #[test]
    fn reads_a_file_with_only_a_header() {
        let table = read_csv(b"a,b\n").unwrap();
        assert_eq!(table.cells.shape(), (0, 2));
    }

    #[test]
    fn rejects_an_empty_file() {
        for file in [&b""[..], b" \n\n"] {
            assert!(matches!(read_csv(file), Err(EngineError::EmptyFile)));
        }
    }

    #[test]
    fn reads_old_mac_line_ends() {
        let table = read_csv(b"a,b\r1,2\r3,4\r").unwrap();
        assert_eq!(cells(&table, "b"), ["2", "4"]);
    }

    #[test]
    fn a_blank_line_is_a_blank_row_except_at_the_end() {
        let table = read_csv(b"a,b\n1,2\n\n3,4\n\n\n").unwrap();
        assert_eq!(cells(&table, "a"), ["1", "", "3"]);
        let table = read_csv(b"a\n1\n\n3\n\n").unwrap();
        assert_eq!(cells(&table, "a"), ["1", "", "3"]);
    }

    #[test]
    fn keeps_column_names_as_written() {
        let table = read_csv(b"a,a,,\"say \"\"hi\"\"\",\"two\nlines\"\n1,2,3,4,5\n").unwrap();
        assert_eq!(table.names, ["a", "a", "", "say \"hi\"", "two\nlines"]);
        assert_eq!(table.cells.height(), 1);
    }

    #[test]
    fn reads_other_encodings() {
        let table = read_csv(b"name;city\nJos\xe9;K\xf6ln\n").unwrap();
        assert_eq!(cells(&table, "city"), ["K\u{f6}ln"]);
        assert_eq!(table.encoding, Encoding::Windows1252);
    }

    #[test]
    fn hides_cell_values_in_errors() {
        for file in ["a,b\n1,2\nsecret\n", "a,b\nsecret\"x,1\n"] {
            let error = read_csv(file.as_bytes()).err().unwrap();
            assert!(!error.to_string().contains("secret"), "{error}");
        }
    }
}

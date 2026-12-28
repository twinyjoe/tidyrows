use std::io::Cursor;

use polars::prelude::*;

use crate::error::EngineError;

/// Reads a UTF-8 file with every column as text, so `00123` keeps its zeros.
pub fn read_csv(bytes: &[u8]) -> Result<DataFrame, EngineError> {
    if bytes.trim_ascii().is_empty() {
        return Err(EngineError::EmptyFile);
    }

    let table = CsvReadOptions::default()
        // Looking at 0 rows means Polars guesses no types and keeps text.
        .with_infer_schema_length(Some(0))
        .map_parse_options(|options| {
            options
                .with_separator(detect_separator(bytes))
                .with_missing_is_null(false)
        })
        .into_reader_with_file_handle(Cursor::new(bytes))
        .finish()?;
    Ok(table)
}

/// Picks the separator that appears most in the header, ignoring quoted text.
/// A tie goes to the earlier one in the list, so the default is a comma.
fn detect_separator(bytes: &[u8]) -> u8 {
    const SEPARATORS: &[u8; 3] = b",;\t";
    let mut counts = [0_usize; SEPARATORS.len()];
    let mut quoted = false;

    for &byte in bytes {
        match byte {
            b'"' => quoted = !quoted,
            _ if quoted => {}
            b'\n' => break,
            _ => {
                if let Some(index) = SEPARATORS.iter().position(|&s| s == byte) {
                    counts[index] += 1;
                }
            }
        }
    }

    let mut best = 0;
    for index in 1..SEPARATORS.len() {
        if counts[index] > counts[best] {
            best = index;
        }
    }
    SEPARATORS[best]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cells(table: &DataFrame, column: &str) -> Vec<String> {
        let column = table.column(column).unwrap().str().unwrap();
        column.iter().map(|v| v.unwrap().to_string()).collect()
    }

    #[test]
    fn keeps_every_value_exactly_as_written() {
        let table = read_csv(b"code,name,note\n00123, Ann ,\n7,\"Lee, Jo\",NA\n").unwrap();

        assert_eq!(table.height(), 2);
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
        assert_eq!((table.height(), table.width()), (0, 2));
    }

    #[test]
    fn rejects_an_empty_file() {
        for file in [&b""[..], b" \n\n"] {
            assert!(matches!(read_csv(file), Err(EngineError::EmptyFile)));
        }
    }

    #[test]
    fn hides_cell_values_in_errors() {
        let error = read_csv(b"a,b\n1,2\nsecret,\xff\n").unwrap_err();
        assert_eq!(error.to_string(), "the file cannot be read as CSV");
    }
}

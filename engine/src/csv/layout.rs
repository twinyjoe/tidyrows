use crate::error::EngineError;

/// More would make a report that no browser can show.
const MAX_COLUMNS: usize = 1000;

/// Rows and cells fill the memory long before the text of a file does. A small
/// file of mostly blank cells can hold so many that the engine would be stopped.
const MAX_ROWS: usize = 2_000_000;
const MAX_CELLS: usize = 10_000_000;

/// How a file is built up. Polars fills short rows with blanks and says little
/// about bad ones, so this checks every row first.
#[derive(Debug)]
pub struct Layout<'a> {
    pub names: Vec<String>,
    /// Rows below the header. A blank line between two rows counts as a row, as
    /// in a spreadsheet.
    pub row_count: usize,
    pub separator: u8,
    pub line_end: u8,
    /// The file without blank lines at the end.
    pub text: &'a str,
}

struct Row {
    field_count: usize,
    end: usize,
}

impl<'a> Layout<'a> {
    pub fn check(text: &'a str) -> Result<Self, EngineError> {
        if text.trim().is_empty() {
            return Err(EngineError::EmptyFile);
        }

        let (separator, line_end) = detect_separators(text.as_bytes());
        let mut layout = Self {
            names: Vec::new(),
            row_count: 0,
            separator,
            line_end,
            text,
        };

        let mut names = Vec::new();
        let header = layout.read_row(0, 1, |name| {
            if names.len() < MAX_COLUMNS {
                names.push(unquote(name));
            }
        })?;
        if header.field_count > MAX_COLUMNS {
            return Err(EngineError::TooManyColumns {
                found: header.field_count,
                limit: MAX_COLUMNS,
            });
        }
        if names.iter().all(|name| name.trim().is_empty()) {
            return Err(EngineError::NoHeader);
        }

        let mut end = header.end;
        let (mut start, mut number) = (layout.next_line(header.end), 1);
        while start < text.len() {
            number += 1;
            let row = layout.read_row(start, number, |_| {})?;
            if !text[start..row.end].trim_matches(' ').is_empty() {
                if row.field_count != names.len() {
                    return Err(EngineError::RowLengthMismatch {
                        row: number,
                        found: row.field_count,
                        expected: names.len(),
                    });
                }
                layout.row_count = number - 1;
                end = row.end;
            }
            start = layout.next_line(row.end);
        }

        if layout.row_count > MAX_ROWS {
            return Err(EngineError::TooManyRows {
                found: layout.row_count,
                limit: MAX_ROWS,
            });
        }
        let cell_count = layout.row_count * names.len();
        if cell_count > MAX_CELLS {
            return Err(EngineError::TooManyCells {
                found: cell_count,
                limit: MAX_CELLS,
            });
        }

        layout.names = names;
        layout.text = &text[..end];
        Ok(layout)
    }

    /// Reads one row from `start`, and passes on each value as written.
    fn read_row(
        &self,
        start: usize,
        number: usize,
        mut on_value: impl FnMut(&str),
    ) -> Result<Row, EngineError> {
        let bytes = self.text.as_bytes();
        let bad_quotes = EngineError::BadQuotes { row: number };
        let (mut at, mut field_count) = (start, 0);
        loop {
            let value_start = at;
            if bytes.get(at) == Some(&b'"') {
                let Some(closing) = closing_quote(bytes, at + 1) else {
                    return Err(bad_quotes);
                };
                at = closing + 1;
            }
            while at < bytes.len() && bytes[at] != self.separator && !self.is_line_end(at) {
                // Only the start and end of a value may have a quotation mark,
                // so a quoted value must be over by now.
                if bytes[at] == b'"' || bytes[value_start] == b'"' {
                    return Err(bad_quotes);
                }
                at += 1;
            }

            on_value(&self.text[value_start..at]);
            field_count += 1;
            if bytes.get(at) != Some(&self.separator) {
                return Ok(Row {
                    field_count,
                    end: at,
                });
            }
            at += 1;
        }
    }

    fn is_line_end(&self, at: usize) -> bool {
        let bytes = self.text.as_bytes();
        bytes[at] == self.line_end || bytes[at..].starts_with(b"\r\n")
    }

    /// Where the next line starts, given where this one ends.
    fn next_line(&self, end: usize) -> usize {
        let is_pair = self.text.as_bytes()[end..].starts_with(b"\r\n");
        end + if is_pair { 2 } else { 1 }
    }
}

/// Two quotation marks in a row stand for one inside the value.
fn closing_quote(bytes: &[u8], mut at: usize) -> Option<usize> {
    loop {
        at += bytes.get(at..)?.iter().position(|&byte| byte == b'"')?;
        if bytes.get(at + 1) != Some(&b'"') {
            return Some(at);
        }
        at += 2;
    }
}

fn unquote(value: &str) -> String {
    match value.strip_prefix('"').and_then(|v| v.strip_suffix('"')) {
        Some(inner) => inner.replace("\"\"", "\""),
        None => value.to_owned(),
    }
}

/// Finds the separator between values and the one between lines.
///
/// The first is what appears most in the header, ignoring quoted text. A tie
/// goes to the earlier one in the list, so the default is a comma.
fn detect_separators(bytes: &[u8]) -> (u8, u8) {
    const SEPARATORS: &[u8; 3] = b",;\t";
    let mut counts = [0_usize; SEPARATORS.len()];
    let mut line_end = b'\n';
    let mut quoted = false;

    for (at, &byte) in bytes.iter().enumerate() {
        match byte {
            b'"' => quoted = !quoted,
            _ if quoted => {}
            b'\n' => break,
            b'\r' => {
                // Excel can still save files with the old Mac line ends.
                if bytes.get(at + 1) != Some(&b'\n') {
                    line_end = b'\r';
                }
                break;
            }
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
    (SEPARATORS[best], line_end)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn error(text: &str) -> String {
        Layout::check(text).unwrap_err().to_string()
    }

    #[test]
    fn names_the_first_row_with_another_length() {
        let short = "a,b,c\n1,2,3\n1,2\n1\n";
        assert_eq!(error(short), "Row 3 has 2 values, expected 3.");
        // The value with a line break is still one row in a spreadsheet.
        let long = "a,b\n\"x\ny\",2\n1,2,3\n";
        assert_eq!(error(long), "Row 3 has 3 values, expected 2.");
    }

    #[test]
    fn names_the_row_with_a_misplaced_quotation_mark() {
        for text in [
            "a,b\n1,2\n1,\"never closed\n5,6\n",
            "a,b\n1,2\n5\" pipe,1\n",
            "a,b\n1,2\n\"x\"y,1\n",
            "a,b\n1,2\n1, \"x\"\n",
        ] {
            let message = "Row 3 has a quotation mark in the wrong place.";
            assert_eq!(error(text), message, "{text:?}");
        }
    }

    #[test]
    fn needs_a_first_row_with_names() {
        for text in ["\na,b\n1,2\n", ",,\n1,2,3\n", "\"\"\n1\n"] {
            assert!(matches!(Layout::check(text), Err(EngineError::NoHeader)));
        }
    }

    #[test]
    fn limits_the_number_of_columns() {
        let header = |count: usize| vec!["a"; count].join(",");
        assert_eq!(Layout::check(&header(1000)).unwrap().names.len(), 1000);
        let too_wide = header(1001);
        let result = Layout::check(&too_wide);
        assert!(matches!(
            result,
            Err(EngineError::TooManyColumns { found: 1001, .. })
        ));
    }

    #[test]
    fn limits_the_number_of_rows() {
        let file = |rows: usize| format!("a\n{}", "1\n".repeat(rows));
        // Blank lines at the end are not rows.
        let largest = file(MAX_ROWS) + "\n\n";
        assert_eq!(Layout::check(&largest).unwrap().row_count, MAX_ROWS);
        let message = "The file has 2000001 rows, the limit is 2000000.";
        assert_eq!(error(&file(MAX_ROWS + 1)), message);
    }

    #[test]
    fn limits_the_number_of_cells() {
        let row = ",".repeat(99) + "\n";
        let file = |rows: usize| format!("a{row}{}", row.repeat(rows));
        assert_eq!(Layout::check(&file(100_000)).unwrap().row_count, 100_000);
        let message = "The file has 10000100 cells, the limit is 10000000.";
        assert_eq!(error(&file(100_001)), message);
    }

    #[test]
    fn counts_blank_lines_only_between_rows() {
        for text in ["a,b\n1,2\n\n3,4\n\n \n", "a,b\r\n1,2\r\n\r\n3,4\r\n\r\n"] {
            let layout = Layout::check(text).unwrap();
            assert_eq!(layout.row_count, 3, "{text:?}");
            assert!(layout.text.ends_with("3,4"));
        }
        // The blank line still counts for the rows below it.
        let message = "Row 4 has 1 values, expected 2.";
        assert_eq!(error("a,b\n1,2\n\n3\n"), message);
    }
}

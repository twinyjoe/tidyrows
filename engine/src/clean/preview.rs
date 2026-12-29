use std::collections::BTreeMap;

use polars::prelude::*;
use serde::Serialize;

use crate::{
    csv::{Table, read_csv},
    error::EngineError,
};

/// How many rows of the clean file a preview shows.
pub const ROWS: usize = 100;

/// A cell can hold a whole book, which no page needs.
const LONGEST_VALUE: usize = 200;

/// The first rows of a clean file. It holds cell values, so never log it.
#[derive(Serialize)]
pub struct Preview {
    columns: Vec<String>,
    rows: Vec<PreviewRow>,
}

#[derive(Serialize)]
struct PreviewRow {
    /// The row number in the original, as a spreadsheet shows it.
    row: usize,
    cells: Vec<String>,
    /// The old values of the changed cells, by the position of the column.
    before: BTreeMap<usize, String>,
}

impl Preview {
    /// Reads the start of a clean file. `rows` gives the position in the original
    /// for each of its rows.
    pub fn read(start: &[u8], original: &Table, rows: &[usize]) -> Result<Self, EngineError> {
        let table = read_csv(start)?;
        let columns = |table: &Table| -> PolarsResult<Vec<StringChunked>> {
            let columns = table.cells.columns().iter();
            columns.map(|column| column.str().cloned()).collect()
        };
        let (old, new) = (columns(original)?, columns(&table)?);

        let rows = rows.iter().take(table.cells.height()).enumerate();
        let rows = rows.map(|(index, &old_index)| {
            let mut row = PreviewRow {
                row: old_index + 2,
                cells: Vec::with_capacity(new.len()),
                before: BTreeMap::new(),
            };
            for (position, (new, old)) in new.iter().zip(&old).enumerate() {
                let cell = new.get(index).unwrap_or_default();
                let before = old.get(old_index).unwrap_or_default();
                row.cells.push(shortened(cell));
                if cell != before {
                    row.before.insert(position, shortened(before));
                }
            }
            row
        });
        Ok(Self {
            rows: rows.collect(),
            columns: table.names,
        })
    }
}

fn shortened(value: &str) -> String {
    match value.char_indices().nth(LONGEST_VALUE) {
        Some((end, _)) => format!("{}…", &value[..end]),
        None => value.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;
    use crate::clean::{Options, clean};

    fn preview(file: &str) -> Value {
        let table = read_csv(file.as_bytes()).unwrap();
        let cleaned = clean(&table, &Options::default()).unwrap();
        serde_json::to_value(cleaned.write(&mut Vec::new()).unwrap()).unwrap()
    }

    #[test]
    fn shows_new_values_with_the_old_ones() {
        let expected: Value =
            serde_json::from_str(include_str!("../../../contracts/preview.json")).unwrap();
        assert_eq!(preview("a,b\n x,1\nx,1\ny,2\n"), expected);
    }

    #[test]
    fn shows_100_rows_of_a_longer_file() {
        let rows: String = (0..150).map(|n| format!("{n}\n")).collect();
        let preview = preview(&format!("a\n{rows}"));
        let shown = preview["rows"].as_array().unwrap();
        assert_eq!((shown.len(), &shown[99]["cells"][0]), (100, &json!("99")));
    }

    #[test]
    fn a_file_with_only_a_header_has_no_rows() {
        assert_eq!(
            preview("a,b\n"),
            json!({ "columns": ["a", "b"], "rows": [] })
        );
    }

    #[test]
    fn cuts_long_values() {
        let preview = preview(&format!("a\n{} \n", "é".repeat(500)));
        let cell = preview["rows"][0]["cells"][0].as_str().unwrap();
        assert_eq!(cell.chars().count(), LONGEST_VALUE + 1);
        assert!(cell.ends_with('…'));
    }
}

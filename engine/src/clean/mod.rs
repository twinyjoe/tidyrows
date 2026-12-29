mod duplicates;
mod spaces;

use std::io::{self, Write};

use polars::prelude::*;

use crate::{
    csv::{Table, write_csv},
    error::EngineError,
};

/// The fixes to apply. The default is what the page suggests.
pub struct Options {
    /// Trim the ends of every cell and make repeated spaces one.
    pub spaces: bool,
    /// Remove rows that are the same as an earlier one.
    pub duplicates: bool,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            spaces: true,
            duplicates: true,
        }
    }
}

/// What cleaning did to the whole file.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Changes {
    /// Cells in the clean file that differ from the original.
    pub changed_cells: usize,
    /// Cells with extra spaces, also in rows that were removed afterwards.
    pub spaces: usize,
    /// Rows removed as duplicates.
    pub duplicates: usize,
}

/// A clean copy of a table. It holds cell values, so never log it.
pub struct Cleaned<'a> {
    original: &'a Table,
    columns: Vec<StringChunked>,
    /// For each row that is left, its position in the original.
    rows: Vec<usize>,
    pub changes: Changes,
}

/// Applies the chosen fixes to a copy. Each step sees the output of the one
/// before it, so rows that differ only in extra spaces are duplicates here.
pub fn clean<'a>(table: &'a Table, options: &Options) -> Result<Cleaned<'a>, EngineError> {
    let columns = table
        .cells
        .columns()
        .iter()
        .map(|column| column.str().cloned())
        .collect::<PolarsResult<_>>()?;
    let mut cleaned = Cleaned {
        original: table,
        columns,
        rows: (0..table.cells.height()).collect(),
        changes: Changes::default(),
    };

    if options.spaces {
        cleaned.changes.spaces = spaces::fix(&mut cleaned.columns);
    }
    if options.duplicates {
        let keep = duplicates::rows_to_keep(&cleaned.columns, cleaned.rows.len());
        cleaned.changes.duplicates = cleaned.keep_rows(&keep)?;
    }

    cleaned.changes.changed_cells = cleaned.count_changed_cells()?;
    Ok(cleaned)
}

impl Cleaned<'_> {
    /// Writes a new file with the separator of the original.
    pub fn write(&self, out: &mut impl Write) -> io::Result<()> {
        write_csv(
            out,
            &self.original.names,
            &self.columns,
            self.original.separator,
            self.original.needs_mark,
        )
    }

    /// Removes the rows marked `false`, and says how many that were.
    fn keep_rows(&mut self, keep: &[bool]) -> PolarsResult<usize> {
        let before = self.rows.len();
        let mask = BooleanChunked::from_slice("keep".into(), keep);
        for column in &mut self.columns {
            *column = column.filter(&mask)?;
        }
        let mut kept = keep.iter();
        self.rows.retain(|_| kept.next() == Some(&true));
        Ok(before - self.rows.len())
    }

    fn count_changed_cells(&self) -> PolarsResult<usize> {
        let mut count = 0;
        for (before, after) in self.original.cells.columns().iter().zip(&self.columns) {
            let before = before.str()?;
            let rows = self.rows.iter().zip(after.iter());
            count += rows
                .filter(|(row, cell)| before.get(**row) != *cell)
                .count();
        }
        Ok(count)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{analyze::analyze, csv::read_csv};

    const SAMPLE: &[u8] = include_bytes!("../../sample/orders.csv");
    const NOTHING: Options = Options {
        spaces: false,
        duplicates: false,
    };

    /// Cleans a file and gives the new one with what changed.
    fn cleaned(file: &[u8], options: &Options) -> (String, Changes) {
        let table = read_csv(file).unwrap();
        let cleaned = clean(&table, options).unwrap();
        let mut out = Vec::new();
        cleaned.write(&mut out).unwrap();
        (String::from_utf8(out).unwrap(), cleaned.changes)
    }

    #[test]
    fn cleans_the_small_file() {
        let file = include_bytes!("../../../fixtures/small-orders.csv");
        let (text, changes) = cleaned(file, &Options::default());
        let expected = "code,ordered_on,amount,tax_rate,city,note\n\
            001,2026-09-01,10,20,Lakeview,\n\
            002,2026-09-02,12,20,Lakeview,\n\
            003,03/04/2026,11,20,Riverside,\n\
            004,25/09/2026,13,20,N/A,\n\
            005,2026-09-05,900,20,Riverside,\n\
            006,2026-09-06,$14,20,Old Town,\n\
            007,2026-09-07,12,20,Riverside,\n";
        assert_eq!(text, expected);
        let expected = Changes {
            changed_cells: 2,
            spaces: 2,
            duplicates: 1,
        };
        assert_eq!(changes, expected);
    }

    #[test]
    fn each_fix_can_be_turned_off() {
        let file = b"a,b\nx ,1\nx,1\nx,1\n";
        let spaces = Options {
            spaces: true,
            ..NOTHING
        };
        assert_eq!(cleaned(file, &spaces).0, "a,b\nx,1\nx,1\nx,1\n");
        let duplicates = Options {
            duplicates: true,
            ..NOTHING
        };
        assert_eq!(cleaned(file, &duplicates).0, "a,b\nx ,1\nx,1\n");
        let (text, changes) = cleaned(file, &NOTHING);
        assert_eq!(text.as_bytes(), file);
        assert_eq!(changes, Changes::default());
    }

    #[test]
    fn finds_duplicates_after_fixing_spaces() {
        // Row 3 had a changed cell, but it is not in the clean file any more.
        let (text, changes) = cleaned(b"a,b\nx,1\n x,1\ny,2\n", &Options::default());
        assert_eq!(text, "a,b\nx,1\ny,2\n");
        let expected = Changes {
            changed_cells: 0,
            spaces: 1,
            duplicates: 1,
        };
        assert_eq!(changes, expected);
    }

    #[test]
    fn a_clean_sample_has_no_spaces_or_duplicates_left() {
        let (text, changes) = cleaned(SAMPLE, &Options::default());
        let table = read_csv(text.as_bytes()).unwrap();
        assert_eq!(table.cells.height(), 200 - changes.duplicates);

        let report = serde_json::to_value(analyze(&table).unwrap()).unwrap();
        assert_eq!(report["problems"]["duplicates"]["rowCount"], 0);
        assert_eq!(report["problems"]["format"]["spaces"], 0);

        // Cleaning again finds nothing.
        let again = cleaned(text.as_bytes(), &Options::default());
        assert_eq!(again, (text, Changes::default()));
    }

    #[test]
    fn never_changes_the_original() {
        let file = SAMPLE.to_vec();
        let table = read_csv(&file).unwrap();
        let before = table.cells.clone();
        clean(&table, &Options::default()).unwrap();
        assert!(table.cells.equals(&before));
        assert_eq!(file, SAMPLE);
    }

    #[test]
    fn a_file_with_only_a_header_stays_the_same() {
        let (text, changes) = cleaned(b"a,b\n", &Options::default());
        assert_eq!((text.as_str(), changes), ("a,b\n", Changes::default()));
    }
}

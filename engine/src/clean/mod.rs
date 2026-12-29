mod cell;
mod dates;
mod duplicates;
mod footnotes;
mod money;
mod names;
mod spaces;

use std::{
    collections::BTreeMap,
    io::{self, Write},
};

use polars::prelude::*;

pub use self::dates::UnclearDates;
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
    /// The other fixes, by the position of the column. Names can repeat.
    pub columns: BTreeMap<usize, ColumnFixes>,
}

/// The fixes for one column. The default is none.
#[derive(Default)]
pub struct ColumnFixes {
    /// Write dates as `YYYY-MM-DD`. Says what to do with the ones that have two
    /// readings, so dates cannot be fixed without that choice.
    pub dates: Option<UnclearDates>,
    /// Write people's names in title case.
    pub names: bool,
    /// Remove marks such as `[2]` at the end.
    pub footnotes: bool,
    /// Write money as plain numbers.
    pub money: bool,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            spaces: true,
            duplicates: true,
            columns: BTreeMap::new(),
        }
    }
}

/// What cleaning did to the whole file.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Changes {
    /// Cells in the clean file that differ from the original.
    pub changed_cells: usize,
    // The counts of each fix include rows that were removed afterwards.
    pub spaces: usize,
    pub footnotes: usize,
    pub dates: usize,
    /// Dates with two readings that the user wanted to leave.
    pub unclear_dates_kept: usize,
    /// Filled cells in a date column that are not a date.
    pub not_dates: usize,
    pub money: usize,
    /// Filled cells in a money column that are not a number.
    pub not_numbers: usize,
    pub names: usize,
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
    for (&position, fixes) in &options.columns {
        cleaned.fix_column(position, fixes)?;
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

    fn fix_column(&mut self, position: usize, fixes: &ColumnFixes) -> Result<(), EngineError> {
        let column = self.columns.get_mut(position);
        let column = column.ok_or(EngineError::InvalidOptions)?;
        let changes = &mut self.changes;

        if fixes.footnotes {
            changes.footnotes += footnotes::fix(column);
        }
        if let Some(unclear) = fixes.dates {
            let result = dates::fix(column, unclear);
            changes.dates += result.changed;
            changes.unclear_dates_kept += result.unclear;
            changes.not_dates += result.not_dates;
        }
        if fixes.money {
            if money::has_several_currencies(column) {
                let column = position + 1;
                return Err(EngineError::MixedCurrencies { column });
            }
            let result = money::fix(column);
            changes.money += result.changed;
            changes.not_numbers += result.not_numbers;
        }
        if fixes.names {
            changes.names += names::fix(column);
        }
        Ok(())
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
        columns: BTreeMap::new(),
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
            ..Changes::default()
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
            ..Changes::default()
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
        clean(&table, &every_fix()).unwrap();
        assert!(table.cells.equals(&before));
        assert_eq!(file, SAMPLE);
    }

    /// Suggestions plus each text fix, for the columns of the sample.
    fn every_fix() -> Options {
        let dates = ColumnFixes {
            dates: Some(UnclearDates::DayFirst),
            ..ColumnFixes::default()
        };
        let names = ColumnFixes {
            names: true,
            ..ColumnFixes::default()
        };
        let money = ColumnFixes {
            footnotes: true,
            money: true,
            ..ColumnFixes::default()
        };
        Options {
            columns: BTreeMap::from([(1, dates), (2, names), (6, money)]),
            ..Options::default()
        }
    }

    #[test]
    fn a_file_with_only_a_header_stays_the_same() {
        let header = "a,b,c,d,e,f,g\n";
        let (text, changes) = cleaned(header.as_bytes(), &every_fix());
        assert_eq!((text.as_str(), changes), (header, Changes::default()));
    }

    #[test]
    fn text_fixes_leave_only_what_cannot_be_fixed() {
        let (text, changes) = cleaned(SAMPLE, &every_fix());
        // The sample has a 31 September, which no choice can fix.
        assert_eq!((changes.not_dates, changes.unclear_dates_kept), (1, 0));

        let report = analyze(&read_csv(text.as_bytes()).unwrap()).unwrap();
        let report = serde_json::to_value(report).unwrap();
        for (column, count) in [(1, 1), (2, 0), (6, 0)] {
            assert_eq!(report["columns"][column]["formatCount"], count, "{column}");
        }
        assert_eq!(report["columns"][1]["statistics"]["ambiguousCount"], 0);
        assert!(text.contains("\n00101,2026-09-01,Sofia Park,"));

        // Cleaning again changes nothing.
        assert_eq!(cleaned(text.as_bytes(), &every_fix()).0, text);
    }

    #[test]
    fn a_column_fix_touches_only_that_column() {
        let fixes = ColumnFixes {
            names: true,
            footnotes: true,
            ..ColumnFixes::default()
        };
        let options = Options {
            columns: BTreeMap::from([(1, fixes)]),
            ..NOTHING
        };
        let (text, _) = cleaned(b"a,a\nANN[1],ANN[1]\n", &options);
        assert_eq!(text, "a,a\nANN[1],Ann\n");
    }

    #[test]
    fn finds_duplicates_after_fixing_columns() {
        let file = b"day\n2026-09-25\n25/09/2026\n";
        let fixes = ColumnFixes {
            dates: Some(UnclearDates::Keep),
            ..ColumnFixes::default()
        };
        let options = Options {
            columns: BTreeMap::from([(0, fixes)]),
            ..Options::default()
        };
        assert_eq!(cleaned(file, &options).0, "day\n2026-09-25\n");
    }

    #[test]
    fn refuses_options_that_do_not_fit_the_file() {
        let table = read_csv(b"a,b\n1,$5\n2,5 \xe2\x82\xac\n").unwrap();
        let with = |position| {
            let fixes = ColumnFixes {
                money: true,
                ..ColumnFixes::default()
            };
            let options = Options {
                columns: BTreeMap::from([(position, fixes)]),
                ..NOTHING
            };
            clean(&table, &options).err()
        };
        assert!(with(0).is_none());
        let mixed = with(1).unwrap();
        assert_eq!(mixed.to_string(), "Column 2 has more than one currency.");
        assert!(matches!(with(2), Some(EngineError::InvalidOptions)));
    }
}

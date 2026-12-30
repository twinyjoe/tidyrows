mod cell;
mod dates;
mod duplicates;
mod footnotes;
mod missing;
mod money;
mod names;
mod number_words;
mod numbers;
mod outliers;
mod preview;
mod scaling;
mod spaces;

use std::{collections::BTreeMap, io::Write};

use polars::prelude::*;
use serde::{Deserialize, Serialize};

pub use self::{
    dates::UnclearDates,
    missing::{MissingMarkers, MissingValues},
    outliers::Outliers,
    preview::Preview,
    scaling::Scaling,
};
use crate::{
    analyze::types::{ColumnType, detect_type},
    csv::{Table, write_header, write_rows},
    error::EngineError,
};

/// How much text filling may add to a file. Uploads have the same limit.
const MAX_ADDED_BYTES: usize = 100 * 1024 * 1024;

/// The fixes to apply. The default is what the page suggests.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Options {
    /// Trim the ends of every cell and make repeated spaces one.
    pub spaces: bool,
    /// Remove rows that are the same as an earlier one.
    pub duplicates: bool,
    /// The markers that stand for a missing value in this file.
    pub markers: MissingMarkers,
    /// The other fixes, by the position of the column. Names can repeat.
    pub columns: BTreeMap<usize, ColumnFixes>,
}

/// The fixes for one column. The default is none.
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct ColumnFixes {
    /// Write dates as `YYYY-MM-DD`. Says what to do with the ones that have two
    /// readings, so dates cannot be fixed without that choice.
    pub dates: Option<UnclearDates>,
    /// Write people's names in title case.
    pub names: bool,
    /// Remove marks such as `[2]` at the end.
    pub footnotes: bool,
    /// Write numbers in words as digits, such as `forty` as `40`.
    pub number_words: bool,
    /// Write money as plain numbers.
    pub money: bool,
    /// What to do with unusually high or low numbers.
    pub outliers: Option<Outliers>,
    /// What to do with missing values, also with the outliers that were blanked.
    pub missing: Option<MissingValues>,
    /// Bring the numbers to a common scale. This comes last.
    pub scaling: Option<Scaling>,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            spaces: true,
            duplicates: true,
            markers: MissingMarkers::default(),
            columns: BTreeMap::new(),
        }
    }
}

/// What cleaning did to the whole file.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Changes {
    /// Rows in the clean file.
    pub row_count: usize,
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
    pub number_words: usize,
    pub money: usize,
    /// Filled cells in a money column that are not a number.
    pub not_numbers: usize,
    pub names: usize,
    /// Rows removed as duplicates.
    pub duplicates: usize,
    /// Outliers that were capped or blanked.
    pub outliers: usize,
    /// Rows removed because of an outlier.
    pub outlier_rows: usize,
    /// Positions of columns where at least half of the numbers are the same, so
    /// there are no limits.
    pub outliers_not_checked: Vec<usize>,
    /// Missing values that were filled.
    pub missing: usize,
    /// Rows removed because of a missing value.
    pub missing_rows: usize,
    /// Missing values in a column without any value to fill them with.
    pub missing_kept: usize,
    pub scaled: usize,
    /// Filled cells in a scaled column that are not a number in its main format.
    pub not_scaled: usize,
    /// Positions of columns where every number is the same, so all became 0.
    pub scaled_to_zero: Vec<usize>,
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
/// before it, so rows that differ only in extra spaces are duplicates here, and
/// an average leaves out the outliers that were removed.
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
        cleaned.fix_column(position, fixes, &options.markers)?;
    }
    if options.duplicates {
        let keep = duplicates::rows_to_keep(&cleaned.columns, cleaned.rows.len());
        cleaned.changes.duplicates = cleaned.keep_rows(&keep)?;
    }
    cleaned.handle_outliers(&options.columns)?;
    cleaned.handle_missing(&options.columns, &options.markers)?;
    cleaned.scale(&options.columns, &options.markers);

    cleaned.changes.changed_cells = cleaned.count_changed_cells()?;
    cleaned.changes.row_count = cleaned.rows.len();
    Ok(cleaned)
}

impl Cleaned<'_> {
    /// Writes a new file with the separator of the original, and gives a preview
    /// of it. The preview is read from the very bytes that start the file, so the
    /// two cannot disagree.
    pub fn write(&self, out: &mut impl Write) -> Result<Preview, EngineError> {
        let Table {
            names,
            separator,
            needs_mark,
            ..
        } = self.original;
        let shown = self.rows.len().min(preview::ROWS);

        let mut start = Vec::new();
        write_header(&mut start, names, *separator, *needs_mark)?;
        write_rows(&mut start, &self.columns, 0..shown, *separator)?;
        out.write_all(&start)?;
        write_rows(out, &self.columns, shown..self.rows.len(), *separator)?;
        out.flush()?;

        Preview::read(&start, self.original, &self.rows)
    }

    /// Fixes how the values of one column are written.
    fn fix_column(
        &mut self,
        position: usize,
        fixes: &ColumnFixes,
        markers: &MissingMarkers,
    ) -> Result<(), EngineError> {
        let column = self.columns.get_mut(position);
        let column = column.ok_or(EngineError::InvalidOptions)?;
        let changes = &mut self.changes;

        // An average of codes such as 00123 would make no sense.
        let needs_numbers = fixes.outliers.is_some()
            || fixes.scaling.is_some()
            || matches!(
                fixes.missing,
                Some(MissingValues::Mean | MissingValues::Median)
            );
        if needs_numbers && detect_type(column.iter().flatten()) != ColumnType::Number {
            return Err(EngineError::InvalidOptions);
        }

        if fixes.footnotes {
            changes.footnotes += footnotes::fix(column);
        }
        if let Some(unclear) = fixes.dates {
            let result = dates::fix(column, unclear, markers);
            changes.dates += result.changed;
            changes.unclear_dates_kept += result.unclear;
            changes.not_dates += result.not_dates;
        }
        if fixes.number_words {
            changes.number_words += number_words::fix(column);
        }
        if fixes.money {
            if money::has_several_currencies(column) {
                let column = position + 1;
                return Err(EngineError::MixedCurrencies { column });
            }
            let result = money::fix(column, markers);
            changes.money += result.changed;
            changes.not_numbers += result.not_numbers;
        }
        if fixes.names {
            changes.names += names::fix(column);
        }
        Ok(())
    }

    /// All limits come from the same rows, so the order of columns is no matter.
    fn handle_outliers(&mut self, columns: &BTreeMap<usize, ColumnFixes>) -> PolarsResult<()> {
        let mut keep = vec![true; self.rows.len()];
        let mut found = Vec::new();
        for (&position, fixes) in columns {
            let Some(action) = fixes.outliers else {
                continue;
            };
            let column = &self.columns[position];
            let Some(limits) = outliers::Limits::of(column) else {
                self.changes.outliers_not_checked.push(position);
                continue;
            };
            if matches!(action, Outliers::DropRow) {
                mark_rows(&mut keep, column, |cell| limits.exclude(cell));
            }
            found.push((position, action, limits));
        }

        self.changes.outlier_rows = self.keep_rows(&keep)?;
        for (position, action, limits) in found {
            self.changes.outliers += outliers::fix(&mut self.columns[position], action, &limits);
        }
        Ok(())
    }

    /// Like outliers: what fills a column does not depend on the other columns.
    fn handle_missing(
        &mut self,
        columns: &BTreeMap<usize, ColumnFixes>,
        markers: &MissingMarkers,
    ) -> Result<(), EngineError> {
        let mut keep = vec![true; self.rows.len()];
        let mut fills = Vec::new();
        for (&position, fixes) in columns {
            let Some(action) = &fixes.missing else {
                continue;
            };
            let column = &self.columns[position];
            if matches!(action, MissingValues::DropRow) {
                mark_rows(&mut keep, column, |cell| markers.match_cell(cell));
            } else {
                fills.push((position, missing::value_for(column, action, markers)));
            }
        }

        self.changes.missing_rows = self.keep_rows(&keep)?;
        let mut added_bytes = 0;
        for (position, value) in fills {
            let column = &mut self.columns[position];
            let count = missing::count(column, markers);
            let Some(value) = value else {
                self.changes.missing_kept += count;
                continue;
            };
            // One long value in millions of cells would fill the memory.
            added_bytes += count * value.len();
            if added_bytes > MAX_ADDED_BYTES {
                return Err(EngineError::CleanFileTooLarge);
            }
            self.changes.missing += missing::fill(column, &value, markers);
        }
        Ok(())
    }

    fn scale(&mut self, columns: &BTreeMap<usize, ColumnFixes>, markers: &MissingMarkers) {
        for (&position, fixes) in columns {
            let Some(scaling) = fixes.scaling else {
                continue;
            };
            let result = scaling::fix(&mut self.columns[position], scaling, markers);
            self.changes.scaled += result.changed;
            self.changes.not_scaled += result.not_scaled;
            if result.all_equal {
                self.changes.scaled_to_zero.push(position);
            }
        }
    }

    /// Removes the rows marked `false`, and says how many that were.
    fn keep_rows(&mut self, keep: &[bool]) -> PolarsResult<usize> {
        if keep.iter().all(|keep| *keep) {
            return Ok(0);
        }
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

/// Marks the rows where the cell of this column matches with `false`.
fn mark_rows(keep: &mut [bool], column: &StringChunked, matches: impl Fn(&str) -> bool) {
    for (keep, cell) in keep.iter_mut().zip(column.iter()) {
        *keep &= !matches(cell.unwrap_or_default());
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
        markers: MissingMarkers(Vec::new()),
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
            row_count: 7,
            changed_cells: 2,
            spaces: 2,
            duplicates: 1,
            ..Changes::default()
        };
        assert_eq!(changes, expected);
    }

    #[test]
    fn ages_in_words_become_numbers_for_the_later_fixes() {
        let fixes = |number_words| Options {
            columns: BTreeMap::from([(
                0,
                ColumnFixes {
                    number_words,
                    missing: Some(MissingValues::Mean),
                    ..ColumnFixes::default()
                },
            )]),
            markers: MissingMarkers::default(),
            ..NOTHING
        };
        let file = b"age,b\n20,1\n30,1\nforty,1\nnan,1\n";
        let (text, changes) = cleaned(file, &fixes(true));
        assert_eq!(text, "age,b\n20,1\n30,1\n40,1\n30,1\n");
        assert_eq!((changes.number_words, changes.missing), (1, 1));
        // Without the fix, the word stays and does not count in the average.
        let (text, _) = cleaned(file, &fixes(false));
        assert_eq!(text, "age,b\n20,1\n30,1\nforty,1\n25,1\n");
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
        let nothing = Changes {
            row_count: 3,
            ..Changes::default()
        };
        assert_eq!(changes, nothing);
    }

    #[test]
    fn finds_duplicates_after_fixing_spaces() {
        // Row 3 had a changed cell, but it is not in the clean file any more.
        let (text, changes) = cleaned(b"a,b\nx,1\n x,1\ny,2\n", &Options::default());
        assert_eq!(text, "a,b\nx,1\ny,2\n");
        let expected = Changes {
            row_count: 2,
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
        let nothing = Changes {
            row_count: changes.row_count,
            ..Changes::default()
        };
        assert_eq!(again, (text, nothing));
    }

    #[test]
    fn never_changes_the_original() {
        let file = SAMPLE.to_vec();
        let table = read_csv(&file).unwrap();
        let before = table.cells.clone();
        let mut options = every_fix();
        let price = options.columns.get_mut(&6).unwrap();
        price.outliers = Some(Outliers::Cap);
        price.missing = Some(MissingValues::Mean);
        price.scaling = Some(Scaling::ZScore);
        clean(&table, &options).unwrap();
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

    /// Cleans a file with fixes for some columns and nothing else.
    fn with_columns<const N: usize>(
        file: &str,
        columns: [(usize, ColumnFixes); N],
    ) -> (String, Changes) {
        let options = Options {
            markers: MissingMarkers::default(),
            columns: BTreeMap::from(columns),
            ..NOTHING
        };
        cleaned(file.as_bytes(), &options)
    }

    fn missing(action: MissingValues) -> ColumnFixes {
        ColumnFixes {
            missing: Some(action),
            ..ColumnFixes::default()
        }
    }

    fn outliers(action: Outliers) -> ColumnFixes {
        ColumnFixes {
            outliers: Some(action),
            ..ColumnFixes::default()
        }
    }

    fn scaled(scaling: Scaling) -> ColumnFixes {
        ColumnFixes {
            scaling: Some(scaling),
            ..ColumnFixes::default()
        }
    }

    #[test]
    fn scaling_comes_after_every_other_fix() {
        let fixes = ColumnFixes {
            money: true,
            missing: Some(MissingValues::Median),
            scaling: Some(Scaling::MinMax),
            ..outliers(Outliers::DropRow)
        };
        // The outlier goes first, so it does not squeeze the others together.
        let file = "n\n$1\n2\n\n3\n4\n5\n900\n";
        let (text, changes) = with_columns(file, [(0, fixes)]);
        assert_eq!(text, "n\n0\n0.25\n0.5\n0.5\n0.75\n1\n");
        assert_eq!((changes.outlier_rows, changes.missing), (1, 1));
        assert_eq!((changes.scaled, changes.changed_cells), (6, 6));
    }

    #[test]
    fn says_which_columns_became_zero() {
        let file = "a,b\n5,1\n5,2\n,3\n";
        let columns = [(0, scaled(Scaling::ZScore)), (1, scaled(Scaling::MinMax))];
        let (text, changes) = with_columns(file, columns);
        assert_eq!(text, "a,b\n0,0\n0,0.5\n,1\n");
        assert_eq!(changes.scaled_to_zero, [0]);
    }

    #[test]
    fn a_blanked_outlier_is_filled_without_counting_itself() {
        let fixes = ColumnFixes {
            missing: Some(MissingValues::Mean),
            ..outliers(Outliers::Blank)
        };
        let (text, changes) = with_columns("n\n1\n2\n3\n4\n900\n", [(0, fixes)]);
        assert_eq!(text, "n\n1\n2\n3\n4\n2.5\n");
        assert_eq!((changes.outliers, changes.missing), (1, 1));
        assert_eq!(changes.changed_cells, 1);
    }

    #[test]
    fn drops_a_row_once_and_keeps_the_others_together() {
        let file = "a,b,c\n,,1\nx,,2\ny,z,3\n,z,4\n";
        let columns = [
            (0, missing(MissingValues::DropRow)),
            (1, missing(MissingValues::DropRow)),
        ];
        let (text, changes) = with_columns(file, columns);
        assert_eq!(text, "a,b,c\ny,z,3\n");
        assert_eq!((changes.missing_rows, changes.changed_cells), (3, 0));
    }

    #[test]
    fn a_fill_does_not_depend_on_rows_that_another_column_drops() {
        let file = "a,b\n,1\nx,3\ny,\n";
        let columns = [
            (0, missing(MissingValues::DropRow)),
            (1, missing(MissingValues::Mean)),
        ];
        assert_eq!(with_columns(file, columns).0, "a,b\nx,3\ny,2\n");
    }

    #[test]
    fn drops_rows_with_an_outlier_in_any_chosen_column() {
        let file = "a,b\n1,900\n2,5\n3,6\n4,7\n800,8\n";
        let columns = [
            (0, outliers(Outliers::DropRow)),
            (1, outliers(Outliers::DropRow)),
        ];
        let (text, changes) = with_columns(file, columns);
        assert_eq!(text, "a,b\n2,5\n3,6\n4,7\n");
        assert_eq!(changes.outlier_rows, 2);
    }

    #[test]
    fn an_unticked_marker_stays() {
        let options = Options {
            markers: MissingMarkers(vec!["NULL".into()]),
            columns: BTreeMap::from([(0, missing(MissingValues::Text { text: "?".into() }))]),
            ..NOTHING
        };
        let (text, changes) = cleaned(b"a,b\nERROR,1\nnull,2\n,3\nNA,4\n", &options);
        assert_eq!(text, "a,b\nERROR,1\n?,2\n?,3\nNA,4\n");
        assert_eq!(changes.missing, 2);
    }

    #[test]
    fn says_what_could_not_be_done() {
        let same = "n\n5\n5\n5\n5\n900\n";
        let (text, changes) = with_columns(same, [(0, outliers(Outliers::Cap))]);
        assert_eq!(
            (text.as_str(), changes.outliers_not_checked),
            (same, vec![0])
        );

        let empty = "a,b\n,1\nNA,2\n";
        let (text, changes) = with_columns(empty, [(0, missing(MissingValues::MostCommon))]);
        assert_eq!((text.as_str(), changes.missing_kept), (empty, 2));
    }

    #[test]
    fn numbers_are_needed_for_averages_and_outliers() {
        let table = read_csv(b"code\n001\n002\n\n").unwrap();
        for fixes in [
            missing(MissingValues::Mean),
            missing(MissingValues::Median),
            outliers(Outliers::Cap),
            scaled(Scaling::MinMax),
        ] {
            let options = Options {
                columns: BTreeMap::from([(0, fixes)]),
                ..Options::default()
            };
            let result = clean(&table, &options);
            assert!(matches!(result.err(), Some(EngineError::InvalidOptions)));
        }
    }

    #[test]
    fn refuses_a_fill_that_would_make_the_file_huge() {
        let table = read_csv(format!("a,b\n{}", ",1\n".repeat(11)).as_bytes()).unwrap();
        let long = "x".repeat(10 * 1024 * 1024);
        let options = Options {
            columns: BTreeMap::from([(0, missing(MissingValues::Text { text: long }))]),
            ..NOTHING
        };
        let result = clean(&table, &options);
        assert!(matches!(result.err(), Some(EngineError::CleanFileTooLarge)));
    }

    /// The report on the sample after cleaning its two number columns.
    fn sample_report(fixes: fn() -> ColumnFixes) -> serde_json::Value {
        let options = Options {
            columns: BTreeMap::from([(5, fixes()), (6, fixes())]),
            ..Options::default()
        };
        let (text, _) = cleaned(SAMPLE, &options);
        let report = analyze(&read_csv(text.as_bytes()).unwrap()).unwrap();
        serde_json::to_value(report).unwrap()
    }

    // Not in one test: filling with an average puts more numbers in the middle,
    // which narrows the limits, so the report can then find new outliers.
    #[test]
    fn a_capped_sample_has_no_outliers_left() {
        let report = sample_report(|| outliers(Outliers::Cap));
        assert_eq!(report["problems"]["outliers"]["cellCount"], 0);
    }

    #[test]
    fn a_filled_sample_has_no_missing_numbers_left() {
        let report = sample_report(|| missing(MissingValues::Median));
        for column in [5, 6] {
            assert_eq!(report["columns"][column]["missingCount"], 0, "{column}");
        }
    }
}

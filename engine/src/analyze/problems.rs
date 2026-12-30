use std::{
    collections::HashSet,
    hash::{Hash, Hasher},
};

use polars::prelude::*;
use serde::Serialize;

const MAX_EXAMPLES: usize = 5;

/// Problem counts for the whole file.
#[derive(Default, Serialize)]
pub struct Problems {
    pub missing: Missing,
    pub duplicates: Duplicates,
    pub outliers: Outliers,
    pub format: Format,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Missing {
    pub cell_count: usize,
    markers: Vec<MarkerCount>,
}

#[derive(Serialize)]
struct MarkerCount {
    marker: &'static str,
    count: usize,
}

impl Missing {
    pub fn add(&mut self, marker: &'static str) {
        self.cell_count += 1;
        match self.markers.iter_mut().find(|m| m.marker == marker) {
            Some(found) => found.count += 1,
            None => self.markers.push(MarkerCount { marker, count: 1 }),
        }
    }

    pub fn sort_markers(&mut self) {
        self.markers
            .sort_by(|a, b| b.count.cmp(&a.count).then(a.marker.cmp(b.marker)));
    }
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Outliers {
    pub cell_count: usize,
    /// How many numbers were compared with limits. Only the score needs it.
    #[serde(skip)]
    pub checked_count: usize,
    pub skipped_columns: Vec<String>,
}

/// One cell can have several of these problems, so they can add up to more than
/// `cell_count`.
#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Format {
    pub cell_count: usize,
    pub spaces: usize,
    pub wrong_type: usize,
    pub mixed_dates: usize,
    pub mixed_numbers: usize,
    pub footnotes: usize,
}

impl Format {
    pub fn add(&mut self, kind: ProblemKind) {
        match kind {
            ProblemKind::Spaces => self.spaces += 1,
            ProblemKind::WrongType => self.wrong_type += 1,
            ProblemKind::MixedDates => self.mixed_dates += 1,
            ProblemKind::MixedNumbers => self.mixed_numbers += 1,
            ProblemKind::Footnote => self.footnotes += 1,
            // These have their own counts.
            ProblemKind::Missing | ProblemKind::Outlier => {}
        }
    }
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Duplicates {
    pub row_count: usize,
    rows: Vec<usize>,
}

impl Duplicates {
    pub fn find(columns: &[&StringChunked], row_count: usize) -> Self {
        let mut duplicates = Self::default();
        for index in repeated_rows(columns, row_count) {
            duplicates.row_count += 1;
            if duplicates.rows.len() < MAX_EXAMPLES {
                duplicates.rows.push(row_number(index));
            }
        }
        duplicates
    }
}

/// Finds rows that are identical to an earlier one in every column.
#[expect(
    clippy::mutable_key_type,
    reason = "a row's hash reads only cell text, which never changes here"
)]
pub fn repeated_rows<'a>(
    columns: &'a [&'a StringChunked],
    row_count: usize,
) -> impl Iterator<Item = usize> + 'a {
    let mut seen = HashSet::with_capacity(row_count);
    (0..row_count).filter(move |&index| !seen.insert(Row { columns, index }))
}

/// Points at a row instead of copying it, which keeps the set small.
struct Row<'a> {
    columns: &'a [&'a StringChunked],
    index: usize,
}

impl PartialEq for Row<'_> {
    fn eq(&self, other: &Self) -> bool {
        self.columns
            .iter()
            .all(|column| column.get(self.index) == column.get(other.index))
    }
}

impl Eq for Row<'_> {}

impl Hash for Row<'_> {
    fn hash<H: Hasher>(&self, state: &mut H) {
        for column in self.columns {
            column.get(self.index).hash(state);
        }
    }
}

/// The row number a spreadsheet shows. The header is row 1.
fn row_number(index: usize) -> usize {
    index + 2
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ProblemKind {
    Missing,
    Outlier,
    Spaces,
    WrongType,
    MixedDates,
    MixedNumbers,
    Footnote,
}

#[derive(Clone, Serialize)]
pub struct Example {
    problem: ProblemKind,
    row: usize,
    value: String,
}

/// The first few cells with each kind of problem.
#[derive(Default)]
pub struct Examples([Vec<Example>; 7]);

impl Examples {
    pub fn add(&mut self, problem: ProblemKind, index: usize, value: &str) {
        let examples = &mut self.0[problem as usize];
        if examples.len() < MAX_EXAMPLES {
            examples.push(Example {
                problem,
                row: row_number(index),
                value: value.to_owned(),
            });
        }
    }

    /// Shortens the longest list until the rest fit, so that many missing cells
    /// cannot hide a single outlier.
    pub fn into_list(mut self) -> Vec<Example> {
        while self.0.iter().map(Vec::len).sum::<usize>() > MAX_EXAMPLES {
            if let Some(longest) = self.0.iter_mut().max_by_key(|examples| examples.len()) {
                longest.pop();
            }
        }
        self.0.concat()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::csv::read_csv;

    fn duplicates(file: &str) -> Duplicates {
        let table = read_csv(file.as_bytes()).unwrap();
        let columns: Vec<_> = table
            .cells
            .columns()
            .iter()
            .map(|c| c.str().unwrap())
            .collect();
        Duplicates::find(&columns, table.cells.height())
    }

    #[test]
    fn keeps_the_first_of_each_repeated_row() {
        let found = duplicates("a,b\n1,2\n3,4\n1,2\n1,2\n");
        assert_eq!((found.row_count, found.rows), (2, vec![4, 5]));
    }

    #[test]
    fn compares_raw_values_in_every_column() {
        let found = duplicates("a,b\nx,1\nx ,1\nx,2\nxy,z\nx,yz\n");
        assert_eq!(found.row_count, 0);
    }

    #[test]
    fn lists_five_rows_but_counts_all() {
        let found = duplicates(&format!("a\n{}", "1\n".repeat(10)));
        assert_eq!((found.row_count, found.rows.len()), (9, 5));
    }

    #[test]
    fn examples_leave_room_for_rare_problems() {
        let mut examples = Examples::default();
        for index in 0..20 {
            examples.add(ProblemKind::Missing, index, "");
        }
        examples.add(ProblemKind::Outlier, 20, "900");

        let list = examples.into_list();
        assert_eq!(list.len(), 5);
        assert_eq!((list[4].problem, list[4].row), (ProblemKind::Outlier, 22));
    }
}

mod column;
mod groups;
mod problems;
mod score;
pub mod statistics;
pub mod types;

use polars::prelude::*;
use serde::Serialize;

pub use self::{column::comparable_numbers, problems::repeated_rows};
use self::{
    column::{ColumnReport, analyze_column},
    problems::{Duplicates, Problems},
    score::Score,
};
use crate::{
    csv::{Encoding, Table},
    error::EngineError,
};

/// Everything the engine found in a file. It holds cell values, so never log it.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    encoding: Encoding,
    row_count: usize,
    column_count: usize,
    score: Score,
    problems: Problems,
    columns: Vec<ColumnReport>,
}

/// Checks a table whose columns are all text, as `read_csv` returns it.
pub fn analyze(table: &Table) -> Result<Report, EngineError> {
    let (row_count, column_count) = table.cells.shape();
    let cells = table
        .cells
        .columns()
        .iter()
        .map(|column| column.str())
        .collect::<PolarsResult<Vec<_>>>()?;

    let mut problems = Problems {
        duplicates: Duplicates::find(&cells, row_count),
        ..Problems::default()
    };
    let columns = table
        .names
        .iter()
        .zip(cells)
        .map(|(name, column)| analyze_column(name, column, &mut problems))
        .collect();
    problems.missing.sort_markers();

    Ok(Report {
        encoding: table.encoding,
        row_count,
        column_count,
        score: Score::new(row_count, column_count, &problems),
        problems,
        columns,
    })
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    use super::{
        analyze,
        types::{ColumnType, detect_type},
    };
    use crate::csv::read_csv;

    fn report(file: &[u8]) -> Value {
        serde_json::to_value(analyze(&read_csv(file).unwrap()).unwrap()).unwrap()
    }

    /// Like `assert_eq!`, but the contract rounds decimals to 6 places.
    fn assert_matches(actual: &Value, expected: &Value, path: &str) {
        match (actual, expected) {
            (Value::Object(a), Value::Object(e)) => {
                assert!(a.keys().eq(e.keys()), "different fields in {path}");
                for (key, value) in e {
                    assert_matches(&a[key], value, &format!("{path}.{key}"));
                }
            }
            (Value::Array(a), Value::Array(e)) => {
                assert_eq!(a.len(), e.len(), "length of {path}");
                for (index, value) in e.iter().enumerate() {
                    assert_matches(&a[index], value, &format!("{path}[{index}]"));
                }
            }
            (Value::Number(a), Value::Number(e)) if e.is_f64() => {
                let difference = a.as_f64().unwrap() - e.as_f64().unwrap();
                assert!(difference.abs() < 1e-6, "{path}: {a} is not {e}");
            }
            _ => assert_eq!(actual, expected, "{path}"),
        }
    }

    #[test]
    fn small_file_matches_the_contract() {
        let expected: Value =
            serde_json::from_str(include_str!("../../../contracts/report.json")).unwrap();
        let actual = report(include_bytes!("../../../fixtures/small-orders.csv"));
        assert_matches(&actual, &expected, "report");
    }

    #[test]
    fn scores_the_sample() {
        let report = report(include_bytes!("../../sample/orders.csv"));
        assert_eq!(report["score"]["value"], 87);
    }

    #[test]
    fn a_file_where_every_cell_is_missing_still_gets_a_score() {
        // Nothing is complete, but the two rows differ: 25 of 65 points.
        let report = report(b"a,b\n,NA\nNA,\n");
        assert_eq!(report["score"]["value"], 38);
        assert!(report["score"]["parts"][2]["ratio"].is_null());
    }

    #[test]
    fn a_file_with_only_a_header_has_no_problems() {
        let report = report(b"a,b\n");
        assert_eq!(
            (&report["rowCount"], &report["columnCount"]),
            (&0.into(), &2.into())
        );
        assert_eq!(report["problems"]["missing"]["cellCount"], 0);
        assert_eq!(report["columns"][0]["type"], "empty");
        assert!(report["score"]["value"].is_null());
    }

    fn column_types(file: &[u8]) -> Vec<(String, ColumnType)> {
        let table = read_csv(file).unwrap();
        table
            .cells
            .columns()
            .iter()
            .map(|column| {
                let values = column.str().unwrap().iter().map(Option::unwrap_or_default);
                (column.name().to_string(), detect_type(values))
            })
            .collect()
    }

    fn expected(types: &[(&str, ColumnType)]) -> Vec<(String, ColumnType)> {
        types.iter().map(|(n, t)| (n.to_string(), *t)).collect()
    }

    #[test]
    fn detects_every_column_type_in_the_sample() {
        assert_eq!(
            column_types(include_bytes!("../../sample/orders.csv")),
            expected(&[
                ("order_id", ColumnType::Text),
                ("order_date", ColumnType::Date),
                ("customer_name", ColumnType::Text),
                ("city", ColumnType::Text),
                ("item", ColumnType::Text),
                ("quantity", ColumnType::Number),
                ("unit_price", ColumnType::Number),
                ("payment_method", ColumnType::Text),
            ])
        );
    }

    #[test]
    fn detects_every_column_type_in_the_small_file() {
        assert_eq!(
            column_types(include_bytes!("../../../fixtures/small-orders.csv")),
            expected(&[
                ("code", ColumnType::Text),
                ("ordered_on", ColumnType::Date),
                ("amount", ColumnType::Number),
                ("tax_rate", ColumnType::Number),
                ("city", ColumnType::Text),
                ("note", ColumnType::Empty),
            ])
        );
    }
}

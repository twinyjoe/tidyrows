pub mod types;

#[cfg(test)]
mod tests {
    use super::types::{ColumnType, detect_type};
    use crate::csv::read_csv;

    fn column_types(file: &[u8]) -> Vec<(String, ColumnType)> {
        let table = read_csv(file).unwrap();
        table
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

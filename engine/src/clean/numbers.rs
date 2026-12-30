use polars::prelude::*;

use crate::analyze::{
    comparable_numbers,
    statistics::{NumberStatistics, decimals_of, rounded},
};

/// The numbers of a column, and how it writes them.
pub struct Numbers {
    pub statistics: NumberStatistics,
    pub currency: Option<char>,
    /// The most decimals of any number.
    pub decimals: usize,
}

impl Numbers {
    pub fn of(column: &StringChunked) -> Self {
        let (numbers, currency) = comparable_numbers(column.iter().flatten());
        Self {
            currency,
            decimals: numbers.iter().copied().map(decimals_of).max().unwrap_or(0),
            statistics: NumberStatistics::new(numbers, currency),
        }
    }

    /// Writes a calculated number like the others in the column. An average gets
    /// at most three decimals more than they have. Money has two, because
    /// `$1.234` can be read two ways.
    pub fn write(&self, number: f64) -> String {
        match self.currency {
            None => rounded(number, self.decimals + 3).to_string(),
            Some(currency) => {
                let number = rounded(number, 2);
                let minus = if number < 0.0 { "-" } else { "" };
                format!("{minus}{currency}{:.2}", number.abs())
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::analyze::types::parse_number;

    #[test]
    fn writes_numbers_like_the_rest_of_the_column() {
        let write = |cells: &[&str], number| {
            let column = StringChunked::from_slice("a".into(), cells);
            let text = Numbers::of(&column).write(number);
            assert!(parse_number(&text).is_some(), "{text} can be read again");
            text
        };
        assert_eq!(write(&["1", "2"], 7.0 / 3.0), "2.333");
        assert_eq!(write(&["1.5", "2"], 7.0 / 3.0), "2.3333");
        assert_eq!(write(&["1.50", "2"], 3.0), "3");
        assert_eq!(write(&["$1", "$2"], 7.0 / 3.0), "$2.33");
        assert_eq!(write(&["5 €"], -1234.5), "-€1234.50");
        assert_eq!(write(&["1"], -0.0001), "0");
    }
}

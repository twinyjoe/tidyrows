use std::collections::HashMap;

use serde::Serialize;

use super::{
    groups::{Histogram, Timeline},
    types::{DateOrder, ParsedDate},
};

const TOP_VALUES: usize = 10;

#[derive(Serialize)]
#[serde(untagged)]
pub enum Statistics {
    Number(NumberStatistics),
    Date(DateStatistics),
    Text(TextStatistics),
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NumberStatistics {
    /// Empty for plain numbers.
    currency: Option<char>,
    /// Every symbol in the column, also of numbers that are not in these statistics.
    pub currencies: Vec<char>,
    /// Numbers in words, such as `forty`. They are not in these statistics.
    pub word_count: usize,
    pub min: f64,
    pub max: f64,
    pub mean: f64,
    pub standard_deviation: f64,
    first_quartile: f64,
    pub median: f64,
    third_quartile: f64,
    /// Empty when the middle half of the values are equal, so the check is skipped.
    pub outlier_limits: Option<OutlierLimits>,
    histogram: Histogram,
}

#[derive(Clone, Copy, Serialize)]
pub struct OutlierLimits {
    pub lower: f64,
    pub upper: f64,
}

impl OutlierLimits {
    pub fn exclude(&self, number: f64) -> bool {
        number < self.lower || number > self.upper
    }
}

impl NumberStatistics {
    pub fn new(mut numbers: Vec<f64>, currency: Option<char>) -> Self {
        numbers.sort_unstable_by(f64::total_cmp);

        let count = numbers.len() as f64;
        let mean = numbers.iter().sum::<f64>() / count;
        let variance = numbers.iter().map(|n| (n - mean).powi(2)).sum::<f64>() / count;
        let first_quartile = quantile(&numbers, 0.25);
        let third_quartile = quantile(&numbers, 0.75);
        let iqr = third_quartile - first_quartile;
        // A quartile lies between two numbers, at a quarter, half or three
        // quarters. So three more decimals than theirs hold the exact limit, and
        // rounding only removes errors such as 8.600000000000001.
        let decimals = [0.25, 0.75]
            .into_iter()
            .flat_map(|fraction| {
                let (below, above, _) = neighbours(&numbers, fraction);
                [below, above]
            })
            .map(decimals_of)
            .max()
            .unwrap_or(0);
        let outlier_limits = (iqr > 0.0).then(|| OutlierLimits {
            lower: rounded(first_quartile - 1.5 * iqr, decimals + 3),
            upper: rounded(third_quartile + 1.5 * iqr, decimals + 3),
        });

        Self {
            currency,
            currencies: Vec::new(),
            word_count: 0,
            min: quantile(&numbers, 0.0),
            max: quantile(&numbers, 1.0),
            mean,
            standard_deviation: variance.sqrt(),
            first_quartile,
            median: quantile(&numbers, 0.5),
            third_quartile,
            outlier_limits,
            histogram: Histogram::new(&numbers, outlier_limits),
        }
    }
}

/// Linear interpolation, like Excel's `QUARTILE.INC`. NaN when there are no
/// numbers, which JSON sends as `null`.
fn quantile(sorted: &[f64], fraction: f64) -> f64 {
    let (below, above, share) = neighbours(sorted, fraction);
    below + (above - below) * share
}

/// The two numbers around a position, and how far it is from the first.
fn neighbours(sorted: &[f64], fraction: f64) -> (f64, f64, f64) {
    let position = sorted.len().saturating_sub(1) as f64 * fraction;
    let at = |index: f64| sorted.get(index as usize).copied().unwrap_or(f64::NAN);
    (at(position.floor()), at(position.ceil()), position.fract())
}

/// How many decimals it takes to write a number exactly.
pub fn decimals_of(number: f64) -> usize {
    let text = number.to_string();
    text.split_once('.')
        .map_or(0, |(_, decimals)| decimals.len())
}

pub fn rounded(number: f64, decimals: usize) -> f64 {
    // Adding zero turns -0 into 0.
    format!("{number:.decimals$}").parse().unwrap_or(number) + 0.0
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DateStatistics {
    earliest: Option<String>,
    latest: Option<String>,
    ambiguous_count: usize,
    /// Dates such as `25/09/2026` that can only be read this way.
    pub day_first_count: usize,
    pub month_first_count: usize,
    timeline: Timeline,
}

impl DateStatistics {
    pub fn new(dates: &[ParsedDate]) -> Self {
        let certain = || dates.iter().filter_map(|parsed| parsed.date);
        let written = |order| dates.iter().filter(|d| d.order == Some(order)).count();
        Self {
            earliest: certain().min().map(|date| date.to_string()),
            latest: certain().max().map(|date| date.to_string()),
            ambiguous_count: dates.len() - certain().count(),
            day_first_count: written(DateOrder::DayFirst),
            month_first_count: written(DateOrder::MonthFirst),
            timeline: Timeline::new(&certain().collect::<Vec<_>>()),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextStatistics {
    top_values: Vec<TopValue>,
}

#[derive(Serialize)]
struct TopValue {
    value: String,
    count: usize,
}

impl TextStatistics {
    pub fn new(counts: &HashMap<&str, usize>) -> Self {
        let mut values: Vec<(&str, usize)> = counts.iter().map(|(v, c)| (*v, *c)).collect();
        // Equal counts go in alphabetical order, so the report is always the same.
        values.sort_unstable_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(b.0)));
        values.truncate(TOP_VALUES);

        let top_values = values
            .into_iter()
            .map(|(value, count)| TopValue {
                value: value.to_owned(),
                count,
            })
            .collect();
        Self { top_values }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::analyze::types::parse_date;

    #[test]
    fn quartiles_match_excel() {
        // QUARTILE.INC of 1, 2, 3, 4 gives 1.75, 2.5 and 3.25.
        let statistics = NumberStatistics::new(vec![4.0, 1.0, 3.0, 2.0], None);
        assert_eq!(statistics.first_quartile, 1.75);
        assert_eq!(statistics.median, 2.5);
        assert_eq!(statistics.third_quartile, 3.25);
    }

    #[test]
    fn a_value_on_the_limit_is_not_an_outlier() {
        // Quartiles 2 and 4, so the limits are -1 and 7.
        let limits = NumberStatistics::new(vec![1.0, 2.0, 3.0, 4.0, 5.0], None)
            .outlier_limits
            .unwrap();
        for (number, expected) in [(-1.1, true), (-1.0, false), (7.0, false), (7.1, true)] {
            assert_eq!(limits.exclude(number), expected, "{number}");
        }
    }

    #[test]
    fn limits_have_no_rounding_errors() {
        // Quartiles 0.2 and 0.4, but 0.4 + 1.5 * 0.2 is 0.7000000000000001.
        let limits = NumberStatistics::new(vec![0.1, 0.2, 0.3, 0.4, 0.7], None)
            .outlier_limits
            .unwrap();
        assert_eq!((limits.lower, limits.upper), (-0.1, 0.7));
        assert_eq!((decimals_of(12.0), decimals_of(-0.125)), (0, 3));
        assert_eq!(rounded(-0.0004, 3).to_string(), "0");
    }

    #[test]
    fn equal_quartiles_give_no_limits() {
        let statistics = NumberStatistics::new(vec![5.0, 5.0, 5.0, 5.0, 900.0], None);
        assert!(statistics.outlier_limits.is_none());
    }

    #[test]
    fn one_number_and_no_numbers_are_safe() {
        let one = NumberStatistics::new(vec![7.0], None);
        assert_eq!((one.min, one.median, one.max), (7.0, 7.0, 7.0));
        assert_eq!(one.standard_deviation, 0.0);

        let none = serde_json::to_value(NumberStatistics::new(vec![], None)).unwrap();
        assert!(none["mean"].is_null() && none["median"].is_null());
    }

    #[test]
    fn ambiguous_dates_do_not_set_the_range() {
        let dates = ["2026-09-05", "01/02/2020", "25/09/2026"].map(|d| parse_date(d).unwrap());
        let statistics = DateStatistics::new(&dates);
        assert_eq!(statistics.earliest.as_deref(), Some("2026-09-05"));
        assert_eq!(statistics.latest.as_deref(), Some("2026-09-25"));
        assert_eq!(statistics.ambiguous_count, 1);

        let unknown = DateStatistics::new(&dates[1..2]);
        assert_eq!((unknown.earliest, unknown.latest), (None, None));
    }
}

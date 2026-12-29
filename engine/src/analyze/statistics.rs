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
    min: f64,
    max: f64,
    mean: f64,
    standard_deviation: f64,
    first_quartile: f64,
    median: f64,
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
        let outlier_limits = (iqr > 0.0).then_some(OutlierLimits {
            lower: first_quartile - 1.5 * iqr,
            upper: third_quartile + 1.5 * iqr,
        });

        Self {
            currency,
            currencies: Vec::new(),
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
    let position = sorted.len().saturating_sub(1) as f64 * fraction;
    let at = |index: f64| sorted.get(index as usize).copied().unwrap_or(f64::NAN);
    let (below, above) = (at(position.floor()), at(position.ceil()));
    below + (above - below) * position.fract()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DateStatistics {
    earliest: Option<String>,
    latest: Option<String>,
    ambiguous_count: usize,
    /// Slash dates that can only be read this way.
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

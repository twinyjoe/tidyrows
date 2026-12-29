//! Groups the values of a column for a chart, so the browser never needs the
//! column itself.

use chrono::{Datelike, Days, Months, NaiveDate};
use serde::Serialize;

use super::statistics::OutlierLimits;

/// Bins that a chart aims for at most. Round edges can add one.
const MAX_BINS: f64 = 15.0;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Histogram {
    /// The bins hold no decimals.
    whole_numbers: bool,
    /// Outliers have no bin, because one would squeeze all others into one.
    below: usize,
    above: usize,
    bins: Vec<NumberBin>,
}

/// Numbers from `from` up to, but not including, `to`.
#[derive(Debug, PartialEq, Serialize)]
struct NumberBin {
    from: f64,
    to: f64,
    count: usize,
}

impl Histogram {
    pub fn new(sorted: &[f64], limits: Option<OutlierLimits>) -> Self {
        let first = limits.map_or(0, |l| sorted.partition_point(|n| *n < l.lower));
        let end = limits.map_or(sorted.len(), |l| sorted.partition_point(|n| *n <= l.upper));
        let usual = &sorted[first..end];
        let whole_numbers = usual.iter().all(|number| number.fract() == 0.0);

        let bins = match (usual.first(), usual.last()) {
            (Some(&min), Some(&max)) => match edges(min, max, whole_numbers) {
                Some(edges) => edges
                    .windows(2)
                    .map(|edge| NumberBin {
                        from: edge[0],
                        to: edge[1],
                        count: usual.partition_point(|n| *n < edge[1])
                            - usual.partition_point(|n| *n < edge[0]),
                    })
                    .collect(),
                None => vec![NumberBin {
                    from: min,
                    to: max,
                    count: usual.len(),
                }],
            },
            _ => Vec::new(),
        };
        Self {
            whole_numbers,
            below: first,
            above: sorted.len() - end,
            bins,
        }
    }
}

/// Round numbers from at most `min` to more than `max`. Gives nothing when a
/// decimal number cannot tell the steps apart: all values are equal, or they
/// are huge and close together.
fn edges(min: f64, max: f64, whole_numbers: bool) -> Option<Vec<f64>> {
    let mut step = Step::for_range(max - min);
    if whole_numbers && step.is_none_or(|step| step.exponent < 0) {
        step = Some(Step::ONE);
    }
    let step = step?;

    let start = step.index_of(min);
    let mut edges = vec![step.edge(start)];
    while edges.last().is_some_and(|last| *last <= max) {
        let next = step.edge(start + edges.len() as f64);
        if edges.len() as f64 > MAX_BINS + 2.0 || edges.last().is_some_and(|last| *last >= next) {
            return None;
        }
        edges.push(next);
    }
    edges
        .first()
        .is_some_and(|first| *first <= min)
        .then_some(edges)
}

/// A round distance between two edges: 1, 2 or 5 with zeros, such as 0.02 or 500.
#[derive(Clone, Copy)]
struct Step {
    digit: f64,
    exponent: i32,
}

impl Step {
    const ONE: Self = Self {
        digit: 1.0,
        exponent: 0,
    };

    /// The smallest step that needs at most `MAX_BINS` to cross the range.
    fn for_range(range: f64) -> Option<Self> {
        let smallest = range / MAX_BINS;
        if !smallest.is_normal() {
            return None;
        }
        let exponent = smallest.log10().floor() as i32;
        let steps = [(1.0, 0), (2.0, 0), (5.0, 0), (1.0, 1)];
        steps
            .map(|(digit, more)| Self {
                digit,
                exponent: exponent + more,
            })
            .into_iter()
            .find(|step| step.edge(1.0) >= smallest)
    }

    /// Dividing by 10 gives 0.3, but multiplying by 0.1 gives 0.30000000000000004.
    fn edge(self, index: f64) -> f64 {
        let zeros = 10_f64.powi(self.exponent.abs());
        if self.exponent < 0 {
            index * self.digit / zeros
        } else {
            index * self.digit * zeros
        }
    }

    /// The last edge that is not above the number.
    fn index_of(self, number: f64) -> f64 {
        let index = (number / self.edge(1.0)).floor();
        // The division can end up just beside a whole number.
        [index + 1.0, index]
            .into_iter()
            .find(|index| self.edge(*index) <= number)
            .unwrap_or(index - 1.0)
    }
}

#[derive(Serialize)]
pub struct Timeline {
    unit: Unit,
    /// How many units each bin lasts. More than 1 only for years.
    step: i32,
    bins: Vec<DateBin>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Unit {
    Day,
    Week,
    Month,
    Year,
}

#[derive(Serialize)]
struct DateBin {
    from: String,
    count: usize,
}

impl Timeline {
    pub fn new(dates: &[NaiveDate]) -> Self {
        let (Some(&min), Some(&max)) = (dates.iter().min(), dates.iter().max()) else {
            return Self {
                unit: Unit::Day,
                step: 1,
                bins: Vec::new(),
            };
        };

        // The shortest unit that keeps the bins wide enough to see.
        let years = max.year() - min.year();
        let (unit, step) = match (max - min).num_days() {
            ..=30 => (Unit::Day, 1),
            31..=180 => (Unit::Week, 1),
            181..=1095 => (Unit::Month, 1),
            _ => (Unit::Year, year_step(years)),
        };

        let position = |date: NaiveDate| match unit {
            Unit::Day => date.num_days_from_ce(),
            // Day 1 was a Monday.
            Unit::Week => (date.num_days_from_ce() - 1).div_euclid(7),
            Unit::Month => date.year() * 12 + date.month0() as i32,
            Unit::Year => date.year().div_euclid(step),
        };
        let first = position(min);
        let mut counts = vec![0; (position(max) - first + 1) as usize];
        for date in dates {
            counts[(position(*date) - first) as usize] += 1;
        }

        let start = match unit {
            Unit::Day => Some(min),
            Unit::Week => {
                min.checked_sub_days(Days::new(min.weekday().num_days_from_monday().into()))
            }
            Unit::Month => min.with_day(1),
            Unit::Year => NaiveDate::from_ymd_opt(first * step, 1, 1),
        }
        .unwrap_or(min);
        let bins = counts
            .into_iter()
            .zip(0_u32..)
            .filter_map(|(count, index)| {
                let from = match unit {
                    Unit::Day => start.checked_add_days(Days::new(index.into())),
                    Unit::Week => start.checked_add_days(Days::new(u64::from(index) * 7)),
                    Unit::Month => start.checked_add_months(Months::new(index)),
                    Unit::Year => start.checked_add_months(Months::new(index * step as u32 * 12)),
                }?;
                Some(DateBin {
                    from: from.to_string(),
                    count,
                })
            })
            .collect();
        Self { unit, step, bins }
    }
}

fn year_step(years: i32) -> i32 {
    Step::for_range(years.into()).map_or(1, |step| step.edge(1.0).max(1.0) as i32)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn histogram(numbers: &[f64]) -> Histogram {
        let mut sorted = numbers.to_vec();
        sorted.sort_unstable_by(f64::total_cmp);
        Histogram::new(&sorted, None)
    }

    fn bins(numbers: &[f64]) -> Vec<(f64, f64, usize)> {
        let bins = histogram(numbers).bins;
        bins.iter().map(|b| (b.from, b.to, b.count)).collect()
    }

    #[test]
    fn a_number_on_an_edge_belongs_to_the_bin_that_starts_there() {
        // 0.3 / 0.1 is a little less than 3 for a computer.
        let bins = bins(&[0.0, 0.3, 0.6, 1.5]);
        assert_eq!(bins.len(), 16);
        assert_eq!(bins[3], (0.3, 0.4, 1));
        assert_eq!(bins[6], (0.6, 0.7, 1));
        assert_eq!(bins[15], (1.5, 1.6, 1));
    }

    #[test]
    fn whole_numbers_get_whole_bins() {
        assert_eq!(
            bins(&[1.0, 3.0, 3.0]),
            [(1.0, 2.0, 1), (2.0, 3.0, 0), (3.0, 4.0, 2)]
        );
        assert_eq!(bins(&[7.0, 7.0]), [(7.0, 8.0, 2)]);
        assert!(histogram(&[1.0, 3.0]).whole_numbers);
        assert!(!histogram(&[1.0, 3.5]).whole_numbers);
    }

    #[test]
    fn equal_decimals_share_one_bin() {
        assert_eq!(bins(&[2.5, 2.5]), [(2.5, 2.5, 2)]);
    }

    #[test]
    fn counts_outliers_without_a_bin() {
        let limits = OutlierLimits {
            lower: 0.0,
            upper: 5.0,
        };
        let numbers = [-9.0, 0.0, 2.0, 5.0, 6.0, 900.0];
        let histogram = Histogram::new(&numbers, Some(limits));
        assert_eq!((histogram.below, histogram.above), (1, 2));
        assert_eq!(histogram.bins.first().unwrap().from, 0.0);
        assert_eq!(histogram.bins.last().unwrap().from, 5.0);
    }

    #[test]
    fn every_number_is_in_exactly_one_bin() {
        for numbers in [
            vec![-3.7, -0.1, 0.0, 0.1, 12.9],
            vec![-1000.0, 999.0],
            vec![0.001, 0.0011, 0.0019],
            vec![1e17, 1e17 + 16.0, 1e17 + 160.0],
            vec![1e17, 1e17 + 16.0],
            vec![f64::MIN, 0.0, f64::MAX],
            vec![5e-324, 1e-323],
            vec![123_456_789.12, 123_456_789.13],
            (0..1000).map(|n| f64::from(n) * 0.07).collect(),
        ] {
            let bins = histogram(&numbers).bins;
            let total: usize = bins.iter().map(|bin| bin.count).sum();
            assert_eq!(total, numbers.len(), "{numbers:?}");
            assert!(
                (1..=17).contains(&bins.len()),
                "{numbers:?}: {}",
                bins.len()
            );
            assert!(bins.iter().all(|b| b.from.is_finite() && b.to.is_finite()));
        }
        assert!(bins(&[]).is_empty());
    }

    fn timeline(dates: &[&str]) -> (Unit, i32, Vec<(String, usize)>) {
        let dates: Vec<NaiveDate> = dates.iter().map(|d| d.parse().unwrap()).collect();
        let Timeline { unit, step, bins } = Timeline::new(&dates);
        (
            unit,
            step,
            bins.into_iter().map(|b| (b.from, b.count)).collect(),
        )
    }

    #[test]
    fn dates_use_the_shortest_unit_that_fits() {
        let (unit, _, bins) = timeline(&["2026-12-31", "2026-12-31"]);
        assert_eq!((unit, bins), (Unit::Day, vec![("2026-12-31".into(), 2)]));

        // 1 September 2026 is a Tuesday.
        let (unit, _, bins) = timeline(&["2026-09-01", "2026-09-06", "2026-10-05"]);
        assert_eq!((unit, bins.len()), (Unit::Week, 6));
        assert_eq!(bins[0], ("2026-08-31".into(), 2));
        assert_eq!(bins[5], ("2026-10-05".into(), 1));

        let (unit, _, bins) = timeline(&["2025-12-31", "2026-12-01"]);
        assert_eq!((unit, bins.len()), (Unit::Month, 13));
        assert_eq!(bins[0], ("2025-12-01".into(), 1));
        assert_eq!(bins[12], ("2026-12-01".into(), 1));

        let (unit, step, bins) = timeline(&["1948-05-01", "2003-01-01", "2009-12-31"]);
        assert_eq!((unit, step), (Unit::Year, 5));
        assert_eq!(bins[0], ("1945-01-01".into(), 1));
        assert_eq!(bins.last().unwrap(), &("2005-01-01".into(), 1));
    }

    #[test]
    fn the_longest_range_still_fits() {
        for dates in [["0000-01-01", "9999-12-31"], ["0001-01-01", "0004-06-01"]] {
            let (unit, _, bins) = timeline(&dates);
            assert_eq!(unit, Unit::Year);
            assert!(bins.len() <= 17);
            assert_eq!(bins.iter().map(|bin| bin.1).sum::<usize>(), 2);
        }
        assert!(timeline(&[]).2.is_empty());
    }
}

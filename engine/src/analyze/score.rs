use serde::Serialize;

use super::problems::Problems;

/// Raise this when the formula or a problem is defined differently, so old scores
/// still make sense. Version 2 reads money and reports footnote marks. Version 3
/// reports mixed day and month orders, and counts ERROR and UNKNOWN as missing.
const VERSION: u32 = 4;

#[derive(Debug, Serialize)]
pub struct Score {
    version: u32,
    /// From 0 to 100. Empty when the file has no data rows.
    value: Option<u32>,
    parts: [Part; 4],
}

#[derive(Debug, Serialize)]
struct Part {
    name: &'static str,
    weight: u32,
    /// The share without problems, from 0 to 1. Empty when there was nothing to check.
    ratio: Option<f64>,
}

impl Score {
    pub fn new(row_count: usize, column_count: usize, problems: &Problems) -> Self {
        let cells = row_count * column_count;
        let missing = problems.missing.cell_count;
        let outliers = &problems.outliers;

        let part = |name, weight, bad, checked| Part {
            name,
            weight,
            ratio: share_without(bad, checked),
        };
        let parts = [
            part("completeness", 40, missing, cells),
            part("uniqueness", 25, problems.duplicates.row_count, row_count),
            part(
                "consistency",
                25,
                problems.format.cell_count,
                cells - missing,
            ),
            part("outliers", 10, outliers.cell_count, outliers.checked_count),
        ];

        Self {
            version: VERSION,
            value: total(&parts),
            parts,
        }
    }
}

fn share_without(bad: usize, checked: usize) -> Option<f64> {
    (checked > 0).then(|| (checked - bad) as f64 / checked as f64)
}

/// Parts with nothing to check are left out, and the other weights are scaled
/// up to total 100. Only a file without any problem can reach 100.
fn total(parts: &[Part]) -> Option<u32> {
    let (mut points, mut weights) = (0.0, 0.0);
    for part in parts {
        if let Some(ratio) = part.ratio {
            points += f64::from(part.weight) * ratio;
            weights += f64::from(part.weight);
        }
    }
    let has_problems = parts.iter().filter_map(|p| p.ratio).any(|r| r < 1.0);
    let highest = if has_problems { 99 } else { 100 };
    (weights > 0.0).then(|| ((points / weights * 100.0).round() as u32).min(highest))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parts(ratios: [Option<f64>; 4]) -> [Part; 4] {
        let weights = [40, 25, 25, 10];
        std::array::from_fn(|index| Part {
            name: "part",
            weight: weights[index],
            ratio: ratios[index],
        })
    }

    #[test]
    fn matches_the_example_in_the_overview() {
        let parts = parts([Some(0.95), Some(0.98), Some(0.9), Some(0.99)]);
        assert_eq!(total(&parts), Some(95));
    }

    #[test]
    fn reaches_both_ends_of_the_scale() {
        assert_eq!(total(&parts([Some(1.0); 4])), Some(100));
        assert_eq!(total(&parts([Some(0.0); 4])), Some(0));
    }

    #[test]
    fn one_problem_in_a_large_file_keeps_the_score_below_100() {
        let parts = parts([Some(0.999_999), Some(1.0), Some(1.0), None]);
        assert_eq!(total(&parts), Some(99));
    }

    #[test]
    fn rescales_when_a_part_has_nothing_to_check() {
        // 20 + 25 + 25 = 70 of the 90 points that are left.
        let parts = parts([Some(0.5), Some(1.0), Some(1.0), None]);
        assert_eq!(total(&parts), Some(78));
    }

    #[test]
    fn a_file_without_rows_gets_no_score() {
        let score = Score::new(0, 3, &Problems::default());
        assert_eq!(score.value, None);
        assert!(score.parts.iter().all(|part| part.ratio.is_none()));
    }
}

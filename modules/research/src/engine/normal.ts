// The standard normal's tail probabilities, for R1's fixed-date z-tests
// (r1_run.py:212-213: pv = 0.5 * erfc(z / sqrt(2)), the upper tail at z).
// JavaScript has no erfc. This is Hart's algorithm 5666 as given by West,
// "Better approximations to cumulative normal functions" (2005). Its absolute
// error is below 1e-15 everywhere; its relative error is below 1e-12 for tails
// above about 1e-3, and grows to about 1e-8 in the far tail (z of 7 or more,
// tails below 1e-12). R1's BH and BY decisions compare p-values with
// thresholds of 1e-5 or more, which the far tail cannot cross. Pure.

/** P(Z <= x) for x <= 0, by Hart's algorithm. */
function lowerTailOfNonPositive(x: number): number {
  const a = -x;
  if (a > 37) {
    return 0;
  }
  const e = Math.exp((-a * a) / 2);
  if (a < 7.07106781186547) {
    let numerator = 3.52624965998911e-2 * a + 0.700383064443688;
    numerator = numerator * a + 6.37396220353165;
    numerator = numerator * a + 33.912866078383;
    numerator = numerator * a + 112.079291497871;
    numerator = numerator * a + 221.213596169931;
    numerator = numerator * a + 220.206867912376;
    let denominator = 8.83883476483184e-2 * a + 1.75566716318264;
    denominator = denominator * a + 16.064177579207;
    denominator = denominator * a + 86.7807322029461;
    denominator = denominator * a + 296.564248779674;
    denominator = denominator * a + 637.333633378831;
    denominator = denominator * a + 793.826512519948;
    denominator = denominator * a + 440.413735824752;
    return (e * numerator) / denominator;
  }
  let fraction = a + 0.65;
  fraction = a + 4 / fraction;
  fraction = a + 3 / fraction;
  fraction = a + 2 / fraction;
  fraction = a + 1 / fraction;
  return e / fraction / 2.506628274631;
}

/** The standard normal's distribution function, P(Z <= x). */
export function normalCdf(x: number): number {
  if (Number.isNaN(x)) {
    return Number.NaN;
  }
  return x <= 0 ? lowerTailOfNonPositive(x) : 1 - lowerTailOfNonPositive(-x);
}

/**
 * The upper tail P(Z >= z), R1's one-sided p-value 0.5 * erfc(z / sqrt(2)),
 * computed without cancellation on either side.
 */
export function upperTail(z: number): number {
  if (Number.isNaN(z)) {
    return Number.NaN;
  }
  return z >= 0 ? lowerTailOfNonPositive(-z) : 1 - lowerTailOfNonPositive(z);
}

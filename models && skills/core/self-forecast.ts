/**
 * The mesh's forecast of its own prediction accuracy.
 *
 * ContinuousLearner already guesses the user's next message and scores the guess (similarity, 0..1) once the real one
 * arrives. This module adds the question that comes before the score: "how well will this guess do?" Before each guess
 * the learner asks SelfForecast for an expected similarity, built only from the similarities it has already measured.
 * When the real message arrives the learner records the pair (forecast, actual). The calibration report then says
 * whether the forecasts were honest: a mean error near 0 means it knows how good it is; a large error means it does not.
 *
 * Deliberately simple and stateless beyond its own bounded history:
 *  - forecast = mean of the measured similarities, shrunk toward a neutral prior (0.5) while there are few of them.
 *    With no history it forecasts the prior, which is a guess, not a measured fact, and the report says so (n = 0).
 *  - No weights are touched. This is arithmetic on numbers the learner already has, like comparePrediction().
 *  - It never reads the message text, so it cannot leak content into the forecast.
 *
 * What it does not do: it does not condition on the message being predicted (a question may be easier than a
 * command). That would need features beyond token overlap and is left for a later, measured change.
 */

export interface Calibration {
  /** How many guesses have been scored. */
  n: number;
  /** The forecast that would be made right now, 0..1. */
  forecastNow: number;
  /** Mean of the forecasts that were actually made, 0..1. NaN-free: 0 when n = 0. */
  meanForecast: number;
  /** Mean of the similarities that really came, 0..1. 0 when n = 0. */
  meanActual: number;
  /** Mean of |forecast - actual|. Lower is more honest. 0 when n = 0. */
  meanAbsError: number;
  /** Share of scored guesses whose forecast was within TOLERANCE of the real similarity. 0 when n = 0. */
  withinTolerance: number;
}

/** A forecast counts as right when it is within this much of the real similarity. */
export const FORECAST_TOLERANCE = 0.1;

const clamp01 = (x: number): number => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);

export class SelfForecast {
  private readonly history: Array<{ forecast: number; actual: number }> = [];
  private readonly maxHistory: number;
  private readonly prior: number;
  private readonly priorWeight: number;

  /**
   * @param maxHistory  most scored guesses kept (oldest dropped). Default 256.
   * @param prior       the forecast with no evidence. Default 0.5 (no opinion).
   * @param priorWeight how many guesses the prior counts as. Default 2.
   */
  constructor(maxHistory = 256, prior = 0.5, priorWeight = 2) {
    this.maxHistory = maxHistory;
    this.prior = prior;
    this.priorWeight = priorWeight;
  }

  /** The expected similarity of the next guess: the measured mean, shrunk toward the prior while evidence is thin. */
  forecast(): number {
    const actuals = this.history.map(h => h.actual);
    const sum = actuals.reduce((a, b) => a + b, 0);
    return clamp01((sum + this.prior * this.priorWeight) / (actuals.length + this.priorWeight));
  }

  /** Record one scored guess: the forecast made for it and the similarity that really came. */
  record(forecast: number, actual: number): void {
    this.history.push({ forecast: clamp01(forecast), actual: clamp01(actual) });
    if (this.history.length > this.maxHistory) this.history.shift();
  }

  calibration(): Calibration {
    const n = this.history.length;
    const forecastNow = this.forecast();
    if (n === 0) return { n: 0, forecastNow, meanForecast: 0, meanActual: 0, meanAbsError: 0, withinTolerance: 0 };
    let f = 0, a = 0, err = 0, ok = 0;
    for (const h of this.history) {
      f += h.forecast;
      a += h.actual;
      const e = Math.abs(h.forecast - h.actual);
      err += e;
      if (e <= FORECAST_TOLERANCE) ok++;
    }
    return { n, forecastNow, meanForecast: f / n, meanActual: a / n, meanAbsError: err / n, withinTolerance: ok / n };
  }
}

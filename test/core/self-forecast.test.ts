/**
 * The mesh's forecast of its own prediction accuracy: pure arithmetic over the similarities it has already measured.
 */
import { describe, it, expect } from 'vitest';
import { SelfForecast, FORECAST_TOLERANCE } from '../../models && skills/core/self-forecast';

describe('SelfForecast', () => {
  it('forecasts the neutral prior with no evidence, and says it has measured nothing', () => {
    const f = new SelfForecast();
    expect(f.forecast()).toBe(0.5);
    expect(f.calibration()).toMatchObject({ n: 0, meanAbsError: 0, withinTolerance: 0, forecastNow: 0.5 });
  });

  it('moves toward the measured similarities as evidence builds, shrunk while thin', () => {
    const f = new SelfForecast();
    f.record(0.5, 1);
    // (1 + 0.5 * 2) / (1 + 2) = 2/3: one perfect guess pulls the forecast up, but not all the way.
    expect(f.forecast()).toBeCloseTo(2 / 3, 10);
    for (let i = 0; i < 200; i++) f.record(0.9, 1);
    expect(f.forecast()).toBeGreaterThan(0.98);
  });

  it('is honest: a forecast that was right reports a small error and counts as within tolerance', () => {
    const f = new SelfForecast();
    f.record(0.8, 0.82);
    f.record(0.3, 0.31);
    const c = f.calibration();
    expect(c.n).toBe(2);
    expect(c.meanAbsError).toBeLessThan(0.02);
    expect(c.withinTolerance).toBe(1);
  });

  it('is honest the other way: a forecast far off reports the error', () => {
    const f = new SelfForecast();
    f.record(0.9, 0.1);
    const c = f.calibration();
    expect(c.meanAbsError).toBeCloseTo(0.8, 10);
    expect(c.withinTolerance).toBe(0);
    expect(FORECAST_TOLERANCE).toBeLessThan(0.8);
  });

  it('keeps only the most recent guesses', () => {
    const f = new SelfForecast(3);
    for (const x of [0, 0, 0, 1, 1, 1]) f.record(x, x);
    expect(f.calibration().n).toBe(3);
    expect(f.calibration().meanActual).toBe(1);
  });

  it('clamps bad numbers into 0..1 and never yields NaN', () => {
    const f = new SelfForecast();
    f.record(Number.NaN, 7);
    f.record(-3, Number.POSITIVE_INFINITY);
    const c = f.calibration();
    for (const v of [c.forecastNow, c.meanForecast, c.meanActual, c.meanAbsError, c.withinTolerance]) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
});

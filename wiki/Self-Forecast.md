# Question: How well will the AI predict?

Before each guess at the user's next message, the mesh now forecasts how similar that guess will be to what the user actually says. When the real message arrives, the forecast is scored against the measured similarity. Over time that tells you whether the mesh knows how good its own predictions are.

## The short answer

**No measured answer yet.** With no scored guesses the mesh forecasts the neutral prior, 0.5, and the calibration report says `n: 0`. The forecast only becomes evidence after real predictions have been scored. Read the numbers below, not a guess.

## How it works

- **Forecast.** The average similarity of past guesses, shrunk toward 0.5 while there are few of them (two guesses' worth of prior). One good guess does not make it confident.
- **Score.** Similarity is the token overlap the project already uses (`tokenSimilarity`). A forecast counts as right when it is within 0.1 of the real similarity.
- **Calibration.** Reported as `n`, `meanForecast`, `meanActual`, `meanAbsError` (lower is more honest) and `withinTolerance` (share of forecasts that were right).

Code:

- `models && skills/core/self-forecast.ts`: the forecaster and calibration report (pure arithmetic, no weights touched).
- `models && skills/core/continuous-learning.ts`: `ContinuousLearner.calibration()` returns the report. Each pending guess carries the forecast made before the real message was known.
- `test/core/self-forecast.test.ts`: tests for the arithmetic.

## What this does not measure

- **It does not know which messages are easy.** A question may be easier to predict than a command. The forecast is one average for every message, so it can be wrong about any single turn.
- **Token overlap is crude.** Guessing a short reply such as "yes" is hard to score fairly. A low similarity is not always a bad model.
- **It does not change the mesh.** Like the comparison it is built on, it is reported, not trained on.
- **The zip record does not carry it yet.** `prediction/prediction.json` still holds only the guess and its score. Wiring the forecast into the zip is a separate change.

## How to read the result

- `meanAbsError` near 0 and `withinTolerance` high: the mesh knows its own accuracy.
- `meanAbsError` large: the mesh is over- or under-confident about itself. Trust its guesses less.
- `n` small: the numbers are noise. Wait for more scored guesses before drawing conclusions.

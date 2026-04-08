const DEFAULT_RESPONSE_TIMEOUT_MS = 2000;
const DEFAULT_RESPONSE_DELAY_MS = 120;

function normalizeMs(value, fallback, min, max) {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) {
    return fallback;
  }

  return Math.min(max, Math.max(min, Math.round(numericValue)));
}

function resolveResponseTimeoutMs(value) {
  const envValue = process.env.GOLC_ALICE_AUTO_RESPONSE_TIMEOUT_MS;
  const sourceValue = value !== undefined && value !== null && value !== '' ? value : envValue;
  return normalizeMs(sourceValue, DEFAULT_RESPONSE_TIMEOUT_MS, 500, 4000);
}

function resolveAutoResponseDelayMs(value) {
  const envValue = process.env.GOLC_AUTO_RESPONSE_DELAY_MS;
  const sourceValue = value !== undefined && value !== null && value !== '' ? value : envValue;
  return normalizeMs(sourceValue, DEFAULT_RESPONSE_DELAY_MS, 20, 2000);
}

module.exports = {
  DEFAULT_RESPONSE_TIMEOUT_MS,
  DEFAULT_RESPONSE_DELAY_MS,
  resolveResponseTimeoutMs,
  resolveAutoResponseDelayMs
};
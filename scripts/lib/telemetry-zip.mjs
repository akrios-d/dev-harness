import { summaryZip } from './frontend-telemetry/summary-zip.mjs';

export const MAX_BASELINE_BYTES = 4096;
export const SUMMARY_KEYS = ['wallMs', 'tokens', 'retries', 'chars', 'waitMs', 'retryMs', 'errors', 'peak', 'retryTokens', 'fixed'];
const zip = summaryZip();

export const metricsZip = (values) => Buffer.from(zip.encode(values));
export const parseMetricsZip = (input) => ({ version: 1, metrics: zip.decode(Buffer.from(input)) });

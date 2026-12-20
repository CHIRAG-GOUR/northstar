import { readFileSync } from 'node:fs';
import path from 'node:path';
import { cleanDataset, type CleanDataset } from '../services/cleaning.js';

// The source file is read-only and never rewritten. Resolved from the project root,
// which is also where Vercel places files listed in vercel.json `includeFiles`.
const DATASET_PATH = path.join(process.cwd(), 'service-usage.json');

let cached: CleanDataset | undefined;

/** Loaded and cleaned once per process (or per serverless cold start); the result is immutable in practice. */
export function getDataset(): CleanDataset {
  cached ??= cleanDataset(JSON.parse(readFileSync(DATASET_PATH, 'utf8')));
  return cached;
}

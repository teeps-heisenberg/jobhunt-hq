/**
 * @jobhunt-hq/core
 *
 * Schemas, scoring, dedupe, the SQLite tracker and the `jh` CLI.
 */
export * from './schema.js';
export * from './config.js';
export * from './dedupe.js';
export * from './scoring.js';
export * from './search.js';
export * from './feeds.js';
export * from './screening.js';
export * from './apply.js';
export * from './contacts.js';
export * from './setup.js';
export { type DailyState, lastRunFailed, readDailyState } from './daily.js';
export * from './db/index.js';

export const PACKAGE_NAME = '@jobhunt-hq/core';

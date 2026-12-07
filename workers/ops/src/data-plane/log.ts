// One log line per data-plane request (PHASE7_SPEC.md G7-8):
//   [microns-ops] data <surface> <table or function> <method> <status> <ms>
// The path description and the line format live in the shared in-process module, so the site and mail Workers write
// the same line for their in-process handlers (workers/shared/src/data/inprocess.ts: describeDataPath,
// dataRequestLine, withDataRequestLog). The target is a fixed word or an identifier taken from the path (a table, an
// RPC, a function, an auth route, a storage operation); anything else in the path is written as '?'. A query string,
// filter value, body, token, cookie, password, e-mail address or storage path never reaches the line.

import { dataRequestLine as sharedLine, describeDataPath, type DataSurface } from '../../../shared/src/data/inprocess';
import { LOG_PREFIX } from '../env';

export { describeDataPath, type DataSurface };

/** The request line; `target` and `method` '-' for the top-level 503 of §4.14. */
export function dataRequestLine(surface: DataSurface, target: string, method: string, status: number, ms: number): string {
  return sharedLine(LOG_PREFIX, surface, target, method, status, ms);
}

export function logDataRequest(surface: DataSurface, target: string, method: string, status: number, ms: number): void {
  console.log(dataRequestLine(surface, target, method, status, ms));
}

// JSON Lines files of an export directory: one row object per line, UTF-8.
import { createReadStream, existsSync, openSync, writeSync, closeSync, chmodSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { EXIT, ToolError } from './cli.mjs';

/** Yields the parsed rows of a JSONL file; a line that is not a JSON object fails with its line number only. */
export async function* readJsonl(path, label) {
  if (!existsSync(path)) throw new ToolError(EXIT.FAILED, `${label}: file missing`);
  const rl = createInterface({ input: createReadStream(path, { encoding: 'utf8' }), crlfDelay: Infinity });
  let n = 0;
  for await (const line of rl) {
    n += 1;
    if (line === '') continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      throw new ToolError(EXIT.FAILED, `${label}: line ${n} is not JSON`);
    }
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new ToolError(EXIT.FAILED, `${label}: line ${n} is not an object`);
    yield row;
  }
}

/** Reads every row of a JSONL file into an array. */
export async function readJsonlAll(path, label) {
  const out = [];
  for await (const r of readJsonl(path, label)) out.push(r);
  return out;
}

/** A JSONL writer with mode 0600. */
export class JsonlWriter {
  constructor(path) {
    this.path = path;
    this.fd = openSync(path, 'w', 0o600);
    chmodSync(path, 0o600);
    this.rows = 0;
  }

  write(row) {
    writeSync(this.fd, `${JSON.stringify(row)}\n`);
    this.rows += 1;
  }

  close() {
    closeSync(this.fd);
  }
}

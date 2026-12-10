// Key normalisation of the storage surface (PHASE7_SPEC.md §4.10.2): segments decoded once, slashes collapsed, and
// traversal, backslashes, control characters and over-long keys refused with 400 InvalidKey.

import { describe, expect, it } from 'vitest';
import {
  invalidKey,
  keyBaseName,
  listPrefix,
  literalObjectKey,
  objectKey,
  objectPath,
  StorageError,
  storageErrorResponse,
} from '../../../src/storage/compat/keys';

function refused(fn: () => unknown): StorageError {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(StorageError);
    return e as StorageError;
  }
  throw new Error('expected a StorageError');
}

describe('objectKey', () => {
  it('prefixes the bucket and keeps a plain path', () => {
    expect(objectKey('rfq-files', 'RFQ-01122026-1/part-1/drawing.pdf')).toBe('rfq-files/RFQ-01122026-1/part-1/drawing.pdf');
  });

  it('decodes each segment once', () => {
    expect(objectKey('documents', 'catalog-docs/a%20b%C3%BC.pdf')).toBe('documents/catalog-docs/a bü.pdf');
    // A literal percent sequence that was itself encoded stays encoded once.
    expect(objectKey('documents', 'x/100%2525.pdf')).toBe('documents/x/100%25.pdf');
  });

  it('strips leading and trailing slashes and collapses double slashes', () => {
    expect(objectKey('sitemaps', '/a//b///c.xml/')).toBe('sitemaps/a/b/c.xml');
    expect(objectKey('sitemaps', 'a/%2F/b.xml')).toBe('sitemaps/a/b.xml');
  });

  it('refuses dot segments, also when encoded or hidden behind an encoded slash', () => {
    for (const raw of ['../x', 'a/../b', 'a/./b', '.', '%2E%2E/x', 'a/%2e%2E/b', 'a%2F..%2Fb', 'a/%2E', '..']) {
      const e = refused(() => objectKey('rfq-files', raw));
      expect([e.status, e.statusCode, e.error, e.message]).toEqual([400, '400', 'InvalidKey', 'Invalid key']);
    }
  });

  it('keeps dots that are part of a name', () => {
    expect(objectKey('rfq-files', 'a/..b/c..pdf')).toBe('rfq-files/a/..b/c..pdf');
  });

  it('refuses backslashes, raw or encoded', () => {
    refused(() => objectKey('rfq-files', 'a\\b.pdf'));
    refused(() => objectKey('rfq-files', 'a/%5C..%5Cb.pdf'));
  });

  it('refuses control characters, raw or encoded', () => {
    for (const raw of ['a/%00.pdf', 'a/%0A.pdf', 'a/b%0D', 'a/%7F', 'a/%C2%85', 'a/b\u0001']) refused(() => objectKey('rfq-files', raw));
  });

  it('refuses an empty path and a malformed escape', () => {
    for (const raw of ['', '/', '//', '%2F']) refused(() => objectKey('rfq-files', raw));
    refused(() => objectKey('rfq-files', 'a/100%.pdf'));
    refused(() => objectKey('rfq-files', 'a/%E0%A4%A.pdf'));
  });

  it('accepts a key of 1,024 bytes and refuses one of 1,025 bytes', () => {
    const bucket = 'documents';
    const room = 1024 - bucket.length - 1;
    expect(objectKey(bucket, 'a'.repeat(room))).toHaveLength(1024);
    refused(() => objectKey(bucket, 'a'.repeat(room + 1)));
    // Bytes, not characters: 'ü' is two bytes in UTF-8.
    refused(() => objectKey(bucket, 'ü'.repeat(Math.floor(room / 2) + 1)));
  });

  it('refuses a bucket id that is not one clean segment', () => {
    for (const bucket of ['', '.', '..', 'a/b', 'a\\b', 'a\u0000']) refused(() => objectKey(bucket, 'x.pdf'));
  });
});

describe('literal names and prefixes (JSON bodies)', () => {
  it('does not decode percent signs in a literal name', () => {
    expect(literalObjectKey('rfq-files', 'a/100%25.pdf')).toBe('rfq-files/a/100%25.pdf');
    expect(literalObjectKey('rfq-files', '/a//b.pdf/')).toBe('rfq-files/a/b.pdf');
    refused(() => literalObjectKey('rfq-files', 'a/../b.pdf'));
    refused(() => literalObjectKey('rfq-files', ''));
  });

  it('normalises a list prefix and allows the bucket root', () => {
    expect(listPrefix('')).toBe('');
    expect(listPrefix('/')).toBe('');
    expect(listPrefix('/logo//')).toBe('logo');
    expect(listPrefix('a/b')).toBe('a/b');
    refused(() => listPrefix('a/../..'));
  });

  it('objectPath is the key without the bucket', () => {
    expect(objectPath('/a//b c.pdf')).toBe('a/b c.pdf');
    expect(keyBaseName('rfq-files/a/b c.pdf')).toBe('b c.pdf');
    expect(keyBaseName('plain')).toBe('plain');
  });
});

describe('storageErrorResponse', () => {
  it('answers the storage error body with the status, and no body to HEAD', async () => {
    const r = storageErrorResponse(invalidKey());
    expect(r.status).toBe(400);
    expect(r.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await r.text()).toBe('{"statusCode":"400","error":"InvalidKey","message":"Invalid key"}');
    const head = storageErrorResponse(invalidKey(), 'HEAD');
    expect(head.status).toBe(400);
    expect(await head.text()).toBe('');
  });
});

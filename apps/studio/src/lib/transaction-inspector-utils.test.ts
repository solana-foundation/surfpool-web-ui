import { describe, it, expect } from 'vitest';
import {
  getProgramType,
  getProgramName,
  decodeAccountData,
  hasJsonData,
  extractProgramData,
  findChangedPaths,
} from './transaction-inspector-utils';

describe('getProgramType', () => {
  it('returns SYSTEM PROGRAM for system program address', () => {
    expect(getProgramType('11111111111111111111111111111111')).toBe('SYSTEM PROGRAM');
  });

  it('returns TOKEN PROGRAM for token program address', () => {
    expect(getProgramType('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')).toBe('TOKEN PROGRAM');
  });

  it('returns ASSOCIATED TOKEN PROGRAM', () => {
    expect(getProgramType('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL')).toBe('ASSOCIATED TOKEN PROGRAM');
  });

  it('returns JUP PROGRAM', () => {
    expect(getProgramType('JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4')).toBe('JUP PROGRAM');
  });

  it('returns COMPUTE BUDGET PROGRAM', () => {
    expect(getProgramType('ComputeBudget111111111111111111111111111111')).toBe('COMPUTE BUDGET PROGRAM');
  });

  it('returns undefined for unknown address', () => {
    expect(getProgramType('unknown-address')).toBeUndefined();
  });
});

describe('getProgramName', () => {
  it('returns program type label for known programs', () => {
    expect(getProgramName('11111111111111111111111111111111')).toBe('SYSTEM PROGRAM');
  });

  it('returns the address itself for unknown programs', () => {
    const addr = 'SomeUnknownProgram1111111111111111111111111';
    expect(getProgramName(addr)).toBe(addr);
  });
});

describe('decodeAccountData', () => {
  it('returns numeric arrays as-is', () => {
    const data = [1, 2, 3, 4];
    expect(decodeAccountData(data)).toEqual([1, 2, 3, 4]);
  });

  it('decodes base64 data to byte array', () => {
    // "AQID" is base64 for bytes [1, 2, 3]
    const result = decodeAccountData(['AQID', 'base64']);
    expect(result).toEqual([1, 2, 3]);
  });

  it('returns base58 data as string', () => {
    const result = decodeAccountData(['someBase58Data', 'base58']);
    expect(result).toBe('someBase58Data');
  });

  it('returns unknown encoding as-is', () => {
    const data = ['data', 'unknown'];
    expect(decodeAccountData(data)).toEqual(data);
  });

  it('returns parsed JSON objects as-is', () => {
    const data = { program: 'spl-token', parsed: { type: 'account' } };
    expect(decodeAccountData(data)).toEqual(data);
  });

  it('returns strings as-is', () => {
    expect(decodeAccountData('hello')).toBe('hello');
  });
});

describe('hasJsonData', () => {
  it('returns true for objects with json field', () => {
    expect(hasJsonData({ json: { program: 'spl-token' } })).toBe(true);
  });

  it('returns true for objects with parsed.info.programData', () => {
    expect(hasJsonData({ parsed: { info: { programData: 'data' } } })).toBe(true);
  });

  it('returns true for non-empty base64 arrays', () => {
    expect(hasJsonData(['AQID', 'base64'])).toBe(true);
  });

  it('returns false for empty strings', () => {
    expect(hasJsonData('')).toBe(false);
  });

  it('returns false for null/undefined strings', () => {
    expect(hasJsonData('null')).toBe(false);
    expect(hasJsonData('undefined')).toBe(false);
  });

  it('returns true for objects with content', () => {
    expect(hasJsonData({ key: 'value' })).toBe(true);
  });

  it('returns false for empty objects', () => {
    // JSON.stringify({}) === '{}' — but hasJsonData actually returns true
    // because it checks typeof === 'object' and then tries JSON.stringify
    // which returns '{}' and that !== '{}' is false, so returns false
    expect(hasJsonData({})).toBe(false);
  });
});

describe('extractProgramData', () => {
  it('extracts json field', () => {
    const data = { json: { program: 'spl-token', parsed: {} } };
    expect(extractProgramData(data)).toEqual(data.json);
  });

  it('extracts parsed.info.programData', () => {
    const data = { parsed: { info: { programData: 'some-data' } } };
    expect(extractProgramData(data)).toBe('some-data');
  });

  it('decodes base64 data', () => {
    const result = extractProgramData(['AQID', 'base64']);
    expect(typeof result).toBe('string');
    expect(result).not.toBe('<none>');
  });

  it('returns <none> for empty base64', () => {
    expect(extractProgramData(['', 'base64'])).toBe('<none>');
  });

  it('returns <none> for empty arrays', () => {
    expect(extractProgramData([])).toBe('<none>');
  });

  it('returns <none> for empty objects', () => {
    expect(extractProgramData({})).toBe('<none>');
  });

  it('pretty-prints JSON objects', () => {
    const result = extractProgramData({ key: 'value' });
    expect(result).toContain('"key"');
    expect(result).toContain('"value"');
  });

  it('returns <none> for empty/null strings', () => {
    expect(extractProgramData('')).toBe('<none>');
    expect(extractProgramData('null')).toBe('<none>');
  });
});

describe('findChangedPaths', () => {
  it('returns empty set for identical objects', () => {
    const obj = { a: 1, b: 'hello' };
    expect(findChangedPaths(obj, obj).size).toBe(0);
  });

  it('finds changed primitive values', () => {
    const before = { a: 1, b: 2 };
    const after = { a: 1, b: 3 };
    const paths = findChangedPaths(before, after);
    expect(paths.has('b')).toBe(true);
    expect(paths.size).toBe(1);
  });

  it('finds nested changes', () => {
    const before = { a: { b: { c: 1 } } };
    const after = { a: { b: { c: 2 } } };
    const paths = findChangedPaths(before, after);
    expect(paths.has('a.b.c')).toBe(true);
  });

  it('detects added properties', () => {
    const before = { a: 1 };
    const after = { a: 1, b: 2 };
    const paths = findChangedPaths(before, after);
    expect(paths.has('b')).toBe(true);
  });

  it('detects removed properties', () => {
    const before = { a: 1, b: 2 };
    const after = { a: 1 };
    const paths = findChangedPaths(before, after);
    expect(paths.has('b')).toBe(true);
  });

  it('handles array differences', () => {
    const before = { arr: [1, 2, 3] };
    const after = { arr: [1, 9, 3] };
    const paths = findChangedPaths(before, after);
    expect(paths.has('arr.1')).toBe(true);
  });

  it('handles type mismatches', () => {
    const paths = findChangedPaths({ a: 'string' }, { a: 123 });
    expect(paths.has('a')).toBe(true);
  });

  it('handles null values', () => {
    const paths = findChangedPaths({ a: null }, { a: 'value' });
    expect(paths.has('a')).toBe(true);
  });
});

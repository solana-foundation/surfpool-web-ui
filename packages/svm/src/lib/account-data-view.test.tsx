import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HexDiffPane, HexDump, ParsedData, hexBytesEqual, toHexBytes } from './account-data-view';

// Account bytes from the reproduction in issue #89: printable ASCII that is also live markup.
const PAYLOAD = '<img src=x onerror=alert(document.domain)>';
const payloadAccount = [btoa(PAYLOAD), 'base64'];

describe('toHexBytes', () => {
  it('decodes a base64 tuple, including one nested under a bytes field', () => {
    expect(toHexBytes(['QUI=', 'base64'])).toEqual([0x41, 0x42]);
    expect(toHexBytes({ bytes: ['QUI=', 'base64'], lamports: 1 })).toEqual([0x41, 0x42]);
  });

  it('reads byte arrays directly and from a bytes field', () => {
    expect(toHexBytes([65, 66])).toEqual([65, 66]);
    expect(toHexBytes({ bytes: [65, 66] })).toEqual([65, 66]);
  });

  it('returns no bytes for empty values', () => {
    for (const empty of [null, undefined, '', [], {}, { bytes: [] }, ['', 'base64']]) {
      expect(toHexBytes(empty)).toEqual([]);
    }
  });

  // Previously every undecodable payload rendered as the same placeholder, so a change between two of them
  // was reported as "no change".
  it('keeps two different undecodable base64 payloads distinct', () => {
    expect(hexBytesEqual(toHexBytes(['abc$', 'base64']), toHexBytes(['xyz$', 'base64']))).toBe(false);
  });
});

// Regression tests for issue #89: account data used to be interpolated into HTML strings and injected with
// dangerouslySetInnerHTML / innerHTML, so these payloads created live elements.
describe('account data is rendered as text, never as markup', () => {
  it('hex dump shows markup bytes in the ASCII column as text', () => {
    const { container } = render(<HexDump bytes={toHexBytes(payloadAccount)} ascii />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('|<img src=x onerr|');
  });

  it('hex diff ignores non-numeric entries smuggled into a bytes field', () => {
    const before = toHexBytes({ bytes: [PAYLOAD, 'base64'] });
    const after = toHexBytes({ bytes: [PAYLOAD, 'x'] });
    const { container } = render(
      <>
        <HexDiffPane side="before" beforeBytes={before} afterBytes={after} />
        <HexDiffPane side="after" beforeBytes={before} afterBytes={after} />
      </>
    );
    expect(container.querySelector('img')).toBeNull();
  });

  it('parsed view shows undecoded account bytes as text', () => {
    const { container } = render(<ParsedData value={PAYLOAD} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe(PAYLOAD);
  });

  it('parsed view keeps markup inside JSON string values inert', () => {
    const { container } = render(<ParsedData value={{ name: `</pretty-json>${PAYLOAD}` }} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('pretty-json')?.textContent).toContain(PAYLOAD);
  });
});

describe('HexDiffPane', () => {
  it('highlights an updated byte on both sides', () => {
    const { container } = render(
      <>
        <HexDiffPane side="before" beforeBytes={[1, 2, 3]} afterBytes={[1, 9, 3]} />
        <HexDiffPane side="after" beforeBytes={[1, 2, 3]} afterBytes={[1, 9, 3]} />
      </>
    );
    const highlighted = Array.from(container.querySelectorAll('span.text-yellow-500')).map((el) => el.textContent);
    expect(highlighted).toEqual(['02', '09']);
  });
});

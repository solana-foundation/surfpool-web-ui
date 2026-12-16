import { describe, it, expect } from 'vitest';
import { formatHexDump, formatHexOnly } from './hex-format';

const PAYLOAD = '<img src=x onerror=alert(1)>"\'&';

const parse = (html: string) => {
  const root = document.createElement('div');
  root.innerHTML = html;
  return root;
};

describe('formatHexDump', () => {
  it('does not turn printable ASCII bytes into live markup', () => {
    const root = parse(formatHexDump(PAYLOAD));
    expect(root.querySelector('img')).toBeNull();
    expect(root.innerHTML).not.toContain('<img');
  });

  it('does not create event-handler elements from a payload that fits in one row', () => {
    const root = parse(formatHexDump('<svg/onload=a()>'));
    expect(root.querySelector('[onload]')).toBeNull();
    expect(root.querySelector('svg')).toBeNull();
  });

  it('shows the ASCII column text literally', () => {
    const root = parse(formatHexDump(PAYLOAD.slice(0, 16)));
    expect(root.textContent).toContain('|<img src=x onerr|');
  });

  it('escapes <, >, &, " and \' in the ASCII column', () => {
    const html = formatHexDump('<>&"\'');
    expect(html).toContain('|&lt;&gt;&amp;&quot;&#39;|');
  });

  it('leaves a normal dump unchanged', () => {
    expect(formatHexDump('AB')).toBe(
      '<div class="flex justify-between items-start"><div><span class="text-gray-500">0000:</span> ' +
        '<span class="text-white hex-grid"><span>41</span><span>42</span></span></div>' +
        '<div><span class="text-gray-400">|AB|</span></div></div>'
    );
  });
});

describe('formatHexOnly', () => {
  it('only emits hex digits for crafted bytes', () => {
    const root = parse(formatHexOnly(PAYLOAD));
    expect(root.querySelector('img')).toBeNull();
    expect(root.textContent).not.toContain('<');
  });

  it('leaves a normal dump unchanged', () => {
    expect(formatHexOnly('AB')).toBe('0000: <span class="hex-grid"><span>41</span><span>42</span></span>');
  });
});

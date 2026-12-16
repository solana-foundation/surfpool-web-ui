'use client';

import React, { useEffect, useMemo, useRef } from 'react';
import { analyzeHexDiff } from './hex-diff-analyzer';

const BYTES_PER_ROW = 16;

const utf8Bytes = (text: string): number[] => Array.from(new TextEncoder().encode(text));

const hexByte = (byte: number): string => byte.toString(16).padStart(2, '0').toUpperCase();

const rowOffsets = (length: number): number[] =>
  Array.from({ length: Math.ceil(length / BYTES_PER_ROW) }, (_, row) => row * BYTES_PER_ROW);

const offsetLabel = (offset: number): string => offset.toString(16).padStart(4, '0').toUpperCase();

/**
 * Returns the bytes to show for a piece of account or instruction data.
 *
 * Accepts a `[payload, 'base64']` tuple, an array of byte values, an object carrying a `bytes` field holding
 * either of those, any other object (its JSON text is used), or a plain string. A base64 payload that cannot be
 * decoded yields the bytes of the payload text itself. Empty values (`null`, `''`, `{}`, `[]`) yield `[]`.
 * Every returned element is an integer in 0..255.
 */
export const toHexBytes = (data: unknown): number[] => {
  if (data === null || data === undefined) return [];

  if (Array.isArray(data)) {
    if (data.length === 2 && data[1] === 'base64') {
      const payload = String(data[0] ?? '');
      try {
        return Array.from(atob(payload), (char) => char.charCodeAt(0));
      } catch {
        return utf8Bytes(payload);
      }
    }
    if (data.every((item) => typeof item === 'number')) {
      return data.map((item) => item & 0xff);
    }
    return utf8Bytes(JSON.stringify(data));
  }

  if (typeof data === 'object') {
    const { bytes } = data as { bytes?: unknown };
    if (Array.isArray(bytes)) return toHexBytes(bytes);
    if (Object.keys(data).length === 0) return [];
    return utf8Bytes(JSON.stringify(data));
  }

  const text = String(data);
  if (text === '' || text === 'null' || text === 'undefined') return [];
  return utf8Bytes(text);
};

/** Returns whether two byte arrays hold the same bytes in the same order. */
export const hexBytesEqual = (a: number[], b: number[]): boolean =>
  a.length === b.length && a.every((byte, index) => byte === b[index]);

const computeHexDiff = (beforeBytes: number[], afterBytes: number[]) => {
  const diffResult = analyzeHexDiff(beforeBytes, afterBytes);

  const beforeDiffMap = new Map<number, { type: 'removal' | 'update'; range?: { start: number; end: number } }>();
  const afterDiffMap = new Map<number, { type: 'addition' | 'update'; range?: { start: number; end: number } }>();

  diffResult.removals.forEach((removal) => {
    for (let i = removal.beforeRange.start; i <= removal.beforeRange.end; i++) {
      beforeDiffMap.set(i, { type: 'removal', range: removal.beforeRange });
    }
  });

  diffResult.additions.forEach((addition) => {
    for (let i = addition.afterRange.start; i <= addition.afterRange.end; i++) {
      afterDiffMap.set(i, { type: 'addition', range: addition.afterRange });
    }
  });

  diffResult.updates.forEach((update) => {
    for (let i = update.beforeRange.start; i <= update.beforeRange.end; i++) {
      beforeDiffMap.set(i, { type: 'update', range: update.beforeRange });
    }
    for (let i = update.afterRange.start; i <= update.afterRange.end; i++) {
      afterDiffMap.set(i, { type: 'update', range: update.afterRange });
    }
  });

  return { beforeDiffMap, afterDiffMap, diffResult };
};

export interface HexDumpProps {
  bytes: number[];
  /** Adds a column showing each row's printable ASCII characters. */
  ascii?: boolean;
}

/** Renders bytes as rows of 16 hex pairs, each row prefixed by its offset. Renders nothing for no bytes. */
export const HexDump: React.FC<HexDumpProps> = ({ bytes, ascii = false }) => (
  <>
    {rowOffsets(bytes.length).map((offset) => {
      const rowBytes = bytes.slice(offset, offset + BYTES_PER_ROW);
      const hex = (
        <span className={ascii ? 'hex-grid text-white' : 'hex-grid'}>
          {rowBytes.map((byte, index) => (
            <span key={index}>{hexByte(byte)}</span>
          ))}
        </span>
      );

      if (!ascii) {
        return (
          <div key={offset}>
            {offsetLabel(offset)}: {hex}
          </div>
        );
      }

      const text = rowBytes.map((byte) => (byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : '.')).join('');
      return (
        <div key={offset} className="flex items-start justify-between">
          <div>
            <span className="text-gray-500">{offsetLabel(offset)}:</span> {hex}
          </div>
          <div>
            <span className="text-gray-400">|{text}|</span>
          </div>
        </div>
      );
    })}
  </>
);

export interface HexDiffPaneProps {
  /** Which side of the diff to render. */
  side: 'before' | 'after';
  beforeBytes: number[];
  afterBytes: number[];
}

/**
 * Renders one side of a byte diff as offset-prefixed rows of hex pairs. Removed bytes are red (before side),
 * added bytes are green (after side), and updated bytes are yellow. A byte next to a spot where the other side
 * has extra bytes gets a left border in that side's color.
 */
export const HexDiffPane: React.FC<HexDiffPaneProps> = ({ side, beforeBytes, afterBytes }) => {
  const classForIndex = useMemo(() => {
    const { beforeDiffMap, afterDiffMap, diffResult } = computeHexDiff(beforeBytes, afterBytes);

    if (side === 'before') {
      const additionMarkers = new Set(diffResult.additions.map((addition) => addition.beforeIndex));
      return (index: number): string => {
        const entry = beforeDiffMap.get(index);
        if (entry?.type === 'removal') return 'text-red-500 bg-red-900/30';
        if (entry?.type === 'update') return 'text-yellow-500 bg-yellow-900/30';
        return !entry && additionMarkers.has(index) ? 'border-l-2 border-green-500' : '';
      };
    }

    // Removals earlier in the data shift later bytes left on the after side, so a removal's marker sits at its
    // before-side start minus the bytes removed ahead of it.
    const removalMarkers = new Set(
      diffResult.removals.map((removal) => {
        const removedAhead = diffResult.removals
          .filter((other) => other.beforeRange.start < removal.beforeRange.start)
          .reduce((sum, other) => sum + (other.beforeRange.end - other.beforeRange.start + 1), 0);
        return removal.beforeRange.start - removedAhead;
      })
    );
    return (index: number): string => {
      const entry = afterDiffMap.get(index);
      if (entry?.type === 'addition') return 'text-green-500 bg-green-900/30';
      if (entry?.type === 'update') return 'text-yellow-500 bg-yellow-900/30';
      return !entry && removalMarkers.has(index) ? 'border-l-2 border-red-500' : '';
    };
  }, [side, beforeBytes, afterBytes]);

  const bytes = side === 'before' ? beforeBytes : afterBytes;

  return (
    <>
      {rowOffsets(bytes.length).map((offset) => (
        <div key={offset}>
          <span className="text-gray-500">{offsetLabel(offset)}:</span>{' '}
          <span className="hex-grid">
            {bytes.slice(offset, offset + BYTES_PER_ROW).map((byte, index) => (
              <span key={index} className={`${classForIndex(offset + index)} hex-grid`.trim()}>
                {hexByte(byte)}
              </span>
            ))}
          </span>
        </div>
      ))}
    </>
  );
};

const PRETTY_JSON_STYLE =
  '--key-color: #60a5fa; --arrow-color: #6b7280; --brace-color: #6b7280; --bracket-color: #6b7280; --string-color: #a855f7; --number-color: #f59e0b; --null-color: #6b7280; --boolean-color: #f59e0b; --comma-color: #6b7280; --ellipsis-color: #6b7280; --indent: 1rem; --font-family: monospace; --font-size: 0.75rem;';

const isJsonText = (text: string): boolean => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};

// <pretty-json> renders a JSON string that parses as a URL as a link, including `javascript:` URLs.
const blockNonHttpLinks = (event: React.MouseEvent) => {
  const anchor = event.nativeEvent
    .composedPath()
    .find((node): node is HTMLAnchorElement => node instanceof HTMLAnchorElement);
  if (anchor && anchor.protocol !== 'http:' && anchor.protocol !== 'https:') {
    event.preventDefault();
  }
};

const PrettyJson = React.memo(function PrettyJson({ json }: { json: string }) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const element = document.createElement('pretty-json');
    element.setAttribute('expand', '2');
    element.setAttribute('class', 'font-mono text-xs');
    element.setAttribute('style', PRETTY_JSON_STYLE);
    // <pretty-json> reads its JSON from its text content; assigning it as text keeps account data out of the
    // HTML parser.
    element.textContent = json;
    container.replaceChildren(element);
    return () => container.replaceChildren();
  }, [json]);

  return <div ref={containerRef} onClickCapture={blockNonHttpLinks} onAuxClickCapture={blockNonHttpLinks} />;
});

export interface ParsedDataProps {
  /** The parsed form of the data: a JSON-serializable value, a string, or `'<none>'` for no data. */
  value: unknown;
}

/**
 * Renders the parsed form of account data: a collapsible JSON tree for JSON values, plain text for strings that
 * are not JSON, and a "No data" note for `'<none>'`.
 */
export const ParsedData: React.FC<ParsedDataProps> = ({ value }) => {
  const text = useMemo(() => {
    if (typeof value === 'string') return value;
    try {
      return JSON.stringify(value, null, 2) ?? '<none>';
    } catch {
      return String(value);
    }
  }, [value]);

  if (text === '<none>') {
    return <div className="text-xs italic text-gray-500">No data</div>;
  }
  if (!isJsonText(text)) {
    return <div>{text}</div>;
  }
  return <PrettyJson json={text} />;
};

import { escapeHtml } from '@surfpool/shared';

export const formatHexDump = (data: string) => {
  const bytes = Array.from(data).map((char) => char.charCodeAt(0));
  const lines = [];

  for (let i = 0; i < bytes.length; i += 16) {
    const lineBytes = bytes.slice(i, i + 16);

    // Hex representation - join bytes with span elements for CSS padding
    const hexPart = lineBytes
      .map((byte) => `<span>${byte.toString(16).padStart(2, '0').toUpperCase()}</span>`)
      .join('');

    // ASCII representation
    const asciiPart = lineBytes
      .map((byte) => {
        if (byte >= 32 && byte <= 126) {
          return String.fromCharCode(byte);
        } else {
          return '.';
        }
      })
      .join('');

    // Line number (offset)
    const offset = i.toString(16).padStart(4, '0').toUpperCase();

    // Create line with HTML styling and proper layout - use CSS for spacing
    const hexSection = `<span class="text-gray-500">${offset}:</span> <span class="text-white hex-grid">${hexPart}</span>`;
    // The result is rendered as HTML, so the raw bytes must be escaped
    const asciiSection = `<span class="text-gray-400">|${escapeHtml(asciiPart)}|</span>`;

    // Use flexbox layout to push ASCII to the right
    lines.push(
      `<div class="flex justify-between items-start"><div>${hexSection}</div><div>${asciiSection}</div></div>`
    );
  }

  return lines.join('');
};

export const formatHexOnly = (data: string) => {
  const bytes = Array.from(data).map((char) => char.charCodeAt(0));
  const lines = [];

  for (let i = 0; i < bytes.length; i += 16) {
    const lineBytes = bytes.slice(i, i + 16);

    // Hex representation - join bytes with span elements for CSS padding
    const hexPart = lineBytes
      .map((byte) => `<span>${byte.toString(16).padStart(2, '0').toUpperCase()}</span>`)
      .join('');

    // Line number (offset)
    const offset = i.toString(16).padStart(4, '0').toUpperCase();

    // Create line with only hex (no ASCII) - use CSS for spacing
    lines.push(`${offset}: <span class="hex-grid">${hexPart}</span>`);
  }

  return lines.join('\n');
};

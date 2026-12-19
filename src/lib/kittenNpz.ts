import JSZip from 'jszip';

export interface VoiceMatrix {
  rows: number;
  cols: number;
  data: Float32Array;
}

function decodeHeader(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return out;
}

function parseNpy(buffer: Uint8Array): VoiceMatrix {
  const magic = String.fromCharCode(...buffer.subarray(0, 6));
  if (magic !== '\u0093NUMPY') {
    throw new Error('Invalid NPY header in KittenTTS voice pack');
  }

  const major = buffer[6];
  const headerLen =
    major === 1
      ? buffer[8] | (buffer[9] << 8)
      : buffer[8] | (buffer[9] << 8) | (buffer[10] << 16) | (buffer[11] << 24);
  const headerOffset = major === 1 ? 10 : 12;
  const header = decodeHeader(buffer.subarray(headerOffset, headerOffset + headerLen));

  const shapeMatch = header.match(/'shape':\s*\(([^)]*)\)/);
  if (!shapeMatch) throw new Error(`Missing NPY shape: ${header}`);
  const dims = shapeMatch[1]
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => Number.parseInt(s, 10));
  if (dims.length !== 2) throw new Error(`Expected 2D voice matrix, got ${dims.join('x')}`);

  const dataOffset = headerOffset + headerLen;
  const raw = buffer.slice(dataOffset);
  const data = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4));
  return { rows: dims[0], cols: dims[1], data };
}

export async function parseVoicesNpz(npzBytes: ArrayBuffer): Promise<Record<string, VoiceMatrix>> {
  const zip = await JSZip.loadAsync(npzBytes);
  const result: Record<string, VoiceMatrix> = {};
  for (const [name, entry] of Object.entries(zip.files)) {
    if (!name.endsWith('.npy') || entry.dir) continue;
    const key = name.slice(0, -4).toLowerCase();
    const bytes = await entry.async('uint8array');
    result[key] = parseNpy(bytes);
  }
  return result;
}

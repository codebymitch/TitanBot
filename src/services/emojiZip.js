import { inflateRawSync } from 'node:zlib';

export const MAX_EMOJI_ZIP_BYTES = 16 * 1024 * 1024;
export const MAX_EMOJI_ZIP_ENTRIES = 100;
export const MAX_EMOJI_ZIP_OUTPUT_BYTES = 16 * 1024 * 1024;

const IMAGE_EXTENSION = /\.(png|jpe?g|gif|webp)$/i;
const CRC_TABLE = new Uint32Array(256);

for (let index = 0; index < CRC_TABLE.length; index += 1) {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xEDB88320 ^ (value >>> 1) : value >>> 1;
  }
  CRC_TABLE[index] = value >>> 0;
}

function crc32(buffer) {
  let crc = 0xFFFFFFFF;
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function basename(name) {
  return String(name || '').split(/[\\/]/).pop() || 'emoji';
}

function findEndOfCentralDirectory(buffer) {
  const minimumOffset = Math.max(0, buffer.length - 22 - 0xFFFF);
  for (let offset = buffer.length - 22; offset >= minimumOffset; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054B50) return offset;
  }
  return -1;
}

export function extractEmojiZip(buffer, { maxFileBytes = 256 * 1024 } = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    throw new Error('File ZIP tidak valid atau kosong.');
  }
  if (buffer.length > MAX_EMOJI_ZIP_BYTES) {
    throw new Error(`Ukuran ZIP melebihi batas ${MAX_EMOJI_ZIP_BYTES / 1024 / 1024} MB.`);
  }

  const eocdOffset = findEndOfCentralDirectory(buffer);
  if (eocdOffset < 0) throw new Error('Struktur ZIP tidak valid.');

  const diskNumber = buffer.readUInt16LE(eocdOffset + 4);
  const centralDisk = buffer.readUInt16LE(eocdOffset + 6);
  const diskEntryCount = buffer.readUInt16LE(eocdOffset + 8);
  const entryCount = buffer.readUInt16LE(eocdOffset + 10);
  const centralSize = buffer.readUInt32LE(eocdOffset + 12);
  const centralOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (diskNumber !== 0 || centralDisk !== 0 || diskEntryCount !== entryCount) {
    throw new Error('ZIP multi-disk tidak didukung.');
  }
  if (entryCount > MAX_EMOJI_ZIP_ENTRIES) {
    throw new Error(`ZIP berisi terlalu banyak file. Maksimum ${MAX_EMOJI_ZIP_ENTRIES}.`);
  }
  if (
    centralOffset + centralSize > eocdOffset
    || centralOffset + centralSize > buffer.length
  ) {
    throw new Error('Direktori ZIP terpotong atau tidak valid.');
  }

  const items = [];
  let cursor = centralOffset;
  let outputBytes = 0;

  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014B50) {
      throw new Error('Entri ZIP tidak valid.');
    }

    const flags = buffer.readUInt16LE(cursor + 8);
    const compression = buffer.readUInt16LE(cursor + 10);
    const checksum = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const entryEnd = cursor + 46 + nameLength + extraLength + commentLength;

    if (entryEnd > buffer.length) throw new Error('Header entri ZIP terpotong.');

    const encoding = flags & 0x0800 ? 'utf8' : 'latin1';
    const entryName = buffer.toString(encoding, cursor + 46, cursor + 46 + nameLength);
    cursor = entryEnd;

    if (entryName.endsWith('/') || !IMAGE_EXTENSION.test(entryName)) continue;

    const name = basename(entryName);
    if (flags & 0x0001) {
      items.push({ name, error: 'File terenkripsi tidak didukung.' });
      continue;
    }
    if (uncompressedSize > maxFileBytes) {
      items.push({ name, error: `Ukuran emoji melebihi batas ${Math.floor(maxFileBytes / 1024)} KB.` });
      continue;
    }
    if (outputBytes + uncompressedSize > MAX_EMOJI_ZIP_OUTPUT_BYTES) {
      items.push({ name, error: 'Total hasil ekstraksi ZIP melebihi batas aman.' });
      continue;
    }
    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== 0x04034B50) {
      items.push({ name, error: 'Header file ZIP tidak valid.' });
      continue;
    }
    if (compression !== 0 && compression !== 8) {
      items.push({ name, error: 'Metode kompresi ZIP ini tidak didukung.' });
      continue;
    }

    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataOffset + compressedSize;
    if (dataEnd > buffer.length) {
      items.push({ name, error: 'Data file ZIP terpotong.' });
      continue;
    }

    try {
      const compressed = buffer.subarray(dataOffset, dataEnd);
      const data = compression === 0
        ? Buffer.from(compressed)
        : inflateRawSync(compressed, { maxOutputLength: maxFileBytes });
      if (data.length !== uncompressedSize || crc32(data) !== checksum) {
        items.push({ name, error: 'Ukuran atau checksum file ZIP tidak cocok.' });
        continue;
      }
      outputBytes += data.length;
      items.push({ name, buffer: data });
    } catch (error) {
      items.push({ name, error: error?.code === 'ERR_BUFFER_TOO_LARGE'
        ? `Ukuran emoji melebihi batas ${Math.floor(maxFileBytes / 1024)} KB.`
        : 'Gagal mendekompresi file dari ZIP.' });
    }
  }

  if (items.length === 0) {
    throw new Error('ZIP tidak berisi file PNG, JPG, GIF, atau WEBP.');
  }
  return items;
}

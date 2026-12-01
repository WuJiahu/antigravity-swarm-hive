/**
 * Minimal clean-room CompuServe GIF89a + LZW encoder (zero external dependencies).
 *
 * Uses a deterministic 256-color palette (216-color 6x6x6 RGB cube + 40-step
 * neutral grayscale ramp) for fast, flicker-free frame quantization suitable
 * for real-time canvas recordings inside Orca plugin panels.
 */
(() => {
  'use strict';

  const GLOBAL = (typeof globalThis !== 'undefined' ? globalThis : window);
  if (!GLOBAL.SwarmHive) GLOBAL.SwarmHive = {};

  function buildPalette() {
    const pal = new Uint8Array(256 * 3);
    let p = 0;
    // Indices 0..215: 6x6x6 RGB cube
    for (let r = 0; r < 6; r += 1) {
      for (let g = 0; g < 6; g += 1) {
        for (let b = 0; b < 6; b += 1) {
          pal[p++] = r * 51;
          pal[p++] = g * 51;
          pal[p++] = b * 51;
        }
      }
    }
    // Indices 216..255: 40-step grayscale ramp (0..255)
    for (let k = 0; k < 40; k += 1) {
      const v = Math.round((k / 39) * 255);
      pal[p++] = v;
      pal[p++] = v;
      pal[p++] = v;
    }
    return pal;
  }

  const PALETTE = buildPalette();

  function quantizeRgba(rgba, pixelCount) {
    const indices = new Uint8Array(pixelCount);
    for (let i = 0; i < pixelCount; i += 1) {
      const o = i * 4;
      const r = rgba[o];
      const g = rgba[o + 1];
      const b = rgba[o + 2];
      const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
      const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
      if (max - min <= 10) {
        const lum = (r + g + b) / 3;
        indices[i] = 216 + Math.round((lum / 255) * 39);
      } else {
        const ri = (r * 5 + 127) / 255 | 0;
        const gi = (g * 5 + 127) / 255 | 0;
        const bi = (b * 5 + 127) / 255 | 0;
        indices[i] = ri * 36 + gi * 6 + bi;
      }
    }
    return indices;
  }

  function lzwEncode(indices) {
    const CLEAR_CODE = 256;
    const EOF_CODE = 257;
    const HASH_SIZE = 8192;
    const HASH_MASK = HASH_SIZE - 1;
    const MAX_CODE = 4095;

    const hashKeys = new Int32Array(HASH_SIZE).fill(-1);
    const hashVals = new Int16Array(HASH_SIZE);

    let nextCode = 258;
    let codeSize = 9;

    const rawBytes = [];
    let bitBuf = 0;
    let bitCount = 0;

    function writeBits(code, size) {
      bitBuf |= (code << bitCount);
      bitCount += size;
      while (bitCount >= 8) {
        rawBytes.push(bitBuf & 0xff);
        bitBuf >>= 8;
        bitCount -= 8;
      }
    }

    function resetTable() {
      hashKeys.fill(-1);
      nextCode = 258;
      codeSize = 9;
    }

    function findSlot(prefix, suffix) {
      const key = (prefix << 8) | suffix;
      let idx = ((prefix << 5) ^ suffix ^ (key >> 11)) & HASH_MASK;
      while (hashKeys[idx] !== -1 && hashKeys[idx] !== key) {
        idx = (idx + 1) & HASH_MASK;
      }
      return { idx, key };
    }

    writeBits(CLEAR_CODE, codeSize);
    if (indices.length === 0) {
      writeBits(EOF_CODE, codeSize);
      if (bitCount > 0) rawBytes.push(bitBuf & 0xff);
      return rawBytes;
    }

    let prefix = indices[0];
    for (let i = 1; i < indices.length; i += 1) {
      const k = indices[i];
      const { idx, key } = findSlot(prefix, k);
      if (hashKeys[idx] !== -1) {
        prefix = hashVals[idx];
      } else {
        writeBits(prefix, codeSize);
        if (nextCode <= MAX_CODE) {
          hashKeys[idx] = key;
          hashVals[idx] = nextCode;
          if (nextCode === (1 << codeSize) && codeSize < 12) {
            codeSize += 1;
          }
          nextCode += 1;
        } else {
          writeBits(CLEAR_CODE, codeSize);
          resetTable();
        }
        prefix = k;
      }
    }

    writeBits(prefix, codeSize);
    writeBits(EOF_CODE, codeSize);
    if (bitCount > 0) {
      rawBytes.push(bitBuf & 0xff);
    }
    return rawBytes;
  }

  function pushU16LE(out, val) {
    out.push(val & 0xff, (val >> 8) & 0xff);
  }

  function pushStr(out, str) {
    for (let i = 0; i < str.length; i += 1) {
      out.push(str.charCodeAt(i) & 0xff);
    }
  }

  function pushSubBlocks(out, bytes) {
    let offset = 0;
    while (offset < bytes.length) {
      const chunk = Math.min(255, bytes.length - offset);
      out.push(chunk);
      for (let i = 0; i < chunk; i += 1) {
        out.push(bytes[offset + i]);
      }
      offset += chunk;
    }
    out.push(0x00);
  }

  /**
   * Encode an array of RGBA frames into a looping GIF89a Uint8Array.
   *
   * @param {number} width Frame width in pixels.
   * @param {number} height Frame height in pixels.
   * @param {{ rgba: Uint8Array|Uint8ClampedArray, delayCs?: number }[]} frames
   * @returns {Uint8Array}
   */
  function encodeGif(width, height, frames) {
    const w = Math.max(1, width | 0);
    const h = Math.max(1, height | 0);
    if (!Array.isArray(frames) || frames.length === 0) {
      throw new Error('encodeGif requires at least one frame');
    }

    const out = [];
    // Header: GIF89a
    pushStr(out, 'GIF89a');
    // Logical Screen Descriptor
    pushU16LE(out, w);
    pushU16LE(out, h);
    out.push(0xf7, 0x00, 0x00); // GCT present (8-bit color, 256 entries = 2^(7+1))
    // Global Color Table (768 bytes)
    for (let i = 0; i < PALETTE.length; i += 1) {
      out.push(PALETTE[i]);
    }

    // Netscape 2.0 Application Extension (loop forever)
    out.push(0x21, 0xff, 0x0b);
    pushStr(out, 'NETSCAPE2.0');
    out.push(0x03, 0x01, 0x00, 0x00, 0x00);

    const pixelCount = w * h;
    for (const frame of frames) {
      if (!frame?.rgba || frame.rgba.length < pixelCount * 4) {
        throw new Error('Frame RGBA buffer smaller than width * height * 4');
      }
      const delayCs = Math.max(2, Math.min(6000, Math.round(frame.delayCs ?? 12)));

      // Graphic Control Extension
      out.push(0x21, 0xf9, 0x04, 0x04);
      pushU16LE(out, delayCs);
      out.push(0x00, 0x00);

      // Image Descriptor
      out.push(0x2c);
      pushU16LE(out, 0);
      pushU16LE(out, 0);
      pushU16LE(out, w);
      pushU16LE(out, h);
      out.push(0x00);

      // LZW minimum code size = 8 bits
      out.push(0x08);
      const indexed = quantizeRgba(frame.rgba, pixelCount);
      const compressed = lzwEncode(indexed);
      pushSubBlocks(out, compressed);
    }

    // GIF Trailer
    out.push(0x3b);
    return new Uint8Array(out);
  }

  GLOBAL.SwarmHive.GifEncoder = { encodeGif, quantizeRgba, lzwEncode };
})();

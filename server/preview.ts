const MAX_PIXELS = 50_000_000;

type Size = { width: number; height: number };

function jpegSize(data: Buffer): Size | null {
  let at = 2;
  while (at + 9 < data.length) {
    if (data[at] !== 0xff) return null;
    const marker = data[at + 1];
    if (marker === 0xff) {
      at++;
      continue;
    }
    // SOF0–SOF15 hold the size. C4, C8 and CC share the range but are not frames.
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    )
      return {
        height: data.readUInt16BE(at + 5),
        width: data.readUInt16BE(at + 7),
      };
    if (marker === 0xda || marker === 0xd9) return null;
    const length = data.readUInt16BE(at + 2);
    if (length < 2) return null;
    at += 2 + length;
  }
  return null;
}

function webpSize(data: Buffer): Size | null {
  if (data.length < 30) return null;
  const kind = data.toString("latin1", 12, 16);
  if (kind === "VP8X")
    return {
      width: data.readUIntLE(24, 3) + 1,
      height: data.readUIntLE(27, 3) + 1,
    };
  if (kind === "VP8L" && data[20] === 0x2f) {
    const bits = data.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (kind === "VP8 ")
    return {
      width: data.readUInt16LE(26) & 0x3fff,
      height: data.readUInt16LE(28) & 0x3fff,
    };
  return null;
}

export type Media = "image/png" | "image/jpeg" | "image/gif" | "image/webp" | "application/pdf";

// Trust the bytes, not the extension. SVG can hold scripts and stays text.
export function sniff(head: Buffer): Media | null {
  const ascii = (from: number, to: number) => head.toString("latin1", from, to);
  if (ascii(0, 8) === "\x89PNG\r\n\x1a\n") return "image/png";
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)
    return "image/jpeg";
  if (/^GIF8[79]a/.test(ascii(0, 6))) return "image/gif";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(0, 5) === "%PDF-") return "application/pdf";
  return null;
}

// A small file can expand to gigabytes of pixels in the viewer.
export function imageFits(media: Media, data: Buffer): boolean | null {
  let size: Size | null = null;
  if (media === "image/png" && data.length >= 24)
    size = { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  else if (media === "image/gif" && data.length >= 10)
    size = { width: data.readUInt16LE(6), height: data.readUInt16LE(8) };
  else if (media === "image/jpeg") size = jpegSize(data);
  else if (media === "image/webp") size = webpSize(data);
  if (!size?.width || !size.height) return null;
  return size.width * size.height <= MAX_PIXELS;
}

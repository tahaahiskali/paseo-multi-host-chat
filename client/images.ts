export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_PIXELS = 24_000_000;
export const IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
];
export type Attachment = { file: Blob; preview: string };

function dimensions(bytes: Uint8Array, mime: string): [number, number] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset: number, count: number) =>
    String.fromCharCode(...bytes.subarray(offset, offset + count));
  if (
    mime === "image/png" &&
    view.getUint32(0) === 0x89504e47 &&
    view.getUint32(4) === 0x0d0a1a0a &&
    tag(12, 4) === "IHDR"
  ) {
    return [view.getUint32(16), view.getUint32(20)];
  }
  if (mime === "image/gif" && ["GIF87a", "GIF89a"].includes(tag(0, 6))) {
    return [view.getUint16(6, true), view.getUint16(8, true)];
  }
  if (mime === "image/webp" && tag(0, 4) === "RIFF" && tag(8, 4) === "WEBP") {
    switch (tag(12, 4)) {
      case "VP8X":
        return [
          1 + (view.getUint32(24, true) & 0xffffff),
          1 + (view.getUint32(26, true) >>> 8),
        ];
      case "VP8 ":
        if (tag(23, 3) === "\x9d\x01\x2a")
          return [
            view.getUint16(26, true) & 0x3fff,
            view.getUint16(28, true) & 0x3fff,
          ];
        break;
      case "VP8L":
        if (bytes[20] === 0x2f) {
          const size = view.getUint32(21, true);
          return [1 + (size & 0x3fff), 1 + ((size >>> 14) & 0x3fff)];
        }
    }
  }
  if (mime === "image/jpeg" && view.getUint16(0) === 0xffd8) {
    let pos = 2;
    while (pos + 4 < bytes.length && bytes[pos++] === 0xff) {
      while (bytes[pos] === 0xff) pos++;
      const marker = bytes[pos++];
      if (marker === 0xda || marker === 0xd9) break;
      const length = view.getUint16(pos);
      if (length < 2 || pos + length > bytes.length) break;
      if (
        marker >= 0xc0 &&
        marker <= 0xcf &&
        ![0xc4, 0xc8, 0xcc].includes(marker) &&
        length >= 8
      ) {
        return [view.getUint16(pos + 5), view.getUint16(pos + 3)];
      }
      pos += length;
    }
  }
  throw new Error("Unrecognized image header.");
}

export async function inspectImage(file: Blob) {
  if (
    !IMAGE_TYPES.includes(file.type) ||
    file.size === 0 ||
    file.size > MAX_IMAGE_BYTES
  ) {
    throw new Error("Paste a PNG, JPEG, GIF or WebP image of up to 8 MiB.");
  }
  let width: number, height: number;
  try {
    [width, height] = dimensions(
      new Uint8Array(
        await file
          .slice(0, file.type === "image/jpeg" ? file.size : 32)
          .arrayBuffer(),
      ),
      file.type,
    );
  } catch {
    throw new Error("Cannot read the image dimensions.");
  }
  if (
    !width ||
    !height ||
    width * height > MAX_PIXELS ||
    Math.max(width, height) > 16384
  ) {
    throw new Error(
      "Image exceeds the display limit of 24 megapixels or 16384 pixels per side.",
    );
  }
  return { width, height };
}

export async function prepareAttachment(file: Blob): Promise<Attachment> {
  const { width, height } = await inspectImage(file);
  const scale = Math.min(1, 96 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const bitmap = await createImageBitmap(file, {
    resizeWidth: canvas.width,
    resizeHeight: canvas.height,
  });
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Thumbnail unavailable.");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return { file, preview: canvas.toDataURL("image/png") };
  } finally {
    bitmap.close();
  }
}

export async function encodeImage({
  file,
}: Attachment): Promise<{ data: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reader.onabort = () =>
      reject(new Error("Could not read the attachment."));
    reader.onload = () => {
      const value = reader.result;
      const prefix = `data:${file.type};base64,`;
      if (typeof value !== "string" || !value.startsWith(prefix))
        reject(new Error("Unexpected image encoding."));
      else resolve({ data: value.slice(prefix.length), mimeType: file.type });
    };
    reader.readAsDataURL(file);
  });
}

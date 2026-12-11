export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_PIXELS = 24_000_000;
const MAX_DIMENSION = 16384;
export const IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
];
const TRANSCODABLE_IMAGE_TYPES = new Set([
  "image/tiff",
  "image/bmp",
  "image/x-ms-bmp",
  "image/heic",
  "image/heif",
  "image/avif",
]);
const GENERIC_MIMES = new Set(["", "application/octet-stream"]);
const IMAGE_NAME_RE = /\.(png|jpe?g|webp|gif|bmp|tiff?|heic|heif|avif)$/i;

export type Attachment = { file: Blob; preview: string };

export function sniffImageMime(bytes: Uint8Array): string | null {
  if (bytes.length < 10) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset: number, count: number) =>
    String.fromCharCode(...bytes.subarray(offset, offset + count));
  if (
    bytes.length >= 24 &&
    view.getUint32(0) === 0x89504e47 &&
    view.getUint32(4) === 0x0d0a1a0a &&
    tag(12, 4) === "IHDR"
  ) {
    return "image/png";
  }
  if (view.getUint16(0) === 0xffd8) {
    return "image/jpeg";
  }
  if (["GIF87a", "GIF89a"].includes(tag(0, 6))) {
    return "image/gif";
  }
  if (bytes.length >= 12 && tag(0, 4) === "RIFF" && tag(8, 4) === "WEBP") {
    return "image/webp";
  }
  return null;
}

function normalizeDeclaredMime(raw: string): string {
  const lower = raw.trim().toLowerCase();
  if (lower === "image/jpg" || lower === "image/pjpeg") return "image/jpeg";
  return lower;
}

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

async function resolveSupportedMime(file: Blob): Promise<string> {
  if (file.size === 0 || file.size > MAX_IMAGE_BYTES) {
    throw new Error("Paste a PNG, JPEG, GIF or WebP image of up to 8 MiB.");
  }
  const declared = normalizeDeclaredMime(file.type);
  if (IMAGE_TYPES.includes(declared)) return declared;
  if (GENERIC_MIMES.has(declared)) {
    const head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
    const sniffed = sniffImageMime(head);
    if (sniffed) return sniffed;
  }
  throw new Error("Paste a PNG, JPEG, GIF or WebP image of up to 8 MiB.");
}

async function inspectImageWithMime(file: Blob) {
  const mime = await resolveSupportedMime(file);
  let width: number, height: number;
  try {
    [width, height] = dimensions(
      new Uint8Array(
        await file
          .slice(0, mime === "image/jpeg" ? file.size : 32)
          .arrayBuffer(),
      ),
      mime,
    );
  } catch {
    throw new Error("Cannot read the image dimensions.");
  }
  if (
    !width ||
    !height ||
    width * height > MAX_PIXELS ||
    Math.max(width, height) > MAX_DIMENSION
  ) {
    throw new Error(
      "Image exceeds the display limit of 24 megapixels or 16384 pixels per side.",
    );
  }
  return { width, height, mime };
}

export async function inspectImage(file: Blob) {
  const { width, height } = await inspectImageWithMime(file);
  return { width, height };
}

function isCandidateImageFile(file: File): boolean {
  const mime = normalizeDeclaredMime(file.type);
  if (mime === "image/svg+xml") return false;
  if (IMAGE_TYPES.includes(mime) || TRANSCODABLE_IMAGE_TYPES.has(mime)) {
    return true;
  }
  if (mime.startsWith("image/")) return true;
  if (GENERIC_MIMES.has(mime)) {
    return !file.name || IMAGE_NAME_RE.test(file.name);
  }
  return false;
}

export function extractClipboardImages(
  data: DataTransfer | null | undefined,
): File[] {
  if (!data) return [];
  const collected: File[] = [];
  const seen = new Set<string>();
  const push = (file: File | null) => {
    if (!file || !isCandidateImageFile(file)) return;
    const sig = `${file.name}:${file.size}:${file.lastModified}:${file.type}`;
    if (seen.has(sig)) return;
    seen.add(sig);
    collected.push(file);
  };
  if (data.items) {
    for (const item of Array.from(data.items)) {
      if (item.kind !== "file") continue;
      const mime = normalizeDeclaredMime(item.type);
      if (mime === "image/svg+xml") continue;
      if (
        mime.startsWith("image/") ||
        GENERIC_MIMES.has(mime) ||
        TRANSCODABLE_IMAGE_TYPES.has(mime)
      ) {
        push(item.getAsFile());
      }
    }
  }
  if (data.files) {
    for (const file of Array.from(data.files)) {
      push(file);
    }
  }
  return collected;
}

export async function readClipboardApiImages(): Promise<File[]> {
  if (typeof navigator === "undefined" || typeof navigator.clipboard?.read !== "function") {
    return [];
  }
  try {
    const items = await navigator.clipboard.read();
    const files: File[] = [];
    for (const item of items) {
      const preferred =
        item.types.find((t) => IMAGE_TYPES.includes(normalizeDeclaredMime(t))) ??
        item.types.find((t) =>
          TRANSCODABLE_IMAGE_TYPES.has(normalizeDeclaredMime(t)),
        );
      if (!preferred) continue;
      const blob = await item.getType(preferred);
      const mime = normalizeDeclaredMime(blob.type || preferred);
      const ext = mime.split("/")[1] || "png";
      files.push(new File([blob], `clipboard.${ext}`, { type: mime }));
    }
    return files;
  } catch {
    return [];
  }
}

async function decodeWithImageElement(
  blob: Blob,
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; close: () => void }> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode the pasted image."));
      el.src = url;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      close: () => URL.revokeObjectURL(url),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

async function decodeDrawable(
  blob: Blob,
  resize?: { width: number; height: number },
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; close: () => void }> {
  if (typeof createImageBitmap === "function") {
    if (resize) {
      try {
        const bitmap = await createImageBitmap(blob, {
          resizeWidth: resize.width,
          resizeHeight: resize.height,
        });
        return {
          width: bitmap.width,
          height: bitmap.height,
          draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
          close: () => bitmap.close(),
        };
      } catch {}
    }
    try {
      const bitmap = await createImageBitmap(blob);
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        close: () => bitmap.close(),
      };
    } catch {}
  }
  return decodeWithImageElement(blob);
}

async function transcodeToPng(file: Blob): Promise<Blob> {
  if (file.size === 0 || file.size > MAX_IMAGE_BYTES) {
    throw new Error("Paste a PNG, JPEG, GIF or WebP image of up to 8 MiB.");
  }
  const source = await decodeDrawable(file);
  try {
    const { width, height } = source;
    if (
      !width ||
      !height ||
      width * height > MAX_PIXELS ||
      Math.max(width, height) > MAX_DIMENSION
    ) {
      throw new Error(
        "Image exceeds the display limit of 24 megapixels or 16384 pixels per side.",
      );
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Image conversion unavailable.");
    source.draw(ctx, width, height);
    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );
    if (!pngBlob || pngBlob.size === 0 || pngBlob.size > MAX_IMAGE_BYTES) {
      throw new Error("Paste a PNG, JPEG, GIF or WebP image of up to 8 MiB.");
    }
    return pngBlob;
  } finally {
    source.close();
  }
}

export async function prepareAttachment(file: Blob): Promise<Attachment> {
  const declared = normalizeDeclaredMime(file.type);
  let normalized: Blob = file;
  if (TRANSCODABLE_IMAGE_TYPES.has(declared)) {
    normalized = await transcodeToPng(file);
  }
  const { width, height, mime } = await inspectImageWithMime(normalized);
  if (normalized.type !== mime) {
    normalized = new Blob([normalized], { type: mime });
  }
  const scale = Math.min(1, 96 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const drawable = await decodeDrawable(normalized, {
    width: canvas.width,
    height: canvas.height,
  });
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Thumbnail unavailable.");
    drawable.draw(ctx, canvas.width, canvas.height);
    return { file: normalized, preview: canvas.toDataURL("image/png") };
  } finally {
    drawable.close();
  }
}

export async function encodeImage({
  file,
}: Attachment): Promise<{ data: string; mimeType: string }> {
  const mime = normalizeDeclaredMime(file.type);
  if (!IMAGE_TYPES.includes(mime)) {
    throw new Error("Unsupported image encoding.");
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reader.onabort = () =>
      reject(new Error("Could not read the attachment."));
    reader.onload = () => {
      const value = reader.result;
      const marker = ";base64,";
      const idx = typeof value === "string" ? value.indexOf(marker) : -1;
      if (typeof value !== "string" || !value.startsWith("data:") || idx < 0) {
        reject(new Error("Unexpected image encoding."));
      } else {
        resolve({ data: value.slice(idx + marker.length), mimeType: mime });
      }
    };
    reader.readAsDataURL(file);
  });
}

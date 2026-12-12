import type { Backup } from "./journal";
import type { TeamDraft } from "./team";
import type { Draft } from "./drafts";
export type Keys = { key: CryptoKey; salt: Uint8Array<ArrayBuffer> };
export type Sealed = {
  format: 1;
  revision: string;
  iv: Uint8Array<ArrayBuffer>;
  salt: Keys["salt"];
  data: ArrayBuffer;
};
const utf = new TextEncoder();
export async function derive(
  password: string,
  salt = crypto.getRandomValues(new Uint8Array(16)),
): Promise<Keys> {
  const base = await crypto.subtle.importKey(
    "raw",
    utf.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  return { key, salt };
}
type PackedDraft = Omit<Draft, "images"> & {
  images: { preview: string; size: number; type: string }[];
};
type Packed = Omit<Backup, "tasks" | "drafts"> & {
  tasks: [string, TeamDraft][];
  drafts: [string, PackedDraft][];
};
export async function seal(
  value: Backup,
  scope: string,
  keys: Keys,
): Promise<Sealed> {
  const blobs: Blob[] = [];
  const packed: Packed = {
    ...value,
    tasks: [...value.tasks],
    drafts: value.drafts.map(([id, d]) => [
      id,
      {
        ...d,
        images: d.images.map(({ preview, file }) => {
          blobs.push(file);
          return { preview, size: file.size, type: file.type };
        }),
      },
    ]),
  };
  const header = utf.encode(JSON.stringify(packed));
  const length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, header.byteLength);
  const bytes = await new Blob([length, header, ...blobs]).arrayBuffer();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: utf.encode(scope) },
    keys.key,
    bytes,
  );
  return { format: 1, revision: value.revision, salt: keys.salt, iv, data };
}
export async function unseal(
  value: Sealed,
  scope: string,
  keys: Keys,
): Promise<Backup> {
  if (value.format !== 1) throw Error("Unsupported recovery format");
  const bytes = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: value.iv, additionalData: utf.encode(scope) },
    keys.key,
    value.data,
  );
  let pos = 4 + new DataView(bytes).getUint32(0);
  const packed: Packed = JSON.parse(
    new TextDecoder().decode(bytes.slice(4, pos)),
  );
  if (packed.revision !== value.revision) throw Error("Revision mismatch");
  const drafts: Backup["drafts"] = packed.drafts.map(([id, d]) => [
    id,
    {
      ...d,
      images: d.images.map(({ size, type, preview }) => {
        const file = new Blob([bytes.slice(pos, pos + size)], { type });
        pos += size;
        return { preview, file };
      }),
    },
  ]);
  if (pos !== bytes.byteLength) throw Error("Incomplete recovery");
  return { ...packed, tasks: new Map(packed.tasks), drafts };
}

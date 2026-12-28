import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DraftStore,
  BOARD_IMAGE_BYTES,
  compactBehavior,
  hasAttachments,
  hasBinaryAttachments,
  MAX_TEXT_LENGTH,
} from "../client/drafts.ts";
import { MAX_BOARDS, MAX_PANELS } from "../client/layout.ts";
import { deliver } from "../client/delivery.ts";
import {
  extractClipboardImages,
  inspectImage,
  MAX_IMAGE_BYTES,
  sniffImageMime,
} from "../client/images.ts";
import {
  composeDraftText,
  extractClipboardFiles,
  formatFileSize,
  isClipboardFileNameList,
  prepareTextAttachment,
} from "../client/text-files.ts";
import { derive, seal, unseal } from "../client/vault.ts";
const target = { hostId: "second", id: "same" };
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/WnkAAAAASUVORK5CYII=",
  "base64",
);
const attachment = (file) => ({ file, preview: "thumbnail" });

test("delivery uses the selected host and session, also with a matching ID on another host", async () => {
  const calls = [];
  const connect = (host) => ({
    agents: {
      ref: (id) => ({
        send: (text, options) => calls.push([host, id, text, options]),
      }),
    },
  });
  await deliver(
    connect,
    target,
    { text: "draft", images: [] },
    { messageId: "first-id", activeTurnBehavior: "steer" },
  );
  assert.deepEqual(calls, [
    [
      "second",
      "same",
      "draft",
      { activeTurnBehavior: "steer", images: [], messageId: "first-id" },
    ],
  ]);
  await assert.rejects(
    deliver(
      () => {
        throw Error("offline");
      },
      target,
      { text: "draft", images: [] },
      { messageId: "second-id", activeTurnBehavior: "steer" },
    ),
    /offline/,
  );
});
test("queue and steer follow the uniform keyboard and image delivery policy", () => {
  assert.equal(compactBehavior(false), "steer");
  assert.equal(compactBehavior(false, false), "steer");
  assert.equal(compactBehavior(true), "queue");
  assert.equal(compactBehavior(true, false), "queue");
  assert.equal(compactBehavior(false, true), "queue");
  assert.equal(compactBehavior(true, true), "queue");
});
test("an in-flight send survives composer remount and preserves host isolation", async () => {
  const store = new DraftStore();
  const gate = deferred();
  let count = 0;
  store.setText("a", "one");
  const run = store.send("a", "steer", () => {
    count++;
    return gate.promise;
  });
  const unsub = store.subscribe("a", () => {});
  unsub();
  const remounted = store.subscribe("a", () => {});
  await store.send("a", "steer", () => {
    count++;
  });
  assert.equal(store.get("a").busy, "sending");
  store.setText("a", "overwritten");
  store.discard("a");
  assert.equal(store.get("a").text, "one");
  store.setText("b", "two");
  assert.equal(store.get("b").text, "two");
  gate.resolve();
  await run;
  remounted();
  assert.equal(count, 1);
  assert.equal(store.get("a").text, "");
});
for (const [original, retry] of [
  ["queue", "steer"],
  ["steer", "queue"],
]) {
  test(`a ${original} draft retried as ${retry} retains the original request until edited`, async () => {
    const store = new DraftStore();
    const attempts = [];
    const fail = async (_, attempt) => {
      attempts.push(attempt);
      throw Error("timeout");
    };
    store.setText("a", "one");
    await store.send("a", original, fail);
    assert.equal(store.get("a").text, "one");
    assert.match(store.get("a").error, /unconfirmed/);
    await store.send("a", retry, fail);
    assert.deepEqual(attempts[0], attempts[1]);
    assert.equal(attempts[1].activeTurnBehavior, original);
    store.setText("a", "two");
    await store.send("a", retry, fail);
    assert.notEqual(attempts[1].messageId, attempts[2].messageId);
    assert.equal(attempts[2].activeTurnBehavior, retry);
  });
}
test("draft notifications are local to one session on a ten-panel board", () => {
  const s = new DraftStore(),
    visits = Array(10).fill(0);
  visits.forEach((_, i) => s.subscribe(String(i), () => visits[i]++));
  for (let i = 0; i < 100; i++) s.setText("4", String(i));
  assert.equal(visits[4], 100);
  assert.equal(
    visits.reduce((a, b) => a + b),
    100,
  );
  assert.throws(() => s.setText("4", "x".repeat(MAX_TEXT_LENGTH + 1)), /128/);
});
test("concurrent paste reserves board-wide capacity and releases it on error", async () => {
  const s = new DraftStore(),
    gate = deferred();
  const big = { size: MAX_IMAGE_BYTES };
  const waiting = s.paste("a", [big, big], () => gate.promise);
  assert.equal(MAX_IMAGE_BYTES * 2, BOARD_IMAGE_BYTES);
  await assert.rejects(s.paste("b", [{ size: 1 }], attachment), /16 MiB/);
  assert.equal(s.canDetach("a"), false);
  let sends = 0;
  await s.send("a", "steer", () => {
    sends++;
  });
  assert.equal(sends, 0);
  gate.reject(Error("bad image"));
  await waiting;
  assert.equal(s.get("a").busy, undefined);
  await s.paste("b", [big], attachment);
  assert.equal(s.get("b").images.length, 1);
  assert.equal(s.canDetach("b"), false);
  s.removeImage("b", 0);
  assert.equal(s.canDetach("b"), true);
});
test("image count and byte limits reject before preview creation", async () => {
  const s = new DraftStore();
  let renders = 0;
  const preview = async (f) => {
    renders++;
    return attachment(f);
  };
  await assert.rejects(
    s.paste("a", Array(5).fill({ size: 10 }), preview),
    /four/,
  );
  await assert.rejects(
    s.paste("a", [{ size: MAX_IMAGE_BYTES + 1 }], preview),
    /8 MiB/,
  );
  assert.equal(renders, 0);
});
test("bounded header checks identify valid PNG and reject oversized or mismatched images", async () => {
  assert.deepEqual(await inspectImage(new Blob([png], { type: "image/png" })), {
    width: 1,
    height: 1,
  });
  const huge = Buffer.from(png);
  huge.writeUInt32BE(20000, 16);
  await assert.rejects(
    inspectImage(new Blob([huge], { type: "image/png" })),
    /display limit/,
  );
  await assert.rejects(
    inspectImage(new Blob([png], { type: "image/jpeg" })),
    /dimensions/,
  );
  await assert.rejects(
    inspectImage(new Blob([png], { type: "image/svg+xml" })),
    /PNG/,
  );
});
test("invalid image batches commit atomically and preserve earlier attachments", async () => {
  const store = new DraftStore();
  const existing = new Blob(["ok"], { type: "image/png" });
  await store.paste("p", [existing], attachment);
  await store.paste(
    "p",
    [existing, existing],
    (() => {
      let n = 0;
      return async (f) => {
        if (++n === 2) throw Error("Incomplete batch");
        return attachment(f);
      };
    })(),
  );
  assert.equal(store.get("p").images.length, 1);
  assert.equal(store.get("p").busy, undefined);
  assert.match(store.get("p").error, /Incomplete/);
});
test("a retained draft budget releases capacity after explicit discard", () => {
  const store = new DraftStore();
  for (let i = 0; i < MAX_BOARDS * MAX_PANELS; i++)
    store.setText(String(i), "draft");
  assert.throws(() => store.setText("new", "x"), /Discard/);
  store.discard("0");
  store.setText("new", "x");
  assert.equal(store.get("new").text, "x");
});
test("clipboard dimensions are read before decoding supported raster headers", async () => {
  const gif = Buffer.alloc(10);
  gif.write("GIF89a");
  gif.writeUInt16LE(12, 6);
  gif.writeUInt16LE(5, 8);
  assert.deepEqual(await inspectImage(new Blob([gif], { type: "image/gif" })), {
    width: 12,
    height: 5,
  });
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 8, 8, 0, 5, 0, 12, 0]);
  assert.deepEqual(
    await inspectImage(new Blob([jpeg], { type: "image/jpeg" })),
    { width: 12, height: 5 },
  );
  const webp = Buffer.alloc(30);
  webp.write("RIFF");
  webp.write("WEBP", 8);
  webp.write("VP8X", 12);
  webp.writeUIntLE(11, 24, 3);
  webp.writeUIntLE(4, 27, 3);
  assert.deepEqual(
    await inspectImage(new Blob([webp], { type: "image/webp" })),
    { width: 12, height: 5 },
  );
});
test("a detached panel releases its error-only entry after an accepted layout write", async () => {
  const store = new DraftStore();
  for (let i = 0; i < 25; i++) {
    const key = String(i);
    await store.paste(key, [{ size: 1 }], async () => {
      throw Error("Incomplete image");
    });
    assert.equal(store.canDetach(key), true);
    assert.ok(await store.detach(key, async () => true));
    assert.equal(store.get(key).error, undefined);
  }
});
test("a layout reservation covers typing, sending and paste and releases after a failed write", async () => {
  const store = new DraftStore();
  const gate = deferred();
  const first = store.detach("a", () => gate.promise);
  assert.equal(store.get("a").busy, "layout");
  store.setText("a", "late");
  let actions = 0;
  await store.send("a", "steer", async () => {
    actions++;
  });
  await store.paste("a", [{ size: 1 }], async (f) => {
    actions++;
    return attachment(f);
  });
  assert.equal(
    await store.detach("a", async () => {
      actions++;
      return true;
    }),
    false,
  );
  assert.equal(actions, 0);
  assert.equal(store.get("a").text, "");
  store.setText("b", "other session");
  gate.reject(Error("Write refused"));
  await assert.rejects(first, /refused/);
  store.setText("a", "available again");
  assert.equal(store.get("a").text, "available again");
  assert.equal(store.get("b").text, "other session");
  assert.equal(await store.detach("a", async () => true), false);
});
test("edits made during a paste survive the attachment finishing", async () => {
  const store = new DraftStore();
  const gate = deferred();
  const file = new Blob(["sample"], { type: "image/png" });
  store.setText("left", "initial");
  const paste = store.paste("left", [file], () => gate.promise);
  store.setText("left", "new text");
  gate.resolve(attachment(file));
  await paste;
  assert.equal(store.get("left").text, "new text");
  assert.equal(store.get("left").images[0].file, file);
});

test("whitespace-only text cannot trap an empty card", async () => {
  const store = new DraftStore();
  store.setText("p", "  ");
  assert.equal(await store.detach("p", async () => true), true);
  assert.equal(store.get("p").text, "");
});

test("a second image paste reports a pending read without altering it", async () => {
  const store = new DraftStore();
  const gate = deferred();
  const file = new Blob(["sample"], { type: "image/png" });
  const first = store.paste("p", [file], () => gate.promise);
  await assert.rejects(store.paste("p", [file], attachment), /paste again/);
  gate.resolve(attachment(file));
  await first;
  assert.equal(store.get("p").images.length, 1);
});

test("JPEG dimensions can follow large legal application metadata segments", async () => {
  const app = Buffer.alloc(60004);
  app.set([0xff, 0xe1, 0xea, 0x62]);
  const jpeg = new Blob(
    [
      Buffer.from([0xff, 0xd8]),
      ...Array(5).fill(app),
      Buffer.from([0xff, 0xc0, 0, 8, 8, 0, 5, 0, 12, 0]),
    ],
    { type: "image/jpeg" },
  );
  assert.deepEqual(await inspectImage(jpeg), { width: 12, height: 5 });
});

test("an unreadable attachment fails before connecting and remains removable", async () => {
  const store = new DraftStore();
  const file = new Blob(["sample"], { type: "image/png" });
  await store.paste("p", [file], attachment);
  let contacted = false;
  // Node has no browser FileReader. Encoding fails before the transport opens.
  await store.send("p", "steer", (draft, id) =>
    deliver(
      () => {
        contacted = true;
        throw Error();
      },
      target,
      draft,
      id,
    ),
  );
  assert.equal(contacted, false);
  assert.match(store.get("p").error, /Attachment could not be read/);
  assert.equal(store.get("p").images.length, 1);
});

test("empty-MIME clipboard images sniff magic bytes and extractClipboardImages covers files fallback while rejecting SVG", async () => {
  assert.equal(sniffImageMime(new Uint8Array(png)), "image/png");
  assert.deepEqual(await inspectImage(new Blob([png], { type: "" })), {
    width: 1,
    height: 1,
  });
  assert.deepEqual(
    await inspectImage(new Blob([png], { type: "application/octet-stream" })),
    { width: 1, height: 1 },
  );

  const fPng = new File([png], "shot.png", { type: "" });
  const fSvg = new File(["<svg/>"], "icon.svg", { type: "image/svg+xml" });
  const fTxt = new File(["notes"], "readme.txt", { type: "" });
  const extracted = extractClipboardImages({
    items: [
      { kind: "file", type: "", getAsFile: () => fPng },
      { kind: "file", type: "image/svg+xml", getAsFile: () => fSvg },
      { kind: "file", type: "", getAsFile: () => fTxt },
    ],
    files: [fPng, fSvg],
  });
  assert.equal(extracted.length, 1);
  assert.equal(extracted[0].name, "shot.png");
});

test("withdrawing never removes a queue item over text, images or a pending operation", async () => {
  const store = new DraftStore();
  const gate = deferred();
  let calls = 0;
  const withdraw = () => {
    calls++;
    return gate.promise;
  };
  store.setText("p", "still writing");
  await assert.rejects(store.restoreQueued("p", withdraw), /current draft/);
  store.discard("p");
  await store.paste("p", [new Blob(["image"])], attachment);
  await assert.rejects(store.restoreQueued("p", withdraw), /current draft/);
  assert.equal(calls, 0);
  store.discard("p");
  const pending = store.restoreQueued("p", withdraw);
  store.setText("p", "racing edit");
  await assert.rejects(store.restoreQueued("p", withdraw), /current draft/);
  assert.equal(calls, 1);
  const file = { type: "uploaded_file", fileName: "capture.png", id: "sample" };
  gate.resolve({ text: "", attachments: [file] });
  await pending;
  assert.equal(store.canDetach("p"), false);
  assert.equal(store.get("p").text, "");
  assert.deepEqual(store.get("p").attachments, [file]);
  store.removeAttachment("p", 0);
  assert.equal(store.canDetach("p"), true);
  await assert.rejects(
    store.restoreQueued("p", async () => {
      throw Error("dispatching");
    }),
    /dispatching/,
  );
  assert.equal(store.canDetach("p"), true);
});

test("image conversion accounts for output size and releases reservations after rejection", async () => {
  const store = new DraftStore();
  const encoded = { size: MAX_IMAGE_BYTES };
  await store.paste("a", [encoded], attachment);
  await store.paste("b", [{ size: 20 }, { size: 20 }], () =>
    attachment(encoded),
  );
  assert.match(store.get("b").error, /16 MiB/);
  assert.equal(store.get("b").images.length, 0);
  await store.paste("c", [encoded], attachment);
  assert.equal(store.get("c").images.length, 1);
});

test("clipboard images with identical file metadata retain their distinct contents", () => {
  const files = [1, 2].map(
    (value) =>
      new File([Uint8Array.of(value)], "image.png", {
        type: "image/png",
        lastModified: 100,
      }),
  );
  const items = files.map((file) => ({
    kind: "file",
    type: file.type,
    getAsFile: () => file,
  }));
  assert.deepEqual(extractClipboardImages({ items, files }), files);
  assert.deepEqual(extractClipboardImages({ items: [], files }), files);
});

test("extractClipboardFiles classifies images, markdown/text files, and unsupported binaries", () => {
  const fPng = new File([png], "shot.png", { type: "" });
  const fMd = new File(["# Plan\n- Check"], "plan.md", { type: "" });
  const fTxt = new File(["notes"], "notes.txt", { type: "text/plain" });
  const fPdf = new File(["%PDF-1.7"], "spec.pdf", { type: "application/pdf" });
  const fSvg = new File(["<svg/>"], "icon.svg", { type: "image/svg+xml" });
  const extracted = extractClipboardFiles({
    items: [
      { kind: "file", type: "", getAsFile: () => fPng },
      { kind: "file", type: "", getAsFile: () => fMd },
      { kind: "file", type: "text/plain", getAsFile: () => fTxt },
      { kind: "file", type: "application/pdf", getAsFile: () => fPdf },
      { kind: "file", type: "image/svg+xml", getAsFile: () => fSvg },
    ],
    files: [fPng, fMd, fTxt, fPdf, fSvg],
  });
  assert.deepEqual(
    extracted.images.map((f) => f.name),
    ["shot.png"],
  );
  assert.deepEqual(
    extracted.textFiles.map((f) => f.name),
    ["plan.md", "notes.txt"],
  );
  assert.deepEqual(
    extracted.unsupported.map((f) => f.name),
    ["spec.pdf", "icon.svg"],
  );
});

test("prepareTextAttachment validates UTF-8 text files and rejects binary, empty, or oversized files", async () => {
  const md = new File(["\uFEFF# Notes\nBody line"], "özet-notları.md", {
    type: "text/markdown",
  });
  const prepared = await prepareTextAttachment(md);
  assert.equal(prepared.name, "özet-notları.md");
  assert.equal(prepared.text, "# Notes\nBody line");
  assert.equal(prepared.bytes, md.size);

  await assert.rejects(
    prepareTextAttachment(new File(["   \n\t"], "blank.md", { type: "" })),
    /128 KiB/,
  );
  await assert.rejects(
    prepareTextAttachment(
      new File([Uint8Array.of(0x61, 0x00, 0x62)], "bin.txt", { type: "" }),
    ),
    /128 KiB/,
  );
  await assert.rejects(
    prepareTextAttachment(
      new File([Uint8Array.of(0xff, 0xfe)], "bad-utf8.txt", { type: "" }),
    ),
    /128 KiB/,
  );
  await assert.rejects(
    prepareTextAttachment(
      new File(["x".repeat(MAX_TEXT_LENGTH + 1)], "huge.md", { type: "" }),
    ),
    /128 KiB/,
  );
  assert.equal(formatFileSize(512), "512 B");
  assert.equal(formatFileSize(2458), "2.4 KB");
  assert.equal(formatFileSize(15360), "15 KB");
});

test("isClipboardFileNameList ignores Finder filename text without suppressing real pasted prose", () => {
  const md = new File(["# Plan"], "plan.md", { type: "text/markdown" });
  const txt = new File(["hi"], "notes.txt", { type: "text/plain" });
  assert.equal(isClipboardFileNameList("plan.md", [md]), true);
  assert.equal(isClipboardFileNameList("plan.md\nnotes.txt\n", [md, txt]), true);
  assert.equal(isClipboardFileNameList("Please inspect this", [md]), false);
  assert.equal(isClipboardFileNameList("plan.md\nextra note", [md]), false);
});

test("text files attach as draft chips, keep plain Enter on steer, enforce combined size, and survive encrypted recovery", async () => {
  const store = new DraftStore();
  const md = new File(["# Spec\n- Item A"], "spec.md", {
    type: "text/markdown",
  });
  await store.pasteFiles(
    "p",
    { textFiles: [md] },
    { image: async (f) => attachment(f), text: prepareTextAttachment },
  );
  const draft = store.get("p");
  assert.equal(hasAttachments(draft), true);
  assert.equal(hasBinaryAttachments(draft), false);
  assert.equal(compactBehavior(false, hasBinaryAttachments(draft)), "steer");
  assert.equal(compactBehavior(true, hasBinaryAttachments(draft)), "queue");
  assert.equal(store.canDetach("p"), false);
  assert.equal(draft.textFiles?.length, 1);

  // Encrypted recovery vault preserves textFiles across seal/unseal.
  const keys = await derive("test-passphrase");
  const backup = {
    revision: "rev-1",
    history: [],
    templates: [],
    tasks: new Map(),
    drafts: store.snapshot(),
  };
  const restored = await unseal(await seal(backup, "scope", keys), "scope", keys);
  assert.deepEqual(restored.drafts[0][1].textFiles, draft.textFiles);

  // Delivery composes prompt + attached text file inline.
  store.setText("p", "Review this");
  assert.equal(
    composeDraftText("Review this", draft.textFiles),
    "Review this\n\nAttached file · spec.md\n# Spec\n- Item A",
  );
  const calls = [];
  const connect = (host) => ({
    agents: {
      ref: (id) => ({
        send: (text, options) => calls.push([host, id, text, options]),
      }),
    },
  });
  await store.send("p", "steer", (submitted, attempt) =>
    deliver(connect, target, submitted, attempt),
  );
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0][2],
    "Review this\n\nAttached file · spec.md\n# Spec\n- Item A",
  );
  assert.equal(calls[0][3].activeTurnBehavior, "steer");
  assert.deepEqual(calls[0][3].images, []);
  assert.equal(store.canDetach("p"), true);

  // Combined length limit applies across multiple text files and typed text.
  const bigMd = new File(["a".repeat(80_000)], "part1.md", { type: "" });
  const bigMd2 = new File(["b".repeat(60_000)], "part2.md", { type: "" });
  await store.pasteFiles(
    "p",
    { textFiles: [bigMd] },
    { image: async (f) => attachment(f), text: prepareTextAttachment },
  );
  await store.pasteFiles(
    "p",
    { textFiles: [bigMd2] },
    { image: async (f) => attachment(f), text: prepareTextAttachment },
  );
  assert.match(store.get("p").error ?? "", /128 Ki characters/);
  assert.equal(store.get("p").textFiles?.length, 1);
  assert.throws(() => store.setText("p", "c".repeat(60_000)), /128 Ki characters/);
  store.removeTextFile("p", 0);
  assert.equal(store.canDetach("p"), true);
});

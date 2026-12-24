import assert from "node:assert/strict";
import test from "node:test";
import {
  BOARD_WINDOW_TITLE,
  observeBoardTitle,
} from "../client/window-title.ts";

function fakeElement(initialVisible) {
  let visible = initialVisible;
  let connected = true;
  return {
    get isConnected() {
      return connected;
    },
    setVisible(next) {
      visible = next;
    },
    setConnected(next) {
      connected = next;
    },
    getClientRects() {
      return visible ? [{ width: 800, height: 600 }] : [];
    },
    getBoundingClientRect() {
      return visible
        ? { width: 800, height: 600 }
        : { width: 0, height: 0 };
    },
  };
}

function fakeObservers() {
  const callbacks = new Set();
  const disconnected = [];
  class FakeObserver {
    constructor(cb) {
      this.cb = cb;
      this.active = false;
    }
    observe() {
      this.active = true;
      callbacks.add(this.cb);
    }
    disconnect() {
      if (this.active) {
        this.active = false;
        callbacks.delete(this.cb);
        disconnected.push(this);
      }
    }
  }
  return {
    Observer: FakeObserver,
    notify() {
      for (const cb of [...callbacks]) cb();
    },
    activeCount() {
      return callbacks.size;
    },
    disconnectedCount() {
      return disconnected.length;
    },
  };
}

test("observeBoardTitle sets document.title on mount and when uncovered without stomping while hidden", () => {
  const el = fakeElement(true);
  const doc = { title: "Previous chat title" };
  const resize = fakeObservers();
  const intersection = fakeObservers();

  const stop = observeBoardTitle(el, doc, {
    ResizeObserver: resize.Observer,
    IntersectionObserver: intersection.Observer,
  });
  assert.equal(doc.title, BOARD_WINDOW_TITLE);

  // Covering the board must not overwrite the next route's title.
  el.setVisible(false);
  resize.notify();
  intersection.notify();
  doc.title = "Another workspace chat";
  resize.notify();
  intersection.notify();
  assert.equal(doc.title, "Another workspace chat");

  // Uncovering the still-mounted board restores the board window title.
  el.setVisible(true);
  intersection.notify();
  assert.equal(doc.title, BOARD_WINDOW_TITLE);

  stop();
  assert.equal(resize.activeCount(), 0);
  assert.equal(intersection.activeCount(), 0);
  assert.equal(resize.disconnectedCount(), 1);
  assert.equal(intersection.disconnectedCount(), 1);
});

test("observeBoardTitle waits until a hidden-at-mount board becomes visible", () => {
  const el = fakeElement(false);
  const doc = { title: "Active chat" };
  const resize = fakeObservers();

  const stop = observeBoardTitle(el, doc, {
    ResizeObserver: resize.Observer,
    IntersectionObserver: undefined,
  });
  assert.equal(doc.title, "Active chat");

  el.setVisible(true);
  resize.notify();
  assert.equal(doc.title, BOARD_WINDOW_TITLE);

  // Detached elements never update the title.
  el.setConnected(false);
  resize.notify();
  doc.title = "Next chat";
  resize.notify();
  assert.equal(doc.title, "Next chat");

  stop();
  assert.equal(resize.activeCount(), 0);
});

test("observeBoardTitle is a safe no-op without element or document", () => {
  const stopMissingEl = observeBoardTitle(null, { title: "Keep" });
  const stopMissingDoc = observeBoardTitle(fakeElement(true), null);
  assert.doesNotThrow(() => {
    stopMissingEl();
    stopMissingDoc();
  });
});

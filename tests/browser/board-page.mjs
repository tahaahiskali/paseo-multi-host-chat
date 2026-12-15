import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright-core";

// Keep the React Native alias and React itself in the same source tree.
export async function buildBoardScript(
  root = fileURLToPath(new URL("../../", import.meta.url)),
) {
  const sdk = resolve(root, "tests/browser/sdk.jsx");
  const built = await build({
    absWorkingDir: root,
    entryPoints: [resolve(root, "tests/browser/view.jsx")],
    bundle: true,
    write: false,
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    alias: {
      "react-native": "react-native-web",
      "@getpaseo/plugin/client/ui": sdk,
      "@getpaseo/plugin/client": sdk,
      "@getpaseo/plugin": sdk,
    },
  });
  return built.outputFiles[0].contents;
}

export async function withBoardPage(run, root) {
  const script = await buildBoardScript(root);
  const server = createServer((req, res) => {
    if (req.url === "/app.js") {
      res.writeHead(200, { "Content-Type": "text/javascript" });
      res.end(script);
    } else {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(
        '<!doctype html><meta charset="utf-8"><style>html,body,#root{display:flex;flex-direction:column;flex:1;height:100%;margin:0}</style><div id="root"></div><script src="/app.js"></script>',
      );
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH || undefined,
      headless: true,
    });
    const page = await browser.newPage({
      viewport: { width: 1600, height: 1000 },
    });
    const url = "http://127.0.0.1:" + server.address().port;
    await run(page, url);
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

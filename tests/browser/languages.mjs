import assert from "node:assert/strict";
import { withBoardPage } from "./board-page.mjs";
await withBoardPage(async (page, url) => {
  page.setDefaultTimeout(5500);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const click = (name) => button(name).click();
  await page.addInitScript(() => {
    window.fixtureLocale = "tr-TR";
  });
  await page.goto(url);
  await click("Demoyu dene");
  await click("Örnek yanıtları karşılaştır");
  await click("Kapat");
  await click("Sohbet ekle");
  await page
    .getByRole("checkbox", { name: "Seç Session 0", exact: true })
    .click();
  await click("Lab · 0");
  await page
    .getByRole("checkbox", { name: "Seç Session 0", exact: true })
    .click();
  await page.evaluate(() => {
    window.fixture.activeTurnStartedAt = new Date(
      Date.now() - 65_000,
    ).toISOString();
    window.fixture.setAgentStatus("lab", "chat-0", "idle");
    window.fixture.setAgentActivity(
      "lab",
      "chat-0",
      new Date(Date.now() - 5 * 60_000).toISOString(),
    );
  });
  await click("Sohbetleri ekle (2)");
  // Verify localized attention notice, elapsed/last-activity units, and thrown save errors in Turkish.
  await page.getByText(/^1 dk \d+ sn$/).waitFor();
  await page.getByText("5 dk", { exact: true }).waitFor();
  await click("Pano ayarları");
  await click("Hataları ve onayları bildir");
  await page.evaluate(() => window.fixture.flag("lab", "chat-0", "permission"));
  await page
    .getByText("1 sohbet onay veya hata incelemesi bekliyor", { exact: true })
    .waitFor();
  assert.equal(await page.getByText(/chat needs/).count(), 0);
  await page.evaluate(() => {
    window.fixture.throwSave = "disk full";
  });
  await click("Tam");
  await page
    .getByText("Düzen kaydedilemedi: disk full", { exact: true })
    .waitFor();
  await page.evaluate(() => {
    window.fixture.throwSave = null;
  });
  const field = page.locator("textarea").first();
  await field.fill("Add chat");
  await click("Pano ayarları");
  await click("简体中文");
  await click("关闭");
  // Switching language updates visible localized banners and duration units without losing drafts.
  await page
    .getByText("1 个对话需要批准或错误检查", { exact: true })
    .waitFor();
  await page
    .getByText("无法保存布局：disk full", { exact: true })
    .waitFor();
  await page.getByText("5分钟", { exact: true }).waitFor();
  await page.getByText(/^1分\d+秒$/).waitFor();
  await page.evaluate(() => window.fixture.flag("lab", "chat-0", null));
  await click("紧凑");
  assert.equal(await field.inputValue(), "Add chat");
  await click("看板任务");
  await click("选择 Session 0 · Studio");
  await click("选择 Session 0 · Lab");
  await click("工作流");
  const instruction = page.getByRole("textbox", {
    name: "指令 1",
    exact: true,
  });
  assert.match(await instruction.inputValue(), /实现方案/);
  await instruction.fill("Add chat");
  await click("可视化");
  await page
    .getByRole("dialog")
    .getByText("Add chat", { exact: true })
    .waitFor();
  await click("列表");
  assert.equal(await instruction.inputValue(), "Add chat");
  await click("返回任务");
  // The exported file follows the interface language, not only its button.
  await page.evaluate(() => {
    window.fixture.replies["studio/chat-0"] = ["Common. Unique A."];
    window.fixture.replies["lab/chat-0"] = ["Common. Unique B."];
  });
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "对比", exact: true })
    .click();
  // Read the blob in the page. A sandboxed browser may hide its downloads.
  await page.evaluate(() => {
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      URL.createObjectURL = create;
      window.exported = blob.text();
      return create(blob);
    };
  });
  await click("导出 Markdown");
  const exported = await page.evaluate(() => window.exported);
  assert.match(exported, /^# 回复对比\n/);
  assert.match(exported, /Unique A/);
  await click("返回任务");
  await click("发送到所选对话 (2)");
  await page.getByRole("textbox", { name: "共享消息" }).fill("Try demo");
  await click("审核消息");
  await page.getByText("Try demo", { exact: true }).waitFor();
  await page.getByText(/2 位收件人/).waitFor();
  await button("确认发送").waitFor();
  assert.equal(await page.evaluate(() => window.fixture.calls.length), 0);
  await click("放弃");
  await click("确认放弃");
  await click("看板设置");
  await click("English");
  await click("Close");
  assert.equal(await field.inputValue(), "Add chat");
  await page.reload();
  await button("Board settings").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url + "?narrow");
  await click("Board settings");
  await click("Türkçe");
  await click("Kapat");
  await button("Sonraki").waitFor();
  assert.deepEqual(errors, []);
  console.log("Language switching, draft and message preservation passed.");
});

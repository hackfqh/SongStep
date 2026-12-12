import { expect, open, test } from "nsh/test";

test("opens a real macOS window and exercises playback", async () => {
  const app = await open("../App.tsx", { width: 1280, height: 980 });
  await app.screenshot(".nsh/screenshots/empty.png");
  await app.dropFiles("id:workspace", ["__RAP_TEST_AUDIO_URL__"]);
  await app.waitFor("text:练习设置", { timeout: 20000 });
  await app.drag("id:loop-ruler", { x: 260, y: 0 });
  await app.wait(150);
  expect(Number(app.value("id:loop-start"))).toBeGreaterThan(0);
  expect(Number(app.value("id:loop-end"))).toBeLessThan(12);
  await app.screenshot(".nsh/screenshots/practice.png");
  await app.press("播放前预备一小节");
  await app.press("播放");
  await app.waitFor("text:暂停", { timeout: 10000 });
  await app.wait(700);
  await app.screenshot(".nsh/screenshots/playing.png");
  await app.press("暂停");
  expect(app.texts()).toContain("播放");
  await app.keyboard.press("space");
  await app.keyboard.press("space");
  await app.wait(250);
  expect(app.texts()).toContain("播放");
  for (const label of ["小模型", "主模型", "快速分析"]) {
    await app.press("节奏分析设置");
    await app.press(label);
    await app.press("应用并重新分析");
    await app.waitUntil(() => app.texts().some(t => t.startsWith(`${label}已应用`)), { timeout: 60000 });
    await app.screenshot(`.nsh/screenshots/engine-${label}.png`);
  }
}, 240000);

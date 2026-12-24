// Run by scripts/generate_icons.mts on Electron: draws the macOS disk image's window background
// with Chromium, at 1x and 2x, and writes background.png and background@2x.png to the folder
// given. electron-builder joins the two into one image, so the window is sharp on any display.
import { app, BrowserWindow } from 'electron';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { capture } from './capture.mjs';

const [outDir] = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));

// The window (dmg.window in electron-builder.yml) and where its two icons sit (dmg.contents):
// keep the three in step.
const WIDTH = 540;
const HEIGHT = 380;
const APP_X = 150;
const APPLICATIONS_X = 390;
const ICONS_Y = 180;

// Flat, like the app icon: one neutral, and an arrow from DevBrain to Applications in the
// logomark's light neutral (neutral-200). The surface is neutral-500, the middle of the scale,
// because Finder draws the icons' names itself, black in light mode and white in dark, and both
// read on it (4.6:1 and 4.7:1); the app's own surfaces, at either end, would lose one of them.
const SURFACE = '#737373';
const ARROW = '#e5e5e5';
const arrowStart = APP_X + 78;
const arrowEnd = APPLICATIONS_X - 78;
const background = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="100%" height="100%">
  <rect width="${WIDTH}" height="${HEIGHT}" fill="${SURFACE}"/>
  <g fill="none" stroke="${ARROW}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
    <path d="M${arrowStart} ${ICONS_Y}H${arrowEnd}"/>
    <path d="M${arrowEnd - 12} ${ICONS_Y - 12}l12 12l-12 12"/>
  </g>
</svg>`;

const page = (
  scale,
) => `<!doctype html><html style="overflow:hidden"><body style="margin:0;overflow:hidden;background:${SURFACE}">
  <div style="width:${WIDTH * scale}px;height:${HEIGHT * scale}px">${background}</div></body></html>`;

app.disableHardwareAcceleration();
// each window is closed once drawn: that is not the end
app.on('window-all-closed', () => {});
app
  .whenReady()
  .then(async () => {
    for (const [name, scale] of [
      ['background.png', 1],
      ['background@2x.png', 2],
    ]) {
      const size = { width: WIDTH * scale, height: HEIGHT * scale };
      const win = new BrowserWindow({
        show: false,
        ...size,
        useContentSize: true,
        frame: false,
        webPreferences: { offscreen: true },
      });
      await win.loadURL(`data:text/html;base64,${Buffer.from(page(scale)).toString('base64')}`);
      writeFileSync(path.join(outDir, name), await capture(win, size));
      win.destroy();
    }
    app.quit();
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });

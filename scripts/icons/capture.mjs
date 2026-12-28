// A window's pixels as a PNG of `size`, for the drawing scripts. capturePage, then Chromium's own
// screenshot command where that fails: a container without a GPU process gives UnknownVizError.
export async function capture(win, size, { transparent = false } = {}) {
  try {
    const captured = await win.webContents.capturePage();
    const image =
      captured.getSize().width === size.width
        ? captured
        : captured.resize({ ...size, quality: 'best' });
    return image.toPNG();
  } catch {
    const { debugger: devtools } = win.webContents;
    devtools.attach();
    if (transparent) {
      await devtools.sendCommand('Emulation.setDefaultBackgroundColorOverride', {
        color: { r: 0, g: 0, b: 0, a: 0 },
      });
    }
    const { data } = await devtools.sendCommand('Page.captureScreenshot', {
      format: 'png',
      clip: { x: 0, y: 0, ...size, scale: 1 },
    });
    return Buffer.from(data, 'base64');
  }
}

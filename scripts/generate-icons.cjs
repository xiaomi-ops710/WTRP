/**
 * Generates build/icon.png (512x512) and multi-size Windows build/icon.ico
 * (16, 24, 32, 48, 64, 128, 256 px PNG-in-ICO) from src/assets/logo.svg
 * using the bundled Electron Chromium renderer with zero extra dependencies.
 */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SVG_PATH = path.join(ROOT, 'src', 'assets', 'logo.svg');
const BUILD_DIR = path.join(ROOT, 'build');
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
const ALL_SIZES = [...ICO_SIZES, 512];

function buildIcoBuffer(entries) {
  const headerSize = 6;
  const dirEntrySize = 16;
  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: 1 = icon
  header.writeUInt16LE(entries.length, 4);

  const dirBuffers = [];
  const dataBuffers = [];
  let offset = headerSize + dirEntrySize * entries.length;

  for (const { size, png } of entries) {
    const dir = Buffer.alloc(dirEntrySize);
    dir.writeUInt8(size >= 256 ? 0 : size, 0); // width (0 = 256)
    dir.writeUInt8(size >= 256 ? 0 : size, 1); // height (0 = 256)
    dir.writeUInt8(0, 2); // color palette count
    dir.writeUInt8(0, 3); // reserved
    dir.writeUInt16LE(1, 4); // planes
    dir.writeUInt16LE(32, 6); // bits per pixel
    dir.writeUInt32LE(png.length, 8); // bytes in resource
    dir.writeUInt32LE(offset, 12); // image offset
    dirBuffers.push(dir);
    dataBuffers.push(png);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirBuffers, ...dataBuffers]);
}

function verifyIco(buf, expectedSizes) {
  if (buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) {
    throw new Error('Invalid ICO header signature');
  }
  const count = buf.readUInt16LE(4);
  if (count !== expectedSizes.length) {
    throw new Error(`Expected ${expectedSizes.length} ICO entries, got ${count}`);
  }
  const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  for (let i = 0; i < count; i++) {
    const base = 6 + i * 16;
    const w = buf.readUInt8(base) || 256;
    const h = buf.readUInt8(base + 1) || 256;
    const len = buf.readUInt32LE(base + 8);
    const off = buf.readUInt32LE(base + 12);
    if (w !== expectedSizes[i] || h !== expectedSizes[i]) {
      throw new Error(`Entry ${i} dimension mismatch: ${w}x${h} !== ${expectedSizes[i]}`);
    }
    const sig = buf.subarray(off, off + 8);
    if (!sig.equals(PNG_SIG)) {
      throw new Error(`Entry ${i} (${w}px) missing PNG signature`);
    }
    if (off + len > buf.length) {
      throw new Error(`Entry ${i} (${w}px) truncated`);
    }
  }
}

app.whenReady().then(async () => {
  try {
    const svgText = fs.readFileSync(SVG_PATH, 'utf8');
    const svgDataUrl = `data:image/svg+xml;base64,${Buffer.from(svgText, 'utf8').toString('base64')}`;

    const win = new BrowserWindow({
      width: 512,
      height: 512,
      show: false,
      transparent: true,
      backgroundColor: '#00000000',
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        offscreen: true,
      },
    });

    await win.loadURL('data:text/html,<!doctype html><html><body style="margin:0;background:transparent"></body></html>');

    const rendered = await win.webContents.executeJavaScript(`
      (async () => {
        const sizes = ${JSON.stringify(ALL_SIZES)};
        const img = new Image();
        img.src = ${JSON.stringify(svgDataUrl)};
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = reject;
        });
        const out = {};
        for (const s of sizes) {
          const canvas = document.createElement('canvas');
          canvas.width = s;
          canvas.height = s;
          const ctx = canvas.getContext('2d');
          ctx.clearRect(0, 0, s, s);
          ctx.drawImage(img, 0, 0, s, s);
          out[s] = canvas.toDataURL('image/png').split(',')[1];
        }
        return out;
      })()
    `);

    win.destroy();
    fs.mkdirSync(BUILD_DIR, { recursive: true });

    const png512 = Buffer.from(rendered[512], 'base64');
    const iconPngPath = path.join(BUILD_DIR, 'icon.png');
    fs.writeFileSync(iconPngPath, png512);

    const icoEntries = ICO_SIZES.map((size) => ({
      size,
      png: Buffer.from(rendered[size], 'base64'),
    }));
    const icoBuf = buildIcoBuffer(icoEntries);
    verifyIco(icoBuf, ICO_SIZES);

    const iconIcoPath = path.join(BUILD_DIR, 'icon.ico');
    fs.writeFileSync(iconIcoPath, icoBuf);

    console.log(`Generated ${iconPngPath} (${png512.length} bytes)`);
    console.log(`Generated ${iconIcoPath} (${icoBuf.length} bytes, sizes: ${ICO_SIZES.join(',')})`);
    app.quit();
  } catch (err) {
    console.error('Icon generation failed:', err);
    app.exit(1);
  }
});

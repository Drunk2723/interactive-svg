import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import test, { after, before } from 'node:test';
import { waitFor } from './harness.mjs';

const ROOT = new URL('../../', import.meta.url);
const ROOT_DIR = fileURLToPath(ROOT);
const CLIENT = readFileSync(new URL('plugins/dsh-interactive-svg-preview/client.js', ROOT), 'utf8');
const HARNESS = readFileSync(new URL('verification/tests/harness.mjs', ROOT), 'utf8');
const MINIMAL = readFileSync(new URL('verification/fixtures/minimal-click.svg', ROOT));
const MODERN = readFileSync(new URL('verification/fixtures/modern-content.svg', ROOT));
const BROKEN = readFileSync(new URL('verification/fixtures/broken.svg', ROOT));
const TRUNCATED = readFileSync(new URL('verification/fixtures/repairable-truncated.svg', ROOT));
const DIRTY = readFileSync(new URL('verification/fixtures/repairable-dirty.svg', ROOT));
const PERMISSIONS = readFileSync(new URL('verification/fixtures/permissions-storage.svg', ROOT));
const ALERT = {
  notBytes: '当前文件不是可读取的 SVG 字节内容。',
  url: '无法创建交互式 SVG 的文档地址。',
  empty: 'SVG 文件内容为空。',
  notSvg: '当前文件不是可识别的 SVG 文档。',
  gzipInvalid: '无法解压 SVGZ 文件：压缩数据无效。',
  repairFailed: 'SVG 文档已损坏，自动修复失败，无法显示。',
  rendererUnavailable: '当前宿主未提供 SVG 自加载能力，无法读取该内容。',
  rendererFailed: '无法读取当前 SVG 内容。',
};

async function loadPlaywright() {
  try {
    return await import('playwright');
  } catch (firstError) {
    const candidates = [
      process.env.PLAYWRIGHT_MODULE,
      process.env.DSH_PROFILE_DIR && path.join(process.env.DSH_PROFILE_DIR, 'node_modules/playwright/index.mjs'),
      path.join(homedir(), '.dsh/profiles/desktop/node_modules/playwright/index.mjs'),
    ].filter(Boolean);
    for (const candidate of candidates) {
      const file = candidate.endsWith('.mjs') || candidate.endsWith('.js')
        ? candidate
        : path.join(candidate, 'index.mjs');
      if (!existsSync(file)) continue;
      try {
        return await import(pathToFileURL(file).href);
      } catch {
        // Try the next known installation.
      }
    }
    throw new Error(
      'Playwright is required for browser tests. Install it in the repository (npm install --no-save playwright), '
      + 'or set PLAYWRIGHT_MODULE to an installed playwright/index.mjs. '
      + `Original error: ${firstError.message}`,
    );
  }
}

async function launchBrowser(playwright) {
  if (process.env.PLAYWRIGHT_CDP_URL) {
    return playwright.chromium.connectOverCDP(process.env.PLAYWRIGHT_CDP_URL);
  }
  const errors = [];
  try {
    return await playwright.chromium.launch({ headless: true });
  } catch (error) {
    errors.push(error.message.split('\n')[0]);
  }
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const executablePath of candidates) {
    if (!existsSync(executablePath)) continue;
    try {
      return await playwright.chromium.launch({ headless: true, executablePath });
    } catch (error) {
      errors.push(error.message.split('\n')[0]);
    }
  }
  throw new Error(`Unable to launch Chromium for browser tests: ${errors.join(' | ')}`);
}

let browser;
let baseURL;
let server;

before(async () => {
  const assets = new Map([
    ['/', ['text/html; charset=utf-8', '<!doctype html><html><head><meta charset="utf-8"><title>SVG preview harness</title><style>html,body,#svg-test-root{margin:0;height:100%;width:100%;overflow:hidden}</style></head><body></body></html>']],
    ['/client.js', ['text/javascript; charset=utf-8', CLIENT]],
    ['/harness.mjs', ['text/javascript; charset=utf-8', HARNESS]],
  ]);
  server = createServer((request, response) => {
    const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
    const asset = assets.get(pathname);
    if (!asset) {
      response.writeHead(404).end('not found');
      return;
    }
    response.writeHead(200, { 'content-type': asset[0], 'cache-control': 'no-store' }).end(asset[1]);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  baseURL = `http://127.0.0.1:${address.port}`;
  const playwright = await loadPlaywright();
  browser = await launchBrowser(playwright);
});

after(async () => {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
});

function wireContent(content) {
  if (content && content.kind === 'bytes' && ArrayBuffer.isView(content.data)) {
    const view = new Uint8Array(content.data.buffer, content.data.byteOffset, content.data.byteLength);
    return { mode: 'bytes', base64: Buffer.from(view).toString('base64') };
  }
  if (content && content.kind === 'bytes' && content.data instanceof ArrayBuffer) {
    return { mode: 'bytes', base64: Buffer.from(content.data).toString('base64') };
  }
  if (content && content.kind === 'text') return { mode: 'text', text: content.text };
  if (content === undefined) return { mode: 'undefined' };
  return { mode: 'raw', value: content };
}

function wireOptions(options) {
  if (!options.renderer) return options;
  const responses = {};
  for (const [revision, response] of Object.entries(options.renderer.responses)) {
    responses[revision] = response.error !== undefined
      ? { error: response.error, userMessage: response.userMessage }
      : { version: response.version, content: wireContent(response.content) };
  }
  return { ...options, renderer: { ...options.renderer, responses } };
}

async function openApp(t) {
  const page = await browser.newPage({ viewport: { width: 900, height: 720 } });
  t.after(() => page.close());
  await page.addInitScript(() => {
    const events = { created: [], revoked: [] };
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = function createTracked(blob) {
      const url = create(blob);
      events.created.push({ url, type: blob.type, size: blob.size });
      return url;
    };
    URL.revokeObjectURL = function revokeTracked(url) {
      events.revoked.push(url);
      return revoke(url);
    };
    Object.defineProperty(window, '__blobEvents', { value: events });
  });
  await page.goto(`${baseURL}/`);
  await page.evaluate(async () => {
    const { createReactShim } = await import('/harness.mjs');
    const definitions = [];
    window.__ModuleLoader__ = {
      load(definition) {
        definitions.push(definition);
      },
    };
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/client.js';
      script.onload = resolve;
      script.onerror = () => reject(new Error('failed to load client.js'));
      document.head.append(script);
    });
    const shim = createReactShim();
    const definition = definitions[0];
    const plugin = definition.factory((name) => {
      if (name === 'react') return shim.React;
      throw new Error(`unexpected require: ${name}`);
    });
    const app = { shim, definition, plugin, previews: [], preview: undefined, bodies: [], body: undefined, slots: [] };
    const ctx = {
      effect(effect) {
        return effect();
      },
      documentPreviews: {
        register(preview) {
          app.previews.push(preview);
          if (app.preview === undefined) app.preview = preview;
          return () => {};
        },
      },
      slots: {
        inject(name, callback) {
          app.slotName = name;
          return callback();
        },
        register(options, body) {
          app.slots.push({ options, body });
          if (app.body === undefined) {
            app.body = body;
            app.slot = options;
          }
          return () => {};
        },
      },
    };
    plugin.apply(ctx);
    window.__app = app;
  });
  return page;
}

async function mount(page, content, options = {}) {
  const wire = wireContent(content);
  const opts = wireOptions(options);
  await page.evaluate(({ payload, settings }) => {
    function decodeBytes(base64) {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
      return bytes;
    }
    function decodeValue(entry) {
      if (entry.mode === 'bytes') return { kind: 'bytes', data: decodeBytes(entry.base64) };
      if (entry.mode === 'text') return { kind: 'text', text: entry.text };
      return entry.value;
    }
    let props;
    if (settings.renderer) {
      const events = window.__rendererEvents = { loaded: [], failed: 0, reload: 0, calls: [] };
      const spec = settings.renderer;
      const request = {
        kind: 'renderer',
        revision: spec.revision,
        loaded: (version) => events.loaded.push(version),
        failed: () => { events.failed += 1; },
        reload: () => { events.reload += 1; },
      };
      const loadSvg = async (input) => {
        events.calls.push(input.revision);
        const response = spec.responses[input.revision];
        if (spec.delay) await new Promise((resolve) => setTimeout(resolve, spec.delay));
        if (!response) throw Object.assign(new Error('missing mocked response'), { userMessage: '无法读取当前 SVG 内容。' });
        if (response.error !== undefined) throw Object.assign(new Error(response.error), { userMessage: response.userMessage });
        return { content: decodeValue(response.content), version: response.version };
      };
      props = { content: request, loadSvg };
      if (spec.noLoader) delete props.loadSvg;
    } else {
      props = { content: decodeValue(payload) };
      if (payload.mode === 'undefined') props = { content: undefined };
    }
    if (settings.resourceAddress !== undefined) props.resourceAddress = settings.resourceAddress;
    window.__currentProps = props;
    window.__app.shim.mount(window.__app.body, props);
  }, { payload: wire, settings: opts });
}

async function replaceContent(page, content) {
  const wire = wireContent(content);
  await page.evaluate((payload) => {
    const binary = atob(payload.base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    window.__currentProps = { ...window.__currentProps, content: { kind: 'bytes', data: bytes } };
    window.__app.shim.update(window.__currentProps);
  }, wire);
}

async function updateRendererRevision(page, revision) {
  await page.evaluate((nextRevision) => {
    const props = window.__currentProps;
    window.__currentProps = { ...props, content: { ...props.content, revision: nextRevision } };
    window.__app.shim.update(window.__currentProps);
  }, revision);
}

async function blobEvents(page) {
  return page.evaluate(() => ({
    created: window.__blobEvents.created.map((entry) => ({ ...entry })),
    revoked: [...window.__blobEvents.revoked],
  }));
}

async function blobBytes(page, url) {
  const bytes = await page.evaluate(async (target) => {
    const response = await fetch(target);
    return Array.from(new Uint8Array(await response.arrayBuffer()));
  }, url);
  return Uint8Array.from(bytes);
}

async function blobText(page, url) {
  return new TextDecoder().decode(await blobBytes(page, url));
}

async function alertText(page) {
  return page.evaluate(() => document.querySelector('p[role="alert"]')?.textContent);
}

async function waitForBlobFrame(page, selector, predicate, argument) {
  await page.waitForSelector('iframe[data-interactive-svg-preview="true"]');
  return waitFor(async () => {
    // Find/open/find-close can replace the iframe while the previous browsing
    // context is still being torn down. Only the frame matching the currently
    // attached iframe's src is the live preview.
    const activeSrc = await page.evaluate(() => (
      document.querySelector('iframe[data-interactive-svg-preview="true"]')?.getAttribute('src')
    ));
    if (!activeSrc || !activeSrc.startsWith('blob:')) return undefined;
    const frames = page.frames().filter((candidate) => (
      candidate !== page.mainFrame() && candidate.url() === activeSrc
    ));
    for (const frame of frames) {
      if (selector !== undefined) {
        try {
          await frame.locator(selector).first().waitFor({ timeout: 250 });
        } catch {
          continue;
        }
      }
      if (predicate !== undefined) {
        try {
          if (!(await frame.evaluate(predicate, argument))) continue;
        } catch {
          continue;
        }
      }
      return frame;
    }
    return undefined;
  }, { timeout: 9000, interval: 35 });
}

async function downloadWith(page, selector) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator(selector).click(),
  ]);
  const saved = await download.path();
  return {
    download,
    filename: download.suggestedFilename(),
    bytes: saved ? new Uint8Array(readFileSync(saved)) : undefined,
  };
}

test('primary bytes contract stays unchanged and a separate renderer provider is registered', async (t) => {
  const page = await openApp(t);
  const info = await page.evaluate(() => ({
    inject: [...window.__app.plugin.inject],
    previews: window.__app.previews.map((preview) => ({
      id: preview.id,
      extensions: [...preview.extensions],
      binaryExtensions: [...preview.binaryExtensions],
      priority: preview.priority,
      title: preview.title(),
      loading: preview.loading,
      wrap: preview.wrap,
    })),
    slots: window.__app.slots.map((slot) => ({
      name: slot.options.name,
      key: slot.options.key,
      hasLoader: typeof slot.options.inject === 'function' && typeof slot.options.inject().loadSvg === 'function',
      hasBody: typeof slot.body === 'function',
    })),
  }));
  assert.deepEqual(info.inject, ['slots', 'documentPreviews']);
  assert.deepEqual(info.previews, [
    {
      id: 'dsh-interactive-svg-preview/svg',
      extensions: ['svg', 'svgz', 'svg.gz'],
      binaryExtensions: ['svgz', 'svg.gz'],
      priority: 'extension',
      title: '交互式 SVG',
      loading: 'bytes-complete',
      wrap: false,
    },
    {
      id: 'dsh-interactive-svg-preview/svg-renderer',
      extensions: ['svg', 'svgz', 'svg.gz'],
      binaryExtensions: ['svgz', 'svg.gz'],
      priority: 'builtin',
      title: '交互式 SVG（自加载）',
      loading: 'renderer',
      wrap: false,
    },
  ]);
  assert.deepEqual(info.slots, [
    { name: 'sidebar.right.tab.document', key: 'dsh-interactive-svg-preview/svg', hasLoader: true, hasBody: true },
    { name: 'sidebar.right.tab.document', key: 'dsh-interactive-svg-preview/svg-renderer', hasLoader: true, hasBody: true },
  ]);
});

test('legacy SVG bytes render, interact, stay isolated and release their URL', async (t) => {
  const page = await openApp(t);
  await mount(page, { kind: 'bytes', data: new Uint8Array(MINIMAL) }, {
    resourceAddress: 'dsh-resource://file/session/s1/minimal-click.svg',
  });
  const frame = await waitForBlobFrame(page, '#toggle');
  const before = await blobEvents(page);
  assert.equal(before.created.length, 1);
  assert.equal(before.created[0].type, 'image/svg+xml');
  assert.equal(before.created[0].size, MINIMAL.byteLength);
  assert.deepEqual(await blobBytes(page, before.created[0].url), new Uint8Array(MINIMAL));
  assert.equal(await page.locator('[data-svg-repaired="true"]').count(), 0);

  const iframe = await page.locator('iframe').evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      name: element.getAttribute('name'),
      sandbox: element.getAttribute('sandbox'),
      title: element.getAttribute('title'),
      marker: element.getAttribute('data-interactive-svg-preview'),
      src: element.getAttribute('src'),
      visible: rect.width > 0 && rect.height > 0,
    };
  });
  assert.deepEqual(iframe, {
    name: 'dsh-sidebar-interactive-svg',
    sandbox: 'allow-scripts',
    title: '交互式 SVG 预览',
    marker: 'true',
    src: before.created[0].url,
    visible: true,
  });

  const state = await frame.evaluate(() => ({
    contentType: document.contentType,
    root: document.documentElement.localName,
    clicked: document.documentElement.getAttribute('data-clicked'),
    label: document.getElementById('label').textContent,
    origin: window.origin,
    parentAccess: (() => {
      try {
        void parent.document.title;
        return 'allowed';
      } catch (error) {
        return error.name;
      }
    })(),
  }));
  assert.equal(state.contentType, 'image/svg+xml');
  assert.equal(state.root, 'svg');
  assert.equal(state.clicked, 'false');
  assert.equal(state.label, '点我');
  assert.equal(state.origin, 'null');
  assert.equal(state.parentAccess, 'SecurityError');

  await frame.locator('#toggle').click();
  await frame.locator('#label').filter({ hasText: '已点击' }).waitFor();
  await frame.locator('#toggle').focus();
  await frame.locator('#toggle').press('Enter');
  await frame.locator('#label').filter({ hasText: '点我' }).waitFor();
  await frame.locator('#toggle').press('Space');
  await frame.locator('#label').filter({ hasText: '已点击' }).waitFor();
  assert.equal(await frame.evaluate(() => document.documentElement.getAttribute('data-clicked')), 'true');

  await page.evaluate(() => window.__app.shim.unmount());
  assert.deepEqual((await blobEvents(page)).revoked, [before.created[0].url]);
  assert.equal(await page.locator('iframe').count(), 0);
});

test('modern SVG elements, CSS, foreignObject and pointer/keyboard interactions remain intact', async (t) => {
  const page = await openApp(t);
  await mount(page, { kind: 'bytes', data: new Uint8Array(MODERN) }, {
    resourceAddress: 'dsh-resource://file/session/s1/modern-content.svg',
  });
  const frame = await waitForBlobFrame(page, '#html-toggle');
  // The fixture starts a one-shot 700ms Web Animation right after marking
  // itself ready. Observe that state before doing extra Blob I/O so a slow
  // Windows runner cannot let the animation finish before it is inspected.
  await waitFor(async () => (await frame.evaluate(() => (
    document.documentElement.getAttribute('data-future-state') === 'ready'
    && document.getElementById('pulse').getAnimations().length >= 1
  ))));

  const features = await frame.evaluate(() => {
    const root = document.documentElement;
    const badge = document.getElementById('badge');
    const pulse = document.getElementById('pulse');
    const widget = document.getElementsByTagNameNS('urn:example:future', 'widget')[0];
    return {
      contentType: document.contentType,
      root: root.localName,
      namespace: root.namespaceURI,
      attribute: root.getAttribute('data-future-attribute'),
      futureMode: root.getAttribute('future:mode'),
      widgetExists: Boolean(widget),
      widgetMode: widget?.getAttribute('future:mode'),
      structuredClone: root.getAttribute('data-structured-clone'),
      microtask: root.getAttribute('data-microtask'),
      paintOrder: root.getAttribute('data-paint-order'),
      cardTransformBox: getComputedStyle(document.querySelector('.card')).transformBox,
      badgeStroke: getComputedStyle(badge).stroke,
      animations: pulse.getAnimations().length,
      smil: Boolean(pulse.querySelector('animate')),
      origin: window.origin,
    };
  });
  assert.equal(features.contentType, 'image/svg+xml');
  assert.equal(features.root, 'svg');
  assert.equal(features.namespace, 'http://www.w3.org/2000/svg');
  assert.equal(features.attribute, 'kept');
  assert.equal(features.futureMode, 'alpha');
  assert.equal(features.widgetExists, true);
  assert.equal(features.widgetMode, 'unknown');
  assert.equal(features.structuredClone, 'true');
  assert.equal(features.microtask, 'ran');
  assert.equal(features.paintOrder, 'stroke');
  assert.equal(features.cardTransformBox, 'fill-box');
  assert.notEqual(features.badgeStroke, 'none');
  assert.ok(features.animations >= 1);
  assert.equal(features.smil, true);
  assert.equal(features.origin, 'null');

  const events = await blobEvents(page);
  assert.equal(events.created.length, 1);
  assert.deepEqual(await blobBytes(page, events.created[0].url), new Uint8Array(MODERN));

  await frame.locator('#html-toggle').click();
  await waitFor(async () => (await frame.locator('#status').textContent()) === '交互 1 次');
  assert.equal(await frame.evaluate(() => document.documentElement.getAttribute('data-pointer')), 'html-toggle');
  await frame.locator('#svg-control').focus();
  await frame.locator('#svg-control').press('Enter');
  await waitFor(async () => (await frame.locator('#status').textContent()) === '交互 2 次');
  await frame.locator('#svg-control').press('Space');
  await waitFor(async () => (await frame.locator('#status').textContent()) === '交互 3 次');
  await frame.locator('svg').screenshot({ path: path.join(ROOT_DIR, 'verification/artifacts/modern-content.png') });
  await page.evaluate(() => window.__app.shim.unmount());
  assert.deepEqual((await blobEvents(page)).revoked, [events.created[0].url]);
});

test('text, gzip, UTF-16 and XML prologs all reach the same interactive renderer', async (t) => {
  for (const scenario of [
    { name: 'text', content: { kind: 'text', text: MODERN.toString('utf8') }, expected: new Uint8Array(Buffer.from(MODERN.toString('utf8'))) },
    { name: 'gzip', content: { kind: 'bytes', data: new Uint8Array(gzipSync(MODERN)) }, expected: new Uint8Array(MODERN) },
  ]) {
    await t.test(scenario.name, async (t2) => {
      const page = await openApp(t2);
      await mount(page, scenario.content);
      const frame = await waitForBlobFrame(page, '#html-toggle');
      await waitFor(async () => (await frame.evaluate(() => document.documentElement.getAttribute('data-future-state'))) === 'ready');
      const events = await blobEvents(page);
      assert.equal(events.created.length, 1);
      assert.equal(events.created[0].type, 'image/svg+xml');
      assert.deepEqual(await blobBytes(page, events.created[0].url), scenario.expected);
      await frame.locator('#html-toggle').click();
      await waitFor(async () => (await frame.locator('#status').textContent()) === '交互 1 次');
      await page.evaluate(() => window.__app.shim.unmount());
      assert.deepEqual((await blobEvents(page)).revoked, [events.created[0].url]);
    });
  }

  await t.test('utf-16le with BOM stays untouched', async (t2) => {
    const page = await openApp(t2);
    const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(MINIMAL.toString('utf8'), 'utf16le')]);
    await mount(page, { kind: 'bytes', data: new Uint8Array(utf16) });
    const frame = await waitForBlobFrame(page, '#toggle');
    assert.equal(await frame.locator('#label').textContent(), '点我');
    assert.equal(await page.locator('[data-svg-repaired="true"]').count(), 0);
    assert.deepEqual(await blobBytes(page, (await blobEvents(page)).created[0].url), new Uint8Array(utf16));
    await page.evaluate(() => window.__app.shim.unmount());
  });

  await t.test('xml declaration, comments and doctype', async (t2) => {
    const page = await openApp(t2);
    const source = '<?xml version="1.0" encoding="UTF-8"?>\n<!-- prolog -->\n'
      + '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n'
      + '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><rect id="prolog" width="20" height="20" fill="#0f766e"/></svg>';
    await mount(page, { kind: 'bytes', data: new TextEncoder().encode(source) });
    const frame = await waitForBlobFrame(page, '#prolog');
    assert.equal(await frame.locator('#prolog').count(), 1);
    assert.equal((await blobEvents(page)).created.length, 1);
    assert.equal(await page.locator('[data-svg-repaired="true"]').count(), 0);
    await page.evaluate(() => window.__app.shim.unmount());
  });
});

test('damaged SVG fixtures are repaired, render visibly, can be exported and clearly fail when unrecoverable', async (t) => {
  const scenarios = [
    {
      name: 'broken.svg',
      bytes: BROKEN,
      verify: async (frame) => {
        const state = await frame.evaluate(() => ({
          root: document.documentElement.localName,
          parserErrors: document.querySelectorAll('parsererror').length,
          circle: Boolean(document.querySelector('circle')),
        }));
        assert.deepEqual(state, { root: 'svg', parserErrors: 0, circle: true });
      },
    },
    {
      name: 'repairable-truncated.svg',
      bytes: TRUNCATED,
      verify: async (frame) => {
        const state = await frame.evaluate(() => ({
          root: document.documentElement.localName,
          text: document.documentElement.textContent,
          stroke: document.querySelector('circle')?.getAttribute('stroke'),
        }));
        assert.equal(state.root, 'svg');
        assert.match(state.text, /截断文件也能修复/);
        assert.equal(state.stroke, '#0f766e');
      },
      screenshot: 'repaired-preview.png',
    },
    {
      name: 'repairable-dirty.svg',
      bytes: DIRTY,
      verify: async (frame) => {
        const state = await frame.evaluate(() => ({
          root: document.documentElement.localName,
          text: document.documentElement.textContent,
          circle: Boolean(document.querySelector('circle')),
        }));
        assert.equal(state.root, 'svg');
        assert.match(state.text, /修复 & 继续显示/);
        assert.equal(state.text.includes('trailing junk'), false);
        assert.equal(state.circle, true);
      },
    },
  ];

  for (const scenario of scenarios) {
    await t.test(scenario.name, async (t2) => {
      const page = await openApp(t2);
      await mount(page, { kind: 'bytes', data: new Uint8Array(scenario.bytes) }, {
        resourceAddress: `dsh-resource://file/session/s1/${scenario.name}`,
      });
      const frame = await waitForBlobFrame(page, 'svg');
      await page.locator('[data-svg-repaired="true"]').waitFor();
      await scenario.verify(frame);
      const events = await blobEvents(page);
      assert.equal(events.created.length, 1);
      assert.notDeepEqual(await blobBytes(page, events.created[0].url), new Uint8Array(scenario.bytes));
      const download = await downloadWith(page, '[data-svg-export]');
      assert.equal(download.filename, scenario.name);
      assert.match(new TextDecoder().decode(download.bytes), /<\/svg>\s*$/);
      if (scenario.screenshot) await page.screenshot({ path: path.join(ROOT_DIR, 'verification/artifacts', scenario.screenshot) });
      await page.evaluate(() => window.__app.shim.unmount());
    });
  }

  await t.test('illegal XML characters', async (t2) => {
    const page = await openApp(t2);
    const source = '<svg xmlns="http://www.w3.org/2000/svg"><text>ok\u0001\u0000 & done</text></svg>';
    await mount(page, { kind: 'bytes', data: new TextEncoder().encode(source) });
    await waitForBlobFrame(page, 'svg');
    await page.locator('[data-svg-repaired="true"]').waitFor();
    const text = await waitForBlobFrame(page, 'svg').then((frame) => frame.locator('svg').textContent());
    assert.equal(text.includes('\u0001'), false);
    assert.equal(text.includes('\u0000'), false);
    assert.match(text, /ok & done/);
  });

  await t.test('non-UTF-8 (GBK) bytes', async (t2) => {
    const page = await openApp(t2);
    const prefix = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><text>', 'utf8');
    const gbk = Buffer.from([0xd6, 0xd0, 0xce, 0xc4]);
    const suffix = Buffer.from('</text></svg>', 'utf8');
    await mount(page, { kind: 'bytes', data: new Uint8Array(Buffer.concat([prefix, gbk, suffix])) });
    const frame = await waitForBlobFrame(page, 'svg');
    await page.locator('[data-svg-repaired="true"]').waitFor();
    assert.match(await frame.locator('svg').textContent(), /中文/);
  });

  await t.test('unrecoverable namespace error is clearly rejected with no blank iframe', async (t2) => {
    const page = await openApp(t2);
    await mount(page, {
      kind: 'text',
      text: '<svg xmlns="http://www.w3.org/2000/svg"><use xlink:href="#x"/></svg>',
    });
    await page.locator('p[role="alert"]').waitFor();
    assert.equal(await alertText(page), ALERT.repairFailed);
    assert.equal(await page.locator('iframe').count(), 0);
    assert.equal((await blobEvents(page)).created.length, 0);
  });
});

test('renderer content loads through the injected loader, reports versions, reloads and fails visibly', async (t) => {
  const page = await openApp(t);
  const second = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 80"><rect width="220" height="80" fill="#ecfeff"/><text id="second" x="16" y="46" fill="#155e75">第二版</text></svg>';
  await mount(page, { kind: 'renderer' }, {
    resourceAddress: 'dsh-resource://file/session/s1/renderer.svg',
    renderer: {
      revision: 1,
      responses: {
        1: { version: 'version-1', content: { kind: 'bytes', data: new Uint8Array(MINIMAL) } },
        2: { version: 'version-2', content: { kind: 'text', text: second } },
      },
    },
  });
  const first = await waitForBlobFrame(page, '#toggle');
  await waitFor(async () => (await page.evaluate(() => window.__rendererEvents.loaded.length)) === 1);
  assert.equal(await first.locator('#label').textContent(), '点我');
  let events = await page.evaluate(() => ({ ...window.__rendererEvents, calls: [...window.__rendererEvents.calls] }));
  assert.deepEqual(events.loaded, ['version-1']);
  assert.equal(events.failed, 0);
  assert.deepEqual(events.calls, [1]);
  const firstUrl = (await blobEvents(page)).created[0].url;
  assert.deepEqual(await blobBytes(page, firstUrl), new Uint8Array(MINIMAL));

  await updateRendererRevision(page, 2);
  const secondFrame = await waitForBlobFrame(page, '#second');
  assert.equal(await secondFrame.locator('#second').textContent(), '第二版');
  events = await page.evaluate(() => ({ ...window.__rendererEvents, calls: [...window.__rendererEvents.calls] }));
  assert.deepEqual(events.loaded, ['version-1', 'version-2']);
  assert.deepEqual(events.calls, [1, 2]);
  assert.ok((await blobEvents(page)).revoked.includes(firstUrl));
  await page.evaluate(() => window.__app.shim.unmount());
});

test('renderer load failure calls failed(), shows an error with retry, and recovers on a new revision', async (t) => {
  const page = await openApp(t);
  await mount(page, { kind: 'renderer' }, {
    resourceAddress: 'dsh-resource://file/session/s1/renderer.svg',
    renderer: {
      revision: 1,
      responses: {
        1: { error: 'offline', userMessage: ALERT.rendererFailed },
        2: { version: 'v2', content: { kind: 'text', text: '<svg xmlns="http://www.w3.org/2000/svg"><rect id="recovered" width="10" height="10"/></svg>' } },
      },
    },
  });
  await page.locator('p[role="alert"]').waitFor();
  assert.equal(await alertText(page), ALERT.rendererFailed);
  let events = await page.evaluate(() => ({ ...window.__rendererEvents }));
  assert.equal(events.failed, 1);
  assert.deepEqual(events.loaded, []);
  assert.equal(await page.locator('iframe').count(), 0);
  await page.getByRole('button', { name: '重试' }).click();
  assert.equal((await page.evaluate(() => window.__rendererEvents.reload)), 1);
  await updateRendererRevision(page, 2);
  const frame = await waitForBlobFrame(page, '#recovered');
  assert.equal(await frame.locator('#recovered').count(), 1);
  assert.equal(await page.locator('p[role="alert"]').count(), 0);
});

test('renderer content without a host loader and unknown kinds degrade safely', async (t) => {
  await t.test('missing loader', async (t2) => {
    const page = await openApp(t2);
    await mount(page, { kind: 'renderer' }, {
      resourceAddress: 'dsh-resource://file/session/s1/a.svg',
      renderer: { revision: 1, noLoader: true, responses: { 1: { version: 'v1', content: { kind: 'text', text: '<svg/>' } } } },
    });
    await page.locator('p[role="alert"]').waitFor();
    assert.equal(await alertText(page), ALERT.rendererUnavailable);
    assert.equal(await page.evaluate(() => window.__rendererEvents.failed), 1);
    assert.equal(await page.locator('iframe').count(), 0);
  });

  await t.test('unknown content kind', async (t2) => {
    const page = await openApp(t2);
    await mount(page, { kind: 'future-mode', revision: 3 });
    await page.locator('p[role="alert"]').waitFor();
    assert.equal(await alertText(page), ALERT.notBytes);
    assert.equal((await blobEvents(page)).created.length, 0);
  });
});

test('default viewer stays read-only and export downloads the exact SVG', async (t) => {
  const page = await openApp(t);
  await mount(page, { kind: 'bytes', data: new Uint8Array(MINIMAL) }, {
    resourceAddress: 'dsh-resource://file/session/s1/minimal-click.svg',
  });
  await waitForBlobFrame(page, '#toggle');
  assert.equal(await page.locator('[data-svg-edit-panel]').count(), 0);
  assert.equal(await page.locator('iframe').getAttribute('sandbox'), 'allow-scripts');
  assert.equal(await page.locator('[data-svg-zoom-slider]').inputValue(), '100');
  assert.equal(await page.locator('[data-svg-repaired]').count(), 0);
  assert.equal(await page.locator('[data-svg-edited]').count(), 0);
  assert.equal(await page.locator('[data-svg-permission-warning]').count(), 0);
  for (const selector of ['[data-svg-find-toggle]', '[data-svg-edit-toggle]', '[data-svg-export]', '[data-svg-permission-toggle]']) {
    assert.equal(await page.locator(selector).isVisible(), true);
  }

  const result = await downloadWith(page, '[data-svg-export]');
  assert.equal(result.filename, 'minimal-click.svg');
  assert.deepEqual(result.bytes, new Uint8Array(MINIMAL));
  const iframeUrl = await page.locator('iframe').getAttribute('src');
  await waitFor(async () => {
    const events = await blobEvents(page);
    const exportUrl = events.created.find((entry) => entry.url !== iframeUrl);
    return exportUrl && events.revoked.includes(exportUrl.url);
  });
  const events = await blobEvents(page);
  assert.equal(events.created.length, 2);
  assert.equal(events.revoked.includes(iframeUrl), false);
  await page.evaluate(() => window.__app.shim.unmount());
  assert.ok((await blobEvents(page)).revoked.includes(iframeUrl));
});

test('editing is explicit, previews and exports changes, validates bad input and can revert to original', async (t) => {
  const page = await openApp(t);
  await mount(page, { kind: 'bytes', data: new Uint8Array(MINIMAL) }, {
    resourceAddress: 'dsh-resource://file/session/s1/minimal-click.svg',
  });
  await waitForBlobFrame(page, '#toggle');
  await page.locator('[data-svg-edit-toggle]').click();
  await page.locator('[data-svg-editor]').waitFor();
  assert.equal(await page.locator('iframe').count(), 0);
  assert.match(await page.locator('[data-svg-edit-panel]').innerText(), /不会写回源文件/);

  const originalText = MINIMAL.toString('utf8');
  const editedText = originalText.replace('>点我</text>', '>编辑预览</text>');
  await page.locator('[data-svg-editor]').fill(editedText);
  await page.locator('[data-svg-edit-apply]').click();
  const frame = await waitForBlobFrame(page, '#label');
  assert.equal(await frame.locator('#label').textContent(), '编辑预览');
  assert.equal(await page.locator('[data-svg-edited="true"]').count(), 1);
  assert.equal(await page.locator('[data-svg-repaired="true"]').count(), 0);
  const iframeUrl = await page.locator('iframe').getAttribute('src');
  assert.deepEqual(await blobBytes(page, iframeUrl), new TextEncoder().encode(editedText));

  const exported = await downloadWith(page, '[data-svg-export]');
  assert.equal(exported.filename, 'minimal-click.svg');
  assert.deepEqual(exported.bytes, new TextEncoder().encode(editedText));

  await page.locator('[data-svg-edit-toggle]').click();
  await page.locator('[data-svg-editor]').waitFor();
  assert.equal(await page.locator('[data-svg-editor]').inputValue(), editedText);
  await page.locator('[data-svg-edit-revert]').click();
  assert.equal(await page.locator('[data-svg-editor]').inputValue(), originalText);
  await page.locator('[data-svg-edit-cancel]').click();
  const reverted = await waitForBlobFrame(page, '#label');
  assert.equal(await reverted.locator('#label').textContent(), '点我');
  assert.equal(await page.locator('[data-svg-edited="true"]').count(), 0);

  await page.locator('[data-svg-edit-toggle]').click();
  await page.locator('[data-svg-editor]').fill('<html>not svg</html>');
  await page.locator('[data-svg-edit-apply]').click();
  await page.locator('[data-svg-edit-error]').waitFor();
  assert.equal(await page.locator('[data-svg-edit-error]').textContent(), ALERT.notSvg);
  assert.equal(await page.locator('iframe').count(), 0);
  await page.locator('[data-svg-edit-cancel]').click();
  const recovered = await waitForBlobFrame(page, '#label');
  assert.equal(await recovered.locator('#label').textContent(), '点我');
});

test('zoom bar changes scale, supports plus/minus and resets to 100%', async (t) => {
  const page = await openApp(t);
  await mount(page, { kind: 'bytes', data: new Uint8Array(MINIMAL) });
  await waitForBlobFrame(page, '#toggle');
  const viewport = page.locator('[data-svg-viewport]');
  const baseWidth = await viewport.evaluate((element) => element.clientWidth);
  assert.ok(baseWidth > 100);
  await page.locator('[data-svg-zoom-slider]').evaluate((element) => {
    element.value = '200';
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.locator('[data-svg-zoom-value]').filter({ hasText: '200%' }).waitFor();
  const zoomed = await page.evaluate(() => {
    const stage = document.querySelector('[data-svg-stage]');
    const frame = document.querySelector('iframe');
    return {
      stageZoom: stage?.getAttribute('data-svg-zoom'),
      stageWidth: Number.parseFloat(stage?.style.width || '0'),
      transform: frame?.style.transform,
    };
  });
  assert.equal(zoomed.stageZoom, '200');
  assert.ok(Math.abs(zoomed.stageWidth - baseWidth * 2) <= 1, JSON.stringify({ baseWidth, zoomed }));
  assert.equal(zoomed.transform, 'scale(2)');

  await page.getByRole('button', { name: '放大' }).click();
  await page.locator('[data-svg-zoom-value]').filter({ hasText: '225%' }).waitFor();
  await page.getByRole('button', { name: '缩小' }).click();
  await page.locator('[data-svg-zoom-value]').filter({ hasText: '200%' }).waitFor();
  await page.getByRole('button', { name: '重置缩放为 100%' }).click();
  await page.locator('[data-svg-zoom-value]').filter({ hasText: '100%' }).waitFor();
  assert.equal(await page.locator('[data-svg-stage]').getAttribute('data-svg-zoom'), '100');
  assert.equal(await page.locator('iframe').evaluate((element) => element.style.transform), 'scale(1)');
});

test('find works in the default sandbox, highlights every match, moves between matches and leaves export untouched', async (t) => {
  const page = await openApp(t);
  await mount(page, { kind: 'bytes', data: new Uint8Array(MODERN) }, {
    resourceAddress: 'dsh-resource://file/session/s1/modern-content.svg',
  });
  const originalFrame = await waitForBlobFrame(page, '#html-toggle');
  await waitFor(async () => (await originalFrame.evaluate(() => document.documentElement.getAttribute('data-future-state'))) === 'ready');
  const originalUrl = await page.locator('iframe').getAttribute('src');

  await page.locator('[data-svg-find-toggle]').click();
  await page.locator('[data-svg-find-input]').waitFor();
  const frame = await waitForBlobFrame(page, '#html-toggle');
  assert.notEqual(await page.locator('iframe').getAttribute('src'), originalUrl);
  await waitFor(async () => (await frame.evaluate(() => document.documentElement.getAttribute('data-future-state'))) === 'ready');
  await page.locator('[data-svg-find-input]').fill('SVG');
  await waitFor(async () => /^1\/[1-9]/.test(await page.locator('[data-svg-find-count]').textContent()));
  const countText = await page.locator('[data-svg-find-count]').textContent();
  const total = Number(countText.split('/')[1]);
  assert.ok(total >= 2, `expected at least two SVG text matches, got ${countText}`);
  let highlights = await frame.evaluate(() => ({
    all: window.CSS.highlights.get('dsh-find')?.size,
    current: window.CSS.highlights.get('dsh-find-current')?.size,
  }));
  assert.deepEqual(highlights, { all: total, current: 1 });

  await page.getByRole('button', { name: '下一个匹配', exact: true }).click();
  await waitFor(async () => (await page.locator('[data-svg-find-count]').textContent()).startsWith('2/'));
  highlights = await frame.evaluate(() => ({
    all: window.CSS.highlights.get('dsh-find')?.size,
    current: window.CSS.highlights.get('dsh-find-current')?.size,
  }));
  assert.deepEqual(highlights, { all: total, current: 1 });

  const exported = await downloadWith(page, '[data-svg-export]');
  assert.deepEqual(exported.bytes, new Uint8Array(MODERN));
  assert.equal(await page.locator('iframe').getAttribute('sandbox'), 'allow-scripts');

  const bridgedUrl = await page.locator('iframe').getAttribute('src');
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  await page.locator('[data-svg-find-panel]').waitFor({ state: 'detached' });
  const restored = await waitForBlobFrame(page, '#html-toggle');
  assert.equal(await restored.locator('svg').count(), 1);
  assert.ok((await blobEvents(page)).revoked.includes(bridgedUrl));
  const restoredUrl = await page.locator('iframe').getAttribute('src');
  assert.deepEqual(await blobBytes(page, restoredUrl), new Uint8Array(MODERN));
});

test('permissions are opt-in and explicitly relax storage/cookies, parent access and cross-window scripts', async (t) => {
  const page = await openApp(t);
  await mount(page, { kind: 'bytes', data: new Uint8Array(PERMISSIONS) }, {
    resourceAddress: 'dsh-resource://file/session/s1/permissions-storage.svg',
  });
  const initial = await waitForBlobFrame(page, '#perm-write', () => document.documentElement.getAttribute('data-storage-access') !== 'pending');
  const defaultFrame = await page.locator('iframe').evaluate((element) => ({ sandbox: element.getAttribute('sandbox'), sandboxMarker: element.getAttribute('data-svg-sandbox') }));
  assert.deepEqual(defaultFrame, { sandbox: 'allow-scripts', sandboxMarker: 'allow-scripts' });
  assert.equal(await page.locator('[data-svg-permission-warning]').count(), 0);
  const defaultProbe = await initial.evaluate(() => ({
    storage: document.documentElement.getAttribute('data-storage-access'),
    cookie: document.documentElement.getAttribute('data-cookie-access'),
    parent: document.documentElement.getAttribute('data-parent-access'),
  }));
  assert.notEqual(defaultProbe.storage, 'ok');
  assert.notEqual(defaultProbe.cookie, 'ok');
  assert.equal(defaultProbe.parent, 'SecurityError');

  await page.locator('[data-svg-permission-toggle]').click();
  await page.locator('[data-svg-permission-panel]').waitFor();
  const panelText = await page.locator('[data-svg-permission-panel]').innerText();
  assert.match(panelText, /allow-same-origin/);
  assert.match(panelText, /allow-popups/);
  assert.match(panelText, /无法把此权限限制到单个 API/);
  assert.match(panelText, /移除沙箱/);
  assert.match(panelText, /DSH/);
  assert.equal(await page.locator('[data-svg-permission-same-origin]').isChecked(), false);
  assert.equal(await page.locator('[data-svg-permission-popups]').isChecked(), false);
  assert.equal(await page.locator('[data-svg-permission-popups]').isDisabled(), true);

  await page.locator('[data-svg-permission-same-origin]').check();
  assert.equal(await page.locator('[data-svg-permission-popups]').isDisabled(), false);
  await page.locator('[data-svg-permission-apply]').click();
  await page.waitForFunction(() => document.querySelector('iframe')?.getAttribute('sandbox') === 'allow-scripts allow-same-origin');
  let frame = await waitForBlobFrame(page, '#perm-write', () => document.documentElement.getAttribute('data-storage-access') === 'ok');
  const sameOriginProbe = await frame.evaluate(() => ({
    storage: document.documentElement.getAttribute('data-storage-access'),
    cookie: document.documentElement.getAttribute('data-cookie-access'),
    parent: document.documentElement.getAttribute('data-parent-access'),
  }));
  assert.deepEqual(sameOriginProbe, { storage: 'ok', cookie: 'ok', parent: 'ok' });
  assert.match(await page.locator('[data-svg-permission-warning]').textContent(), /高风险权限已启用/);
  assert.match(await page.locator('[data-svg-permission-warning]').textContent(), /同源/);

  await frame.locator('#perm-write').click();
  await waitFor(async () => (await frame.evaluate(() => document.documentElement.getAttribute('data-write'))) === 'ok');
  const parentState = await page.evaluate(() => ({
    storage: localStorage.getItem('dshSvgPreviewParent'),
    cookie: document.cookie.includes('dsh_svg_preview_persisted=1'),
    dom: document.documentElement.getAttribute('data-svg-parent-write'),
    parentStorageReadable: true,
  }));
  assert.deepEqual(parentState, { storage: '1', cookie: true, dom: 'ok', parentStorageReadable: true });

  assert.equal(await page.locator('[data-svg-permission-popups]').isDisabled(), false);
  await page.locator('[data-svg-permission-popups]').check();
  await page.locator('[data-svg-permission-apply]').click();
  await page.waitForFunction(() => document.querySelector('iframe')?.getAttribute('sandbox') === 'allow-scripts allow-same-origin allow-popups');
  frame = await waitForBlobFrame(page, '#perm-popup', () => document.documentElement.getAttribute('data-storage-access') === 'ok');
  assert.match(await page.locator('[data-svg-permission-warning]').textContent(), /跨窗口脚本/);
  const popupPromise = page.waitForEvent('popup');
  await frame.locator('#perm-popup').click();
  const popup = await popupPromise;
  await popup.waitForLoadState('domcontentloaded');
  assert.equal(await popup.title(), 'dsh-svg-popup-ok');
  await popup.close();
  await waitFor(async () => (await frame.evaluate(() => document.documentElement.getAttribute('data-popup'))) === 'opened');
  await page.screenshot({ path: path.join(ROOT_DIR, 'verification/artifacts/permissions-enabled.png') });

  await page.evaluate(() => {
    localStorage.removeItem('dshSvgPreviewParent');
    document.documentElement.removeAttribute('data-svg-parent-write');
    document.cookie = 'dsh_svg_preview_persisted=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    document.cookie = 'dsh_svg_preview_probe=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    document.cookie = 'dsh_svg_preview_probe=cookie-ok; path=/';
  });
  await page.locator('[data-svg-permission-revoke]').click();
  await page.waitForFunction(() => document.querySelector('iframe')?.getAttribute('sandbox') === 'allow-scripts');
  assert.equal(await page.locator('[data-svg-permission-warning]').count(), 0);
  const restricted = await waitForBlobFrame(page, '#perm-write', () => document.documentElement.getAttribute('data-storage-access') !== 'pending');
  const restrictedProbe = await restricted.evaluate(() => ({
    storage: document.documentElement.getAttribute('data-storage-access'),
    parent: document.documentElement.getAttribute('data-parent-access'),
  }));
  assert.notEqual(restrictedProbe.storage, 'ok');
  assert.equal(restrictedProbe.parent, 'SecurityError');
});

test('changing content resets relaxed permissions to the default sandbox', async (t) => {
  const page = await openApp(t);
  await mount(page, { kind: 'bytes', data: new Uint8Array(PERMISSIONS) }, {
    resourceAddress: 'dsh-resource://file/session/s1/permissions-storage.svg',
  });
  await waitForBlobFrame(page, '#perm-write', () => document.documentElement.getAttribute('data-storage-access') !== 'pending');
  await page.locator('[data-svg-permission-toggle]').click();
  await page.locator('[data-svg-permission-same-origin]').check();
  await page.locator('[data-svg-permission-apply]').click();
  await page.waitForFunction(() => document.querySelector('iframe')?.getAttribute('sandbox') === 'allow-scripts allow-same-origin');
  await waitForBlobFrame(page, '#perm-write', () => document.documentElement.getAttribute('data-storage-access') === 'ok');

  await replaceContent(page, { kind: 'bytes', data: new Uint8Array(MINIMAL) });
  const minimalFrame = await waitForBlobFrame(page, '#toggle');
  assert.equal(await page.locator('iframe').getAttribute('sandbox'), 'allow-scripts');
  assert.equal(await page.locator('[data-svg-permission-warning]').count(), 0);
  assert.equal(await minimalFrame.locator('#toggle').count(), 1);
});

test('empty, non-SVG, malformed gzip and invalid data show readable errors without host exceptions', async (t) => {
  const cases = [
    { name: 'empty bytes', content: { kind: 'bytes', data: new Uint8Array() }, alert: ALERT.empty },
    { name: 'empty text', content: { kind: 'text', text: '' }, alert: ALERT.empty },
    { name: 'valid non-SVG XML', content: { kind: 'bytes', data: new TextEncoder().encode('<root><svg xmlns="http://www.w3.org/2000/svg"/></root>') }, alert: ALERT.notSvg },
    { name: 'HTML document', content: { kind: 'bytes', data: new TextEncoder().encode('<!doctype html><html><body><svg></svg></body></html>') }, alert: ALERT.notSvg },
    { name: 'random binary', content: { kind: 'bytes', data: new Uint8Array([0, 1, 2, 255, 254, 128]) }, alert: ALERT.notSvg },
    { name: 'unsupported content kind', content: { kind: 'future-mode', revision: 7 }, alert: ALERT.notBytes },
    { name: 'invalid JSON-like object', content: { kind: 'bytes', data: { length: 3 } }, alert: ALERT.notBytes },
    { name: 'corrupt gzip', content: { kind: 'bytes', data: new Uint8Array(gzipSync(MINIMAL).subarray(0, -12)) }, alert: ALERT.gzipInvalid },
  ];
  for (const scenario of cases) {
    await t.test(scenario.name, async (t2) => {
      const page = await openApp(t2);
      await mount(page, scenario.content);
      await page.locator('p[role="alert"]').waitFor();
      assert.equal(await alertText(page), scenario.alert);
      assert.equal(await page.locator('iframe').count(), 0);
      assert.equal((await blobEvents(page)).created.length, 0);
      await page.evaluate(() => window.__app.shim.unmount());
    });
  }
});

test('Blob URL creation failure shows the existing alert', async (t) => {
  const page = await openApp(t);
  await page.evaluate(() => {
    URL.createObjectURL = () => {
      throw new Error('blocked in test');
    };
  });
  await mount(page, { kind: 'bytes', data: new Uint8Array(MINIMAL) });
  await page.locator('p[role="alert"]').waitFor();
  assert.equal(await alertText(page), ALERT.url);
  assert.equal(await page.locator('iframe').count(), 0);
});

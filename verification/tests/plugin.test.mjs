import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import test from 'node:test';
import { createReactShim, waitFor } from './harness.mjs';

const ROOT = new URL('../../', import.meta.url);
const CLIENT_SOURCE = readFileSync(new URL('plugins/dsh-interactive-svg-preview/client.js', ROOT), 'utf8');
const MINIMAL_SVG = readFileSync(new URL('verification/fixtures/minimal-click.svg', ROOT));
const BROKEN_SVG = readFileSync(new URL('verification/fixtures/broken.svg', ROOT));
const TRUNCATED_SVG = readFileSync(new URL('verification/fixtures/repairable-truncated.svg', ROOT));
const DIRTY_SVG = readFileSync(new URL('verification/fixtures/repairable-dirty.svg', ROOT));
const MESSAGES = {
  notBytes: '当前文件不是可读取的 SVG 字节内容。',
  url: '无法创建交互式 SVG 的文档地址。',
  gzipInvalid: '无法解压 SVGZ 文件：压缩数据无效。',
  tooLarge: '解压后的 SVG 文件过大（上限 64 MiB）。',
  repairFailed: 'SVG 文档已损坏，自动修复失败，无法显示。',
  rendererUnavailable: '当前宿主未提供 SVG 自加载能力，无法读取该内容。',
  rendererFailed: '无法读取当前 SVG 内容。',
};

function loadPlugin(React) {
  let definition;
  const windowObject = {
    __ModuleLoader__: {
      load(received) {
        definition = received;
      },
    },
  };
  new Function('window', CLIENT_SOURCE)(windowObject);
  assert.equal(definition.id, 'dsh-interactive-svg-preview');
  return definition.factory((name) => {
    if (name === 'react') return React;
    throw new Error(`unexpected require: ${name}`);
  });
}

function registerPlugin(plugin, { remote, onInject } = {}) {
  const disposers = [];
  const definitions = [];
  const slots = [];
  const effectLabels = [];
  let workspaceReader;
  const ctx = {
    effect(effect, label) {
      const dispose = effect();
      effectLabels.push(label);
      if (typeof dispose === 'function') disposers.push(dispose);
      return dispose;
    },
    documentPreviews: {
      register(definition) {
        definitions.push(definition);
        return () => {
          definition.disposed = true;
        };
      },
    },
    slots: {
      inject(name, callback) {
        assert.equal(name, 'sidebar.right.tab.document');
        return callback();
      },
      register(options, component) {
        slots.push({ options, component });
        return () => {
          options.disposed = true;
        };
      },
    },
  };
  if (onInject !== undefined) {
    ctx.inject = (names, callback) => {
      assert.deepEqual(names, ['remote', 'remote:workspaceFiles']);
      onInject(names, callback);
      callback({
        remote: { workspaceFiles: remote || { readBytes: () => { throw new Error('unset reader'); } } },
        effect(effect) {
          const dispose = effect();
          if (typeof dispose === 'function') disposers.push(dispose);
        },
      });
      workspaceReader = remote;
    };
  }
  plugin.apply(ctx);
  return { definitions, slots, disposers, effectLabels, workspaceReader };
}

function trackBlobs(t) {
  const created = [];
  const revoked = [];
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  URL.createObjectURL = function create(blob) {
    const url = originalCreate.call(URL, blob);
    created.push({ url, blob });
    return url;
  };
  URL.revokeObjectURL = function revoke(url) {
    revoked.push(url);
    return originalRevoke.call(URL, url);
  };
  t.after(() => {
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
  });
  return { created, revoked };
}

function mountBody(t, initialContent, extraProps = {}, options = {}) {
  const shim = createReactShim();
  const plugin = loadPlugin(shim.React);
  const registrations = registerPlugin(plugin, options);
  t.after(() => shim.unmount());
  const props = { content: initialContent, ...extraProps };
  shim.mount(registrations.slots[0].component, props);
  return { shim, registrations, props };
}

function walk(node, output = []) {
  if (node === null || node === undefined || typeof node === 'boolean') return output;
  if (Array.isArray(node)) {
    for (const child of node) walk(child, output);
    return output;
  }
  if (typeof node !== 'object') return output;
  output.push(node);
  if (node.props?.children !== undefined) walk(node.props.children, output);
  return output;
}

function findNode(shim, predicate) {
  return walk(shim.getTree()).find(predicate);
}

function nodeText(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join('');
  if (!node || typeof node !== 'object') return '';
  return nodeText(node.props?.children);
}

const waitForIframe = (shim) => waitFor(() => findNode(shim, (node) => node.type === 'iframe'));

const waitForAlert = (shim, text, options) => waitFor(() => {
  const node = findNode(shim, (candidate) => candidate.type === 'p' && candidate.props.role === 'alert');
  return node && nodeText(node) === text ? node : undefined;
}, options);

async function blobText(entry) {
  return new TextDecoder().decode(await entry.blob.arrayBuffer());
}

async function blobBytes(entry) {
  return new Uint8Array(await entry.blob.arrayBuffer());
}

test('registration keeps the primary contract and adds a separate renderer-loading provider', () => {
  const React = createReactShim().React;
  const plugin = loadPlugin(React);
  assert.deepEqual(plugin.inject, ['slots', 'documentPreviews']);
  const { definitions, slots, disposers, effectLabels } = registerPlugin(plugin);
  assert.equal(definitions.length, 2);
  assert.deepEqual(definitions[0], {
    id: 'dsh-interactive-svg-preview/svg',
    extensions: ['svg', 'svgz', 'svg.gz'],
    binaryExtensions: ['svgz', 'svg.gz'],
    priority: 'extension',
    title: definitions[0].title,
    loading: 'bytes-complete',
    wrap: false,
  });
  assert.equal(definitions[0].title(), '交互式 SVG');
  assert.deepEqual(definitions[1], {
    id: 'dsh-interactive-svg-preview/svg-renderer',
    extensions: ['svg', 'svgz', 'svg.gz'],
    binaryExtensions: ['svgz', 'svg.gz'],
    priority: 'builtin',
    title: definitions[1].title,
    loading: 'renderer',
    wrap: false,
  });
  assert.equal(definitions[1].title(), '交互式 SVG（自加载）');
  assert.equal(slots.length, 2);
  assert.deepEqual(slots.map((slot) => slot.options.key), [
    'dsh-interactive-svg-preview/svg',
    'dsh-interactive-svg-preview/svg-renderer',
  ]);
  for (const slot of slots) {
    assert.equal(slot.options.name, 'sidebar.right.tab.document');
    const injected = slot.options.inject();
    assert.equal(typeof injected.loadSvg, 'function');
    assert.equal(slot.component.name, 'InteractiveSvgBody');
  }
  assert.deepEqual(effectLabels, [
    'interactive-svg: document preview definition',
    'interactive-svg: document preview body',
    'interactive-svg: renderer preview definition',
    'interactive-svg: renderer preview body',
  ]);
  assert.equal(disposers.length, 4);
  for (const dispose of disposers) dispose();
  assert.equal(definitions.every((definition) => definition.disposed), true);
  assert.equal(slots.every((slot) => slot.options.disposed), true);
});

test('legacy bytes still render unmodified in the opaque sandbox and are released on unmount', async (t) => {
  const blobs = trackBlobs(t);
  const original = new Uint8Array(MINIMAL_SVG);
  const before = original.slice();
  const { shim } = mountBody(t, { kind: 'bytes', data: original });

  const iframe = await waitForIframe(shim);
  assert.equal(iframe.props.name, 'dsh-sidebar-interactive-svg');
  assert.equal(iframe.props.sandbox, 'allow-scripts');
  assert.equal(iframe.props.title, '交互式 SVG 预览');
  assert.equal(iframe.props['data-interactive-svg-preview'], 'true');
  assert.equal(iframe.props.src, blobs.created[0].url);
  assert.equal(blobs.created.length, 1);
  assert.equal(blobs.created[0].blob.type, 'image/svg+xml');
  assert.deepEqual(await blobBytes(blobs.created[0]), before);
  assert.deepEqual(original, before, 'input bytes must not be modified');
  assert.equal(findNode(shim, (node) => node.props?.['data-svg-repaired'] === 'true'), undefined);

  shim.unmount();
  assert.deepEqual(blobs.revoked, [blobs.created[0].url]);
});

test('same bytes passed in a new content wrapper keep the existing Blob URL', async (t) => {
  const blobs = trackBlobs(t);
  const data = new Uint8Array(MINIMAL_SVG);
  const { shim, props } = mountBody(t, { kind: 'bytes', data });
  const first = await waitForIframe(shim);
  shim.update({ ...props, content: { kind: 'bytes', data } });
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal((await waitForIframe(shim)).props.src, first.props.src);
  assert.equal(blobs.created.length, 1);
  assert.equal(blobs.revoked.length, 0);
});

test('replacing content revokes the old URL and exposes only the new bytes', async (t) => {
  const blobs = trackBlobs(t);
  const firstBytes = new Uint8Array(MINIMAL_SVG);
  const secondText = '<svg xmlns="http://www.w3.org/2000/svg"><circle id="new" r="4"/></svg>';
  const secondBytes = new TextEncoder().encode(secondText);
  const { shim, props } = mountBody(t, { kind: 'bytes', data: firstBytes });
  const first = await waitForIframe(shim);

  shim.update({ ...props, content: { kind: 'bytes', data: secondBytes } });
  const second = await waitForIframe(shim);
  assert.equal(blobs.created.length, 2);
  assert.notEqual(second.props.src, first.props.src);
  assert.deepEqual(blobs.revoked, [first.props.src]);
  assert.deepEqual(await blobBytes(blobs.created[1]), secondBytes);

  shim.unmount();
  assert.deepEqual(blobs.revoked, [first.props.src, second.props.src]);
});

test('text content is encoded as UTF-8 and rendered by the same path', async (t) => {
  const blobs = trackBlobs(t);
  const text = '<svg xmlns="http://www.w3.org/2000/svg"><text>你好，SVG</text></svg>';
  const { shim } = mountBody(t, { kind: 'text', text });
  const iframe = await waitForIframe(shim);
  assert.equal(iframe.props.sandbox, 'allow-scripts');
  assert.equal(blobs.created[0].blob.type, 'image/svg+xml');
  assert.deepEqual(await blobBytes(blobs.created[0]), new TextEncoder().encode(text));
  shim.unmount();
  assert.deepEqual(blobs.revoked, [blobs.created[0].url]);
});

test('ArrayBuffer and byte views are accepted without including surrounding buffer bytes', async (t) => {
  for (const mode of ['array-buffer', 'data-view']) {
    await t.test(mode, async (t2) => {
      const blobs = trackBlobs(t2);
      const bytes = new Uint8Array(MINIMAL_SVG);
      let data;
      let expected;
      if (mode === 'array-buffer') {
        data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        expected = new Uint8Array(data);
      } else {
        const padded = new Uint8Array(bytes.byteLength + 7);
        padded.set(bytes, 3);
        data = new DataView(padded.buffer, 3, bytes.byteLength);
        expected = bytes;
      }
      const { shim } = mountBody(t2, { kind: 'bytes', data });
      await waitForIframe(shim);
      assert.deepEqual(await blobBytes(blobs.created[0]), expected);
      shim.unmount();
    });
  }
});

test('gzip SVG is inflated before rendering and invalid/oversized data fails safely', async (t) => {
  await t.test('valid gzip', async (t2) => {
    const blobs = trackBlobs(t2);
    const compressed = new Uint8Array(gzipSync(MINIMAL_SVG));
    const { shim } = mountBody(t2, { kind: 'bytes', data: compressed });
    const iframe = await waitForIframe(shim);
    assert.equal(blobs.created.length, 1);
    assert.deepEqual(await blobBytes(blobs.created[0]), new Uint8Array(MINIMAL_SVG));
    assert.equal(iframe.props.sandbox, 'allow-scripts');
    shim.unmount();
    assert.deepEqual(blobs.revoked, [blobs.created[0].url]);
  });

  await t.test('invalid gzip', async (t2) => {
    const blobs = trackBlobs(t2);
    const compressed = new Uint8Array(gzipSync(MINIMAL_SVG).subarray(0, -10));
    const { shim } = mountBody(t2, { kind: 'bytes', data: compressed });
    await waitForAlert(shim, MESSAGES.gzipInvalid);
    assert.equal(blobs.created.length, 0);
  });

  await t.test('over 64 MiB inflated', async (t2) => {
    const blobs = trackBlobs(t2);
    const compressed = new Uint8Array(gzipSync(Buffer.alloc(64 * 1024 * 1024 + 1), { level: 1 }));
    const { shim } = mountBody(t2, { kind: 'bytes', data: compressed });
    await waitForAlert(shim, MESSAGES.tooLarge, { timeout: 15000 });
    assert.equal(blobs.created.length, 0);
  });
});

test('common SVG damage is repaired and marked without altering the original input object', async (t) => {
  await t.test('mismatched/missing close from old broken fixture', async (t2) => {
    const blobs = trackBlobs(t2);
    const input = new Uint8Array(BROKEN_SVG);
    const before = input.slice();
    const { shim } = mountBody(t2, { kind: 'bytes', data: input });
    await waitForIframe(shim);
    assert.notEqual(findNode(shim, (node) => node.props?.['data-svg-repaired'] === 'true'), undefined);
    const repaired = await blobText(blobs.created[0]);
    assert.match(repaired, /<circle[^>]*>\s*<\/circle>/);
    assert.match(repaired, /<\/svg>\s*$/);
    assert.equal(repaired.includes('parsererror'), false);
    assert.deepEqual(input, before);
    shim.unmount();
  });

  await t.test('truncated attribute value and unclosed tags', async (t2) => {
    const blobs = trackBlobs(t2);
    const { shim } = mountBody(t2, { kind: 'bytes', data: new Uint8Array(TRUNCATED_SVG) });
    await waitForIframe(shim);
    const repaired = await blobText(blobs.created[0]);
    assert.match(repaired, /stroke="#0f766e"/);
    assert.match(repaired, /<\/circle><\/svg>$/);
    assert.match(repaired, /截断文件也能修复/);
    assert.notEqual(findNode(shim, (node) => node.props?.['data-svg-repaired'] === 'true'), undefined);
  });

  await t.test('unquoted attributes, bare ampersand, stray close and trailing junk', async (t2) => {
    const blobs = trackBlobs(t2);
    const { shim } = mountBody(t2, { kind: 'bytes', data: new Uint8Array(DIRTY_SVG) });
    await waitForIframe(shim);
    const repaired = await blobText(blobs.created[0]);
    assert.match(repaired, /<rect x="0" y="0"/);
    assert.match(repaired, /修复 &amp; 继续显示/);
    assert.equal(repaired.includes('trailing junk'), false);
    assert.match(repaired, /<\/svg>$/);
  });

  await t.test('illegal XML control characters and bare ampersands', async (t2) => {
    const blobs = trackBlobs(t2);
    const text = '<svg xmlns="http://www.w3.org/2000/svg"><text>ok\u0001\u0000 & done</text></svg>';
    const { shim } = mountBody(t2, { kind: 'text', text });
    await waitForIframe(shim);
    const repaired = await blobText(blobs.created[0]);
    assert.equal(repaired.includes('\u0001'), false);
    assert.equal(repaired.includes('\u0000'), false);
    assert.match(repaired, /ok &amp; done/);
  });

  await t.test('non-UTF-8 bytes are decoded with a fallback and re-encoded as UTF-8', async (t2) => {
    const blobs = trackBlobs(t2);
    const prefix = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><text>');
    const gbText = Uint8Array.from([0xd6, 0xd0, 0xce, 0xc4]);
    const suffix = new TextEncoder().encode('</text></svg>');
    const bytes = new Uint8Array(prefix.length + gbText.length + suffix.length);
    bytes.set(prefix, 0);
    bytes.set(gbText, prefix.length);
    bytes.set(suffix, prefix.length + gbText.length);
    const { shim } = mountBody(t2, { kind: 'bytes', data: bytes });
    await waitForIframe(shim);
    const repaired = await blobText(blobs.created[0]);
    assert.match(repaired, /中文/);
    assert.notEqual(findNode(shim, (node) => node.props?.['data-svg-repaired'] === 'true'), undefined);
  });

  await t.test('unrecoverable document reports a readable alert and creates no URL', async (t2) => {
    const blobs = trackBlobs(t2);
    const { shim } = mountBody(t2, { kind: 'text', text: '<svg' });
    await waitForAlert(shim, MESSAGES.repairFailed);
    assert.equal(blobs.created.length, 0);
    assert.equal(findNode(shim, (node) => node.type === 'iframe'), undefined);
  });
});

test('renderer content is loaded through the injected loader and is reloadable', async (t) => {
  const blobs = trackBlobs(t);
  let revision = 1;
  const events = { loaded: [], failed: 0, reload: 0 };
  let loadCalls = 0;
  const loadSvg = async (request) => {
    loadCalls += 1;
    if (request.revision === 1) {
      return { content: { kind: 'bytes', data: new Uint8Array(MINIMAL_SVG) }, version: 'version-1' };
    }
    return {
      content: { kind: 'text', text: '<svg xmlns="http://www.w3.org/2000/svg"><text id="second">第二版</text></svg>' },
      version: 'version-2',
    };
  };
  const content = {
    kind: 'renderer',
    revision,
    loaded: (version) => events.loaded.push(version),
    failed: () => { events.failed += 1; },
    reload: () => { events.reload += 1; },
  };
  const { shim, props } = mountBody(t, content, { loadSvg, resourceAddress: 'dsh-resource://file/session/s1/a.svg' });
  const first = await waitForIframe(shim);
  assert.deepEqual(await blobBytes(blobs.created[0]), new Uint8Array(MINIMAL_SVG));
  assert.deepEqual(events.loaded, ['version-1']);
  assert.equal(events.failed, 0);

  revision = 2;
  shim.update({ ...props, content: { ...content, revision } });
  const second = await waitForIframe(shim);
  assert.notEqual(second.props.src, first.props.src);
  assert.match(await blobText(blobs.created[1]), /第二版/);
  assert.deepEqual(events.loaded, ['version-1', 'version-2']);
  assert.equal(loadCalls, 2);
  assert.deepEqual(blobs.revoked, [first.props.src]);
});

test('renderer failures and missing loaders fail closed and call failed()', async (t) => {
  for (const [name, loadSvg, expected] of [
    ['missing loader', undefined, MESSAGES.rendererUnavailable],
    ['loader rejection', async () => { throw Object.assign(new Error('offline'), { userMessage: MESSAGES.rendererFailed }); }, MESSAGES.rendererFailed],
    ['loader bad result', async () => ({ nope: true }), MESSAGES.rendererFailed],
  ]) {
    await t.test(name, async (t2) => {
      const blobs = trackBlobs(t2);
      let failed = 0;
      const content = {
        kind: 'renderer', revision: 1,
        loaded: () => { throw new Error('must not report loaded'); },
        failed: () => { failed += 1; },
        reload: () => {},
      };
      const extra = loadSvg === undefined ? {} : { loadSvg };
      const { shim } = mountBody(t2, content, extra);
      await waitForAlert(shim, expected);
      assert.equal(failed, 1);
      assert.equal(blobs.created.length, 0);
    });
  }
});

test('workspace renderer loader decodes session addresses and reports the source version', async (t) => {
  const calls = [];
  const remote = {
    readBytes: async (...args) => {
      calls.push(args);
      return {
        ok: true,
        value: { data: new Uint8Array(MINIMAL_SVG), version: 'v42' },
      };
    },
  };
  const shim = createReactShim();
  const plugin = loadPlugin(shim.React);
  const { slots, disposers } = registerPlugin(plugin, { remote, onInject: () => {} });
  t.after(() => {
    for (const dispose of disposers) dispose();
    shim.unmount();
  });
  const injected = slots[0].options.inject();
  const controller = new AbortController();
  const loaded = await injected.loadSvg({
    revision: 1,
    resourceAddress: 'dsh-resource://file/session/s%201//dir/a%20b.svg?host=dev-01&ignored=1',
    signal: controller.signal,
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 's 1');
  assert.deepEqual(calls[0][1], { path: '/dir/a b.svg', hostId: 'dev-01' });
  assert.deepEqual(calls[0][2], {});
  assert.equal(calls[0][3], controller.signal);
  assert.equal(loaded.content.kind, 'bytes');
  assert.equal(loaded.version, 'v42');
  assert.deepEqual(new Uint8Array(loaded.content.data), new Uint8Array(MINIMAL_SVG));

  const local = await injected.loadSvg({
    revision: 1,
    resourceAddress: 'dsh-resource://file/session/s%201//dir/a%20b.svg?ignored=1',
    signal: controller.signal,
  });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1][1], { path: '/dir/a b.svg' });
  assert.equal(local.version, 'v42');

  const failure = await slots[0].options.inject().loadSvg({
    revision: 2,
    resourceAddress: 'dsh-resource://file/absolute/C:/x.svg',
    signal: controller.signal,
  }).then(() => undefined, (error) => error);
  assert.equal(failure.userMessage, MESSAGES.rendererFailed);
});

test('unsupported content forms still fail closed with the existing message', async (t) => {
  const blobs = trackBlobs(t);
  for (const content of [
    undefined,
    { kind: 'future-mode', revision: 1 },
    { kind: 'bytes', data: null },
    { kind: 'text', text: 42 },
  ]) {
    const { shim } = mountBody(t, content);
    await waitForAlert(shim, MESSAGES.notBytes);
    shim.unmount();
  }
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(blobs.created.length, 0);
});

test('Blob URL creation failure keeps the existing alert and does not leak', async (t) => {
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  const revoked = [];
  URL.createObjectURL = () => {
    throw new Error('createObjectURL unavailable');
  };
  URL.revokeObjectURL = (url) => revoked.push(url);
  t.after(() => {
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
  });

  const { shim } = mountBody(t, { kind: 'bytes', data: new Uint8Array(MINIMAL_SVG) });
  await waitForAlert(shim, MESSAGES.url);
  assert.deepEqual(revoked, []);
});

test('a pending compressed frame is cancelled when content is replaced or unmounted', async (t) => {
  const blobs = trackBlobs(t);
  const compressed = new Uint8Array(gzipSync(MINIMAL_SVG));
  const { shim, props } = mountBody(t, { kind: 'bytes', data: compressed });
  const replacement = new TextEncoder().encode(
    '<svg xmlns="http://www.w3.org/2000/svg"><rect id="replacement" width="2" height="2"/></svg>',
  );
  shim.update({ ...props, content: { kind: 'bytes', data: replacement } });
  const iframe = await waitForIframe(shim);
  assert.equal(blobs.created.length, 1);
  assert.deepEqual(await blobBytes(blobs.created[0]), replacement);
  assert.equal(iframe.props.src, blobs.created[0].url);

  const second = createReactShim();
  const plugin = loadPlugin(second.React);
  const { slots } = registerPlugin(plugin);
  second.mount(slots[0].component, { content: { kind: 'bytes', data: compressed } });
  second.unmount();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(blobs.created.length, 1, 'unmounted decompression must not create a URL');

  shim.unmount();
  assert.deepEqual(blobs.revoked, [blobs.created[0].url]);
});

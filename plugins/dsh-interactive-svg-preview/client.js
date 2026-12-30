window.__ModuleLoader__.load({
  id: 'dsh-interactive-svg-preview',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const PREVIEW_ID = 'dsh-interactive-svg-preview/svg';
    const RENDERER_PREVIEW_ID = 'dsh-interactive-svg-preview/svg-renderer';
    const MEDIA_TYPE = 'image/svg+xml';
    const FRAME_NAME = 'dsh-sidebar-interactive-svg';
    const FIND_CHANNEL = 'dsh-interactive-svg-preview/find';
    const MAX_INFLATED_BYTES = 64 * 1024 * 1024;
    const MESSAGES = {
      notBytes: '当前文件不是可读取的 SVG 字节内容。',
      loading: '正在准备交互式 SVG…',
      url: '无法创建交互式 SVG 的文档地址。',
      empty: 'SVG 文件内容为空。',
      notSvg: '当前文件不是可识别的 SVG 文档。',
      gzipInvalid: '无法解压 SVGZ 文件：压缩数据无效。',
      gzipUnavailable: '当前运行环境不支持解压 SVGZ 文件。',
      tooLarge: '解压后的 SVG 文件过大（上限 64 MiB）。',
      repairFailed: 'SVG 文档已损坏，自动修复失败，无法显示。',
      rendererUnavailable: '当前宿主未提供 SVG 自加载能力，无法读取该内容。',
      rendererFailed: '无法读取当前 SVG 内容。',
      findState: '查找',
    };

    const styles = {
      root: {
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        minHeight: '280px',
        background: 'var(--dsw-alias-bg-base, #f4f5f7)',
        color: 'var(--dsw-alias-label-primary, #0f172a)',
        font: '13px/1.5 system-ui, sans-serif',
      },
      toolbar: {
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '6px',
        padding: '6px 8px',
        borderBottom: '1px solid var(--dsw-alias-border, #d7dce4)',
        background: 'var(--dsw-alias-bg-base, #f4f5f7)',
      },
      button: {
        border: '1px solid var(--dsw-alias-border, #cbd5e1)',
        borderRadius: '6px',
        padding: '3px 8px',
        background: 'var(--dsw-alias-bg-base, #ffffff)',
        color: 'inherit',
        font: 'inherit',
        cursor: 'pointer',
      },
      buttonActive: {
        borderColor: '#0f766e',
        background: '#ccfbf1',
        color: '#134e4a',
      },
      zoomGroup: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
      },
      zoomValue: {
        minWidth: '42px',
        textAlign: 'center',
        fontVariantNumeric: 'tabular-nums',
      },
      panel: {
        padding: '8px 10px',
        borderBottom: '1px solid var(--dsw-alias-border, #d7dce4)',
        background: 'var(--dsw-alias-bg-base, #f8fafc)',
      },
      notice: {
        padding: '6px 10px',
        background: '#fef3c7',
        color: '#78350f',
        borderBottom: '1px solid #fde68a',
      },
      warning: {
        padding: '6px 10px',
        background: '#fee2e2',
        color: '#7f1d1d',
        borderBottom: '1px solid #fca5a5',
      },
      row: {
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '6px',
      },
      hint: {
        margin: '4px 0 6px',
        color: 'var(--dsw-alias-label-secondary, #475569)',
        font: '12px/1.5 system-ui, sans-serif',
      },
      input: {
        border: '1px solid var(--dsw-alias-border, #cbd5e1)',
        borderRadius: '6px',
        padding: '3px 6px',
        font: 'inherit',
        color: 'inherit',
        background: 'var(--dsw-alias-bg-base, #ffffff)',
      },
      editor: {
        boxSizing: 'border-box',
        width: '100%',
        minHeight: '260px',
        flex: '1',
        resize: 'vertical',
        border: '1px solid var(--dsw-alias-border, #cbd5e1)',
        borderRadius: '6px',
        padding: '8px',
        font: '12px/1.5 ui-monospace, SFMono-Regular, Consolas, monospace',
        color: 'inherit',
        background: 'var(--dsw-alias-bg-base, #ffffff)',
      },
      viewport: {
        position: 'relative',
        flex: '1',
        minHeight: '240px',
        overflow: 'auto',
      },
      stage: {
        position: 'relative',
        minWidth: '100%',
      },
      frame: {
        position: 'absolute',
        top: 0,
        left: 0,
        display: 'block',
        width: '100%',
        height: '100%',
        minHeight: '240px',
        border: 'none',
        background: 'var(--dsw-alias-bg-base, #f4f5f7)',
        transformOrigin: 'top left',
      },
      status: {
        margin: 0,
        padding: '12px',
        color: 'var(--dsw-alias-label-secondary, #64748b)',
        font: '13px/1.6 system-ui, sans-serif',
      },
    };

    function status(message, role, extra) {
      return h('p', { style: styles.status, role, ...(extra || {}) }, message);
    }

    function localName(name) {
      const colon = name.indexOf(':');
      return colon >= 0 ? name.slice(colon + 1) : name;
    }

    function isArrayBuffer(data) {
      return data instanceof ArrayBuffer || Object.prototype.toString.call(data) === '[object ArrayBuffer]';
    }

    function byteView(data) {
      if (data instanceof Uint8Array) return data;
      if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      if (isArrayBuffer(data)) return new Uint8Array(data);
      return undefined;
    }

    /** Read only the content forms the document preview contract can deliver. */
    function sourceOf(content) {
      if (content?.kind === 'text' && typeof content.text === 'string') {
        return { kind: 'text', token: content.text, value: content.text };
      }
      if (content?.kind !== 'bytes') return undefined;
      const data = content.data;
      if (byteView(data) !== undefined) return { kind: 'bytes', token: data, value: data };
      return undefined;
    }

    function toBytes(source) {
      if (source.kind === 'text') {
        if (typeof TextEncoder !== 'function') return { error: MESSAGES.notBytes };
        return { bytes: new TextEncoder().encode(source.value) };
      }
      const view = byteView(source.value);
      return view === undefined ? { error: MESSAGES.notBytes } : { bytes: view };
    }

    function encodeText(text) {
      if (typeof TextEncoder !== 'function') return undefined;
      return new TextEncoder().encode(text);
    }

    /** Decode only the tab's file address; no paths are resolved in this browser module. */
    function sessionFileFromAddress(address) {
      if (typeof address !== 'string' || !address.startsWith('dsh-resource://file/')) return undefined;
      try {
        const end = address.search(/[?#]/);
        const parts = address.slice('dsh-resource://file/'.length, end === -1 ? undefined : end).split('/');
        if (parts[0] !== 'session' || !parts[1] || parts.length < 3) return undefined;
        const queryStart = address.indexOf('?');
        const queryEnd = queryStart === -1 ? -1 : address.indexOf('#', queryStart);
        const query = queryStart === -1 ? '' : address.slice(queryStart + 1, queryEnd === -1 ? undefined : queryEnd);
        const hostId = new URLSearchParams(query).get('host') || undefined;
        return {
          sessionId: decodeURIComponent(parts[1]),
          path: parts.slice(2).map((part) => decodeURIComponent(part)).join('/'),
          ...(hostId ? { hostId } : {}),
        };
      } catch {
        return undefined;
      }
    }

    function fileNameFor(address) {
      const file = sessionFileFromAddress(address);
      const source = file?.path || 'preview.svg';
      const base = source.slice(source.replace(/\\/g, '/').lastIndexOf('/') + 1);
      if (/\.svg$/i.test(base)) return base;
      if (/\.svg\.gz$/i.test(base)) return `${base.slice(0, -7)}.svg`;
      if (/\.svgz$/i.test(base)) return `${base.slice(0, -5)}.svg`;
      return base ? `${base}.svg` : 'preview.svg';
    }

    function isLegalXmlChar(char) {
      const code = char.codePointAt(0);
      return code === 0x9 || code === 0xa || code === 0xd
        || (code >= 0x20 && code <= 0xd7ff)
        || (code >= 0xe000 && code <= 0xfffd)
        || (code >= 0x10000 && code <= 0x10ffff);
    }

    function hasIllegalXmlChars(text) {
      for (const char of text) {
        if (!isLegalXmlChar(char)) return true;
      }
      return false;
    }

    function removeIllegalXmlChars(text) {
      let result = '';
      for (const char of text) {
        if (char !== '\uFEFF' && isLegalXmlChar(char)) result += char;
      }
      return result;
    }

    function validXmlValue(value, attribute) {
      if (attribute && value.includes('<')) return false;
      if (!attribute && value.includes(']]>')) return false;
      for (let index = 0; index < value.length; index += 1) {
        if (value[index] !== '&') continue;
        const entity = /^&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9A-Fa-f]+);/.exec(value.slice(index));
        if (!entity) return false;
        index += entity[0].length - 1;
      }
      return true;
    }

    function escapeBareAmpersands(text) {
      return text.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9A-Fa-f]+);)/g, '&amp;');
    }

    /**
     * Lightweight XML well-formedness check for SVG. It is deliberately not a
     * whitelist of SVG elements: any descendant name is accepted.
     */
    function scanXml(source) {
      const text = source.replace(/^\uFEFF/, '');
      if (hasIllegalXmlChars(text)) return { ok: false, kind: 'malformed', reason: 'illegal-characters' };
      let index = 0;
      const stack = [];
      let sawRoot = false;
      let rootClosed = false;
      const fail = (reason) => ({ ok: false, kind: 'malformed', reason });

      while (index < text.length) {
        if (text[index] !== '<') {
          const next = text.indexOf('<', index);
          const end = next < 0 ? text.length : next;
          const chunk = text.slice(index, end);
          if (!sawRoot || rootClosed || stack.length === 0) {
            if (chunk.trim() !== '') return fail('text-outside-root');
          } else if (!validXmlValue(chunk, false)) {
            return fail('invalid-text');
          }
          index = end;
          continue;
        }

        if (text.startsWith('<!--', index)) {
          const end = text.indexOf('-->', index + 4);
          if (end < 0) return fail('unclosed-comment');
          index = end + 3;
          continue;
        }
        if (text.startsWith('<![CDATA[', index)) {
          if (stack.length === 0) return fail('cdata-outside-root');
          const end = text.indexOf(']]>', index + 9);
          if (end < 0) return fail('unclosed-cdata');
          index = end + 3;
          continue;
        }
        if (text.slice(index, index + 9).toUpperCase() === '<!DOCTYPE') {
          if (sawRoot) return fail('doctype-after-root');
          let cursor = index + 9;
          let quote;
          let brackets = 0;
          let closed = false;
          for (; cursor < text.length; cursor += 1) {
            const char = text[cursor];
            if (quote !== undefined) {
              if (char === quote) quote = undefined;
            } else if (char === '"' || char === "'") {
              quote = char;
            } else if (char === '[') {
              brackets += 1;
            } else if (char === ']') {
              brackets -= 1;
            } else if (char === '>' && brackets <= 0) {
              closed = true;
              break;
            }
          }
          if (!closed) return fail('unclosed-doctype');
          index = cursor + 1;
          continue;
        }
        if (text.startsWith('<?', index)) {
          const end = text.indexOf('?>', index + 2);
          if (end < 0) return fail('unclosed-pi');
          index = end + 2;
          continue;
        }
        if (text.startsWith('</', index)) {
          let cursor = index + 2;
          while (/\s/.test(text[cursor] || '')) cursor += 1;
          const start = cursor;
          while (cursor < text.length && !/[\s/>]/.test(text[cursor])) cursor += 1;
          const name = text.slice(start, cursor);
          while (/\s/.test(text[cursor] || '')) cursor += 1;
          if (!name || text[cursor] !== '>' || stack.length === 0 || stack[stack.length - 1] !== name) {
            return fail('mismatched-close');
          }
          stack.pop();
          index = cursor + 1;
          if (stack.length === 0) rootClosed = true;
          continue;
        }

        let cursor = index + 1;
        const nameStart = cursor;
        while (cursor < text.length && !/[\s/>]/.test(text[cursor])) cursor += 1;
        const name = text.slice(nameStart, cursor);
        if (!/^[A-Za-z_][\w.:-]*$/.test(name)) return fail('invalid-tag');
        if (!sawRoot) {
          if (localName(name) !== 'svg') return { ok: false, kind: 'not-svg' };
          sawRoot = true;
        } else if (stack.length === 0 && rootClosed) {
          return fail('multiple-roots');
        }

        let selfClosing = false;
        let closed = false;
        while (cursor < text.length) {
          while (/\s/.test(text[cursor] || '')) cursor += 1;
          if (cursor >= text.length) break;
          if (text[cursor] === '>') {
            closed = true;
            cursor += 1;
            break;
          }
          if (text[cursor] === '/' && text[cursor + 1] === '>') {
            selfClosing = true;
            closed = true;
            cursor += 2;
            break;
          }
          const attrStart = cursor;
          while (cursor < text.length && !/[\s=/>]/.test(text[cursor])) cursor += 1;
          if (cursor === attrStart) return fail('invalid-attribute');
          while (/\s/.test(text[cursor] || '')) cursor += 1;
          if (text[cursor] !== '=') return fail('missing-attribute-value');
          cursor += 1;
          while (/\s/.test(text[cursor] || '')) cursor += 1;
          const quote = text[cursor];
          if (quote !== '"' && quote !== "'") return fail('unquoted-attribute');
          cursor += 1;
          const valueStart = cursor;
          const end = text.indexOf(quote, cursor);
          if (end < 0) return fail('unclosed-attribute');
          if (!validXmlValue(text.slice(valueStart, end), true)) return fail('invalid-attribute-value');
          cursor = end + 1;
        }
        if (!closed) return fail('unclosed-tag');
        if (selfClosing) {
          if (stack.length === 0) rootClosed = true;
        } else {
          stack.push(name);
        }
        index = cursor;
      }

      if (!sawRoot) return { ok: false, kind: 'not-svg' };
      if (!rootClosed || stack.length !== 0) return fail('unclosed-root');
      return { ok: true };
    }

    function looksLikeSvg(text) {
      let rest = text.replace(/^\uFEFF/, '').trimStart();
      for (;;) {
        if (rest.startsWith('<?')) {
          const end = rest.indexOf('?>');
          if (end < 0) return false;
          rest = rest.slice(end + 2).trimStart();
        } else if (rest.startsWith('<!--')) {
          const end = rest.indexOf('-->');
          if (end < 0) return false;
          rest = rest.slice(end + 3).trimStart();
        } else if (/^<!DOCTYPE\b/i.test(rest)) {
          let quote;
          let brackets = 0;
          let index = 9;
          for (; index < rest.length; index += 1) {
            const char = rest[index];
            if (quote !== undefined) {
              if (char === quote) quote = undefined;
            } else if (char === '"' || char === "'") {
              quote = char;
            } else if (char === '[') {
              brackets += 1;
            } else if (char === ']') {
              brackets -= 1;
            } else if (char === '>' && brackets <= 0) {
              index += 1;
              break;
            }
          }
          rest = rest.slice(index).trimStart();
        } else {
          break;
        }
      }
      return /^<(?:[A-Za-z_][\w.-]*:)?svg(?=[\s/>])/i.test(rest);
    }

    function decodeMarkup(bytes) {
      if (typeof TextDecoder !== 'function') {
        return { text: undefined, hadErrors: false, transcoded: false, notes: [] };
      }
      const start = bytes.byteLength >= 2 ? ((bytes[0] << 8) | bytes[1]) : undefined;
      let encoding = 'utf-8';
      let offset = 0;
      if (start === 0xfeff) {
        encoding = 'utf-16be';
        offset = 2;
      } else if (start === 0xfffe) {
        encoding = 'utf-16le';
        offset = 2;
      } else if (start === 0x3c00) {
        encoding = 'utf-16le';
      } else if (start === 0x003c) {
        encoding = 'utf-16be';
      } else {
        const head = new TextDecoder('latin1').decode(bytes.subarray(0, 256));
        const declared = /<\?xml[^>]*\bencoding\s*=\s*["']([^"']+)["']/i.exec(head)?.[1];
        if (declared) encoding = declared;
      }
      try {
        return {
          text: new TextDecoder(encoding, { fatal: true }).decode(bytes.subarray(offset)),
          hadErrors: false,
          transcoded: false,
          notes: [],
        };
      } catch {
        for (const fallback of ['utf-8', 'gb18030']) {
          if (fallback === encoding.toLowerCase()) continue;
          try {
            return {
              text: new TextDecoder(fallback, { fatal: true }).decode(bytes),
              hadErrors: false,
              transcoded: true,
              notes: ['encoding'],
            };
          } catch {
            // Try the next candidate.
          }
        }
        let text;
        try {
          text = new TextDecoder('utf-8').decode(bytes);
        } catch {
          text = new TextDecoder().decode(bytes);
        }
        return { text, hadErrors: true, transcoded: true, notes: ['encoding'] };
      }
    }

    function domAcceptsSvg(text) {
      if (typeof DOMParser !== 'function') return true;
      try {
        const document = new DOMParser().parseFromString(text, 'image/svg+xml');
        return document.documentElement?.localName === 'svg';
      } catch {
        return false;
      }
    }

    function findSvgRootStart(source) {
      let cursor = 0;
      while (cursor < source.length) {
        const open = source.indexOf('<', cursor);
        if (open < 0) return -1;
        if (source.startsWith('<!--', open)) {
          const end = source.indexOf('-->', open + 4);
          if (end < 0) return -1;
          cursor = end + 3;
          continue;
        }
        if (source.startsWith('<?', open)) {
          const end = source.indexOf('?>', open + 2);
          if (end < 0) return -1;
          cursor = end + 2;
          continue;
        }
        if (source.slice(open, open + 9).toUpperCase() === '<!DOCTYPE') {
          let quote;
          let brackets = 0;
          let index = open + 9;
          for (; index < source.length; index += 1) {
            const char = source[index];
            if (quote !== undefined) {
              if (char === quote) quote = undefined;
            } else if (char === '"' || char === "'") {
              quote = char;
            } else if (char === '[') {
              brackets += 1;
            } else if (char === ']') {
              brackets -= 1;
            } else if (char === '>' && brackets <= 0) {
              break;
            }
          }
          if (index >= source.length) return -1;
          cursor = index + 1;
          continue;
        }
        if (/^<(?:[A-Za-z_][\w.-]*:)?svg(?=[\s/>])/i.test(source.slice(open))) return open;
        const next = source.indexOf('>', open + 1);
        if (next < 0) return -1;
        cursor = next + 1;
      }
      return -1;
    }

    /**
     * Tolerant repair for common truncation, missing quotes, bare ampersands,
     * illegal characters, mismatched/absent closing tags and trailing junk.
     * It never runs for a structurally valid document.
     */
    function repairSvgText(input) {
      const source = removeIllegalXmlChars(String(input));
      const rootStart = findSvgRootStart(source);
      if (rootStart < 0) return undefined;
      const stack = [];
      const parts = [];
      const notes = new Set();
      let index = rootStart;
      let rootSeen = false;
      let rootClosed = false;

      while (index < source.length) {
        if (source[index] !== '<') {
          const next = source.indexOf('<', index);
          const end = next < 0 ? source.length : next;
          let chunk = source.slice(index, end);
          if (!rootSeen || rootClosed || stack.length === 0) {
            if (chunk.trim() !== '') notes.add('outside-content');
          } else {
            const escaped = escapeBareAmpersands(chunk);
            if (escaped !== chunk) notes.add('escaped-ampersands');
            chunk = escaped;
            parts.push(chunk);
          }
          index = end;
          continue;
        }
        if (source.startsWith('<!--', index)) {
          const end = source.indexOf('-->', index + 4);
          if (!rootSeen || rootClosed) {
            index = end < 0 ? source.length : end + 3;
            continue;
          }
          if (end < 0) {
            parts.push(`${source.slice(index)}-->`);
            notes.add('closed-comment');
            index = source.length;
          } else {
            parts.push(source.slice(index, end + 3));
            index = end + 3;
          }
          continue;
        }
        if (source.startsWith('<![CDATA[', index)) {
          if (!rootSeen || rootClosed) {
            index = source.length;
            continue;
          }
          const end = source.indexOf(']]>', index + 9);
          if (end < 0) {
            parts.push(`${source.slice(index)}]]>`);
            notes.add('closed-cdata');
            index = source.length;
          } else {
            parts.push(source.slice(index, end + 3));
            index = end + 3;
          }
          continue;
        }
        if (source.slice(index, index + 9).toUpperCase() === '<!DOCTYPE') {
          const end = source.indexOf('>', index + 9);
          index = end < 0 ? source.length : end + 1;
          continue;
        }
        if (source.startsWith('<?', index)) {
          const end = source.indexOf('?>', index + 2);
          index = end < 0 ? source.length : end + 2;
          continue;
        }
        if (source.startsWith('</', index)) {
          let cursor = index + 2;
          while (/\s/.test(source[cursor] || '')) cursor += 1;
          const start = cursor;
          while (cursor < source.length && !/[\s/>]/.test(source[cursor])) cursor += 1;
          const name = source.slice(start, cursor);
          const gt = source.indexOf('>', cursor);
          const next = gt < 0 ? source.length : gt + 1;
          if (rootClosed) {
            index = next;
            continue;
          }
          let match = -1;
          for (let at = stack.length - 1; at >= 0; at -= 1) {
            if (stack[at] === name) {
              match = at;
              break;
            }
          }
          if (match < 0) {
            if (name !== 'svg') notes.add('dropped-stray-close');
            index = next;
            continue;
          }
          for (let at = stack.length - 1; at > match; at -= 1) {
            parts.push(`</${stack[at]}>`);
            notes.add('auto-closed-tags');
          }
          parts.push(`</${name}>`);
          stack.length = match;
          if (stack.length === 0) rootClosed = true;
          index = next;
          continue;
        }
        if (source.startsWith('<!', index)) {
          const end = source.indexOf('>', index + 2);
          index = end < 0 ? source.length : end + 1;
          continue;
        }

        let cursor = index + 1;
        const nameStart = cursor;
        while (cursor < source.length && !/[\s/>]/.test(source[cursor])) cursor += 1;
        const name = source.slice(nameStart, cursor);
        if (!/^[A-Za-z_][\w.:-]*$/.test(name)) {
          if (rootSeen && !rootClosed && stack.length > 0) {
            parts.push('&lt;');
            notes.add('escaped-markup');
            index += 1;
            continue;
          }
          index += 1;
          continue;
        }
        if (rootClosed) {
          const end = source.indexOf('>', cursor);
          index = end < 0 ? source.length : end + 1;
          continue;
        }
        rootSeen = true;
        const attrs = [];
        let selfClosing = false;
        let closed = false;
        while (cursor < source.length) {
          while (/\s/.test(source[cursor] || '')) cursor += 1;
          if (cursor >= source.length) break;
          if (source[cursor] === '>') {
            closed = true;
            cursor += 1;
            break;
          }
          if (source[cursor] === '/' && source[cursor + 1] === '>') {
            selfClosing = true;
            closed = true;
            cursor += 2;
            break;
          }
          const attrStart = cursor;
          while (cursor < source.length && !/[\s=/>]/.test(source[cursor])) cursor += 1;
          let attrName = source.slice(attrStart, cursor);
          if (!attrName) {
            notes.add('repaired-attributes');
            cursor += 1;
            continue;
          }
          attrName = attrName.replace(/^["']|["']$/g, '');
          while (/\s/.test(source[cursor] || '')) cursor += 1;
          let value = '';
          if (source[cursor] === '=') {
            cursor += 1;
            while (/\s/.test(source[cursor] || '')) cursor += 1;
            const quote = source[cursor];
            if (quote === '"' || quote === "'") {
              cursor += 1;
              const valueStart = cursor;
              while (cursor < source.length && source[cursor] !== quote && source[cursor] !== '<') cursor += 1;
              value = source.slice(valueStart, cursor);
              if (source[cursor] === quote) cursor += 1;
              else {
                value = value.trimEnd();
                notes.add('closed-attributes');
              }
            } else {
              const valueStart = cursor;
              while (cursor < source.length && !/[\s><]/.test(source[cursor])) cursor += 1;
              value = source.slice(valueStart, cursor);
              if (value.endsWith('/') && source[cursor] === '>') {
                value = value.slice(0, -1);
                selfClosing = true;
              }
              notes.add('quoted-attributes');
            }
          } else {
            notes.add('repaired-attributes');
          }
          const cleaned = escapeBareAmpersands(value).replace(/</g, '&lt;').replace(/"/g, '&quot;');
          attrName = attrName.replace(/[^A-Za-z0-9_.:-]/g, '');
          if (attrName) attrs.push(` ${attrName}="${cleaned}"`);
        }
        if (!closed) notes.add('closed-truncated-tags');
        const tagName = localName(name).toLowerCase();
        parts.push(`<${name}${attrs.join('')}${selfClosing ? '/>' : '>'}`);
        index = cursor;
        if (selfClosing) {
          if (stack.length === 0) rootClosed = true;
          continue;
        }
        stack.push(name);

        if (tagName === 'script' || tagName === 'style') {
          const close = new RegExp(`</(?:[A-Za-z_][\\w.-]*:)?${tagName}\\s*>`, 'i');
          const match = close.exec(source.slice(index));
          const contentEnd = match ? index + match.index : source.length;
          let content = source.slice(index, contentEnd);
          if (content.includes('<![CDATA[')) {
            if (content.lastIndexOf(']]>') < 0) {
              content += ']]>';
              notes.add('closed-cdata');
            }
            parts.push(content);
          } else if (content.includes('<') || /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9A-Fa-f]+);)/.test(content)) {
            parts.push(`<![CDATA[${content.split(']]>').join(']]]]><![CDATA[>')}]]>`);
            notes.add('wrapped-script-text');
          } else {
            parts.push(content);
          }
          if (match) {
            parts.push(match[0]);
            index += match.index + match[0].length;
          } else {
            parts.push(`</${tagName}>`);
            index = source.length;
            notes.add('auto-closed-tags');
          }
          stack.pop();
          if (stack.length === 0) rootClosed = true;
        }
      }

      if (!rootSeen) return undefined;
      if (!rootClosed || stack.length > 0) {
        for (let at = stack.length - 1; at >= 0; at -= 1) parts.push(`</${stack[at]}>`);
        notes.add('auto-closed-tags');
      }
      return { text: parts.join(''), notes: [...notes] };
    }

    function analyzeSvgText(text) {
      const scanned = scanXml(text);
      if (scanned.ok) return { ok: true };
      if (scanned.kind === 'not-svg') return { ok: false, kind: 'not-svg' };
      if (!looksLikeSvg(text) && !/<(?:[A-Za-z_][\w.-]*:)?svg(?=$|[\s/>])/i.test(text)) {
        return { ok: false, kind: 'not-svg' };
      }
      return { ok: false, kind: 'malformed' };
    }

    function finishPrepared(text, originalBytes, repaired, notes) {
      const bytes = repaired ? encodeText(text) : originalBytes;
      if (bytes === undefined) return { error: MESSAGES.notBytes };
      return {
        bytes,
        text,
        repaired,
        repairNotes: repaired ? [...new Set(notes || [])] : [],
      };
    }

    function prepareSvgText(text, originalBytes) {
      const analyzed = analyzeSvgText(text);
      let candidate = text;
      let repaired = false;
      const notes = [];
      if (analyzed.ok) {
        if (!domAcceptsSvg(candidate)) {
          const fixed = repairSvgText(candidate);
          if (!fixed) return { error: MESSAGES.repairFailed };
          candidate = fixed.text;
          repaired = true;
          notes.push(...fixed.notes);
          if (!analyzeSvgText(candidate).ok || !domAcceptsSvg(candidate)) return { error: MESSAGES.repairFailed };
        }
      } else if (analyzed.kind === 'not-svg') {
        return { error: MESSAGES.notSvg };
      } else {
        const fixed = repairSvgText(candidate);
        if (!fixed) return { error: MESSAGES.repairFailed };
        candidate = fixed.text;
        repaired = true;
        notes.push(...fixed.notes);
        if (!analyzeSvgText(candidate).ok || !domAcceptsSvg(candidate)) return { error: MESSAGES.repairFailed };
      }
      return finishPrepared(candidate, repaired ? undefined : originalBytes, repaired, notes);
    }

    async function inflateGzip(bytes) {
      const reader = new Blob([bytes])
        .stream()
        .pipeThrough(new DecompressionStream('gzip'))
        .getReader();
      const chunks = [];
      let total = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > MAX_INFLATED_BYTES) {
            await reader.cancel();
            const error = new Error('inflated SVG is too large');
            error.code = 'too-large';
            throw error;
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      const result = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return result;
    }

    async function prepareBytes(rawBytes) {
      let view = byteView(rawBytes);
      if (view === undefined) return { error: MESSAGES.notBytes };
      if (view.byteLength === 0) return { error: MESSAGES.empty };
      if (view.byteLength >= 2 && view[0] === 0x1f && view[1] === 0x8b) {
        if (typeof DecompressionStream !== 'function') return { error: MESSAGES.gzipUnavailable };
        try {
          view = await inflateGzip(view);
        } catch (error) {
          return { error: error && error.code === 'too-large' ? MESSAGES.tooLarge : MESSAGES.gzipInvalid };
        }
        if (view.byteLength === 0) return { error: MESSAGES.empty };
      }
      const decoded = decodeMarkup(view);
      if (decoded.text === undefined) {
        return { bytes: view, text: '', repaired: false, repairNotes: [] };
      }
      const analyzed = analyzeSvgText(decoded.text);
      if (analyzed.ok && !decoded.hadErrors && !decoded.transcoded && domAcceptsSvg(decoded.text)) {
        return { bytes: view, text: decoded.text, repaired: false, repairNotes: [] };
      }
      const result = prepareSvgText(decoded.text, view);
      if (result.error !== undefined) return result;
      const notes = [...(decoded.notes || []), ...result.repairNotes];
      if (decoded.hadErrors || decoded.transcoded) {
        return finishPrepared(result.text, undefined, true, notes);
      }
      return result;
    }

    function prepareText(rawText) {
      if (typeof rawText !== 'string') return { error: MESSAGES.notBytes };
      const bytes = encodeText(rawText);
      if (bytes === undefined) return { error: MESSAGES.notBytes };
      if (bytes.byteLength === 0) return { error: MESSAGES.empty };
      return prepareSvgText(rawText, bytes);
    }

    async function prepareRaw(raw) {
      if (raw.bytes !== undefined) return prepareBytes(raw.bytes);
      if (raw.text !== undefined) return prepareText(raw.text);
      return { error: MESSAGES.notBytes };
    }

    function normalizeLoadedResult(result) {
      if (result === null || result === undefined) return { error: MESSAGES.rendererFailed };
      if (typeof result === 'string') return { raw: { text: result }, version: undefined };
      if (byteView(result) !== undefined) return { raw: { bytes: result }, version: undefined };
      if (typeof result !== 'object') return { error: MESSAGES.rendererFailed };
      const version = typeof result.version === 'string' ? result.version : undefined;
      const content = result.content && typeof result.content === 'object' ? result.content : result;
      if (content.kind === 'bytes' && content.data !== undefined) return { raw: { bytes: content.data }, version };
      if (content.kind === 'text' && typeof content.text === 'string') return { raw: { text: content.text }, version };
      if (result.data !== undefined) return { raw: { bytes: result.data }, version };
      return { error: MESSAGES.rendererFailed };
    }

    function loadFromWorkspace(workspaceFiles, request) {
      if (!workspaceFiles || typeof workspaceFiles.readBytes !== 'function') {
        return Promise.reject(Object.assign(new Error('workspace reader unavailable'), {
          userMessage: MESSAGES.rendererUnavailable,
        }));
      }
      const file = sessionFileFromAddress(request.resourceAddress);
      if (!file) {
        return Promise.reject(Object.assign(new Error('unsupported resource address'), {
          userMessage: MESSAGES.rendererFailed,
        }));
      }
      const location = file.hostId ? { path: file.path, hostId: file.hostId } : { path: file.path };
      return Promise.resolve()
        .then(() => workspaceFiles.readBytes(file.sessionId, location, {}, request.signal))
        .then((result) => {
          if (request.signal && request.signal.aborted) throw new DOMException('aborted', 'AbortError');
          if (!result || result.ok !== true || !result.value || result.value.data === undefined) {
            throw Object.assign(new Error('workspace read failed'), { userMessage: MESSAGES.rendererFailed });
          }
          return {
            content: { kind: 'bytes', data: result.value.data },
            version: result.value.version,
          };
        });
    }

    /** Resolve bytes, text or renderer-owned loading into one prepared preview. */
    function usePreparedContent(content, loadSvg, resourceAddress) {
      const [state, setState] = React.useState({ status: 'loading' });
      const kind = content?.kind;
      const source = kind === 'bytes' || kind === 'text' ? sourceOf(content) : undefined;
      const revision = kind === 'renderer' ? content.revision : undefined;
      const token = source?.token;
      const invalid = !(kind === 'bytes' || kind === 'text' || kind === 'renderer')
        || ((kind === 'bytes' || kind === 'text') && source === undefined);

      React.useEffect(() => {
        if (invalid) return undefined;
        let active = true;
        const controller = new AbortController();
        const signal = controller.signal;
        const fail = (message) => {
          if (!active) return;
          try {
            content.failed?.();
          } catch {
            // A host callback must not break the preview's error state.
          }
          setState({ status: 'error', error: message || MESSAGES.rendererFailed, kind, token, revision });
        };
        Promise.resolve()
          .then(async () => {
            let raw;
            let version;
            if (kind === 'renderer') {
              if (typeof loadSvg !== 'function') {
                throw Object.assign(new Error('SVG renderer loader unavailable'), {
                  userMessage: MESSAGES.rendererUnavailable,
                });
              }
              const loaded = await loadSvg({ revision, resourceAddress, signal });
              if (!active || signal.aborted) return undefined;
              const normalized = normalizeLoadedResult(loaded);
              if (normalized.error !== undefined) throw new Error(normalized.error);
              raw = normalized.raw;
              version = normalized.version;
            } else if (kind === 'text') {
              raw = { text: source.value };
            } else {
              raw = { bytes: source.value };
            }
            const prepared = await prepareRaw(raw);
            if (!active || signal.aborted) return undefined;
            if (prepared.error !== undefined) {
              fail(prepared.error);
              return undefined;
            }
            try {
              content.loaded?.(version === undefined ? '1' : String(version));
            } catch {
              // Reporting the source version is best-effort.
            }
            setState({ status: 'ready', prepared, kind, token, revision });
            return undefined;
          })
          .catch((error) => {
            if (!active || signal.aborted) return;
            if (error && error.name === 'AbortError') return;
            fail(error?.userMessage || MESSAGES.rendererFailed);
          });
        return () => {
          active = false;
          controller.abort();
        };
      }, [kind, token, revision, resourceAddress, loadSvg, invalid]);

      const matches = !invalid && state.kind === kind
        && (kind === 'renderer' ? state.revision === revision : state.token === token);
      return { state: matches ? state : { status: 'loading' }, invalid };
    }

    function newToken() {
      const bytes = new Uint8Array(12);
      try {
        crypto.getRandomValues(bytes);
      } catch {
        for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
      }
      return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    }

    /**
     * Runs inside the preview document only while Find is open. It uses the
     * parent-issued token and never evaluates code received from messages.
     */
    function findBridge(token) {
      var channel = 'dsh-interactive-svg-preview/find';
      var highlight = 'dsh-find';
      var current = 'dsh-find-current';
      function post(message) {
        parent.postMessage(Object.assign({ channel: channel, token: token }, message), '*');
      }
      var style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
      style.textContent = '::highlight(dsh-find){background-color:#fde047;color:#111827}::highlight(dsh-find-current){background-color:#fb923c;color:#111827}';
      document.documentElement.appendChild(style);
      function clear() {
        if (window.CSS && window.CSS.highlights) {
          window.CSS.highlights.delete(highlight);
          window.CSS.highlights.delete(current);
        }
      }
      function search(queryText, requested) {
        clear();
        var query = String(queryText || '');
        var ranges = [];
        if (query) {
          var escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          var pattern = new RegExp(escaped, 'giu');
          var walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
          var node;
          while ((node = walker.nextNode())) {
            var parentName = node.parentElement && node.parentElement.localName;
            if (parentName === 'script' || parentName === 'style' || !node.data.trim()) continue;
            pattern.lastIndex = 0;
            var match;
            while ((match = pattern.exec(node.data))) {
              var range = document.createRange();
              range.setStart(node, match.index);
              range.setEnd(node, match.index + match[0].length);
              ranges.push(range);
              if (match[0].length === 0) pattern.lastIndex += 1;
            }
          }
        }
        var count = ranges.length;
        var active = count ? Math.min(Math.max(Number(requested) || 0, 0), count - 1) : 0;
        if (window.CSS && window.CSS.highlights && typeof window.Highlight === 'function') {
          window.CSS.highlights.set(highlight, new window.Highlight(...ranges));
          if (count) window.CSS.highlights.set(current, new window.Highlight(ranges[active]));
        }
        if (count) {
          var element = ranges[active].startContainer.parentElement;
          if (element && element.scrollIntoView) element.scrollIntoView({ block: 'center', inline: 'center' });
        }
        post({ type: 'matches', count: count, index: active });
      }
      window.addEventListener('message', function (event) {
        if (event.source !== parent) return;
        var data = event.data;
        if (!data || data.channel !== channel || data.token !== token) return;
        if (data.type === 'search') search(data.query, data.index);
        if (data.type === 'close') clear();
      });
      post({ type: 'ready' });
    }

    /**
     * Only injected after the user explicitly grants same-origin access. Blob
     * documents share the DSH origin for storage and DOM, but browsers do not
     * expose cookies on the blob: URL itself, so forward document.cookie to the
     * parent's HTTP document (the real DSH cookie jar).
     */
    function permissionBridge() {
      try {
        var parentDocument = parent.document;
        Object.defineProperty(document, 'cookie', {
          configurable: true,
          get: function () { return parentDocument.cookie; },
          set: function (value) { parentDocument.cookie = value; },
        });
        if ('cookieStore' in parent) {
          Object.defineProperty(window, 'cookieStore', {
            configurable: true,
            get: function () { return parent.cookieStore; },
          });
        }
      } catch (error) {
        // The permission may already have been revoked while reloading.
      }
    }

    function findTagEnd(text, start) {
      let quote;
      for (let index = start; index < text.length; index += 1) {
        const char = text[index];
        if (quote !== undefined) {
          if (char === quote) quote = undefined;
        } else if (char === '"' || char === "'") {
          quote = char;
        } else if (char === '>') {
          return index;
        }
      }
      return -1;
    }

    function injectBridges(text, token, permissionShim) {
      if (!token && !permissionShim) return text;
      const start = findSvgRootStart(text);
      if (start < 0) return text;
      const end = findTagEnd(text, start);
      if (end < 0) return text;
      const tag = text.slice(start, end + 1);
      if (/\/\s*>$/.test(tag)) return text;
      let scripts = '';
      if (permissionShim) {
        const permissionCode = `(${permissionBridge.toString()})();`;
        if (!permissionCode.includes(']]>')) scripts += `<script><![CDATA[${permissionCode}]]></script>`;
      }
      if (token) {
        const code = `(${findBridge.toString()})(${JSON.stringify(token)});`;
        if (!code.includes(']]>')) scripts += `<script><![CDATA[${code}]]></script>`;
      }
      if (!scripts) return text;
      return `${text.slice(0, end + 1)}${scripts}${text.slice(end + 1)}`;
    }

    /** Own one Blob URL for the rendered source and release it on replacement or unmount. */
    function useSvgFrame(bytes, text, bridgeToken, permissionShim) {
      const [frame, setFrame] = React.useState();
      React.useEffect(() => {
        if (bytes === undefined) return undefined;
        let url;
        try {
          let blobBytes = bytes;
          if (bridgeToken || permissionShim) blobBytes = encodeText(injectBridges(text, bridgeToken, permissionShim));
          if (blobBytes === undefined) {
            setFrame({ bytes, bridgeToken, permissionShim, url: undefined, message: MESSAGES.notBytes });
            return undefined;
          }
          url = URL.createObjectURL(new Blob([blobBytes], { type: MEDIA_TYPE }));
          setFrame({ bytes, bridgeToken, permissionShim, url });
        } catch {
          setFrame({ bytes, bridgeToken, permissionShim, url: undefined, message: MESSAGES.url });
        }
        return () => {
          const current = url;
          url = undefined;
          if (current !== undefined) URL.revokeObjectURL(current);
        };
      }, [bytes, text, bridgeToken, permissionShim]);
      if (frame === undefined || frame.bytes !== bytes || frame.bridgeToken !== bridgeToken
        || frame.permissionShim !== permissionShim) {
        return { pending: true };
      }
      return frame;
    }

    function downloadSvg(bytes, fileName) {
      if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return false;
      let url;
      try {
        url = URL.createObjectURL(new Blob([bytes], { type: `${MEDIA_TYPE};charset=utf-8` }));
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = fileName;
        anchor.style.display = 'none';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return true;
      } catch {
        if (url !== undefined) URL.revokeObjectURL(url);
        return false;
      }
    }

    function sandboxFor(permissions) {
      let value = 'allow-scripts';
      if (permissions.sameOrigin) value += ' allow-same-origin';
      if (permissions.sameOrigin && permissions.popups) value += ' allow-popups';
      return value;
    }

    function permissionSummary(permissions) {
      const names = [];
      if (permissions.sameOrigin) names.push('同源/存储/Cookie/DSH 页面访问');
      if (permissions.sameOrigin && permissions.popups) names.push('跨窗口脚本');
      return names.join(' + ');
    }

    function InteractiveSvgBody(props) {
      const content = props.content;
      const loadSvg = props.loadSvg;
      const resourceAddress = props.resourceAddress;
      const loaded = usePreparedContent(content, loadSvg, resourceAddress);
      const basePrepared = loaded.state.status === 'ready' ? loaded.state.prepared : undefined;
      const [baseId, setBaseId] = React.useState();
      const [override, setOverride] = React.useState();
      const [editing, setEditing] = React.useState(false);
      const [draft, setDraft] = React.useState('');
      const [editError, setEditError] = React.useState('');
      const [zoom, setZoom] = React.useState(100);
      const [findOpen, setFindOpen] = React.useState(false);
      const [findQuery, setFindQuery] = React.useState('');
      const [findIndex, setFindIndex] = React.useState(0);
      const [findResult, setFindResult] = React.useState({ count: 0, index: 0 });
      const [findToken, setFindToken] = React.useState();
      const [permissionsOpen, setPermissionsOpen] = React.useState(false);
      const [permissions, setPermissions] = React.useState({ sameOrigin: false, popups: false });
      const [pendingPermissions, setPendingPermissions] = React.useState({ sameOrigin: false, popups: false });
      const [permissionError, setPermissionError] = React.useState('');
      const [baseSize, setBaseSize] = React.useState({ width: 0, height: 0 });
      const viewportRef = React.useRef();
      const frameRef = React.useRef();

      React.useEffect(() => {
        if (basePrepared === undefined) return undefined;
        setBaseId({});
        return undefined;
      }, [basePrepared]);

      React.useEffect(() => {
        if (baseId === undefined) return;
        setOverride(undefined);
        setEditing(false);
        setDraft('');
        setEditError('');
        setZoom(100);
        setFindOpen(false);
        setFindQuery('');
        setFindIndex(0);
        setFindResult({ count: 0, index: 0 });
        setFindToken(undefined);
        setPermissionsOpen(false);
        setPermissions({ sameOrigin: false, popups: false });
        setPendingPermissions({ sameOrigin: false, popups: false });
        setPermissionError('');
      }, [baseId]);

      const effective = override && override.baseId === baseId ? override.prepared : basePrepared;
      const bytes = effective?.bytes;
      const text = effective?.text;
      const bridgeToken = findOpen ? findToken : undefined;
      const frame = useSvgFrame(bytes, text, bridgeToken, permissions.sameOrigin);
      const sandbox = sandboxFor(permissions);
      const expanded = permissionSummary(permissions);

      React.useEffect(() => {
        if (editing || effective === undefined) return undefined;
        const viewport = viewportRef.current;
        if (!viewport) return undefined;
        const measure = () => {
          // Border-box size stays stable when zoom introduces scrollbars.
          const next = { width: viewport.offsetWidth, height: viewport.offsetHeight };
          setBaseSize((previous) => (
            previous.width === next.width && previous.height === next.height ? previous : next
          ));
        };
        measure();
        if (typeof ResizeObserver === 'function') {
          const observer = new ResizeObserver(measure);
          observer.observe(viewport);
          return () => observer.disconnect();
        }
        if (typeof window !== 'undefined') {
          window.addEventListener('resize', measure);
          return () => window.removeEventListener('resize', measure);
        }
        return undefined;
      }, [baseId, editing, frame.url, permissions.sameOrigin, permissions.popups]);

      React.useEffect(() => {
        if (!findOpen || !findToken || typeof window === 'undefined') return undefined;
        const onMessage = (event) => {
          if (!frameRef.current || event.source !== frameRef.current.contentWindow) return;
          const data = event.data;
          if (!data || data.channel !== FIND_CHANNEL || data.token !== findToken) return;
          if (data.type === 'matches') {
            setFindResult({ count: Number(data.count) || 0, index: Number(data.index) || 0 });
          }
        };
        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
      }, [findOpen, findToken]);

      const sendFind = React.useCallback((nextQuery, nextIndex) => {
        const target = frameRef.current?.contentWindow;
        if (!target || !findToken) return;
        target.postMessage({
          channel: FIND_CHANNEL,
          token: findToken,
          type: 'search',
          query: nextQuery === undefined ? findQuery : nextQuery,
          index: nextIndex === undefined ? findIndex : nextIndex,
        }, '*');
      }, [findQuery, findIndex, findToken]);

      React.useEffect(() => {
        if (!findOpen) return;
        setFindResult({ count: 0, index: 0 });
        sendFind(findQuery, findIndex);
      }, [findOpen, findQuery, findIndex, frame.url, sendFind]);

      React.useEffect(() => () => {
        if (findToken && frameRef.current?.contentWindow) {
          try {
            frameRef.current.contentWindow.postMessage({
              channel: FIND_CHANNEL, token: findToken, type: 'close',
            }, '*');
          } catch {
            // The frame may already be detached.
          }
        }
      }, [findToken]);

      const openFind = () => {
        if (findOpen) {
          setFindOpen(false);
          setFindToken(undefined);
          return;
        }
        setFindToken(newToken());
        setFindQuery('');
        setFindIndex(0);
        setFindOpen(true);
      };
      const closeFind = () => {
        setFindOpen(false);
        setFindToken(undefined);
        setFindQuery('');
        setFindIndex(0);
      };
      const moveFind = (delta) => {
        if (!findResult.count) return;
        setFindIndex((findResult.index + delta + findResult.count) % findResult.count);
      };
      const exportSvg = () => {
        if (effective !== undefined) downloadSvg(effective.bytes, fileNameFor(resourceAddress));
      };
      const resetPermissions = () => {
        setPermissions({ sameOrigin: false, popups: false });
        setPendingPermissions({ sameOrigin: false, popups: false });
        setPermissionError('');
      };
      const openEditor = () => {
        if (editing) {
          setEditing(false);
          setEditError('');
          setDraft(effective?.text || '');
          return;
        }
        setDraft(effective?.text || '');
        setEditError('');
        setEditing(true);
      };
      const applyDraft = () => {
        const result = prepareText(draft);
        if (result.error !== undefined) {
          setEditError(result.error);
          return;
        }
        setOverride({ baseId, prepared: result });
        setDraft(result.text);
        setEditError('');
        setEditing(false);
        resetPermissions();
      };
      const revertOriginal = () => {
        setOverride(undefined);
        setDraft(basePrepared?.text || '');
        setEditError('');
        resetPermissions();
      };
      const togglePermissionPanel = () => setPermissionsOpen((value) => !value);
      const setPermission = (name, value) => {
        setPermissionError('');
        setPendingPermissions((previous) => ({
          sameOrigin: name === 'sameOrigin' ? value : previous.sameOrigin,
          popups: name === 'sameOrigin' && !value ? false : name === 'popups' ? value : previous.popups,
        }));
      };
      const applyPermissions = () => {
        if (pendingPermissions.popups && !pendingPermissions.sameOrigin) {
          setPermissionError('跨窗口脚本权限必须同时开启同源权限。');
          return;
        }
        setPermissions({ ...pendingPermissions });
        setPermissionError('');
      };
      const revokePermissions = () => {
        resetPermissions();
        setPermissionsOpen(false);
      };

      if (loaded.invalid) return status(MESSAGES.notBytes, 'alert');
      if (loaded.state.status === 'error') {
        return h('div', { style: styles.root, 'data-svg-state': 'error' },
          status(loaded.state.error || MESSAGES.rendererFailed, 'alert', { 'data-svg-error': 'true' }),
          content?.kind === 'renderer' && typeof content.reload === 'function'
            ? h('div', { style: { padding: '0 12px 12px' } },
              h('button', { type: 'button', style: styles.button, onClick: () => content.reload() }, '重试'))
            : null);
      }
      if (loaded.state.status !== 'ready' || effective === undefined) {
        return status(MESSAGES.loading, 'status');
      }
      const zoomScale = zoom / 100;
      const stageWidth = baseSize.width > 0 ? baseSize.width * zoomScale : undefined;
      const stageHeight = baseSize.height > 0 ? baseSize.height * zoomScale : undefined;
      const frameWidth = baseSize.width > 0 ? baseSize.width : undefined;
      const frameHeight = baseSize.height > 0 ? baseSize.height : undefined;
      const visibleIndex = findResult.count ? Math.min(findResult.index + 1, findResult.count) : 0;

      const toolbar = h('div', { role: 'toolbar', 'aria-label': 'SVG 预览工具', style: styles.toolbar, 'data-svg-toolbar': 'true', key: 'toolbar' },
        h('div', { style: styles.zoomGroup, 'data-svg-zoom-controls': 'true', key: 'zoom' },
          h('button', {
            type: 'button', style: styles.button, 'aria-label': '缩小', title: '缩小',
            onClick: () => setZoom((value) => Math.max(25, value - 25)),
          }, '−'),
          h('input', {
            type: 'range', min: 25, max: 400, step: 25, value: zoom,
            style: { width: '88px' },
            'aria-label': '缩放比例', 'data-svg-zoom-slider': 'true',
            onChange: (event) => setZoom(Math.min(400, Math.max(25, Number(event.target.value) || 100))),
          }),
          h('button', {
            type: 'button', style: styles.button, 'aria-label': '放大', title: '放大',
            onClick: () => setZoom((value) => Math.min(400, value + 25)),
          }, '+'),
          h('span', { style: styles.zoomValue, 'data-svg-zoom-value': 'true' }, `${zoom}%`),
          h('button', {
            type: 'button', style: styles.button, 'aria-label': '重置缩放为 100%', title: '重置为 100%',
            onClick: () => setZoom(100),
          }, '100%')),
        h('button', {
          type: 'button', style: { ...styles.button, ...(findOpen ? styles.buttonActive : {}) },
          'aria-pressed': findOpen, 'data-svg-find-toggle': 'true', onClick: openFind,
        }, '查找'),
        h('button', {
          type: 'button', style: { ...styles.button, ...(editing ? styles.buttonActive : {}) },
          'aria-pressed': editing, 'data-svg-edit-toggle': 'true', onClick: openEditor,
        }, editing ? '退出编辑' : '编辑'),
        h('button', {
          type: 'button', style: styles.button, 'data-svg-export': 'true', onClick: exportSvg,
        }, '导出 SVG'),
        h('button', {
          type: 'button', style: { ...styles.button, ...(expanded ? styles.buttonActive : {}) },
          'aria-expanded': permissionsOpen, 'data-svg-permission-toggle': 'true', onClick: togglePermissionPanel,
        }, expanded ? '权限（已放宽）' : '权限'));

      const notices = [
        effective.repaired ? h('div', {
          key: 'repaired', role: 'status', style: styles.notice, 'data-svg-repaired': 'true',
        }, '原 SVG 存在结构、字符或编码问题，已自动修复后预览；导出使用修复后的内容。') : null,
        override && override.baseId === baseId ? h('div', {
          key: 'edited', role: 'status', style: styles.notice, 'data-svg-edited': 'true',
        }, '当前显示编辑后的内容；修改只作用于本次预览和导出，不会写回源文件。') : null,
        expanded ? h('div', {
          key: 'permission-warning', role: 'alert', style: styles.warning, 'data-svg-permission-warning': 'true',
        }, `高风险权限已启用：${expanded}。沙箱已放宽到 allow-same-origin${permissions.popups ? ' / allow-popups' : ''}，SVG 可以与 DSH 页面同源交互。请只在信任该文件时使用。`) : null,
      ];

      const permissionPanel = permissionsOpen ? h('div', {
        style: styles.panel, 'data-svg-permission-panel': 'true', key: 'permissions',
      },
      h('div', { style: styles.hint },
        '默认沙箱仅允许 SVG 执行自身脚本，不能访问 DSH 同源数据、Cookie 或父页面/跨窗口。以下权限只在明确勾选并点击“应用并重新加载”后生效；切换文件或还原内容会恢复默认隔离。'),
      h('label', { style: { display: 'block', margin: '4px 0' } },
        h('input', {
          type: 'checkbox', checked: pendingPermissions.sameOrigin,
          'data-svg-permission-same-origin': 'true',
          onChange: (event) => setPermission('sameOrigin', event.target.checked),
        }),
        ' 同源与存储 / Cookie / DSH 父页面访问（高风险）'),
      h('div', { style: styles.hint },
        '添加 allow-same-origin：可读写本 DSH 源的 localStorage、IndexedDB 与未设置 HttpOnly 的 Cookie，也能读取或修改 DSH 父页面 DOM 并使用该源可访问的 DSH Web 接口。插件无法把此权限限制到单个 API；与 allow-scripts 同时存在时 SVG 还能访问 frameElement 并移除沙箱，属于完全信任模式。'),
      h('label', { style: { display: 'block', margin: '4px 0' } },
        h('input', {
          type: 'checkbox', checked: pendingPermissions.popups, disabled: !pendingPermissions.sameOrigin,
          'data-svg-permission-popups': 'true',
          onChange: (event) => setPermission('popups', event.target.checked),
        }),
        ' 跨窗口脚本（需要同时开启同源权限）'),
      h('div', { style: styles.hint },
        '添加 allow-popups：允许 window.open 与同源新窗口脚本通信。插件不授予 allow-popups-to-escape-sandbox，但同源模式下已不能依赖沙箱继续约束恶意 SVG。'),
      permissionError ? h('p', { role: 'alert', style: { ...styles.hint, color: '#b91c1c' } }, permissionError) : null,
      h('div', { style: styles.row },
        h('button', {
          type: 'button', style: styles.button, 'data-svg-permission-apply': 'true', onClick: applyPermissions,
        }, '应用并重新加载'),
        h('button', {
          type: 'button', style: styles.button, 'data-svg-permission-revoke': 'true', onClick: revokePermissions,
        }, '恢复默认隔离'),
        h('span', { style: styles.hint, 'data-svg-permission-current': 'true' },
          `当前沙箱：${sandbox}`))) : null;

      const findPanel = findOpen ? h('div', {
        style: styles.panel, 'data-svg-find-panel': 'true', key: 'find',
      }, h('div', { style: styles.row },
        h('input', {
          type: 'search', value: findQuery, placeholder: '在 SVG 文本中查找',
          'aria-label': '在 SVG 文本中查找', style: { ...styles.input, flex: '1', minWidth: '160px' },
          'data-svg-find-input': 'true',
          onChange: (event) => {
            setFindQuery(event.target.value);
            setFindIndex(0);
          },
          onKeyDown: (event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              moveFind(event.shiftKey ? -1 : 1);
            } else if (event.key === 'Escape') {
              closeFind();
            }
          },
        }),
        h('span', { 'aria-live': 'polite', 'data-svg-find-count': 'true' },
          findResult.count ? `${visibleIndex}/${findResult.count}` : '0/0'),
        h('button', {
          type: 'button', style: styles.button, 'aria-label': '上一个匹配', title: '上一个匹配 (Shift+Enter)',
          onClick: () => moveFind(-1),
        }, '↑'),
        h('button', {
          type: 'button', style: styles.button, 'aria-label': '下一个匹配', title: '下一个匹配 (Enter)',
          onClick: () => moveFind(1),
        }, '↓'),
        h('button', { type: 'button', style: styles.button, onClick: closeFind }, '关闭'))) : null;

      const editPanel = editing ? h('div', {
        style: { ...styles.panel, display: 'flex', flexDirection: 'column', gap: '6px', flex: '1' },
        'data-svg-edit-panel': 'true', key: 'edit',
      },
      h('div', { role: 'note', style: styles.hint },
        '编辑模式：修改只作用于当前预览与导出，不会写回源文件。点击“应用到预览”前不会改变正在显示的内容。'),
      h('textarea', {
        'aria-label': 'SVG 源码编辑器', style: styles.editor, spellCheck: false,
        value: draft, 'data-svg-editor': 'true',
        onChange: (event) => setDraft(event.target.value),
      }),
      editError ? h('p', { role: 'alert', style: { ...styles.hint, color: '#b91c1c' }, 'data-svg-edit-error': 'true' }, editError) : null,
      h('div', { style: styles.row },
        h('button', {
          type: 'button', style: styles.button, 'data-svg-edit-apply': 'true', onClick: applyDraft,
        }, '应用到预览'),
        h('button', {
          type: 'button', style: styles.button, 'data-svg-edit-revert': 'true', onClick: revertOriginal,
        }, '还原原始'),
        h('button', {
          type: 'button', style: styles.button, 'data-svg-edit-cancel': 'true', onClick: openEditor,
        }, '退出编辑'))) : null;

      const previewBody = frame.pending
        ? status(MESSAGES.loading, 'status')
        : frame.url === undefined
          ? status(frame.message || MESSAGES.url, 'alert')
          : h('div', {
            style: {
              ...styles.stage,
              width: stageWidth === undefined ? '100%' : `${stageWidth}px`,
              height: stageHeight === undefined ? '100%' : `${stageHeight}px`,
            },
            'data-svg-stage': 'true', 'data-svg-zoom': String(zoom),
          }, h('iframe', {
            key: `${frame.url}|${sandbox}`,
            ref: frameRef,
            name: FRAME_NAME,
            src: frame.url,
            sandbox,
            title: '交互式 SVG 预览',
            'data-interactive-svg-preview': 'true',
            'data-svg-sandbox': sandbox,
            style: {
              ...styles.frame,
              width: frameWidth === undefined ? '100%' : `${frameWidth}px`,
              height: frameHeight === undefined ? '100%' : `${frameHeight}px`,
              transform: `scale(${zoomScale})`,
            },
            onLoad: () => sendFind(findQuery, findIndex),
          }));

      const contentView = editing ? editPanel : h('div', {
        style: styles.viewport, ref: viewportRef, 'data-svg-viewport': 'true', key: 'viewport',
      }, previewBody);

      return h('div', {
        style: styles.root, 'data-svg-preview': 'true', 'data-svg-state': 'ready',
        'data-svg-zoom': String(zoom),
      },
      toolbar,
      ...notices,
      permissionPanel,
      findPanel,
      contentView);
    }

    return {
      inject: ['slots', 'documentPreviews'],
      apply(ctx) {
        let workspaceFiles;
        if (typeof ctx.inject === 'function') {
          ctx.inject(['remote', 'remote:workspaceFiles'], (scope) => {
            workspaceFiles = scope.remote?.workspaceFiles;
            scope.effect(() => () => {
              workspaceFiles = undefined;
            }, 'interactive-svg: workspace reader lifetime');
          });
        }
        const loadSvg = (request) => loadFromWorkspace(workspaceFiles, request);

        ctx.effect(() => ctx.documentPreviews.register({
          id: PREVIEW_ID,
          extensions: ['svg', 'svgz', 'svg.gz'],
          binaryExtensions: ['svgz', 'svg.gz'],
          priority: 'extension',
          title: () => '交互式 SVG',
          loading: 'bytes-complete',
          wrap: false,
        }), 'interactive-svg: document preview definition');

        ctx.effect(() => ctx.slots.inject('sidebar.right.tab.document', () => ctx.slots.register({
          name: 'sidebar.right.tab.document',
          key: PREVIEW_ID,
          inject: () => ({ loadSvg }),
        }, InteractiveSvgBody)), 'interactive-svg: document preview body');

        ctx.effect(() => ctx.documentPreviews.register({
          id: RENDERER_PREVIEW_ID,
          extensions: ['svg', 'svgz', 'svg.gz'],
          binaryExtensions: ['svgz', 'svg.gz'],
          priority: 'builtin',
          title: () => '交互式 SVG（自加载）',
          loading: 'renderer',
          wrap: false,
        }), 'interactive-svg: renderer preview definition');

        ctx.effect(() => ctx.slots.inject('sidebar.right.tab.document', () => ctx.slots.register({
          name: 'sidebar.right.tab.document',
          key: RENDERER_PREVIEW_ID,
          inject: () => ({ loadSvg }),
        }, InteractiveSvgBody)), 'interactive-svg: renderer preview body');
      },
    };
  },
});

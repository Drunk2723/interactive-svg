/**
 * Small React-compatible hook runner for the plugin tests. It implements only
 * the APIs client.js uses (createElement, useState, useRef, useCallback and
 * useEffect), so the actual runtime source can be exercised in Node and in a
 * real browser without adding a production dependency or a build step.
 */
export function createReactShim(options = {}) {
  const doc = options.document ?? (typeof document === 'undefined' ? undefined : document);
  let root = options.container;
  let component;
  let currentProps;
  let mounted = false;
  let current;
  let cursor = 0;
  let hooks = [];
  let pendingEffects = [];
  let scheduled = false;

  function createElement(type, props, ...children) {
    const next = { ...(props ?? {}) };
    if (children.length === 1) next.children = children[0];
    else if (children.length > 1) next.children = children;
    return { type, props: next };
  }

  function depsChanged(previous, next) {
    if (previous === undefined || next === undefined || previous.length !== next.length) return true;
    return previous.some((value, index) => !Object.is(value, next[index]));
  }

  function scheduleRender() {
    if (scheduled || !mounted) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (mounted) render();
    });
  }

  function nextRecord() {
    const record = hooks[cursor] ?? (hooks[cursor] = { initialized: false });
    cursor += 1;
    return record;
  }

  function useState(initial) {
    const record = nextRecord();
    if (!record.initialized) {
      record.state = typeof initial === 'function' ? initial() : initial;
      record.initialized = true;
    }
    const setState = (value) => {
      const next = typeof value === 'function' ? value(record.state) : value;
      if (Object.is(next, record.state)) return;
      record.state = next;
      scheduleRender();
    };
    return [record.state, setState];
  }

  function useRef(initial) {
    const record = nextRecord();
    if (!('ref' in record)) record.ref = { current: initial };
    return record.ref;
  }

  function useCallback(callback, deps) {
    const record = nextRecord();
    if (record.callback === undefined || depsChanged(record.callback.deps, deps)) {
      record.callback = { callback, deps };
    }
    return record.callback.callback;
  }

  function useEffect(effect, deps) {
    const record = nextRecord();
    if (record.effect === undefined || deps === undefined || depsChanged(record.effect.deps, deps)) {
      pendingEffects.push({ record, effect, deps, previous: record.effect });
    }
  }

  function flatten(value, output = []) {
    if (value === null || value === undefined || typeof value === 'boolean') return output;
    if (Array.isArray(value)) {
      for (const child of value) flatten(child, output);
    } else if (typeof value === 'string' || typeof value === 'number') {
      output.push({ type: '#text', props: {}, text: String(value) });
    } else {
      output.push(value);
    }
    return output;
  }

  function keyOf(vnode) {
    return vnode.type === '#text' ? undefined : vnode.props.key;
  }

  function setRef(ref, value) {
    if (typeof ref === 'function') ref(value);
    else if (ref !== null && typeof ref === 'object') ref.current = value;
  }

  function clearRef(vnode) {
    if (vnode === null || vnode === undefined) return;
    if (Array.isArray(vnode)) {
      for (const child of vnode) clearRef(child);
      return;
    }
    if (typeof vnode !== 'object' || vnode.type === '#text') return;
    setRef(vnode.props.ref, null);
    clearRef(vnode.props.children);
  }

  function eventName(name) {
    return name.slice(2).toLowerCase();
  }

  function eventNames(name) {
    return name === 'onChange' ? ['input', 'change'] : [eventName(name)];
  }

  function skippedProp(name) {
    return name === 'key' || name === 'children' || name === 'ref' || name === 'style'
      || (name.startsWith('on') && name.length > 2);
  }

  function applyProps(element, previous, next) {
    const oldProps = previous ?? {};
    const newProps = next ?? {};
    for (const name of Object.keys(oldProps)) {
      if (name.startsWith('on') && name.length > 2) {
        const oldHandler = oldProps[name];
        if (typeof oldHandler === 'function' && oldHandler !== newProps[name]) {
          for (const event of eventNames(name)) element.removeEventListener(event, oldHandler);
        }
        continue;
      }
      if (skippedProp(name) || name in newProps) continue;
      if (name === 'value' && 'value' in element) element.value = '';
      else if (name === 'checked' && 'checked' in element) element.checked = false;
      else if (name === 'disabled' && 'disabled' in element) element.disabled = false;
      else element.removeAttribute(name);
    }
    for (const [name, prop] of Object.entries(newProps)) {
      if (name === 'key' || name === 'children' || name === 'ref') continue;
      if (name === 'style') {
        if (prop && typeof prop === 'object') {
          const oldStyle = oldProps.style || {};
          for (const property of Object.keys(oldStyle)) {
            if (!(property in prop)) element.style[property] = '';
          }
          for (const [property, value] of Object.entries(prop)) {
            if (element.style[property] !== String(value)) element.style[property] = String(value);
          }
        }
        continue;
      }
      if (name.startsWith('on') && name.length > 2) {
        const oldHandler = oldProps[name];
        if (typeof oldHandler === 'function' && oldHandler !== prop) {
          for (const event of eventNames(name)) element.removeEventListener(event, oldHandler);
        }
        if (typeof prop === 'function' && oldHandler !== prop) {
          for (const event of eventNames(name)) element.addEventListener(event, prop);
        }
        continue;
      }
      if (prop === undefined || prop === null || prop === false) {
        if (name === 'checked' && 'checked' in element) element.checked = false;
        else if (name === 'disabled' && 'disabled' in element) element.disabled = false;
        else element.removeAttribute(name);
        continue;
      }
      if (name === 'value' && 'value' in element) {
        const value = String(prop);
        if (element.value !== value) element.value = value;
      } else if (name === 'checked' && 'checked' in element) {
        element.checked = Boolean(prop);
      } else if (name === 'disabled' && 'disabled' in element) {
        element.disabled = Boolean(prop);
      } else if (prop === true) {
        if (!element.hasAttribute(name)) element.setAttribute(name, '');
      } else {
        const value = String(prop);
        if (element.getAttribute(name) !== value) element.setAttribute(name, value);
      }
    }
  }

  function createNode(vnode) {
    if (vnode.type === '#text') return doc.createTextNode(vnode.text);
    const element = doc.createElement(vnode.type);
    applyProps(element, {}, vnode.props);
    for (const child of flatten(vnode.props.children)) element.append(createNode(child));
    setRef(vnode.props.ref, element);
    return element;
  }

  function sameNode(oldVNode, newVNode) {
    return oldVNode.type === newVNode.type && keyOf(oldVNode) === keyOf(newVNode);
  }

  function patchNode(element, oldVNode, newVNode) {
    if (newVNode.type === '#text') {
      if (element.nodeValue !== newVNode.text) element.nodeValue = newVNode.text;
      return element;
    }
    applyProps(element, oldVNode.props, newVNode.props);
    reconcileChildren(element, flatten(oldVNode.props.children), flatten(newVNode.props.children));
    if (oldVNode.props.ref !== newVNode.props.ref) {
      setRef(oldVNode.props.ref, null);
      setRef(newVNode.props.ref, element);
    }
    return element;
  }

  function reconcileChildren(parent, oldChildren, newChildren) {
    const oldEntries = Array.from(parent.childNodes).map((node, index) => {
      const vnode = oldChildren[index];
      return { node, vnode, used: false, key: vnode === undefined ? undefined : keyOf(vnode) };
    });
    const result = [];
    for (let index = 0; index < newChildren.length; index += 1) {
      const vnode = newChildren[index];
      const key = keyOf(vnode);
      let match;
      if (key !== undefined) {
        match = oldEntries.find((entry) => !entry.used && entry.key === key);
      } else {
        const atIndex = oldEntries[index];
        if (atIndex !== undefined && !atIndex.used && atIndex.key === undefined && atIndex.vnode.type === vnode.type) {
          match = atIndex;
        } else {
          match = oldEntries.find((entry) => !entry.used && entry.key === undefined && entry.vnode.type === vnode.type);
        }
      }
      if (match !== undefined) {
        match.used = true;
        if (sameNode(match.vnode, vnode)) {
          patchNode(match.node, match.vnode, vnode);
          result.push(match.node);
        } else {
          clearRef(match.vnode);
          if (match.node.parentNode === parent) parent.removeChild(match.node);
          const replacement = createNode(vnode);
          result.push(replacement);
        }
      } else {
        result.push(createNode(vnode));
      }
    }
    for (const entry of oldEntries) {
      if (!entry.used) {
        clearRef(entry.vnode);
        if (entry.node.parentNode === parent) parent.removeChild(entry.node);
      }
    }
    for (let index = 0; index < result.length; index += 1) {
      const desired = result[index];
      const at = parent.childNodes[index] || null;
      if (at !== desired) parent.insertBefore(desired, at);
    }
  }

  function render() {
    if (!mounted) return;
    cursor = 0;
    pendingEffects = [];
    const next = component(currentProps);
    if (doc !== undefined) {
      if (root === undefined) {
        root = doc.createElement('div');
        root.id = 'svg-test-root';
        doc.body.append(root);
      }
      const old = current;
      if (old !== undefined && root.firstChild && sameNode(old, next)) {
        patchNode(root.firstChild, old, next);
      } else {
        clearRef(old);
        root.replaceChildren(createNode(next));
      }
    }
    current = next;
    for (const pending of pendingEffects) {
      pending.previous?.cleanup?.();
      const cleanup = pending.effect();
      pending.record.effect = {
        deps: pending.deps,
        cleanup: typeof cleanup === 'function' ? cleanup : undefined,
      };
    }
  }

  function mount(nextComponent, initialProps) {
    if (mounted) throw new Error('test component already mounted');
    component = nextComponent;
    currentProps = initialProps;
    hooks = [];
    mounted = true;
    render();
    return current;
  }

  function update(nextProps) {
    currentProps = nextProps;
    render();
  }

  function unmount() {
    if (!mounted) return;
    mounted = false;
    for (const record of hooks) {
      const cleanup = record.effect?.cleanup;
      record.effect = undefined;
      cleanup?.();
    }
    clearRef(current);
    if (doc !== undefined && root !== undefined) root.replaceChildren();
    current = undefined;
  }

  return {
    React: { createElement, useState, useRef, useCallback, useEffect },
    mount,
    update,
    unmount,
    getTree: () => current,
    getRoot: () => root,
  };
}

export async function waitFor(predicate, { timeout = 3000, interval = 10 } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await predicate();
    if (value) return value;
    if (Date.now() >= deadline) throw new Error('timed out waiting for condition');
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}

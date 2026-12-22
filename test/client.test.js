import test from 'node:test';
import assert from 'node:assert/strict';

test('客户端 bundle：可被宿主 ModuleLoader 加载，apply 注册设置分区与插件配置页', async () => {
  // 伪造浏览器全局环境
  const prev = { window: globalThis.window, document: globalThis.document, location: globalThis.location };
  const loaded = [];
  globalThis.window = { __ModuleLoader__: { load(def) { loaded.push(def); } } };
  globalThis.document = {
    currentScript: { src: 'http://127.0.0.1:47203/plugins/virtual-life/client.js?rev=abc' },
    baseURI: 'http://127.0.0.1:47203/',
    scripts: [],
  };
  globalThis.location = { href: 'http://127.0.0.1:47203/' };

  try {
    await import('../client.js');
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].id, 'dsh-plugin-virtual-life');

    // 宿主提供的预打包 React（这里只校验接口形状，不执行 hooks）
    const React = {
      createElement(type, props, ...children) { return { type, props, children }; },
      useState(init) { return [init, () => {}]; },
      useEffect() {},
      useRef(v) { return { current: v }; },
      useCallback(fn) { return fn; },
    };
    const mod = loaded[0].factory((spec) => {
      if (spec === 'react') return React;
      throw new Error('unexpected require: ' + spec);
    });
    assert.equal(typeof mod.apply, 'function');
    assert.deepEqual(mod.inject, ['slots', 'workspaces']);

    const injected = [];
    const registered = [];
    const slots = {
      inject(name, factory) { injected.push(name); factory(); },
      register(meta, component) { registered.push({ meta, component }); return () => {}; },
    };
    const ctx = { get(name) { return name === 'slots' ? slots : undefined; } };
    mod.apply(ctx);

    assert.deepEqual(injected, ['settings.section', 'plugins.bundle.config']);
    assert.equal(registered.length, 2);
    assert.deepEqual(registered[0].meta, { name: 'settings.section', id: 'virtual-life', order: 40, label: '虚拟生活' });
    assert.deepEqual(registered[1].meta, { name: 'plugins.bundle.config', key: 'dsh-plugin-virtual-life' });
    // 组件是懒渲染函数
    assert.equal(typeof registered[0].component, 'function');
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }
  }
});

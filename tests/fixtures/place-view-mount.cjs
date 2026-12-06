/* eslint-disable @typescript-eslint/no-require-imports */
// 以 happy-dom 載入真正的 PixelWorld（含自訂城市的場所畫面），給場所畫面的介面測試共用（#438、#439）。
const path = require('node:path');
const { writeFile } = require('node:fs/promises');

async function mount() {
  const { Window } = await import('happy-dom');
  const window = new Window({ url: 'https://test.invalid' });
  for (const name of [...Object.getOwnPropertyNames(window).filter(name => /^(HTML|SVG|Event|CustomEvent|ShadowRoot)/.test(name)), 'window', 'document', 'navigator', 'HTMLElement', 'Element', 'Node', 'DocumentFragment',
    'MutationObserver', 'ResizeObserver', 'getComputedStyle', 'sessionStorage', 'requestAnimationFrame', 'cancelAnimationFrame']) {
    Object.defineProperty(globalThis, name, { configurable: true, value: typeof window[name] === 'function' && ['getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame'].includes(name)
      ? window[name].bind(window) : window[name] });
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const esbuild = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }));
  const { outputFiles } = await esbuild.build({
    entryPoints: ['components/pixel-world.tsx'], bundle: true, write: false, platform: 'node', format: 'cjs',
    jsx: 'automatic', alias: { '@': process.cwd() }, external: ['react', 'react/*', 'react-dom', 'react-dom/*'],
  });
  const code = outputFiles[0].text.replace(/require\("(react(?:-dom)?(?:\/[^" ]+)?)"\)/g, (_, name) => 'require(' + JSON.stringify(require.resolve(name)) + ')');
  const output = path.join(process.env.QUIET_HOURS_TEST_BUILD, 'place-view-app.cjs');
  await writeFile(output, code);
  const PixelWorld = require(output).default;
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  const selected = [];
  return {
    React, selected,
    render: (world, accountScope) => React.act(async () => root.render(React.createElement(PixelWorld, {
      world, accountScope, selected: selected.at(-1) || '', onSelect: id => selected.push(id), onPlayingChange() {},
    }))),
    close: async () => { await React.act(async () => root.unmount()); await window.happyDOM.close(); },
  };
}

module.exports = { mount };

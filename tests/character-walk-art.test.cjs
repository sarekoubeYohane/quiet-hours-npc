/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');

test('card and world identities resolve registered walking art while old or invalid entries keep their standing art', t => {
  const manifest = require('../public/characters/manifest.json');
  const manifestModule = require.cache[require.resolve('../public/characters/manifest.json')];
  const character = manifest.characters.cass;
  const sheet = { ...character.pixel, src: '/fixture/walk.png', width: 96, height: 192, frames: 3, columns: 2, rows: 2 };
  const characters = {
    registered: { ...character, walk: sheet }, legacy: character,
    excess: { ...character, walk: { ...sheet, frames: 5 } }, uneven: { ...character, walk: { ...sheet, width: 95 } },
    one: { ...character, walk: { ...sheet, frames: 1 } }, wrongDirection: { ...character, walk: { ...sheet, direction: 'unknown' } },
  };
  // 隔離的測試程序只在記憶體換成測試清單，正式清單保留原檔。
  manifestModule.exports = { ...manifest, characters };
  t.after(() => { manifestModule.exports = manifest; });
  const { assetsForCharacter } = require(path.join(process.env.QUIET_HOURS_TEST_BUILD, 'character-assets.cjs'));
  for (const id of ['registered', 'legacy', 'excess', 'uneven', 'one', 'wrongDirection']) {
    const selected = assetsForCharacter('new-world-id', id);
    assert.equal(selected.pixel, character.pixel.src);
    if (id === 'registered') {
      assert.equal(selected.walk.src, sheet.src);
      assert.equal(assetsForCharacter(id).walk.frames, 3);
    } else assert.equal(selected.walk, undefined);
  }
});

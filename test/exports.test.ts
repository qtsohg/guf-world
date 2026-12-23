import { gunzipSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { gazetteer, toHtml, toMarkdown } from '../src/export/gazetteer';
import { rawData } from '../src/export/raw';
import { vault } from '../src/export/vault';
import { fileName } from '../src/export/words';
import { crc32, zip } from '../src/export/zip';
import { worldApi } from '../src/gen/api';
import { packWorld, unpackWorld, WorldFileError } from '../src/gen/file';
import { stageHashes } from '../src/gen/hash';
import { generateWorld } from '../src/gen/pipeline';
import { DEFAULT_SETTINGS, GENERATOR_VERSION } from '../src/gen/settings';
import { fileKey, isFileKey, SHELF, toEvict, worldKey, type SavedWorld } from '../src/store/shelf';
import { hashFromState, stateFromHash } from '../src/ui/url';

const world = generateWorld({ seed: 'ex <b>&"1"</b>', cells: 5000, historyYears: 400 });
const api = worldApi(world);
const text = new TextDecoder();

describe('world files', () => {
  it('open again exactly, through gzip and all', () => {
    const back = unpackWorld(gunzipSync(gzipSync(packWorld(world))));
    expect(back).toStrictEqual(world);
    expect(stageHashes(back)).toEqual(stageHashes(world));
    expect(worldApi(back).settlementPage(3, 399)).toEqual(api.settlementPage(3, 399));
  });

  it('say plainly what is wrong with a file that will not open', () => {
    const file = packWorld(world);
    expect(() => unpackWorld(new Uint8Array(3))).toThrow('not a Guf-world file');
    expect(() => unpackWorld(new TextEncoder().encode('hello, this is a text file'))).toThrow('not a Guf-world file');
    for (const n of [20, 5000, file.length - 100_000]) expect(() => unpackWorld(file.slice(0, n))).toThrow('damaged or incomplete');
    const newer = file.slice();
    newer[8] = 99;
    expect(() => unpackWorld(newer)).toThrow('newer version');
    const garbled = file.slice();
    garbled[40] = 0;
    expect(() => unpackWorld(garbled)).toThrow(WorldFileError);
  });
});

it('refuses a file whose events carry anything but numbers for years', () => {
  const evil = { ...world, history: { ...world.history, events: world.history.events.map((e) => ({ ...e, year: '<img src=x onerror=alert(1)>' as never })) } };
  expect(() => unpackWorld(packWorld(evil))).toThrow('damaged or incomplete');
  // And should one get this far some other way, the book writes numbers only.
  const page = toHtml({ ...api, event: (id) => ({ ...api.event(id), year: '<img>' as never }) }, [{ t: 'p', text: [{ cite: [0] }] }, { t: 'events', events: [{ ...api.event(0), year: '<img>' as never }] }]);
  expect(page).not.toContain('<img>');
});

describe('the library', () => {
  it('names a world by its settings and generator, whatever the order they are in', () => {
    const s = DEFAULT_SETTINGS;
    const turned = Object.fromEntries(Object.entries(s).reverse()) as unknown as typeof s;
    expect(worldKey(turned, '1')).toBe(worldKey(s, '1'));
    expect(worldKey(s, '2')).not.toBe(worldKey(s, '1'));
    expect(worldKey({ ...s, might: { ...s.might, orc: 2 } }, '1')).not.toBe(worldKey(s, '1'));
  });

  it('gives a saved world the same name after a setting or a people is added', () => {
    const s = DEFAULT_SETTINGS;
    const { fading: _fading, ...older } = s;
    expect(worldKey({ ...older, races: { human: 1 } } as never, '1')).toBe(worldKey(s, '1'));
    expect(worldKey(s, '1')).toBe('1 {}');
  });

  it('names a world from a file by its contents, never by its settings', () => {
    const a = packWorld(world);
    const b = packWorld({ ...world, timings: {} });
    expect(isFileKey(fileKey(a))).toBe(true);
    expect(fileKey(a)).not.toBe(fileKey(b));
    expect(isFileKey(worldKey(world.settings, '1'))).toBe(false);
  });

  it('makes room by letting go of the worlds opened longest ago, never the kept ones', () => {
    const cards = Array.from({ length: SHELF + 3 }, (_, i) => ({ key: `w${i}`, opened: i, kept: i < 2 }) as SavedWorld);
    const gone = toEvict(cards).map((c) => c.key);
    expect(gone.sort()).toEqual(['w2', 'w3']);
    expect(toEvict(cards.slice(0, SHELF))).toEqual([]);
  });

  it('keeps the generator version in the share link', () => {
    const state = stateFromHash('#seed=x&v=0.1.0');
    expect(state.version).toBe('0.1.0');
    expect(stateFromHash(hashFromState({ ...state, version: GENERATOR_VERSION })).version).toBe(GENERATOR_VERSION);
    expect(stateFromHash('#seed=x').version).toBeNull();
  });
});

describe('the gazetteer', () => {
  const blocks = gazetteer(api);
  const html = toHtml(api, blocks);
  const md = toMarkdown(api, blocks);

  it('links every year to an event in its chronicle', () => {
    for (const [doc, link, anchor] of [
      [html, /href="#(e\d+)"/g, /<li id="(e\d+)"/g],
      [md, /\(#(e\d+)\)/g, /<a id="(e\d+)"/g],
    ] as const) {
      const anchors = [...doc.matchAll(anchor)].map((m) => m[1]);
      const links = new Set([...doc.matchAll(link)].map((m) => m[1]));
      expect(links.size).toBeGreaterThan(50);
      expect(new Set(anchors)).toEqual(links);
      expect(anchors.length).toBe(links.size);
    }
  });

  it('has a chapter for each standing realm and seat, and leaves nothing undefined', () => {
    for (const r of api.realms().filter((x) => x.fell === null)) expect(md).toContain(`### ${r.name}`);
    for (const t of api.settlementsAt(399).filter((x) => x.capital)) expect(md).toContain(`### ${t.name}`);
    for (const doc of [html, md]) expect(doc).not.toMatch(/undefined|NaN|\[object|null/);
  });

  it('writes a name as text, never as markup', () => {
    expect(html).not.toContain('<b>&"1"');
    expect(html).toContain('ex &lt;b&gt;&amp;&quot;1&quot;&lt;/b&gt;');
    expect(md).toContain('ex \\<b\\>');
    expect(fileName(api, '.md')).toBe('guf-world-ex-b-1-b.md');
  });
});

describe('the Obsidian vault', () => {
  const notes = vault(api);
  const byName = new Map(notes.map((n) => [n.path.split('/').pop()!.replace(/\.md$/, ''), n.data as string]));

  it('has one note for everything, with names that differ and that any system accepts', () => {
    const s = api.summary();
    expect(notes.length).toBe(1 + s.settlements + s.realms + s.figures + s.beasts + s.artifacts + 2 * s.eras + api.historyBook().faiths.length);
    expect(new Set([...byName.keys()].map((n) => n.toLowerCase())).size).toBe(notes.length);
    for (const n of notes) expect(n.path).not.toMatch(/[\\:*?"<>|#^[\]]|\/\/|[ .]\/|undefined/);
  });

  it('has no dead links, to notes or to events', () => {
    const blocks = new Map([...byName].map(([n, d]) => [n, new Set([...d.matchAll(/ \^(e\d+)$/gm)].map((m) => m[1]))]));
    let links = 0;
    const dead: string[] = [];
    for (const [n, d] of byName) {
      for (const m of d.matchAll(/\[\[([^\]|#]+)(?:#\^(e\d+))?(?:\|[^\]]*)?\]\]/g)) {
        links++;
        if (!byName.has(m[1]!) || (m[2] && !blocks.get(m[1]!)!.has(m[2]))) dead.push(`${n}: ${m[0]}`);
      }
      expect(d, n).not.toMatch(/undefined|NaN|\[object/);
    }
    expect(dead).toEqual([]);
    expect(links).toBeGreaterThan(5000);
    // Every event stands in a chronicle, once.
    expect([...blocks.values()].reduce((a, b) => a + b.size, 0)).toBe(api.summary().events);
  });

  it('tells how a fallen realm fell', () => {
    const fallen = api.realms().find((r) => r.fell !== null)!;
    const note = byName.get(fallen.name)!;
    expect(note).toContain(`fell: ${fallen.fell}`);
    expect(note).toContain('Last seat');
  });
});

describe('zip and raw data', () => {
  it('writes a zip others can read', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    const z = zip([{ path: 'a/ü.md', data: 'one' }, { path: 'b.bin', data: new Uint8Array([1, 2]) }], new Date(2026, 11, 22, 10, 20, 30));
    const v = new DataView(z.buffer);
    const end = z.length - 22;
    expect(v.getUint32(end, true)).toBe(0x06054b50);
    expect(v.getUint16(end + 10, true)).toBe(2);
    let at = v.getUint32(end + 16, true);
    const names: string[] = [];
    for (let i = 0; i < 2; i++) {
      expect(v.getUint32(at, true)).toBe(0x02014b50);
      const len = v.getUint16(at + 28, true);
      names.push(text.decode(z.subarray(at + 46, at + 46 + len)));
      expect(v.getUint32(v.getUint32(at + 42, true), true)).toBe(0x04034b50);
      at += 46 + len;
    }
    expect(names).toEqual(['a/ü.md', 'b.bin']);
    expect(at).toBe(end);
  });

  it('gives other tools every record', () => {
    const raw = JSON.parse(rawData(api));
    const s = api.summary();
    expect(raw.events.length).toBe(s.events);
    expect(raw.settlements.length).toBe(s.settlements);
    expect(raw.figures.length).toBe(s.figures);
    expect(raw.settings.seed).toBe(world.settings.seed);
  });
});

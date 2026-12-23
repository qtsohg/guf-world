import type { EventView, HookView, TaleLineView, TaleView, WorldApi } from '../gen/api';
import { cap, listed, num, roughly, standing } from './words';
import type { ZipEntry } from './zip';

/**
 * The world as an Obsidian vault (DESIGN.md §7): a folder of Markdown notes,
 * one for every settlement, realm, person, beast, treasure, faith and age,
 * linked to each other. Every event stands in the chronicle of its age with
 * a block id, and every claim links to its event there.
 */
type Kind = 'realm' | 'town' | 'figure' | 'beast' | 'artifact' | 'faith' | 'era' | 'chronicle';

const FOLDER: Record<Kind, string> = {
  realm: 'Realms', town: 'Places', figure: 'People', beast: 'Beasts', artifact: 'Treasures', faith: 'Faiths', era: 'Ages', chronicle: 'Chronicle',
};
/** What sets two notes with one name apart. */
const TELL: Record<Kind, string> = { realm: 'realm', town: 'place', figure: 'person', beast: 'beast', artifact: 'treasure', faith: 'faith', era: 'age', chronicle: 'chronicle' };

/** What neither Obsidian links nor file systems allow in a name. */
const clean = (t: string) => cap(t.replace(/[\\/:*?"<>|#^[\]]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '')) || 'Unnamed';

/** `map` is a JPEG to show on the first page. */
export function vault(api: WorldApi, map?: Uint8Array): ZipEntry[] {
  const now = api.years - 1;
  const s = api.summary();
  const book = api.historyBook();
  const realms = api.realms();
  const eras = api.eras();
  const towns = api.settlementsAt(now);
  const figures = Array.from({ length: s.figures }, (_, i) => api.figure(i));
  const beasts = Array.from({ length: s.beasts }, (_, i) => api.beast(i));
  const artifacts = Array.from({ length: s.artifacts }, (_, i) => api.artifact(i));

  // Every note's name first, so notes can link to ones not written yet.
  // Names must differ across the whole vault, whatever the case: Obsidian links by name alone.
  const used = new Set(['world', 'map']);
  const names = new Map<string, string>();
  const claim = (kind: Kind, id: number, name: string) => {
    const base = clean(name);
    let n = base;
    for (let k = 1; used.has(n.toLowerCase()); k++) n = k === 1 ? `${base} (${TELL[kind]})` : `${base} (${TELL[kind]} ${k})`;
    used.add(n.toLowerCase());
    names.set(`${kind}${id}`, n);
  };
  for (const r of realms) claim('realm', r.id, r.name);
  for (const t of towns) claim('town', t.id, t.name);
  for (const e of eras) claim('era', e.id, e.name);
  for (const b of beasts) claim('beast', b.id, b.name);
  for (const a of artifacts) claim('artifact', a.id, a.name);
  for (const f of book.faiths) claim('faith', f.id, f.name);
  for (const f of figures) claim('figure', f.id, f.fullName);
  for (const e of eras) claim('chronicle', e.id, `Chronicle of ${e.name}`);

  const nameOf = (kind: Kind, id: number) => names.get(`${kind}${id}`)!;
  const link = (kind: Kind, id: number, text?: string) => {
    const n = nameOf(kind, id);
    return !text || text === n ? `[[${n}]]` : `[[${n}|${text}]]`;
  };
  /** A year that opens the event in its chronicle. */
  const eraOf = (year: number) => eras.filter((e) => e.from <= year).at(-1) ?? eras[0]!;
  const at = (e: { id: number; year: number }) => `[[${nameOf('chronicle', eraOf(e.year).id)}#^e${e.id}|${e.year}]]`;

  /** The note being written, which needs no links to itself. */
  let self = '';
  /** A sentence with the names of those in its event turned into links, each once. */
  const linked = (text: string, e: EventView): string => {
    const targets: [string, string][] = [];
    const add = (name: string, l: string) => name && targets.push([name, l]);
    for (const id of e.artifacts) add(artifacts[id]!.name, link('artifact', id, artifacts[id]!.name));
    for (const id of e.beasts) add(beasts[id]!.name, link('beast', id, beasts[id]!.name));
    for (const id of e.figures) {
      add(figures[id]!.fullName, link('figure', id, figures[id]!.fullName));
      add(figures[id]!.name, link('figure', id, figures[id]!.name));
    }
    for (const id of e.realms) add(realms[id]!.name, link('realm', id, realms[id]!.name));
    if (e.settlement !== null) add(towns[townAt.get(e.settlement)!]!.name, link('town', e.settlement, towns[townAt.get(e.settlement)!]!.name));
    // Longest first: "Kingdom of Fieldwall" before "Fieldwall".
    targets.sort((a, b) => b[0].length - a[0].length);
    let parts: { text: string; done: boolean }[] = [{ text, done: false }];
    const seen = new Set<string>();
    for (const [name, l] of targets) {
      const note = l.replace(/\|.*/, '');
      if (seen.has(note) || note.replace(/[[\]]/g, '') === self) continue;
      const i = parts.findIndex((p) => !p.done && find(p.text, name) >= 0);
      if (i < 0) continue;
      seen.add(note);
      const p = parts[i]!.text;
      const j = find(p, name);
      parts = [...parts.slice(0, i), { text: p.slice(0, j), done: false }, { text: l, done: true }, { text: p.slice(j + name.length), done: false }, ...parts.slice(i + 1)];
    }
    return parts.map((p) => p.text).join('');
  };
  const townAt = new Map(towns.map((t, i) => [t.id, i]));
  const event = (e: EventView) => `- ${at(e)} ${linked(e.text, e)}`;
  const events = (title: string, es: EventView[]) => (es.length ? [`## ${title}`, es.map(event).join('\n')] : []);
  const line = (l: TaleLineView) => `${linked(l.text, api.event(l.event.id))} (${at(l.event)})`;
  const tale = (t: TaleView) => t.filter((p) => p.length).map((p) => `${p.map((l) => linked(l.text, api.event(l.event.id))).join(' ')} (${[...new Map(p.map((l) => [l.event.id, at(l.event)])).values()].join(', ')})`);
  const hook = (k: HookView) => `- **${cap(k.title)}** (${k.where}). ${line(k.because)} *${k.goal}*`;

  const out: ZipEntry[] = [];
  const root = clean(`Guf-world ${api.seed}`);
  /** Properties go in the front matter, where Obsidian can search and sort them. */
  const note = (kind: Kind, id: number, props: Record<string, string | number | boolean | null>, body: string[]) => {
    const front = Object.entries({ type: TELL[kind], ...props })
      .filter(([, v]) => v !== null && v !== '')
      .map(([k, v]) => `${k}: ${typeof v === 'string' ? JSON.stringify(v) : v}`);
    out.push({ path: `${root}/${FOLDER[kind]}/${nameOf(kind, id)}.md`, data: `---\n${front.join('\n')}\n---\n\n# ${nameOf(kind, id)}\n\n${body.filter(Boolean).join('\n\n')}\n` });
  };

  for (const e of eras) {
    self = nameOf('era', e.id);
    const p = api.eraPage(e.id);
    note('era', e.id, { from: e.from, to: e.to, mood: e.mood }, [
      ...tale(p.tale),
      ...events('Great events', p.highlights),
      ...(p.people.length ? ['## Its people', p.people.map((x) => `- ${link('figure', x.figure.id)}: ${line({ text: x.best.text, event: x.best, more: 0 })}`).join('\n')] : []),
      ...(p.realmsRose.length ? [`**Realms founded** ${p.realmsRose.map((r) => link('realm', r.id)).join(', ')}`] : []),
      ...(p.realmsFell.length ? [`**Realms fallen** ${p.realmsFell.map((r) => link('realm', r.id)).join(', ')}`] : []),
      `Every event: ${link('chronicle', e.id)}`,
    ]);
  }
  self = '';
  const byEra = new Map<number, EventView[]>(eras.map((e) => [e.id, []]));
  for (const e of api.chronicle(0)) byEra.get(eraOf(e.year).id)!.push(e);
  for (const e of eras)
    note('chronicle', e.id, { from: e.from, to: e.to }, [`Every event of ${link('era', e.id)}, in order.`, byEra.get(e.id)!.map((x) => `- **${x.year}** ${linked(x.text, x)} ^e${x.id}`).join('\n')]);

  const treasuresBy = new Map<number, number[]>();
  for (const a of artifacts) treasuresBy.set(a.maker.id, [...(treasuresBy.get(a.maker.id) ?? []), a.id]);
  const townsOf = new Map<number, typeof towns>();
  for (const t of towns) if (t.tier !== 'ruin') townsOf.set(t.realm, [...(townsOf.get(t.realm) ?? []), t]);

  for (const r of realms) {
    self = nameOf('realm', r.id);
    const whole = api.realmPage(r.id, now);
    // A fallen realm had its seat and ruler in its last year; its story runs to the end.
    const p = r.fell === null ? whole : api.realmPage(r.id, Math.max(r.founded, r.fell - 1));
    note('realm', r.id, { people: r.people, government: r.government, founded: r.founded, fell: r.fell, standing: r.fell === null, population: r.fell === null ? p.population : null }, [
      `A realm of ${r.people}, founded in ${r.founded}${r.fell === null ? '' : ` and fallen in ${r.fell}`}: ${r.government}.`,
      p.capital ? `**${r.fell === null ? 'Seat' : 'Last seat'}** ${link('town', p.capital.settlement.id)}` : '',
      p.ruler ? `**${r.fell === null ? 'Ruler' : 'Last ruler'}** ${link('figure', p.ruler.figure.id)}, since ${at({ id: p.ruler.event.id, year: p.ruler.since })}` : '',
      p.parent ? `**Broke away from** ${link('realm', p.parent.realm.id)} (${at(p.parent.event)})` : '',
      ...(r.fell === null
        ? [
            p.wars.length ? `**At war with** ${p.wars.map((w) => `${link('realm', w.enemy.id)} since ${at(w.event)}`).join(', ')}` : '',
            p.allies.length ? `**Sworn to** ${p.allies.map((a) => `${link('realm', a.realm.id)} (${at(a.event)})`).join(', ')}` : '',
            p.faith ? `**Faith** ${link('faith', p.faith.id)}` : '',
            p.treasures.length ? `**Treasures** ${p.treasures.map((a) => link('artifact', a.id)).join(', ')}` : '',
          ]
        : []),
      ...tale(whole.tale),
      ...events('Key moments', whole.keyMoments),
      ...(whole.rulers.length ? ['## Rulers', whole.rulers.map((x) => `- ${at({ id: x.event.id, year: x.from })}${x.to === null ? ' on' : ` to ${x.to}`}: ${link('figure', x.figure.id)}`).join('\n')] : []),
      ...(townsOf.has(r.id)
        ? ['## Settlements', [...townsOf.get(r.id)!].sort((a, b) => b.population - a.population || a.id - b.id).map((t) => `- ${link('town', t.id)}, ${num(t.population)}`).join('\n')]
        : []),
    ]);
  }

  for (const t of towns) {
    self = nameOf('town', t.id);
    const p = api.settlementPage(t.id, now);
    const d = p.dungeon;
    const [x, y] = api.cellCenter(t.cell);
    note('town', t.id, { kind: t.tier, people: p.raceName, realm: `[[${nameOf('realm', t.realm)}]]`, population: t.population, countryside: t.countryside, founded: p.founded, ruined: p.ruined?.year ?? null, seat: t.capital, x_km: Math.round(x), y_km: Math.round(y) }, [
      `${cap(standing(api, t))}${t.tier === 'ruin' ? '' : `, ${num(t.population)} souls${t.countryside ? `, and about ${roughly(t.countryside)} in the country round it` : ''}`}.`.replace(realms[t.realm]!.name, link('realm', t.realm, realms[t.realm]!.name)),
      p.meaning ? `The name means “${p.meaning}”.` : '',
      `**Why it is here** ${line({ text: p.whyHere.event.text, event: p.whyHere.event, more: 0 })}`,
      p.temple ? `**Temple** of ${link('faith', p.temple.faith.id)}, since ${at({ id: p.temple.event.id, year: p.temple.since })}` : '',
      ...events('Key moments', p.keyMoments),
      ...(d
        ? [
            '## For those who go in',
            `${cap(d.sizeName)}${d.nearest ? `, ${d.nearest.where} of ${link('town', d.nearest.settlement.id)}` : ''}. ${d.story.map(line).join(' ')}`,
            d.master ? line(d.master.line) : '',
            [...d.places.map((q) => `- **${q.name}.** ${line(q.line)}`), ...d.treasures.map((q) => `- ${line(q.line)}`)].join('\n'),
            d.taken.length ? `**Already gone** ${d.taken.map(line).join(' ')}` : '',
            `*Expect ${d.look}. Perhaps living there now: ${d.tenants}.*`,
          ]
        : []),
      ...(p.inns.length
        ? [
            '## Inns',
            ...p.inns.flatMap((i) => [
              `### ${i.name}`,
              `${cap(i.qualityName)}, ${i.price} a day. **${i.keeper.name}** ${i.keeper.habit}. ${i.memory ? `${line(i.memory)} ` : ''}On the table: ${i.fare}.`,
              `**The name** ${line(i.namedFor)}`,
              ...i.rumours.map((r) => `> “${linked(r.text, api.event(r.event.id))}” (${at(r.event)})`),
            ]),
          ]
        : []),
      ...(p.hooks.length ? ['## Adventure hooks', p.hooks.map(hook).join('\n')] : []),
      ...(p.people.length ? ['## People', p.people.map((q) => `- ${link('figure', q.figure.id)}: ${line({ text: q.event.text, event: q.event, more: 0 })}`).join('\n')] : []),
      ...(p.owners.length > 1 ? ['## Held by', p.owners.map((o) => `- from ${at({ id: o.event.id, year: o.from })}: ${link('realm', o.realm.id)}`).join('\n')] : []),
    ]);
  }

  for (const f of figures) {
    self = nameOf('figure', f.id);
    const p = api.figurePage(f.id);
    note('figure', f.id, { role: f.role, people: f.people, realm: `[[${nameOf('realm', f.realm)}]]`, born: f.born, died: f.died }, [
      `${cap(f.role)} of the ${link('realm', f.realm)}${f.traits.length ? `, ${listed(f.traits)}` : ''}.${p.parent ? ` Child of ${link('figure', p.parent.id)}.` : ''}`,
      ...tale(p.tale),
      treasuresBy.has(f.id) ? `**Made** ${treasuresBy.get(f.id)!.map((a) => link('artifact', a)).join(', ')}` : '',
      ...events('Deeds', p.deeds),
    ]);
  }
  for (const b of beasts) {
    self = nameOf('beast', b.id);
    const p = api.beastPage(b.id);
    note('beast', b.id, { kind: b.kind, arrived: b.arrived, died: b.died, alive: b.died === null, raids: b.raids, dead: b.kills }, [
      ...tale(p.tale),
      b.villain ? `**Once** ${link('figure', b.villain.id)}` : '',
      b.slainBy ? `**Slain by** ${link('figure', b.slainBy.id)}` : '',
      p.hoard.length ? `**Hoard** ${p.hoard.map((a) => link('artifact', a.id)).join(', ')}` : '',
      ...events('Deeds', p.deeds),
    ]);
  }
  for (const a of artifacts) {
    self = nameOf('artifact', a.id);
    const p = api.artifactPage(a.id);
    note('artifact', a.id, { kind: a.kind, made: a.made, lost: a.lost, where: a.where }, [`${cap(a.kind)}, made by ${link('figure', a.maker.id)} in ${at({ id: a.event.id, year: a.made })}. Now ${a.where}.`, ...tale(p.tale), ...events('Its story', p.story)]);
  }
  for (const f of book.faiths) {
    self = nameOf('faith', f.id);
    note('faith', f.id, { deity: f.deity, domain: f.domain, founded: f.founded, temples: f.temples }, [
      `For ${f.deity}, ${f.domain}. ${num(f.temples)} ${f.temples === 1 ? 'temple stands' : 'temples stand'}.`,
      f.parent ? `**Broke away from** ${link('faith', f.parent.id)}` : '',
      event(f.event),
    ]);
  }

  const living = towns.filter((t) => t.tier !== 'ruin');
  if (map) out.push({ path: `${root}/Map.jpg`, data: map });
  out.unshift({
    path: `${root}/World.md`,
    data: `${[
      `# The world of ${clean(api.seed)}`,
      `The year is ${now}. ${num(living.length)} settlements stand, in ${num(realms.filter((r) => r.fell === null).length)} realms.`,
      map ? '![[Map.jpg]]' : '',
      '## The ages',
      eras.map((e) => `- ${link('era', e.id)}, ${e.from} to ${e.to}`).join('\n'),
      '## The realms',
      realms.filter((r) => r.fell === null).map((r) => `- ${link('realm', r.id)}, of ${r.people}`).join('\n'),
      '## Seats and cities',
      living.filter((t) => t.capital || t.tier === 'city' || t.tier === 'metropolis').sort((a, b) => b.population - a.population || a.id - b.id).map((t) => `- ${link('town', t.id)}, ${num(t.population)}`).join('\n'),
      beasts.some((b) => b.died === null) ? '## Beasts at large' : '',
      beasts.filter((b) => b.died === null).map((b) => `- ${link('beast', b.id)}, a ${b.kind}`).join('\n'),
      '## Treasures',
      artifacts.map((a) => `- ${link('artifact', a.id)}, ${a.where}`).join('\n'),
      '## Faiths',
      book.faiths.map((f) => `- ${link('faith', f.id)}`).join('\n'),
      '## About these notes',
      `Made by Guf-world, with version ${api.version} of its world generator. The history is recorded: a year opens the event behind a sentence. Innkeepers, food, prices, the look of ruins and what may live there, and what a party could do are suggestions. Keep your own notes in files of your own, so that a newer copy of this folder never overwrites them.`,
    ]
      .filter(Boolean)
      .join('\n\n')}\n`,
  });
  return out;
}

/** Where a name stands as a whole word, or -1. */
function find(text: string, name: string): number {
  for (let i = text.indexOf(name); i >= 0; i = text.indexOf(name, i + 1)) {
    const before = text[i - 1];
    const after = text[i + name.length];
    if (!(before && /[\p{L}\p{N}-]/u.test(before)) && !(after && /[\p{L}\p{N}-]/u.test(after))) return i;
  }
  return -1;
}

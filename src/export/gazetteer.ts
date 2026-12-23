import type { EventView, HookView, SettlementPage, SettlementState, TaleLineView, TaleView, WorldApi } from '../gen/api';
import { cap, listed, num, roughly, standing, tierCounts } from './words';

/**
 * The gazetteer (DESIGN.md §7): the world as a book to read, print or keep,
 * as it stands at the end of its history. It is built once as plain blocks
 * and written out as Markdown or as a page for the browser to print.
 * Years are links to the chronicle at the back, where the events are.
 */
export type Inline = string | { b: string } | { i: string } | { cite: number[] };
export type Block =
  | { t: 'h'; level: 1 | 2 | 3 | 4; text: string }
  | { t: 'p'; text: Inline[]; kind?: 'lead' | 'aside' }
  | { t: 'quote'; text: Inline[] }
  | { t: 'ul'; items: Inline[][] }
  | { t: 'table'; head: string[]; rows: Inline[][][] }
  | { t: 'map' }
  | { t: 'events'; events: EventView[] };

/** How many of each the book describes; the vault has them all. */
const PLACES = 40;
const RUINS = 15;
const PEOPLE = 30;

export function gazetteer(api: WorldApi): Block[] {
  const now = api.years - 1;
  const out: Block[] = [];
  const cited = new Set<number>();
  const cite = (...ids: number[]): Inline => {
    for (const id of ids) cited.add(id);
    return { cite: [...new Set(ids)] };
  };
  const h = (level: 1 | 2 | 3 | 4, text: string) => out.push({ t: 'h', level, text });
  const p = (...text: Inline[]) => out.push({ t: 'p', text });
  const aside = (...text: Inline[]) => out.push({ t: 'p', text, kind: 'aside' });
  const event = (e: EventView): Inline[] => [cite(e.id), ` ${e.text}`];
  const events = (es: EventView[]) => es.length && out.push({ t: 'ul', items: es.map(event) });
  const line = (l: TaleLineView): Inline[] => [`${l.text} `, cite(l.event.id)];
  /** A paragraph reads undisturbed; its sources follow at the end. */
  const tale = (t: TaleView) => {
    for (const para of t) if (para.length) p(`${para.map((l) => l.text).join(' ')} `, cite(...para.map((l) => l.event.id)));
  };

  const realms = api.realms();
  const book = api.historyBook();
  const s = api.summary();
  const towns = api.settlementsAt(now);
  const living = towns.filter((x) => x.tier !== 'ruin');
  const souls = living.reduce((a, x) => a + x.population + (x.countryside ?? 0), 0);
  const standingRealms = realms.filter((r) => r.fell === null);

  h(1, `The world of ${api.seed}`);
  out.push({
    t: 'p',
    kind: 'lead',
    text: [
      `A gazetteer for the year ${now}: ${num(living.length)} settlements and about ${roughly(souls)} souls in ${num(standingRealms.length)} realms, on a land ${num(s.sizeKm[0])} km wide and ${num(s.sizeKm[1])} km from north to south.`,
    ],
  });
  out.push({ t: 'map' });
  aside('Everything told here happened in the history of this world, and a year in brackets leads to the event at the back. Innkeepers, food, prices, what a ruin looks like and who may live in it, and what a party might do are suggestions for your table.');

  h(2, 'The peoples');
  const byPeople = new Map<string, { towns: number; souls: number; realms: number }>();
  const at = (k: string) => byPeople.get(k) ?? byPeople.set(k, { towns: 0, souls: 0, realms: 0 }).get(k)!;
  const plural = new Map(realms.map((r) => [r.race, r.people]));
  for (const t of living) {
    const x = at(plural.get(t.race) ?? t.race);
    x.towns++;
    x.souls += t.population + (t.countryside ?? 0);
  }
  for (const r of standingRealms) at(r.people).realms++;
  out.push({
    t: 'table',
    head: ['People', 'Souls', 'Settlements', 'Realms they rule'],
    rows: [...byPeople].sort((a, b) => b[1].souls - a[1].souls).map(([k, v]) => [[cap(k)], [roughly(v.souls)], [num(v.towns)], [num(v.realms)]]),
  });

  h(2, 'The ages of the world');
  for (const { era } of book.ages) {
    const page = api.eraPage(era.id);
    h(3, `${cap(era.name)}, ${era.from} to ${era.to}`);
    tale(page.tale);
    events(page.highlights);
  }

  h(2, 'The realms');
  for (const page of standingRealms.map((r) => api.realmPage(r.id, now)).sort((a, b) => b.population - a.population || a.realm.id - b.realm.id)) {
    const r = page.realm;
    h(3, cap(r.name));
    aside(`A realm of ${r.people}, founded in ${r.founded}: ${r.government}. ${cap(tierCounts(page))}, and about ${roughly(page.population)} souls${page.countryside === null ? '' : ' with the country round them'}.`);
    if (page.capital) p({ b: 'Seat' }, ` ${page.capital.settlement.name}. `, ...(page.ruler ? [{ b: 'Ruler' }, ` ${page.ruler.figure.fullName}, since ${page.ruler.since} `, cite(page.ruler.event.id)] : []));
    if (page.wars.length) p({ b: 'At war with' }, ' ', ...page.wars.flatMap((w): Inline[] => [`the ${w.enemy.name}, since ${w.since} `, cite(w.event.id), ' ']));
    if (page.allies.length) p({ b: 'Sworn to' }, ' ', ...page.allies.flatMap((a): Inline[] => [`the ${a.realm.name} `, cite(a.event.id), ' ']));
    if (page.faith) p({ b: 'Faith' }, ` ${cap(page.faith.name)}, for ${page.faith.deity} `, cite(page.faith.event.id));
    if (page.treasures.length) p({ b: 'Treasures' }, ' ', ...page.treasures.flatMap((a): Inline[] => [`${a.name}, ${a.kind} `, cite(a.event.id), ' ']));
    tale(page.tale);
  }
  const fallen = realms.filter((r) => r.fell !== null);
  if (fallen.length) {
    h(3, 'Realms that are no more');
    out.push({
      t: 'table',
      head: ['Realm', 'People', 'Founded', 'Fell'],
      rows: fallen.map((r) => [[cap(r.name)], [r.people], [String(r.founded)], [String(r.fell)]]),
    });
  }

  h(2, 'Seats and cities');
  const pages = living
    .filter((x) => x.capital || x.tier === 'city' || x.tier === 'metropolis')
    .sort((a, b) => Number(b.capital) - Number(a.capital) || b.population - a.population || a.id - b.id)
    .slice(0, PLACES);
  if (!pages.length) p('No realm has a seat, and no town has grown to a city.');
  // Neighbours share their troubles; each hook is told once, at the first place that has it.
  const told = new Set<string>();
  for (const x of pages) place(x, api.settlementPage(x.id, now));

  function place(x: SettlementState, page: SettlementPage) {
    h(3, page.name);
    aside(`${cap(standing(api, x))}, ${num(x.population)} souls${x.countryside ? `, and about ${roughly(x.countryside)} in the country round it` : ''}${page.meaning ? `. The name means “${page.meaning}”` : ''}.`);
    p({ b: 'Why it is here' }, ` ${page.whyHere.event.text} `, cite(page.whyHere.event.id));
    events(page.keyMoments.filter((e) => e.id !== page.whyHere.event.id));
    if (page.temple) p({ b: 'Temple' }, ` of ${page.temple.faith.name}, since ${page.temple.since} `, cite(page.temple.event.id));
    for (const inn of page.inns) {
      h(4, inn.name);
      p(`${cap(inn.qualityName)}, ${inn.price} a day. `, { b: inn.keeper.name }, ` ${inn.keeper.habit}. `, ...(inn.memory ? [...line(inn.memory), ' '] : []), `On the table: ${inn.fare}. The name: `, ...line(inn.namedFor));
      for (const r of inn.rumours) out.push({ t: 'quote', text: [`“${r.text}” `, cite(r.event.id)] });
    }
    hooks(page.hooks);
  }
  function hooks(all: HookView[]) {
    const fresh = all.filter((k) => !told.has(`${k.kind} ${k.title}`));
    if (!fresh.length) return;
    for (const k of fresh) told.add(`${k.kind} ${k.title}`);
    h(4, 'Adventure hooks');
    out.push({ t: 'ul', items: fresh.map((k): Inline[] => [{ b: cap(k.title) }, ` (${k.where}). `, ...line(k.because), ' ', { i: k.goal }]) });
  }

  const ruins = towns
    .filter((x) => x.tier === 'ruin')
    .map((x) => ({ x, page: api.settlementPage(x.id, now) }))
    .filter(({ page }) => page.dungeon && page.ruined)
    .sort((a, b) => score(b.page) - score(a.page) || a.x.id - b.x.id)
    .slice(0, RUINS);
  if (ruins.length) h(2, 'Ruins to explore');
  for (const { page } of ruins) {
    const d = page.dungeon!;
    h(3, page.name);
    aside(`${cap(d.sizeName)}${d.nearest ? `, ${d.nearest.where} of ${d.nearest.settlement.name}` : ''}. Fell in ${page.ruined!.year}, and held ${num(page.ruined!.peak)} souls at its height.`);
    p(`${d.story.map((l) => l.text).join(' ')} `, ...(d.story.length ? [cite(...d.story.map((l) => l.event.id))] : []));
    if (d.master) p(...line(d.master.line));
    out.push({ t: 'ul', items: [...d.places.map((q): Inline[] => [{ b: `${q.name}.` }, ' ', ...line(q.line)]), ...d.treasures.map((q) => line(q.line))] });
    for (const l of d.taken) p({ b: 'Already gone' }, ' ', ...line(l));
    p({ i: `Expect ${d.look}. Perhaps living there now: ${d.tenants}.` });
  }

  const beasts = book.beasts.filter((b) => b.died === null);
  if (beasts.length) {
    h(2, 'Beasts still at large');
    for (const b of beasts) {
      h(3, b.name);
      aside(`A ${b.kind}, here since ${b.arrived}. ${b.raids ? `${num(b.raids)} ${b.raids === 1 ? 'raid' : 'raids'}, ${num(b.kills)} dead.` : 'It has raided no one yet.'}`);
      tale(api.beastPage(b.id).tale);
    }
  }
  if (book.artifacts.length) {
    h(2, 'Treasures');
    out.push({
      t: 'table',
      head: ['Treasure', 'What it is', 'Made by', 'Where it is now'],
      rows: book.artifacts.map((a) => [[{ b: cap(a.name) }, ' ', cite(a.event.id)], [a.kind], [`${a.maker.fullName}, ${a.made}`], [a.where]]),
    });
  }
  if (book.faiths.length) {
    h(2, 'Faiths');
    out.push({
      t: 'ul',
      items: book.faiths.map((f): Inline[] => [{ b: cap(f.name) }, `, for ${f.deity}, ${f.domain}. ${num(f.temples)} ${f.temples === 1 ? 'temple' : 'temples'}${f.parent ? `, broken away from ${f.parent.name}` : ''}. `, cite(f.event.id)]),
    });
  }
  if (book.people.length) {
    h(2, 'People to remember');
    for (const { figure: f } of book.people.slice(0, PEOPLE)) {
      h(3, f.fullName);
      aside(`${cap(listed(f.traits)) || 'Of no known temper'}. Of the ${realms[f.realm]!.name}, born ${f.born < 0 ? 'before the count of years' : `in ${f.born}`}${f.died === null ? '' : `, died in ${f.died}`}.`);
      tale(api.figurePage(f.id).tale);
    }
  }

  h(2, 'The chronicle');
  aside('The events this book rests on, in order.');
  out.push({ t: 'events', events: [...cited].map((id) => api.event(id)).sort((a, b) => a.year - b.year || a.id - b.id) });
  return out;
}

/** Ruins with something to find come first, then the greatest places. */
const score = (p: SettlementPage) => p.dungeon!.treasures.length * 4000 + (p.dungeon!.master ? 6000 : 0) + p.ruined!.peak;

const mdText = (t: string) => t.replace(/[\\`*_[\]<>|#]/g, '\\$&');

/** `mapFile` is a picture to show at the top, by its path beside the book. */
export function toMarkdown(api: WorldApi, blocks: Block[], mapFile?: string): string {
  const inline = (xs: Inline[]) =>
    xs
      .map((x) =>
        typeof x === 'string' ? mdText(x)
        : 'b' in x ? `**${mdText(x.b)}**`
        : 'i' in x ? `*${mdText(x.i)}*`
        : `(${x.cite.map((id) => `[${api.event(id).year}](#e${id})`).join(', ')})`,
      )
      .join('')
      .trim();
  return `${blocks
    .map((b) => {
      switch (b.t) {
        case 'h':
          return `${'#'.repeat(b.level)} ${mdText(b.text)}`;
        case 'p':
          return b.kind === 'aside' ? `*${inline(b.text)}*` : inline(b.text);
        case 'quote':
          return `> ${inline(b.text)}`;
        case 'ul':
          return b.items.map((i) => `- ${inline(i)}`).join('\n');
        case 'table':
          return [b.head, b.head.map(() => '---'), ...b.rows.map((r) => r.map(inline))].map((r) => `| ${r.join(' | ')} |`).join('\n');
        case 'map':
          return mapFile ? `![The map](${mapFile})` : '';
        case 'events':
          return b.events.map((e) => `- <a id="e${e.id}"></a>**${e.year}** ${mdText(e.text)}`).join('\n');
      }
    })
    .filter(Boolean)
    .join('\n\n')}\n`;
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** One page that needs nothing else: read it, print it, or save it as a PDF from the print dialog. */
export function toHtml(api: WorldApi, blocks: Block[], mapUrl?: string): string {
  const inline = (xs: Inline[]) =>
    xs
      .map((x) =>
        typeof x === 'string' ? esc(x)
        : 'b' in x ? `<b>${esc(x.b)}</b>`
        : 'i' in x ? `<i>${esc(x.i)}</i>`
        : `<span class="cite">(${x.cite.map((id) => `<a href="#e${Number(id)}">${Number(api.event(id).year)}</a>`).join(', ')})</span>`,
      )
      .join('')
      .trim();
  const chapters = blocks.flatMap((b, i) => (b.t === 'h' && b.level === 2 ? [{ text: b.text, id: `c${i}` }] : []));
  const body = blocks
    .map((b, i) => {
      switch (b.t) {
        case 'h':
          return `<h${b.level}${b.level === 2 ? ` id="c${i}"` : ''}>${esc(b.text)}</h${b.level}>`;
        case 'p':
          return `<p${b.kind ? ` class="${b.kind}"` : ''}>${inline(b.text)}</p>`;
        case 'quote':
          return `<blockquote>${inline(b.text)}</blockquote>`;
        case 'ul':
          return `<ul>${b.items.map((x) => `<li>${inline(x)}</li>`).join('')}</ul>`;
        case 'table':
          return `<table><thead><tr>${b.head.map((x) => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((x) => `<td>${inline(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
        case 'map':
          return `${mapUrl ? `<img src="${esc(mapUrl)}" alt="The map">` : ''}<nav><ol>${chapters.map((c) => `<li><a href="#${c.id}">${esc(c.text)}</a></li>`).join('')}</ol></nav>`;
        case 'events':
          return `<ul class="events">${b.events.map((e) => `<li id="e${Number(e.id)}"><b>${Number(e.year)}</b> ${esc(e.text)}</li>`).join('')}</ul>`;
      }
    })
    .join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(`The world of ${api.seed}`)}</title>
<style>
:root { color-scheme: light; }
body { margin: 0; background: #e8dcbf; color: #2b2116; font: 1.05rem/1.55 Georgia, 'Palatino Linotype', 'Book Antiqua', serif; }
main { max-width: 44rem; margin: 0 auto; padding: 2rem clamp(1rem, 5vw, 3.5rem) 4rem; background: #fbf6e8; }
h1, h2, h3, h4 { font-weight: normal; line-height: 1.2; text-wrap: balance; break-after: avoid; }
h1 { font-size: 2.6rem; text-align: center; margin: 1.5rem 0 0.5rem; }
h2 { font-size: 1.8rem; margin: 3.5rem 0 1rem; padding-bottom: 0.3rem; border-bottom: 3px double #a3402c; color: #7c2f1f; }
h3 { font-size: 1.3rem; margin: 2.2rem 0 0.3rem; }
h4 { font-size: 1.05rem; font-style: italic; margin: 1.1rem 0 0.2rem; color: #7c2f1f; }
p { margin: 0.5rem 0; }
.lead { text-align: center; font-size: 1.15rem; margin-bottom: 1.5rem; }
.aside { color: #6b5636; font-style: italic; }
.cite { font-size: 0.8em; color: #8a7350; white-space: normal; }
.cite a { color: inherit; }
img { display: block; width: 100%; border: 1px solid #806a48; }
nav ol { columns: 2; padding-left: 1.4rem; }
a { color: #7c2f1f; }
ul { padding-left: 1.2rem; }
li { margin: 0.25rem 0; }
blockquote { margin: 0.5rem 0; padding: 0.1rem 0 0.1rem 1rem; border-left: 3px solid #c9a86a; font-style: italic; }
table { width: 100%; border-collapse: collapse; font-size: 0.95rem; }
th, td { text-align: left; vertical-align: top; padding: 0.3rem 0.6rem 0.3rem 0; border-bottom: 1px solid #d9c9a0; }
.events { list-style: none; padding: 0; font-size: 0.9rem; }
.events li:target { background: #f3dc9f; }
#print { position: fixed; right: 1rem; bottom: 1rem; font: inherit; padding: 0.6rem 1.1rem; border: 1px solid #5b3a1e; border-radius: 4px; background: #7c2f1f; color: #fbf6e8; cursor: pointer; }
@media (max-width: 34rem) { nav ol { columns: 1; } h1 { font-size: 2rem; } table { font-size: 0.85rem; } }
@media print {
  @page { margin: 18mm 16mm; }
  body, main { background: none; }
  main { max-width: none; padding: 0; font-size: 10pt; }
  h2 { break-before: page; margin-top: 0; }
  li, tr, blockquote { break-inside: avoid; }
  #print { display: none; }
}
</style></head><body><main>
${body}
</main><button id="print" onclick="print()">Print or save as PDF</button></body></html>
`;
}

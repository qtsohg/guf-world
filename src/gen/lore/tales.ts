import { title } from '../history/figures';
import type { Artifact, Figure, HistEvent, Trait } from '../history/types';
import { RACES } from '../peoples/races';
import type { World } from '../world';
import { describeEvent } from './text';

/**
 * Tales (DESIGN.md §4.10): the recorded events of a treasure, beast, person,
 * realm or age, told as a story. The wording varies; the facts never do.
 * Every line names the events it rests on, and says nothing they don't.
 */
export interface TaleLine {
  text: string;
  /** The events behind the line, the main one first. Never empty. */
  events: number[];
}
/** Paragraphs of lines. */
export type Tale = TaleLine[][];

const ONES = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** "forty-two"; figures from a hundred up. */
export function inWords(n: number): string {
  if (n < 0 || n >= 100 || !Number.isInteger(n)) return n.toLocaleString('en-GB');
  if (n < 20) return ONES[n]!;
  return TENS[Math.floor(n / 10)]! + (n % 10 ? `-${ONES[n % 10]}` : '');
}
const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${inWords(n)} times`);
const count = (n: number, one: string, many = `${one}s`) => `${inWords(n)} ${n === 1 ? one : many}`;
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const an = (w: string) => `${/^[aeiou]/i.test(w) ? 'an' : 'a'} ${w}`;
const listed = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

const KIND: Record<Artifact['kind'], string> = {
  sword: 'sword', axe: 'axe', hammer: 'war-hammer', spear: 'spear', shield: 'shield', helm: 'helm',
  crown: 'crown', ring: 'ring', amulet: 'amulet', staff: 'staff', horn: 'horn',
};

/** What a trait looked like in a ruler. Said of their nature, not of any deed. */
const NATURE: Record<Trait, string[]> = {
  warlike: ['quick to draw a sword', 'happiest at the head of an army'],
  cautious: ['slow to move and hard to surprise', 'careful in all things'],
  ambitious: ['never content with what was already won', 'hungry for a greater name'],
  just: ['known for fair dealing', 'true to a promise'],
  cruel: ['feared more than loved', 'hard on enemies and little kinder to friends'],
  pious: ['often at prayer', 'devoted to the gods'],
  clever: ['sharper than most who sat across the table', 'always a step ahead'],
  weak: ['too soft for the times', 'easily led'],
};

export function storyteller(world: World) {
  const h = world.history;
  const seed = [...`${world.settings.seed}/${world.settings.historySeed}`].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) | 0, 7);
  const ev = (id: number) => h.events[id]!;
  const fact = (e: HistEvent, k: string) => String(e.facts[k] ?? '');
  const num = (e: HistEvent, k: string) => Number(e.facts[k] ?? 0);

  // Who took part in what.
  const index = new Map<string, HistEvent[]>();
  const effects = new Map<number, HistEvent[]>();
  for (const e of h.events) {
    const seen = new Set<string>();
    for (const a of e.actors) {
      const k = `${a.ref.kind}:${a.ref.id}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const list = index.get(k);
      if (list) list.push(e);
      else index.set(k, [e]);
    }
    for (const c of e.causes) {
      const list = effects.get(c);
      if (list) list.push(e);
      else effects.set(c, [e]);
    }
  }
  const about = (kind: string, id: number) => index.get(`${kind}:${id}`) ?? [];
  const actor = (e: HistEvent, role: string) => e.actors.find((a) => a.role === role)?.ref.id ?? -1;

  const realm = (id: number) => `the ${h.realms[id]!.name}`;
  const raceOf = (culture: number) => RACES[world.peoples.cultures[culture]!.race];
  /** "Queen Maud the Just" */
  const styled = (f: Figure) => {
    const t = h.realms[f.realm]!.rulers.some((r) => r.figure === f.id) ? title(h.realms[f.realm]!.government, f.sex) : '';
    return `${t ? `${t} ` : ''}${f.name}${f.epithet ? ` ${f.epithet}` : ''}`;
  };
  const reignIn = (r: number, year: number) => {
    let cur: { figure: number; from: number; event: number } | null = null;
    for (const x of h.realms[r]!.rulers) if (x.from <= year) cur = x;
    if (!cur) return null;
    const f = h.figures[cur.figure]!;
    return f.died !== null && f.died < year ? null : { ...cur, f };
  };

  /** One telling: remembers the last year, so time passes, and the turns of phrase used, so they don't repeat. */
  function telling() {
    const out: Tale = [[]];
    const used = new Set<string>();
    let last: number | null = null;
    const pick = (options: string[], salt: number) => {
      const start = Math.abs((Math.imul(salt + 1, 0x9e3779b1) ^ seed) >> 7) % options.length;
      for (let i = 0; i < options.length; i++) {
        const o = options[(start + i) % options.length]!;
        if (!used.has(o)) {
          used.add(o);
          return o;
        }
      }
      return options[start]!;
    };
    const say = (text: string, ...events: number[]) => {
      const t = cap(text.trim());
      out.at(-1)!.push({ text: /[.!?]$/.test(t) ? t : `${t}.`, events: [...new Set(events.filter((e) => e >= 0))] });
    };
    /** Says it with the time that has passed since the last line in front: "Nine years later, …". */
    const then = (e: HistEvent, options: string[], ...more: number[]) => {
      const text = pick(options, e.id);
      const d = last === null ? -1 : e.year - last;
      last = e.year;
      const when =
        d < 0
          ? `In the year ${e.year}`
          : d === 0
            ? pick(['That same year', 'Before the year was out', 'In the same year'], e.id)
            : d === 1
              ? pick(['The next year', 'A year later', 'Within a year'], e.id)
              : d < 100
                ? pick([`${cap(inWords(d))} years later`, `After ${inWords(d)} years`, `In the year ${e.year}`], e.id)
                : pick([`${d} years later`, `In the year ${e.year}, after ${d} years`], e.id);
      say(`${when}, ${text}`, e.id, ...more);
    };
    const paragraph = () => {
      if (out.at(-1)!.length) out.push([]);
    };
    return {
      pick,
      say,
      then,
      paragraph,
      at: (year: number) => {
        last = year;
      },
      /** The next line names its year outright, because the last one told was not a single moment. */
      afresh: () => {
        last = null;
      },
      done: () => out.filter((p) => p.length > 0),
    };
  }

  // ---- Treasures ----

  function artifactTale(id: number): Tale {
    const A = h.artifacts[id]!;
    const t = telling();
    const made = ev(A.event);
    const maker = h.figures[A.maker]!;
    const kind = KIND[A.kind];
    const home = actor(made, 'realm');
    const star = made.causes.map(ev).find((c) => c.type === 'star.fell');
    if (star) {
      const ago = made.year - star.year;
      t.at(star.year);
      t.say(`${A.name} began as a star. It fell ${fact(star, 'near') ? `${num(star, 'km') < 30 ? 'by' : `${num(star, 'km')} km from`} ${fact(star, 'near')}` : 'far from any town'} in the year ${star.year}, and left a crater`, star.id);
      t.say(`${ago < 1 ? 'Before the year was out' : ago === 1 ? 'The next year' : `${cap(inWords(ago))} years later`} ${maker.name}, a master of ${fact(made, 'town')}, had worked its metal into ${an(kind)}`, made.id);
      t.at(made.year);
    } else {
      t.at(made.year);
      t.say(
        t.pick(
          [
            `In the year ${made.year}, in ${fact(made, 'town')}, a master named ${maker.name} finished ${an(kind)} and named it ${A.name}`,
            `${A.name} is ${an(kind)}, the work of ${maker.name}, a master of ${fact(made, 'town')}, who finished it in the year ${made.year}`,
            `${maker.name} of ${fact(made, 'town')} is remembered for one thing: ${an(kind)} called ${A.name}, finished in the year ${made.year}`,
          ],
          made.id,
        ),
        made.id,
      );
    }
    const reign = home >= 0 ? reignIn(home, made.year) : null;
    if (reign && reign.from < made.year) {
      t.say(
        t.pick(
          [
            `It was made for ${realm(home)}, where ${styled(reign.f)} had ruled for ${count(made.year - reign.from, 'year')}`,
            `It went to ${realm(home)}, then in the hands of ${styled(reign.f)}`,
          ],
          made.id + 1,
        ),
        made.id,
        reign.event,
      );
    } else t.say(`It was made for ${realm(home)}`, made.id);

    const war = about('realm', home).find((e) => e.type === 'war.declared' && e.year <= made.year && made.year < warEnd(e));
    if (war) {
      const other = actor(war, 'attacker') === home ? actor(war, 'defender') : actor(war, 'attacker');
      t.say(`Those were not quiet days: the realm was at war with ${realm(other)}`, war.id);
    }

    const name = A.name;
    for (const hd of A.holders.slice(1)) {
      t.paragraph();
      const e = ev(hd.event);
      const cause = e.causes.length ? ev(e.causes[0]!) : null;
      if (e.type === 'artifact.taken' && hd.kind === 'beast') {
        const b = h.beasts[hd.id]!;
        t.then(e, [`${b.name} came down on ${fact(e, 'town')}, and when it left, ${name} was gone`, `${b.name} struck ${fact(e, 'town')} and carried ${name} off to its hoard`], ...(cause ? [cause.id] : []));
        if (cause && num(cause, 'deaths') > 0) t.say(`${num(cause, 'deaths').toLocaleString('en-GB')} people died in the raid`, cause.id);
      } else if (e.type === 'artifact.taken') {
        t.then(
          e,
          [
            `${fact(e, 'town')} fell to the ${fact(e, 'taker')}, and ${name} went with the spoils`,
            `the ${fact(e, 'taker')} took ${fact(e, 'town')} from the ${fact(e, 'loser')}, and ${name} with it`,
            `${name} changed hands by force: the ${fact(e, 'taker')} found it in ${fact(e, 'town')} when the town was theirs`,
          ],
          ...(cause ? [cause.id] : []),
        );
      } else if (e.type === 'artifact.lost' && fact(e, 'how') === 'battle') {
        const bearer = (cause ? (effects.get(cause.id) ?? []) : []).find((x) => x.type === 'ruler.died');
        t.then(e, [
          bearer ? `${fact(bearer, 'ruler')} carried it to the ${fact(e, 'place')} and fell there. ${cap(name)} was not brought back` : `it was lost at the ${fact(e, 'place')}, where its bearer fell`,
        ], ...(bearer ? [bearer.id] : []), ...(cause ? [cause.id] : []));
      } else if (e.type === 'artifact.lost') {
        const how =
          cause?.type === 'settlement.razed'
            ? `the ${fact(cause, 'attacker')} razed ${fact(e, 'place')}, and ${name} was left somewhere under the stones`
            : cause?.type === 'settlement.destroyed'
              ? `${fact(e, 'place')} was destroyed by ${fact(cause, 'disaster')}, and ${name} was lost with it`
              : cause?.type === 'realm.fell'
                ? `the ${fact(cause, 'realm')} fell, and ${name} was lost in ${fact(e, 'place')}`
                : `${name} was lost in the ruins of ${fact(e, 'place')}`;
        t.then(e, [how], ...(cause ? [cause.id] : []));
      } else if (e.type === 'artifact.found') {
        const hero = fact(e, 'hero');
        const slain = cause?.type === 'beast.slain';
        t.then(
          e,
          hero
            ? [
                slain ? `${hero} slew ${fact(cause!, 'beast')} and brought ${name} out of the hoard, for the ${fact(e, 'finder')}` : `${hero} brought ${name} out of ${fact(e, 'place')} for the ${fact(e, 'finder')}`,
                slain ? `it came back into the light: ${hero} had killed ${fact(cause!, 'beast')}, and the ${fact(e, 'finder')} had ${name}` : `${hero} brought ${name} back from ${fact(e, 'place')} for the ${fact(e, 'finder')}`,
              ]
            : [
                `the ${fact(e, 'finder')} dug ${name} out of ${fact(e, 'place')}`,
                `${name} turned up again in ${fact(e, 'place')}, and the ${fact(e, 'finder')} claimed it`,
                `searchers of the ${fact(e, 'finder')} came back from ${fact(e, 'place')} with ${name}`,
              ],
          ...(cause ? [cause.id] : []),
        );
      } else if (e.type === 'beast.died') {
        t.then(e, [`${fact(e, 'beast')} died in its lair, old and unslain, with ${name} still in the hoard`]);
      } else t.then(e, [describeEvent(e)]);
    }

    // Where it is now.
    t.paragraph();
    const now = A.holders.at(-1)!;
    const since = h.years - 1 - now.year;
    const owners = new Set(A.holders.filter((x) => x.kind === 'realm').map((x) => x.id)).size;
    const long = since > 1 ? ` in the ${count(since, 'year')} since` : ' since';
    if (now.kind === 'realm') {
      const fell = h.realms[now.id]!.fell;
      if (fell === null) t.say(A.holders.length === 1 ? `It has never left ${realm(now.id)}` : `It is with ${realm(now.id)} to this day${owners > 2 ? `, the last of ${inWords(owners)} realms to own it` : ''}`, now.event);
    } else if (now.kind === 'beast') t.say(`It lies in the hoard of ${h.beasts[now.id]!.name}, and nobody has won it back${long}`, now.event);
    else t.say(t.pick([`Nobody has found it${long}`, `It lies there still. Nobody has brought it out${long}`], A.id), now.event);
    return t.done();
  }

  /** Who fights whom: a war that was joined is the ally's own war with the attacker. */
  const sidesOf = (war: HistEvent): [number, number] => [actor(war, 'attacker'), actor(war, war.type === 'war.joined' ? 'ally' : 'defender')];

  /** The year a war ended: its peace, or the fall of either side. */
  function warEnd(war: HistEvent): number {
    const peace = (effects.get(war.id) ?? []).find((e) => e.type === 'peace');
    if (peace) return peace.year;
    const falls = sidesOf(war).map((r) => h.realms[r]!.fell ?? Infinity);
    return Math.min(h.years, ...falls);
  }

  // ---- Beasts ----

  function beastTale(id: number): Tale {
    const B = h.beasts[id]!;
    const t = telling();
    const mine = about('beast', id);
    const came = ev(B.event);
    if (B.kind === 'lich') {
      const razed = came.causes.length ? ev(came.causes[0]!) : null;
      if (razed) {
        t.at(razed.year);
        t.say(razed.type === 'settlement.razed' ? `In the year ${razed.year} the ${fact(razed, 'attacker')} razed ${fact(came, 'ruin')} and left it empty` : `In the year ${razed.year} ${fact(came, 'ruin')} was destroyed by ${fact(razed, 'disaster')} and left empty`, razed.id);
      }
      t.then(came, [
        `${fact(came, 'villain')}, a sorcerer who meant never to die, went into the ruins and came out as ${B.name}`,
        `the ruins had a master again. ${cap(fact(came, 'villain'))}, a sorcerer who sought to cheat death, had become ${B.name}`,
      ]);
    } else {
      const where = fact(came, 'near') ? (num(came, 'km') < 20 ? `hard by ${fact(came, 'near')}` : `${num(came, 'km')} km from ${fact(came, 'near')}`) : 'in empty country';
      t.then(came, [`${B.name} made a lair ${where}`, `${an(B.kind)} settled ${where}. Its name was ${B.name}`, `word spread of ${an(B.kind)} ${where}: ${B.name}`]);
    }

    const raids = mine.filter((e) => e.type === 'beast.raid');
    if (raids.length) {
      t.paragraph();
      const first = raids[0]!;
      const deaths = (e: HistEvent) => num(e, 'deaths');
      const worst = raids.reduce((a, b) => (deaths(b) > deaths(a) ? b : a));
      const wait = first.year - B.arrived;
      const one = raids.every((e) => fact(e, 'name') === fact(first, 'name'));
      const blow = [`it fell upon ${fact(first, 'name')} and killed ${deaths(first).toLocaleString('en-GB')}`, `it came for ${fact(first, 'name')}, and ${deaths(first).toLocaleString('en-GB')} died`];
      if (wait >= 15) {
        t.say(`For ${inWords(wait)} years it kept to itself. Then ${t.pick(blow, first.id)}`, first.id, came.id);
        t.at(first.year);
      } else t.then(first, blow);
      if (worst !== first && one) t.then(worst, [`it did its worst: ${deaths(worst).toLocaleString('en-GB')} died in a single raid`]);
      else if (worst !== first) t.then(worst, [`it did its worst: ${deaths(worst).toLocaleString('en-GB')} died at ${fact(worst, 'name')} in a single raid`, `${fact(worst, 'name')} suffered most. ${deaths(worst).toLocaleString('en-GB')} died there in one raid`]);
      if (raids.length > 2) {
        const total = raids.reduce((a, e) => a + deaths(e), 0);
        const victims = new Map<string, number>();
        for (const e of raids) victims.set(fact(e, 'name'), (victims.get(fact(e, 'name')) ?? 0) + 1);
        const [most, n] = [...victims].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]!;
        t.say(`In all it raided ${times(raids.length)} and killed ${total.toLocaleString('en-GB')} people${one ? `, always at ${most}` : n > 2 ? `. ${most} alone was struck ${times(n)}` : ''}`, ...raids.map((e) => e.id));
      }
      const wiped = raids.flatMap((e) => effects.get(e.id) ?? []).filter((e) => e.type === 'settlement.destroyed');
      if (wiped.length) {
        const names = wiped.map((e) => fact(e, 'name'));
        if (names.length > 3) names.splice(3, Infinity, `${inWords(names.length - 3)} more`);
        t.say(`${listed(names)} never recovered. ${wiped.length === 1 ? 'It is a ruin now' : 'They are ruins now'}`, ...wiped.map((e) => e.id));
      }
      const stolen = h.artifacts.flatMap((a) => a.holders.filter((x) => x.kind === 'beast' && x.id === id).map((x) => ({ a, e: x.event })));
      if (stolen.length) t.say(`It liked fine things, too, and carried off ${listed(stolen.map((x) => x.a.name))}`, ...stolen.map((x) => x.e));
    }

    const fallen = mine.filter((e) => e.type === 'hero.fell');
    if (raids.length > 2) t.afresh();
    if (fallen.length) {
      t.paragraph();
      if (fallen.length === 1) t.then(fallen[0]!, [`${fact(fallen[0]!, 'hero')} of the ${fact(fallen[0]!, 'realm')} set out to kill it and never came back`]);
      else {
        t.say(`${cap(inWords(fallen.length))} heroes went up against it and never came back: ${listed(fallen.map((e) => fact(e, 'hero')))}`, ...fallen.map((e) => e.id));
        t.afresh();
      }
    }

    t.paragraph();
    const end = mine.find((e) => e.type === 'beast.slain' || e.type === 'beast.died');
    if (end?.type === 'beast.slain') {
      t.then(end, [`${fact(end, 'hero')} of the ${fact(end, 'realm')} killed it`, `it met ${fact(end, 'hero')} of the ${fact(end, 'realm')}, and that was the end of it`]);
      if (num(end, 'treasures')) t.say(`${cap(count(num(end, 'treasures'), 'treasure'))} came out of the hoard`, end.id);
    } else if (end) {
      t.then(end, ['it died in its lair, old and unslain', 'age did what no hero had managed, and it died in its lair']);
      if (num(end, 'treasures')) t.say(`Its hoard was never emptied by its killer, for it had none: ${count(num(end, 'treasures'), 'treasure')} lay in it when it died`, end.id);
    } else t.say(raids.length ? 'It lairs there still' : 'It lairs there still, and has never raided', (raids.at(-1) ?? came).id);
    return t.done();
  }

  // ---- People ----

  function figureTale(id: number): Tale {
    const F = h.figures[id]!;
    const t = telling();
    const mine = about('figure', id);
    const [he, his] = F.sex === 'f' ? ['she', 'her'] : ['he', 'his'];
    const people = raceOf(F.culture).adjective;
    const reigns = h.realms.flatMap((r) => r.rulers.filter((x) => x.figure === id).map((x) => ({ realm: r.id, ...x })));
    const parent = F.parent >= 0 ? h.figures[F.parent]! : null;
    const start = mine[0];
    if (!start) return [];

    if (reigns.length) {
      const first = reigns[0]!;
      const crowned = ev(first.event);
      const how = fact(crowned, 'how');
      const claim = mine.find((e) => e.type === 'succession.disputed' && actor(e, 'claimant') === id);
      const split = mine.find((e) => e.type === 'civil.war' || e.type === 'uprising');
      const age = num(crowned, 'age');
      if (split?.type === 'uprising') {
        t.at(split.year);
        t.say(`${F.name} was ${an(people)} ${F.sex === 'f' ? 'woman' : 'man'} of ${fact(split, 'seat')}, which had been under ${realm(actor(split, 'realm'))} for ${count(num(split, 'years'), 'year')}`, split.id);
        t.say(`In ${split.year} ${he} led the rising that ended it. ${cap(inWords(num(split, 'towns')))} towns followed, and ${he} became the first ruler of the ${fact(split, 'rebel')}`, split.id, crowned.id);
      } else if (split) {
        t.at(split.year);
        t.say(`${F.name} thought the crown of the ${fact(split, 'realm')} should be ${F.sex === 'f' ? 'hers' : 'his'}`, claim?.id ?? split.id);
        t.say(`${cap(count(num(split, 'towns'), 'town'))} agreed. In ${split.year} ${he} ruled them from ${fact(split, 'seat')} as the ${fact(split, 'rebel')}, and it was war`, split.id, crowned.id);
      } else {
        t.at(crowned.year);
        const came: Record<string, string[]> = {
          founder: [`${styled(F)} led the first ${raceOf(F.culture).plural} of ${realm(first.realm)} to their new home and ruled them there`],
          heir: [`${styled(F)} ${parent ? `was the child of ${styled(parent)} and ` : ''}came to the throne of ${realm(first.realm)} in ${crowned.year}, aged ${inWords(age)}`],
          regency: [`${styled(F)} was only ${inWords(age)} when the crown of ${realm(first.realm)} came to ${F.sex === 'f' ? 'her' : 'him'} in ${crowned.year}, and a regent ruled in ${his} name`],
          clan: [`the clans of ${realm(first.realm)} raised ${styled(F)} to the throne in ${crowned.year}`],
          elected: [`the great houses of ${realm(first.realm)} chose ${styled(F)} in ${crowned.year}`],
          council: [`the council of ${realm(first.realm)} elected ${styled(F)} in ${crowned.year}`],
          warband: [`${styled(F)} fought ${his} way to the chief's seat of ${realm(first.realm)} in ${crowned.year}`],
          elders: [`the elders of ${realm(first.realm)} followed ${styled(F)} from ${crowned.year}`],
        };
        t.say(t.pick(came[how] ?? [`${styled(F)} came to rule ${realm(first.realm)} in ${crowned.year}`], id), crowned.id);
      }
      if (F.traits.length) t.say(`${cap(he)} was ${listed(F.traits.map((x, i) => t.pick(NATURE[x], id + i)))}`, crowned.id);

      // The reign: what the realm did under them.
      const until = F.died ?? h.years - 1;
      const R = first.realm;
      const death = mine.find((e) => e.type === 'ruler.died');
      const during = about('realm', R).filter((e) => e.id > first.event && e.year <= until && (!death || e.id < death.id));
      t.paragraph();
      const declared = during.filter((e) => e.type === 'war.declared' && actor(e, 'ruler') === id && actor(e, 'attacker') === R);
      const suffered = during.filter((e) => e.type === 'war.declared' && actor(e, 'defender') === R && e.year > first.from);
      const taken = during.filter((e) => e.type === 'settlement.conquered' && actor(e, 'attacker') === R);
      const lost = during.filter((e) => (e.type === 'settlement.conquered' || e.type === 'settlement.razed') && actor(e, 'defender') === R);
      if (declared.length) {
        const foes = [...new Set(declared.map((e) => realm(actor(e, 'defender'))))];
        t.say(`${cap(he)} went to war ${declared.length === 1 ? `with ${foes[0]}` : `${times(declared.length)}, ${foes.length === 1 ? `always with ${foes[0]}` : `with ${listed(foes.slice(0, 3))}${foes.length > 3 ? ' among others' : ''}`}`}`, ...declared.map((e) => e.id));
      }
      if (suffered.length) t.say(`${suffered.length === 1 ? `${cap(realm(actor(suffered[0]!, 'attacker')))} declared war on ${F.sex === 'f' ? 'her' : 'him'}` : `Others brought war to ${his} borders ${times(suffered.length)}`}`, ...suffered.map((e) => e.id));
      if (taken.length || lost.length)
        t.say(
          taken.length && lost.length
            ? `Under ${F.name} the realm took ${count(taken.length, 'town')} and lost ${inWords(lost.length)}`
            : taken.length
              ? `Under ${F.name} the realm took ${count(taken.length, 'town')}${taken.length === 1 ? `, ${fact(taken[0]!, 'name')},` : ''} and lost none`
              : `Under ${F.name} the realm took nothing and lost ${count(lost.length, 'town')}`,
          ...taken.map((e) => e.id),
          ...lost.map((e) => e.id),
        );
      const oath = mine.find((e) => e.type === 'alliance.formed');
      if (oath) {
        const other = actor(oath, 'ally') === R ? oath.actors.filter((a) => a.role === 'ally')[1]!.ref.id : actor(oath, 'ally');
        t.say(`${cap(he)} swore an alliance with ${realm(other)} against the ${fact(oath, 'foe')}`, oath.id);
      }
      const blow = during.filter((e) => (e.type === 'civil.war' || e.type === 'uprising') && actor(e, 'realm') === R)[0];
      if (blow) t.say(blow.type === 'civil.war' ? `The realm split in ${his} time, when ${fact(blow, 'claimant')} set up the ${fact(blow, 'rebel')}` : `In ${blow.year} ${fact(blow, 'seat')} rose against ${F.sex === 'f' ? 'her' : 'him'} and became the ${fact(blow, 'rebel')}`, blow.id);
      const atWar = about('realm', R).some((e) => (e.type === 'war.declared' || e.type === 'war.joined') && sidesOf(e).includes(R) && e.year <= until && warEnd(e) >= first.from);
      if (!atWar && until - first.from >= 5) t.say(`The realm was at peace all ${his} days on the throne`, crowned.id);
      const works = during.filter((e) => e.type === 'artifact.made');
      if (works.length) t.say(`${cap(listed(works.slice(0, 2).map((e) => fact(e, 'artifact'))))} ${works.length === 1 ? 'was' : 'were'} made in those years`, ...works.slice(0, 2).map((e) => e.id));

      t.paragraph();
      const fell = h.realms[R]!.fell;
      if (death) {
        const years = num(death, 'reigned');
        const cause = death.causes.length ? ev(death.causes[0]!) : null;
        const how2 =
          F.deathCause === 'battle' && cause
            ? `${cap(he)} fell at the ${fact(cause, 'name')} in ${death.year}, after ${count(years, 'year')} on the throne`
            : F.deathCause === 'murder'
              ? `${cap(he)} was murdered in ${death.year}, after ${count(years, 'year')} on the throne`
              : F.deathCause === 'age'
                ? `${cap(he)} died of old age in ${death.year}, having ruled for ${count(years, 'year')}`
                : describeEvent(death);
        t.say(how2, death.id, ...(cause ? [cause.id] : []));
        const next = h.realms[R]!.rulers.find((x) => x.from >= death.year && x.figure !== id);
        const dispute = (effects.get(death.id) ?? []).find((e) => e.type === 'succession.disputed');
        if (next && dispute) t.say(`${fact(dispute, 'claimant')} disputed the crown, but it went to ${styled(h.figures[next.figure]!)}`, dispute.id, next.event);
        else if (next) t.say(`${styled(h.figures[next.figure]!)} came after`, next.event);
      } else if (F.deathCause === 'deposed' && fell !== null) {
        const fall = about('realm', R).find((e) => e.type === 'realm.fell');
        if (fall) t.say(`${cap(he)} was its last ruler. ${cap(realm(R))} fell in ${fell}`, fall.id);
      } else if (F.died === null) t.say(`${cap(he)} rules there still`, crowned.id);
      return t.done();
    }

    if (F.role === 'artisan') {
      const made = mine.find((e) => e.type === 'artifact.made');
      if (made) {
        t.at(made.year);
        t.say(`${F.name} was a master of ${fact(made, 'town')}, in ${realm(F.realm)}`, made.id);
        t.say(`In ${made.year} ${he} finished ${fact(made, 'artifact')}, ${an(KIND[fact(made, 'kind') as Artifact['kind']])}${num(made, 'starMetal') ? ' of metal from a fallen star' : ''}`, made.id);
        const A = h.artifacts[actor(made, 'artifact')]!;
        const moves = A.holders.length - 1;
        if (moves > 0) t.say(`It has changed hands ${times(moves)} since`, ...A.holders.slice(1).map((x) => x.event));
      }
    } else if (F.role === 'hero') {
      const quest = mine.find((e) => e.type === 'beast.slain' || e.type === 'hero.fell');
      if (quest) {
        const B = h.beasts[actor(quest, 'beast')]!;
        const before = about('beast', B.id).filter((e) => e.type === 'beast.raid' && e.year <= quest.year);
        const others = about('beast', B.id).filter((e) => e.type === 'hero.fell' && e.id < quest.id);
        t.at(quest.year);
        t.say(`By the year ${quest.year} ${B.name} had raided ${times(before.length)} and killed ${before.reduce((a, e) => a + num(e, 'deaths'), 0).toLocaleString('en-GB')} people`, ...before.map((e) => e.id), quest.id);
        if (others.length) t.say(`${listed(others.map((e) => fact(e, 'hero')))} had already died trying to stop it`, ...others.map((e) => e.id));
        t.say(`Then ${styled(F)} went out from ${realm(F.realm)} to find its lair`, quest.id);
        t.say(quest.type === 'beast.slain' ? `${cap(he)} came back, and the beast did not trouble anyone again` : `${cap(he)} did not come back`, quest.id);
        const won = (effects.get(quest.id) ?? []).filter((e) => e.type === 'artifact.found');
        if (won.length) t.say(`With ${F.sex === 'f' ? 'her' : 'him'} came ${listed(won.map((e) => fact(e, 'artifact')))}, out of the hoard`, ...won.map((e) => e.id));
      }
    } else if (F.role === 'villain') {
      const rose = mine.find((e) => e.type === 'beast.arrived');
      if (rose) return beastTale(actor(rose, 'beast'));
    } else if (F.role === 'general') {
      const battles = mine.filter((e) => e.type === 'battle');
      if (battles.length) {
        const great = battles.reduce((a, b) => (b.importance > a.importance ? b : a));
        const first = battles[0]!;
        t.at(first.year);
        t.say(`${styled(F)} made ${his} name in ${first.year}, leading the armies of ${realm(F.realm)} to victory at the ${fact(first, 'name')}`, first.id);
        if (battles.length > 1) t.say(`${cap(he)} won ${inWords(battles.length)} great battles in all${great !== first ? `. The ${fact(great, 'name')} in ${great.year} is the one best remembered` : ''}`, ...battles.map((e) => e.id));
        const foes = [...new Set(battles.map((e) => (actor(e, 'attacker') === F.realm ? actor(e, 'defender') : actor(e, 'attacker'))))];
        t.say(`${foes.length > 1 ? 'The enemies were' : battles.length > 1 ? 'The enemy each time was' : 'The enemy was'} ${listed(foes.slice(0, 4).map(realm))}`, ...battles.map((e) => e.id));
      }
    } else {
      const claim = mine.find((e) => e.type === 'succession.disputed');
      if (claim) {
        t.at(claim.year);
        t.say(`${F.name} claimed the crown of the ${fact(claim, 'realm')} in ${claim.year}, against ${fact(claim, 'heir')}`, claim.id);
        t.say('The claim came to nothing', claim.id);
      }
    }
    const died = mine.find((e) => e.type === 'figure.died');
    if (died && F.role !== 'villain') t.say(`${cap(he)} died in ${died.year}, aged ${inWords(num(died, 'age'))}`, died.id);
    return t.done();
  }

  // ---- Realms, up to a year ----

  function realmTale(id: number, year: number): Tale {
    const R = h.realms[id]!;
    if (R.founded > year) return [];
    const t = telling();
    const mine = about('realm', id).filter((e) => e.year <= year);
    const born = ev(R.foundingEvent);
    const folk = raceOf(R.culture).plural;
    const seat = h.settlements[R.capital]!;
    t.at(born.year);
    if (born.type === 'realm.founded') {
      const site = ev(seat.foundingEvent);
      t.say(describeEvent(site), site.id);
      t.say(t.pick([`Around it grew ${realm(id)}`, `It became the seat of ${realm(id)}`], id), born.id);
    } else if (born.type === 'uprising') {
      t.say(`The ${folk} of ${fact(born, 'seat')} had lived under ${realm(R.parent)} for ${count(num(born, 'years'), 'year')} when they rose in ${born.year}`, born.id);
      t.say(`${fact(born, 'leader')} led them, and ${inWords(num(born, 'towns'))} towns became ${realm(id)}`, born.id);
    } else {
      t.say(`${cap(realm(id))} began as a quarrel over a crown. In ${born.year} ${fact(born, 'claimant')} broke with ${realm(R.parent)}, took ${count(num(born, 'towns'), 'town')} and ruled them from ${fact(born, 'seat')}`, born.id);
    }

    // An ally joining is a war between the ally and the attacker; the defender's own war is already counted.
    const wars = mine.filter((e) => (e.type === 'war.declared' || e.type === 'war.joined') && sidesOf(e).includes(id));
    const taken = mine.filter((e) => e.type === 'settlement.conquered' && actor(e, 'attacker') === id);
    const lost = mine.filter((e) => (e.type === 'settlement.conquered' || e.type === 'settlement.razed') && actor(e, 'defender') === id);
    if (wars.length) {
      t.paragraph();
      const foes = new Map<number, HistEvent[]>();
      for (const w of wars) {
        const [a, b] = sidesOf(w);
        const foe = a === id ? b : a;
        foes.set(foe, [...(foes.get(foe) ?? []), w]);
      }
      const [worst, clashes] = [...foes].sort((a, b) => b[1].length - a[1].length || a[0] - b[0])[0]!;
      const first = clashes[0]!;
      t.say(clashes.length > 1 ? `Its great enemy was ${realm(worst)}. They were at war ${times(clashes.length)}, first in ${first.year}` : `Its first war came in ${wars[0]!.year}`, ...(clashes.length > 1 ? clashes : [wars[0]!]).map((e) => e.id));
      if (clashes.length > 1 && first.type === 'war.declared') t.say(`It began when ${lowerStart(describeEvent(first))}`, first.id);
      if (taken.length || lost.length)
        t.say(
          `In all its wars it took ${taken.length ? count(taken.length, 'town') : 'nothing'} and lost ${lost.length ? inWords(lost.length) : 'none'}`,
          ...taken.map((e) => e.id),
          ...lost.map((e) => e.id),
        );
    }

    // The turns of its story, in order.
    const turns = mine
      .filter((e) => e.id !== born.id && ['civil.war', 'uprising', 'capital.moved', 'alliance.formed', 'artifact.made', 'beast.slain'].includes(e.type) && (e.type !== 'civil.war' && e.type !== 'uprising' ? true : actor(e, 'realm') === id))
      .sort((a, b) => b.importance - a.importance || a.id - b.id)
      .filter((e, i, all) => all.slice(0, i).filter((x) => x.type === e.type).length < 2)
      .slice(0, 4)
      .sort((a, b) => a.id - b.id);
    if (turns.length) {
      t.paragraph();
      t.afresh();
      for (const e of turns) {
        const text =
          e.type === 'civil.war'
            ? `${fact(e, 'claimant')} split the realm and took ${count(num(e, 'towns'), 'town')} away as the ${fact(e, 'rebel')}`
            : e.type === 'uprising'
              ? `${fact(e, 'seat')} rose against it and became the ${fact(e, 'rebel')}`
              : e.type === 'capital.moved'
                ? `${fact(e, 'from')} was lost, and the seat moved to ${fact(e, 'to')}`
                : e.type === 'alliance.formed'
                  ? actor(e, 'against') === id
                    ? `the ${fact(e, 'a')} and the ${fact(e, 'b')} swore an alliance against it`
                    : `it swore an alliance with ${fact(e, 'a') === R.name ? `the ${fact(e, 'b')}` : `the ${fact(e, 'a')}`} against the ${fact(e, 'foe')}`
                  : e.type === 'artifact.made'
                    ? `${fact(e, 'maker')} of ${fact(e, 'town')} made ${fact(e, 'artifact')}`
                    : `${fact(e, 'hero')} went out and killed ${fact(e, 'beast')}`;
        t.then(e, [text]);
      }
    }

    // Its longest reign, and its end.
    t.paragraph();
    const reigns = R.rulers
      .filter((x) => x.from <= year)
      .map((x, i, all) => ({ ...x, to: Math.min(year, all[i + 1]?.from ?? R.fell ?? year) }));
    const longest = reigns.reduce((a, b) => (b.to - b.from > a.to - a.from ? b : a));
    if (reigns.length > 1) t.say(`${cap(inWords(reigns.length))} rulers ${R.fell !== null && R.fell <= year ? 'led it' : 'have led it'}. ${styled(h.figures[longest.figure]!)} held on longest, ${count(longest.to - longest.from, 'year')} from ${longest.from}`, longest.event, ...reigns.map((x) => x.event));
    const fell = mine.find((e) => e.type === 'realm.fell');
    if (fell) {
      const blow = fell.causes.length ? ev(fell.causes[0]!) : null;
      const by =
        blow?.type === 'settlement.conquered'
          ? `the ${fact(blow, 'attacker')} took ${fact(blow, 'name')}, its last town`
          : blow?.type === 'settlement.razed'
            ? `the ${fact(blow, 'attacker')} razed ${fact(blow, 'name')}, its last town`
            : blow?.type === 'settlement.destroyed'
              ? `${fact(blow, 'name')}, its last town, was destroyed by ${fact(blow, 'disaster')}`
              : 'its last town was gone';
      t.say(`It ended in ${fell.year}, when ${by}. It had lasted ${count(fell.year - R.founded, 'year')}`, fell.id, ...(blow ? [blow.id] : []));
    } else if (year - R.founded >= 1) t.say(`After ${count(year - R.founded, 'year')} it still stands`, born.id);
    return t.done();
  }

  // ---- Ages ----

  function eraTale(id: number): Tale {
    const E = h.eras[id]!;
    const t = telling();
    const inside = h.events.filter((e) => e.year >= E.from && e.year <= E.to);
    const of = (type: string) => inside.filter((e) => e.type === type);
    t.at(E.from);
    const realmsThen = h.realms.filter((r) => r.founded <= E.from && (r.fell === null || r.fell > E.from));
    if (E.event < 0) {
      const arrivals = of('realm.founded');
      const peoples = [...new Set(arrivals.map((e) => fact(e, 'race')))].map((r) => RACES[r as keyof typeof RACES].plural);
      t.say(`History begins with ${count(arrivals.length, 'band')} of settlers: ${listed(peoples)}`, ...arrivals.map((e) => e.id));
      const founded = of('settlement.founded');
      if (founded.length > arrivals.length) t.say(`By the year ${founded.at(-1)!.year} they had founded ${founded.length.toLocaleString('en-GB')} settlements between them`, ...founded.map((e) => e.id));
    } else {
      const e = ev(E.event);
      t.say(`The age opened in ${e.year}. ${describeEvent(e)}`, e.id);
      const why = e.causes.map(ev).filter((c) => c.type !== e.type)[0];
      if (why) {
        const wait = e.year - why.year;
        t.say(`${wait > 1 ? `Its cause lay ${count(wait, 'year')} back` : 'The cause was close at hand'}: ${lowerStart(describeEvent(why))}`, why.id);
      }
      if (realmsThen.length > 1) t.say(`There were ${inWords(realmsThen.length)} realms in the world that year`, e.id, ...realmsThen.map((r) => r.foundingEvent));
    }

    // Three or four scenes, of different kinds, in order.
    const kinds = new Set<string>();
    const scenes = inside
      .filter((e) => e.id !== E.event && !['realm.founded', 'settlement.founded', 'settlement.grew', 'trade.established', 'figure.died', 'ruler.crowned', 'temple.built', 'faith.founded', 'succession.disputed'].includes(e.type))
      .sort((a, b) => b.importance - a.importance || a.id - b.id)
      .filter((e) => !kinds.has(e.type) && kinds.add(e.type))
      .slice(0, 4)
      .sort((a, b) => a.id - b.id);
    if (scenes.length) t.paragraph();
    t.afresh();
    for (const e of scenes) t.then(e, [lowerStart(describeEvent(e))]);

    t.paragraph();
    const fallen = of('realm.fell');
    if (fallen.length) t.say(`${cap(count(fallen.length, 'realm'))} did not outlive the age: ${listed(fallen.slice(0, 5).map((e) => `the ${fact(e, 'realm')}`))}${fallen.length > 5 ? ' among them' : ''}`, ...fallen.map((e) => e.id));
    const takers = new Map<string, HistEvent[]>();
    for (const e of of('settlement.conquered')) takers.set(fact(e, 'attacker'), [...(takers.get(fact(e, 'attacker')) ?? []), e]);
    const top = [...takers].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))[0];
    if (top && top[1].length > 2) t.say(`Nobody gained more than the ${top[0]}, which took ${inWords(top[1].length)} towns`, ...top[1].map((e) => e.id));
    const next = h.eras[id + 1];
    if (next) {
      const e = ev(next.event);
      t.say(`It ended in ${e.year}, when ${next.name} began`, e.id);
    }
    return t.done();
  }

  return { artifactTale, beastTale, figureTale, realmTale, eraTale };
}

/** "The Horde…" to "the Horde…" in the middle of a sentence; names keep their capital. */
const lowerStart = (t: string) => t.replace(/^(The|A|An|After|At|With|Around|Civil|Fire|Honouring|Famine|Hunger) /, (w) => w.toLowerCase());

import type { WorldApi } from '../gen/api';

/** The world's records as plain JSON for other tools: everything with a name, and every event. */
export function rawData(api: WorldApi): string {
  const now = api.years - 1;
  const book = api.historyBook();
  const place = (cell: number) => api.cellCenter(cell).map((v) => Math.round(v * 10) / 10);
  const s = api.summary();
  return JSON.stringify(
    {
      format: 'guf-world raw data 1',
      note: 'Places are [x, y] in km from the north-west corner. Other links are ids into these lists.',
      version: api.version,
      settings: api.settings,
      sizeKm: api.size,
      years: api.years,
      eras: api.eras().map((e) => ({ ...e, event: e.event?.id ?? null })),
      regions: api.regions().filter((r) => r.name).map(({ labelCell, ...r }) => ({ ...r, at: place(labelCell) })),
      realms: api.realms(),
      settlements: api.settlementsAt(now).map(({ cell, ...x }) => ({ ...x, at: place(cell) })),
      figures: Array.from({ length: s.figures }, (_, i) => api.figure(i)).map((f) => ({ ...f, event: f.event?.id ?? null })),
      beasts: Array.from({ length: s.beasts }, (_, i) => api.beast(i)).map(({ lair, ...b }) => ({ ...b, at: place(lair), slainBy: b.slainBy?.id ?? null, villain: b.villain?.id ?? null, event: b.event.id })),
      artifacts: Array.from({ length: s.artifacts }, (_, i) => api.artifact(i)).map((a) => ({ ...a, maker: a.maker.id, event: a.event.id })),
      faiths: book.faiths.map((f) => ({ ...f, parent: f.parent?.id ?? null, event: f.event.id })),
      events: api.chronicle(0).map(({ cell, ...e }) => ({ ...e, at: cell === null ? null : place(cell) })),
    },
    null,
    1,
  );
}

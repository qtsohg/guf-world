import * as Comlink from 'comlink';
import type { GenWorker } from './gen.worker';

let remote: Comlink.Remote<GenWorker> | undefined;

/** The generator, running in a Web Worker. One worker for the page. */
export function generator(): Comlink.Remote<GenWorker> {
  remote ??= Comlink.wrap<GenWorker>(
    new Worker(new URL('./gen.worker.ts', import.meta.url), { type: 'module' }),
  );
  return remote;
}

// The only host APIs src/gen may use. Both exist in browsers, workers and Node.
declare const performance: { now(): number };
declare class TextEncoder {
  encode(input?: string): Uint8Array;
}

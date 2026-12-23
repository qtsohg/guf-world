// The only host APIs src/gen may use. All exist in browsers, workers and Node.
declare const performance: { now(): number };
declare class TextEncoder {
  encode(input?: string): Uint8Array<ArrayBuffer>;
}
declare class TextDecoder {
  decode(input?: Uint8Array): string;
}

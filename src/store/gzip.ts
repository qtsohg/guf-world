/** gzip through the browser's own streams. Old browsers without them store worlds unpacked. */
const pipe = async (bytes: Uint8Array<ArrayBuffer>, through: GenericTransformStream) =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(through as TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>)).arrayBuffer());

export const gzip = async (bytes: Uint8Array<ArrayBuffer>) => ('CompressionStream' in globalThis ? pipe(bytes, new CompressionStream('gzip')) : bytes);

/** Unpacks gzip; anything else comes back as it is. */
export const gunzip = async (bytes: Uint8Array<ArrayBuffer>) => (bytes[0] === 0x1f && bytes[1] === 0x8b ? pipe(bytes, new DecompressionStream('gzip')) : bytes);

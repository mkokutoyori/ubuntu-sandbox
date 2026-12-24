export function loadLittleEndianWords(target: Int32Array, bytes: Uint8Array, offset: number): void {
  for (let word = 0; word < target.length; word++) {
    const at = offset + word * 4;
    target[word] = bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24);
  }
}

export function storeLittleEndianWords(words: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(words.length * 4);
  const view = new DataView(out.buffer);
  for (let word = 0; word < words.length; word++) view.setUint32(word * 4, words[word] >>> 0, true);
  return out;
}

export function padWithBitLength(input: Uint8Array, blockSize: number, marker: number, lengthOffset: number, reservedBytes = 0): Uint8Array {
  const padded = new Uint8Array(Math.ceil((input.length + 1 + reservedBytes + blockSize - lengthOffset) / blockSize) * blockSize);
  padded.set(input);
  padded[input.length] = marker;
  const view = new DataView(padded.buffer);
  const at = padded.length - blockSize + lengthOffset;
  view.setUint32(at, (input.length << 3) >>> 0, true);
  view.setUint32(at + 4, Math.floor(input.length / 0x20000000), true);
  return padded;
}

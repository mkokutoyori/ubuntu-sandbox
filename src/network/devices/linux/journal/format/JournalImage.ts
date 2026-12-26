import { journalFieldOf, type JournalField } from '../JournalRecord';
import { littleEndian32, sipHash24 } from '@/crypto/mac/sipHash';
import { zstdCompress } from '@/network/compression/zstd/ZstdEncoder';
import { zstdDecompress } from '@/network/compression/zstd/ZstdDecoder';
import { jenkinsHash64 } from './JenkinsHash';
import { GappedBytes } from './GappedBytes';
import {
  alignObject, DATA, ENTRY, ENTRY_ARRAY, ENTRY_ARRAY_OBJECT_SIZE,
  ENTRY_OBJECT_SIZE, FIELD, FIELD_HASH_TABLE_ITEMS, FIELD_OBJECT_SIZE, HASH_ITEM_SIZE, HEADER, INCOMPATIBLE_COMPRESSED_ZSTD, OBJECT_DATA, OBJECT_DATA_HASH_TABLE, OBJECT_ENTRY, OBJECT_ENTRY_ARRAY, OBJECT_FIELD, OBJECT_FIELD_HASH_TABLE, OBJECT_HEADER_SIZE,
  OBJECT_TAG, SIGNATURE, STATE_ARCHIVED, STATE_OFFLINE, STATE_ONLINE, TAG, TAG_LENGTH, TAG_OBJECT_SIZE,
  type JournalFormat,
} from './JournalLayout';
import { concatBytes } from '@/crypto/encoding';

const INITIAL_CAPACITY = 64 * 1024;
const ENTRY_ARRAY_MINIMUM = 4;
const OBJECT_COMPRESSED_ZSTD = 4;
const DEFAULT_COMPRESS_THRESHOLD = 512;

export interface ImageIdentity {
  readonly fileId: Uint8Array;
  readonly machineId: Uint8Array;
  readonly seqnumId: Uint8Array;
  readonly bootId?: Uint8Array;
}

export interface ImageSealer {
  put(...chunks: Uint8Array[]): void;
  appendTag(): void;
  maybeAppendTag(realtimeUsec: number): void;
}

export interface ImageOptions {
  readonly format: JournalFormat;
  readonly identity: ImageIdentity;
  readonly dataTableItems: number;
  readonly compressEnabled: boolean;
  readonly compressThresholdBytes?: number;
  readonly sealed: boolean;
  allocate(offset: number, size: number): number;
}

export interface AppendedEntry {
  readonly offset: number;
  readonly xorHash: bigint;
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index++) if (left[index] !== right[index]) return false;
  return true;
}

interface ArrayTail {
  readonly array: number;
  readonly before: number;
}

export class JournalImage {
  private readonly store = new GappedBytes(INITIAL_CAPACITY);
  private sealer: ImageSealer | null = null;
  private tailLength: number;
  private readonly format: JournalFormat;
  private readonly arrayTails = new Map<number, ArrayTail>();
  private readonly fields = new Map<number, JournalField>();
  private readonly fieldTableOffset: number;
  private readonly dataTableOffset: number;

  constructor(private readonly options: ImageOptions) {
    this.format = options.format;
    this.tailLength = options.format.headerSize;
    this.writeHeader();
    this.fieldTableOffset = this.appendHashTable(OBJECT_FIELD_HASH_TABLE, FIELD_HASH_TABLE_ITEMS);
    this.dataTableOffset = this.appendHashTable(OBJECT_DATA_HASH_TABLE, options.dataTableItems);
    this.setU64(HEADER.fieldHashTableOffset, this.fieldTableOffset + OBJECT_HEADER_SIZE);
    this.setU64(HEADER.fieldHashTableSize, FIELD_HASH_TABLE_ITEMS * HASH_ITEM_SIZE);
    this.setU64(HEADER.dataHashTableOffset, this.dataTableOffset + OBJECT_HEADER_SIZE);
    this.setU64(HEADER.dataHashTableSize, options.dataTableItems * HASH_ITEM_SIZE);
  }

  get length(): number {
    return this.tailLength;
  }

  snapshot(): Uint8Array {
    return this.store.slice(0, this.tailLength);
  }

  load(bytes: Uint8Array): void {
    this.fields.clear();
    this.arrayTails.clear();
    this.store.load(bytes);
    const tail = bytes.length >= this.format.headerSize ? this.u64(HEADER.tailObjectOffset) : 0;
    const end = tail >= this.format.headerSize && tail + OBJECT_HEADER_SIZE <= bytes.length ? tail + alignObject(this.u64(tail + 8)) : this.format.headerSize;
    this.tailLength = Math.min(Math.max(end, this.format.headerSize), Math.max(bytes.length, this.format.headerSize));
    this.ensure(this.tailLength);
  }

  readEntries(): ReadonlyArray<{ readonly offset: number; readonly seqnum: number; readonly realtime: number; readonly monotonic: number; readonly bootId: Uint8Array; readonly xorHash: bigint; readonly fields: JournalField[] }> {
    const limit = this.store.capacity;
    const total = this.u64(HEADER.nEntries);
    const offsets: number[] = [];
    const visited = new Set<number>();
    for (let array = this.u64(HEADER.entryArrayOffset); array >= this.format.headerSize && array + ENTRY_ARRAY_OBJECT_SIZE <= limit && !visited.has(array) && offsets.length < total; array = this.u64(array + ENTRY_ARRAY.nextEntryArrayOffset)) {
      visited.add(array);
      const itemSize = this.format.entryArrayItemSize;
      const capacity = Math.floor((this.u64(array + 8) - ENTRY_ARRAY_OBJECT_SIZE) / itemSize);
      for (let index = 0; index < capacity && offsets.length < total; index++) {
        const at = array + ENTRY_ARRAY.items + index * itemSize;
        if (at + itemSize > limit) break;
        const item = this.offsetAt(at, itemSize);
        if (item === 0) break;
        offsets.push(item);
      }
    }
    const entries = [];
    for (const offset of offsets) {
      if (offset < this.format.headerSize || offset + ENTRY.items > limit) break;
      const fields: JournalField[] = [];
      const count = Math.max(0, Math.floor((this.u64(offset + 8) - ENTRY.items) / this.format.entryItemSize));
      for (let index = 0; index < count && offset + ENTRY.items + (index + 1) * this.format.entryItemSize <= limit; index++) {
        const data = this.entryItemAt(offset, index);
        if (data < this.format.headerSize || data + this.format.dataPayload > limit) continue;
        const field = this.sharedFieldAt(data);
        if (field !== null) fields.push(field);
      }
      entries.push({
        offset, seqnum: this.u64(offset + ENTRY.seqnum), realtime: this.u64(offset + ENTRY.realtime), monotonic: this.u64(offset + ENTRY.monotonic),
        bootId: this.slice(offset + ENTRY.bootId, 16), xorHash: this.bigU64(offset + ENTRY.xorHash), fields,
      });
    }
    return entries;
  }

  setSeqnumId(seqnumId: Uint8Array): void {
    this.store.set(seqnumId, HEADER.seqnumId);
  }

  attachSealer(sealer: ImageSealer): void {
    this.sealer = sealer;
    sealer.put(this.sealedHeader());
    sealer.put(this.objectHeaderBytes(this.fieldTableOffset), this.objectHeaderBytes(this.dataTableOffset));
    sealer.appendTag();
  }

  private writeHeader(): void {
    const { identity, format } = this.options;
    this.ensure(this.format.headerSize);
    this.store.set(new TextEncoder().encode(SIGNATURE), HEADER.signature);
    this.store.setU32(HEADER.compatibleFlags, format.compatibleFlags | (this.options.sealed ? format.sealedFlags : 0));
    this.store.setU32(HEADER.incompatibleFlags, format.incompatibleFlags | (this.options.compressEnabled ? INCOMPATIBLE_COMPRESSED_ZSTD : 0));
    this.store.setU8(HEADER.state, STATE_OFFLINE);
    this.store.set(identity.fileId, HEADER.fileId);
    this.store.set(identity.machineId, HEADER.machineId);
    this.store.set(identity.seqnumId, HEADER.seqnumId);
    if (identity.bootId !== undefined) this.store.set(identity.bootId, HEADER.tailEntryBootId);
    this.setU64(HEADER.headerSize, this.format.headerSize);
    this.setU64(HEADER.arenaSize, 0);
  }

  sealedHeader(): Uint8Array {
    const parts = [
      this.store.slice(HEADER.signature, HEADER.state - HEADER.signature),
      this.store.slice(HEADER.fileId, HEADER.tailEntryBootId - HEADER.fileId),
      this.store.slice(HEADER.seqnumId, HEADER.arenaSize - HEADER.seqnumId),
      this.store.slice(HEADER.dataHashTableOffset, HEADER.tailObjectOffset - HEADER.dataHashTableOffset),
    ];
    return concatBytes(parts);
  }

  private ensure(length: number): void {
    this.store.ensure(length);
  }

  u64(offset: number): number {
    return this.store.u64(offset);
  }

  setU64(offset: number, value: number): void {
    this.store.setU64(offset, value);
  }

  bigU64(offset: number): bigint {
    return this.store.bigU64(offset);
  }

  setBigU64(offset: number, value: bigint): void {
    this.store.setBigU64(offset, value);
  }

  u32(offset: number): number {
    return this.store.u32(offset);
  }

  setU32(offset: number, value: number): void {
    this.store.setU32(offset, value);
  }

  slice(offset: number, length: number): Uint8Array {
    return this.store.slice(offset, length);
  }

  get state(): number {
    return this.store.u8(HEADER.state);
  }

  setState(state: typeof STATE_OFFLINE | typeof STATE_ONLINE | typeof STATE_ARCHIVED): void {
    this.store.setU8(HEADER.state, state);
  }

  private objectHeaderBytes(offset: number): Uint8Array {
    return this.slice(offset, OBJECT_HEADER_SIZE);
  }

  private appendObject(type: number, size: number, bodyIsSparse = false): number {
    const tail = this.u64(HEADER.tailObjectOffset);
    const offset = tail === 0 ? this.format.headerSize : tail + alignObject(this.u64(tail + 8));
    const allocated = this.options.allocate(offset, size);
    this.setU64(HEADER.arenaSize, allocated - this.format.headerSize);
    const end = offset + alignObject(size);
    if (bodyIsSparse) this.store.openGap(offset + OBJECT_HEADER_SIZE, end - offset - OBJECT_HEADER_SIZE);
    this.ensure(end);
    this.store.setU8(offset, type);
    this.setU64(offset + 8, size);
    this.setU64(HEADER.tailObjectOffset, offset);
    this.setU64(HEADER.nObjects, this.u64(HEADER.nObjects) + 1);
    this.tailLength = end;
    return offset;
  }

  private appendHashTable(type: number, items: number): number {
    return this.appendObject(type, OBJECT_HEADER_SIZE + items * HASH_ITEM_SIZE, type === OBJECT_DATA_HASH_TABLE);
  }

  hashOf(bytes: Uint8Array): bigint {
    const digest = sipHash24(bytes, this.options.identity.fileId);
    return (BigInt(littleEndian32(digest, 4)) << 32n) | BigInt(littleEndian32(digest, 0));
  }

  private bucketOf(hash: bigint, items: number): number {
    return Number(hash % BigInt(items));
  }

  private findField(name: Uint8Array, hash: bigint): number {
    const bucket = this.fieldTableOffset + OBJECT_HEADER_SIZE + this.bucketOf(hash, FIELD_HASH_TABLE_ITEMS) * HASH_ITEM_SIZE;
    let depth = 0;
    for (let offset = this.u64(bucket); offset !== 0; offset = this.u64(offset + FIELD.nextHashOffset)) {
      depth++;
      if (this.bigU64(offset + FIELD.hash) !== hash) continue;
      const size = this.u64(offset + 8) - FIELD.payload;
      if (!sameBytes(this.slice(offset + FIELD.payload, size), name)) continue;
      this.noteDepth(HEADER.fieldHashChainDepth, depth - 1);
      return offset;
    }
    return 0;
  }

  private noteDepth(field: number, depth: number): void {
    if (depth > this.u64(field)) this.setU64(field, depth);
  }

  dataPayloadAt(offset: number): Uint8Array | null {
    const size = this.u64(offset + 8) - this.format.dataPayload;
    if (size < 0 || offset + this.format.dataPayload + size > this.store.capacity) return null;
    const stored = this.slice(offset + this.format.dataPayload, this.u64(offset + 8) - this.format.dataPayload);
    if ((this.store.u8(offset + 1) & OBJECT_COMPRESSED_ZSTD) === 0) return stored;
    const result = zstdDecompress(stored);
    return result.ok ? result.bytes : null;
  }

  private findData(payload: Uint8Array, hash: bigint): number {
    const bucket = this.dataTableOffset + OBJECT_HEADER_SIZE + this.bucketOf(hash, this.options.dataTableItems) * HASH_ITEM_SIZE;
    let depth = 0;
    for (let offset = this.u64(bucket); offset !== 0; offset = this.u64(offset + DATA.nextHashOffset)) {
      depth++;
      if (this.bigU64(offset + DATA.hash) !== hash) continue;
      const stored = this.dataPayloadAt(offset);
      if (stored === null || !sameBytes(stored, payload)) continue;
      this.noteDepth(HEADER.dataHashChainDepth, depth - 1);
      return offset;
    }
    return 0;
  }

  private linkHash(tableOffset: number, items: number, hash: bigint, offset: number, nextHashField: number): void {
    const bucket = tableOffset + OBJECT_HEADER_SIZE + this.bucketOf(hash, items) * HASH_ITEM_SIZE;
    const tail = this.u64(bucket + 8);
    if (tail === 0) this.setU64(bucket, offset);
    else this.setU64(tail + nextHashField, offset);
    this.setU64(bucket + 8, offset);
  }

  private appendField(name: Uint8Array): number {
    const hash = this.hashOf(name);
    const existing = this.findField(name, hash);
    if (existing !== 0) return existing;
    const offset = this.appendObject(OBJECT_FIELD, FIELD_OBJECT_SIZE + name.length);
    this.setBigU64(offset + FIELD.hash, hash);
    this.store.set(name, offset + FIELD.payload);
    this.sealField(offset);
    this.linkHash(this.fieldTableOffset, FIELD_HASH_TABLE_ITEMS, hash, offset, FIELD.nextHashOffset);
    this.setU64(HEADER.nFields, this.u64(HEADER.nFields) + 1);
    return offset;
  }

  private storedForm(payload: Uint8Array): { readonly bytes: Uint8Array; readonly flags: number } {
    if (!this.options.compressEnabled || payload.length < (this.options.compressThresholdBytes ?? DEFAULT_COMPRESS_THRESHOLD)) return { bytes: payload, flags: 0 };
    const compressed = zstdCompress(payload);
    return compressed.length < payload.length ? { bytes: compressed, flags: OBJECT_COMPRESSED_ZSTD } : { bytes: payload, flags: 0 };
  }

  private appendData(payload: Uint8Array): { readonly offset: number; readonly hash: bigint } {
    const hash = this.hashOf(payload);
    const existing = this.findData(payload, hash);
    if (existing !== 0) return { offset: existing, hash };
    const equals = payload.indexOf(0x3d);
    const stored = this.storedForm(payload);
    const offset = this.appendObject(OBJECT_DATA, this.format.dataPayload + stored.bytes.length);
    this.store.setU8(offset + 1, stored.flags);
    this.setBigU64(offset + DATA.hash, hash);
    this.store.set(stored.bytes, offset + this.format.dataPayload);
    this.sealData(offset);
    this.linkHash(this.dataTableOffset, this.options.dataTableItems, hash, offset, DATA.nextHashOffset);
    this.setU64(HEADER.nData, this.u64(HEADER.nData) + 1);
    const field = this.appendField(payload.subarray(0, equals));
    this.setU64(offset + DATA.nextFieldOffset, this.u64(field + FIELD.headDataOffset));
    this.setU64(field + FIELD.headDataOffset, offset);
    return { offset, hash };
  }

  private entryArrayCapacity(offset: number): number {
    return (this.u64(offset + 8) - ENTRY_ARRAY_OBJECT_SIZE) / this.format.entryArrayItemSize;
  }

  private offsetAt(at: number, size: number): number { return size === 4 ? this.u32(at) : this.u64(at); }

  private setOffsetAt(at: number, size: number, value: number): void { if (size === 4) this.setU32(at, value); else this.setU64(at, value); }

  private entryItemAt(entry: number, index: number): number { return this.offsetAt(entry + ENTRY.items + index * this.format.entryItemSize, Math.min(this.format.entryItemSize, 8)); }

  private setArrayItem(array: number, index: number, entryOffset: number): void {
    const { entryArrayItemSize } = this.format;
    this.setOffsetAt(array + ENTRY_ARRAY.items + index * entryArrayItemSize, entryArrayItemSize, entryOffset);
  }

  private tailOf(firstField: number): ArrayTail | null {
    const known = this.arrayTails.get(firstField);
    if (known !== undefined) return known;
    let tail: ArrayTail | null = null;
    for (let array = this.u64(firstField); array !== 0; array = this.u64(array + ENTRY_ARRAY.nextEntryArrayOffset)) {
      tail = { array, before: tail === null ? 0 : tail.before + this.entryArrayCapacity(tail.array) };
    }
    if (tail !== null) this.arrayTails.set(firstField, tail);
    return tail;
  }

  private linkIntoArray(firstField: number, tailField: number, tailCountField: number, hidx: number, entryOffset: number): void {
    const tail = this.tailOf(firstField);
    const capacity = tail === null ? 0 : this.entryArrayCapacity(tail.array);
    const index = hidx - (tail?.before ?? 0);
    const recordsTail = this.format.entryArrayItemSize === 4;
    if (tail !== null && index < capacity) {
      this.setArrayItem(tail.array, index, entryOffset);
      if (recordsTail) this.setU32(tailCountField, index + 1);
      return;
    }
    const wanted = Math.max(hidx > capacity ? (hidx + 1) * 2 : capacity * 2, ENTRY_ARRAY_MINIMUM);
    const array = this.appendObject(OBJECT_ENTRY_ARRAY, ENTRY_ARRAY_OBJECT_SIZE + wanted * this.format.entryArrayItemSize);
    this.setU64(HEADER.nEntryArrays, this.u64(HEADER.nEntryArrays) + 1);
    this.sealer?.put(this.objectHeaderBytes(array));
    this.setArrayItem(array, 0, entryOffset);
    if (tail === null) this.setU64(firstField, array);
    else this.setU64(tail.array + ENTRY_ARRAY.nextEntryArrayOffset, array);
    this.arrayTails.set(firstField, { array, before: (tail?.before ?? 0) + capacity });
    if (!recordsTail) return;
    this.setU32(tailField, array);
    this.setU32(tailCountField, 1);
  }

  private linkEntryIntoData(dataOffset: number, entryOffset: number): void {
    const count = this.u64(dataOffset + DATA.nEntries);
    if (count === 0) this.setU64(dataOffset + DATA.entryOffset, entryOffset);
    else this.linkIntoArray(dataOffset + DATA.entryArrayOffset, dataOffset + DATA.tailEntryArrayOffset, dataOffset + DATA.tailEntryArrayNEntries, count - 1, entryOffset);
    this.setU64(dataOffset + DATA.nEntries, count + 1);
  }

  appendEntry(payloads: readonly Uint8Array[], realtimeUsec: number, monotonicUsec: number, seqnum: number, bootId: Uint8Array): AppendedEntry {
    this.sealer?.maybeAppendTag(realtimeUsec);
    this.setState(STATE_ONLINE);
    let xorHash = 0n;
    const { entryItemSize } = this.format;
    const items: { readonly offset: number; readonly hash: bigint }[] = [];
    for (const payload of payloads) {
      const { offset, hash } = this.appendData(payload);
      if (entryItemSize !== 4 || !items.some((item) => item.offset === offset)) items.push({ offset, hash });
      xorHash ^= jenkinsHash64(payload);
    }
    items.sort((left, right) => left.offset - right.offset);
    const entry = this.appendObject(OBJECT_ENTRY, ENTRY_OBJECT_SIZE + items.length * entryItemSize);
    this.setU64(entry + ENTRY.seqnum, seqnum);
    this.setU64(entry + ENTRY.realtime, realtimeUsec);
    this.setU64(entry + ENTRY.monotonic, monotonicUsec);
    this.store.set(bootId, entry + ENTRY.bootId);
    this.setBigU64(entry + ENTRY.xorHash, xorHash);
    items.forEach(({ offset, hash }, index) => {
      const at = entry + ENTRY.items + index * entryItemSize;
      this.setOffsetAt(at, Math.min(entryItemSize, 8), offset);
      if (entryItemSize > 8) this.setBigU64(at + 8, hash);
    });
    this.sealEntry(entry);
    this.linkEntryIntoMain(entry, realtimeUsec, monotonicUsec, seqnum, bootId);
    for (const { offset } of items) this.linkEntryIntoData(offset, entry);
    return { offset: entry, xorHash };
  }

  private linkEntryIntoMain(entry: number, realtimeUsec: number, monotonicUsec: number, seqnum: number, bootId: Uint8Array): void {
    const count = this.u64(HEADER.nEntries);
    this.linkIntoArray(HEADER.entryArrayOffset, HEADER.tailEntryArrayOffset, HEADER.tailEntryArrayNEntries, count, entry);
    this.setU64(HEADER.nEntries, count + 1);
    if (this.u64(HEADER.headEntryRealtime) === 0) this.setU64(HEADER.headEntryRealtime, realtimeUsec);
    this.setU64(HEADER.tailEntryRealtime, realtimeUsec);
    this.setU64(HEADER.tailEntryMonotonic, monotonicUsec);
    this.store.set(bootId, HEADER.tailEntryBootId);
    this.setU64(HEADER.tailEntrySeqnum, seqnum);
    if (this.u64(HEADER.headEntrySeqnum) === 0) this.setU64(HEADER.headEntrySeqnum, seqnum);
    if (this.format.headerSize > HEADER.tailEntryOffset) this.setU64(HEADER.tailEntryOffset, entry);
  }

  registerOrphans(payloads: readonly Uint8Array[]): void {
    for (const payload of payloads) this.appendData(payload);
  }

  entryFields(entryOffset: number): JournalField[] {
    const count = (this.u64(entryOffset + 8) - ENTRY.items) / this.format.entryItemSize;
    const out: JournalField[] = [];
    for (let index = 0; index < count; index++) {
      const field = this.sharedFieldAt(this.entryItemAt(entryOffset, index));
      if (field !== null) out.push(field);
    }
    return out;
  }

  private sharedFieldAt(offset: number): JournalField | null {
    const known = this.fields.get(offset);
    if (known !== undefined) return known;
    const payload = this.dataPayloadAt(offset);
    if (payload === null) return null;
    const field = journalFieldOf(payload);
    this.fields.set(offset, field);
    return field;
  }

  closeFile(realtimeUsec: number): void {
    if (this.sealer === null) return;
    this.sealer.maybeAppendTag(realtimeUsec);
    this.sealer.appendTag();
  }

  appendTagObject(): number {
    return this.appendObject(OBJECT_TAG, TAG_OBJECT_SIZE);
  }

  writeTag(offset: number, seqnum: number, epoch: number, tag: Uint8Array): void {
    this.setU64(offset + TAG.seqnum, seqnum);
    this.setU64(offset + TAG.epoch, epoch);
    this.store.set(tag.subarray(0, TAG_LENGTH), offset + TAG.tag);
    this.setU64(HEADER.nTags, seqnum);
  }

  tagObjectChunks(offset: number): Uint8Array[] {
    return [this.objectHeaderBytes(offset), this.slice(offset + TAG.seqnum, 16)];
  }

  private sealData(offset: number): void {
    if (this.sealer === null) return;
    const size = this.u64(offset + 8);
    this.sealer.put(this.objectHeaderBytes(offset), this.slice(offset + DATA.hash, 8), this.slice(offset + this.format.dataPayload, size - this.format.dataPayload));
  }

  private sealField(offset: number): void {
    if (this.sealer === null) return;
    const size = this.u64(offset + 8);
    this.sealer.put(this.objectHeaderBytes(offset), this.slice(offset + FIELD.hash, 8), this.slice(offset + FIELD.payload, size - FIELD.payload));
  }

  private sealEntry(offset: number): void {
    if (this.sealer === null) return;
    const size = this.u64(offset + 8);
    this.sealer.put(this.objectHeaderBytes(offset), this.slice(offset + ENTRY.seqnum, size - ENTRY.seqnum));
  }
}

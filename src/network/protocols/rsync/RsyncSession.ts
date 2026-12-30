import { FileListBuilder, receiveFileList, sendFileList } from './FileList';
import type { ItemContext } from './ItemLog';
import { permissionString } from './ItemLog';
import { absenceAt, compareEntries, type RsyncEntry, type RsyncStation } from './RsyncEntry';
import { RsyncExit, exitLine, type RsyncRole } from './RsyncErrors';
import { FilterRules } from './RsyncFilter';
import type { RsyncSettings } from './RsyncOptions';
import { ClientOutput, humanNumber, type RsyncOutput } from './RsyncOutput';
import { MSG, NDX_DONE, type RsyncPeer } from './RsyncPeer';
import { RsyncReceiver } from './RsyncReceiver';
import { RsyncSender } from './RsyncSender';
import { RsyncStats } from './RsyncStats';

const PROTOCOL_VERSION = 31;
const COMPATIBILITY_FLAGS = 0b111111;
const CHECKSUMS = 'md5';
const COMPRESSIONS = 'zlib';

export interface RsyncEnd {
  readonly station: RsyncStation;
  readonly settings: RsyncSettings;
  readonly peer: RsyncPeer;
  readonly sends: boolean;
  readonly serves: boolean;
  readonly local: boolean;
  readonly pid: number;
  readonly timestamp: (seconds: number) => string;
  readonly itemContext?: Partial<ItemContext>;
  readonly hidden?: (path: string, isDirectory: boolean) => boolean;
}

export async function greet(peer: RsyncPeer, settings: RsyncSettings, serves: boolean, exchangesVersion: boolean): Promise<void> {
  if (exchangesVersion) {
    peer.int(PROTOCOL_VERSION);
    peer.flush();
    await peer.readInt();
  }
  if (serves) {
    peer.number(COMPATIBILITY_FLAGS);
    peer.flush();
  } else await peer.readNumber();
  peer.text(CHECKSUMS);
  if (settings.compress) peer.text(COMPRESSIONS);
  peer.flush();
  await peer.readText();
  if (settings.compress) await peer.readText();
  if (serves) peer.int(0);
  else await peer.readInt();
  peer.startMultiplexing();
}

function contextOf(end: RsyncEnd, bytes: number): ItemContext {
  return {
    operation: end.sends ? 'send' : 'recv', local: end.local, preservesTimes: end.settings.times, bytes, pid: end.pid, timestamp: end.timestamp, nowSeconds: end.station.nowSeconds(), directory: '',
    ...end.itemContext,
  };
}

const receiverWantsFilters = (settings: RsyncSettings): boolean => settings.delete || settings.pruneEmptyDirectories;

async function exchangeFilters(end: RsyncEnd, filters: FilterRules): Promise<void> {
  const clientSends = !end.serves === end.sends;
  if (clientSends && !receiverWantsFilters(end.settings)) return;
  if (!end.serves) {
    for (const line of filters.serialized()) {
      peerText(end.peer, line);
    }
    end.peer.int(0);
    end.peer.flush();
    return;
  }
  const lines: string[] = [];
  for (let length = await end.peer.readInt(); length !== 0; length = await end.peer.readInt()) lines.push(new TextDecoder().decode(await end.peer.take(length)));
  filters.receive(lines);
}

function peerText(peer: RsyncPeer, line: string): void {
  const bytes = new TextEncoder().encode(line);
  peer.int(bytes.length);
  peer.bytes(bytes);
}

export function clientFilters(settings: RsyncSettings, station: RsyncStation, environmentIgnores: string): FilterRules {
  const filters = new FilterRules({
    read: (path) => {
      const found = station.fs.readFile(station.fs.normalizePath(path, station.cwd));
      return found.ok ? found.value : null;
    },
    absence: (path) => absenceAt(station, station.fs.normalizePath(path, station.cwd)),
  }, settings.deleteExcluded);
  if (settings.backup && settings.delete && !settings.deleteExcluded && settings.backupDirectory === null) filters.addProtection(`*${settings.backupSuffix}`);
  filters.addAll(settings.filters, settings.nullSeparated);
  if (settings.cvsExclude) filters.addCvs(station.home, environmentIgnores);
  return filters;
}

function listing(entries: readonly RsyncEntry[], end: RsyncEnd): string[] {
  const { settings } = end;
  return entries.map((entry) => `${permissionString(entry)} ${humanNumber(entry.size, settings.humanReadable).padStart(settings.humanReadable > 0 ? 14 : 11)} `
    + `${end.timestamp(entry.seconds)} ${entry.name}${entry.kind === 'symlink' && settings.links ? ` -> ${entry.link ?? ''}` : ''}`);
}

export interface SessionEnding {
  readonly stats: RsyncStats;
  readonly failed: boolean;
  readonly forked: boolean;
}

export async function runEnd(end: RsyncEnd, filters: FilterRules, operands: readonly string[], output: RsyncOutput): Promise<SessionEnding> {
  const { peer, settings, station, sends, serves } = end;
  const stats = new RsyncStats();
  const context = (bytes: number): ItemContext => contextOf(end, bytes);
  const incremental = settings.recurse && settings.deleteTiming !== 'before' && settings.deleteTiming !== 'after' && !settings.pruneEmptyDirectories;
  const announces = !serves && settings.infoLevel('flist') > 0 && !(settings.quiet);
  const announce = (verb: string, incrementally: string): void => {
    if (!announces) return;
    if (incremental) output.info(incrementally);
    else if (settings.transfersDirectories > 0) output.info(`${verb} file list ... done`);
  };
  let files = operands;
  if (settings.filesFrom !== null && settings.filesFrom === '-' && serves && sends) files = [];
  await exchangeFilters(end, filters);
  if (settings.filesFrom !== null && !sends && !serves) peerText(peer, files.slice(0, -1).join('\0'));
  if (settings.filesFrom !== null && sends && serves) files = new TextDecoder().decode(await peer.take(await peer.readInt())).split('\0').filter(Boolean);
  peer.flush();
  if (sends) {
    announce('building', 'sending incremental file list');
    const role: RsyncRole = 'sender';
    const before = output.failed;
    const entries = new FileListBuilder(station, settings, filters, role, output, end.hidden).build(files);
    stats.countList(entries);
    stats.listBytes = sendFileList(peer, entries, settings, station, output.failed && !before);
    const sender = new RsyncSender(station, settings, peer, entries, output, stats, context);
    if (output instanceof ClientOutput) {
      output.listen(peer, (name) => { stats.deleted[name.endsWith('/') ? 'directory' : 'file']++; showDeletion(output, settings, name, context(0)); }, (index) => sender.removeSource(index));
    } else peer.onMessage = (tag, payload) => receivedByServer(tag, payload, (index) => sender.removeSource(index));
    if (settings.listOnly || entries.length === 0) { finishList(peer); await peer.drain(); return { stats, failed: output.failed, forked: false }; }
    await sender.run();
    if (serves) {
      for (const total of [peer.read, peer.written, stats.totalSize]) peer.number(total, 3);
      peer.number(1, 3);
      peer.number(0, 3);
      peer.flush();
    }
    await peer.readIndex();
    peer.index(NDX_DONE);
    peer.flush();
    return { stats, failed: output.failed, forked: false };
  }
  if (output instanceof ClientOutput) output.listen(peer, () => undefined, () => undefined);
  else peer.onMessage = (tag, payload) => receivedByServer(tag, payload, () => undefined);
  announce('receiving', 'receiving incremental file list');
  const received = await receiveFileList(peer, settings, station);
  stats.countList(received.entries);
  stats.listBytes = received.bytes;
  const entries = [...received.entries].sort(compareEntries);
  if (settings.listOnly) {
    for (const line of listing(entries, end)) output.info(line);
    return { stats, failed: output.failed, forked: false };
  }
  if (entries.length === 0) return { stats, failed: output.failed, forked: false };
  const receiver = new RsyncReceiver({
    hidden: end.hidden, station, settings, filters, peer, output, stats, serves, role: serves ? 'Receiver' : 'receiver', wholeFiles: settings.wholeFile ?? end.local, context,
    deleted: (entry) => {
      stats.deleted[entry.kind]++;
      const name = `${entry.name}${entry.kind === 'directory' ? '/' : ''}`;
      if (serves) peer.message(MSG.DELETED, name);
      else showDeletion(output, settings, name, context(0));
      if (serves) output.item(entry, 1 << 17, { ...context(0), operation: 'del.' });
    },
  }, entries, received.failed);
  await receiver.run(operands[operands.length - 1] ?? '.');
  if (!serves) for (let at = 0; at < 5; at++) await peer.readNumber(3);
  peer.index(NDX_DONE);
  peer.flush();
  await peer.readIndex();
  if (receiver.deletionsStopped) throw new RsyncExit(25, 'main.c(1816)', []);
  return { stats, failed: output.failed, forked: true };
}

function finishList(peer: RsyncPeer): void {
  peer.flush();
}

function receivedByServer(tag: number, payload: Uint8Array, succeeded: (index: number) => void): void {
  const text = new TextDecoder().decode(payload);
  if (tag === MSG.SUCCESS) succeeded(Number(text));
  else if (tag === MSG.ERROR_EXIT) throw new RsyncExit(Number(text), '');
}

function showDeletion(output: RsyncOutput, settings: RsyncSettings, name: string, context: ItemContext): void {
  if (settings.formatItemizes === 0) {
    if (settings.infoLevel('del') > 0 || settings.outFormat !== null) output.info(`deleting ${name}`);
    return;
  }
  const isDirectory = name.endsWith('/');
  output.item({
    name: isDirectory ? name.slice(0, -1) : name, kind: isDirectory ? 'directory' : 'file', permissions: 0, size: 0, seconds: 0, uid: 0, gid: 0, link: null, sum: null, source: '', withContents: false,
  }, 1 << 17, { ...context, operation: 'del.' });
}

export function tellPeerOfExit(peer: RsyncPeer, exit: RsyncExit, role: RsyncRole): void {
  if (exit.place === '') return;
  for (const line of exit.lines) peer.message(MSG.ERROR, line);
  peer.message(MSG.ERROR, exitLine(exit.code, exit.place, role));
  peer.message(MSG.ERROR_EXIT, String(exit.code));
}

import type { ISftpFileSystem } from '../ssh/sftp/ISftpFileSystem';
import { splitWords } from '../ssh/scp/ScpServerSession';
import { serveEnd } from './RsyncClient';
import { expandedPaths } from './RsyncDaemon';
import type { RsyncAccounts, RsyncStation } from './RsyncEntry';
import { RERR, RsyncExit } from './RsyncErrors';
import { RsyncSettings, parseRsyncArguments } from './RsyncOptions';
import { RsyncPeer, type RsyncTransport } from './RsyncPeer';

export interface RsyncServerCommand {
  readonly words: readonly { readonly text: string; readonly literal: boolean }[];
}

export function parseRsyncServerCommand(command: string): RsyncServerCommand | null {
  const words = splitWords(command.trim(), true);
  if (words === null || words.length < 2 || !/^(\/usr\/bin\/)?rsync$/.test(words[0].text) || words[1].text !== '--server' || words[2]?.text === '--daemon') return null;
  return { words: words.slice(1) };
}

export interface RsyncServerPlace {
  readonly fs: ISftpFileSystem;
  readonly home: string;
  readonly uid: number;
  readonly accounts: RsyncAccounts;
  readonly nowSeconds: () => number;
}

const SERVER_UMASK = 0o022;

export async function serveRsync(transport: RsyncTransport, { words }: RsyncServerCommand, place: RsyncServerPlace): Promise<number> {
  const station: RsyncStation = {
    fs: place.fs, cwd: place.home, isRoot: place.uid === 0, uid: place.uid, umask: SERVER_UMASK, accounts: place.accounts, module: null, home: place.home, nowSeconds: place.nowSeconds,
  };
  let settings = new RsyncSettings();
  let refusal: RsyncExit | null = null;
  try {
    settings = parseRsyncArguments(words.map(({ text }) => text));
  } catch (error) {
    if (!(error instanceof RsyncExit)) throw error;
    refusal = new RsyncExit(RERR.SYNTAX, error.place, error.lines);
  }
  const literal = new Set(words.filter((word) => word.literal).map(({ text }) => text));
  const operands = settings.arguments.slice(1).flatMap((path) => (settings.sender && !literal.has(path) ? expandedPaths(place.fs, path, place.home) : [path]));
  const { exitCode } = await serveEnd({
    station, settings, peer: new RsyncPeer(transport), sends: settings.sender, serves: true, local: false, pid: 0, timestamp: () => '',
  }, operands, true, () => { if (refusal !== null) throw refusal; });
  return exitCode;
}

import { dialTcp, parseDialAddress, socketStream } from '@/network/tcp/dial';
import { isDialFailure } from '@/network/tcp/types';
import { PortNumber } from '@/network/core/ports/PortNumber';
import type { TcpStack } from '@/network/tcp/TcpStack';
import type { DialedDaemon } from '@/network/protocols/rsync/RsyncClient';
import type { RsyncAccounts } from '@/network/protocols/rsync/RsyncEntry';
import { socketTransport } from './LinuxRsyncDaemon';

interface AccountDatabase {
  uidToName(uid: number): string;
  gidToName(gid: number): string;
  getUser(name: string): { readonly uid: number } | undefined;
  getGroup(name: string): { readonly gid: number } | undefined;
}

export function accountsOf(database: AccountDatabase): RsyncAccounts {
  const named = (name: string): string | null => (/^\d+$/.test(name) ? null : name);
  return {
    userName: (uid) => named(database.uidToName(uid)), groupName: (gid) => named(database.gidToName(gid)),
    userId: (name) => database.getUser(name)?.uid ?? null, groupId: (name) => database.getGroup(name)?.gid ?? null,
  };
}

export async function dialRsyncDaemon(stack: TcpStack, resolve: (name: string) => string | null, lookupFailure: (name: string) => string, host: string, port: number): Promise<DialedDaemon> {
  const address = parseDialAddress(host) ?? parseDialAddress(resolve(host) ?? '');
  if (address === null) return { address: null, reason: lookupFailure(host) };
  const dialed = await dialTcp(stack, address, PortNumber.of(port));
  return isDialFailure(dialed) ? { address: address.toString(), reason: dialed.dialFailed } : { transport: socketTransport(socketStream(dialed)) };
}

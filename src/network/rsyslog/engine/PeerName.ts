import { isNumericHost } from './NumericHost';
import type { ModuleContext } from './Modules';

export interface PeerName {
  readonly host: string;
  readonly malicious: boolean;
}

export function peerNameOf(context: ModuleContext, ip: string): PeerName {
  if (context.settings.disableDns) return { host: ip, malicious: false };
  const name = context.host.network.reverse(ip);
  if (name === null) return { host: ip, malicious: false };
  return isNumericHost(name) ? { host: `[MALICIOUS:IP=${ip}]`, malicious: true } : { host: name, malicious: false };
}

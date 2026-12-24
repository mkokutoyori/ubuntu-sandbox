import { IPAddress } from '@/network/core/types';
import { resolveCurlName, type CurlHost, type CurlIpFamily } from '@/network/http/curl/CurlHost';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import type { LinuxNetKernel } from '../../LinuxNetKernel';

export interface LinuxCurlHostParts {
  readonly net: LinuxNetKernel;
  readonly trustAnchors: () => readonly X509Certificate[];
  readFile(path: string): string | null;
  fileStatus?: CurlHost['fileStatus'];
  writeRefusal?: CurlHost['writeRefusal'];
  writeFile(target: string, content: string): boolean;
  readonly signal?: AbortSignal;
}

export function linuxCurlHost(parts: LinuxCurlHostParts): CurlHost {
  const { net } = parts;
  return {
    ...(parts.signal === undefined ? {} : { signal: parts.signal }),
    resolveHostname: (name: string, family?: CurlIpFamily): Promise<string | null> =>
      resolveCurlName(name, family ?? null, { v4: (n) => net.resolveHostname(n), v6: (n) => net.resolveHostname6(n), destinations: net.destinationSelectionPort() }),
    tcpStack: () => net.getTcpStack(),
    interfaceAddress: (name: string): string | null => net.getPorts().get(name)?.getIPAddress()?.toString() ?? null,
    ownsAddress: (address: string): boolean => {
      const ip = IPAddress.tryParse(address);
      return ip !== null && net.isLocalAddress(ip);
    },
    manualBuiltIn: true,
    trustAnchors: parts.trustAnchors,
    readFile: (path) => parts.readFile(path),
    fileStatus: (path) => parts.fileStatus?.(path) ?? null,
    writeRefusal: (target) => parts.writeRefusal?.(target) ?? null,
    writeFile: (target, content) => parts.writeFile(target, content),
  };
}

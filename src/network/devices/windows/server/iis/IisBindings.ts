import { IPAddress } from '@/network/core/types';
import { PortNumber } from '@/network/core/ports/PortNumber';

export type IisProtocol = 'http' | 'https';

export interface IisBinding {
  readonly protocol: IisProtocol;
  readonly address: IPAddress | null;
  readonly port: PortNumber;
  readonly hostHeader: string;
  readonly certificateHash: string;
}

export interface IisBindingInfo {
  readonly protocol: IisProtocol;
  readonly bindingInformation: string;
  readonly certificateHash?: string;
}

const DEFAULT_PORTS: Readonly<Record<IisProtocol, number>> = { http: 80, https: 443 };
const ANY_ADDRESS = '*';

export function defaultBinding(protocol: IisProtocol, port: number = DEFAULT_PORTS[protocol]): IisBinding {
  return { protocol, address: null, port: PortNumber.of(port), hostHeader: '', certificateHash: '' };
}

export function bindingInformation(binding: IisBinding): string {
  return `${binding.address?.toString() ?? ANY_ADDRESS}:${binding.port.value}:${binding.hostHeader}`;
}

export function bindingInfo(binding: IisBinding): IisBindingInfo {
  const info = { protocol: binding.protocol, bindingInformation: bindingInformation(binding) };
  return binding.certificateHash === '' ? info : { ...info, certificateHash: binding.certificateHash };
}

export function parseBinding(info: IisBindingInfo): IisBinding | null {
  const [address, port, hostHeader = '', ...rest] = info.bindingInformation.split(':');
  const parsedPort = PortNumber.tryParse(port ?? '');
  const parsedAddress = address === ANY_ADDRESS || address === '' ? null : IPAddress.tryParse(address);
  if (rest.length > 0 || parsedPort === null || (parsedAddress === null && address !== ANY_ADDRESS && address !== '')) return null;
  return { protocol: info.protocol, address: parsedAddress, port: parsedPort, hostHeader, certificateHash: info.certificateHash ?? '' };
}

export function sameEndpoint(a: IisBinding, b: IisBinding): boolean {
  return a.protocol === b.protocol && bindingInformation(a).toLowerCase() === bindingInformation(b).toLowerCase();
}

export function answers(binding: IisBinding, localAddress: string | undefined): boolean {
  return binding.address === null || localAddress === undefined || binding.address.toString() === localAddress;
}

export function mostSpecific<T extends { readonly binding: IisBinding }>(
  candidates: readonly T[], localAddress: string | undefined, hostName: string,
): T | null {
  const matching = candidates.filter(({ binding }) => answers(binding, localAddress)
    && (binding.hostHeader === '' || binding.hostHeader.toLowerCase() === hostName.toLowerCase()));
  const weight = ({ binding }: T): number => (binding.hostHeader === '' ? 0 : 2) + (binding.address === null ? 0 : 1);
  return matching.reduce<T | null>((best, candidate) => (best === null || weight(candidate) > weight(best) ? candidate : best), null);
}

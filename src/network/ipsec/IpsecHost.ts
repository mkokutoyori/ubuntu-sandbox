import type { IPAddress } from '../core/types';
import type { X509Certificate } from '../pki/X509Certificate';
import type { IkeRsaProvider } from './IPSecTypes';
import type { RouterHostsTable } from '../devices/router/dns/RouterHostsTable';

export interface IpsecHost {
  readonly id: string;
  readonly name: string;
  getName(): string;
  _sendIkeUdp(destIp: string, payload: unknown, destinationPort?: number, sourceIp?: string): boolean;
  _sendNatTKeepalive(destIp: string, sourceIp?: string): boolean;
  _getHostnameInternal(): string;
  _getHostsTable(): RouterHostsTable;
  resolveHostname?(name: string): Promise<IPAddress | null>;
  _installReverseRoutes?(routes: readonly import('./ReverseRoute').ReverseRoute[]): void;
  _ipsecLocalIp(iface: string): string | null;
  _ipsecLocalIps(): string[];
  _ipsecLocalEnd?(address: string, preferred?: string): import('./Ikev2LocalEnd').Ikev2LocalEnd;
  _ipsecInterfaceDown(iface: string): boolean;
  _ipsecEgressInterfaceFor(peerIp: string): string | undefined;
  _ikeServes?(iface: string, version: 1 | 2): boolean;
  _ipsecInterfaceMtu(iface: string): number | undefined;
  _ikeRsaProvider(): IkeRsaProvider | null;
  _secretVault?(): import('../core/secrets/SecretVault').SecretVault | undefined;
  _eapResponderFor?(request: import('./Ikev2Eap').EapResponderRequest): import('./Ikev2Eap').EapResponder | null;
  _ikeCertificateMapPermits?(label: string, certificate: X509Certificate): boolean;
}

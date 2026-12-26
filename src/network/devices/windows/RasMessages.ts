import { WIN32_MESSAGES } from './Win32Messages';

export const RAS_MESSAGES: ReadonlyMap<number, string> = new Map([
  [623, 'The system could not find the phone book entry for this connection.'],
  [691, 'Access denied because the user name, password, or both is not valid on the domain.'],
  [809, 'The network connection between your computer and the VPN server could not be established because the remote server is not responding. This could be because one of the network devices (for example, firewalls, NAT, routers) between your computer and the remote server is not configured to allow VPN connections.'],
  [817, 'Cannot delete a connection while it is connected.'],
  [868, 'The remote connection was not made because the name of the remote access server did not resolve.'],
]);

export const ERROR_CANNOT_FIND_PHONEBOOK_ENTRY = 623;
export const ERROR_AUTHENTICATION_FAILURE = 691;
export const ERROR_VPN_TIMEOUT = 809;
export const ERROR_CANNOT_DELETE = 817;
export const ERROR_DNSNAME_NOT_RESOLVABLE = 868;
export const ERROR_IPSEC_IKE_AUTH_FAIL = 13801;
export const ERROR_IPSEC_IKE_POLICY_MATCH = 13868;

const RAS_BASE = 600;
const RAS_END = 1000;

export function rasErrorText(code: number): string {
  const table = code >= RAS_BASE && code < RAS_END ? RAS_MESSAGES : WIN32_MESSAGES;
  return table.get(code) ?? '';
}

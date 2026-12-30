export const SSL_VPN_INTERFACE_PREFIX = 'ssl.';
export const SSL_VPN_TUNNEL_MTU = 1354;

export function sslVpnInterface(vdom: string): string { return `${SSL_VPN_INTERFACE_PREFIX}${vdom}`; }

export function isSslVpnInterface(iface: string): boolean { return iface.startsWith(SSL_VPN_INTERFACE_PREFIX); }

export function vdomOfSslVpnInterface(iface: string): string { return iface.slice(SSL_VPN_INTERFACE_PREFIX.length); }

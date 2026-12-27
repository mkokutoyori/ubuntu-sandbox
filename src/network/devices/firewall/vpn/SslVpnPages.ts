import { subnetsOfRange } from '../../../core/ip';
import type { SslVpnPortalProfile } from './SslVpnPortal';

export interface SplitRoute {
  readonly first: string;
  readonly last: string;
}

export interface TunnelConfiguration {
  readonly checksSourceIp: boolean;
  readonly profile: SslVpnPortalProfile;
  readonly address: string;
  readonly dnsServers: readonly string[];
  readonly dnsSuffix: string;
  readonly splitRoutes: readonly SplitRoute[];
  readonly idleTimeout: number;
  readonly authTimeout: number;
}

const onOff = (enabled: boolean): string => (enabled ? 'on' : 'off');

export function tunnelConfiguration(config: TunnelConfiguration): string {
  const { profile } = config;
  const domain = config.dnsSuffix === '' ? '' : ` domain="${config.dnsSuffix}"`;
  const dns = config.dnsServers.length === 0
    ? (domain === '' ? [] : [`    <dns${domain}/>`])
    : config.dnsServers.map((server, index) => `    <dns ip="${server}"${index === config.dnsServers.length - 1 ? domain : ''}/>`);
  const routes = config.splitRoutes.flatMap(({ first, last }) => subnetsOfRange(first, last));
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<sslvpn-tunnel ver="2" dtls="0" patch="1">',
    '  <tunnel-method value="ppp"/>',
    `  <auth-ses check-src-ip='${config.checksSourceIp ? 1 : 0}'/>`,
    `  <client-config save-password="${onOff(profile.savePassword)}" keep-alive="${onOff(profile.keepAlive)}" auto-connect="${onOff(profile.autoConnect)}"/>`,
    '  <ipv4>',
    ...dns,
    `    <assigned-addr ipv4="${config.address}"/>`,
    ...(routes.length === 0 ? [] : [
      `    <split-tunnel-info${profile.splitNegate ? ' negate="1"' : ''}>`,
      ...routes.map(({ network, mask }) => `      <addr ip="${network}" mask="${mask}"/>`),
      '    </split-tunnel-info>',
    ]),
    '  </ipv4>',
    `  <idle-timeout val="${config.idleTimeout}"/>`,
    `  <auth-timeout val="${config.authTimeout}"/>`,
    '</sslvpn-tunnel>',
    '',
  ].join('\n');
}

export function loginPage(): string {
  return '<html><head><title>SSL-VPN Portal</title></head><body>'
    + '<h1>SSL-VPN Login</h1>'
    + '<form method="POST" action="/remote/logincheck">'
    + '<input name="username"><input name="password" type="password">'
    + '<input type="submit" value="Login"></form></body></html>';
}

export function deniedPage(): string {
  return '<html><body><!--sslvpnerrmsgkey=sslvpn_login_permission_denied--><h1>Permission denied</h1></body></html>';
}

export function portalPage(): string {
  return '<html><body><h1>SSL-VPN Portal</h1></body></html>';
}

export function welcomePage(user: string): string {
  return `<html><body><h1>SSL-VPN Portal</h1><p>Welcome, ${user}.</p></body></html>`;
}

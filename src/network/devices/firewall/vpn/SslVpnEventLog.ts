import type { FirewallLogDraft, FirewallLogLevel } from '../logging/FirewallLogStore';

export interface SslVpnLogFacts {
  readonly remoteIp: string;
  readonly user?: string;
  readonly group?: string;
  readonly tunnelId?: number;
  readonly tunnelIp?: string;
  readonly duration?: number;
  readonly bytesSent?: number;
  readonly bytesReceived?: number;
}

interface SslVpnMessage {
  readonly id: string;
  readonly level: FirewallLogLevel;
  readonly logdesc: string;
  readonly action: string;
  readonly tunnelType: string;
  readonly reason: string;
  readonly msg: string;
}

export const SSL_VPN_MESSAGES = {
  newConnection: {
    id: '0101039943', level: 'information', logdesc: 'SSL VPN new connection', action: 'ssl-new-con', tunnelType: 'ssl',
    reason: 'N/A', msg: 'SSL new connection',
  },
  loginFailed: {
    id: '0101039426', level: 'alert', logdesc: 'SSL VPN login fail', action: 'ssl-login-fail', tunnelType: 'ssl-web',
    reason: 'sslvpn_login_permission_denied', msg: 'SSL user failed to logged in',
  },
  userUp: {
    id: '0101039424', level: 'information', logdesc: 'SSL VPN tunnel up', action: 'tunnel-up', tunnelType: 'ssl-web',
    reason: 'login successfully', msg: 'SSL tunnel established',
  },
  userDown: {
    id: '0101039425', level: 'information', logdesc: 'SSL VPN tunnel down', action: 'tunnel-down', tunnelType: 'ssl-web',
    reason: 'N/A', msg: 'SSL tunnel shutdown',
  },
  sessionUp: {
    id: '0101039947', level: 'information', logdesc: 'SSL VPN tunnel up', action: 'tunnel-up', tunnelType: 'ssl-tunnel',
    reason: 'tunnel established', msg: 'SSL tunnel established',
  },
  sessionDown: {
    id: '0101039948', level: 'information', logdesc: 'SSL VPN tunnel down', action: 'tunnel-down', tunnelType: 'ssl-tunnel',
    reason: 'N/A', msg: 'SSL tunnel shutdown',
  },
} as const satisfies Record<string, SslVpnMessage>;

export function sslVpnLog(at: number, message: SslVpnMessage, facts: SslVpnLogFacts): FirewallLogDraft {
  return {
    at, type: 'event', subtype: 'vpn', level: message.level, id: message.id,
    fields: {
      logdesc: message.logdesc, action: message.action, tunneltype: message.tunnelType, tunnelid: facts.tunnelId ?? 0,
      remip: facts.remoteIp, tunnelip: facts.tunnelIp, user: facts.user ?? 'N/A', group: facts.group ?? 'N/A', dst_host: 'N/A',
      reason: message.reason, duration: facts.duration, sentbyte: facts.bytesSent, rcvdbyte: facts.bytesReceived, msg: message.msg,
    },
  };
}

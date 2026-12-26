import type { StepExtra } from '@/labs/tutorial/oracleSteps';

export const NO_LOSS = /, 0% packet loss/;
export const ALL_LOST = /, 100% packet loss/;
export const REPLIES = (count: number): RegExp => new RegExp(`Received = ${count}, Lost = 0`);
export const NO_REPLY = (count: number): RegExp => new RegExp(`Received = 0, Lost = ${count}`);
export const VRP_SAVED = [/Save the configuration successfully\./];
export const IOS_SAVED = [/^\[OK\]$/m];
export const WILDCARD = '0.0.0.255';
export const EVERY_PING_ANSWERS = (count: number): RegExp => new RegExp(`(?:^.*, 0% packet loss.*\\n?){${count}}`, 'm');
export const pingEach = (...addresses: readonly string[]): string =>
  `for ip in ${addresses.join(' ')}; do echo "$ip : $(ping -c 2 -q $ip | grep packets)"; done`;

export const VPN_LOG = 'execute log filter reset\nexecute log filter category event\nexecute log filter field subtype vpn';
export const VPN_ERRORS = `${VPN_LOG}\nexecute log filter field level error\nexecute log filter view-lines 100\nexecute log display`;
export const LAST_RECORD: StepExtra = { head: 0, tail: 1, forbids: [/Command fail|command parse error|Unknown action/i] };
export const editPhaseOne = (name: string, ...settings: readonly string[]): string =>
  ['config vpn ipsec phase1-interface', `edit "${name}"`, ...settings, 'next', 'end'].join('\n');

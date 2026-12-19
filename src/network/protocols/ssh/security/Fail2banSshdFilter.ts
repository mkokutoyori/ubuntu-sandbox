export type Fail2banSshdMode = 'normal' | 'ddos' | 'extra' | 'aggressive';

export interface Fail2banSshdMatch {
  readonly mlfid: string;
  readonly host: string | null;
  readonly user: string | null;
  readonly nofail: boolean;
  readonly forget: boolean;
  readonly gained: boolean;
}

interface Rule {
  readonly pattern: RegExp;
  readonly nofail?: boolean;
  readonly forget?: boolean;
  readonly gained?: boolean;
}

const HOST = '(?<host>\\d{1,3}(?:\\.\\d{1,3}){3}|\\[?[0-9A-Fa-f]*:[0-9A-Fa-f:.]+\\]?)';
const PREF = '(?:(?:error|fatal): (?:PAM: )?)?';
const SUFF = '(?: (?:port \\d+|on \\S+|\\[preauth\\])){0,3}\\s*';
const ON_PORT_OPT = '(?: (?:port \\d+|on \\S+)){0,2}';
const AUTHNG_USER = '(?: (?:invalid|authenticating) user (?<user>\\S+|.*?))?';
const ALG_MATCH = '(?:(?:\\w+ (?!found\\b)){0,2}\\w+)';

const rule = (source: string, flags: Omit<Rule, 'pattern'> = {}): Rule => ({ pattern: new RegExp(`^${source}`), ...flags });

const COMMON: readonly Rule[] = [
  rule(`[aA]uthentication (?:failure|error|failed) for (?<user>.*) from ${HOST}( via \\S+)?${SUFF}$`),
  rule(`User not known to the underlying authentication module for (?<user>.*) from ${HOST}${SUFF}$`),
  rule(`Failed publickey for invalid user (?<user>\\S+|(?:(?! from ).)*?) from ${HOST}${ON_PORT_OPT}(?: ssh\\d*)?(?:: .*|(?:(?! from ).)*)$`),
  rule(`Failed (?:publickey) for (?<user>\\S+) from ${HOST}${ON_PORT_OPT}(?: ssh\\d*)?(?:: .*|(?:(?! from ).)*)$`, { nofail: true }),
  rule(`Failed \\S+ for (?:invalid user )?(?<user>\\S+|(?:(?! from ).)*?) from ${HOST}${ON_PORT_OPT}(?: ssh\\d*)?(?:: .*|(?:(?! from ).)*)$`),
  rule(`(?<user>ROOT) LOGIN REFUSED FROM ${HOST}`),
  rule(`[iI](?:llegal|nvalid) user (?<user>.*?) from ${HOST}${SUFF}$`),
  rule(`User (?<user>\\S+|.*?) from ${HOST} not allowed because not listed in AllowUsers${SUFF}$`),
  rule(`User (?<user>\\S+|.*?) from ${HOST} not allowed because listed in DenyUsers${SUFF}$`),
  rule(`User (?<user>\\S+|.*?) from ${HOST} not allowed because not in any group${SUFF}$`),
  rule(`refused connect from \\S+ \\(${HOST}\\)`),
  rule(`Received disconnect from ${HOST}${ON_PORT_OPT}:\\s*3: .*: Auth fail${SUFF}$`, { forget: true }),
  rule(`User (?<user>\\S+|.*?) from ${HOST} not allowed because a group is listed in DenyGroups${SUFF}$`),
  rule(`User (?<user>\\S+|.*?) from ${HOST} not allowed because none of user's groups are listed in AllowGroups${SUFF}$`),
  rule(`pam_[a-z]+\\(sshd:auth\\):\\s+authentication failure;(?:\\s+(?:(?:logname|e?uid|tty)=\\S*)){0,4}\\s+ruser=\\S*\\s+rhost=${HOST}(?:\\s+user=(?<user>\\S*))?${SUFF}$`, { nofail: true }),
  rule(`maximum authentication attempts exceeded for (?<user>.*) from ${HOST}${ON_PORT_OPT}(?: ssh\\d*)?${SUFF}$`),
  rule(`User (?<user>\\S+|.*?) not allowed because account is locked${SUFF}`),
  rule(`Disconnecting(?: from)?(?: (?:invalid|authenticating)) user (?<user>\\S+) ${HOST}${ON_PORT_OPT}:\\s*Change of username or service not allowed:\\s*.*\\[preauth\\]\\s*$`, { forget: true }),
  rule(`Disconnecting: Too many authentication failures(?: for (?<user>\\S+|.*?))?${SUFF}$`),
  rule(`Received disconnect from ${HOST}${ON_PORT_OPT}:\\s*11:`, { nofail: true, forget: true }),
];

const MODE_OTHER: Readonly<Record<Fail2banSshdMode, readonly Rule[]>> = {
  normal: [rule(`(?:Connection closed|Disconnected) (?:by|from)${AUTHNG_USER} ${HOST}(?:${SUFF}|\\s*)$`, { nofail: true, forget: true })],
  ddos: [rule(`(?:Connection (?:closed|reset)|Disconnected) (?:by|from)${AUTHNG_USER} ${HOST}${ON_PORT_OPT}\\s+\\[preauth\\]\\s*$`, { forget: true })],
  extra: [rule(`Disconnected(?: from)?(?: (?:invalid|authenticating)) user (?<user>\\S+|.*?) ${HOST}${ON_PORT_OPT} \\[preauth\\]\\s*$`, { forget: true })],
  aggressive: [rule(`(?:Connection (?:closed|reset)|Disconnected) (?:by|from)${AUTHNG_USER} ${HOST}${ON_PORT_OPT}\\s+\\[preauth\\]\\s*$`, { forget: true })],
};

const ACCEPTED = rule(`Accepted \\w+ for (?<user>\\S+) from ${HOST}(?:\\s|$)`, { nofail: true, forget: true, gained: true });

const DDOS: readonly Rule[] = [
  rule(`Did not receive identification string from ${HOST}`),
  rule('kex_exchange_identification: (?:[Cc]lient sent invalid protocol identifier|[Cc]onnection closed by remote host)'),
  rule(`Bad protocol version identification '.*' from ${HOST}`),
  rule(`SSH: Server;Ltype: (?:Authname|Version|Kex);Remote: ${HOST}-\\d+;[A-Z]\\w+:`, { nofail: true }),
  rule('Read from socket failed: Connection reset by peer', { forget: true }),
];

const EXTRA: readonly Rule[] = [
  rule(`Received disconnect from ${HOST}${ON_PORT_OPT}:\\s*14: No(?: supported)? authentication methods available`, { forget: true }),
  rule(`Unable to negotiate with ${HOST}${ON_PORT_OPT}: no matching ${ALG_MATCH} found.`),
  rule(`Unable to negotiate a ${ALG_MATCH}`),
  rule(`no matching ${ALG_MATCH} found:`),
];

const MODE_RULES: Readonly<Record<Fail2banSshdMode, readonly Rule[]>> = {
  normal: [],
  ddos: DDOS,
  extra: EXTRA,
  aggressive: [...DDOS, ...EXTRA],
};

const FOOTER = rule(`Connection from ${HOST}`, { nofail: true });

const SYSLOG_LINE = /^(?:\S+ +\d+ \d\d:\d\d:\d\d|\d{4}-\d\d-\d\dT\S+) (?<hostname>\S+) (?<daemon>sshd)(?:\[(?<pid>\d+)\])?: (?<content>.*)$/;

export function isFail2banSshdMode(value: string): value is Fail2banSshdMode {
  return value === 'normal' || value === 'ddos' || value === 'extra' || value === 'aggressive';
}

export function matchSshdLine(line: string, mode: Fail2banSshdMode): Fail2banSshdMatch | null {
  const prefix = SYSLOG_LINE.exec(line);
  if (prefix?.groups === undefined) return null;
  const content = prefix.groups.content.replace(new RegExp(`^${PREF}`), '');
  const rules = [...COMMON, ...MODE_OTHER[mode], ACCEPTED, ...MODE_RULES[mode], FOOTER];
  for (const candidate of rules) {
    const found = candidate.pattern.exec(content);
    if (found === null) continue;
    return {
      mlfid: `${prefix.groups.hostname} ${prefix.groups.daemon}[${prefix.groups.pid ?? ''}]`,
      host: found.groups?.host?.replace(/^\[|\]$/g, '') ?? null,
      user: found.groups?.user ?? null,
      nofail: candidate.nofail === true,
      forget: candidate.forget === true,
      gained: candidate.gained === true,
    };
  }
  return null;
}

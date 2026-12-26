export const POSTFIX_MAIN_CF = '/etc/postfix/main.cf';
export const POSTFIX_VERSION = '3.6.4';

export function debianMainCf(hostname: string, domain: string): string {
  return [
    '# See /usr/share/postfix/main.cf.dist for a commented, more complete version',
    '',
    '',
    '# Debian specific:  Specifying a file name will cause the first',
    '# line of that file to be used as the name.  The Debian default',
    '# is /etc/mailname.',
    '#myorigin = /etc/mailname',
    '',
    'smtpd_banner = $myhostname ESMTP $mail_name (Ubuntu)',
    'biff = no',
    '',
    "# appending .domain is the MUA's job.",
    'append_dot_mydomain = no',
    '',
    '# Uncomment the next line to generate "delayed mail" warnings',
    '#delay_warning_time = 4h',
    '',
    'readme_directory = no',
    '',
    '# See http://www.postfix.org/COMPATIBILITY_README.html -- default to 3.6 on',
    '# fresh installs.',
    'compatibility_level = 3.6',
    '',
    '',
    '',
    'smtpd_relay_restrictions = permit_mynetworks permit_sasl_authenticated defer_unauth_destination',
    `myhostname = ${hostname}`,
    'alias_maps = hash:/etc/aliases',
    'alias_database = hash:/etc/aliases',
    `mydestination = $myhostname, ${hostname}, localhost.${domain}, , localhost`,
    'relayhost = ',
    'mynetworks = 127.0.0.0/8 [::ffff:127.0.0.0]/104 [::1]/128',
    'mailbox_size_limit = 0',
    'recipient_delimiter = +',
    'inet_interfaces = all',
    'inet_protocols = all',
    '',
  ].join('\n');
}

const BUILT_IN: Readonly<Record<string, string>> = Object.freeze({
  alias_maps: 'hash:/etc/aliases',
  inet_interfaces: 'all',
  inet_protocols: 'all',
  mail_name: 'Postfix',
  mail_version: POSTFIX_VERSION,
  mydestination: '$myhostname, localhost.$mydomain, localhost',
  mydomain: 'localdomain',
  mynetworks: '127.0.0.0/8 [::1]/128',
  myorigin: '$myhostname',
  recipient_delimiter: '',
  relayhost: '',
  smtpd_banner: '$myhostname ESMTP $mail_name',
  smtpd_relay_restrictions: 'permit_mynetworks, permit_sasl_authenticated, defer_unauth_destination',
  smtpd_tls_security_level: '',
  smtpd_tls_wrappermode: 'no',
  syslog_name: 'postfix',
});

const PARAMETER_LINE = /^([^\s=#][^\s=]*)\s*=\s*(.*)$/;

export function parseMainCf(text: string): Map<string, string> {
  const parameters = new Map<string, string>();
  let current: string | undefined;
  for (const line of text.split('\n')) {
    if (/^\s*(#|$)/.test(line)) continue;
    if (/^\s/.test(line)) {
      if (current !== undefined) parameters.set(current, `${parameters.get(current)} ${line.trim()}`.trim());
      continue;
    }
    const parsed = PARAMETER_LINE.exec(line);
    current = parsed?.[1];
    if (parsed) parameters.set(parsed[1], parsed[2].trim());
  }
  return parameters;
}

export function editMainCf(text: string, changes: ReadonlyMap<string, string>): string {
  const pending = new Map(changes);
  const kept: string[] = [];
  let replacing = false;
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  for (const line of lines) {
    if (/^\s*(#|$)/.test(line)) { kept.push(line); continue; }
    if (/^\s/.test(line)) {
      if (!replacing) kept.push(line);
      continue;
    }
    const name = /^[^\s=]*/.exec(line)![0];
    const value = changes.get(name);
    replacing = value !== undefined;
    kept.push(value === undefined ? line : `${name} = ${value}`);
    pending.delete(name);
  }
  for (const [name, value] of pending) kept.push(`${name} = ${value}`);
  return `${kept.join('\n')}\n`;
}

export class PostfixParameters {
  private readonly configured: ReadonlyMap<string, string>;

  constructor(mainCf: string, private readonly kernelHostname: string, overrides: ReadonlyMap<string, string> = new Map()) {
    this.configured = new Map([...parseMainCf(mainCf), ...overrides]);
  }

  names(): readonly string[] { return [...this.configured.keys()].sort(); }

  knownNames(): readonly string[] { return [...new Set([...this.configured.keys(), ...Object.keys(BUILT_IN), 'myhostname'])].sort(); }

  isConfigured(name: string): boolean { return this.configured.has(name); }

  raw(name: string): string | undefined {
    return this.configured.get(name) ?? (name === 'myhostname' ? this.defaultHostname() : BUILT_IN[name]);
  }

  value(name: string): string {
    return this.expand(this.raw(name) ?? '', new Set([name]));
  }

  list(name: string): readonly string[] {
    return this.value(name).split(/[\s,]+/).filter(item => item !== '');
  }

  private defaultHostname(): string {
    return this.kernelHostname.includes('.') ? this.kernelHostname : `${this.kernelHostname}.${this.configured.get('mydomain') ?? BUILT_IN.mydomain}`;
  }

  private expand(text: string, open: ReadonlySet<string>): string {
    return text.replace(/\$(?:\{(\w+)\}|\((\w+)\)|(\w+))/g, (_match, braced, parenthesised, bare) => {
      const name = braced ?? parenthesised ?? bare;
      if (open.has(name)) return '';
      return this.expand(this.raw(name) ?? '', new Set([...open, name]));
    });
  }
}

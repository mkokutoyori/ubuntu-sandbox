export type MailVariable = string | number | true;

export class MailVariables {
  private readonly values = new Map<string, MailVariable>([
    ['append', true], ['asksub', true], ['askcc', true], ['crt', true], ['escape', '~'], ['header', true], ['indentprefix', '\t'], ['keep', true],
    ['prompt', '? '], ['save', true], ['toplines', 5], ['autoinc', true], ['regex', true], ['replyprefix', 'Re: '], ['charset', 'auto'], ['useragent', true],
    ['metamail', true], ['recursivealiases', true], ['fromfield', true], ['headline', '%>%a%4m %18f %16d %3L/%-5o %s'], ['fullnames', true],
    ['outfilename', 'local'], ['rc', true], ['nullbody', true], ['nullbodymsg', "Null message body; hope that's ok"], ['sendmail', 'sendmail:/usr/sbin/sendmail'],
  ]);

  isTrue(name: string): boolean { return this.values.has(name); }

  text(name: string): string | null {
    const value = this.values.get(name);
    return value === undefined || value === true ? null : String(value);
  }

  number(name: string): number | null {
    const value = this.values.get(name);
    return typeof value === 'number' ? value : null;
  }

  set(name: string, value: MailVariable): void { this.values.set(name, value); }

  unset(name: string): void { this.values.delete(name); }

  listing(): string {
    return [...this.values].sort(([left], [right]) => (left < right ? -1 : 1))
      .map(([name, value]) => (value === true ? `${name}\n` : typeof value === 'number' ? `${name}=${value}\n` : `${name}="${value}"\n`)).join('');
  }
}

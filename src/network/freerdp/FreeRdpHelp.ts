import { FREERDP_OPTIONS, type FreeRdpOption } from './FreeRdpOptions';

export const FREERDP_VERSION = '2.6.1';

const LINE_LIMIT = 80;
const DESCRIPTION_OFFSET = 38;

class HelpColumn {
  text = '';
  position = 0;

  write(text: string): void {
    this.text += text;
    this.position += text.length;
  }

  wrapped(text: string, offset: number, delimiter: string, keepsDelimiter: boolean): void {
    let rest: string | null = text;
    while (rest !== null) {
      if (this.position < offset) this.write(' '.repeat(offset - this.position));
      if (this.position + rest.length <= LINE_LIMIT) {
        this.write(rest);
        return;
      }
      let cut = Math.min(rest.length, LINE_LIMIT - offset);
      while (cut > 1 && rest[cut] !== delimiter) cut--;
      if (cut <= 1) return;
      this.text += `${rest.slice(0, cut)}\n`;
      this.position = 0;
      rest = rest.slice(keepsDelimiter ? cut : cut + 1);
    }
  }

  endLine(): void {
    this.text += '\n';
    this.position = 0;
  }
}

function optionHelp(option: FreeRdpOption): string {
  const column = new HelpColumn();
  const toggle = option.kinds.includes('toggle');
  const optional = option.kinds.includes('optional');
  column.write(toggle ? `    ${option.onByDefault ? '-' : '+'}${option.name}` : `    /${option.name}`);
  if (option.format !== undefined && (optional || option.kinds.includes('required'))) {
    column.write(optional ? '[:' : ':');
    column.wrapped(option.format, column.position, '[', true);
    if (optional) column.write(']');
    if (column.position > DESCRIPTION_OFFSET) column.endLine();
  }
  column.write(' '.repeat(Math.max(1, DESCRIPTION_OFFSET - column.position)));
  if (toggle) column.write(option.onByDefault ? 'Disable ' : 'Enable ');
  column.wrapped(option.text, DESCRIPTION_OFFSET, ' ', false);
  return column.text;
}

export function freeRdpHelp(program: string): string {
  return [
    '',
    'FreeRDP - A Free Remote Desktop Protocol Implementation',
    'See www.freerdp.com for more information',
    '',
    `Usage: ${program} [file] [options] [/v:<server>[:port]]`,
    '',
    'Syntax:',
    '    /flag (enables flag)',
    '    /option:<value> (specifies option with value)',
    "    +toggle -toggle (enables or disables toggle, where '/' is a synonym of '+')",
    '',
    ...FREERDP_OPTIONS.map(optionHelp),
    '',
    'Examples:',
    `    ${program} connection.rdp /p:Pwd123! /f`,
    `    ${program} /u:CONTOSO\\JohnDoe /p:Pwd123! /v:rdp.contoso.com`,
    `    ${program} /u:JohnDoe /p:Pwd123! /w:1366 /h:768 /v:192.168.1.100:4489`,
    `    ${program} /u:JohnDoe /p:Pwd123! /vmconnect:C824F53E-95D2-46C6-9A18-23A5BB403532 /v:192.168.1.100`,
    '',
    'Clipboard Redirection: +clipboard',
    '',
    'Drive Redirection: /drive:home,/home/user',
    'Smartcard Redirection: /smartcard:<device>',
    'Serial Port Redirection: /serial:<name>,<device>,[SerCx2|SerCx|Serial],[permissive]',
    'Serial Port Redirection: /serial:COM1,/dev/ttyS0',
    'Parallel Port Redirection: /parallel:<name>,<device>',
    'Printer Redirection: /printer:<device>,<driver>',
    'TCP redirection: /rdp2tcp:/usr/bin/rdp2tcp',
    '',
    'Audio Output Redirection: /sound:sys:oss,dev:1,format:1',
    'Audio Output Redirection: /sound:sys:alsa',
    'Audio Input Redirection: /microphone:sys:oss,dev:1,format:1',
    'Audio Input Redirection: /microphone:sys:alsa',
    '',
    'Multimedia Redirection: /video',
    'USB Device Redirection: /usb:id:054c:0268#4669:6e6b,addr:04:0c',
    '',
    'For Gateways, the https_proxy environment variable is respected:',
    '    export https_proxy=http://proxy.contoso.com:3128/',
    `    ${program} /g:rdp.contoso.com ...`,
    '',
    'More documentation is coming, in the meantime consult source files',
    '',
    '',
  ].join('\n');
}

export const freeRdpVersion = (): string => `This is FreeRDP version ${FREERDP_VERSION} (${FREERDP_VERSION})\n`;

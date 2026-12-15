export const TFTPD_DEFAULTS_PATH = '/etc/default/tftpd-hpa';
export const TFTPD_PROCESS_NAME = 'in.tftpd';
export const TFTPD_USER = 'tftp';

export const TFTPD_DEFAULTS_CONTENT = [
  '# /etc/default/tftpd-hpa',
  '',
  'TFTP_USERNAME="tftp"',
  'TFTP_DIRECTORY="/srv/tftp"',
  'TFTP_ADDRESS=":69"',
  'TFTP_OPTIONS="--secure"',
  '',
].join('\n');

export interface TftpdSettings {
  readonly username: string;
  readonly directory: string;
  readonly createFiles: boolean;
}

const ASSIGNMENT = /^\s*([A-Z_]+)=(?:"([^"]*)"|'([^']*)'|(\S*))\s*$/;

export function parseTftpdDefaults(text: string): TftpdSettings {
  const values = new Map<string, string>();
  for (const line of text.split('\n')) {
    const match = ASSIGNMENT.exec(line);
    if (match !== null) values.set(match[1], match[2] ?? match[3] ?? match[4] ?? '');
  }
  const options = (values.get('TFTP_OPTIONS') ?? '').split(/\s+/);
  return {
    username: values.get('TFTP_USERNAME') ?? TFTPD_USER,
    directory: values.get('TFTP_DIRECTORY') ?? '/srv/tftp',
    createFiles: options.includes('--create') || options.some((option) => /^-[a-zA-Z]*c[a-zA-Z]*$/.test(option)),
  };
}

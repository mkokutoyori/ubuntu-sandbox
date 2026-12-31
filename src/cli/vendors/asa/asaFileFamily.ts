import type { EnumValue } from '../../ArgumentTypes';
import type { CommandSpec } from '../../CommandTable';
import { asaSpec, rest } from './asaCommandSpec';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaFileHost {
  dir(text: string | undefined): string;
  passiveTransfers(on: boolean): string;
  showFlash(): string;
  pwd(): string;
  cd(text: string | undefined): string;
  mkdir(text: string): string;
  rmdir(text: string): string;
  remove(text: string): string;
  rename(text: string): string;
  more(text: string): string;
  copy(text: string): string;
  verify(text: string): string;
  configureNet(text: string | undefined): string;
  writeNet(text: string | undefined): string;
  tftpServer(text: string): string;
  forgetTftpServer(): string;
  fileInformation(text: string): string;
  fileSystems(): string;
  fileDescriptors(): string;
}

const SOURCES: readonly EnumValue[] = [
  { keyword: 'running-config', description: 'Copy from current system configuration' }, { keyword: 'startup-config', description: 'Copy from startup configuration' },
  { keyword: 'capture:', description: 'Copy from capture: file system' }, { keyword: 'disk0:', description: 'Copy from disk0: file system' },
  { keyword: 'flash:', description: 'Copy from flash: file system' }, { keyword: 'tftp:', description: 'Copy from tftp: file system' },
  ...['ftp:', 'http:', 'https:', 'scp:', 'smb:'].map((keyword) => ({ keyword, description: `Copy from ${keyword} file system` })),
  { keyword: '/noconfirm', description: 'Do not prompt for confirmation' }, { keyword: '/noverify', description: 'Skip signature verification' }, { keyword: '/pcap', description: 'Raw packet capture dump' },
];

export function asaFileFamily(host: () => AsaFileHost): CommandSpec[] {
  const file = (id: string, place: string, description: string, run: (text: string) => string): CommandSpec =>
    asaSpec(`file-${id}`, [id, rest('text', place)], description, ASA_ENABLED_MODES, ({ text }) => run(text ?? ''));
  return [
    asaSpec('file-dir', ['dir', rest('text', '/all, /recursive or a path of disk0:', [], true)], 'List files on a filesystem', ASA_ENABLED_MODES, ({ text }) => host().dir(text)),
    asaSpec('file-pwd', ['pwd'], 'Display current working directory', ASA_ENABLED_MODES, () => host().pwd()),
    asaSpec('file-cd', ['cd', rest('text', 'Directory of disk0:', [], true)], 'Change current directory', ASA_ENABLED_MODES, ({ text }) => host().cd(text)),
    ...(['flash:', 'disk0:', 'disk'] as const).map((name) => asaSpec(`show-${name}`, ['show', name], 'Display the contents of the internal flash', ASA_ENABLED_MODES, () => host().showFlash())),
    file('mkdir', 'Directory to create', 'Create new directory', (text) => host().mkdir(text)),
    file('rmdir', 'Directory to remove', 'Remove existing directory', (text) => host().rmdir(text)),
    file('delete', '/noconfirm, /recursive and the file', 'Delete a file', (text) => host().remove(text)),
    file('rename', 'File and its new name', 'Rename a file', (text) => host().rename(text)),
    file('more', 'File to display', 'Display the contents of a file', (text) => host().more(text)),
    asaSpec('ftp-mode-passive', ['ftp', 'mode', 'passive'], 'Set the FTP client to passive mode', ['config'], () => host().passiveTransfers(true), () => host().passiveTransfers(false)),
    asaSpec('file-copy', ['copy', rest('text', 'Source and destination', SOURCES)], 'Copy from one file to another', ASA_ENABLED_MODES, ({ text }) => host().copy(text ?? '')),
    file('verify', '/md5, /sha-512 or /signature, the file and its expected value', 'Verify a file', (text) => host().verify(text)),
    asaSpec('configure-net', ['configure', 'net', rest('text', '[interface] server:filename', [], true)], 'Configure from a TFTP server', ['config'], ({ text }) => host().configureNet(text)),
    asaSpec('write-net', ['write', 'net', rest('text', 'server:filename', [], true)], 'Save the active configuration to a TFTP server', ASA_ENABLED_MODES, ({ text }) => host().writeNet(text)),
    asaSpec('tftp-server', ['tftp-server', rest('text', 'Interface, server and path', [], true)], 'Set the default TFTP server', ['config'], ({ text }) => host().tftpServer(text ?? ''), () => host().forgetTftpServer()),
    asaSpec('show-file-descriptors', ['show', 'file', 'descriptors'], 'List all open file descriptors', ASA_ENABLED_MODES, () => host().fileDescriptors()),
    asaSpec('show-file-information', ['show', 'file', 'information', rest('text', 'File of disk0:')], 'Show information about a file', ASA_ENABLED_MODES, ({ text }) => host().fileInformation(text ?? '')),
    asaSpec('show-file-system', ['show', 'file', 'system'], 'List filesystems', ASA_ENABLED_MODES, () => host().fileSystems()),
  ];
}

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
}

const SOURCES: readonly EnumValue[] = [
  { keyword: 'running-config', description: 'Copy from current system configuration' }, { keyword: 'startup-config', description: 'Copy from startup configuration' },
  { keyword: 'capture:', description: 'Copy from capture: file system' }, { keyword: 'disk0:', description: 'Copy from disk0: file system' },
  { keyword: 'flash:', description: 'Copy from flash: file system' }, { keyword: 'tftp:', description: 'Copy from tftp: file system' },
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
  ];
}

export const PERSISTENT_CONTROL_DIR = '/etc/systemd/system.control';
export const RUNTIME_CONTROL_DIR = '/run/systemd/system.control';
export const TRANSIENT_DIR = '/run/systemd/transient';

export const isTransientFile = (path: string): boolean => path.startsWith(`${TRANSIENT_DIR}/`);

export const isTransientUnit = ({ loadedFrom }: { readonly loadedFrom: string }): boolean => loadedFrom === '' || isTransientFile(loadedFrom);

export const UNIT_LOOKUP_PATHS: readonly string[] = [
  PERSISTENT_CONTROL_DIR, RUNTIME_CONTROL_DIR, TRANSIENT_DIR, '/run/systemd/generator.early', '/etc/systemd/system', '/etc/systemd/system.attached',
  '/run/systemd/system', '/run/systemd/system.attached', '/run/systemd/generator', '/usr/local/lib/systemd/system', '/lib/systemd/system',
  '/usr/lib/systemd/system', '/run/systemd/generator.late',
];

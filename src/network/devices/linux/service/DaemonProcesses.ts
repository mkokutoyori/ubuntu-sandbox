export interface WorkerProcess {
  readonly user: string;
  readonly title?: string;
  readonly threads?: number;
  readonly command?: string;
  readonly comm?: string;
}

export interface DaemonProcesses {
  readonly command: string;
  readonly comm: string;
  readonly title?: string;
  readonly workers: readonly WorkerProcess[];
}

export type DaemonDescription = (execStart: string) => DaemonProcesses;

export function titledArguments(title: string, original: readonly string[]): string[] {
  const area = original.reduce((total, argument) => total + argument.length + 1, 0);
  return [title, ...Array.from({ length: Math.max(0, area - title.length - 1) }, () => '')];
}

const NGINX_ARGUMENTS: readonly string[] = ['/usr/sbin/nginx', '-g', 'daemon on; master_process on;'];

export function nginxProcesses(user: string, workers: number): DaemonProcesses {
  return {
    command: `${NGINX_ARGUMENTS[0]} -g '${NGINX_ARGUMENTS[2]}'`,
    comm: 'nginx',
    title: `nginx: master process ${NGINX_ARGUMENTS.join(' ')}`,
    workers: Array.from({ length: workers }, () => ({ user, title: 'nginx: worker process' })),
  };
}

const CHRONYD_STARTER = '/usr/lib/systemd/scripts/chronyd-starter.sh';

export function chronydProcesses(execStart: string): DaemonProcesses {
  return { command: execStart.replace(CHRONYD_STARTER, '/usr/sbin/chronyd'), comm: 'chronyd', workers: [] };
}

export function sshdProcesses(execStart: string, startups: { readonly start: number; readonly full: number }): DaemonProcesses {
  return { command: execStart, comm: 'sshd', title: `sshd: ${execStart} [listener] 0 of ${startups.start}-${startups.full} startups`, workers: [] };
}

const APACHE_START_SERVERS = 2;
const APACHE_EVENT_CHILD_THREADS = 27;

export function apacheProcesses(user: string): DaemonProcesses {
  return {
    command: '/usr/sbin/apache2 -k start',
    comm: 'apache2',
    workers: Array.from({ length: APACHE_START_SERVERS }, () => ({ user, threads: APACHE_EVENT_CHILD_THREADS })),
  };
}

export function postfixProcesses(): DaemonProcesses {
  return {
    command: '/usr/lib/postfix/sbin/master -w',
    comm: 'master',
    workers: [
      { user: 'postfix', command: 'pickup -l -t unix -u -c', comm: 'pickup' },
      { user: 'postfix', command: 'qmgr -l -t unix -u', comm: 'qmgr' },
    ],
  };
}

export function dhcpdProcesses(family: '4' | '6', files: { readonly pid: string; readonly conf: string }, interfaces: readonly string[]): DaemonProcesses {
  const command = ['dhcpd', '-user', 'dhcpd', '-group', 'dhcpd', '-f', `-${family}`, '-pf', files.pid, '-cf', files.conf, ...interfaces];
  return { command: command.join(' '), comm: 'dhcpd', workers: [] };
}

export function unattendedUpgradesProcesses(): DaemonProcesses {
  return {
    command: '/usr/bin/python3 /usr/share/unattended-upgrades/unattended-upgrade-shutdown --wait-for-signal',
    comm: 'unattended-upgr',
    workers: [],
  };
}

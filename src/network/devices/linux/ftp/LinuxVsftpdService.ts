
import type { TcpStack } from '@/network/tcp/TcpStack';
import type { PortSpec } from '@/network/core/ports/PortNumber';
import type { ListenerIdentity } from '@/network/tcp/ListenerSocketSink';
import type { VirtualFileSystem } from '../VirtualFileSystem';
import type { ServiceSocketServer } from '../ports/ServiceSocketServer';
import { FtpServer } from '@/network/ftp/FtpServer';
import type { FtpServerConfig, FtpUserSession, FtpWriteVerb } from '@/network/ftp/FtpServerSession';
import type { ISftpFileSystem, SftpDirEntry } from '@/network/protocols/ssh/sftp/ISftpFileSystem';
import type { INode } from '../VirtualFileSystem';
import { LinuxSftpFSAdapter } from '@/network/protocols/ssh/sftp/LinuxSftpFSAdapter';
import { PermissionCheckingFSDecorator } from '@/network/protocols/ssh/sftp/PermissionCheckingFSDecorator';
import { ChrootedSftpFileSystem } from '@/network/protocols/ssh/sftp/ChrootedSftpFileSystem';
import { SshUserContext } from '@/network/protocols/ssh/SshUserContext';
import { VSFTPD_LISTEN_BACKLOG } from '../ports/ListenBacklogs';
import type { FtpActivity } from '@/network/ftp/FtpActivity';
import { IPAddress, IPv6Address } from '@/network/core/types';
import { isProtocolLine, isTransfer, vsftpdFormat, xferlogFormat, type VsftpdLogEntry } from './VsftpdLog';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

export const VSFTPD_CONF_PATH = '/etc/vsftpd.conf';
export const VSFTPD_VERSION = '3.0.5';
export const VSFTPD_DIED = 2;
const OOPS = '500 OOPS: ';
export const isVsftpdOops = (error: string): boolean => error.startsWith(OOPS);

export const VSFTPD_LOGROTATE = {
  path: '/etc/logrotate.d/vsftpd', mode: 0o644,
  content: "/var/log/vsftpd.log\n{\n\tcreate 640 root adm\n\n\t# ftpd doesn't handle SIGHUP properly\n\tmissingok\n\tnotifempty\n\trotate 4\n\tweekly\n}\n",
};

export const VSFTPD_PACKAGE_CONF = [
  '# Example config file /etc/vsftpd.conf',
  '#',
  '# The default compiled in settings are fairly paranoid. This sample file',
  '# loosens things up a bit, to make the ftp daemon more usable.',
  '# Please see vsftpd.conf.5 for all compiled in defaults.',
  '#',
  '# READ THIS: This example file is NOT an exhaustive list of vsftpd options.',
  '# Please read the vsftpd.conf.5 manual page to get a full idea of vsftpd\'s',
  '# capabilities.',
  '#',
  '#',
  '# Run standalone?  vsftpd can run either from an inetd or as a standalone',
  '# daemon started from an initscript.',
  'listen=NO',
  '#',
  '# This directive enables listening on IPv6 sockets. By default, listening',
  '# on the IPv6 "any" address (::) will accept connections from both IPv6',
  '# and IPv4 clients. It is not necessary to listen on *both* IPv4 and IPv6',
  '# sockets. If you want that (perhaps because you want to listen on specific',
  '# addresses) then you must run two copies of vsftpd with two configuration',
  '# files.',
  'listen_ipv6=YES',
  '#',
  '# Allow anonymous FTP? (Disabled by default).',
  'anonymous_enable=NO',
  '#',
  '# Uncomment this to allow local users to log in.',
  'local_enable=YES',
  '#',
  '# Uncomment this to enable any form of FTP write command.',
  '#write_enable=YES',
  '#',
  '# Default umask for local users is 077. You may wish to change this to 022,',
  '# if your users expect that (022 is used by most other ftpd\'s)',
  '#local_umask=022',
  '#',
  '# Uncomment this to allow the anonymous FTP user to upload files. This only',
  '# has an effect if the above global write enable is activated. Also, you will',
  '# obviously need to create a directory writable by the FTP user.',
  '#anon_upload_enable=YES',
  '#',
  '# Uncomment this if you want the anonymous FTP user to be able to create',
  '# new directories.',
  '#anon_mkdir_write_enable=YES',
  '#',
  '# Activate directory messages - messages given to remote users when they',
  '# go into a certain directory.',
  'dirmessage_enable=YES',
  '#',
  '# If enabled, vsftpd will display directory listings with the time',
  '# in  your  local  time  zone.  The default is to display GMT. The',
  '# times returned by the MDTM FTP command are also affected by this',
  '# option.',
  'use_localtime=YES',
  '#',
  '# Activate logging of uploads/downloads.',
  'xferlog_enable=YES',
  '#',
  '# Make sure PORT transfer connections originate from port 20 (ftp-data).',
  'connect_from_port_20=YES',
  '#',
  '# If you want, you can arrange for uploaded anonymous files to be owned by',
  '# a different user. Note! Using "root" for uploaded files is not',
  '# recommended!',
  '#chown_uploads=YES',
  '#chown_username=whoever',
  '#',
  '# You may override where the log file goes if you like. The default is shown',
  '# below.',
  '#xferlog_file=/var/log/vsftpd.log',
  '#',
  '# If you want, you can have your log file in standard ftpd xferlog format.',
  '# Note that the default log file location is /var/log/xferlog in this case.',
  '#xferlog_std_format=YES',
  '#',
  '# You may change the default value for timing out an idle session.',
  '#idle_session_timeout=600',
  '#',
  '# You may change the default value for timing out a data connection.',
  '#data_connection_timeout=120',
  '#',
  '# It is recommended that you define on your system a unique user which the',
  '# ftp server can use as a totally isolated and unprivileged user.',
  '#nopriv_user=ftpsecure',
  '#',
  '# Enable this and the server will recognise asynchronous ABOR requests. Not',
  '# recommended for security (the code is non-trivial). Not enabling it,',
  '# however, may confuse older FTP clients.',
  '#async_abor_enable=YES',
  '#',
  '# By default the server will pretend to allow ASCII mode but in fact ignore',
  '# the request. Turn on the below options to have the server actually do ASCII',
  '# mangling on files when in ASCII mode.',
  '# Beware that on some FTP servers, ASCII support allows a denial of service',
  '# attack (DoS) via the command "SIZE /big/file" in ASCII mode. vsftpd',
  '# predicted this attack and has always been safe, reporting the size of the',
  '# raw file.',
  '# ASCII mangling is a horrible feature of the protocol.',
  '#ascii_upload_enable=YES',
  '#ascii_download_enable=YES',
  '#',
  '# You may fully customise the login banner string:',
  '#ftpd_banner=Welcome to blah FTP service.',
  '#',
  '# You may specify a file of disallowed anonymous e-mail addresses. Apparently',
  '# useful for combatting certain DoS attacks.',
  '#deny_email_enable=YES',
  '# (default follows)',
  '#banned_email_file=/etc/vsftpd.banned_emails',
  '#',
  '# You may restrict local users to their home directories.  See the FAQ for',
  '# the possible risks in this before using chroot_local_user or',
  '# chroot_list_enable below.',
  '#chroot_local_user=YES',
  '#',
  '# You may specify an explicit list of local users to chroot() to their home',
  '# directory. If chroot_local_user is YES, then this list becomes a list of',
  '# users to NOT chroot().',
  '# (Warning! chroot\'ing can be very dangerous. If using chroot, make sure that',
  '# the user does not have write access to the top level directory within the',
  '# chroot)',
  '#chroot_local_user=YES',
  '#chroot_list_enable=YES',
  '# (default follows)',
  '#chroot_list_file=/etc/vsftpd.chroot_list',
  '#',
  '# You may activate the "-R" option to the builtin ls. This is disabled by',
  '# default to avoid remote users being able to cause excessive I/O on large',
  '# sites. However, some broken FTP clients such as "ncftp" and "mirror" assume',
  '# the presence of the "-R" option, so there is a strong case for enabling it.',
  '#ls_recurse_enable=YES',
  '#',
  '# Customization',
  '#',
  '# Some of vsftpd\'s settings don\'t fit the filesystem layout by',
  '# default.',
  '#',
  '# This option should be the name of a directory which is empty.  Also, the',
  '# directory should not be writable by the ftp user. This directory is used',
  '# as a secure chroot() jail at times vsftpd does not require filesystem',
  '# access.',
  'secure_chroot_dir=/var/run/vsftpd/empty',
  '#',
  '# This string is the name of the PAM service vsftpd will use.',
  'pam_service_name=vsftpd',
  '#',
  '# This option specifies the location of the RSA certificate to use for SSL',
  '# encrypted connections.',
  'rsa_cert_file=/etc/ssl/certs/ssl-cert-snakeoil.pem',
  'rsa_private_key_file=/etc/ssl/private/ssl-cert-snakeoil.key',
  'ssl_enable=NO',
  '',
  '#',
  '# Uncomment this to indicate that vsftpd use a utf8 filesystem.',
  '#utf8_filesystem=YES',
  '',
].join('\n');

const BOOLEAN_DEFAULTS: Readonly<Record<string, boolean>> = {
  anonymous_enable: true,
  local_enable: false,
  write_enable: false,
  anon_upload_enable: false,
  anon_mkdir_write_enable: false,
  anon_other_write_enable: false,
  chroot_local_user: false,
  port_enable: true,
  pasv_enable: true,
  connect_from_port_20: false,
  port_promiscuous: false,
  pasv_promiscuous: false,
  download_enable: true,
  dirlist_enable: true,
  ssl_enable: false,
  listen: true,
  listen_ipv6: false,
  xferlog_enable: false,
  xferlog_std_format: false,
  dual_log_enable: false,
  syslog_enable: false,
  log_ftp_protocol: false,
};

const NUMBER_DEFAULTS: Readonly<Record<string, number>> = {
  pasv_min_port: 5001,
  pasv_max_port: 0,
  ftp_data_port: 20,
  listen_port: 21,
};

const STRING_DEFAULTS: Readonly<Record<string, string | null>> = {
  anon_root: null,
  ftp_username: 'ftp',
  ftpd_banner: null,
  pam_service_name: 'ftp',
  pasv_address: null,
  rsa_cert_file: '/usr/share/ssl/certs/vsftpd.pem',
  rsa_private_key_file: null,
  listen_address: null,
  listen_address6: null,
  vsftpd_log_file: '/var/log/vsftpd.log',
  xferlog_file: '/var/log/xferlog',
};

const HARMLESS_DIRECTIVES: ReadonlySet<string> = new Set([
  'dirmessage_enable', 'use_localtime', 'secure_chroot_dir', 'no_log_lock',
]);

interface VsftpdLogs {
  readonly transfers: string | null;
  readonly actions: string | null;
  readonly syslog: boolean;
}

export interface VsftpdSettings {
  readonly flags: Readonly<Record<string, boolean>>;
  readonly strings: Readonly<Record<string, string | null>>;
  readonly numbers: Readonly<Record<string, number>>;
}

export type VsftpdConfResult =
  | { readonly ok: true; readonly settings: VsftpdSettings }
  | { readonly ok: false; readonly error: string };

export function parseVsftpdConf(text: string): VsftpdConfResult {
  const flags: Record<string, boolean> = { ...BOOLEAN_DEFAULTS };
  const strings: Record<string, string | null> = { ...STRING_DEFAULTS };
  const numbers: Record<string, number> = { ...NUMBER_DEFAULTS };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) return { ok: false, error: `${OOPS}missing value in config file for: ${line}` };
    const key = line.slice(0, eq);
    const value = line.slice(eq + 1);
    if (key in BOOLEAN_DEFAULTS) {
      const upper = value.toUpperCase();
      if (upper !== 'YES' && upper !== 'NO' && upper !== 'TRUE' && upper !== 'FALSE' && value !== '1' && value !== '0') {
        return { ok: false, error: `${OOPS}bad bool value in config file for: ${key}` };
      }
      flags[key] = upper === 'YES' || upper === 'TRUE' || value === '1';
    } else if (key in NUMBER_DEFAULTS) {
      numbers[key] = value.startsWith('0') ? parseInt(value, 8) || 0 : parseInt(value, 10) || 0;
    } else if (key in STRING_DEFAULTS) {
      if (key === 'pasv_address' && !/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) {
        return { ok: false, error: 'vsftpd: invalid pasv_address' };
      }
      strings[key] = value;
    } else if (!HARMLESS_DIRECTIVES.has(key)) {
      return { ok: false, error: `vsftpd: ${key} is not supported by this simulator` };
    }
  }
  if (flags.ssl_enable) return { ok: false, error: 'vsftpd: ssl_enable is not supported by this simulator' };
  const refusal = refusalToListen(flags, strings);
  return refusal === null ? { ok: true, settings: { flags, strings, numbers } } : { ok: false, error: `${OOPS}${refusal}` };
}

function refusalToListen(flags: Readonly<Record<string, boolean>>, strings: Readonly<Record<string, string | null>>): string | null {
  if (flags.listen && flags.listen_ipv6) return 'run two copies of vsftpd for IPv4 and IPv6';
  if (!flags.listen && !flags.listen_ipv6) return 'vsftpd: not configured for standalone, must be started from inetd';
  if (flags.listen && strings.listen_address !== null && IPAddress.tryParse(strings.listen_address) === null) return `bad listen_address: ${strings.listen_address}`;
  if (flags.listen_ipv6 && strings.listen_address6 !== null && IPv6Address.tryParse(strings.listen_address6) === null) return `bad listen_address6: ${strings.listen_address6}`;
  return null;
}

export function vsftpdSocket({ flags, strings, numbers }: VsftpdSettings): PortSpec & { readonly address: string } {
  return { port: numbers.listen_port, protocol: 'tcp', address: flags.listen ? strings.listen_address ?? '0.0.0.0' : strings.listen_address6 ?? '::' };
}

export interface VsftpdAccount {
  readonly username: string;
  readonly uid: number;
  readonly gid: number;
  readonly home: string;
}

export interface VsftpdHost {
  readonly vfs: VirtualFileSystem;
  nowMs(): number;
  tcpStack(): TcpStack;
  account(username: string): VsftpdAccount | null;
  groupsOf(username: string): readonly number[];
  authenticate(service: string, username: string, password: string): boolean;
  localDate(epochMs: number): string;
  syslog(line: string, severe: boolean): void;
}

function isAnonymous(username: string): boolean {
  const upper = username.toUpperCase();
  return upper === 'FTP' || upper === 'ANONYMOUS';
}

export class LinuxVsftpdService implements ServiceSocketServer {
  private server: FtpServer | null = null;

  constructor(private readonly host: VsftpdHost) {}

  private openLogs({ flags, strings }: VsftpdSettings): VsftpdLogs {
    const keeps = flags.xferlog_enable || flags.dual_log_enable;
    return {
      transfers: keeps && (flags.dual_log_enable || flags.xferlog_std_format) ? strings.xferlog_file : null,
      actions: keeps && (flags.dual_log_enable || !flags.xferlog_std_format) && !flags.syslog_enable ? strings.vsftpd_log_file : null,
      syslog: flags.syslog_enable,
    };
  }

  private log(settings: VsftpdSettings, activity: FtpActivity): void {
    const { flags, strings } = settings;
    if (isProtocolLine(activity.kind) && !flags.log_ftp_protocol) return;
    const logs = this.openLogs(settings);
    const anonymous = activity.username !== null && isAnonymous(activity.username);
    const entry: VsftpdLogEntry = {
      ...activity, anonymous, shownUser: anonymous && activity.authenticated && activity.kind !== 'login' ? strings.ftp_username : activity.username,
    };
    const date = this.host.localDate(this.host.nowMs());
    if (logs.transfers !== null && isTransfer(activity.kind)) this.append(logs.transfers, xferlogFormat(entry, date));
    if (logs.actions !== null) this.append(logs.actions, vsftpdFormat(entry, date));
    if (logs.syslog) this.host.syslog(vsftpdFormat(entry, null), activity.kind === 'login' && !activity.succeeded);
  }

  private append(path: string, line: string): void {
    const { vfs } = this.host;
    if (vfs.readFile(path) === null) vfs.writeFile(path, '', 0, 0, 0o177);
    vfs.writeFile(path, `${line}\n`, 0, 0, 0o177, true);
  }

  loadSettings(): VsftpdConfResult {
    const text = this.host.vfs.readFile(VSFTPD_CONF_PATH);
    if (text === null) return { ok: false, error: `${OOPS}cannot open config file:${VSFTPD_CONF_PATH}` };
    return parseVsftpdConf(text);
  }

  open(spec: PortSpec, identity?: ListenerIdentity): boolean {
    const loaded = this.loadSettings();
    if (!loaded.ok) return false;
    this.server?.stop();
    const { address } = vsftpdSocket(loaded.settings);
    this.server = new FtpServer(this.host.tcpStack(), address, this.configFrom(loaded.settings), spec.port, { address, dualStack: address === '::' });
    this.server.start(identity, VSFTPD_LISTEN_BACKLOG);
    return true;
  }

  close(): void {
    this.server?.stop();
    this.server = null;
  }

  private configFrom(settings: VsftpdSettings): FtpServerConfig {
    const { flags, strings, numbers } = settings;
    return {
      users: new Map(),
      fs: this.fileSystemAs(0, 0, 'root', '/'),
      activity: (activity) => this.log(settings, activity),
      rejectUser: (username) => (!flags.local_enable && !isAnonymous(username)
        ? 'This FTP server is anonymous only.' : null),
      authenticate: (username, password) => {
        if (isAnonymous(username)) return flags.anonymous_enable && this.anonymousAccount(strings) !== null;
        return flags.local_enable && this.host.account(username) !== null
          && this.host.authenticate(strings.pam_service_name ?? 'ftp', username, password);
      },
      sessionFor: (username) => this.sessionFor(username, flags, strings),
      permitsWrite: (username, verb) => permitsWrite(flags, isAnonymous(username), verb),
      listLine: (entry) => this.listLine(entry, this.host.nowMs()),
      commandEnabled: (verb) => commandEnabled(flags, verb),
      dataPolicy: {
        activeSourcePort: flags.connect_from_port_20 ? numbers.ftp_data_port : null,
        passiveRange: passiveRange(numbers),
        passiveAddress: strings.pasv_address ?? null,
        activeAnyPeer: flags.port_promiscuous,
        passiveAnyPeer: flags.pasv_promiscuous,
        random: Math.random,
      },
      messages: {
        greeting: strings.ftpd_banner ?? `(vsFTPd ${VSFTPD_VERSION})`,
        passwordRequired: 'Please specify the password.',
        loggedIn: 'Login successful.',
        portOk: 'PORT command successful. Consider using PASV.',
        currentDirectory: (path) => `"${path}" is the current directory`,
        typeSet: (type) => (type === 'A' ? 'Switching to ASCII mode.' : 'Switching to Binary mode.'),
        opening: (_type, name, size) => `Opening BINARY mode data connection for ${name} (${size} bytes).`,
        storeOk: 'Ok to send data.',
        sizeFailed: 'Could not get file size.',
        openFailed: 'Failed to open file.',
        noDataChannel: 'Use PORT or PASV first.',
        dataConnectFailed: 'Failed to establish connection.',
        eprtOk: 'EPRT command successful. Consider using EPSV.',
      },
    };
  }

  private listLine(entry: SftpDirEntry, now: number): string {
    const permissions = this.host.vfs.formatPermissions({ type: entry.type, permissions: entry.mode } as INode);
    return [
      permissions,
      padToWidth(String(entry.links ?? 1), 4, 'right'),
      padToWidth(String(entry.uid), 8),
      padToWidth(String(entry.gid), 8),
      padToWidth(String(entry.size), 8, 'right'),
      vsftpdDate(entry.mtime, now),
      entry.name,
    ].join(' ');
  }

  private anonymousAccount(strings: Readonly<Record<string, string | null>>): VsftpdAccount | null {
    return this.host.account(strings.ftp_username ?? 'ftp');
  }

  private sessionFor(
    username: string, flags: Readonly<Record<string, boolean>>,
    strings: Readonly<Record<string, string | null>>,
  ): FtpUserSession | null {
    if (isAnonymous(username)) {
      const account = this.anonymousAccount(strings);
      if (!account) return null;
      const root = strings.anon_root ?? account.home;
      return { fs: new ChrootedSftpFileSystem(this.fileSystemFor(account), root), cwd: '/' };
    }
    const account = this.host.account(username);
    if (!account) return null;
    const fs = this.fileSystemFor(account);
    return flags.chroot_local_user
      ? { fs: new ChrootedSftpFileSystem(fs, account.home), cwd: '/' }
      : { fs, cwd: account.home };
  }

  private fileSystemFor(account: VsftpdAccount): ISftpFileSystem {
    return this.fileSystemAs(account.uid, account.gid, account.username, account.home);
  }

  private fileSystemAs(uid: number, gid: number, username: string, home: string): ISftpFileSystem {
    const context = new SshUserContext(username, uid, gid, this.host.groupsOf(username), home);
    return new PermissionCheckingFSDecorator(new LinuxSftpFSAdapter(this.host.vfs, uid, gid), context);
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const HALF_YEAR_MS = 60 * 60 * 24 * 182 * 1000;

function vsftpdDate(mtime: number, now: number): string {
  const date = new Date(mtime);
  const pad = (n: number): string => String(n).padStart(2, '0');
  const day = `${MONTHS[date.getUTCMonth()]} ${pad(date.getUTCDate())}`;
  return mtime > now || now - mtime > HALF_YEAR_MS
    ? `${day}  ${date.getUTCFullYear()}`
    : `${day} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

const PASSIVE_PORT_FLOOR = 1024;
const PASSIVE_PORT_CEILING = 65535;

function passiveRange(numbers: Readonly<Record<string, number>>): { min: number; max: number } {
  let min = PASSIVE_PORT_FLOOR;
  let max = PASSIVE_PORT_CEILING;
  if (numbers.pasv_min_port > min && numbers.pasv_min_port <= max) min = numbers.pasv_min_port;
  if (numbers.pasv_max_port >= min && numbers.pasv_max_port < max) max = numbers.pasv_max_port;
  return { min, max };
}

function commandEnabled(flags: Readonly<Record<string, boolean>>, verb: string): boolean {
  switch (verb) {
    case 'PORT': case 'EPRT': return flags.port_enable;
    case 'PASV': case 'EPSV': return flags.pasv_enable;
    case 'RETR': return flags.download_enable;
    case 'LIST': case 'NLST': case 'MLSD': return flags.dirlist_enable;
    default: return true;
  }
}

function permitsWrite(flags: Readonly<Record<string, boolean>>, anonymous: boolean, verb: FtpWriteVerb): boolean {
  if (!flags.write_enable) return false;
  if (!anonymous) return true;
  if (verb === 'STOR' || verb === 'STOU') return flags.anon_upload_enable;
  if (verb === 'MKD') return flags.anon_mkdir_write_enable;
  return flags.anon_other_write_enable;
}

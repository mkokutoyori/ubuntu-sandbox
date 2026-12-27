/**
 * Barrel file for the Linux command module.
 *
 * Re-exports the command interfaces and the registry so that callers only
 * ever need to import from `./commands`.
 *
 * The `CORE_LINUX_COMMANDS` array is intentionally empty for Phase 1 — it
 * will be populated during Phase 2 of the migration, as commands are
 * progressively extracted from `LinuxPC` into their own files under
 * `commands/net/`, `commands/dhcp/`, `commands/dns/`, etc.
 *
 * See `linux_gap.md` §8.5 and §9 (Phase 2).
 */

export type { LinuxCommand } from './LinuxCommand';
export type { LinuxCommandContext } from './LinuxCommandContext';
export { LinuxCommandRegistry } from './LinuxCommandRegistry';

import type { LinuxCommand } from './LinuxCommand';
import {
  chageCommand, chfnCommand, chgpasswdCommand, chshCommand, gpasswdCommand, groupaddCommand, groupdelCommand, groupmemsCommand, groupmodCommand,
  grpckCommand, grpconvCommand, grpunconvCommand, newusersCommand, passwdCommand, pwckCommand, pwconvCommand, pwunconvCommand, useraddCommand,
  userdelCommand, usermodCommand, vigrCommand, vipwCommand, cppwCommand, cpgrCommand, newuidmapCommand, newgidmapCommand,
} from './iam/ShadowToolCommands';
import { sysctlCommand } from './net/Sysctl';
import { arpCommand } from './net/Arp';
import { ifconfigCommand } from './net/Ifconfig';
import { pingCommand, ping6Command } from './net/Ping';
import { tracerouteCommand, traceroute6Command } from './net/Traceroute';
import { radvdCommand } from './net/Radvd';
import { postconfCommand } from './net/mail/Postconf';
import { mailCommand, mailxCommand } from './net/mail/Mail';
import { ethtoolCommand } from './net/Ethtool';
import { routeCommand } from './net/Route';
import { digCommand } from './dns/Dig';
import { nslookupCommand } from './dns/Nslookup';
import { hostCommand } from './dns/Host';
import { dnsmasqCommand } from './dns/Dnsmasq';
import { ipCommand } from './net/Ip';
import { dhclientCommand } from './dhcp/Dhclient';
import { readDhcpLeaseFile, isDhcpLeasePath } from './dhcp/DhcpLeaseFile';
import { namedCheckconfCommand } from './dns/NamedCheckconf';
import { namedCheckzoneCommand } from './dns/NamedCheckzone';
import { rndcCommand } from './dns/Rndc';
import { ddnsConfgenCommand, rndcConfgenCommand, tsigKeygenCommand } from './dns/KeyConfgen';
import { nmapCommand } from './net/Nmap';
import { npingCommand } from './net/Nping';
import { smbclientCommand } from './net/Smbclient';
import { xfreerdpCommand } from './net/Xfreerdp';
import { hping3Command } from './net/Hping3';
import { snmpwalkCommand } from './net/Snmpwalk';
import { snmpgetCommand, snmpgetnextCommand } from './net/Snmpget';
import { snmptrapCommand, snmpinformCommand } from './net/Snmptrap';
import { snmptrapdCommand } from './net/Snmptrapd';
import { snmpsetCommand, snmpbulkgetCommand, snmpbulkwalkCommand, snmpstatusCommand, snmptableCommand, snmpdeltaCommand } from './net/SnmpClients';
import { snmpdCommand } from './net/Snmpd';
import { macchangerCommand } from './net/Macchanger';
import { wgCommand } from './net/Wg';
import { wgQuickCommand } from './net/WgQuick';
import { dotlockfileCommand } from './system/DotLockfile';
import { aideCommand } from './iam/Aide';
import { googleAuthenticatorCommand, oathtoolCommand } from './iam/OneTimePasswords';
import { ldapsearchCommand } from './net/Ldapsearch';
import { kdestroyCommand, kinitCommand, klistCommand } from './net/Kinit';
import { curlCommand } from './net/Curl';
import { wgetCommand } from './net/Wget';
import { scpCommand } from './net/Scp';
import { sshCopyIdCommand } from './net/SshCopyId';
import { rsyncCommand } from './net/Rsync';
import { sshCommand } from './net/Ssh';
import { telnetCommand } from './net/Telnet';
import { sshpassCommand } from './net/Sshpass';
import { sshAddCommand } from './net/SshAdd';
import { sshAgentCommand } from './net/SshAgent';
import { sftpCommand } from './net/Sftp';
import { sftpServerCommand } from './net/SftpServer';
import { opensslCommand } from './crypto/OpenSsl';
import { updateCaCertificatesCommand } from './crypto/UpdateCaCertificates';
import { nginxCommand } from './net/Nginx';
import { rsyslogdCommand } from './net/Rsyslogd';
import { apachectlCommand } from './net/Apachectl';
import { dhcpdCommand, dhcpLeaseListCommand } from './net/Dhcpd';
import {
  a2ensiteCommand, a2dissiteCommand, a2enmodCommand, a2dismodCommand,
} from './net/A2enmod';
import { ssCommand } from './net/Ss';
import { netstatCommand } from './net/Netstat';
import { ncCommand } from './net/Nc';
import { tcCommand } from './net/Tc';
import { radtestCommand } from './net/Radtest';
import { radclientCommand } from './net/Radclient';
import { radwhoCommand } from './net/Radwho';
import { radminCommand } from './net/Radmin';
import { radsniffCommand } from './net/Radsniff';
import { freeradiusCommand } from './net/Freeradius';
import { tcpdumpCommand } from './net/Tcpdump';
import { tcpreplayCommand } from './net/Tcpreplay';
import { arpingCommand } from './net/Arping';
import { netplanCommand } from './net/Netplan';
import { resolvectlCommand } from './net/Resolvectl';
import { getentCommand } from './nss/Getent';
import { networkctlCommand } from './net/Networkctl';
import { nmcliCommand } from './net/Nmcli';
import { ifupCommand, ifdownCommand } from './net/Ifupdown';
import { sshdCommand } from './net/Sshd';
import { xxdCommand } from './coreutils/Xxd';
import { TEXT_STREAM_COMMANDS } from './coreutils/TextStream';
import { bcCommand } from './coreutils/Bc';
import { nftCommand } from './net/Nft';
import { firewallCmdCommand } from './net/FirewallCmd';
import { fail2banClientCommand } from './net/Fail2banClient';
import { iptablesCommand } from './net/Iptables';
import { ipsetCommand } from './net/Ipset';
import { ip6tablesCommand } from './net/Ip6tables';
import { adduserCommand, addgroupCommand } from './iam/Adduser';
import { delgroupCommand, deluserCommand } from './iam/Deluser';
import { faillockCommand } from './iam/Faillock';
import { lastlogCommand } from './iam/Lastlog';
import { visudoCommand } from './iam/Visudo';
import { ausearchCommand } from './audit/Ausearch';
import { aureportCommand } from './audit/Aureport';
import { auditctlCommand } from './audit/Auditctl';
import { augenrulesCommand } from './audit/Augenrules';
import { auditdCommand } from './audit/Auditd';
import { autraceCommand } from './audit/Autrace';
import { ausyscallCommand } from './audit/Ausyscall';
import { aulastCommand } from './audit/Aulast';
import { aulastlogCommand } from './audit/Aulastlog';
import { logrotateCommand } from './system/Logrotate';
import { dmesgCommand } from './system/Dmesg';
import { ufwCommand } from './system/Ufw';
import { chownCommand } from './fs/Chown';
import { chgrpCommand } from './fs/Chgrp';
import { chattrCommand, lsattrCommand } from './fs/Chattr';
import { getcapCommand, setcapCommand } from './system/FileCapabilityTools';
import { dpkgStatoverrideCommand } from './system/DpkgStatoverride';
import { truncateCommand } from './fs/Truncate';
import { ddCommand } from './fs/Dd';
import { fallocateCommand } from './fs/Fallocate';
import { syncCommand } from './fs/Sync';
import { mountCommand } from './fs/Mount';
import { umountCommand } from './fs/Umount';
import { mkfsCommand, mkfsExt4Command, mkfsXfsCommand, mkfsBtrfsCommand } from './fs/Mkfs';
import { lvdisplayCommand } from './fs/Lvm';
import { lspciCommand } from './hw/Lspci';
import { lsusbCommand } from './hw/Lsusb';
import { lscpuCommand } from './hw/Lscpu';
import { fdiskCommand } from './hw/Fdisk';
import { hdparmCommand } from './hw/Hdparm';
import { dmidecodeCommand } from './hw/Dmidecode';
import { lshwCommand } from './hw/Lshw';
import { hwinfoCommand } from './hw/Hwinfo';
import { blkidCommand } from './hw/Blkid';
import { partedCommand } from './hw/Parted';
import { lsblkCommand } from './hw/Lsblk';
import { hostnameCommands } from './system/Hostname';
import { archCommand } from './system/Arch';
import { dateCommand } from './system/Date';
import { uptimeCommand } from './system/Uptime';
import { unameCommand } from './system/Uname';
import { hostnamectlCommand } from './system/Hostnamectl';
import { busctlCommand } from './system/Busctl';
import { systemdCglsCommand } from './system/SystemdCgls';
import { systemdDetectVirtCommand } from './system/SystemdDetectVirt';
import { systemdEscapeCommand } from './system/SystemdEscape';
import { systemdNotifyCommand } from './system/SystemdNotify';
import { systemdId128Command } from './system/SystemdId128';
import { systemdPathCommand } from './system/SystemdPath';
import { apparmorParserCommand, aaStatusCommand, apparmorStatusCommand, aaEnabledCommand, aaTeardownCommand, aaRemoveUnknownCommand,
  aaEnforceCommand, aaComplainCommand, aaDisableCommand, aaAuditCommand,
  aaLogprofCommand, aaGenprofCommand, aaAutodepCommand, aaCleanprofCommand, aaUnconfinedCommand } from './security/AppArmorCommands';
import { systemdRunCommand } from './system/SystemdRun';
import { hwclockCommand } from './system/Hwclock';
import { timedatectlCommand } from './system/Timedatectl';
import { localectlCommand } from './system/Localectl';
import { chronycCommand } from './system/Chronyc';
import { ntpqCommand } from './net/Ntpq';
import { nsupdateCommand } from './net/Nsupdate';
import { ipsecCommand } from './net/Ipsec';
import { nprocCommand } from './system/Nproc';
import { anacronCommand } from './system/Anacron';
import { systemdAnalyzeCommand } from './system/SystemdAnalyze';
import { fuserCommand } from './system/Fuser';
import { psCommand } from './system/Ps';
import { aptCacheCommand } from './system/AptCache';
import { aptCommand, aptGetCommand } from './system/Apt';
import { dumpe2fsCommand, e2labelCommand } from './fs/Ext4Tools';
import { tune2fsCommand } from './fs/Tune2fs';
import { e2fsckCommands } from './fs/E2fsck';
import { e2undoCommand } from './fs/E2undo';
import { fsckCommand } from './fs/Fsck';
import { mountpointCommand } from './system/Mountpoint';
import { fstrimCommand } from './fs/Fstrim';
import { systemdTmpfilesCommand } from './system/SystemdTmpfiles';
import { systemdUserSessionsCommand } from './system/SystemdUserSessions';
import { pamAuthUpdateCommand } from './system/PamAuthUpdate';
import { packageDataDownloaderCommand } from './system/PackageDataDownloader';
import { checkNewReleaseCommand, doReleaseUpgradeCommand } from './system/ReleaseUpgrade';
import { aptCheckCommand } from './system/AptCheck';
import { needrestartCommand } from './system/Needrestart';
import { proCommand, uaCommand, ubuntuAdvantageCommand, ubuntuSecurityStatusCommand } from './system/Pro';
import { aptConfigCommand, aptHelperCommand } from './system/AptConfig';
import { aptMarkCommand } from './system/AptMark';
import { dpkgCommand, dpkgQueryCommand } from './system/Dpkg';
import { unattendedUpgradeCommand } from './system/UnattendedUpgrade';
import { newgrpCommand, sgCommand } from './iam/Newgrp';
import { tracepathCommand } from './net/Tracepath';
import { mtrCommand } from './net/MtrReport';
import { conntrackCommand } from './net/Conntrack';
import { lldpcliCommand } from './net/Lldpcli';
import { treeCommand } from './coreutils/Tree';
import { calCommand } from './coreutils/Cal';
import { yesCommand } from './coreutils/Yes';
import { getconfCommand } from './system/Getconf';
import { lsbReleaseCommand } from './system/LsbRelease';
import { swaponCommand, swapoffCommand } from './system/Swapon';
import { mkswapCommand } from './system/Mkswap';
import { lsmodCommand, modinfoCommand } from './system/Lsmod';
import { insmodCommand, kmodCommand, modprobeCommand, rmmodCommand } from './system/Kmod';
import { systemdModulesLoadCommand } from './system/SystemdModulesLoad';
import { systemdSysctlCommand } from './system/SystemdSysctl';
import { pmapCommand } from './system/Pmap';
import { sensorsCommand } from './hw/Sensors';
import { lognameCommand, usersCommand } from './iam/Logname';
import { lidCommand, membersCommand } from './iam/Lid';

export {
  sysctlCommand,
  arpCommand,
  ifconfigCommand,
  pingCommand,
  ping6Command,
  tracerouteCommand,
  traceroute6Command,
  radvdCommand,
  postconfCommand,
  mailCommand,
  mailxCommand,
  ethtoolCommand,
  routeCommand,
  ipCommand,
  digCommand,
  nslookupCommand,
  hostCommand,
  dnsmasqCommand,
  namedCheckconfCommand,
  namedCheckzoneCommand,
  rndcCommand,
  rndcConfgenCommand,
  tsigKeygenCommand,
  ddnsConfgenCommand,
  dhclientCommand,
  readDhcpLeaseFile,
  isDhcpLeasePath,
  nmapCommand,
  npingCommand,
  smbclientCommand,
  xfreerdpCommand,
  hping3Command,
  snmpwalkCommand,
  snmpgetCommand,
  snmpgetnextCommand,
  snmptrapCommand,
  snmptrapdCommand,
  snmpdCommand,
  macchangerCommand,
  wgCommand,
  wgQuickCommand,
  googleAuthenticatorCommand,
  oathtoolCommand,
  aideCommand,
  dotlockfileCommand,
  snmpsetCommand,
  snmpbulkgetCommand,
  snmpbulkwalkCommand,
  snmpstatusCommand,
  snmptableCommand,
  snmpdeltaCommand,
  snmpinformCommand,
  ldapsearchCommand,
  kinitCommand,
  klistCommand,
  kdestroyCommand,
  curlCommand,
  wgetCommand,
  scpCommand,
  sshCopyIdCommand,
  rsyncCommand,
  sshCommand,
  telnetCommand,
  sshpassCommand,
  sshAddCommand,
  sshAgentCommand,
  sftpCommand,
  sftpServerCommand,
  opensslCommand,
  updateCaCertificatesCommand,
  nginxCommand,
  rsyslogdCommand,
  apachectlCommand,
  dhcpdCommand,
  dhcpLeaseListCommand,
  a2ensiteCommand,
  a2dissiteCommand,
  a2enmodCommand,
  a2dismodCommand,
  ssCommand,
  netstatCommand,
  ncCommand,
  tcCommand,
  radtestCommand,
  radclientCommand,
  radwhoCommand,
  radminCommand,
  radsniffCommand,
  freeradiusCommand,
  tcpdumpCommand,
  tcpreplayCommand,
  arpingCommand,
  netplanCommand,
  networkctlCommand,
  resolvectlCommand,
  getentCommand,
  nmcliCommand,
  ifupCommand,
  ifdownCommand,
  sshdCommand,
  xxdCommand,
  nftCommand,
  firewallCmdCommand,
  fail2banClientCommand,
  iptablesCommand,
  ipsetCommand,
  ip6tablesCommand,
  chageCommand,
  gpasswdCommand,
  useraddCommand,
  adduserCommand,
  addgroupCommand,
  usermodCommand,
  userdelCommand,
  deluserCommand,
  delgroupCommand,
  groupaddCommand,
  groupmodCommand,
  groupdelCommand,
  faillockCommand,
  passwdCommand,
  lastlogCommand,
  chfnCommand,
  chshCommand,
  chgpasswdCommand,
  groupmemsCommand,
  newusersCommand,
  pwckCommand,
  grpckCommand,
  pwconvCommand,
  pwunconvCommand,
  grpconvCommand,
  grpunconvCommand,
  vipwCommand,
  vigrCommand,
  cppwCommand,
  cpgrCommand,
  newuidmapCommand,
  newgidmapCommand,
  visudoCommand,
  ausearchCommand,
  aureportCommand,
  auditctlCommand,
  augenrulesCommand,
  auditdCommand,
  autraceCommand,
  ausyscallCommand,
  aulastCommand,
  aulastlogCommand,
  logrotateCommand,
  dmesgCommand,
  ufwCommand,
  chownCommand,
  chgrpCommand,
  chattrCommand,
  lsattrCommand,
  getcapCommand,
  setcapCommand,
  dpkgStatoverrideCommand,
  truncateCommand,
  ddCommand,
  fallocateCommand,
  syncCommand,
  mountCommand,
  umountCommand,
  mkfsCommand,
  mkfsExt4Command,
  mkfsXfsCommand,
  mkfsBtrfsCommand,
  lvdisplayCommand,
  lspciCommand,
  lsusbCommand,
  lscpuCommand,
  fdiskCommand,
  hdparmCommand,
  dmidecodeCommand,
  lshwCommand,
  hwinfoCommand,
  blkidCommand,
  partedCommand,
  lsblkCommand,
  hostnameCommands,
  archCommand,
  dateCommand,
  uptimeCommand,
  unameCommand,
  hostnamectlCommand,
  busctlCommand,
  systemdCglsCommand,
  systemdDetectVirtCommand,
  systemdEscapeCommand,
  systemdNotifyCommand,
  systemdId128Command,
  systemdPathCommand,
  apparmorParserCommand, aaStatusCommand, apparmorStatusCommand, aaEnabledCommand, aaTeardownCommand, aaRemoveUnknownCommand,
  aaEnforceCommand, aaComplainCommand, aaDisableCommand, aaAuditCommand,
  aaLogprofCommand, aaGenprofCommand, aaAutodepCommand, aaCleanprofCommand, aaUnconfinedCommand,
  systemdRunCommand,
  timedatectlCommand,
  hwclockCommand,
  localectlCommand,
  chronycCommand,
  ntpqCommand,
  nsupdateCommand,
  ipsecCommand,
  nprocCommand,
  anacronCommand,
  systemdAnalyzeCommand,
  fuserCommand,
  psCommand,
  aptCacheCommand,
  aptCommand,
  aptGetCommand,
  aptConfigCommand,
  aptHelperCommand,
  aptCheckCommand,
  needrestartCommand,
  proCommand,
  uaCommand,
  ubuntuAdvantageCommand,
  ubuntuSecurityStatusCommand,
  packageDataDownloaderCommand,
  checkNewReleaseCommand,
  doReleaseUpgradeCommand,
  pamAuthUpdateCommand,
  systemdUserSessionsCommand,
  systemdTmpfilesCommand,
  fstrimCommand,
  dumpe2fsCommand,
  tune2fsCommand,
  e2labelCommand,
  e2undoCommand,
  fsckCommand,
  mountpointCommand,
  dpkgCommand,
  aptMarkCommand,
  dpkgQueryCommand,
  unattendedUpgradeCommand,
  newgrpCommand,
  sgCommand,
  tracepathCommand,
  mtrCommand,
  conntrackCommand,
  lldpcliCommand,
  treeCommand,
  calCommand,
  yesCommand,
  getconfCommand,
  lsbReleaseCommand,
  swaponCommand,
  swapoffCommand,
  mkswapCommand,
  lsmodCommand,
  modprobeCommand,
  rmmodCommand,
  insmodCommand,
  kmodCommand,
  systemdModulesLoadCommand,
  systemdSysctlCommand,
  modinfoCommand,
  pmapCommand,
  sensorsCommand,
  lognameCommand,
  usersCommand,
  lidCommand,
  membersCommand,
  TEXT_STREAM_COMMANDS,
  bcCommand,
};

/**
 * Core commands registered on every `LinuxMachine`.
 *
 * Populated progressively during Phase 2 as commands are extracted
 * from `LinuxPC` into their own files (see `linux_gap.md` §9).
 */
export const CORE_LINUX_COMMANDS: readonly LinuxCommand[] = [
  sysctlCommand,
  arpCommand,
  ifconfigCommand,
  pingCommand,
  ping6Command,
  tracerouteCommand,
  traceroute6Command,
  radvdCommand,
  postconfCommand,
  mailCommand,
  mailxCommand,
  ethtoolCommand,
  routeCommand,
  ipCommand,
  digCommand,
  nslookupCommand,
  hostCommand,
  dnsmasqCommand,
  namedCheckconfCommand,
  namedCheckzoneCommand,
  rndcCommand,
  rndcConfgenCommand,
  tsigKeygenCommand,
  ddnsConfgenCommand,
  dhclientCommand,
  nmapCommand,
  npingCommand,
  smbclientCommand,
  xfreerdpCommand,
  hping3Command,
  snmpwalkCommand,
  snmpgetCommand,
  snmpgetnextCommand,
  snmptrapCommand,
  snmptrapdCommand,
  snmpdCommand,
  macchangerCommand,
  wgCommand,
  wgQuickCommand,
  googleAuthenticatorCommand,
  oathtoolCommand,
  aideCommand,
  dotlockfileCommand,
  snmpsetCommand,
  snmpbulkgetCommand,
  snmpbulkwalkCommand,
  snmpstatusCommand,
  snmptableCommand,
  snmpdeltaCommand,
  snmpinformCommand,
  ldapsearchCommand,
  kinitCommand,
  klistCommand,
  kdestroyCommand,
  curlCommand,
  wgetCommand,
  scpCommand,
  sshCopyIdCommand,
  rsyncCommand,
  sshCommand,
  telnetCommand,
  sshpassCommand,
  sshAddCommand,
  sshAgentCommand,
  sftpCommand,
  sftpServerCommand,
  opensslCommand,
  updateCaCertificatesCommand,
  nginxCommand,
  rsyslogdCommand,
  apachectlCommand,
  dhcpdCommand,
  dhcpLeaseListCommand,
  a2ensiteCommand,
  a2dissiteCommand,
  a2enmodCommand,
  a2dismodCommand,
  ssCommand,
  netstatCommand,
  ncCommand,
  tcCommand,
  radtestCommand,
  radclientCommand,
  radwhoCommand,
  radminCommand,
  radsniffCommand,
  freeradiusCommand,
  tcpdumpCommand,
  tcpreplayCommand,
  arpingCommand,
  netplanCommand,
  networkctlCommand,
  resolvectlCommand,
  getentCommand,
  nmcliCommand,
  ifupCommand,
  ifdownCommand,
  sshdCommand,
  xxdCommand,
  nftCommand,
  firewallCmdCommand,
  fail2banClientCommand,
  iptablesCommand,
  ipsetCommand,
  ip6tablesCommand,
  chageCommand,
  gpasswdCommand,
  useraddCommand,
  adduserCommand,
  addgroupCommand,
  usermodCommand,
  userdelCommand,
  deluserCommand,
  delgroupCommand,
  groupaddCommand,
  groupmodCommand,
  groupdelCommand,
  faillockCommand,
  passwdCommand,
  lastlogCommand,
  chfnCommand,
  chshCommand,
  chgpasswdCommand,
  groupmemsCommand,
  newusersCommand,
  pwckCommand,
  grpckCommand,
  pwconvCommand,
  pwunconvCommand,
  grpconvCommand,
  grpunconvCommand,
  vipwCommand,
  vigrCommand,
  cppwCommand,
  cpgrCommand,
  newuidmapCommand,
  newgidmapCommand,
  visudoCommand,
  ausearchCommand,
  aureportCommand,
  auditctlCommand,
  augenrulesCommand,
  auditdCommand,
  autraceCommand,
  ausyscallCommand,
  aulastCommand,
  aulastlogCommand,
  logrotateCommand,
  dmesgCommand,
  ufwCommand,
  chownCommand,
  chgrpCommand,
  chattrCommand,
  lsattrCommand,
  getcapCommand,
  setcapCommand,
  dpkgStatoverrideCommand,
  truncateCommand,
  ddCommand,
  fallocateCommand,
  syncCommand,
  mountCommand,
  umountCommand,
  mkfsCommand,
  mkfsExt4Command,
  mkfsXfsCommand,
  mkfsBtrfsCommand,
  lvdisplayCommand,
  lspciCommand,
  lsusbCommand,
  lscpuCommand,
  fdiskCommand,
  hdparmCommand,
  dmidecodeCommand,
  lshwCommand,
  hwinfoCommand,
  blkidCommand,
  partedCommand,
  lsblkCommand,
  ...hostnameCommands,
  archCommand,
  dateCommand,
  uptimeCommand,
  unameCommand,
  hostnamectlCommand,
  busctlCommand,
  systemdCglsCommand,
  systemdDetectVirtCommand,
  systemdEscapeCommand,
  systemdNotifyCommand,
  systemdId128Command,
  systemdPathCommand,
  apparmorParserCommand, aaStatusCommand, apparmorStatusCommand, aaEnabledCommand, aaTeardownCommand, aaRemoveUnknownCommand,
  aaEnforceCommand, aaComplainCommand, aaDisableCommand, aaAuditCommand,
  aaLogprofCommand, aaGenprofCommand, aaAutodepCommand, aaCleanprofCommand, aaUnconfinedCommand,
  systemdRunCommand,
  timedatectlCommand,
  hwclockCommand,
  localectlCommand,
  chronycCommand,
  ntpqCommand,
  nsupdateCommand,
  ipsecCommand,
  nprocCommand,
  anacronCommand,
  systemdAnalyzeCommand,
  fuserCommand,
  psCommand,
  aptCacheCommand,
  aptCommand,
  aptGetCommand,
  aptConfigCommand,
  aptHelperCommand,
  aptCheckCommand,
  needrestartCommand,
  proCommand,
  uaCommand,
  ubuntuAdvantageCommand,
  ubuntuSecurityStatusCommand,
  packageDataDownloaderCommand,
  checkNewReleaseCommand,
  doReleaseUpgradeCommand,
  pamAuthUpdateCommand,
  systemdUserSessionsCommand,
  systemdTmpfilesCommand,
  fstrimCommand,
  dumpe2fsCommand,
  tune2fsCommand,
  e2labelCommand,
  ...e2fsckCommands,
  e2undoCommand,
  fsckCommand,
  mountpointCommand,
  dpkgCommand,
  aptMarkCommand,
  dpkgQueryCommand,
  unattendedUpgradeCommand,
  newgrpCommand,
  sgCommand,
  tracepathCommand,
  mtrCommand,
  conntrackCommand,
  lldpcliCommand,
  treeCommand,
  calCommand,
  yesCommand,
  getconfCommand,
  lsbReleaseCommand,
  swaponCommand,
  swapoffCommand,
  mkswapCommand,
  lsmodCommand,
  modprobeCommand,
  rmmodCommand,
  insmodCommand,
  kmodCommand,
  systemdModulesLoadCommand,
  systemdSysctlCommand,
  modinfoCommand,
  pmapCommand,
  sensorsCommand,
  lognameCommand,
  usersCommand,
  lidCommand,
  membersCommand,
  ...TEXT_STREAM_COMMANDS,
  bcCommand,
];

import { runXtablesRestore, runXtablesSave, type XtablesFilePort } from './iptables/XtablesSaveRestore';
import { endedLine } from '@/network/core/EndedLine';
import { runPrintf } from './coreutils/PrintfCommand';
import { grantedToAnyone, policyQuestion, retainedAuthorization } from './polkit/PolkitPolicies';
import { authorizedCommand, managerCallsOf, withRefusals, type ManagerCall } from './systemd/ManagerCalls';
import { POLKIT_ADMIN_GROUPS, POLKIT_AGENT_TAG, POLKIT_PAM_SERVICE, type PolkitDecision, type PolkitIdentity } from './polkit/Polkit';
import type { PolkitChallenge } from './interaction/PolkitInteraction';
import { EXIT_EXEC } from './systemd/ExitStatus';
import { UnitPrograms, type ClientStreams } from './systemd/UnitPrograms';
import { sessionScopeOf } from './logind/SessionScope';
import { SystemBus } from './systemd/SystemBus';
import { UnitProcesses, type LoadedProgram, type ProcessAccount, type ProcessContext, type ProcessLaunch, type UnitProcessMachine } from './systemd/UnitProcesses';
import type { UnitTimers } from './systemd/ServiceRuns';
import { finishedProgram, loneCommand, typedShell, type NetworkAnswer } from './process/SteppedProcess';
import { ShellSignals } from '@/bash/runtime/ShellSignals';
import type { NetUtilityRun } from '@/terminal/commands/ListenerControlUtility';
import { aclAccountNames, type AclCommandHost } from './acl/AclHost';
import type { ClientProcess, ClientProgram } from '@/network/equipment/HostCapabilities';
import { runGetfacl } from './acl/GetfaclCommand';
import { runSetfacl } from './acl/SetfaclCommand';
import { settleOrderedDeliveries } from '@/network/hardware/FrameLineage';
import { isShellBuiltinName } from '@/bash/runtime/Builtins';
/**
 * Linux command executor - orchestrates parsing and dispatching to command modules.
 */

import { binariesAbsentFromImage } from './packages/PackageDatabase';
import { SETUID_ROOT_PROGRAMS } from './packages/SetuidPrograms';
import { captureShippedFiles } from './packages/ShippedFiles';
import type { ShippedFile } from './packages/PackageInfo';
import type { PromptFacts } from '@/bash/runtime/PromptString';
import { internalGetopt } from '@/bash/runtime/InternalGetopt';
import { imageOfExec } from '@/bash/interpreter/ExecInPlace';
import { CommandHistory } from '@/bash/history/CommandHistory';
import { runFixCommand, type HistoryBuiltinHost } from '@/bash/history/HistoryBuiltins';
import { expandTypedCommand, historyEntryOf, type TypedLine } from '@/bash/history/TypedCommand';
import { defaultShellOptionNames } from '@/bash/runtime/ShellOptions';
import { UBUNTU_SYSTEM_BASHRC } from './iam/fs/UbuntuAccountFiles';
import { sudoEnvironment } from './iam/SudoEnvironment';
import { userFileView, withOverrides } from './UserFileView';
import { parseSuCommandLine, type SuProgram, type SuRequest } from './iam/SuCommandLine';
import { SudoTickets } from './iam/SudoTickets';
import { addressRegions, renderMaps, LIBC_PATH } from './process/AddressSpace';
import type { Fail2banAgent } from '@/network/protocols/ssh/security/Fail2banAgent';
import { RMAN_RELEASE_LINE } from '@/database/oracle/commands/OracleRelease';
import { asksForVersion, SQLPLUS_VERSION_BANNER } from '@/database/oracle/commands/SqlPlusUsage';
import type { SqlPlusRun } from '@/terminal/commands/sqlPlusInvocation';
import type { ClientFiles } from '@/database/oracle/commands/ClientFiles';
import { runOrapwd } from '@/database/oracle/passwordfile/Orapwd';
import { runOrapki } from '../../oracle-net/orapki';
import { runMkstore } from '../../oracle-net/mkstore';
import type { WalletHost } from '../../oracle-net/WalletTool';
import { simulationNowMs } from '../../core/SystemClock';
import { superuserAdmittedAsOsdba } from './OracleOsAuthentication';
import { lookupFailureFor, nssAddress, resolveHostnameFor } from '../NameResolution';
import { mountUsageRefusal, umountBadUsage } from './commands/system/MountOptions';
import { runFindmnt, type FindmntHost, type MountRow } from './commands/system/Findmnt';
import { runUfw } from './commands/system/Ufw';
import { CONFSTR_CS_PATH } from './commands/system/Getconf';
import { bootIdFor, dashedUuid, randomUuidBits } from '../host/hardware/HardwareIdentity';
import { simulatedDigest } from '@/network/dns/dnssec/Digest';
import { asStderrResult, gnuOptionSet, refuseUnknownGnuOption } from './GnuOptionGuard';
import { TimeZone } from '@/network/core/time/TimeZone';
import { utcMsForLocal } from '@/network/core/time/TimeZoneRegistry';
import { decalageA } from './time/TimezoneDatabase';
import type { InteractiveHandoff } from './InteractiveHandoff';
import { simulationDate } from '@/network/core/SystemClock';
import { runAusearch } from './audit/tools/AusearchTool';
import { runAureport } from './audit/tools/AureportTool';
import { runAusyscall } from './audit/tools/AusyscallTool';
import { runAulast } from './audit/tools/AulastTool';
import { runAulastlog } from './audit/tools/AulastlogTool';
import { auditLoginHost, auditToolHost } from './audit/tools/LinuxAuditToolHost';

import { LAST_CONSOLE, VirtualFileSystem, type INode } from './VirtualFileSystem';
import { firstConfiguredIp } from '@/network/protocols/ssh/sessionLiveness';
import type { ITerminalIO } from '@/network/protocols/ssh/session/TerminalSshInteractionHandler';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { bytesToBase64, bytesToHex } from '@/crypto/encoding';
import { sshUnreachableReason, relayScriptedShell } from '@/terminal/ssh/wireSshLogin';
import type { TcpWireOutcome } from '../../tcp/types';
import { LinuxUserManager, type ShadowToolCaller, type ShadowToolEnvironment } from './LinuxUserManager';
import { loadSudoPolicy, SudoDefaults, SUDOERS_PATH, type SudoActor, type SudoPolicyLoadResult, type SudoTarget } from './iam/SudoPolicyEngine';
import type { CommandSpec } from './iam/SudoersGrammar';
import { checkDefaults } from './iam/SudoersChecks';
import { sudoLbufLines } from './iam/SudoLbuf';

export interface SudoAuthorization {
  allowed: boolean;
  nopasswd: boolean;
  reason: 'ok' | 'not-in-sudoers' | 'not-on-host' | 'command-not-allowed' | 'unknown-target-user'
    /** `/etc/sudoers` itself is gone — a different failure from being
     *  absent FROM it, and real sudo words it differently. */
    | 'sudoers-missing';
  invokingUser: string;
  runasUser: string;
  hostname: string;
  /** `Defaults logfile=PATH`, if configured — written to in addition to
   *  /var/log/auth.log, never instead of it. */
  logfile?: string;
  spec?: CommandSpec;
}

interface SudoRequest {
  readonly service?: string;
  readonly asksNobody?: boolean;
  readonly prompt?: string | null;
}
import type { UserEntry } from './iam/LinuxUserAccount';
import { AgentProcessTable } from '../../protocols/ssh/agent/AgentProcessTable';
import { LocalAgentPort, type AgentPort } from '../../protocols/ssh/agent/AgentService';
import { keygenAgentOf } from '../../protocols/ssh/keygen/KeygenAgentPort';
import { parseCrontab, validateCrontabContent } from './cron/CrontabParser';
import { cronAllowed, cronDenialMessage } from './cron/CronPermissions';
import { CronEngine, type CronRunContext, type CronSession } from './cron/CronEngine';
import { environmentEntries } from './pam/PamEnvironmentList';
import { createTemporaryFile, fillTemplate } from './TemporaryFile';
import { SystemCron } from './cron/SystemCron';
import { deliverLocalMessage } from '@/network/smtp/localDelivery';
import { runSendmail, type MailSubmissionService } from './mail/Sendmail';
import { parseMailArgs, sendMail, parseMailbox, formatMailboxSummary, type MailCommandDeps } from './commands/net/mail/MailCommand';
import { LinuxIptablesManager } from './LinuxIptablesManager';
import { IpsetManager } from './ipset/IpsetManager';
import { LinuxFirewallManager } from './LinuxFirewallManager';
import { LinuxLogManager, fmtSyslogTimestamp } from './LinuxLogManager';
import { LinuxPam } from './pam/LinuxPam';
import { PamServiceSession } from './pam/PamServiceSession';
import type { PamDialogue } from './pam/PamDialogue';
import { runChpasswd, type ChpasswdHost } from './iam/Chpasswd';
import { runFaillock } from './pam/FaillockTool';
import { confinedMountTable, coversOf, type UnitConfinement } from './systemd/UnitConfinement';
import { SUDO_LOGIN_SERVICE, SudoPamSessions, type SudoEntry } from './pam/SudoPamSessions';
import type { SuFrame } from '@/shell/ShellContext';
import { ShellMemory, spokenShellName } from '@/bash/runtime/ShellMemory';
import { PamReturn, pamStrError } from './pam/PamReturnCode';
import { KeyringTable } from './kernel/KeyringTable';
import { LinuxNetworkConfigManager } from './LinuxNetworkConfigManager';
import { type ShellContext, cmdTouch, cmdLs, cmdEcho, cmdInstall, installOperands, runPwd, expandGlob } from './LinuxFileCommands';
import { cmdGrep, cmdSed } from './LinuxTextCommands';
import { headIsServed, runHead } from './coreutils/HeadCommand';
import { runWc } from './coreutils/WcCommand';
import { runCut } from './coreutils/CutCommand';
import { runTr } from './coreutils/TrCommand';
import { runUniq } from './coreutils/UniqCommand';
import { runChmod } from './coreutils/ChmodCommand';
import { runRm, type RmRun } from './coreutils/RmCommand';
import { runBasename, runDirname } from './coreutils/PathNameCommands';
import { runSeq } from './coreutils/SeqCommand';
import { runCat } from './coreutils/CatCommand';
import { runOd } from './coreutils/OdCommand';
import { runRev } from './coreutils/RevCommand';
import { runUpdateRcd } from './service/UpdateRcd';
import { underTypedName } from './system/InvokedName';
import { SCREEN_PROGRAMS, nameOnNftBackend, optionsImpliedByName } from './alternatives/ProgramNames';
import { installImageAlternatives, manualsBehindLinks } from './alternatives/ImageAlternatives';
import { runUpdateAlternatives, updateAlternativesOnTerminal } from './alternatives/UpdateAlternativesCommand';
import { runGetopt } from './coreutils/GetoptCommand';
import { blockDeviceNumber } from './fs/DeviceNumbers';
import { deviceCarryingTag } from './commands/hw/Blkid';
import { runStartStopDaemon } from './process/startStopDaemon/StartStopDaemon';
import { runChecksum } from './coreutils/CksumCommand';
import { runLink, runUnlink } from './coreutils/LinkCommands';
import { runFactor } from './coreutils/FactorCommand';
import { runTsort } from './coreutils/TsortCommand';
import { runSync } from './coreutils/SyncCommand';
import { cmdGzip } from './coreutils/GzipCommand';
import { cmdZgrep, type ZgrepVariant } from './coreutils/ZgrepCommand';
import { cmdTar, tarWritesBytes } from './coreutils/TarCommand';
import { runLsof, type LsofRow } from './process/LsofCommand';
import { planEnv, runPrintenv } from './coreutils/EnvCommand';
import { runId } from './coreutils/IdCommand';
import { runPtx } from './coreutils/PtxCommand';
import { runStrings } from './coreutils/StringsCommand';
import { runDircolors } from './coreutils/DircolorsCommand';
import { runShred } from './coreutils/ShredCommand';
import { runNumfmt } from './coreutils/NumfmtCommand';
import { runCsplit } from './coreutils/CsplitCommand';
import { generatorFromMath, runShuf } from './coreutils/ShufCommand';
import { planStdbuf } from './coreutils/StdbufCommand';
import { runHostid, runPathchk } from './coreutils/PathchkCommand';
import { runTee } from './coreutils/TeeCommand';
import type { SplitHost } from './coreutils/SplitCommand';
import { runMkfifo } from './coreutils/MkfifoCommand';
import { runReadlink, runRealpath } from './coreutils/RealpathCommands';
import { useLocaleQuotes } from './coreutils/CoreutilsKit';
import { isUtf8Locale, localeCategory } from './locale/LocaleEnvironment';
import { parseShebangLine } from './process/Execve';
import { runCp, cpOperands } from './coreutils/CpCommand';
import { runMv, mvOperands } from './coreutils/MvCommand';
import { runLn } from './coreutils/LnCommand';
import { runMkdir, mkdirOperands } from './coreutils/MkdirCommand';
import { runMknod } from './coreutils/MknodCommand';
import { runRmdir } from './coreutils/RmdirCommand';
import { runSort } from './coreutils/SortCommand';
import { COREUTILS_DOCS } from './coreutils/CoreutilsDocs';
import { asDispatch, docsResult, quoteLocale, quoteShell } from './coreutils/CoreutilsKit';
import { ShutdownScheduler, type PowerAction, type PowerChange } from './power/ShutdownScheduler';
import { ENVIRONMENT_NAME } from './systemd/ManagerEnvironment';
import { parseSystemctlPowerVerb, runHalt, runShutdown, runSystemctlPower, type PowerCommandHost } from './power/PowerCommands';
import { BootImage, REBOOT_PARAMETER_PATH, shutdownTargetLines, USERSPACE_READY_MS, type PowerSupply } from './power/BootImage';
import { PathClock } from '../../core/time/PathClock';
import { zoneNamedByEnvironment } from './time/TimezoneDatabase';
import { KTHREADD_PID, isKernelThread } from './LinuxProcessManager';
import { formatTimestamp, systemdClock } from './systemd/SystemdTime';
import { strerror, type Errno } from '@/network/core/Errno';
import { coreutilsIO } from './coreutils/CoreutilsFiles';
import { runFile, scriptDescription, type FileDescribeOptions, type FileHost } from './coreutils/FileCommand';
import { cmdFind, cmdLocate, cmdCommand, cmdUpdatedb } from './LinuxSearchCommands';
import {
  SHELL_CATALOG, CommandResolver, runWhereis,
  type ShellIntrospection, type FileLocation,
} from './resolve';
import { runChown, runChgrp } from './coreutils/ChownCommands';
import { runStat } from './coreutils/StatCommand';
import { runUmask } from './umask/Umask';
import {
  runTest, runExpr, runSleep, parseDuration, runWatch,
  runTail,
  cmdZip, cmdUnzip, describeArchiveContent,
  type TestFs, type TestEnv, type TailFs, type TailSink, type TailFollowHandle, type TailRunResult,
  type ArchiveCtx,
} from './coreutils';
import { archiveAccessOf } from './coreutils/ArchiveAccess';
import { systemdColorsEnabled, systemdPalette, type SystemdPalette } from './systemd/SystemdColors';
import { cmdDiff } from './coreutils/DiffCommand';
import { md5Hex } from '@/crypto/hash';
import { gawkReadsStandardInput, runGawk } from './awk/gawk/GawkCommand';
import { gawkHost } from './awk/GawkHostAdapter';
import type { GawkHost } from './awk/gawk/GawkStreams';
import { formatStatTime } from './time/FileTimes';
import { runXargs } from './coreutils/Xargs';
import { cmdWhoami, cmdGroups, cmdWho, cmdW } from './LinuxUserCommands';
import {
  CommandPrivilegePolicy,
  evaluatePrivilegeRequirement,
  type PrivilegeActor,
  type PrivilegeRequirement,
} from './iam/policy/CommandPrivilegePolicy';
import { createDefaultCommandPrivileges } from './iam/policy/defaultCommandPrivileges';
import { holdsCapability, type LinuxCapability } from './iam/capabilities/LinuxCapabilities';
import type { PortBindingPolicy } from '../../core/ports/PortBindingPolicy';
import { parseAdduserArgs, type AdduserRequest } from './iam/adduserOptions';
import { adduserDirectoryMode, adduserRanges, adduserSystemRanges } from './iam/fs/AdduserConf';
import { IAM_PATHS } from './iam/fs/IamPaths';
import { BASE_GROUP_MASTER } from './iam/fs/UbuntuAccountFiles';
import { SERVER_IMAGE_GROUP } from './iam/fs/SystemAccounts';
import { AT_JOB_DIRECTORY } from './at/AtSpool';
import { CRONTAB_GROUP, CRONTAB_HEADER_LINES, CRONTAB_RCSID, CRONTABS_DIRECTORY } from './cron/CronSpool';
import { formatCtime } from './time/ctime';
import { copyTree } from './shadow/AccountTrees';
import { runDeluser, type DeluserProgram } from './shadow/Deluser';
import { runWall, type WallHost } from './terminal/Wall';
import { runExpiry, type ShadowAgeRecord } from './iam/ShadowAge';
import { runUnixChkpwd } from './pam/UnixChkpwd';
import { capabilitiesFromText, permitsCapability, stateToFileCapabilities } from './security/FileCapabilities';
import { isExpired } from './iam/ShadowAge';
import type { PamVerdict, ShadowToolResult, ToolInput } from './shadow/AccountSession';
import type { PasswordDialogueRequest } from './shadow/Passwd';
import { openGroupShell, type GroupShellProgram } from './shadow/GroupShell';
import { authenticateLogin, loginVariables, loginWords, parseLogin, placeOf, reportPamFailure, type LoginHost, type LoginRequest } from './shadow/Login';
import { isShadowTool, SHADOW_TOOLS, type ShadowToolName } from './shadow/ShadowTools';
import { closeVipw, openVipw, type VipwEdit, type VipwOpening, type VipwProgram } from './shadow/Vipw';
import { IamPolicyFilesProjection } from './iam/fs/IamPolicyFilesProjection';
import { HardwareProfile } from '../host/hardware';
import { HostLifecycle } from '../host/lifecycle';
import { defaultHostClockPort, type HostClockPort } from '../../core/time/HostClockPort';
import { KernelModuleTable } from './kernel/KernelModuleTable';
import { SystemIdentity } from '../host/identity';
import { ForegroundInterrupt } from './ForegroundInterrupt';
import { opensslIgnoresStandardInput } from '@/network/crypto/openssl/OpenSslStandardInput';
import { mentionsNetworkPath, type ShellNetwork } from '@/bash/runtime/ShellConnection';
import { splitAtHistoryNumber } from '@/bash/runtime/BuiltinOptions';
import { ANYTHING, EVERYTHING, type InputNeeds } from '@/bash/runtime/InputNeeds';
import type { TestFacts, BackgroundOutputs, ExternalCommandResult, ExternalRequest, PresentedShell, ShellJobs } from '@/bash/interpreter/BashInterpreter';
import { execveScript, openScript, runScript, runScriptAsync, runScriptContent, runScriptContentAsync, scriptPreflight, type ScriptResult } from '@/bash/runtime/ScriptRunner';
import { parentShellOptions, seedWithShellOnly, shellOnlyNames } from '@/bash/runtime/Environment';
import { shownOnTerminal, withTrailingNewline, type WrittenChunk } from '@/bash/runtime/OutputLog';
import type { BackgroundOutput, TimedOutput } from './jobs/BackgroundOutput';
import { DEBUGGER_START_FILE, DEFAULT_PRIMARY_PROMPT, invocationVariables, isPosixInvocation, parseShellInvocation, shellStartupVariables, stringDumpOf, type ShellInvocation, type ShellProgram, type ShellStartup } from '@/bash/runtime/ShellInvocation';
import { loginDefsEnvironment, loginDefsValue } from './iam/fs/LoginDefs';
import { dumpTranslatableStrings, type StringDump } from '@/bash/parser/TranslatableStrings';
import { functionDefinition } from '@/bash/interpreter/Unparse';
import type { BashInterpreter } from '@/bash/interpreter/BashInterpreter';
import { RedirectWriteError } from '@/bash/interpreter/RedirectWriteError';
import { fullUnitName } from './systemd/DependencyGraph';
import { closeUnitEdit, isFullScreenEditor, openUnitEdit, parseUnitEditArguments, unitEditorWords, type UnitEditHost, type UnitEditRequest } from './systemd/UnitEdit';
import { ExitSignal, InterruptSignal, DaemonParkSignal } from '@/bash/errors/BashError';
import type { AliasTable } from '@/bash/runtime/AliasTable';
import { type IpNetworkContext, netnsExecRequest } from './LinuxIpCommand';
import { cmdDf, runDu, cmdFree, tmpfsCapacityKb } from './LinuxSystemCommands';
import { cmdVmstat } from './system/Vmstat';
import { cmdMpstat } from './system/Mpstat';
import { MACHINE_ID_PATH, parsePlainId128File } from './system/Id128';
import { cmdIostat } from './system/Iostat';
import { cmdPidstat } from './system/Pidstat';
import { parseDstatArgs, DSTAT_USAGE, DSTAT_VERSION, DSTAT_LISTING } from './system/Dstat';
import { MountTable, MountEntry } from './MountTable';
import { runLogrotate } from './logrotate/Logrotate';
import { VfsLogrotateSystem } from './logrotate/VfsLogrotateSystem';
import { gunzipText, gzipText } from './coreutils/ArchiveCommands';
import { remembering } from '@/network/core/Remembered';
import type { LinuxNfsService } from './nfs/LinuxNfsService';
import { MOUNTD_PORT } from './nfs/LinuxNfsService';
import type { NfsMountedFileSystem } from '@/network/nfs/NfsMountedFileSystem';
import { NfsClient, TcpRpcTransport } from '@/network/nfs/NfsClient';
import { MOUNT_PROGRAM, MOUNT_V3, MountStatus } from '@/network/nfs/wire/NfsConstants';
import { MOUNT_STATUS_REASON } from './nfs/LinuxNfsService';
import {
  renderExportList, renderExportsSource, renderShowmountDirectories,
  renderShowmountExports, renderShowmountHosts, renderShowmountMounts,
} from './nfs/NfsCommands';
import { FSTAB_PATH, renderFstab } from './fs/FstabFile';
import { mountIsNetwork } from './fs/NetworkMount';
import { unitNameFromPath } from './systemd/UnitName';
import { expandUnitPatterns, runExpandedCommand, withStartWarning, type UnitCommand } from './systemd/systemctl/UnitPatterns';
import { installedVersionIn } from './packages/PackageState';
import { systemdVersionText } from './systemd/SystemdVersion';
import { planSystemdCat, streamPreamble, systemdCatHelp, SYSTEMD_CAT_VALUED_OPTIONS, type JournalStreamRequest, type SystemdCatPlan } from './commands/system/SystemdCat';
import { ToolFailure } from './commands/system/SystemdTool';
import { SysfsTree } from './Sysfs';
import { renderNetstatInterfaces } from './LinuxNetCommands';
import { PacketCaptureLog } from './network/PacketCaptureLog';
import type { SocketTable } from '../../core/SocketTable';
import { LinuxAuditLog } from './audit/LinuxAuditLog';
import { AuditTrailProjection } from './audit/AuditTrailProjection';
import type { PamAuditEvent } from './pam/PamHandle';
import type { PamAuditOrigin } from './pam/LinuxPam';
import { RealTimeClock } from './hwclock/RealTimeClock';
import { ADJTIME_PATH, rtcRunsOnLocalTime } from './hwclock/Adjtime';
import { AUDIT_UNSET, acctMessageFields, operationBody, userCommandBody, userMessageFields, type AcctMessage, type AuditSender } from './audit/AuditUserMessage';
import { pamAuditRecord } from './audit/PamAuditRecord';
import { FileSystemAuditProjection } from './audit/FileSystemAuditProjection';
import { LinuxAuditDaemon } from './audit/LinuxAuditDaemon';
import type { FileAccessedPayload, SyscallInvokedPayload, FileAccessPerm } from './events';
import { runAuditctl } from './audit/tools/AuditctlTool';
import { PROGRAM_TRACES } from './audit/trace/ProgramTraces.generated';
import { replayProgram } from './audit/ProgramTraceReplay';
import { runAuditdCommand } from './audit/tools/AuditdCommandTool';
import { runAutrace, type AutraceHost } from './audit/tools/AutraceTool';
import { runAugenrules } from './audit/tools/AugenrulesTool';
import { auditctlHost, augenrulesHost } from './audit/tools/LinuxAuditctlHost';
import { LinuxAuditRules } from './audit/LinuxAuditRules';
import { AUDITD_CONF_PATH, loadAuditdConfig, type AuditPriority } from './audit/daemon/AuditdConfig';
import { vfsAuditdConfigFs } from './audit/daemon/VfsAuditdConfigFs';
import { Interpreter } from './audit/tools/AuditInterpret';
import { hostClock } from './audit/tools/AuditHostClock';
import {
  binaryStubContent, STANDARD_BIN_PATHS, resolveExePath, checkCommandDependencies, canonicalBinPath, shippedCommandAt,
} from './service/CriticalFiles';
import { PortsFilesystem } from './ports/PortsFilesystem';
import { STANDALONE_KERNEL_IP_FACTS, type KernelIpFacts, type KernelIpFactsSource } from './LinuxIpv4Settings';
import {
  kernelSocketRows, socketIdsOwnedBy, type KernelSocketRow, type ProcessDirectory,
} from './network/KernelSocketRows';
import { destroyKernelSocket, type SocketDestroyOutcome } from './network/KernelSocketDestroy';
import { SocketCookies } from './network/SocketCookies';
import { newProtocolCounters, type ProtocolCounters } from '@/network/layers/internet/ProtocolCounters';
import type { KernelBootFacts } from './boot/KernelBootLog';
import { ServicePortProjection } from './ports/ServicePortProjection';
import type { ServiceSocketServer } from './ports/ServiceSocketServer';
import type { NginxControl } from './http/nginx/LinuxNginxService';
import type { ApacheControl } from './http/apache/LinuxApacheService';
import { LinuxServiceJournalProjection } from './LinuxServiceJournalProjection';
import { AT_PROMPT, runAt, runBatch, typeAtJob, type AtHost, type AtResult } from './at/AtCommand';
import { AtDaemon, signalAtDaemon } from './at/AtDaemon';
import { atPermission } from './at/AtPermissions';
import { AtSpool } from './at/AtSpool';
import { PortActivityLogProjection, type LinuxLinkState } from './ports/PortActivityLogProjection';
import { LinuxProcessManager, kernelComm, type ProcessInfo, type Signal, SIGNAL_NUMBERS, INIT_PID } from './LinuxProcessManager';
import { isVendorDaemon, LinuxServiceManager, type OperationResult } from './LinuxServiceManager';
import { jobFailedMessage } from './systemd/DependencyGraph';
import { managerConditionHost } from './systemd/conditions/LinuxConditionHost';
import { runPstree } from './PstreeCommand';
import { whenReady, type Eventual } from '@/events/Eventual';
import { ManualDatabase, type CommandManual } from './manual/ManualDatabase';
import { renderManual } from './manual/ManualRenderer';
import { findPackage } from './packages/PackageDatabase';
import { manualBodyFromHelp } from './manual/HelpToManual';
import { MANUAL_PATH, runManual, runManualSearch, runMandb, type ManualEnvironment } from './manual/ManualCommands';
import { EXT_FILESYSTEMS, mountAtBoot } from './ext4/Ext4Volumes';
import { inspectedProcess } from './service/InspectedProcesses';
import { C_LIBRARY, ProgramConfinement, type ConfinementHost, type EnteredProgram } from './apparmor/ProgramConfinement';
import { runApparmorParser, type ApparmorParserHost } from './apparmor/ApparmorParserTool';
import { POLICY_DIRECTORY, ignoredPolicyFile, type PolicyFilesystem } from './apparmor/PolicyStore';
import type { AaStatusHost } from './apparmor/AaStatus';
import { socketRefusal } from './apparmor/ProgramSockets';
import { aaExecFailure, narrated, planAaExec } from './apparmor/AaExec';
import { answeredFrom } from './apparmor/utils/PromptDialog';
import { learningSession, type LearningTool, type LearningToolHost } from './apparmor/utils/LearningTools';
import { runProfileModeTool, type ProfileModeHost, type ProfileModeVerb } from './apparmor/ProfileModeTool';
import { serviceInvocation, serviceStatusAll, type ServiceWrapperHost } from './service/ServiceWrapper';
import { RcLinks, defaultLevels, initScriptPath } from './service/RcLinks';
import { isSynchronizedVerb, synchronizeSysvScripts } from './systemd/SysvCompat';
import { operandsAfterVerb, verbFirst, writesOnStandardError } from './systemd/SystemctlArguments';
import { cmdTop, runTop, cmdKill, cmdPidof, cmdPgrep, cmdPkill, cmdKillall, cmdSystemctl, runSystemctlJobs, parseSignalArg, type SysCtlResult } from './LinuxProcessCommands';
import { getoptDiagnostic, shortOptions, type LongOption } from './commands/Getopt';
import {
  parseSudoCommandLine, sudoHelp, sudoLoggedArguments, sudoRunCommand, sudoRunInvocation, sudoShellCommand, sudoUsage,
  type SudoInvocation,
} from './iam/SudoCommandLine';
import { getDefaultScheduler, type IScheduler, type TimerHandle } from '@/events/Scheduler';
import { LinuxJobTable } from './jobs/LinuxJobTable';
import type { CompletionSource } from '@/bash/runtime/CompletionBuiltins';
import { parseServicesRecord } from '@/network/core/ports/IanaServiceRegistry';
import { producesFileNames } from '@/bash/runtime/CompletionBuiltins';
import { specFor, typedCommand, type TypedCompletion } from '@/bash/runtime/TypedCompletion';
import { runUlimit, type ShellLimitsPort } from './limits/Ulimit';
import { builtinCall } from '@/bash/runtime/BuiltinOptions';
import { cmdJobs, cmdFg, cmdBg, cmdDisown, formatJob } from './jobs/JobCommands';
import {
  execChannelOptionsFor, joinRemoteCommand, NO_TERMINAL_ON_STDIN, readsNothing, runsPipedScripts, terminalRefusedByStdin, type RelayedCommand, type SshClientOutcome, splitSshFlags, sshClientRefusal, sshWireFailureResult, sshWireSuccessResult,
  wireExecTarget, type SshClientOpts, type SshClientResult, type WireExecTarget, type SshPasswordDriver,
} from './network/LinuxSshClient';
import { resolveSshTarget } from '@/terminal/ssh/wireSshLogin';
import { OPENSSH_SSH } from '@/terminal/ssh/sshDialect';
import { ORACLE_CONFIG, ORACLE_OS_GID, ORACLE_OS_UID, ORACLE_OS_USER } from '@/database/oracle/OracleConfig';
import { loadedOraclePlatform, oraclePlatform, oracleWantedBy } from '@/adapters/oracle/OraclePlatform';
import type { DbVerifyFiles } from '@/terminal/commands/dbVerify';
import { isOracleHomeProgram, missingHomeReport, oracleProgramPath, ORACLE_HOME_BIN, ORACLE_PROFILE_SCRIPT } from '@/database/oracle/client/LocalInstance';
import { ORACLE_HOME_PROGRAMS } from '@/database/oracle/client/homePrograms';
import { parseRmanInvocation } from '@/terminal/subshells/rman/RmanInvocation';
import { BSD_TELNET, telnetWireFailure } from '@/terminal/subshells/telnetDialect';
import { NetkitTelnetClient } from '@/network/protocols/telnet/client/NetkitTelnetClient';
import { DeviceNetkitHost } from '@/network/protocols/telnet/client/DeviceNetkitHost';
import { TranscriptTerminal } from '@/network/protocols/telnet/client/TranscriptTerminal';
import { deviceWireDeps } from '@/terminal/subshells/NetkitTelnetSubShell';
import { LOCAL_X_DISPLAY } from './LocalDisplay';
import { parseDialAddress } from '@/network/tcp/dial';
import {
  runSshKeygenCommand, runSshKeygenInteractive as runSshKeygenInteractiveOn, vfsKeygenHost, type SshKeygenOutcome,
  type SshKeygenHost, type SshKeygenTerminal,
} from '@/network/protocols/ssh/SshKeygenCommand';
import {
  runSshAddCommand, runSshAddOnTerminal, sshAddMayAsk, runSshAgentCommand, type SshAgentHost,
} from '@/network/protocols/ssh/SshAgentCommands';
import { runSshKeyscanCommand } from '@/network/protocols/ssh/SshKeyscanCommand';
import { findHostByAddress, isPathReachable, findReachableHost } from './network/HostLookup';
import type { HostKeyProbeResult } from '@/network/protocols/ssh/SshHostKeyProbe';
import { runTruncate } from './commands/fs/Truncate';
import { runDd } from './commands/fs/Dd';
import { runMktemp } from './commands/fs/Mktemp';
import { runFallocate } from './commands/fs/Fallocate';
import { renderProcSwaps } from './commands/system/Swapon';
import { loadSnapshot, renderProcLoadavg, renderProcStat } from './system/LoadAverage';
import { runPsCommand } from './commands/system/Ps';
import { environText, renderProcPidCmdline, renderProcPidStat, renderProcPidStatm, renderProcPidStatus } from './process/ProcPidFiles';
import type { ProcessTask } from './process/ProcessTask';
import { buildTask, residentPagesOf, schedulingClass, type TaskFacts } from './process/ProcessTaskBuilder';
import { VfsSftpFileSystem } from '../../protocols/ssh/sftp/VfsSftpFileSystem';
import { PermissionCheckingFSDecorator } from '../../protocols/ssh/sftp/PermissionCheckingFSDecorator';
import { SshUserContext } from '../../protocols/ssh/SshUserContext';
import { runSshCopyId } from '../../protocols/ssh/SshCopyId';
import { sshPublicKeyFromBlob } from './network/SshKeygenMaterial';
import { configFileFailure, splitSshCommandLine } from '../../protocols/ssh/client/SshClientInvocation';
import { parseScpEndpoint, parseSshAuthority, type SshAuthority } from '../../protocols/ssh/Scp';
import type { TerminalProgram } from './interaction/TerminalDialogueInteraction';
import { openJumpChain, PROXY_CLOSED, type JumpChain } from './network/SshProxyJump';
import { hostSpecificationOf, runRsync, type RsyncClientHost } from '../../protocols/rsync/RsyncClient';
import { parseRsyncDaemonArguments } from '../../protocols/rsync/RsyncDaemonArguments';
import { exitLine } from '../../protocols/rsync/RsyncErrors';
import { accountsOf, dialRsyncDaemon } from './rsync/LinuxRsyncClient';
import { RSYNCD_CONF, RSYNC_PORT, type LinuxRsyncDaemon } from './rsync/LinuxRsyncDaemon';
import { runScpClient, type ScpClientHost } from '../../protocols/ssh/scp/ScpClientCommand';
import { SftpLocalPort } from '../../protocols/ssh/sftp/client/SftpLocalPort';
import { runSftpCommand, SftpClientSession, type SftpCommandHost, type SftpConnection } from '../../protocols/ssh/sftp/client/SftpClientCommand';
import type { SftpPacketChannel } from '../../protocols/ssh/sftp/client/SftpWireClient';
import { ZonedDate } from '@/network/core/time/ZonedDate';
import { verboseConnectionOf, verboseTranscript } from '@/network/protocols/ssh/client/ConnectionTranscript';
import { attachSftpServer } from '../../protocols/ssh/sftp/server/LocalSftpServer';
import { SftpWireSession } from '../../protocols/ssh/sftp/SftpWireSession';
import { LinuxSftpFSAdapter } from '../../protocols/ssh/sftp/LinuxSftpFSAdapter';
import { sftpProgramOf } from '../../protocols/ssh/server/SftpServicePlan';
import type { ISftpFileSystem } from '../../protocols/ssh/sftp/ISftpFileSystem';
import { WireSftpFileSystem } from '../../protocols/ssh/sftp/WireSftpFileSystem';
import { SshSession } from '../../protocols/ssh/session/SshSession';
import type { SshSession as LoginSession } from './network/SshSession';
import type { ExecChannelOptions } from '../../protocols/ssh/channels/ISshChannel';
import { connectWireSsh, type StrictHostKeyChecking, type WireSshClient, type WireSshTarget } from './network/WireSshConnector';
import {
  parseStrictHostKeyChecking, sshClientAlgorithms, sshClientAuthentication, type SshClientAuthentication,
} from '../../protocols/ssh/SshConnectOptions';
import { everySshOption, firstSshOption } from '../../protocols/ssh/SshClientOptions';
import type { SshAlgorithmPreferences } from '../../protocols/ssh/transport/SshTransport';
import { sshOptionValues, sshReplyWithoutSession } from '../../protocols/ssh/SshClientCommandLine';
import { OPENSSH_UBUNTU_22_04 } from '../../protocols/ssh/OpenSshRelease';
import { KERNEL_HOSTNAME_PATH, STATIC_HOSTNAME_PATH, kernelHostname, staticHostname } from './KernelHostname';
import { systemdArchitecture } from './systemd/SystemdArchitecture';
import { writesOnlyItsOwnFiles, type FileSizeCeiling } from './limits/FileSizeCeiling';
import { RLIM_INFINITY, copyRlimits, defaultRlimits, renderProcPidLimits, rlimitOf, setRlimit, type ResourceLimits } from './limits/ResourceLimits';
import type { OsSecurityContext } from '@/database/oracle/security/types';
import { isOk } from '../../protocols/ssh/Result';
import type { TcpConnector } from '@/network/tcp/types';
import { SshKnownHostEntry } from './network/SshKnownHostEntry';
import { SshForwardingTable } from './network/SshForwardingTable';
import type { SshClientHandle, SshClientPlacement } from './network/SshClientProcess';
import type { TcpStack } from '../../tcp/TcpStack';
import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { shellQuote } from './interaction/ShellWords';
import { describePcapFile } from '@/network/capture/pcap/PcapFileMagic';
import type { SshSessionTable } from './network/SshSessionTable';
import { renderWho } from './network/whoFormatter';
import { renderW } from './network/wFormatter';
import { runLast } from './login/LastTool';
import { runLastlog } from './login/LastlogTool';
import { LinuxLastlogRegistry } from './LinuxLastlogRegistry';
import { lastlogHost } from './login/LinuxLastlogHost';
import type { ToolResult } from './audit/tools/AuditToolHost';
import { lastHost } from './login/LinuxLastHost';
import { loggerHost } from './syslog/LinuxLoggerHost';
import type { UnixSocketRow } from './unix/UnixSocketTable';
import {
  LocalDatagramSockets, type UnixOwner, type UnixStreamAccess, type UnixStreamConnectOutcome, type UnixStreamHandlers,
} from './syslog/LocalDatagramSockets';
import { runLogger } from './syslog/LoggerTool';
import { rscryutilHost } from './syslog/LinuxRscryutilHost';
import { runRscryutil } from './syslog/RscryutilTool';
import { journalctlHost } from './journal/LinuxJournalctlHost';
import { runJournalctl, showJournalByUnit } from './journal/JournalctlTool';
import type { OutputMode } from './journal/JournalOutput';
import type { LoginctlHost } from './logind/LoginctlTool';
import { loginctlHostOf, runLoginctlOn, type LoginctlSessionAction } from './logind/LinuxLogindPlatform';
import { emit, outputOf, type ToolOutput } from './kerberos/Krb5ToolOutput';
import { commandResultOf } from './commands/ToolOutputShape';
import { cmdTty, cmdRunlevel, formatLocalTime } from './system/SystemInfo';
import type { IEventBus } from '@/events/EventBus';
import { LinuxServiceSupervisor } from './supervisor/LinuxServiceSupervisor';
import { LinuxProcess } from './process/LinuxProcess';
import type { LockKind } from './fs/FileLockTable';
import { runNice } from './process/tools/NiceTool';
import { runRenice } from './process/tools/ReniceTool';
import { runChrt } from './process/tools/ChrtTool';
import { runIonice } from './process/tools/IoniceTool';
import { runTaskset } from './process/tools/TasksetTool';
import { runChoom } from './process/tools/ChoomTool';
import { runLslocks, type LslocksHost } from './process/tools/LslocksTool';
import { runPrlimit } from './process/tools/PrlimitTool';
import { enterNewSession, planSetsid, type SetsidRequest } from './process/tools/SetsidTool';
import { FLOCK_EXIT, planFlock, type FlockRequest } from './process/tools/FlockTool';
import { affinityOf } from './process/tools/CpuSet';
import { setOomScoreAdjust, oomScoreOf } from './process/tools/SchedulingCalls';
import type { ProcessToolHost, ToolOutcome } from './process/tools/ProcessTool';
import { runStty, type SttyErrno, type SttyHost } from './tty/Stty';
import { runTput } from './tty/Tput';
import { CONSOLE_DEVICE, CONSOLE_TERMINAL, FIRST_PSEUDO_TERMINAL, TtyDevice } from './tty/TtyDevice';
import { DEFAULT_WINDOW_SIZE, type LinuxShellSession, type WindowSize } from './shell/LinuxShellSession';
import { NameServiceSwitch } from './nss/NameServiceSwitch';
import type { INssSource } from './nss/INssSource';
import { FilesNssSource } from './nss/FilesNssSource';
import { DnsNssSource } from './nss/DnsNssSource';
import { DynamicUserTable } from './nss/DynamicUserTable';
import { SystemdNssSource } from './nss/SystemdNssSource';
import { ETC_NETWORKS, ETC_PROTOCOLS, ETC_RPC, ETC_SERVICES } from './nss/SystemFiles';
import { runGetent, runGetentAsync } from './nss/GetentCommand';
import type { GetentResult } from './nss/GetentCommand';
import type { NssHostEntry, NssServiceEntry } from './nss/types';
import { pemToCertChain } from '@/network/pki/pem';
import { revocationHosts } from '@/network/crypto/openssl/OpenSslCrlDownload';
import { IPAddress, IPv6Address } from '../../core/types';
import { openDescriptors, descriptorLinkMode, descriptorCount, socketName, type DescriptorSources } from './process/FileDescriptorTable';
import { cwdLinkOf, exeLinkOf, rootLinkOf, type ProcessLinkSources } from './process/ProcessLinks';
import { parseNanoCommandLine } from './editors/nano/NanoCommandLine';
import { applyRcfiles, type RcHost } from './editors/nano/NanoRc';
import { invalidOperatingDirectoryMessage, operatingDirectoryRoot, type OperatingDirectoryHost } from './editors/nano/NanoOperatingDirectory';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { withPipedInput } from './commands/registryStdin';

/** Commands that commonly read from stdin when piped. */
function baseGroupGid(name: string): number | null {
  const line = [...BASE_GROUP_MASTER.split('\n'), ...SERVER_IMAGE_GROUP.split('\n')].find((entry) => entry.startsWith(`${name}:`));
  return line === undefined ? null : Number(line.split(':')[2]);
}

function withKernelAtimeDefault(options: readonly string[]): string[] {
  const atime = ['noatime', 'relatime', 'strictatime', 'norelatime'];
  const chosen = options.length > 0 ? [...options] : ['rw'];
  return chosen.some((option) => atime.includes(option)) ? chosen : [...chosen, 'relatime'];
}

function tmpfsRootOf(options: ReadonlySet<string>): { permissions: number; uid: number; gid: number } {
  const value = (key: string): string | undefined => [...options].find((option) => option.startsWith(`${key}=`))?.slice(key.length + 1);
  const mode = value('mode');
  return {
    permissions: mode !== undefined && /^[0-7]{1,4}$/.test(mode) ? parseInt(mode, 8) : 0o1777,
    uid: Number(value('uid') ?? 0) || 0,
    gid: Number(value('gid') ?? 0) || 0,
  };
}

const compressedManual = remembering((text: string) => gzipText(text, '', 0), 200);
const STDIO_FORWARD_SETTLE_TURNS = 8;
const STDIN_COMMANDS = new Set([
  'sort', 'wc', 'grep', 'head', 'tail', 'tr', 'cut', 'uniq', 'tee',
  'awk', 'sed', 'cat', 'xargs', 'less', 'more',
]);

/**
 * Every command name the Linux executor knows how to run. Backs shell
 * completion and `command -v` / `which` / `type` resolution — the
 * simulator's stand-in for walking `$PATH`.
 */
const KNOWN_LINUX_COMMANDS: readonly string[] = [
  // File/dir basics
  'ls', 'cat', 'cp', 'mv', 'rm', 'mkdir', 'rmdir', 'touch', 'chmod',
  'chown', 'chgrp', 'ln', 'find', 'grep', 'egrep', 'fgrep', 'head', 'tail',
  'wc', 'sort', 'cut', 'uniq', 'tr', 'awk', 'gawk', 'nawk', 'sed', 'stat', 'test', 'mkfifo', 'mknod',
  'tee', 'basename', 'dirname', 'readlink', 'realpath', 'file', 'xargs', 'truncate',
  'dd', 'fallocate', 'sync', 'install',
  'expr', 'seq', 'od', '[',
  'less', 'diff', 'cmp', 
  // Text streams
  'tac', 'nl', 'paste', 'comm', 'join', 'factor', 'tsort', 'strings', 'ptx', 'stdbuf', 'systemd-cat', 'shuf', 'csplit', 'numfmt', 'shred', 'dircolors', 'shred', 'link', 'unlink', 'pathchk', 'hostid', 'md5sum', 'sha1sum', 'sha224sum', 'sha256sum', 'sha384sum', 'sha512sum', 'b2sum', 'sum', 'fold', 'expand', 'unexpand', 'fmt', 'pr',
  'column', 'split', 'base64', 'base32', 'basenc', 'cksum', 'xxd', 'bc', 'yes', 'tree', 'cal',
  // Shell builtins and basics
  'echo', 'printf', 'pwd', 'bash', 'sh', 'export', 'unset', 'source',
  'alias', 'unalias', 'set', 'shift', 'declare', 'readonly', 'local',
  'read', 'type', 'eval', 'exec', 'trap', 'return', 'break', 'continue',
  'let', 'history', 'jobs', 'bg', 'fg', 'wait', 'disown',
  // Users and groups
  'id', 'whoami', 'groups', 'who', 'w', 'last', 'lastb', 'hostname', 'uname', 'sleep', 'kill',
  'useradd', 'adduser', 'userdel', 'deluser', 'delgroup', 'usermod', 'passwd', 'chage',
  'faillock', 'ausearch', 'ausyscall', 'aulast', 'aulastlog', 'aureport', 'auditctl', 'auditd', 'autrace', 'augenrules', 'pwck', 'grpck', 'pwconv', 'pwunconv', 'grpconv', 'grpunconv', 'vipw', 'vigr', 'cppw', 'cpgr', 'login', 'newuidmap', 'newgidmap', 'visudo',
  'groupadd', 'addgroup', 'groupmod', 'groupdel', 'gpasswd', 'getent', 'sudo', 'su', 'runuser',
  'logout', 'logname', 'users', 'lid', 'members', 'newgrp', 'sg', 'chfn', 'chsh', 'chgpasswd', 'newusers', 'groupmems',
  // Lookup
  'which', 'whereis', 'command', 'locate', 'updatedb', 'man', 'whatis', 'apropos', 'mandb', 'manpath',
  // System / processes / time
  'crontab', 'run-parts', 'at', 'atq', 'atrm', 'batch', 'anacron', 'busctl', 'systemd-analyze', 'systemd-cgls', 'systemd-detect-virt', 'systemd-escape', 'systemd-id128', 'systemd-path', 'systemd-run', 'clear', 'reset', 'date', 'uptime', 'umask', 'ulimit', 'true', 'false',
  'runlevel', 'hostnamectl', 'timedatectl', 'localectl',
  'exit', 'help', 'ps', 'top', 'htop', 'free', 'vmstat', 'mpstat', 'pidstat', 'iostat', 'dstat', 'df', 'du', 'mount', 'umount', 'findmnt',
  'pkill', 'pgrep', 'pstree', 'pidof', 'killall',
  'systemctl', 'service', 'journalctl', 'rscryutil', 'dmesg', 'logrotate', 'lsof', 'fuser', 'nice', 'reboot', 'poweroff', 'halt', 'shutdown',
  'renice', 'chrt', 'ionice', 'taskset', 'choom', 'prlimit', 'setsid', 'flock', 'timeout', 'nohup', 'watch', 'env', 'printenv', 'lscpu', 'nproc',
  'apparmor_parser', 'apparmor_status', 'aa-status', 'aa-enabled', 'aa-exec', 'aa-teardown', 'aa-remove-unknown', 'aa-enforce', 'aa-complain', 'aa-disable', 'aa-audit',
  'aa-logprof', 'aa-genprof', 'aa-autodep', 'aa-cleanprof', 'aa-unconfined',
  'getconf', 'hwclock', 'lsb_release', 'swapon', 'swapoff', 'mkswap', 'lsmod', 'modinfo', 'pmap', 'sensors',
  'conntrack',
  'arch', 'lspci', 'lsusb', 'dmidecode', 'lshw', 'hwinfo', 'lsblk', 'fdisk', 'parted', 'blkid', 'hdparm', 'lslocks',
  'mkfs', 'mkfs.ext4', 'mkfs.xfs', 'mkfs.btrfs', 'lvdisplay', 'vgdisplay', 'pvdisplay',
  // Networking
  'ifconfig', 'ip', 'ping', 'ping6', 'traceroute', 'traceroute6', 'tracepath', 'mtr', 'netstat', 'ethtool',
  'ss', 'route', 'arp', 'arping', 'dhclient', 'nslookup', 'dig', 'host', 'curl', 'wget',
  'ssh', 'sshpass', 'scp', 'sftp', 'rsync', 'telnet', 'nc', 'ncat', 'tcpdump', 'tc',
  'ssh-keygen', 'ssh-add', 'ssh-agent', 'ssh-copy-id', 'ssh-keyscan',
  'iptables', 'iptables-save', 'iptables-restore', 'ipset',
  'ip6tables', 'ip6tables-save', 'ip6tables-restore', 'nft', 'ufw', 'firewall-cmd',
  // Editors
  'nano', 'vi', 'vim', 
  // Archives / packages
  'tar', 'gzip', 'gunzip', 'zcat', 'zgrep', 'zegrep', 'zfgrep', 'zip', 'unzip', 
  'apt', 'apt-get', 'apt-cache', 'dpkg', 
  'mail', 'mailx', 'sendmail', 'mailq', 'newaliases',
  // Cryptographie
  'openssl',
];

const SUDO_NEEDS_TERMINAL = 'sudo: a terminal is required to read the password; either use the -S option to read from standard input or configure an askpass helper';
const SUDO_NEEDS_PASSWORD = 'sudo: a password is required';
const SUDO_PASSWORD_TRIES = 3;
const CD_UNDER_SUDO = [
  'sudo: "cd" is a shell built-in command, it cannot be run directly.',
  'sudo: the -s option may be used to run a privileged shell.',
  'sudo: the -D option may be used to run a command in a specific directory.',
];
const sudoCommandNotFound = (name: string): string =>
  [`sudo: ${name}: command not found`, ...(/^cd(?:[ \t]|$)/.test(name) ? CD_UNDER_SUDO : [])].map((line) => `${line}\n`).join('');
const SUDO_PROMPT = '[sudo] password for %p: ';
const SUDO_NO_NEW_PRIVILEGES = [
  'sudo: The "no new privileges" flag is set, which prevents sudo from running as root.',
  'sudo: If sudo is running in a container, you may need to adjust the container configuration to disable the flag.',
].join('\n');
const SUDO_NEEDS_TTY = 'sudo: sorry, you must have a tty to run sudo';

interface RanScript {
  readonly output: string;
  readonly stdout: string;
  readonly stderr: string;
  readonly chunks: readonly WrittenChunk[] | undefined;
}

interface RanShell extends Partial<RanScript> {
  readonly output: string;
  readonly status: number;
}

function shellOutcome(before: string, ran: RanShell): { output: string; exitCode: number; stderr?: string; interleaved?: string; chunks?: readonly WrittenChunk[] } {
  if (ran.stdout === undefined || ran.stderr === undefined || ran.stderr === '') return { output: before + ran.output, exitCode: ran.status };
  return {
    output: before + ran.stdout, stderr: ran.stderr, interleaved: before + ran.output, exitCode: ran.status,
    ...(ran.chunks === undefined ? {} : { chunks: before === '' ? ran.chunks : [{ fd: 1 as const, text: before }, ...ran.chunks] }),
  };
}

function warnedFirst(warnings: readonly string[], ran: ReturnType<typeof shellOutcome>): ReturnType<typeof shellOutcome> {
  if (warnings.length === 0) return ran;
  const said = warnings.map((line) => `${line}\n`).join('');
  return {
    output: ran.output, exitCode: ran.exitCode, stderr: said + (ran.stderr ?? ''), interleaved: said + (ran.interleaved ?? ran.output),
    chunks: [{ fd: 2 as const, text: said }, ...(ran.chunks ?? [{ fd: 1 as const, text: ran.output }])],
  };
}

const STANDARD_INPUT_NAMES: ReadonlySet<string> = new Set(['/dev/stdin', '/dev/fd/0', '/proc/self/fd/0']);

export interface SudoChallenge {
  readonly account: string;
  readonly prompt: string;
  readonly tries: number;
  readonly wrong: string;
}

const KILLED_JOB_TURNS = 64;

export interface SudoAdmission {
  readonly refusal: { readonly output: string; readonly stderr: string; readonly exitCode: number } | null;
  readonly close: () => void;
  readonly sessionUmask: number;
  readonly sessionLimits: ResourceLimits;
  readonly environment: () => readonly string[];
  readonly prompts: string;
  readonly input: string;
}

function sudoLeadOf(invocation: SudoInvocation | null): SudoLead {
  return {
    runas: invocation?.settings.runasUser ?? 'root', readsPassword: invocation?.settings.stdinPassword === true,
    asksNobody: invocation?.flags.has('non-interactive') === true, prompt: invocation?.settings.prompt ?? null,
  };
}

export interface UnattendedProcess {
  readonly argv: readonly string[];
  readonly environment: Record<string, string>;
  readonly user: string;
  readonly gid?: number;
  readonly directory: string;
  readonly parentPid?: number;
  readonly input?: string;
  readonly waitsForWriters: boolean;
}

export interface UnattendedOutcome {
  readonly output: string;
  readonly exitCode: number;
}

interface SudoLead {
  readonly runas: string;
  readonly readsPassword: boolean;
  readonly asksNobody: boolean;
  readonly prompt: string | null;
}
const CONSOLE_PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/usr/games:/usr/local/games';
export type OracleProgramLaunch =
  | { readonly kind: 'ready'; readonly program: string; readonly environment: Record<string, string> }
  | { readonly kind: 'refused'; readonly output: string; readonly stderr?: string; readonly exitCode: number };
const SU_DEFAULT_PATH = '/usr/local/bin:/bin:/usr/bin';
const SU_DEFAULT_ROOT_PATH = '/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin';
const SHELL_MAINTAINED_VARIABLES: ReadonlySet<string> = new Set(['PWD', 'OLDPWD', 'SHLVL', '_', 'UID', 'EUID']);
const SUDO_SECURE_PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/snap/bin';

export function afterPrompts<T extends { output: string; prompts?: string }>(prompts: string, result: T): T {
  return prompts === '' ? result : { ...result, prompts: `${prompts}${result.prompts ?? ''}` };
}

function sudoNotInSudoers(user: string): string {
  return `${user} is not in the sudoers file.  This incident will be reported.`;
}

const ALWAYS_READ_STDIN: ReadonlySet<string> = new Set([
  'passwd', 'chpasswd',
  'tee', 'rm', 'cp', 'mv', 'sh', 'bash', 'dash', 'xargs', 'sqlplus', 'dgmgrl', 'iptables-restore', 'ip6tables-restore',
  'mail', 'mailx', 'sendmail', 'mailq', 'newaliases',
]);

const READ_STDIN_WITHOUT_OPERAND: ReadonlySet<string> = new Set([
  'cat', 'wc', 'sort', 'uniq', 'head', 'tail', 'cut', 'base64', 'dd', 'less', 'more', 'rev', 'nl', 'xxd', 'tac', 'od',
  'md5sum', 'sha1sum', 'sha224sum', 'sha256sum', 'sha384sum', 'sha512sum', 'b2sum', 'factor', 'tsort', 'strings', 'ptx', 'shuf', 'numfmt',
  'logger', 'gzip', 'gunzip', 'zcat',
]);

const READ_STDIN_WITH_ONE_OPERAND: ReadonlySet<string> = new Set(['grep', 'egrep', 'fgrep', 'zgrep', 'zegrep', 'zfgrep', 'sed', 'awk', 'tr']);

const NEVER_READ_STDIN: ReadonlySet<string> = new Set([
  'mkdir', 'rmdir', 'ln', 'touch', 'chmod', 'chown', 'chgrp', 'ls', 'stat', 'umask', 'cd', 'pwd', 'sleep', 'id', 'whoami',
  'date', 'hostname', 'uname', 'df', 'du', 'free', 'ps', 'kill', 'which', 'whereis', 'find', 'basename', 'dirname', 'realpath', 'readlink',
  'mktemp', 'ip', 'ss', 'netstat', 'ping', 'echo', 'true', 'false', 'test', '[', 'type', 'command', 'uptime', 'who', 'last', 'getent',
  'systemctl', 'journalctl', 'restorecon',
  'useradd', 'usermod', 'userdel', 'groupadd', 'groupmod', 'groupdel', 'mount', 'umount', 'findmnt', 'auditctl', 'printf',
]);

const TRANSFER_CLIENTS: ReadonlySet<string> = new Set(['curl', 'wget']);
const ASKS_ONLY_WHEN_INTERACTIVE: ReadonlySet<string> = new Set(['rm', 'cp', 'mv']);
const ASKS_FIRST = /^-(?!-)[a-zA-Z]*[iI]|^--interactive/;

function namesStandardInput(argument: string): boolean {
  return argument === '-' || /[@=<]-$/.test(argument) || /^-[a-zA-Z]+-$/.test(argument);
}

function ignoresStandardInput(argv: readonly string[]): boolean {
  if (argv.some((word) => STANDARD_INPUT_NAMES.has(word))) return false;
  const command = (argv[0] ?? '').split('/').pop() ?? '';
  const namespaced = command === 'ip' ? netnsExecRequest(argv.slice(1)) : null;
  if (namespaced !== null) return ignoresStandardInput(namespaced.command);
  if (NEVER_READ_STDIN.has(command)) return true;
  if (command === 'env') {
    const plan = planEnv(argv.slice(1), {});
    return plan.kind !== 'run' || ignoresStandardInput(plan.command);
  }
  if (command === 'ssh') return readsNothing(argv.slice(1));
  if (command === 'openssl') return opensslIgnoresStandardInput(argv.slice(1));
  if (ASKS_ONLY_WHEN_INTERACTIVE.has(command)) return !argv.slice(1).some((word) => ASKS_FIRST.test(word));
  if (TRANSFER_CLIENTS.has(command)) return !argv.slice(1).some(namesStandardInput);
  const known = ALWAYS_READ_STDIN.has(command) || READ_STDIN_WITHOUT_OPERAND.has(command) || READ_STDIN_WITH_ONE_OPERAND.has(command);
  return known && !readsStandardInput(command, argv.slice(1));
}

const OPTIONS_TAKING_VALUE: Readonly<Record<string, ReadonlySet<string>>> = {
  head: new Set(['-n', '-c', '--lines', '--bytes']),
  tail: new Set(['-n', '-c', '-s', '--lines', '--bytes', '--pid', '--sleep-interval']),
  cut: new Set(['-d', '-f', '-c', '-b', '--delimiter', '--fields', '--characters', '--bytes', '--output-delimiter']),
  sort: new Set(['-k', '-t', '-o', '-T', '-S', '--key', '--field-separator', '--output', '--temporary-directory', '--buffer-size']),
  uniq: new Set(['-f', '-s', '-w', '--skip-fields', '--skip-chars', '--check-chars']),
  nl: new Set(['-b', '-d', '-f', '-h', '-i', '-l', '-n', '-s', '-v', '-w']),
  xxd: new Set(['-l', '-s', '-c', '-g', '-o']),
  base64: new Set(['-w', '--wrap']),
  grep: new Set(['-e', '-f', '-m', '-A', '-B', '-C', '-d', '-D', '--regexp', '--file', '--max-count', '--after-context', '--before-context', '--context']),
  egrep: new Set(['-e', '-f', '-m', '-A', '-B', '-C', '-d', '-D', '--regexp', '--file', '--max-count', '--after-context', '--before-context', '--context']),
  fgrep: new Set(['-e', '-f', '-m', '-A', '-B', '-C', '-d', '-D', '--regexp', '--file', '--max-count', '--after-context', '--before-context', '--context']),
  sed: new Set(['-e', '-f', '-l', '--expression', '--file', '--line-length']),
  awk: new Set(['-F', '-v', '-f', '--field-separator', '--assign', '--file']),
  od: new Set(['-A', '-j', '-N', '-S', '-t']),
  shuf: new Set(['-i', '-n', '-o', '--input-range', '--head-count', '--output', '--random-source']),
  shred: new Set(['-n', '-s', '--iterations', '--size', '--random-source']),
  ptx: new Set(['-F', '--flag-truncation', '-M', '--macro-name', '-S', '--sentence-regexp', '-W', '--word-regexp', '-b', '--break-file', '-g', '--gap-size', '-i', '--ignore-file', '-o', '--only-file', '-w', '--width', '--format']),
  numfmt: new Set(['-d', '--from', '--from-unit', '--to', '--to-unit', '--round', '--padding', '--suffix', '--delimiter', '--field', '--format', '--invalid']),
  csplit: new Set(['-f', '-b', '-n', '--prefix', '--suffix-format', '--digits']),
  strings: new Set(['-n', '-t', '-s', '-e', '-T', '--bytes', '--radix', '--encoding', '--output-separator', '--target']),
};

const OPTIONS_GIVING_THE_PROGRAM: Readonly<Record<string, ReadonlySet<string>>> = {
  grep: new Set(['-e', '-f', '--regexp', '--file']),
  egrep: new Set(['-e', '-f', '--regexp', '--file']),
  fgrep: new Set(['-e', '-f', '--regexp', '--file']),
  sed: new Set(['-e', '-f', '--expression', '--file']),
};

const AWK_NAMES: ReadonlySet<string> = new Set(['awk', 'gawk', 'nawk']);

function withoutTrailingStdin(argv: readonly string[], stdin: string | undefined): readonly string[] {
  return stdin !== undefined && stdin !== '' && argv.length > 1 && argv[argv.length - 1] === stdin ? argv.slice(0, -1) : argv;
}

function readsStandardInput(command: string, args: readonly string[]): boolean {
  if (ALWAYS_READ_STDIN.has(command)) return true;
  if (AWK_NAMES.has(command)) return gawkReadsStandardInput(args);
  if (command === 'dd') return !args.some(arg => arg.startsWith('if='));
  if (command === 'rman') {
    const invocation = parseRmanInvocation(args);
    return invocation.commandFile === null && invocation.catalogScript === undefined;
  }
  const valued = OPTIONS_TAKING_VALUE[command] ?? new Set<string>();
  const program = OPTIONS_GIVING_THE_PROGRAM[command] ?? new Set<string>();
  let operands = 0;
  let programGiven = false;
  for (let index = 0; index < args.length; index++) {
    const word = args[index];
    if (word === '--') {
      operands += args.length - index - 1;
      break;
    }
    if (word === '-') return true;
    if (word.startsWith('-')) {
      const attached = !valued.has(word) && !word.startsWith('--') && word.length > 2 && valued.has(word.slice(0, 2));
      const option = attached ? word.slice(0, 2) : word;
      if (program.has(option)) programGiven = true;
      if (!attached && valued.has(word)) index++;
      continue;
    }
    if (command === 'od' && word.startsWith('+') && operands === 0 && args.includes('--traditional')) continue;
    operands++;
  }
  if (READ_STDIN_WITHOUT_OPERAND.has(command)) return operands === 0;
  const allowed = programGiven ? 0 : command === 'tr' ? 2 : 1;
  return READ_STDIN_WITH_ONE_OPERAND.has(command) && operands <= allowed;
}

const RAW_STDOUT_COMMANDS: ReadonlySet<string> = new Set(['lsnrctl', 'run-parts', 'man', 'whatis', 'apropos', 'mandb', 'manpath', 'tput', 'dpkg', 'dpkg-query', 'apt-mark',
  'du',
  'id', 'printenv',
  'find', 'diff', 'pr', 'join', 'factor', 'tsort', 'strings', 'ptx', 'shuf', 'csplit', 'numfmt', 'base32', 'basenc', 'md5sum', 'sha1sum', 'sha224sum', 'sha256sum', 'sha384sum', 'sha512sum', 'b2sum', 'cut', 'uniq', 'sort', 'basename', 'dirname', 'seq', 'od', 'date', 'split', 'base64', 'cmp', 'cksum', 'fmt', 'readlink', 'realpath', 'rev', 'paste', 'comm', 'fold', 'expand', 'unexpand', 'nl', 'cat', 'head', 'tail', 'tee', 'tr', 'sed', 'awk', 'gawk', 'dd', 'base64', 'rev', 'tac', 'basenc', 'xxd', 'fold',
  'gzip', 'gunzip', 'zcat', 'zgrep', 'zegrep', 'zfgrep', 'bzip2', 'bunzip2', 'bzcat', 'xz', 'unxz', 'xzcat', 'zstd',
  'curl', 'wget', 'openssl', 'nc', 'ncat', 'ssh', 'scp', 'sftp', 'telnet',
  'perl', 'python', 'python3', 'node', 'ruby', 'lua', 'jq', 'yes', 'printf', 'rman',
  'sh', 'bash', 'dash', 'env', 'xargs', 'timeout', 'nohup', 'nice', 'ionice', 'chrt', 'taskset', 'choom', 'prlimit', 'setsid', 'flock', 'renice', 'time', 'stdbuf', 'systemd-cat',
  'command', 'exec', 'eval', 'source', '.', 'watch', 'script', 'busybox', 'su', 'runuser', 'chroot',
]);

const OPTIONS_WITH_VALUE: Readonly<Record<string, ReadonlySet<string>>> = {
  xargs: new Set(['-n', '-I', '-L', '-P', '-d', '-E', '-s', '-a', '--max-args', '--replace', '--max-lines', '--max-procs', '--delimiter', '--arg-file']),
  timeout: new Set(['-s', '-k', '--signal', '--kill-after']),
  nice: new Set(['-n', '--adjustment']),
  ionice: new Set(['-c', '-n', '-p', '-P', '-u', '--class', '--classdata', '--pid', '--pgid', '--uid']),
  chrt: new Set(['-T', '-P', '-D', '--sched-runtime', '--sched-period', '--sched-deadline']),
  choom: new Set(['-n', '-p', '--adjust', '--pid']),
  flock: new Set(['-w', '-E', '--timeout', '--wait', '--conflict-exit-code']),
  env: new Set(['-u', '-C', '-S', '--unset', '--chdir']),
  stdbuf: new Set(['-i', '-o', '-e']),
  time: new Set(['-f', '-o', '--format', '--output']),
  'systemd-cat': SYSTEMD_CAT_VALUED_OPTIONS,
};

const PROCESS_TOOLS: Readonly<Record<string, (args: readonly string[], host: ProcessToolHost) => ToolOutcome>> = {
  nice: runNice, chrt: runChrt, ionice: runIonice, taskset: runTaskset, choom: runChoom, prlimit: runPrlimit,
};
const TOOLS_WITH_OWN_PROCESS: ReadonlySet<string> = new Set([...Object.keys(PROCESS_TOOLS), 'setsid', 'flock', 'systemd-cat']);
const EXEC_WRAPPERS: ReadonlySet<string> = new Set(['nohup', 'env', 'stdbuf', 'setsid', 'systemd-cat', ...Object.keys(PROCESS_TOOLS)]);
const COMMAND_WRAPPERS: ReadonlySet<string> = new Set(['xargs', 'timeout', 'time', 'command', 'exec', 'flock', ...EXEC_WRAPPERS]);
const WRAPPERS_WITH_AN_OPERAND: ReadonlySet<string> = new Set(['timeout', 'taskset', 'chrt', 'flock']);
const LONGEST_LOCK_WATCH_SECONDS = 3600;

function wrappedArgv(name: string, args: readonly string[]): readonly string[] {
  const valued = OPTIONS_WITH_VALUE[name] ?? new Set<string>();
  let i = 0;
  while (i < args.length) {
    const word = args[i];
    if (word === '--') { i++; break; }
    if (word.startsWith('-') && word !== '-') {
      i += valued.has(word) ? 2 : 1;
      continue;
    }
    if (name === 'env' && word.includes('=')) { i++; continue; }
    break;
  }
  if (WRAPPERS_WITH_AN_OPERAND.has(name)) i++;
  if (name === 'flock' && (args[i] === '-c' || args[i] === '--command')) return ['sh', ...args.slice(i)];
  return args.slice(i);
}

function* execChain(argv: readonly string[]): Generator<readonly string[]> {
  for (let link = argv; link.length > 0; link = wrappedArgv(basenameOf(link[0]), link.slice(1))) {
    yield link;
    if (!EXEC_WRAPPERS.has(basenameOf(link[0]))) return;
  }
}

function programAfterExecs(argv: readonly string[]): readonly string[] {
  return [...execChain(argv)].pop() ?? argv;
}

const takesOverItsProcess = (argv: readonly string[]): boolean =>
  [...execChain(argv)].some((link) => TOOLS_WITH_OWN_PROCESS.has(basenameOf(link[0])));

function programBehindWrappers(argv: readonly string[]): readonly string[] {
  const name = argv.length === 0 ? '' : basenameOf(argv[0]);
  return COMMAND_WRAPPERS.has(name) && name !== 'xargs' ? programBehindWrappers(wrappedArgv(name, argv.slice(1))) : argv;
}

const SSH_FAMILY_CLIENTS: ReadonlySet<string> = new Set(['ssh', 'scp', 'sftp']);
const SSH_CLIENT_FAILURE_STATUS = 255;
const WRAPPER_FAILURE_STATUS = 125;
const SHELL_CANNOT_EXEC_STATUSES: ReadonlySet<number> = new Set([126, 127]);

function reportsOwnFailure(argv: readonly string[], exitCode: number): boolean {
  if (SHELL_CANNOT_EXEC_STATUSES.has(exitCode)) return true;
  const lead = argv[0] === 'sudo' ? sudoRunCommand(argv.slice(1)) : argv;
  const name = lead[0]?.split('/').pop();
  if (name === undefined) return false;
  if (exitCode === SSH_CLIENT_FAILURE_STATUS) return SSH_FAMILY_CLIENTS.has(name);
  return exitCode === WRAPPER_FAILURE_STATUS && COMMAND_WRAPPERS.has(name);
}

export interface ScopeLaunch {
  readonly command: readonly string[];
  readonly account: ProcessAccount;
  readonly nice: number;
  readonly environment: Readonly<Record<string, string>>;
  readonly controlGroup: string;
}

export interface RmanRun {
  readonly output: string;
  readonly exitCode: number;
}

function writesLines(argv: readonly string[]): boolean {
  const lead = argv[0] === 'sudo' ? sudoRunCommand(argv.slice(1)) : argv;
  const name = lead[0]?.split('/').pop();
  if (name === undefined) return false;
  if (COMMAND_WRAPPERS.has(name)) {
    const inner = wrappedArgv(name, lead.slice(1));
    return inner.length === 0 ? name === 'xargs' : writesLines(inner);
  }
  return name === 'tar' ? !tarWritesBytes(lead.slice(1)) : !RAW_STDOUT_COMMANDS.has(name);
}

/** Fast membership test for {@link KNOWN_LINUX_COMMANDS}. */
const KNOWN_LINUX_COMMAND_SET: ReadonlySet<string> = new Set(KNOWN_LINUX_COMMANDS);

const SETGID_BINARIES: readonly (readonly [string, string])[] = [
  ['chage', 'shadow'], ['expiry', 'shadow'], ['wall', 'tty'], ['ssh-agent', '_ssh'], ['unix_chkpwd', 'shadow'], ['pam_extrausers_chkpwd', 'shadow'],
];
const INITIAL_ID_MAP = '         0          0 4294967295\n';
const INITIAL_USER_NAMESPACE_FILES: readonly (readonly [string, string])[] = [['uid_map', INITIAL_ID_MAP], ['gid_map', INITIAL_ID_MAP], ['setgroups', 'allow\n']];
const SCREEN_EDITORS = /^(?:\S*\/)?(?:sensible-editor|editor|nano|rnano|pico|vi|view|vim(?:\.\w+)?)(?:\s|$)/;
const EXTRAUSERS_SHADOW = '/var/lib/extrausers/shadow';
const SETUID_DROPPING_SHELLS: ReadonlySet<string> = new Set(['bash', 'sh', 'dash', 'rbash']);

const FILE_CAPABILITY_BINARIES: readonly (readonly [string, string])[] = [
  ['/usr/bin/ping', 'cap_net_raw+ep'], ['/usr/bin/arping', 'cap_net_raw+ep'], ['/usr/bin/mtr-packet', 'cap_net_raw+ep'],
];

/** Map the short process state code to the long name procfs prints in
 *  /proc/<pid>/status (State: R (running) etc.). */
function stateLabel(s: string): string {
  switch (s) {
    case 'R': return 'running';
    case 'S': return 'sleeping';
    case 'D': return 'disk sleep';
    case 'T': return 'stopped';
    case 'Z': return 'zombie';
    case 'X': return 'dead';
    case 'I': return 'idle';
    default:  return 'unknown';
  }
}

const SSH_COPY_ID_VALUE_FLAGS: ReadonlySet<string> = new Set(['-p', '-o', '-F', '-t']);

interface TransferWireOptions {
  readonly port: number;
  readonly identities: string[];
  readonly certificateFiles: string[];
  readonly revokedHostKeys?: string;
  readonly strict: StrictHostKeyChecking;
  readonly authentication: SshClientAuthentication;
  readonly algorithms: SshAlgorithmPreferences;
}

type SshHostKeyProbe = (ip: string, port: number, hostKeyAlgorithms: readonly string[]) => HostKeyProbeResult | null;

const HOST_KEY_ADDED_NOTICE = 'Warning: Permanently added';

interface SplitRedirections {
  argv: string[];
  stdoutPath?: string;
  stdoutAppend: boolean;
  stdinPath?: string;
  stderrPath?: string;
  stderrAppend: boolean;
}

function splitRedirections(tokens: string[]): SplitRedirections {
  const argv: string[] = [];
  let stdoutPath: string | undefined;
  let stdoutAppend = false;
  let stdinPath: string | undefined;
  let stderrPath: string | undefined;
  let stderrAppend = false;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const out = /^1?(>>?)(?!&)(.*)$/.exec(token);
    const err = /^2(>>?)(?!&)(.*)$/.exec(token);
    const input = /^<(.*)$/.exec(token);
    if (token === '2>&1') {
      if (stdoutPath !== undefined) {
        stderrPath = stdoutPath;
        stderrAppend = true;
      }
    } else if (/^1?>&[0-9]$/.test(token)) {
      continue;
    } else if (err) {
      stderrPath = err[2] !== '' ? err[2] : tokens[++i];
      stderrAppend = err[1] === '>>';
    } else if (out) {
      stdoutPath = out[2] !== '' ? out[2] : tokens[++i];
      stdoutAppend = out[1] === '>>';
    } else if (input) {
      stdinPath = input[1] !== '' ? input[1] : tokens[++i];
    } else {
      argv.push(token);
    }
  }
  return { argv, stdoutPath, stdoutAppend, stdinPath, stderrPath, stderrAppend };
}

const AUDIT_SYSLOG_PRIORITY: Readonly<Record<AuditPriority, number>> = {
  EMERG: 0, ALERT: 1, CRIT: 2, ERR: 3, WARNING: 4, NOTICE: 5, INFO: 6,
};

export interface ForegroundResult {
  output: string;
  exitCode: number;
  stderr?: string;
  interleaved?: string;
  chunks?: readonly WrittenChunk[];
}

const hexByte = (value: number): string => value.toString(16).padStart(2, '0');
const CLOCK_TICKS_PER_SECOND = 100;
const COMMAND_LIST_OPERATORS: ReadonlySet<string> = new Set(['|', '|&', '||', '&&', ';', '&']);
const SSH_CONNECTION_LOST = 255;
const PRIORITY_ERR = 3;
const PRIORITY_WARNING = 4;
const PRIORITY_NOTICE = 5;
const PRIORITY_INFO = 6;
const MOST_STEPS_AWAITED = 10_000;
const LOCAL_PROGRAMS = '/usr/local/bin';
const UNIT_SEARCH_DIRECTORIES: readonly string[] = ['/usr/local/sbin', '/usr/local/bin', '/usr/sbin', '/usr/bin', '/sbin', '/bin'];
const SHELL_OPENING_PROGRAMS: ReadonlySet<string> = new Set(['su', 'runuser', 'systemd-run']);
const SHELL_INTERPRETERS: ReadonlySet<string> = new Set(['bash', 'sh', 'dash']);
const PAGE_SIZE_BYTES = 4096;

const SESSION_UMASK = 0o022;

const RUNS_IN_CURRENT_SHELL: ReadonlySet<string> = new Set(['umask', 'eval', 'source', '.', 'builtin', 'command', 'exec']);

const DAEMON_UNITS: Readonly<Record<string, string>> = { sshd: 'ssh', 'systemd-logind': 'systemd-logind', cron: 'cron', rsyslogd: 'rsyslog', auditd: 'auditd' };

const SYSTEMCTL_STATE_QUERIES: ReadonlySet<string> = new Set(['status', 'cat', 'is-active', 'is-enabled', 'is-failed', 'is-system-running']);

const ORACLE_CONSOLES: ReadonlySet<string> = new Set(['sqlplus', 'rman', 'dgmgrl', 'lsnrctl', 'tnsping']);

function asDiagnostic(verb: string, result: SysCtlResult): SysCtlResult {
  if (!writesOnStandardError(verb)) return result;
  return { ...result, output: '', stderr: [result.output, result.stderr ?? ''].filter((text) => text !== '').join('\n') };
}

function printsResultOnFailure(cmd: string, args: readonly string[], exitCode: number): boolean {
  if (exitCode === 0) return false;
  if (ORACLE_CONSOLES.has(cmd)) return true;
  if (cmd === 'cmp' || cmd === 'grep' || cmd === 'egrep' || cmd === 'fgrep') return exitCode === 1;
  return cmd === 'systemctl' && args.some((arg) => SYSTEMCTL_STATE_QUERIES.has(arg));
}

function loginShellProgram(shell: string): ShellProgram {
  return shell.slice(shell.lastIndexOf('/') + 1) === 'bash' ? 'bash' : 'dash';
}

const OWNER_WRITES_GROUP_READS_UMASK = 0o026;
const OWNER_ONLY_UMASK = 0o077;
const WALLET_DIRECTORY_MODE = 0o700;

const PROGRAMS_BOUND_TO_THEIR_LABEL: ReadonlySet<string> = new Set(['tcpdump']);
const PRINTK_RATE_LIMIT = '/proc/sys/kernel/printk_ratelimit';
const KIB_PER_THREAD = 128;
const MIN_THREADS = 20;
const FUTEX_TID_MASK = 0x3fffffff;

const UMOUNT_USAGE = 1;
const UMOUNT_FAILED = 32;

export class LinuxCommandExecutor {
  interactiveTerminal = false;
  interactiveOutput: ((line: string) => void) | null = null;
  private interactiveHandoff: InteractiveHandoff | null = null;

  offerInteractive(handoff: InteractiveHandoff): void {
    this.interactiveHandoff = handoff;
  }

  takeInteractiveHandoff(): InteractiveHandoff | null {
    const handoff = this.interactiveHandoff;
    this.interactiveHandoff = null;
    return handoff;
  }

  readonly vfs: VirtualFileSystem;
  readonly appArmor: ProgramConfinement;
  private currentMountTable!: MountTable;
  private confinement: UnitConfinement | null = null;
  private enterPrivateNetwork: () => () => void = () => () => undefined;
  private readonly privateTmp = new Map<string, Readonly<Record<string, string>>>();

  get mountTable(): MountTable { return this.currentMountTable; }
  readonly userMgr: LinuxUserManager;
  _scenarioStdin?: string;
  private execInput: string | undefined;

  setExecInput(input: string | undefined): void {
    this.execInput = input;
  }

  private terminalTypeAhead: string[] = [];
  private terminalWriter: ((tty: string, text: string) => void) | null = null;

  attachTerminalWriter(writer: (tty: string, text: string) => void): void {
    this.terminalWriter = writer;
  }

  private keepsPrivileges(path: string): boolean {
    return this.confinement?.noNewPrivileges === true || this.mountTable.resolve(path)?.options.has('nosuid') === true;
  }

  private sudoLosesPrivileges(): boolean { return this.confinement?.noNewPrivileges === true && this.userMgr.currentUid !== 0; }

  private effectiveGidOf(program: string): number {
    const path = resolveExePath(program);
    const inode = this.vfs.resolveInode(path);
    const nosuid = this.keepsPrivileges(path);
    return inode !== null && (inode.permissions & 0o2000) !== 0 && !nosuid ? inode.gid : this.userMgr.currentGid;
  }

  private setuidOwnerOf(argv0: string): { readonly user: string; readonly uid: number } | null {
    if (!argv0.includes('/')) return null;
    const path = this.vfs.normalizePath(argv0, this.cwd);
    const inode = this.vfs.resolveInode(path);
    if (inode === null || inode.type !== 'file' || (inode.permissions & 0o4000) === 0) return null;
    if (inode.uid === this.userMgr.currentUid || this.keepsPrivileges(path)) return null;
    const command = shippedCommandAt(path, inode.content);
    if (command === null || canonicalBinPath(path) === canonicalBinPath(resolveExePath(command))) return null;
    const owner = this.userMgr.getUserByUid(inode.uid);
    return owner === undefined ? null : { user: owner.username, uid: owner.uid };
  }

  private runSetuid<T>(owner: { readonly user: string; readonly uid: number }, run: () => T): T {
    const saved = { user: this.userMgr.currentUser, uid: this.userMgr.currentUid, real: this.userMgr.realIdentity };
    this.userMgr.realIdentity = saved.real ?? { user: saved.user, uid: saved.uid, gid: this.userMgr.currentGid };
    this.userMgr.currentUser = owner.user;
    this.userMgr.currentUid = owner.uid;
    try {
      return run();
    } finally {
      this.userMgr.currentUser = saved.user;
      this.userMgr.currentUid = saved.uid;
      this.userMgr.realIdentity = saved.real;
    }
  }

  private enterSetuidShell(owner: { readonly user: string; readonly uid: number }): void {
    const real = this.userMgr.realIdentity;
    this.pushSuFrame({
      user: this.userMgr.currentUser, uid: this.userMgr.currentUid, gid: this.userMgr.currentGid, cwd: this.cwd, umask: this.umask,
      release: () => { this.userMgr.realIdentity = real; },
    }, false);
    this.userMgr.realIdentity = real ?? { user: this.userMgr.currentUser, uid: this.userMgr.currentUid, gid: this.userMgr.currentGid };
    this.userMgr.currentUser = owner.user;
    this.userMgr.currentUid = owner.uid;
  }

  private wallHost(stdin: string | undefined): WallHost {
    const egid = this.effectiveGidOf('wall');
    return {
      uid: this.userMgr.currentUid,
      gid: this.userMgr.currentGid,
      egid,
      loginName: () => this.loginName(),
      hostname: () => kernelHostname(this.vfs),
      standardOutputTty: () => (this.runsOnTerminal() ? `/dev/${this.ttyDevice.name}` : null),
      now: () => formatCtime(this.simulatedDate(), this.localZone()),
      stdin: () => stdin ?? '',
      fileExists: (path) => this.vfs.exists(this.vfs.normalizePath(path, this.cwd)),
      readFile: (path) => this.readForUser(path),
      groupId: (name) => this.userMgr.getGroup(name)?.gid ?? null,
      groupExists: (gid) => this.userMgr.getGroupByGid(gid) !== undefined,
      primaryGroup: (user) => this.userMgr.getUser(user)?.gid ?? null,
      groupsOf: (user) => this.userMgr.getUserGroups(user).map((group) => group.gid),
      recipients: () => this.sessionTable?.list().map((session) => ({ user: session.user, tty: session.tty })) ?? [],
      mayWrite: (tty) => {
        if (this.userMgr.currentUid === 0) return true;
        const node = this.vfs.resolveInode(`/dev/${tty}`);
        if (node === null) return true;
        if (node.uid === this.userMgr.currentUid) return (node.permissions & 0o200) !== 0;
        if (node.gid === egid) return (node.permissions & 0o020) !== 0;
        return (node.permissions & 0o002) !== 0;
      },
      write: (tty, text) => this.terminalWriter?.(tty, text),
    };
  }

  private shadowAgeOf(name: string): ShadowAgeRecord | null {
    const account = this.userMgr.getAccount(name);
    if (account === undefined || !account.shadowed) return null;
    return {
      lastChange: account.lastChange, min: account.minDays, max: account.maxDays,
      warn: account.warnDays, inactive: account.inactiveDays, expire: account.expireDate,
    };
  }

  private runExpiryTool(args: string[]): { output: string; stderr: string; exitCode: number } {
    return runExpiry(args, {
      account: () => {
        const entry = this.userMgr.getUserByUid(this.userMgr.currentUid);
        return entry === undefined ? null : { name: entry.username, passwdField: 'x', shadow: this.shadowAgeOf(entry.username) };
      },
      today: () => Math.floor(this.simulatedDate().getTime() / 86_400_000),
      changePassword: (user) => this.dispatch('passwd', [user]),
    });
  }

  private runChkpwdHelper(program: string, args: string[], stdin: string | undefined): { output: string; stderr: string; exitCode: number } {
    const extrausers = program === 'pam_extrausers_chkpwd';
    return runUnixChkpwd(args, {
      program,
      uid: this.userMgr.currentUid,
      stdinIsTerminal: stdin === undefined && this.runsOnTerminal(),
      stdin: stdin ?? '',
      account: (user) => {
        if (extrausers && !(this.vfs.readFile(EXTRAUSERS_SHADOW) ?? '').split('\n').some((line) => line.startsWith(`${user}:`))) return null;
        const account = this.userMgr.getAccount(user);
        if (account === undefined) return null;
        const age = this.shadowAgeOf(user);
        return { hash: account.shadowSecret, shadow: age === null ? null : { hash: account.shadowSecret, ...age } };
      },
      passwordMatches: (user, password) => this.userMgr.passwordMatches(user, password),
      today: () => Math.floor(this.simulatedDate().getTime() / 86_400_000),
      log: (priority, message) => this.logMgr.logAuth(program, message, this.logMgr.allocatePid(), undefined, priority, 'authpriv'),
      sleep: (seconds) => { this.sessionHoldSeconds += seconds; this.spendSeconds(seconds); },
    });
  }

  typeAheadOnTerminal(lines: readonly string[]): void {
    this.terminalTypeAhead = [...lines];
  }

  private takeTerminalTypeAhead(): string[] {
    const lines = this.terminalTypeAhead;
    this.terminalTypeAhead = [];
    return lines;
  }

  rmDryRun(args: string[], answers: readonly string[]): RmRun {
    return runRm(this.ctx(), args, undefined, { stdinIsTerminal: this.runsOnTerminal(), typedAhead: answers, dryRun: true });
  }

  registryReadsStdin: (name: string) => boolean | null = () => null;

  private leavesStandardInput(argv: readonly string[]): boolean {
    const sudo = argv[0] === 'sudo' ? sudoRunInvocation(argv.slice(1)) : null;
    if (sudo?.settings.stdinPassword === true) return false;
    const command = sudo?.command ?? argv;
    if (command.length === 0 || command[0] === 'sudo') return false;
    return ignoresStandardInput(command) || this.registryReadsStdin(command[0].split('/').pop() ?? '') === false;
  }

  private scriptInput(stdin: string | undefined): string | undefined {
    return stdin ?? this.execInput;
  }

  private takeExecInput(cmd: string, args: readonly string[]): string | undefined {
    if (this.execInput === undefined || !readsStandardInput(cmd.split('/').pop() ?? cmd, args)) return undefined;
    const input = this.execInput;
    this.execInput = undefined;
    return input;
  }
  readonly agentProcesses = new AgentProcessTable();
  /**
   * Last-login registry — populated by the SSH server on successful auth
   * (and by the console-login flow in the future). Read by ssh client code
   * when composing the post-login banner.
   */
  readonly lastlog: LinuxLastlogRegistry = (() => {
    const registry = new LinuxLastlogRegistry();
    registry.setClock(() => this.simulatedDate().getTime());
    return registry;
  })();
  /**
   * Name Service Switch — the resolver consulted by `getent`, `id`,
   * `gethostbyname`-equivalent code paths. Owns the per-database
   * source chain declared in `/etc/nsswitch.conf`; subscribes to IAM
   * + topology events so future cache layers can invalidate without
   * polling. Created lazily so VFS / userMgr exist before sources are
   * wired (see `constructor`).
   */
  readonly nss: NameServiceSwitch;
  /**
   * Direct handle on the `files` source — kept so `getent -s files`
   * can bypass the full resolver chain when the operator forces a
   * source override.
   */
  private readonly filesNss: FilesNssSource;
  /** Shared `dns` source — the owning machine injects its wire resolver. */
  readonly dnsNss = new DnsNssSource();
  readonly dynamicUsers = new DynamicUserTable();
  readonly systemdNss = new SystemdNssSource(this.dynamicUsers);
  readonly iptables: LinuxIptablesManager;
  readonly ipset: IpsetManager;
  readonly ip6tables: LinuxIptablesManager;
  readonly firewall: LinuxFirewallManager;
  readonly logMgr: LinuxLogManager;
  readonly pam: LinuxPam;
  private readonly sudoPam: SudoPamSessions;
  readonly keyrings = new KeyringTable();
  readonly netConfig: LinuxNetworkConfigManager;
  /** Kernel audit subsystem — the security audit trail (`/var/log/audit`). */
  readonly auditLog: LinuxAuditLog;
  readonly auditRules: LinuxAuditRules;
  /** Reactive bridge feeding security events into the audit trail. */
  private auditTrail: AuditTrailProjection | null = null;
  private fsAuditProjection: FileSystemAuditProjection | null = null;
  private auditDaemon: LinuxAuditDaemon | null = null;
  private bus: IEventBus | null = null;
  private attachedDeviceId: string | null = null;
  private currentCommandHead: string | null = null;
  private auditedArgv: readonly string[] | null = null;
  private openedForReading: Set<string> | null = null;
  /** Reactive bridge writing systemd unit lifecycle lines to the journal. */
  private serviceJournal: LinuxServiceJournalProjection | null = null;
  readonly processMgr: LinuxProcessManager;
  readonly serviceMgr: LinuxServiceManager;
  private ipNetworkCtx: IpNetworkContext | null = null;
  private socketTable: SocketTable | null = null;
  getSocketTable(): SocketTable | null { return this.socketTable; }
  /** Active SSH port-forwards (`-L`/`-R`/`-D`) owned by this machine. */
  private forwarding: SshForwardingTable | null = null;
  /** Captured TCP traffic — rendered by `tcpdump`. */
  readonly captureLog = new PacketCaptureLog();
  /** Shared SSH session table — backs `who` / `w` / `last`. */
  private sessionTable: SshSessionTable | null = null;

  private _kernelModules: KernelModuleTable | null = null;
  /** Reactive socket-table coherence for service-owned listening ports. */
  private servicePortProjection: ServicePortProjection | null = null;

  /**
   * Déclare le serveur réel d'une unité auprès de la projection de ports.
   * Sans lui, l'unité peut être `active` et avoir un PID sans ouvrir aucun
   * port — et surtout sans en afficher aucun (docs/PRD-Nginx.md §P0).
   */
  registerServiceSocketServer(
    unit: string,
    server: ServiceSocketServer,
    opts: { reconcile?: boolean } = {},
  ): void {
    this.pendingSocketServers.set(unit, server);
    if (!this.servicePortProjection) return;
    this.servicePortProjection.registerServer(unit, server);
    // La projection s'est peut-être déjà réconciliée sans connaître ce
    // serveur : un service actif à cet instant n'aurait ouvert aucun port.
    // Une unité posée à l'exécution s'en passe : son `start`/`stop` suit
    // immédiatement et pilotera la liaison par les événements de cycle de
    // vie — réconcilier ici lutterait contre l'arrêt qu'elle demande.
    if (opts.reconcile !== false) this.servicePortProjection.reconcile();
  }

  private readonly pendingSocketServers = new Map<string, ServiceSocketServer>();

  /** Réaligne `ss` sur ce qu'une unité écoute vraiment (après un reload). */
  resyncServicePorts(unit: string): void {
    this.servicePortProjection?.resync(unit);
  }

  /** Le nginx de cette machine, pour la commande `nginx` (docs/PRD-Nginx.md §P2). */
  nginxService: NginxControl | null = null;
  nfsService: LinuxNfsService | null = null;
  nfsMounts: NfsMountedFileSystem | null = null;
  rsyslogDaemon: import('./syslog/LinuxRsyslogDaemon').LinuxRsyslogDaemon | null = null;
  readonly localDatagramSockets: LocalDatagramSockets;

  /** L'agent NTP de la machine — le MEME moteur que Cisco et Huawei. */
  ntpAgent: (() => import('../../ntp/NtpAgent').NtpAgent) | null = null;

  dnsUpdateSender: (() => import('./commands/net/DnsUpdateSender').DnsUpdateSender) | null = null;

  /** Le demon chrony de cette machine (`PRD-NTP-Tutoriel.md` §4). */
  chronyService: import('./time/LinuxChronyService').LinuxChronyService | null = null;
  radvdService: import('./radvd/LinuxRadvdService').LinuxRadvdService | null = null;
  snmptrapdService: import('./snmp/LinuxSnmptrapdService').LinuxSnmptrapdService | null = null;
  snmpdService: import('./snmp/LinuxSnmpdService').LinuxSnmpdService | null = null;
  /** The apache2 server, for the `apachectl` command (§M4a). */
  apacheService: ApacheControl | null = null;
  /** Records port bind / release activity into the system log, reactively. */
  private portActivityLog: PortActivityLogProjection | null = null;
  private linkState: (portName: string) => LinuxLinkState | null = () => null;

  setLinkStateSource(source: (portName: string) => LinuxLinkState | null): void {
    this.linkState = source;
  }
  private cwd = '/root';
  private umask = 0o022;
  readonly isServer: boolean;
  /**
   * Shared hardware inventory — source of truth for lscpu / free / /proc.
   * Replaced coherently via {@link setHardware} (never reassigned directly,
   * so the procfs cannot drift from the model).
   */
  hardware: HardwareProfile;
  /** Shared power/boot state machine — source of truth for uptime. */
  readonly lifecycle: HostLifecycle;
  /** Shared system identity — source of truth for uname / hostnamectl / etc. */
  readonly identity: SystemIdentity;
  private env: Map<string, string> = new Map();
  /**
   * Shell environment of the command currently being dispatched — exported
   * variables plus per-command `VAR=val` prefix assignments. Consulted by
   * env-aware commands (`ssh` SendEnv forwarding, `locale`).
   */
  private _cmdEnv?: Record<string, string>;
  // Stack for su sessions: stores previous user context
  private suStack: SuFrame[] = [];
  private shellMemory = ShellMemory.withoutTerminal();
  private shellReadsTerminal = true;
  private shellExitStatus: number | null = null;
  private lineAlreadyRead = false;
  /**
   * Profondeur d'exécution NON INTERACTIVE. bash ne tient d'historique
   * que pour un shell interactif : cron lance son `sh -c` sans terminal,
   * et sa commande n'a donc rien à faire dans le `history` de l'opérateur
   * — elle y apparaissait, jusqu'à s'intercaler dans la numérotation
   * d'un utilisateur qui n'avait rien tapé. La trace de cron est ailleurs,
   * dans syslog, et c'est là qu'un vrai système la met.
   */
  private nonInteractiveDepth = 0;

  /** Exécute `fn` comme un shell non interactif : aucun historique. */
  runNonInteractive<T>(fn: () => T): T {
    this.nonInteractiveDepth++;
    try {
      return fn();
    } finally {
      this.nonInteractiveDepth--;
    }
  }

  private recordHistory(line: string): void {
    if (this.nonInteractiveDepth > 0 || this.executeDepth > 1 || this.lineAlreadyRead) return;
    if (line.trim() !== '') this.shellMemory.commandNumber++;
    this.shellMemory.history.remember(historyEntryOf(line, false), this.historyHost());
  }

  private countTypedLine(line: string): void {
    this.shellMemory.firstLine = this.shellMemory.linesRead + 1;
    this.shellMemory.linesRead += line.split('\n').length;
    if (line.trim() !== '') this.shellMemory.commandNumber++;
  }

  shellName(): string {
    return spokenShellName(this.shellMemory.argumentZero);
  }

  readTypedLine(typed: string): TypedLine {
    this.countTypedLine(typed);
    if (!this.shellMemory.keepsHistory) return { kind: 'run', line: typed, echo: '' };
    const { history } = this.shellMemory;
    const host = this.historyHost();
    const shopt = new Set((this.env.get('BASHOPTS') ?? '').split(':'));
    const outcome = this.liveShellOptions(this.buildEnvVars()).includes('histexpand')
      ? expandTypedCommand(typed, (text) => history.expand(text, { extendedGlob: shopt.has('extglob') })) : { kind: 'unchanged' as const, line: typed };
    if (outcome.kind === 'error') return { kind: 'stop', output: `${this.shellName()}: ${outcome.message}\n` };
    if (outcome.kind === 'print') {
      history.remember(outcome.line, host);
      return { kind: 'stop', output: `${outcome.line}\n` };
    }
    if (outcome.kind === 'expanded' && shopt.has('histverify')) return { kind: 'edit', line: outcome.line };
    if (shopt.size > 1 && !shopt.has('cmdhist')) for (const line of outcome.line.split('\n')) history.remember(line, host);
    else history.remember(historyEntryOf(outcome.line, shopt.has('lithist')), host);
    return { kind: 'run', line: outcome.line, echo: outcome.kind === 'expanded' ? `${outcome.line}\n` : '' };
  }

  private historyHost(live: (name: string) => string | undefined = (name) => this.env.get(name)): HistoryBuiltinHost {
    const variable = (name: string): string | undefined => live(name)
      ?? (name === 'HISTFILE' && !this.lineAlreadyRead ? `${this.homeDirectoryOf(this.userMgr.currentUser)}/.bash_history` : undefined);
    const absolute = (path: string): string => this.vfs.normalizePath(path, this.cwd);
    return {
      history: this.childShellRunning ? new CommandHistory() : this.shellMemory.history,
      variable,
      nowMs: () => this.simulatedDate().getTime(),
      editor: this.vfs.exists('/usr/bin/editor') ? 'editor' : 'vi',
      temporaryFile: (template, content) => {
        const created = createTemporaryFile(this.vfs, `${variable('TMPDIR') ?? '/tmp'}/${template}`, '', this.cwd, this.currentPathActor());
        if (created.error !== null) return null;
        return this.vfs.writeFile(created.path, content, this.userMgr.currentUid, this.userMgr.currentGid, HISTORY_FILE_UMASK) ? created.path : null;
      },
      formatTime: (pattern, epochMs) => formatLocalTime(pattern, epochMs, this.zoneCalled(variable('TZ'))),
      remembers: !this.childShellRunning && this.shellMemory.keepsHistory && this.liveShellOptions({ SHELLOPTS: variable('SHELLOPTS') ?? INTERACTIVE_SHELLOPTS }).includes('history'),
      appendsAtExit: (variable('BASHOPTS') ?? '').split(':').includes('histappend'),
      files: {
        exists: (path) => this.vfs.exists(absolute(path)),
        read: (path) => (this.readRefusal(absolute(path), this.userMgr.currentUid, this.userMgr.currentGid) === null ? this.vfs.readFile(absolute(path)) : null),
        write: (path, content, append) => {
          const refusal = this.openRefusal(absolute(path), append);
          if (refusal !== null) return refusal;
          const written = this.vfs.writeFile(absolute(path), content, this.userMgr.currentUid, this.userMgr.currentGid, HISTORY_FILE_UMASK, append);
          return written ? null : strerror('ENOSPC');
        },
      },
    };
  }

  fixCommand(words: readonly string[]): string | null {
    const letters = internalGetopt(splitAtHistoryNumber(words).before, ':e:lnrs');
    if (letters.kind !== 'options' || letters.options.some(({ letter, argument }) => 'ls'.includes(letter) || argument === '-')) return null;
    return runFixCommand(words, this.historyHost()).rerun ?? null;
  }

  private beginHistory(): void {
    const setDefault = (name: string, value: string): void => {
      this.env.set(name, value);
      this.shellOnlyVariables.add(name);
    };
    if (!this.env.has('HISTFILE')) setDefault('HISTFILE', `${this.env.get('HOME') ?? ''}/.bash_history`);
    this.shellMemory.history.load(this.historyHost(), setDefault);
  }

  private saveHistory(): void {
    if (this.shellMemory.keepsHistory) this.shellMemory.history.save(this.historyHost());
  }

  hangUpShells(): void {
    this.saveHistory();
    while (this.popSuFrame() !== null) this.saveHistory();
  }
  /** Reactive service supervisor (auto-restart per Restart= policy). */
  private supervisor: LinuxServiceSupervisor | null = null;
  /** Reactive projection: IAM domain events → /var/log/auth.log. */
  private iamPolicyFiles: IamPolicyFilesProjection | null = null;
  /** Unsubscribe handle for the identity-file re-seed subscription. */
  private readonly certificateZoneOffset = (atMs: number): number => ZonedDate.in(atMs, this.identity.timezone).offsetMinutes();
  private identityFilesUnsub: (() => void) | null = null;
  /** TCP liveness probe over the wire — injected by the owning machine. */
  private wireProbe: ((ip: string, port: number) => TcpWireOutcome) | null = null;
  setWireProbe(probe: ((ip: string, port: number) => TcpWireOutcome) | null): void {
    this.wireProbe = probe;
  }
  /**
   * Real TCP connector — injected by the owning machine (`EndHost.tcpConnect`).
   * Used by `scp`/`sftp` to open a genuine wire SFTP channel to the remote
   * host when real credentials are available (audit 03, MAJEUR §4).
   */
  private tcpConnector: ((host: string, port: number) => Promise<unknown>) | null = null;

  private sshpassPassword: string | undefined;

  async runSshpassWrapped(
    argv: string[], password: string | undefined, stdin?: string,
  ): Promise<{ output: string; exitCode: number; stderr?: string }> {
    const previous = this.sshpassPassword;
    this.sshpassPassword = password;
    try {
      return await this.runInnerCommand(argv, stdin);
    } finally {
      this.sshpassPassword = previous;
    }
  }

  runInnerCommand(argv: string[], stdin?: string): Promise<{ output: string; exitCode: number; stderr?: string }> {
    return Promise.resolve(this.dispatchMaybeNetwork(withPipedInput(argv, stdin), this._cmdEnv, false, stdin, false));
  }

  runInnerCommandSync(argv: string[], stdin?: string): { output: string; exitCode: number; stderr?: string } {
    return this.dispatchFromInterpreter(withPipedInput(argv, stdin), this._cmdEnv, false, false, stdin);
  }
  setTcpConnector(connector: ((host: string, port: number) => Promise<unknown>) | null): void {
    this.tcpConnector = connector;
  }
  /** PID of the interactive -bash; backs `$$` and `ps -p $$`. */
  private shellPid = 0;
  /** Parent PID of the interactive shell; backs `$PPID`. */
  private shellPpid = 0;
  /** Per-shell job control table; populated by `cmd &`. */
  private jobTable = new LinuxJobTable();
  private clockPort: HostClockPort = defaultHostClockPort();
  private bootMonotonicMs = this.clockPort.monotonic();
  private readonly waitScopes: number[] = [];
  private rtc = this.rtcSetToSystemTime();
  private readonly wallNow = (): number => this.clockPort.wall() + this.pendingWaitMs();
  private cronEngine?: CronEngine;
  /** Per-shell command aliases — `alias` / `unalias`, shared with the interpreter. */
  get aliases(): AliasTable { return this.shellMemory.aliases; }

  get functions(): Map<string, import('@/bash/parser/ASTNode').Command> { return this.shellMemory.functions; }

  shellFunctionsNamedIn(words: readonly string[]): readonly { readonly name: string; readonly definition: string }[] {
    return [...new Set(words)].flatMap((name) => {
      const body = this.functions.get(name);
      return body === undefined ? [] : [{ name, definition: functionDefinition(name, body) }];
    });
  }

  get shellOutputRedirected(): boolean { return this.shellMemory.outputs.size > 0; }

  /** Optional Oracle bootstrap hook — called by sqlplus on first run. */
  streamConnector: ((destination: string, port: number) => { write(bytes: Uint8Array): void; close(): void } | null) | null = null;

  datagramSender: ((destination: string, port: number, payload: Uint8Array) => boolean) | null = null;

  _oracleBootstrap: ((args: string[], stdin?: string) => SqlPlusRun | null) | null = null;
  /** Optional Oracle listener hook — backs `lsnrctl`. */
  _oracleListener: ((args: string[], stdin?: string) => NetUtilityRun) | null = null;
  mailSubmission: MailSubmissionService | null = null;
  /** Optional Oracle TNS hook — backs `tnsping`. */
  _oracleTnsping: ((args: string[]) => NetUtilityRun) | null = null;
  _layOracleHome: (() => void) | null = null;
  /** Optional Oracle utility hook — backs `expdp` / `impdp` / `adrci`. */
  _oracleUtil: ((cmd: string, args: string[], stdin?: string) => string | ForegroundResult | null) | null = null;
  /** Optional Oracle RMAN hook — backs `rman` (batch via stdin / @script). */
  oracleCaller(program: string, user: string = this.userMgr.currentUser): OsSecurityContext {
    const users = this.userMgr;
    const host = kernelHostname(this.vfs);
    const account = users.getUser(user);
    const uid = account?.uid ?? users.currentUid;
    return {
      osUser: user,
      osGroup: users.gidToName(account?.gid ?? users.currentGid),
      isDbaGroup: (uid === 0 && superuserAdmittedAsOsdba()) || users.getUserGroups(user).some((group) => group.name === 'dba'),
      hostname: host,
      terminal: this.controllingTerminal(),
      program: `${program}@${host} (TNS V1-V3)`,
    };
  }

  _oracleProvision: (() => void) | null = null;
  _oracleRman: ((args: string[], stdin?: string) => RmanRun | null) | null = null;
  _oracleRmanAsync: ((args: string[], stdin?: string) => Promise<RmanRun>) | null = null;
  /**
   * Optional bridge into `LinuxMachine`'s `LinuxCommandRegistry` — set by
   * `LinuxMachine` so `LinuxCommand` objects that need full network context
   * (e.g. `named-checkconf`, `named-checkzone`) are reachable from inside a
   * bash script, not just from the top-level per-command dispatch. Returns
   * null when the command isn't a registered (synchronous) registry entry.
   */
  _registryCommandHook: ((cmd: string, args: string[], stdin?: string, outputPiped?: boolean, typedAs?: string) => { output: string; exitCode: number } | null) | null = null;
  /**
   * Optional bridge to a registered `LinuxCommand`'s own declarative
   * `privilege` field, set by `LinuxMachine` alongside `_registryCommandHook`.
   * `dispatch()` prefers this over the by-name `commandPrivileges` table so
   * a command that declares its privilege requirement on itself is gated
   * consistently whether it's reached directly, via a composite/script
   * line, or (once it has no switch `case` left) via `_registryCommandHook`
   * — one authoritative source instead of two. Returns undefined for
   * commands not registered (or registered with no privilege requirement).
   */
  _registryPrivilegeHook: ((cmd: string) => PrivilegeRequirement | undefined) | null = null;

  constructor(
    isServer = false,
    hardware?: HardwareProfile,
    lifecycle?: HostLifecycle,
    identity?: SystemIdentity,
    hostname?: string,
  ) {
    this.hardware = hardware ?? HardwareProfile.defaultFor(isServer ? 'server' : 'workstation');
    this.lifecycle = lifecycle ?? new HostLifecycle();
    this.lifecycle.startedEarlier(USERSPACE_READY_MS);
    this.identity = identity ?? SystemIdentity.ubuntu();
    this.vfs = new VirtualFileSystem();
    this.localDatagramSockets = new LocalDatagramSockets(this.vfs);
    this.vfs.setClock(this.wallNow);
    this.currentMountTable = MountTable.fromHardware(this.hardware.storage);
    this.vfs.setAtimePolicy((path) => {
      const options = this.mountTable.resolve(path)?.options;
      if (options?.has('noatime')) return 'noatime';
      return options?.has('strictatime') ? 'strictatime' : 'relatime';
    });
    const rootPartition = this.hardware.storage
      .flatMap((d) => d.partitions).find((p) => p.mountPoint === '/');
    if (rootPartition) this.vfs.setCapacityBytes(rootPartition.sizeBytes);
    for (const partition of this.hardware.storage.flatMap((disk) => disk.partitions)) {
      if (partition.mountPoint?.startsWith('/') && partition.mountPoint !== '/') this.vfs.attachPartition(partition.mountPoint, partition.sizeBytes);
    }
    this.vfs.setReadOnlyResolver((p) => this.mountTable.isReadOnly(p), () => this.mountTable.hasReadOnly());
    this.seedSetuidBinaries();
    installImageAlternatives(this.vfs, (name) => findPackage(name)?.installed === true, (page) => this.manualFile(page));
    this.userMgr = new LinuxUserManager(this.vfs);
    this.userMgr.setClock(this.wallNow);
    this.exposeDisks();
    this.giveConsolesToTheirGroup();
    // Project the lastlog registry onto the canonical /var/log/lastlog file
    // so the filesystem view stays coherent with the in-memory registry.
    this.lastlog.bindUidResolver((user) => this.userMgr.getUser(user)?.uid);
    this.lastlog.attachVfs(this.vfs);
    const ownerNames = {
      user: (uid: number) => this.userMgr.getUserByUid(uid)?.username ?? null,
      group: (gid: number) => this.userMgr.getGroupByGid(gid)?.name ?? null,
    };
    const ipsets = { lookup: () => this.ipset };
    const servicePort = (name: string, proto: string): number | null => this.resolveServicePort(name, proto);
    this.iptables = new LinuxIptablesManager(this.vfs, (port, proto) => this.resolveServiceName(port, proto), { ownerNames, ipsets, servicePort });
    this.ip6tables = new LinuxIptablesManager(this.vfs, (port, proto) => this.resolveServiceName(port, proto), { family: 6, ownerNames, ipsets, servicePort });
    this.ipset = new IpsetManager({
      servicePort: (name, proto) => this.resolveServicePort(name, proto),
      references: (name) => this.iptables.setReferences(name) + this.ip6tables.setReferences(name),
    });
    this.firewall = new LinuxFirewallManager(this.vfs, this.iptables, this.ip6tables);
    if (hostname !== undefined) this.vfs.writeFile(STATIC_HOSTNAME_PATH, `${hostname}\n`, 0, 0, 0o022);
    this.logMgr = new LinuxLogManager(this.vfs, () => this.lifecycle.bootedAt()?.getTime() ?? this.wallNow(), this.bootFacts(), () => this.identity.machineId, () => this.identity.bootId);
    this.logMgr.setClock(this.wallNow);
    this.logMgr.setPidSource(() => this.processMgr.reservePid());
    this.logMgr.setProcessProbe((pid) => {
      const process = this.processMgr.get(pid);
      if (!process) return null;
      const attrs = this.auditAttrs(pid);
      const none = 4294967295;
      return {
        uid: process.uid, gid: process.gid, comm: process.comm, exe: exeLinkOf(this.processLinkSources(), pid), cmdline: process.command ?? null, capeff: null, label: null,
        auditId: attrs.sessionid === none ? null : attrs.sessionid, loginUid: attrs.loginuid === none ? null : attrs.loginuid,
        cgroup: this.cgroupPathFor(pid), invocationId: null,
        ...this.logRateLimitOf(process.serviceName),
      };
    });
    this.logMgr.setZone(() => this.identity.timezone);
    this.pam = new LinuxPam({
      vfs: this.vfs,
      users: this.userMgr,
      logs: this.logMgr,
      clock: this.wallNow,
      logins: () => this.sessionTable?.list().map((session) => ({ user: session.user })) ?? [],
      auditdRunning: () => this.auditDaemon?.running ?? false,
      hostname: () => kernelHostname(this.vfs),
      timezone: () => (this.vfs.readFile('/etc/timezone') ?? 'UTC').trim(),
      resolveHost: (name) => this.resolveHostAddresses(name),
      keyrings: this.keyrings,
      updateMotd: () => this.freshLoginMessage(),
      lastlog: {
        read: (user) => {
          const entry = this.lastlog.getCurrent(user);
          return entry === undefined ? null : { time: Math.floor(entry.when / 1000), line: entry.tty, host: entry.sourceHost };
        },
        write: (user, record) => { this.lastlog.record(user, record.host, record.line, record.time * 1000); },
      },
      audit: {
        accountEvent: (event, origin) => this.recordPamEvent(event, origin),
        loginUidChanged: (uid, origin) => {
          this.auditLog.record('LOGIN', {
            pid: origin.pid, uid: 0, subj: 'unconfined', 'old-auid': origin.loginUid ?? AUDIT_UNSET, auid: uid,
            tty: '(none)', 'old-ses': AUDIT_UNSET, ses: this.auditSessionOf(origin.pid), res: 1,
          });
        },
      },
    });
    this.sudoPam = new SudoPamSessions(this.pam, () => ({ uid: this.userMgr.currentUid, euid: 0, loginName: this.loginName() }), () => this.terminalPath(), () => this.shellRlimits());
    this.netConfig = new LinuxNetworkConfigManager(this.vfs, this.logMgr, (name) => this.processMgr.pidof(name)[0] ?? 0);
    this.auditLog = new LinuxAuditLog();
    this.auditLog.setClock(this.wallNow);
    this.auditRules = new LinuxAuditRules(this.auditLog, this.vfs);
    this.auditRules.bindReadLog((type, name, message) => this.logMgr.journald.deliverAudit(type, name, message));
    this.auditRules.bindKernelLog((level, text) => this.logMgr.logKernel('kernel', text, level));
    this.processMgr = new LinuxProcessManager();
    this.appArmor = new ProgramConfinement(this.confinementHost());
    this.vfs.setMediator(() => this.appArmor.active());
    this.processMgr.setLabelTransition((parent, program) => this.appArmor.labelOfSpawned(parent, program));
    this.processMgr.setClock(this.wallNow);
    // Lets a trapped signal actually run its handler before kill() applies
    // the default action — see LinuxProcessManager.trapHandlerHook.
    this.processMgr.attachRunningShells((pid, signal) => {
      if (JOB_CONTROL_SIGNALS.has(signal)) return false;
      if (!this.interpretsNow(pid)) return this.unitProcesses?.accepts(pid, signal) ?? false;
      this.shellSignals.post(pid, signal.replace(/^SIG/, ''), this.jobScriptPid !== null);
      return true;
    });
    this.processMgr.attachDepartures((pid) => this.shellSignals.forget(pid));
    this.processMgr.attachSignalTrapHandler((pid, signal) => {
      const job = this.jobTable.findByPid(pid);
      if (!job?.parkedInterp) return 'no-trap';
      const sigName = signal.replace(/^SIG/, '');
      const handler = job.parkedInterp.getTrap(sigName);
      if (!handler) return 'no-trap';
      const result = job.parkedInterp.runInterrupt(handler);
      this.jobTable.output.add(pid, [{ fd: 1, text: result.output, at: this.currentTime() }], job.completesAt ?? this.currentTime());
      if (result.exited) {
        job.parkedInterp = undefined;
        job.exitCode = result.exitCode;
        return 'terminated';
      }
      return 'handled';
    });
    if (isServer) {
      this.vfs.mkdirp(ORACLE_HOME_BIN, 0o755, ORACLE_OS_UID, ORACLE_OS_GID);
      this.vfs.createFileAt(`${ORACLE_HOME_BIN}/lsnrctl`, binaryStubContent('lsnrctl'), ORACLE_HOME_PROGRAMS.lsnrctl, ORACLE_OS_UID, ORACLE_OS_GID);
    }
    this.serviceMgr = new LinuxServiceManager(this.vfs, this.processMgr, { isServer }, this.dynamicUsers);
    this.serviceMgr.setClock(this.wallNow);
    this.serviceMgr.setJournalMark(() => this.logMgr.journald.nextSeqnum());
    this.serviceMgr.setZone(() => this.identity.timezone);
    this.auditRules.bindActorContextProvider(() => this.snapshotActor());
    this.vfs.onRead((path, granted) => this.auditOpenForReading(path, granted));
    this.isServer = isServer;
    this.defaultTty = new TtyDevice(isServer ? CONSOLE_TERMINAL : FIRST_PSEUDO_TERMINAL);
    this.ttyDevice = this.defaultTty;

    // ── NSS provisioning ────────────────────────────────────────────
    // Seed the canonical NSS-backed system files (a fresh Ubuntu
    // install ships these). Each is created only when missing so an
    // operator's runtime edits survive a reboot.
    if (this.vfs.readFile('/etc/logrotate.conf') == null) {
      this.vfs.writeFile('/etc/logrotate.conf', "# see \"man logrotate\" for details\n\n# global options do not affect preceding include directives\n\n# rotate log files weekly\nweekly\n\n# use the adm group by default, since this is the owning group\n# of /var/log/syslog.\nsu root adm\n\n# keep 4 weeks worth of backlogs\nrotate 4\n\n# create new (empty) log files after rotating old ones\ncreate\n\n# use date as a suffix of the rotated file\n#dateext\n\n# uncomment this if you want your log files compressed\n#compress\n\n# packages drop log rotation information into this directory\ninclude /etc/logrotate.d\n\n# system-specific logs may also be configured here.\n", 0, 0, 0o022);
      this.vfs.mkdirp('/etc/logrotate.d', 0o755, 0, 0);
      this.vfs.writeFile('/etc/logrotate.d/btmp', "# no packages own btmp -- we'll rotate it here\n/var/log/btmp {\n    missingok\n    monthly\n    create 0660 root utmp\n    rotate 1\n}\n", 0, 0, 0o022);
      this.vfs.writeFile('/etc/logrotate.d/wtmp', "# no packages own wtmp -- we'll rotate it here\n/var/log/wtmp {\n    missingok\n    monthly\n    create 0664 root utmp\n    minsize 1M\n    rotate 1\n}\n", 0, 0, 0o022);
    }
    if (this.vfs.readFile('/etc/services')  == null) this.vfs.writeFile('/etc/services',  ETC_SERVICES,  0, 0, 0o022);
    if (this.vfs.readFile('/etc/protocols') == null) this.vfs.writeFile('/etc/protocols', ETC_PROTOCOLS, 0, 0, 0o022);
    if (this.vfs.readFile('/etc/networks')  == null) this.vfs.writeFile('/etc/networks',  ETC_NETWORKS,  0, 0, 0o022);
    if (this.vfs.readFile('/etc/rpc')       == null) this.vfs.writeFile('/etc/rpc',       ETC_RPC,       0, 0, 0o022);
    if (this.vfs.readFile(FSTAB_PATH) == null) {
      this.vfs.writeFile(FSTAB_PATH, renderFstab(this.hardware.storage), 0, 0, 0o022);
    }
    for (const chemin of this.kernelModules.allFilenames()) {
      const dossier = chemin.slice(0, chemin.lastIndexOf('/'));
      if (!this.vfs.exists(dossier)) this.vfs.mkdirp(dossier, 0o755, 0, 0);
      if (this.vfs.readFile(chemin) == null) this.vfs.writeFile(chemin, '', 0, 0, 0o022);
    }
    if (this.vfs.readFile('/etc/profile') == null) {
      this.vfs.writeFile('/etc/profile',
        '# /etc/profile: system-wide .profile file for the Bourne shell (sh(1))\n'
        + '# and Bourne compatible shells (bash(1), ksh(1), ash(1), ...).\n'
        + '\n'
        + 'if [ "${PS1-}" ]; then\n'
        + '  if [ "${BASH-}" ] && [ "$BASH" != "/bin/sh" ]; then\n'
        + '    # The file bash.bashrc already sets the default PS1.\n'
        + '    # PS1=\'\\h:\\w\\$ \'\n'
        + '    if [ -f /etc/bash.bashrc ]; then\n'
        + '      . /etc/bash.bashrc\n'
        + '    fi\n'
        + '  else\n'
        + '    if [ "$(id -u)" -eq 0 ]; then\n'
        + '      PS1=\'# \'\n'
        + '    else\n'
        + '      PS1=\'$ \'\n'
        + '    fi\n'
        + '  fi\n'
        + 'fi\n'
        + '\n'
        + 'if [ -d /etc/profile.d ]; then\n'
        + '  for i in /etc/profile.d/*.sh; do\n'
        + '    if [ -r $i ]; then\n'
        + '      . $i\n'
        + '    fi\n'
        + '  done\n'
        + '  unset i\n'
        + 'fi\n', 0, 0, 0o022);
    }
    if (this.vfs.readFile('/etc/bash.bashrc') == null) {
      this.vfs.writeFile('/etc/bash.bashrc', UBUNTU_SYSTEM_BASHRC, 0, 0, 0o022);
    }
    if (!this.vfs.exists('/etc/profile.d')) this.vfs.mkdirp('/etc/profile.d', 0o755, 0, 0);

    // ── NSS resolver ────────────────────────────────────────────────
    this.filesNss = new FilesNssSource(this.vfs, this.userMgr);
    this.nss = new NameServiceSwitch(
      this.vfs,
      new Map<string, INssSource>([
        ['files',   this.filesNss],
        ['dns',     this.dnsNss],
        ['systemd', this.systemdNss],
      ]),
    );
    this.nss.seedConfigIfMissing();

    // Default environment
    this.env.set('PATH', CONSOLE_PATH);

    if (!isServer) {
      // Regular PC: default user is 'user' (non-root)
      const uid = 1000;
      const gid = 1000;
      this.userMgr.useradd('user', { m: true, s: '/bin/bash' });
      // Add default groups for regular user (like Ubuntu)
      this.userMgr.usermod('user', { aG: 'sudo,adm' });
      // Set default password 'admin'
      this.userMgr.provisionPassword('user', 'admin');
      this.userMgr.currentUser = 'user';
      this.userMgr.currentUid = uid;
      this.userMgr.currentGid = gid;
      this.cwd = '/home/user';
      this.env.set('DISPLAY', LOCAL_X_DISPLAY);
    }

    // Provision the standard cast (alice/alice, bob/bob, …) so cross-
    // equipment SSH tests don't have to reseed credentials per pairing.
    // They land in the sudo group so they can elevate without further setup.
    for (const u of ['alice', 'bob', 'carl', 'dave']) {
      if (!this.userMgr.getUser(u)) {
        this.userMgr.useradd(u, { m: true, s: '/bin/bash' });
        this.userMgr.provisionPassword(u, u);
        this.userMgr.usermod(u, { aG: 'sudo' });
      }
    }

    this.spawnConsoleShell();

    // Expose the hardware inventory and boot clock as procfs pseudo-files.
    this.registerHardwareProcFiles();
    // Materialise the system identity onto /etc and /proc.
    this.seedIdentityFiles();
    this.registerKernelProcFiles();
    this.vfs.refreshProcesses = this.refreshProcTree;
    this.registerSysfsFiles();
  }

  /**
   * Write the system-identity files to `/etc` from the live model:
   * `/etc/os-release`, `/etc/lsb-release`, `/etc/machine-id`,
   * `/etc/timezone`, `/etc/default/locale`. Re-run whenever the identity
   * changes so the on-disk view never drifts from `hostnamectl` /
   * `timedatectl` / `uname`.
   */
  private seedIdentityFiles(): void {
    const id = this.identity;
    this.vfs.writeFile('/etc/os-release', id.os.render(), 0, 0, 0o022);
    this.vfs.writeFile('/etc/lsb-release', id.os.renderLsbRelease(), 0, 0, 0o022);
    this.writeMachineId(id.machineId);
    this.vfs.writeFile('/etc/timezone', `${id.timezone}\n`, 0, 0, 0o022);
    this.vfs.writeFile('/etc/default/locale', id.toLocaleConf(), 0, 0, 0o022);
    this.vfs.writeFile('/etc/default/keyboard', id.toKeyboardConf(), 0, 0, 0o022);
    // PAM exporte `LANG` depuis `/etc/default/locale` a l'ouverture de
    // session : sans cette ligne, `locale` et `$LANG` repondaient `C`
    // sur une machine dont le fichier et l'identite disaient
    // `en_US.UTF-8`.
    this.env.set('LANG', id.locale);
  }

  /**
   * Rejouer la projection de l'identite apres un changement — ce que
   * `localectl` et `timedatectl` provoquent. Publique parce qu'elle est
   * appelee depuis les commandes, qui n'ont que l'executeur.
   */
  projectIdentity(): void {
    this.seedIdentityFiles();
  }

  private kernelHostnameBinding: { read(): string; write(name: string): void } | null = null;

  bindKernelHostname(binding: { read(): string; write(name: string): void }): void {
    this.kernelHostnameBinding = binding;
  }

  private currentKernelHostname(): string {
    return this.kernelHostnameBinding?.read() ?? staticHostname(this.vfs);
  }

  setKernelHostname(name: string): void {
    this.kernelHostnameBinding?.write(name);
  }

  private kernelDomainNameValue = '(none)';

  kernelDomainName(): string {
    return this.kernelDomainNameValue;
  }

  setKernelDomainName(name: string): void {
    this.kernelDomainNameValue = name;
  }

  bootKernelHostname(): void {
    this.setKernelHostname(staticHostname(this.vfs));
  }

  private setUpMachineId(): void {
    const stored = this.vfs.readFile(MACHINE_ID_PATH);
    const id = stored === null ? null : parsePlainId128File(stored);
    if (id !== null) this.identity.setMachineId(id);
    else this.writeMachineId(this.identity.machineId);
  }

  private writeMachineId(id: string): void {
    this.vfs.writeFile(MACHINE_ID_PATH, `${id}\n`, 0, 0, 0o022);
    this.vfs.chmod(MACHINE_ID_PATH, 0o444);
  }

  private spawnConsoleShell(): void {
    const user = this.isServer ? 'root' : 'user';
    const uid = this.isServer ? 0 : 1000;
    const parentPid = this.isServer ? this.logInAtTheConsole(uid) : INIT_PID;
    if (!this.isServer) this.vfs.chown(CONSOLE_DEVICE, uid);
    const shell = this.processMgr.spawn({
      command: this.isServer ? '-bash' : 'bash',
      comm: 'bash',
      user,
      uid,
      gid: uid,
      ppid: parentPid,
      tty: this.defaultTty.name,
      cwd: this.cwd,
      environ: this.buildEnvVars(false),
    });
    shell.sid = this.isServer ? parentPid : shell.pid;
    shell.pgid = shell.pid;
    this.consoleShellPid = this.isServer ? shell.pid : 0;
    this.shellMemory.login = this.isServer;
    this.shellPid = shell.pid;
    this.shellPpid = shell.ppid;
  }

  readonly defaultTty: TtyDevice;
  private consoleLoginPid = 0;
  private consoleShellPid = 0;
  private endedConsoleShellPid = 0;

  get consoleShell(): LinuxProcess | undefined {
    const process = this.processMgr.get(this.consoleShellPid);
    return process instanceof LinuxProcess ? process : undefined;
  }

  logInAtTheConsoleAgain(): void {
    this.processMgr.exit(this.consoleLoginPid, 0);
    this.processMgr.reap(this.consoleLoginPid);
    const shellPid = this.shellPid;
    const shellPpid = this.shellPpid;
    this.endedConsoleShellPid = this.consoleShellPid;
    this.spawnConsoleShell();
    if (shellPid === this.endedConsoleShellPid) return;
    this.shellPid = shellPid;
    this.shellPpid = shellPpid;
  }

  private logInAtTheConsole(uid: number): number {
    const login = this.processMgr.spawn({
      command: '/bin/login -p --', comm: 'login', user: 'root', uid: 0, gid: 0, ppid: INIT_PID, tty: CONSOLE_TERMINAL,
    });
    login.sid = login.pid;
    login.pgid = login.pid;
    this.consoleLoginPid = login.pid;
    this.giveConsoleTo(uid);
    return login.pid;
  }

  private giveConsoleTo(uid: number): void {
    const definitions = this.vfs.readFile('/etc/login.defs');
    const group = this.userMgr.resolveGid(loginDefsValue(definitions, 'TTYGROUP') ?? 'tty');
    this.vfs.chown(CONSOLE_DEVICE, uid, group);
    this.vfs.chmod(CONSOLE_DEVICE, Number.parseInt(loginDefsValue(definitions, 'TTYPERM') ?? '0600', 8));
  }

  private powerSupply: PowerSupply | null = null;
  private pendingPowerChange: PowerChange | null = null;
  private bootImage: BootImage | null = null;

  readonly shutdownScheduler = new ShutdownScheduler({
    nowMs: () => this.simulatedDate().getTime(),
    after: (delayMs, run) => this.scheduleAfter(delayMs, run),
    timestamp: (atMs) => this.systemdTimestamp(atMs),
    hostname: () => this.currentKernelHostname(),
    terminals: () => this.sessionTable?.list().filter((session) => session.onTerminal).map((session) => session.tty) ?? [],
    writeTerminal: (tty, text) => this.terminalWriter?.(tty, text),
    log: (message, priority) => this.logMgr.logService('systemd-logind', 'systemd-logind', message,
      this.serviceMgr.status('systemd-logind')?.mainPid ?? 1, priority === 'notice' ? PRIORITY_NOTICE : PRIORITY_INFO),
    writeFile: (path, text) => {
      this.vfs.mkdirp(path.slice(0, path.lastIndexOf('/')), 0o755, 0, 0);
      this.vfs.writeFile(path, text, 0, 0, 0o022);
    },
    removeFile: (path) => { this.vfs.deleteFile(path); },
    begin: (change) => this.requestPowerChange(change),
  });

  private systemdTimestamp(atMs: number): string {
    return formatTimestamp(atMs * 1000, 'pretty', systemdClock(this.identity.timezone)) ?? '';
  }

  attachPowerSupply(supply: PowerSupply): void {
    this.powerSupply = supply;
  }

  captureBootImage(): void {
    this.bootImage = BootImage.of(this.vfs, this.mountTable.list().map((mount) => mount.target));
  }

  requestPowerChange(change: PowerChange): void {
    if (this.pendingPowerChange !== null) return;
    this.pendingPowerChange = change;
    this.scheduleAfter(0, () => this.settlePowerChange());
  }

  settlePowerChange(): void {
    const change = this.pendingPowerChange;
    if (change === null) return;
    this.pendingPowerChange = null;
    if (change.manner === 'orderly') this.shutDown(change.action);
    const supply = this.powerSupply ?? { cut: () => this.loseMemory(), restore: () => this.boot() };
    supply.cut();
    if (change.action === 'reboot' || this.powerSupply === null) supply.restore();
  }

  private shutDown(action: PowerAction): void {
    this.sessionTable?.closeAll('shutdown');
    this.serviceMgr.stopForShutdown();
    for (const target of shutdownTargetLines(action)) this.logMgr.logSystemd(target.unit, target.message);
    this.unmountWhatBootDidNotMount();
    this.utmpSync?.appendShutdown(this.simulatedDate());
    this.logMgr.endJournal();
  }

  private unmountWhatBootDidNotMount(): void {
    if (this.bootImage === null) return;
    const kept = new Set(this.fstabEntries([]).filter((entry) => !mountIsNetwork(entry.fstype, entry.options) && entry.fstype !== 'tmpfs').map((entry) => entry.target));
    for (const mount of this.mountTable.list().reverse()) {
      if (!this.bootImage.mounted.has(mount.target) && !kept.has(mount.target)) this.handleUmount(['-l', mount.target]);
    }
  }

  loseMemory(): void {
    this.followSynchronizedClock();
    this.pendingPowerChange = null;
    this.shutdownScheduler.forgetEverything();
    this.rsyslogDaemon?.vanish();
    this.logMgr.whileSilent(() => {
      this.serviceMgr.stopForShutdown();
      for (const process of this.processMgr.list()) {
        if (process.pid !== this.shellPid && process.pid !== this.consoleLoginPid && process.pid > KTHREADD_PID && process.ppid !== KTHREADD_PID) this.processMgr.kill(process.pid, 'SIGKILL');
      }
    });
    this.auditRules.rebootReset();
    this.sudoTickets.clear();
    this.iptables.resetAll();
    this.ip6tables.resetAll();
    this.appArmor.kernel.forgetPolicy();
    this.unmountWhatBootDidNotMount();
    this.processMgr.reset();
    this.jobTable = new LinuxJobTable();
    this.suStack = [];
    this._kernelModules = null;
  }

  private checkFilesystemsAtBoot(): void {
    const nowMs = this.wallNow();
    const createdMs = this.vfs.resolveInode('/usr')?.mtime ?? nowMs;
    for (const partition of this.hardware.storage.flatMap((disk) => disk.partitions)) {
      if (!EXT_FILESYSTEMS.has(partition.fsType) || partition.mountPoint === '') continue;
      const forced = mountAtBoot(partition, createdMs, nowMs);
      if (forced === null) continue;
      const { pid } = this.processMgr.spawn({ command: `/lib/systemd/systemd-fsck /dev/${partition.name}`, user: 'root', uid: 0, gid: 0, ppid: 1 });
      this.logMgr.logService(partition.mountPoint === '/' ? 'systemd-fsck-root.service' : `systemd-fsck@dev-${partition.name}.service`, 'systemd-fsck', forced, pid);
      this.processMgr.reap(pid);
    }
  }

  boot(): void {
    this.readRtcAtBoot();
    if (this.powerSupply === null) this.lifecycle.reboot();
    const bootedAt = this.lifecycle.bootedAt() ?? this.simulatedDate();
    this.setUpMachineId();
    this.identity.bootId = bootIdFor(`${this.identity.machineId}:${this.lifecycle.bootCountValue}:${bootedAt.getTime()}`);
    this.bootImage?.restore(this.vfs);
    this.bootKernelHostname();
    this.kernelDomainNameValue = '(none)';
    this.utmpSync?.beginBoot(bootedAt);
    this.logMgr.beginNextBoot();
    this.spawnConsoleShell();
    PathClock.wait(USERSPACE_READY_MS);
    this.checkFilesystemsAtBoot();
    this.netConfig.whileBooting(() => this.serviceMgr.bootEnabledUnits());
    this.mountFstabFileSystems();
    this.portActivityLog?.announceLinksAtBoot(this.hardware.adapters.map((adapter) => adapter.name).filter((name) => this.linkState(name)?.carrier === true));
  }

  private powerCommandHost(): PowerCommandHost {
    const sessions = this.sessionTable?.list() ?? [];
    const own = sessions.find((session) => session.tty === this.ttyDevice.name);
    const onTerminal = this.hasControllingTty();
    return {
      uid: this.userMgr.currentUid,
      caller: { user: this.userMgr.currentUser, tty: onTerminal ? this.ttyDevice.name : null },
      onTerminal,
      inActiveLocalSession: onTerminal && !this.env.has('SSH_CONNECTION') && (own === undefined || own.fromIp === ''),
      scheduler: this.shutdownScheduler,
      clock: systemdClock(this.identity.timezone),
      nowMs: () => this.simulatedDate().getTime(),
      timestamp: (atMs) => this.systemdTimestamp(atMs),
      loggedInUsers: () => sessions.map((session) => ({ uid: session.uid, user: session.user, tty: session.onTerminal ? session.tty : null })),
      setRebootParameter: (value) => {
        if (value === null || value === '') this.vfs.deleteFile(REBOOT_PARAMETER_PATH);
        else this.vfs.writeFile(REBOOT_PARAMETER_PATH, `${value}\n`, 0, 0, 0o022);
      },
      begin: (change) => this.requestPowerChange(change),
    };
  }

  private recordBootAfterSavedOnes(restoreLogs: () => void): void {
    if (this.lifecycle.isPoweredOn()) this.lifecycle.rebootEarlier(USERSPACE_READY_MS);
    const bootedAt = this.lifecycle.bootedAt() ?? this.simulatedDate();
    this.sessionTable?.loseEverySession();
    this.identity.bootId = bootIdFor(`${this.identity.machineId}:${bootedAt.getTime()}`);
    this.logMgr.recordNewBoot({ restoreLogs });
    this.utmpSync?.beginBoot(bootedAt);
  }

  bootFromRestoredDisk(keptRunning: ReadonlySet<string>, restoreLogs?: () => void, settledLogs: readonly string[] = []): void {
    this.setUpMachineId();
    this.serviceJournal?.dispose();
    this.serviceJournal = null;
    this.serviceMgr.bootUnitsThatWereRunning(keptRunning, () => {
      if (restoreLogs === undefined) {
        this.lifecycle.startedEarlier(USERSPACE_READY_MS);
        this.logMgr.recordNewBoot(undefined, settledLogs);
      }
      else this.recordBootAfterSavedOnes(restoreLogs);
      this.portActivityLog?.announceLinksAtBoot(this.hardware.adapters.map((adapter) => adapter.name).filter((name) => this.linkState(name)?.carrier === true));
      this.openServiceJournal();
    });
  }

  resumeSavedLogs(restoreLogs: () => void): void {
    this.logMgr.resumeSavedLogs(restoreLogs);
    const last = this.logMgr.journald.lastRecord();
    if (last === undefined || !this.lifecycle.isPoweredOn()) return;
    const uptimeMs = this.wallNow() - (last.realtimeUsec - last.monotonicUsec) / 1000;
    const earlierMs = uptimeMs - this.lifecycle.uptimeMs();
    this.identity.bootId = last.bootId;
    this.lifecycle.startedEarlier(uptimeMs);
    this.processMgr.startedEarlier(earlierMs);
    this.serviceMgr.startedEarlier(earlierMs);
  }

  openAuditSocketOfJournald(): void {
    const { journald } = this.logMgr;
    const listening = this.serviceMgr.isActive('systemd-journald-audit.socket');
    journald.listenToAudit(listening);
    const audit = journald.settings.setAudit;
    if (audit !== null && listening) this.auditRules.setEnabledFromJournald(audit);
  }

  private auditDaemonBus: IEventBus | null = null;

  private openAuditDaemon(bus: IEventBus, deviceId: string): void {
    this.auditDaemonBus = bus;
    this.auditDaemon?.dispose();
    this.auditDaemon = new LinuxAuditDaemon(bus, deviceId, {
      auditLog: this.auditLog,
      asDaemon: (run) => this.asDaemonOfTheMachine(run),
      rules: this.auditRules,
      vfs: this.vfs,
      serviceMgr: this.serviceMgr,
      configFs: vfsAuditdConfigFs(this.vfs, this.userMgr, (host) => this.resolveHostAddresses(host).length > 0),
      logEnv: {
        execute: (path) => { void this.runNonInteractive(() => this.executeAsync(path)); },
        sendMail: (subject, body, account) => this.deliverLocalMail(account, subject, body),
        changeRunlevel: (level) => {
          this.changeAuditRunlevel(level);
        },
      },
      syslog: (priority, text) => this.auditdSyslog(priority, text),
      interpreter: () => new Interpreter(auditToolHost(this)),
      hostName: () => (this.localDevice as { getHostname?: () => string } | null)?.getHostname?.() ?? 'localhost',
      hostAddress: () => this.primaryIpv4Address(),
      localTime: (seconds) => this.auditStateTime(seconds),
      kernelRelease: () => this.identity.kernel.release,
      loadRules: () => { this.handleAugenrules(['--load']); },
      plugins: {
        listDirectory: (path) => this.vfs.listDirectory(path)?.filter((entry) => entry.inode.type === 'file').map((entry) => entry.name) ?? null,
        spawn: (command, ppid) => this.processMgr.spawn({ command, user: 'root', uid: 0, gid: 0, ppid }).pid,
        isAlive: (pid) => pid > 0 && this.processMgr.get(pid) !== undefined,
        isStopped: (pid) => this.processMgr.get(pid)?.state === 'T',
        changeRunlevel: (level) => this.changeAuditRunlevel(level),
        terminate: (pid) => { this.processMgr.kill(pid, 'SIGKILL', { silent: true }); },
        libcSyslog: (priority, ident, pid, text) => this.logMgr.submitLibcSyslog(priority, ident, pid, text, this.wallNow()),
        runProgram: (pid, command, input) => this.runAuditPluginProgram(pid, command, input),
        sockets: this.localDatagramSockets,
      },
      trapSignals: (pid, signals) => {
        for (const signal of signals) this.processMgr.trapSignal(pid, signal as Signal, () => undefined);
      },
      process: {
        spawn: () => this.processMgr.spawn({ command: '/sbin/auditd', user: 'root', uid: 0, gid: 0, ppid: 1 }).pid,
        exit: (pid) => {
          if (this.processMgr.get(pid) === undefined) return;
          this.processMgr.exit(pid, 0);
          this.processMgr.reap(pid);
        },
      },
    });
  }

  private openServiceJournal(): void {
    this.serviceJournal?.dispose();
    this.auditTrail?.dispose();
    this.serviceJournal = null;
    if (this.bus === null || this.attachedDeviceId === null) return;
    this.serviceJournal = new LinuxServiceJournalProjection(this.bus, this.logMgr, this.attachedDeviceId, (name) => this.serviceMgr.status(name)?.description || `${name}.service`);
    this.auditTrail = new AuditTrailProjection(this.bus, this.auditLog, this.attachedDeviceId, () => this.auditSender(), () => this.controllingTerminal());
    for (const event of this.serviceMgr.takeFirstBootEvents()) {
      if (event.topic === 'linux.service.started' && event.payload.name === 'systemd-journald') this.openAuditSocketOfJournald();
      this.serviceJournal.observe(event);
      if (event.topic === 'linux.service.started' && event.payload.name === 'auditd') this.openAuditDaemon(this.bus, this.attachedDeviceId);
      this.auditTrail.observeService(event);
    }
    if (this.auditDaemonBus === this.bus) this.auditTrail.followServices();
  }

  /**
   * Register the kernel `/proc` entries as generated pseudo-files, so
   * `/proc/version` and `/proc/sys/kernel/*` track the identity model live.
   */
  private randomUuidCounter = 0;

  randomUuid(): string {
    const entropy = `random-uuid:${this.identity.bootId}:${this.wallNow()}:${this.randomUuidCounter++}`;
    return dashedUuid(randomUuidBits(simulatedDigest(entropy)));
  }


  private registerKernelProcFiles(): void {
    this.vfs.mkdirp('/proc/sys/kernel', 0o755, 0, 0);
    const k = () => this.identity.kernel;
    this.vfs.registerGeneratedFile('/proc/version', () => k().toProcVersion());
    this.vfs.registerGeneratedFile('/proc/keys', () => this.keyrings.renderProcKeys());
    this.vfs.registerGeneratedFile('/proc/cmdline', () => `${this.logMgr.kernelCommandLine()}\n`);
    this.vfs.registerGeneratedFile('/proc/sys/kernel/ostype', () => `${k().sysname}\n`);
    this.vfs.registerGeneratedFile('/proc/sys/kernel/osrelease', () => `${k().release}\n`);
    this.vfs.registerWritableGeneratedFile('/proc/sys/kernel/pid_max',
      () => `${this.processMgr.pidMax}\n`,
      (text) => /^\s*\d+\s*$/.test(text) && this.processMgr.setPidMax(Number(text.trim())));
    let threadsMax: number | null = null;
    this.vfs.registerWritableGeneratedFile('/proc/sys/kernel/threads-max',
      () => `${threadsMax ?? Math.floor(this.hardware.memory.totalKib / KIB_PER_THREAD)}\n`,
      (text) => {
        const wanted = Number(text.trim());
        if (!/^\s*\d+\s*$/.test(text) || wanted < MIN_THREADS || wanted > FUTEX_TID_MASK) return false;
        threadsMax = wanted;
        return true;
      });
    this.vfs.registerGeneratedFile('/proc/sys/kernel/version', () => `${k().version}\n`);
    this.vfs.mkdirp('/proc/sys/kernel/random', 0o555, 0, 0);
    this.vfs.registerGeneratedFile('/proc/sys/kernel/random/boot_id', () => `${dashedUuid(this.identity.bootId)}\n`);
    this.vfs.registerGeneratedFile('/proc/sys/kernel/random/uuid', () => `${this.randomUuid()}\n`);
    this.vfs.registerGeneratedFile(KERNEL_HOSTNAME_PATH, () => `${this.currentKernelHostname()}\n`);
    this.vfs.registerWritableGeneratedFile('/proc/sys/kernel/domainname',
      () => `${this.kernelDomainNameValue}\n`,
      (text) => text.replace(/\n$/, '').length <= 64 && (this.setKernelDomainName(text.replace(/\n$/, '')), true));
    // `/proc/modules` est la SOURCE et `lsmod` son lecteur, dans cet
    // ordre : les deux vues ne peuvent donc pas diverger.
    this.vfs.registerGeneratedFile('/proc/modules', () => this.kernelModules.toProcModules());
  }

  private registerSysfsFiles(): void {
    const tree = new SysfsTree(() => this.hardware, {
      rtcSeconds: () => this.realTimeClock.readSeconds(),
      liveMac: (iface) => this.ipNetworkCtx?.getInterfaceInfo(iface)?.mac ?? null,
      liveInterfaces: () => this.ipNetworkCtx?.getInterfaceNames() ?? [],
      liveMtu: (iface) => this.ipNetworkCtx?.getInterfaceInfo(iface)?.mtu ?? null,
      liveLink: (iface) => {
        const info = this.ipNetworkCtx?.getInterfaceInfo(iface);
        if (!info) return null;
        return { carrier: info.isConnected, operUp: info.isUp && info.isConnected };
      },
      liveCounters: (iface) => this.ipNetworkCtx?.getInterfaceInfo(iface)?.counters ?? null,
      liveIfIndex: (iface) => this.ipNetworkCtx?.getIfIndex(iface) ?? null,
    });
    this.registerApparmorFiles();
    for (const leaf of tree.leaves()) {
      const slash = leaf.path.lastIndexOf('/');
      if (slash > 0) this.vfs.mkdirp(leaf.path.slice(0, slash), 0o755, 0, 0);
      this.vfs.registerGeneratedFile(leaf.path, leaf.read, leaf.mode);
    }
    this.registerArpSysctls();
    this.registerNetProcFiles();
  }

  private registerApparmorFiles(): void {
    const directory = '/sys/kernel/security/apparmor';
    const { kernel } = this.appArmor;
    this.vfs.mkdirp(directory, 0o755, 0, 0);
    this.vfs.registerGeneratedFile(`${directory}/profiles`, () => (this.userMgr.currentUid === 0 ? kernel.listing().map(({ name, mode }) => `${name} (${mode})\n`).join('') : ''), 0o444);
    this.vfs.registerWritableGeneratedFile(`${directory}/.remove`, () => '', (text) => kernel.remove(text.replace(/\0$/, ''), this.appArmor.label()) === 0, 0o666);
  }

  private registerArpSysctls(): void {
    const dirs = ['/proc/sys/net/ipv4/conf/all', '/proc/sys/net/ipv4/conf/default', '/proc/sys/net/ipv4/neigh/default'];
    for (const d of dirs) this.vfs.mkdirp(d, 0o755, 0, 0);
    for (const scope of ['all', 'default']) {
      const base = `/proc/sys/net/ipv4/conf/${scope}`;
      this.vfs.registerGeneratedFile(`${base}/arp_announce`, () => '0\n');
      this.vfs.registerGeneratedFile(`${base}/proxy_arp`, () => '0\n');
    }
    for (const a of this.hardware.adapters) {
      const base = `/proc/sys/net/ipv4/conf/${a.name}`;
      this.vfs.mkdirp(base, 0o755, 0, 0);
      this.vfs.registerGeneratedFile(`${base}/arp_announce`, () => '0\n');
      this.vfs.registerGeneratedFile(`${base}/proxy_arp`, () => '0\n');
    }
    const neighDefaults: Array<[string, string]> = [
      ['base_reachable_time_ms', '30000\n'],
      ['gc_thresh1', '128\n'],
      ['gc_thresh2', '512\n'],
      ['gc_thresh3', '1024\n'],
      ['gc_stale_time', '60\n'],
      ['retrans_time_ms', '1000\n'],
      ['mcast_solicit', '3\n'],
      ['ucast_solicit', '3\n'],
    ];
    const neigh = '/proc/sys/net/ipv4/neigh/default';
    for (const [file, value] of neighDefaults) {
      this.vfs.registerGeneratedFile(`${neigh}/${file}`, () => value);
    }
    for (const a of this.hardware.adapters) {
      const base = `/proc/sys/net/ipv4/neigh/${a.name}`;
      this.vfs.mkdirp(base, 0o755, 0, 0);
      for (const [file, value] of neighDefaults) {
        this.vfs.registerGeneratedFile(`${base}/${file}`, () => value);
      }
    }
    this.vfs.registerGeneratedFile('/proc/sys/net/ipv4/arp_cache_size', () => '1024\n');
  }

  private registerNetProcFiles(): void {
    this.vfs.mkdirp('/proc/net', 0o755, 0, 0);
    this.vfs.registerGeneratedFile('/proc/net/arp', () => this.renderProcNetArp());
    this.vfs.registerGeneratedFile('/proc/net/dev', () => this.renderProcNetDev());
  }

  private renderProcNetDev(): string {
    const lignes = [
      'Inter-|   Receive                                                |  Transmit',
      ' face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed',
    ];
    const noms = this.ipNetworkCtx?.getInterfaceNames() ?? [];
    for (const nom of noms.includes('lo') ? noms : [...noms, 'lo']) {
      const info = this.ipNetworkCtx?.getInterfaceInfo(nom);
      if (!info) continue;
      const c = info.counters;
      lignes.push(
        `${padToWidth(nom + ':', 7, 'right')}${padToWidth(String(c.bytesIn), 9, 'right')}`
        + `${padToWidth(String(c.framesIn), 8, 'right')}${padToWidth(String(c.errorsIn ?? 0), 5, 'right')}`
        + '    0    0     0          0         0'
        + `${padToWidth(String(c.bytesOut), 9, 'right')}${padToWidth(String(c.framesOut), 8, 'right')}`
        + `${padToWidth(String(c.errorsOut ?? 0), 5, 'right')}`
        + '    0    0     0       0          0',
      );
    }
    return lignes.join('\n') + '\n';
  }

  private renderProcNetArp(): string {
    const header = 'IP address       HW type     Flags       HW address            Mask     Device\n';
    if (!this.ipNetworkCtx) return header;
    const rows = this.ipNetworkCtx.getNeighborTable().map((n) => {
      const unresolved = n.state === 'FAILED' || n.state === 'INCOMPLETE';
      const flag = unresolved ? '0x0' : n.state === 'PERMANENT' ? '0x6' : '0x2';
      return [
        padToWidth(n.ip, 16),
        padToWidth('0x1', 11),
        padToWidth(flag, 11),
        padToWidth(unresolved ? '00:00:00:00:00:00' : n.mac, 21),
        padToWidth('*', 8),
        n.iface,
      ].join(' ');
    });
    return header + rows.join('\n') + (rows.length > 0 ? '\n' : '');
  }

  /** Tracked set of PIDs currently materialized under /proc as per-pid dirs. */
  private materializedProcPids: Set<number> = new Set();



  private readonly socketDescriptorSignatures = new Map<number, string>();

  private refreshSocketDescriptors(): void {
    const holders = new Set<number>(this.socketDescriptorSignatures.keys());
    for (const entry of this.socketTable?.getAll() ?? []) if (entry.pid !== undefined) holders.add(entry.pid);
    for (const socket of this.localDatagramSockets.rows()) for (const holder of socket.holders) holders.add(holder);
    for (const process of this.processMgr.list()) if ((this.processMgr.get(process.pid)?.openFiles?.length ?? 0) > 0) holders.add(process.pid);
    for (const pid of holders) {
      if (this.processMgr.get(pid) === undefined) {
        this.socketDescriptorSignatures.delete(pid);
        continue;
      }
      const signature = openDescriptors(this.descriptorSourcesFor(pid)).map((descriptor) => `${descriptor.fd}:${descriptor.target}`).join('|');
      if (this.socketDescriptorSignatures.get(pid) === signature) continue;
      this.socketDescriptorSignatures.set(pid, signature);
      if (this.materializedProcPids.has(pid)) this.materializeProcFd(pid);
    }
  }

  taskFacts(): TaskFacts {
    const groupsOf = remembering((user: string) => this.userMgr.getUserGroups(user).map((group) => group.gid));
    return {
      hertz: CLOCK_TICKS_PER_SECOND,
      bootEpochMs: (this.lifecycle.bootedAt() ?? simulationDate()).getTime(),
      pageSizeBytes: PAGE_SIZE_BYTES,
      cpuCount: this.hardware.cpu.logicalCpus,
      totalPages: this.memoryPages(),
      userName: remembering((uid: number) => this.userMgr.getUserByUid(uid)?.username ?? null),
      groupName: remembering((gid: number) => this.userMgr.getGroupByGid(gid)?.name ?? null),
      supplementaryGroups: (info) => groupsOf(info.user),
      loginUid: (pid) => this.auditAttrs(pid).loginuid,
      cgroupOf: (pid) => this.cgroupPathFor(pid),
      exeOf: (pid) => exeLinkOf(this.processLinkSources(), pid),
      environOf: (info) => this.environReadableBy(info) ? environText(info.environ, ' ') : null,
      labelOf: () => 'unconfined',
      foregroundGroupOf: (info) => info.sid,
    };
  }

  private environReadableBy(info: ProcessInfo): boolean {
    const viewer = this.userMgr.currentUid;
    return viewer === 0 || viewer === info.uid;
  }

  taskOf(pid: number): ProcessTask | null {
    const info = this.processMgr.get(pid);
    return info === undefined ? null : buildTask(info, this.taskFacts());
  }

  /** Materialize /proc/<pid>/ for every live process, drop entries for dead
   *  PIDs. Each entry exposes generated `status`, `cmdline`, `comm`, `stat`
   *  files driven live from the process manager. */
  private procVersion = -1;
  private readonly refreshProcTree = (): void => {
    if (this.procVersion !== this.processMgr.tableVersion) this.syncProcPids();
  };

  private syncProcPids(): void { this.appArmor.unmediated(() => this.materializeProcesses()); }

  private materializeProcesses(): void {
    this.procVersion = this.processMgr.tableVersion;
    const live = new Set(this.processMgr.list().map((p) => p.pid));
    for (const pid of [...this.materializedProcPids]) {
      if (!live.has(pid)) {
        try {
          this.vfs.rmrf(`/proc/${pid}`);
        } catch { /* ignore */ }
        this.materializedProcPids.delete(pid);
      }
    }
    // Add new.
    for (const pid of live) {
      if (this.materializedProcPids.has(pid)) continue;
      this.vfs.mkdirp(`/proc/${pid}`, 0o555, 0, 0);
      this.vfs.registerGeneratedFile(`/proc/${pid}/comm`, () => {
        const p = this.processMgr.get(pid);
        return p ? `${kernelComm(p.comm)}\n` : '';
      });
      this.vfs.registerGeneratedFile(`/proc/${pid}/cmdline`, () => {
        const task = this.taskOf(pid);
        return task === null ? '' : renderProcPidCmdline(task, this.processMgr.get(pid)?.command ?? '', this.processMgr.get(pid)?.titled);
      });
      this.vfs.registerGeneratedFile(`/proc/${pid}/status`, () => {
        const task = this.taskOf(pid);
        return task === null ? '' : renderProcPidStatus(task, this.umask, rlimitOf(this.linuxProcess(pid)?.rlimits ?? defaultRlimits(), 'sigpending').hard);
      });
      this.vfs.registerGeneratedFile(`/proc/${pid}/stat`, () => {
        const task = this.taskOf(pid);
        return task === null ? '' : renderProcPidStat(task, task.rssPages);
      });
      this.vfs.registerGeneratedFile(`/proc/${pid}/statm`, () => {
        const task = this.taskOf(pid);
        return task === null ? '' : renderProcPidStatm(task, PAGE_SIZE_BYTES / 1024);
      });
      this.vfs.registerGeneratedFile(`/proc/${pid}/mounts`, () => this.mountTable.toProcMounts());
      this.vfs.mkdirp(`/proc/${pid}/attr`, 0o555, 0, 0);
      this.vfs.registerGeneratedFile(`/proc/${pid}/attr/current`, () => `${this.appArmor.describeProcess(this.linuxProcess(pid)?.securityLabel ?? null, pid)}\n`, 0o666);
      this.vfs.registerGeneratedFile(`/proc/${pid}/environ`, () => {
        const p = this.processMgr.get(pid);
        return p === undefined || !this.environReadableBy(p) ? '' : environText(p.environ, '\0', '\0');
      }, 0o400);
      const owner = this.processMgr.get(pid);
      if (owner !== undefined) this.vfs.chown(`/proc/${pid}`, owner.uid, owner.gid);
      for (const [name, content] of INITIAL_USER_NAMESPACE_FILES) {
        this.vfs.registerGeneratedFile(`/proc/${pid}/${name}`, () => content);
        if (owner !== undefined) this.vfs.chown(`/proc/${pid}/${name}`, owner.uid, owner.gid);
      }
      if (owner !== undefined) this.vfs.chown(`/proc/${pid}/environ`, owner.uid, owner.gid);
      this.vfs.registerGeneratedFile(`/proc/${pid}/maps`, () => this.procPidMaps(pid), 0o400);
      if (owner !== undefined) this.vfs.chown(`/proc/${pid}/maps`, owner.uid, owner.gid);
      this.vfs.registerGeneratedFile(`/proc/${pid}/wchan`, () => {
        const task = this.taskOf(pid);
        return task === null || task.wchanName === '-' ? '0' : task.wchanName;
      });
      this.vfs.registerGeneratedFile(`/proc/${pid}/loginuid`, () => {
        const a = this.auditAttrs(pid);
        return `${a.loginuid}\n`;
      });
      this.vfs.registerGeneratedFile(`/proc/${pid}/oom_score`, () => {
        const process = this.linuxProcess(pid);
        return process === undefined ? '' : `${oomScoreOf(process.oomScoreAdj, residentPagesOf(process), this.memoryPages())}\n`;
      });
      this.vfs.registerWritableGeneratedFile(`/proc/${pid}/oom_score_adj`,
        () => `${this.linuxProcess(pid)?.oomScoreAdj ?? 0}\n`,
        (text) => /^\s*[-+]?\d+\s*$/.test(text) && setOomScoreAdjust(this.userMgr.currentUid, this.linuxProcess(pid), Number(text)) === null,
        0o644, owner?.uid, owner?.gid);
      this.vfs.registerGeneratedFile(`/proc/${pid}/limits`, () => {
        const process = this.linuxProcess(pid);
        return process === undefined ? '' : renderProcPidLimits(process.rlimits);
      });
      this.vfs.registerGeneratedFile(`/proc/${pid}/sessionid`, () => {
        const a = this.auditAttrs(pid);
        return `${a.sessionid}\n`;
      });
      this.vfs.registerGeneratedFile(`/proc/${pid}/cgroup`, () => {
        return `0::${this.cgroupPathFor(pid)}\n`;
      });
      this.vfs.registerGeneratedFile(`/proc/${pid}/sched`, () => {
        const p = this.processMgr.get(pid);
        if (!p) return '';
        // Real /proc/<pid>/sched has no "nice" field — the kernel exposes
        // it as `prio` (120+nice for SCHED_OTHER) instead.
        return [
          `${p.comm} (${p.pid}, #threads: ${p.numThreads ?? 1})`,
          '-------------------------------------------------------------------',
          `policy                                      : ${schedulingClass(p.schedPolicy ?? 'SCHED_OTHER')}`,
          `prio                                        : ${p.rtPriority ? 99 - p.rtPriority : 120 + p.nice}`,
          '',
        ].join('\n');
      });
      this.vfs.registerGeneratedFile(`/proc/${pid}/mounts`, () => this.mountTable.toProcMounts());
      this.vfs.registerGeneratedFile(`/proc/${pid}/mountinfo`, () => this.mountTable.toMountInfo());
      this.materializeProcExe(pid);
      this.materializeProcLinks(pid);
      this.materializeProcFd(pid);
      this.materializedProcPids.add(pid);
    }
    this.refreshSocketDescriptors();
    // `/proc/self` designe le processus COURANT, pas le shell de la
    // session : un sous-shell ou l'enfant de `nice` doit s'y retrouver.
    // Le lien etait pose une fois avec le PID du shell, et les fichiers
    // enregistres sous `/proc/self/` ne resolvaient meme pas — c'est par
    // `/proc/self` qu'un script lit son propre processus.
    this.vfs.registerGeneratedSymlink('/proc/self', () => String(this.currentBashPid()), 0, 0);
  }

  /**
   * `/proc/<pid>/exe` — the symlink to the running executable.
   *
   * The kernel keeps the inode open, so the process survives the file
   * being unlinked and the link target grows a ` (deleted)` suffix — the
   * one place an operator can see that the binary on disk is gone while
   * the daemon is still serving (docs/PRD-Pannes.md §F5.10). The suffix
   * is recomputed on every read rather than stamped once, because
   * restoring the binary must make it disappear again.
   */
  private procPidMaps(pid: number): string {
    const p = this.processMgr.get(pid);
    if (p === undefined || p.addressLayout === undefined) return '';
    const exe = exeLinkOf(this.processLinkSources(), pid) ?? '';
    return renderMaps(addressRegions(p.vsize ?? 0, p.addressLayout), {
      exe, exeInode: this.vfs.resolveInode(exe)?.id ?? 0,
      lib: LIBC_PATH, libInode: this.vfs.resolveInode(LIBC_PATH)?.id ?? 0,
    });
  }

  private materializeProcExe(pid: number): void {
    const p = this.processMgr.get(pid);
    const sources = this.processLinkSources();
    const initial = exeLinkOf(sources, pid);
    if (!p || initial === null) return;
    this.vfs.registerGeneratedSymlink(`/proc/${pid}/exe`, () => this.exeLinkText(exeLinkOf(sources, pid) ?? initial), p.uid, p.gid);
  }

  procExeLinkText(pid: number): string | null {
    const exe = exeLinkOf(this.processLinkSources(), pid);
    return exe === null ? null : this.exeLinkText(exe);
  }

  private exeLinkText(exe: string): string {
    return this.vfs.exists(exe) ? exe : `${exe} (deleted)`;
  }

  private materializeProcLinks(pid: number): void {
    const p = this.processMgr.get(pid);
    if (!p) return;
    const sources = this.processLinkSources();
    this.vfs.registerGeneratedSymlink(`/proc/${pid}/cwd`, () => cwdLinkOf(sources, pid) ?? '/', p.uid, p.gid);
    this.vfs.registerGeneratedSymlink(`/proc/${pid}/root`, () => rootLinkOf(sources, pid) ?? '/', p.uid, p.gid);
  }

  private readonly directoriesBehindBackgroundSubshells: string[] = [];

  private beginBackgroundSubshell(label: string): number {
    const c = this.ctx();
    const proc = this.processMgr.spawn({
      command: label, comm: 'bash', user: this.userMgr.currentUser, uid: c.uid, gid: c.gid,
      ppid: this.currentBashPid(), tty: this.controllingTerminal(), cwd: this.cwd,
    });
    this.jobTable.add(proc.pid, `${label} &`);
    this.directoriesBehindBackgroundSubshells.push(this.cwd);
    this.waitScopes.push(0);
    this.bashPids.push(proc.pid);
    return proc.pid;
  }

  private endBackgroundSubshell(
    pid: number, outcome: { cwd: string; image: readonly string[] | null; output: readonly TimedOutput[]; exitCode: number; parked: boolean },
  ): void {
    const seconds = this.waitScopes.pop() ?? 0;
    this.bashPids.pop();
    this.processMgr.replaceImage(pid, this.vfs.normalizePath(outcome.cwd, this.cwd), outcome.image);
    this.cwd = this.directoriesBehindBackgroundSubshells.pop() ?? this.cwd;
    const job = this.jobTable.findByPid(pid);
    if (job === undefined) return;
    job.exitCode = outcome.exitCode;
    job.durationMs = outcome.parked ? FOREVER_MS : Math.round(seconds * 1000);
    job.completesAt = this.currentTime() + job.durationMs;
    this.jobTable.output.add(pid, outcome.output, job.completesAt);
  }

  private holdDescriptorsOfBackgroundJob(pid: number, commandLine: string): void {
    const typed = simpleTokenize(commandLine.replace(/^nohup\s+/, ''));
    const { argv, stdinPath, stdoutPath, stderrPath, stderrAppend } = splitRedirections(typed[0] === 'sudo' ? sudoRunCommand(typed.slice(1)) : typed);
    const absolute = (path: string): string => this.vfs.normalizePath(path, this.cwd);
    if (stdinPath !== undefined) this.processMgr.redirectStandardStream(pid, 0, absolute(stdinPath), 'r');
    if (stdoutPath !== undefined) this.processMgr.redirectStandardStream(pid, 1, absolute(stdoutPath), 'w');
    if (stderrPath !== undefined) this.processMgr.redirectStandardStream(pid, 2, absolute(stderrPath), stderrAppend ? 'a' : 'w');
    if (basenameOf(argv[0] ?? '') !== 'tail' || !argv.some((word) => /^-[A-Za-z]*[fF]|^--follow/.test(word))) return;
    for (const word of argv.slice(1)) {
      if (word.startsWith('-')) continue;
      const path = absolute(word);
      if (this.vfs.getType(path) === 'file') this.processMgr.openFile(pid, path, 'r');
    }
  }

  pathScript(name: string): string | null {
    if (name === '' || name.includes('/')) return null;
    const searchPath = this.commandEnvironment().PATH ?? '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';
    if (!searchPath.split(':').some((directory) => this.vfs.getType(this.vfs.normalizePath(`${directory === '' ? '.' : directory}/${name}`, this.cwd)) === 'file')) return null;
    const resolved = this.isKnownCommand(name) ? this.fileInPlaceOf(name) : this.resolveExecutablePath(name, searchPath);
    if (resolved === null) return null;
    return this.holdsScript(resolved, this.vfs.readFile(resolved) ?? '') ? resolved : null;
  }

  private isKnownCommand(name: string): boolean {
    return STANDARD_BIN_PATHS[name] !== undefined || this.knownCommandSet().has(name);
  }

  private fileInPlaceOf(command: string): string | null {
    if (SHELL_CATALOG.builtin(command) !== undefined) return null;
    const directories = (this.commandEnvironment().PATH ?? CONFSTR_CS_PATH).split(':');
    const path = directories.map((directory) => this.vfs.normalizePath(`${directory === '' ? '.' : directory}/${command}`, this.cwd))
      .find((candidate) => this.vfs.getType(candidate) === 'file' && this.mayExecute(candidate));
    if (path === undefined) return null;
    const content = this.vfs.readFile(path) ?? '';
    const shipped = shippedCommandAt(path, content);
    return shipped === command || (shipped === null && !this.holdsScript(path, content)) ? null : path;
  }

  launchFromShell(name: string): { readonly output: string; readonly exitCode: number } | null {
    const searched = this.environmentOfCommand().PATH ?? '';
    const hashed = this.shellMemory.hashed.searching(searched);
    const known = hashed.use(name);
    if (known !== undefined) {
      const absolute = this.vfs.normalizePath(known, this.cwd);
      if (this.vfs.exists(absolute)) return null;
      return { output: `bash: ${known}: ${this.vfs.absenceOf(absolute)}`, exitCode: this.vfs.path(absolute).absenceErrno() === 'ENOENT' ? 127 : 126 };
    }
    const path = this.resolveExecutablePath(name, searched);
    if (path !== null) hashed.remember(name, path, 1);
    return null;
  }

  resolveExecutablePath(name: string, searchPath?: string): string | null {
    const files = new CommandResolver(this.shellIntrospection(searchPath))
      .resolveAll(name, { forcePath: true })
      .filter((candidate) => candidate.kind === 'file');
    return (files.find((candidate) => this.mayExecute(candidate.path ?? '')) ?? files[0])?.path ?? null;
  }

  processLinkSources(): ProcessLinkSources {
    return {
      subject: (pid) => {
        const process = this.processMgr.get(pid);
        if (process === undefined) return undefined;
        return { pid, uid: process.uid, exe: process.exe, cwd: pid === this.currentBashPid() ? this.cwd : process.cwd };
      },
      descriptorSources: (pid) => this.descriptorSourcesFor(pid),
      resolveExecutable: (name) => this.resolveExecutablePath(name),
      canonicalPath: (path) => this.vfs.realpath(path, '/', false) ?? path,
    };
  }

  /** `/proc/<pid>/fd/` — stdin/stdout/stderr, any `OSProcess.openFiles`,
   *  and one entry per socket this process owns in the `SocketTable`
   *  (`socket:[<id>]`, the same id `/proc/net/{tcp,udp}` renders as the
   *  inode column) — the seam that lets `ss`/`/proc/net/tcp`/`/proc/pid/fd`
   *  agree on a single socket's identity instead of rendering it three
   *  independent ways. */
  private materializeProcFd(pid: number): void {
    const p = this.processMgr.get(pid);
    if (!p) return;
    const fdDir = `/proc/${pid}/fd`;
    if (this.vfs.exists(fdDir)) this.vfs.rmrf(fdDir);
    this.vfs.mkdirp(fdDir, 0o500, p.uid, p.gid);
    // La numérotation vient de `openDescriptors`, pas d'ici : c'est la même
    // que celle que compte `RLIMIT_NOFILE`, donc les deux ne peuvent pas
    // diverger (§F9.3).
    for (const d of openDescriptors(this.descriptorSourcesFor(pid))) {
      const link = `${fdDir}/${d.fd}`;
      this.vfs.createSymlink(link, d.target, p.uid, p.gid, descriptorLinkMode(d));
      if (d.file?.description !== undefined) this.vfs.linkToOpenFile(link, d.file.description.inode.id);
    }
  }

  refreshProcDescriptors(pid: number): void {
    if (this.materializedProcPids.has(pid)) this.materializeProcFd(pid);
    else this.syncProcPids();
  }

  /** Les trois sources de descripteurs d'un processus, pour ce module. */
  descriptorSourcesFor(pid: number): DescriptorSources {
    const p = this.processMgr.get(pid);
    return {
      pid,
      tty: p?.tty,
      openFiles: p?.openFiles,
      socketIds: [
        ...(this.socketTable === null ? [] : socketIdsOwnedBy(this.socketTable, this.tcpStackOfHost(), this.socketProcesses(), pid)),
        ...this.localDatagramSockets.inodesHeldBy(pid),
      ],
    };
  }

  socketNameOf(protocol: 'tcp' | 'udp', localPort: number): string {
    return socketName(this.socketTable?.findByLocalPort(localPort, protocol)?.id ?? 0);
  }

  descriptorCountOf(pid: number): number {
    return descriptorCount(this.descriptorSourcesFor(pid));
  }

  /** Le processus rsyslog vivant, celui qui tient les journaux ouverts. */
  private rsyslogProcess(): (import('../os/OSProcess').OSProcess) | undefined {
    const info = this.processMgr.list().find((p) => /^(rsyslogd?|syslogd)$/.test(p.comm));
    return info as unknown as import('../os/OSProcess').OSProcess | undefined;
  }

  private showDescriptorsOf(process: import('../os/OSProcess').OSProcess | undefined): void {
    if (process !== undefined && this.materializedProcPids.has(process.pid)) this.materializeProcFd(process.pid);
  }

  auditAttributesOf(pid: number): { loginuid: number; sessionid: number } {
    return this.auditAttrs(pid);
  }

  private auditAttrs(pid: number): { loginuid: number; sessionid: number } {
    const owner = this.sessionOwning(pid);
    if (owner === undefined) return { loginuid: AUDIT_UNSET, sessionid: AUDIT_UNSET };
    return { loginuid: owner.uid, sessionid: owner.auditId > 0 ? owner.auditId : AUDIT_UNSET };
  }

  private sessionOwning(pid: number): LoginSession | undefined {
    const sessions = this.sessionTable?.list() ?? [];
    let current = pid;
    for (let hops = 0; hops < 64; hops++) {
      const owner = sessions.find((session) => session.shellPid === current || session.sshdPid === current);
      if (owner !== undefined) return owner;
      const parent = this.processMgr.get(current)?.ppid;
      if (parent === undefined || parent === 0 || parent === current) return undefined;
      current = parent;
    }
    return undefined;
  }

  private logRateLimitOf(serviceName: string | undefined): { logRateLimitIntervalUsec?: number; logRateLimitBurst?: number } {
    const unit = serviceName === undefined ? undefined : this.serviceMgr.status(serviceName) ?? undefined;
    return unit === undefined ? {} : { logRateLimitIntervalUsec: unit.logRateLimitIntervalUsec, logRateLimitBurst: unit.logRateLimitBurst };
  }

  cgroupPathFor(pid: number): string {
    const scope = this.scopeOf(pid);
    if (scope !== null) return scope;
    const a = this.auditAttrs(pid);
    if (a.loginuid !== 4294967295 && a.sessionid !== 4294967295) {
      return `/user.slice/user-${a.loginuid}.slice/${sessionScopeOf(String(a.sessionid))}`;
    }
    const p = this.processMgr.get(pid);
    if (!p) return '/';
    if (p.serviceName) return this.serviceMgr.controlGroupOf(p.serviceName);
    if (p.pid === 1) return '/init.scope';
    if (isKernelThread(p)) return '/';
    const daemonUnit = DAEMON_UNITS[p.comm];
    if (daemonUnit !== undefined) return this.serviceMgr.controlGroupOf(daemonUnit);
    return '/system.slice';
  }


  /**
   * Register `/proc/cpuinfo`, `/proc/meminfo` and `/proc/uptime` as generated
   * pseudo-files. Each is produced on read from the live model, so the procfs
   * can never drift from `lscpu` / `free` / `uptime` — it stays coherent
   * whether the hardware is swapped via {@link setHardware} or its fields are
   * mutated in place, exactly like a real kernel procfs.
   */
  private registerHardwareProcFiles(): void {
    this.vfs.registerGeneratedFile('/proc/cpuinfo', () => this.hardware.cpu.toProcCpuinfo());
    this.vfs.registerGeneratedFile('/proc/meminfo', () => this.hardware.memory.toProcMeminfo());
    this.vfs.registerGeneratedFile('/proc/swaps', () => renderProcSwaps(this.hardware.memory));
    this.vfs.createSymlink('/proc/mounts', 'self/mounts', 0, 0);
    this.vfs.createSymlink('/etc/mtab', '../proc/self/mounts', 0, 0);
    this.vfs.registerGeneratedFile('/proc/uptime', () => {
      const up = (Math.floor(this.lifecycle.uptimeMs() / 10) / 100).toFixed(2);
      return `${up} ${up}\n`;
    });
    this.vfs.registerGeneratedFile('/proc/locks', () => this.renderProcLocks());
    this.vfs.registerGeneratedFile('/proc/loadavg',
      () => renderProcLoadavg(loadSnapshot(this.processMgr)));
    this.vfs.registerGeneratedFile('/proc/stat', () => renderProcStat(
      this.processMgr, this.hardware.cpu.logicalCpus,
      this.lifecycle.uptimeSeconds(), this.lifecycle.bootedAt() ?? simulationDate()));
  }

  /**
   * Re-spec the host's hardware. Swapping the reference is enough: the procfs
   * pseudo-files generate from `this.hardware` on every read, so `lscpu`,
   * `free`, `nproc` and `/proc/*` all stay coherent. Called by
   * `LinuxMachine.setHardware`.
   */
  setHardware(profile: HardwareProfile): void {
    this.hardware = profile;
    this.registerSysfsFiles();
  }

  /**
   * Attach the owning device's event bus so the process table and
   * service layer publish deviceId-scoped domain events.
   */
  attachEventBus(bus: IEventBus, deviceId: string): void {
    this.bus = bus;
    this.attachedDeviceId = deviceId;
    this.processMgr.attachBus(bus, deviceId);
    this.serviceMgr.setConditionHost(() => managerConditionHost(this, this.serviceMgr.managerEnvironment()));
    this.serviceMgr.attachBus(bus, deviceId);
    this.userMgr.attachBus(bus, deviceId);
    this.supervisor?.dispose();
    this.supervisor = new LinuxServiceSupervisor(bus, this.serviceMgr, deviceId, (seconds, run) => this.unitTimers.after(seconds, run));
    this.logMgr.attachBus(bus, deviceId);
    this.openServiceJournal();
    this.userMgr.attachToolEnvironment(this.shadowToolEnvironment());
    this.fsAuditProjection?.dispose();
    this.fsAuditProjection = new FileSystemAuditProjection(bus, this.auditRules, deviceId);
    this.serviceMgr.registerConfigCheck('auditd', () => this.checkAuditdConfig(), { checksOnReload: false });
    // §F9.3 — les fichiers que rsyslog tient ouverts sont des descripteurs
    // DU PROCESSUS rsyslog. Le puits les y pose, donc `/proc/<pid>/fd`,
    // `lsof` et `RLIMIT_NOFILE` lisent une seule table.
    this.logMgr.attachDescriptorSink({
      open: (file) => {
        const holder = this.rsyslogProcess();
        const descriptor = holder?.addOpenFile(file.path, 'a', file.description);
        this.showDescriptorsOf(holder);
        return {
          descriptor,
          close: () => {
            if (descriptor !== undefined) holder?.closeOpenFile(descriptor);
            this.showDescriptorsOf(holder);
          },
        };
      },
    });
    if (this.auditDaemonBus !== bus) this.openAuditDaemon(bus, deviceId);
    this.auditTrail?.followServices();
    // Keep the PAM password-policy config files coherent with the policy
    // model, reactively (pwquality.conf / login.defs / faillock.conf).
    this.iamPolicyFiles?.dispose();
    this.iamPolicyFiles = new IamPolicyFilesProjection(bus, this.userMgr, deviceId);
    // Keep the socket table coherent with the service layer: a service's
    // listening ports are bound on start and released on stop.
    this.servicePortProjection?.dispose();
    this.portActivityLog?.dispose();
    if (this.socketTable) {
      // Log port activity *before* the port projection runs its initial
      // reconcile, so boot-time binds are recorded too.
      this.portActivityLog = new PortActivityLogProjection(bus, this.logMgr, deviceId, {
        sshdPid: () => this.serviceMgr.status('ssh')?.mainPid ?? this.processMgr.list({ comm: 'sshd' })[0]?.pid,
        networkdPid: () => (this.serviceMgr.isActive('systemd-networkd') ? this.processMgr.pidof('systemd-networkd')[0] : undefined),
        link: (portName) => this.linkState(portName),
        nic: (portName) => {
          const adapter = this.hardware.adapters.find((candidate) => candidate.name === portName);
          return adapter === undefined ? null : { driver: adapter.driver, speedMbps: adapter.speedMbps };
        },
      });
      this.servicePortProjection = new ServicePortProjection(
        bus, deviceId, this.socketTable, this.serviceMgr,
      );
      // Un bus peut être rattaché après l'amorçage : les serveurs déjà
      // déclarés doivent survivre au remplacement de la projection.
      for (const [unit, server] of this.pendingSocketServers) {
        this.servicePortProjection.registerServer(unit, server);
      }
      // Le constructeur s'est déjà réconcilié, mais sans connaître les
      // serveurs : un service déjà actif à cet instant n'aurait ouvert
      // aucun port. On repasse une fois les serveurs déclarés.
      if (this.pendingSocketServers.size > 0) this.servicePortProjection.reconcile();
    }
    // Keep the /etc identity files coherent when the identity model changes.
    this.identityFilesUnsub?.();
    this.identityFilesUnsub = bus.subscribe(
      'host.identity.changed',
      () => this.seedIdentityFiles(),
    );
    // Rebuild NSS with bus-aware invalidation. Re-use the same files
    // source so the privileged-uid check still points at this executor.
    this.nss.dispose();
    (this as { nss: NameServiceSwitch }).nss = new NameServiceSwitch(
      this.vfs,
      new Map<string, INssSource>([
        ['files',   this.filesNss],
        ['dns',     this.dnsNss],
        ['systemd', this.systemdNss],
      ]),
      bus,
      deviceId,
    );
    this.nss.seedConfigIfMissing();
  }

  /** Set the network context for ip command support */
  setIpNetworkContext(ctx: IpNetworkContext): void {
    this.ipNetworkCtx = ctx;
    this.registerSysfsFiles();
  }

  private rsyncHost(offeredPassword: string | undefined, stdin: string | undefined, terminal: SshKeygenTerminal | null): RsyncClientHost {
    const environment = this.commandEnvironment();
    const uid = this.userMgr.currentUid;
    const { currentUser, currentGid } = this.userMgr;
    const user = new SshUserContext(currentUser, uid, currentGid, this.userMgr.processGroups().map((group) => group.gid), this.sshHomeDir());
    const io: ITerminalIO | null = terminal === null ? null : { writeLine: (text) => terminal.print(text), readInput: (prompt, secret) => terminal.ask(prompt, secret) };
    return {
      station: {
        fs: new PermissionCheckingFSDecorator(new LinuxSftpFSAdapter(this.vfs, uid, currentGid, (path) => this.unixFileDevice(path)), user), cwd: this.cwd, isRoot: uid === 0, uid, umask: this.umask,
        accounts: accountsOf(this.userMgr), module: null, home: environment.HOME ?? null, nowSeconds: () => Math.floor(this.simulatedDate().getTime() / 1000),
      },
      pid: this.currentPid(), environment, standardInput: stdin,
      timestamp: (seconds) => this.rsyncTimestamp(seconds),
      remoteShell: async ([program, ...shellArguments], login, host, remoteCommand) => {
        if (program !== 'ssh' && program !== '/usr/bin/ssh') {
          return { kind: 'refused', lines: [`rsync: [sender] Failed to exec ${program}: No such file or directory (2)`], exitCode: 127 };
        }
        const connection = await this.connectTransferSession(
          { sshArguments: [...shellArguments, login === null ? host : `${login}@${host}`], password: offeredPassword, verbose: false, remoteCommand, io }, '', false);
        return connection;
      },
      dial: (host, port) => dialRsyncDaemon((this.localDevice as { getTcpStack(): TcpStack }).getTcpStack(), (name) => this.resolvedHost(name), (name) => this.lookupFailure(name), host, port),
      askPassword: async () => (terminal === null ? offeredPassword ?? '' : terminal.ask('Password: ', true)),
    };
  }

  localCtime(epochMs: number): string {
    return formatCtime(new Date(epochMs), this.localZone());
  }

  rsyncTimestamp(seconds: number): string {
    const at = ZonedDate.in(seconds * 1000, this.localZone());
    const two = (value: number): string => String(value).padStart(2, '0');
    return `${at.getFullYear()}/${two(at.getMonth() + 1)}/${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())}`;
  }

  rsyncDaemon: LinuxRsyncDaemon | null = null;

  async runRsyncAsync(
    args: string[], offeredPassword?: string, stdin?: string, terminal: SshKeygenTerminal | null = null,
  ): Promise<{ output: string; exitCode: number; stderr?: string }> {
    if (args.some((word) => /^--(daemon|config(=.*)?|dparam(=.*)?|no-detach|detach)$/.test(word))) return this.startRsyncDaemon(args);
    const { chunks, exitCode } = await runRsync(args.map((word) => this.expandTilde(word)), this.rsyncHost(offeredPassword, stdin, terminal));
    if (terminal !== null) {
      const shown = chunks.map(({ text }) => text).join('').replace(/\n$/, '');
      if (shown !== '') terminal.print(shown);
      return { output: '', exitCode };
    }
    const textOf = (fd: 1 | 2): string => chunks.filter((chunk) => chunk.fd === fd).map(({ text }) => text).join('').replace(/\n$/, '');
    const stderr = textOf(2);
    return { output: textOf(1), exitCode, ...(stderr === '' ? {} : { stderr }) };
  }

  rsyncOnTerminal(args: readonly string[]): TerminalProgram | null {
    if (!args.some((word) => hostSpecificationOf(word) !== null)) return null;
    return async (terminal) => {
      this.lastExitCode = (await this.runRsyncAsync([...args], undefined, undefined, terminal)).exitCode;
    };
  }

  private startRsyncDaemon(args: readonly string[]): { output: string; exitCode: number; stderr?: string } {
    const request = parseRsyncDaemonArguments(args);
    if ('output' in request) return request;
    const refused = (stderr: string, exitCode: number): { output: string; exitCode: number; stderr: string } => ({ output: '', stderr, exitCode });
    const port = request.port ?? RSYNC_PORT;
    if (this.userMgr.currentUid !== 0 && port < 1024) return refused(`rsync: [Receiver] bind() failed: Permission denied (13) (address-family 2)\n${exitLine(10, 'socket.c(597)', 'Receiver')}`, 10);
    const configuration = this.vfs.normalizePath(request.config ?? RSYNCD_CONF, this.cwd);
    if (this.rsyncDaemon === null || this.vfs.readFile(configuration) === null) return refused(`Failed to parse config file: ${configuration}\n${exitLine(1, 'clientserver.c(1295)', 'Receiver')}`, 1);
    const { pid } = this.processMgr.spawn({ command: `rsync ${args.join(' ')}`, exe: '/usr/bin/rsync', user: this.userMgr.currentUser, uid: this.userMgr.currentUid, gid: this.userMgr.currentGid, ppid: 1 });
    const failure = this.rsyncDaemon.listen(port, configuration, request.port, { pid, processName: 'rsync' }, () => pid);
    if (failure !== null) {
      this.processMgr.reap(pid);
      return failure === 'bind' ? { output: '', exitCode: 0 } : refused(failure, 1);
    }
    this.processMgr.whenGone(pid, () => this.rsyncDaemon?.stop(port));
    return { output: '', exitCode: 0 };
  }

  private transferWireOptions(args: string[]): TransferWireOptions {
    const identities: string[] = [];
    const optionValues: string[] = [];
    let port = 22;
    const pIdx = args.indexOf('-P');
    if (pIdx >= 0 && args[pIdx + 1]) {
      const parsed = Number(args[pIdx + 1]);
      if (Number.isFinite(parsed) && parsed > 0) port = parsed;
    }
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '-o' && args[i + 1]) {
        optionValues.push('-o', args[i + 1]);
        const portOption = /^Port[=\s]+(\d+)$/i.exec(args[i + 1]);
        if (portOption) port = Number(portOption[1]);
        i++;
      } else if (args[i] === '-i' && args[i + 1]) {
        identities.push(this.vfs.normalizePath(args[i + 1], this.cwd));
        i++;
      }
    }
    const values = sshOptionValues(optionValues);
    return {
      port,
      identities,
      certificateFiles: everySshOption(values, 'certificatefile').map((file) => this.vfs.normalizePath(file, this.cwd)),
      ...(firstSshOption(values, 'revokedhostkeys') === undefined ? {} : { revokedHostKeys: this.vfs.normalizePath(firstSshOption(values, 'revokedhostkeys')!, this.cwd) }),
      strict: parseStrictHostKeyChecking((firstSshOption(values, 'stricthostkeychecking') ?? '').split(/\s+/)[0]?.toLowerCase() || null) ?? 'accept-new',
      authentication: sshClientAuthentication(values),
      algorithms: sshClientAlgorithms(values),
    };
  }

  private unreachableWithoutAddress(host: string, port: number): string {
    return `ssh: connect to host ${host} port ${port}: Network is unreachable`;
  }

  /**
   * Real-wire counterpart to `runSshTransport`, reached only when the
   * caller offers a real password (`sshpass -p <pw> scp|sftp ...`) —
   * `LinuxMachine` routes that specific invocation through the async
   * network-command path, since opening a genuine authenticated
   * `SshSession` requires `await`, which the synchronous `execute()`
   * pipeline `runSshTransport` normally runs under cannot provide.
   *
   * Audit 03, MAJEUR §4: when a real credential is available, the
   * transfer now goes through a real `SshSession` + `SshSftpChannel`
   * (`WireSftpFileSystem`) instead of the direct VFS-to-VFS copy —
   * bytes actually cross `TcpSocket.send()`/`Port`/`Cable`.
   *
   * Quand un `tcpConnector` existe et que la session filaire n'aboutit
   * pas, le transfert est REFUSÉ : le repli sur
   * `resolveRemoteSftpFs`/`resolveRemoteSftpFsFromDevice` ne sert plus
   * qu'aux contextes sans pile TCP injectée, où aucune session ne peut
   * s'ouvrir. Réparer une authentification échouée par une copie
   * mémoire ferait arriver un fichier qui n'a jamais voyagé.
   */
  /**
   * Run a script form under `sudo`: the sudoers verdict first, in the
   * same words the registry runner uses, then the async twin with the
   * user switched to root and restored whatever happens. Without this,
   * `sudo bash script.sh` stayed on the synchronous dispatch and a
   * network command inside the file answered `command not found`.
   */
  private async runScriptElevated(
    effective: string[],
    run: (input: string | undefined) => Promise<{ output: string; exitCode: number; stderr?: string }> | null,
    lead: SudoLead,
    standardInput: string | undefined,
  ): Promise<{ output: string; exitCode: number; stderr?: string }> {
    this.noteSudoExec(['sudo', ...effective]);
    const { runas: targetUser, readsPassword } = lead;
    const admission = this.admitSudo(effective[0], effective.slice(1), targetUser, readsPassword ? standardInput ?? null : null, lead);
    if (admission.refusal !== null) return admission.refusal;
    this.addPamEnvironment(admission.environment());
    const um = this.userMgr;
    const saved = { user: um.currentUser, uid: um.currentUid, gid: um.currentGid };
    const target = um.getUser(targetUser) ?? um.getUser('root')!;
    um.currentUser = target.username;
    um.currentUid = target.uid;
    um.currentGid = target.gid;
    try {
      return afterPrompts(admission.prompts, await run(readsPassword ? admission.input : standardInput)!);
    } finally {
      um.currentUser = saved.user;
      um.currentUid = saved.uid;
      um.currentGid = saved.gid;
      admission.close();
    }
  }

  /**
   * `sshpass -p <pw> scp|sftp …` — the wrapper is not a command of its
   * own: it hands its password to the one it wraps. `scp` and `sftp`
   * written alone are registry commands, which the runner above has
   * already served, so this is the only invocation left to recognise.
   */
  private sshTransferInvocation(
    argv: string[],
  ): { cmd: 'scp' | 'sftp'; args: string[]; password: string } | null {
    const isTransfer = (n: string): n is 'scp' | 'sftp' => n === 'scp' || n === 'sftp';
    if (argv[0] !== 'sshpass') return null;
    let i = 1;
    let password = '';
    while (argv[i] === '-p' && argv[i + 1] !== undefined) {
      password = argv[i + 1];
      i += 2;
    }
    const wrapped = argv[i];
    if (!isTransfer(wrapped)) return null;
    return { cmd: wrapped, args: argv.slice(i + 1), password };
  }

  async runSshTransportAsync(
    cmd: 'scp' | 'sftp',
    args: string[],
    offeredPassword: string,
    stdinArg?: string,
  ): Promise<{ output: string; exitCode: number }> {
    if (cmd === 'scp') return this.runScpClientCommand(args, offeredPassword);
    return this.runSftpClientCommand(args, offeredPassword, stdinArg ?? '');
  }

  private async runSftpClientCommand(
    args: string[], offeredPassword: string, standardInput: string,
  ): Promise<{ output: string; exitCode: number }> {
    const typed = (offeredPassword !== '' ? offeredPassword : this._scenarioStdin ?? '').split('\n')[0] || undefined;
    return runSftpCommand(args.map((word) => this.expandTilde(word)), this.sftpCommandHost(), typed, standardInput);
  }

  openSftpClientSession(args: string[], password: string, io: ITerminalIO | null = null): ReturnType<typeof SftpClientSession.open> {
    const host: SftpCommandHost = { ...this.sftpCommandHost(), interactive: true, stderrIsTerminal: true };
    return SftpClientSession.open(args.map((word) => this.expandTilde(word)), host, password === '' ? undefined : password, io);
  }

  private sftpCommandHost(): SftpCommandHost {
    const user = new SshUserContext(
      this.userMgr.currentUser, this.userMgr.currentUid, this.userMgr.currentGid,
      this.userMgr.processGroups().map((group) => group.gid), this.sshHomeDir());
    const local = new PermissionCheckingFSDecorator(
      new VfsSftpFileSystem(this.vfs, { uid: this.userMgr.currentUid, gid: this.userMgr.currentGid, umask: 0o022 }), user);
    const localPort = new SftpLocalPort(local, this.cwd, this.umask, false, this.sshHomeDir());
    return {
      local: localPort,
      usage: OPENSSH_UBUNTU_22_04.sftpUsage,
      sshPrograms: ['ssh', '/usr/bin/ssh'],
      interactive: false,
      stderrIsTerminal: false,
      timeZoneOffsetMinutes: (atMs) => ZonedDate.in(atMs, this.localZone()).offsetMinutes(),
      listCommand: (rest) => (rest === '' ? 'ls' : `ls ${rest}`),
      runShell: async (command) => {
        const callerDirectory = this.cwd;
        this.cwd = localPort.cwd;
        try {
          const output = await this.executeAsync(command ?? '');
          return { output, exitCode: this.lastExitCode };
        } finally {
          this.cwd = callerDirectory;
        }
      },
      attachServer: (program) => this.attachLocalSftpServer(program),
      readBatch: (path) => {
        const refusal = this.openForReadingRefusal(this.vfs.normalizePath(path, this.cwd));
        return refusal === null ? { content: this.readForUser(path) ?? '' } : { failure: refusal };
      },
      connect: async (request) => {
        const subsystemName = request.subsystem ?? 'sftp';
        const connection = await this.connectTransferSession({
          sshArguments: [...request.sshArguments, request.destination],
          password: request.password,
          verbose: request.verbose,
          remoteCommand: request.serverCommand ?? subsystemName,
          io: request.io,
        }, OPENSSH_UBUNTU_22_04.sftpUsage, false);
        if (connection.kind === 'refused') return connection;
        return this.openSftpChannel(connection, request.serverCommand);
      },
    };
  }

  private async openSftpChannel(
    connection: { session: SshSession; release: () => void; lines: string[] }, serverCommand: string | null,
  ): Promise<SftpConnection> {
    const channel = connection.session.openSftpChannel(
      serverCommand === null ? undefined : { kind: 'command', command: serverCommand });
    if (!isOk(channel) || !(await channel.value.accepted())) {
      connection.release();
      return { kind: 'refused', lines: [...connection.lines, 'subsystem request failed on channel 0'], exitCode: 255 };
    }
    return { kind: 'connected', channel: channel.value, release: connection.release, lines: connection.lines };
  }

  private attachLocalSftpServer(program: string): SftpPacketChannel | null {
    const bare = !program.includes('/');
    const searched = bare
      ? ['/usr/local/sbin', '/usr/local/bin', '/usr/sbin', '/usr/bin', '/sbin', '/bin'].map((dir) => `${dir}/${program}`)
      : [this.vfs.normalizePath(program, this.cwd)];
    const path = searched.find((candidate) => this.vfs.exists(candidate) && this.path(candidate).canExecute());
    if (path === undefined || sftpProgramOf(path) !== 'sftp-server') return null;
    const user = new SshUserContext(
      this.userMgr.currentUser, this.userMgr.currentUid, this.userMgr.currentGid,
      this.userMgr.processGroups().map((group) => group.gid), this.sshHomeDir());
    const files = new PermissionCheckingFSDecorator(
      new LinuxSftpFSAdapter(this.vfs, this.userMgr.currentUid, this.userMgr.currentGid), user);
    return attachSftpServer(new SftpWireSession({ vfs: files, userCtx: user, rootPath: this.cwd }));
  }

  private async runScpClientCommand(
    args: string[], offeredPassword: string,
  ): Promise<{ output: string; exitCode: number }> {
    const typed = (offeredPassword !== '' ? offeredPassword : this._scenarioStdin ?? '').split('\n')[0] || undefined;
    const result = await runScpClient(args.map((word) => this.expandTilde(word)), this.scpClientHost(), typed);
    return { output: result.output.replace(/([^\n])$/, '$1\n'), exitCode: result.exitCode };
  }

  private scpClientHost(): ScpClientHost {
    return {
      local: new PermissionCheckingFSDecorator(
        new VfsSftpFileSystem(this.vfs, { uid: this.userMgr.currentUid, gid: this.userMgr.currentGid, umask: 0o022 }),
        new SshUserContext(
          this.userMgr.currentUser, this.userMgr.currentUid, this.userMgr.currentGid,
          this.userMgr.processGroups().map((group) => group.gid), this.sshHomeDir())),
      cwd: this.cwd,
      usage: OPENSSH_UBUNTU_22_04.scpUsage,
      umask: 0o022,
      sshPrograms: ['ssh', '/usr/bin/ssh'],
      connect: (request) => this.connectTransferSession(request, OPENSSH_UBUNTU_22_04.scpUsage, true),
    };
  }

  private async connectTransferSession(
    request: { readonly sshArguments: readonly string[]; readonly password: string | undefined; readonly verbose: boolean; readonly remoteCommand: string; readonly io?: ITerminalIO | null },
    usage: string, announceProgram: boolean,
  ): Promise<
    | { kind: 'connected'; session: SshSession; release: () => void; lines: string[] }
    | { kind: 'refused'; lines: string[]; exitCode: number }
  > {
    const args = [...request.sshArguments];
    const target = wireExecTarget(
      args, this.vfs, this.cwd, this.userMgr.currentUser, this.sshHomeDir(), 1000,
      request.io ? 'ask' : 'accept-new');
    if (target === null) return { kind: 'refused', lines: [usage], exitCode: 1 };
    const executing = request.verbose && announceProgram ? [this.scpExecutingLine(target, request.remoteCommand)] : [];
    const chain = await this.jumpChainTo(target, () => request.password ?? '', request.io ?? undefined);
    if (chain.kind === 'failed') return { kind: 'refused', lines: [chain.output], exitCode: 255 };
    const opts = this.buildSshClientOpts(args, this._cmdEnv, request.password);
    const dialed = await this.dialSshTarget(args, target, opts, request.password, chain.connector, request.io ?? undefined);
    if (dialed.kind === 'failed') {
      chain.release();
      if (chain.refusals.length > 0) return { kind: 'refused', lines: [...chain.refusals, 'stdio forwarding failed', PROXY_CLOSED], exitCode: 255 };
      const text = dialed.result.output.replace(/\n+$/, '');
      return { kind: 'refused', lines: text === '' ? [] : [text], exitCode: dialed.result.exitCode };
    }
    const { session, wire, resolution } = dialed;
    const lines = [...chain.notices, ...wire.notices];
    if (request.verbose) {
      lines.unshift(...executing);
      lines.push(...verboseTranscript(verboseConnectionOf(
        session, { host: target.host, address: resolution.address, port: target.port }, this.certificateZoneOffset,
      )).replace(/\n$/, '').split('\n'));
    }
    return { kind: 'connected', session, release: () => { session.disconnect(); chain.release(); }, lines };
  }

  private async jumpChainTo(
    target: WireExecTarget, nextPassword: (() => string) | undefined, io?: ITerminalIO,
  ): Promise<Extract<JumpChain, { kind: 'failed' }> | (Omit<Extract<JumpChain, { kind: 'open' }>, 'connector'> & { readonly connector?: TcpConnector })> {
    if (target.jumpLoop !== undefined) return { kind: 'failed', output: target.jumpLoop };
    const [first] = target.jumps;
    if (first === undefined) return { kind: 'open', notices: [], refusals: [], release: () => undefined };
    const reached = await resolveSshTarget(this.localDevice as never, first.host, first.port, OPENSSH_SSH);
    if (reached.kind === 'failed') return { kind: 'failed', output: [reached.line, PROXY_CLOSED].join('\n') };
    const dial = this.tcpConnector;
    if (dial === null) return { kind: 'failed', output: [this.unreachableWithoutAddress(first.host, first.port), PROXY_CLOSED].join('\n') };
    return openJumpChain({
      client: this.wireSshClient(),
      dial: ((_host, port) => dial(reached.address, port)) as TcpConnector,
      hops: io === undefined ? target.jumps : target.jumps.map((hop) => ({ ...hop, io })),
      nextPassword: io === undefined ? nextPassword : undefined,
    });
  }

  private scpExecutingLine(target: WireExecTarget, remoteCommand: string): string {
    return `Executing: program /usr/bin/ssh host ${target.host}, user ${target.user}, command ${remoteCommand}`;
  }

  /**
   * Attempts a genuine authenticated SSH connection + SFTP channel to
   * `host` using the exact password already vetted by the probe in
   * `runSshTransportAsync` (or `runSshTransport`'s own policy gate) —
   * returns null (never throws) whenever real wire auth isn't possible
   * (no injected `tcpConnector`, connection refused, or the password
   * doesn't match over the real pipeline), letting the caller fall
   * back to the direct in-memory resolution.
   */
  private async connectWireSsh(
    host: string, user: string, password: string | undefined,
    port = 22, identities: string[] = [], strict: StrictHostKeyChecking = 'accept-new',
    authentication?: SshClientAuthentication, algorithms?: SshAlgorithmPreferences, dialAddress?: string,
    proxy?: TcpConnector, trust?: Pick<WireSshTarget, 'knownHosts' | 'hashKnownHosts' | 'identitiesOnly' | 'certificateFiles' | 'revokedHostKeys' | 'io' | 'passwordPrompt'>,
  ): Promise<{
    session: SshSession | null; authRefused: boolean; streamed?: boolean; denial?: string; notices: string[]; keyExchangeFailure?: string;
    hostKeyRefusal?: string; connectionFailure?: string; refusedSession?: SshSession; passwordPromptsLeft?: number;
  }> {
    if (!this.tcpConnector && proxy === undefined) return { session: null, authRefused: false, notices: [] };
    const connector = proxy ?? this.tcpConnector!;
    const outcome = await connectWireSsh(
      this.wireSshClient(), { host, user, port, password, identities, strict, authentication, algorithms, ...trust },
      ((h, p) => connector(dialAddress !== undefined && h === host ? dialAddress : h, p)) as unknown as TcpConnector);
    const authRefused = outcome.failure?.kind === 'AUTH_FAILED';
    const passwordPromptsLeft = outcome.failure?.kind === 'AUTH_FAILED' ? outcome.failure.attemptsLeft : 0;
    const denial = authRefused && outcome.warnings.length > 0 ? outcome.warnings.join('\n') : undefined;
    const keyExchangeFailure = outcome.failure?.kind === 'KEX_FAILED' ? outcome.failure.message : undefined;
    const hostKeyRefusal = outcome.failure?.kind === 'HOST_KEY_REJECTED' || outcome.failure?.kind === 'HOST_KEY_CHANGED'
      ? [...outcome.warnings, 'Host key verification failed.'].join('\n')
      : undefined;
    const refusedKinds: Readonly<Record<string, string>> = {
      CONNECTION_REFUSED: 'Connection refused', CONNECTION_TIMEOUT: 'Connection timed out',
    };
    const connectionFailure = outcome.failure !== null && outcome.failure.kind in refusedKinds
      ? `ssh: connect to host ${host} port ${port}: ${refusedKinds[outcome.failure.kind]}`
      : undefined;
    return {
      session: outcome.session,
      authRefused,
      ...(connectionFailure !== undefined ? { connectionFailure } : {}),
      ...(keyExchangeFailure !== undefined ? { keyExchangeFailure } : {}),
      ...(hostKeyRefusal !== undefined ? { hostKeyRefusal } : {}),
      ...(denial !== undefined ? { denial } : {}),
      notices: [...outcome.notices],
      ...(outcome.streamed ? { streamed: true } : {}),
      ...(outcome.refusedSession === undefined ? {} : { refusedSession: outcome.refusedSession }),
      ...(passwordPromptsLeft > 0 ? { passwordPromptsLeft } : {}),
    };
  }

  wireSshClient(): WireSshClient {
    return {
      vfs: this.fileAccess() as never,
      user: this.userMgr.currentUser,
      uid: this.userMgr.currentUid,
      gid: this.userMgr.currentGid,
      home: this.sshHomeDir(),
      agent: this.agentPort(),
    };
  }

  private async tryOpenWireSftpFs(
    host: string, user: string, password: string, options: TransferWireOptions,
    command: 'scp' | 'sftp' = 'sftp', dialAddress?: string,
  ): Promise<{ fs: ISftpFileSystem | null; denial?: string; release?: () => void }> {
    const wire = await this.connectWireSsh(
      host, user, password, options.port, options.identities, options.strict, options.authentication,
      options.algorithms, dialAddress, undefined, { certificateFiles: options.certificateFiles, ...(options.revokedHostKeys === undefined ? {} : { revokedHostKeys: options.revokedHostKeys }) });
    const { session } = wire;
    const denial = wire.denial ?? wire.keyExchangeFailure ?? wire.hostKeyRefusal ?? wire.connectionFailure;
    if (!session) return { fs: null, denial };
    const channelResult = session.openSftpChannel();
    if (!isOk(channelResult)) { session.disconnect(); return { fs: null }; }
    if (!(await channelResult.value.accepted())) {
      session.disconnect();
      return {
        fs: null,
        denial: command === 'scp' ? 'scp: Connection closed' : 'subsystem request failed on channel 0\nConnection closed',
      };
    }
    return { fs: new WireSftpFileSystem(channelResult.value), release: () => session.disconnect() };
  }

  private async relayShellOverWire(
    session: SshSession, skipLines: number, withMotd = false, forwardAgent = false, piped?: string,
  ): Promise<{ output: string; exitCode: number } | null> {
    const channel = session.openShellChannel({ forwardAgent });
    if (!isOk(channel)) return null;
    const shell = channel.value;
    const relayed = await relayScriptedShell(
      shell, piped ?? this._scenarioStdin ?? '', skipLines, withMotd);
    shell.close();
    return relayed;
  }

  private async relayOverWire(
    session: SshSession, command: string, options?: ExecChannelOptions,
  ): Promise<RelayedCommand | null> {
    const channel = session.openExecChannel(command, options);
    if (!isOk(channel)) return null;
    const result = await channel.value.execute();
    channel.value.close();
    const notices = result.clientNotices ?? '';
    return {
      output: result.stdout, stderr: `${notices}${result.stderr}`, exitCode: result.exitCode,
      chunks: [...(notices === '' ? [] : [{ fd: 2 as const, text: notices }]), ...(result.written ?? [])],
    };
  }

  async runSshExecAsync(
    rawArgs: string[], offeredPassword?: string, passwordDriver?: SshPasswordDriver, standardInput?: string,
  ): Promise<SshClientOutcome> {
    const backgroundPid = this.takeBackgroundJobPid();
    const args = rawArgs.map(word => this.expandTilde(word));
    const answered = (offeredPassword ?? this._scenarioStdin ?? '').split('\n');
    const target = wireExecTarget(args, this.vfs, this.cwd, this.userMgr.currentUser, this.sshHomeDir());
    let jumpAnswers = 0;
    if (target !== null) {
      const unread = configFileFailure({ flags: splitSshFlags(args), fs: this.fileAccess(), cwd: this.cwd });
      if (unread !== null) return { output: [...target.identityWarnings, unread].join('\n'), exitCode: 255 };
    }
    if (target === null || target.jumps.length === 0) {
      const refusal = sshClientRefusal(this.buildSshClientOpts(args, this._cmdEnv, answered[0] || undefined));
      if (refusal) return this.finishSshClientResult(refusal);
    }
    if (target === null) return { output: OPENSSH_UBUNTU_22_04.sshUsage, exitCode: 255 };
    if (target.stdioForward?.kind === 'invalid') {
      return { output: `Bad stdio forwarding specification '${target.stdioForward.spec}'\n`, exitCode: 255 };
    }
    const chain = await this.jumpChainTo(
      target, () => offeredPassword ?? answered[jumpAnswers++] ?? '');
    if (chain.kind === 'failed') return { output: chain.output, exitCode: 255 };
    const typed = answered.slice(jumpAnswers);
    const opts = this.buildSshClientOpts(args, this._cmdEnv, typed[0] || undefined);
    const proxy = target.jumps.length > 0
      ? { connector: chain.connector, diagnostics: chain.refusals, sessions: [] as SshSession[] }
      : target.proxyCommand === null ? null : this.proxyCommandRoute(target, typed);
    const innerAsks = target.proxyCommand !== null && /^\s*ssh\s/.test(target.proxyCommand);
    const stdinPwd = (innerAsks ? typed[1] : typed[0]) || undefined;
    let consumed = (typed[0] ? 1 : 0) + (innerAsks && typed[1] ? 1 : 0);
    let asked = 0;
    const answers = innerAsks ? typed.slice(1) : typed;
    const keyboard = stdinPwd === undefined || answers.length < 2 ? undefined : (): string => answers[Math.min(asked++, answers.length - 1)];
    let connected: SshSession | null = null;
    try {
      const dialed = await this.dialSshTarget(args, target, opts, stdinPwd, proxy?.connector, undefined, keyboard);
      consumed += Math.max(0, asked - 1);
      if (dialed.kind === 'failed') {
        if (passwordDriver !== undefined && dialed.promptedAgain !== undefined) return passwordDriver.promptedAgain(dialed.promptedAgain.notices);
        return proxy !== null && proxy.diagnostics.length > 0
          ? { output: [...chain.notices, ...proxy.diagnostics, ...(target.jumps.length > 0 ? ['stdio forwarding failed'] : []), PROXY_CLOSED].join('\n'), exitCode: 255 }
          : dialed.result;
      }
      const { session, wire, resolution } = dialed;
      connected = session;
      wire.notices.unshift(...chain.notices);
      if (target.stdioForward?.kind === 'target') {
        try {
          return await this.relayStdioForward(session, target.stdioForward, standardInput ?? this._scenarioStdin ?? '', standardInput === undefined ? jumpAnswers + consumed : 0);
        } finally {
          session.disconnect();
        }
      }
      return await this.runSshExecOnSession(
        session, wire, resolution, args, target, opts, offeredPassword === undefined ? jumpAnswers + consumed : 0, backgroundPid, typed.slice(consumed), standardInput);
    } finally {
      const releaseCarriers = (): void => {
        for (const inner of proxy?.sessions ?? []) inner.disconnect();
        chain.release();
      };
      if (connected !== null && this.forwarding?.holds(connected)) connected.onDisconnected(releaseCarriers);
      else releaseCarriers();
    }
  }

  private async dialSshTarget(
    args: string[], target: WireExecTarget, opts: SshClientOpts, stdinPwd: string | undefined,
    proxy?: TcpConnector, io?: ITerminalIO, keyboard?: () => string,
  ): Promise<
    | { kind: 'failed'; result: { output: string; exitCode: number }; promptedAgain?: { readonly notices: readonly string[] } }
    | { kind: 'connected'; session: SshSession; wire: Awaited<ReturnType<LinuxCommandExecutor['connectWireSsh']>>; resolution: { address: string } }
  > {
    const resolution = proxy === undefined
      ? await resolveSshTarget(this.localDevice as never, target.host, target.port, OPENSSH_SSH)
      : { kind: 'resolved' as const, address: target.host };
    if (resolution.kind === 'failed') {
      return {
        kind: 'failed',
        result: this.finishSshClientResult(sshWireFailureResult(opts, {
          host: target.host, user: target.user, address: resolution.address ?? null, port: target.port,
          ...(resolution.outcome !== undefined ? { reach: resolution.outcome } : { unreachableLine: resolution.line }),
        })),
      };
    }
    const wire = await this.connectWireSsh(
      target.host, target.user, stdinPwd, target.port, target.identities, target.strict, target.authentication,
      target.algorithms, resolution.address, proxy,
      { knownHosts: target.knownHosts, hashKnownHosts: target.hashKnownHosts, identitiesOnly: target.identitiesOnly, certificateFiles: target.certificateFiles, ...(target.revokedHostKeys === undefined ? {} : { revokedHostKeys: target.revokedHostKeys }), ...(io === undefined ? {} : { io }), ...(keyboard === undefined ? {} : { passwordPrompt: keyboard }) });
    if (wire.session === null && wire.streamed === true && wire.authRefused) {
      return { kind: 'failed', result: { output: '', exitCode: 255 } };
    }
    if (wire.session === null) {
      return {
        kind: 'failed',
        ...(wire.passwordPromptsLeft === undefined ? {} : { promptedAgain: { notices: [...target.identityWarnings, ...wire.notices] } }),
        result: this.finishSshClientResult(sshWireFailureResult(opts, {
          host: target.host, user: target.user, address: resolution.address, port: target.port,
          ...(wire.keyExchangeFailure !== undefined ? { keyExchange: wire.keyExchangeFailure } : {}),
          ...(wire.hostKeyRefusal !== undefined ? { hostKey: wire.hostKeyRefusal } : {}),
          ...(wire.denial !== undefined ? { denial: wire.denial } : {}),
          ...(wire.connectionFailure !== undefined ? { connectionLine: wire.connectionFailure } : {}),
          authRefused: wire.authRefused,
          notices: [
            ...target.identityWarnings, ...wire.notices,
            ...this.refusedTranscript(args, target, resolution.address, wire.refusedSession),
          ],
        }), wire.authRefused),
      };
    }
    wire.notices.unshift(...target.identityWarnings);
    return { kind: 'connected', session: wire.session, wire, resolution };
  }

  private refusedTranscript(
    args: string[], target: WireExecTarget, address: string, session: SshSession | undefined,
  ): string[] {
    if (session === undefined || !splitSshFlags(args).some((flag) => /^-v+$/.test(flag))) return [];
    return verboseTranscript(
      verboseConnectionOf(session, { host: target.host, address, port: target.port }, this.certificateZoneOffset), false,
    ).replace(/\n$/, '').split('\n');
  }

  private async relayStdioForward(
    session: SshSession, forward: { readonly host: string; readonly port: number }, stdin: string, skipLines: number,
  ): Promise<{ output: string; exitCode: number }> {
    const opened = await session.openDirectTcpip(forward.host, forward.port);
    if (!isOk(opened)) {
      const reason = opened.error.kind === 'CHANNEL_ERROR' ? opened.error.message : opened.error.kind;
      return {
        output: `channel 0: open failed: ${reason}\nstdio forwarding failed\n`,
        exitCode: 255,
      };
    }
    const stream = opened.value;
    const received: string[] = [];
    stream.onData((chunk) => { received.push(chunk); });
    const payload = stdin.split('\n').slice(skipLines).join('\n');
    if (payload !== '') stream.write(payload);
    for (let turn = 0; turn < STDIO_FORWARD_SETTLE_TURNS; turn++) await Promise.resolve();
    stream.close();
    return { output: received.join(''), exitCode: 0 };
  }

  private proxyCommandRoute(
    target: WireExecTarget, typed: readonly string[],
  ): { connector: TcpConnector; diagnostics: string[]; sessions: SshSession[] } {
    const diagnostics: string[] = [];
    const sessions: SshSession[] = [];
    const refused = { dialFailed: 'refused' } as const;
    const connector: TcpConnector = async (host, port) => {
      const words = (target.proxyCommand ?? '')
        .replace(/%h/g, host).replace(/%p/g, String(port)).replace(/%r/g, target.user).replace(/%%/g, '%')
        .split(/\s+/).filter((word) => word !== '');
      const [program, ...rest] = words;
      if (program === 'nc' || program === 'ncat' || program === 'netcat') {
        const operands = rest.filter((word) => !word.startsWith('-'));
        const dialed = this.tcpConnector === null
          ? null : await this.tcpConnector(operands[0] ?? host, Number(operands[1] ?? port));
        return (dialed ?? refused) as Awaited<ReturnType<TcpConnector>>;
      }
      if (program !== 'ssh') {
        diagnostics.push(`sh: 1: ${program ?? ''}: not found`);
        return refused;
      }
      const inner = rest.map((word) => this.expandTilde(word));
      const innerTarget = wireExecTarget(inner, this.vfs, this.cwd, this.userMgr.currentUser, this.sshHomeDir());
      if (innerTarget === null || innerTarget.stdioForward?.kind !== 'target') {
        diagnostics.push(...OPENSSH_UBUNTU_22_04.sshUsage.split('\n').filter((line) => line !== ''));
        return refused;
      }
      const innerOpts = this.buildSshClientOpts(inner, this._cmdEnv, typed[0] || undefined);
      const dialed = await this.dialSshTarget(inner, innerTarget, innerOpts, typed[0] || undefined);
      if (dialed.kind === 'failed') {
        diagnostics.push(dialed.result.output.replace(/\n+$/, ''));
        return refused;
      }
      sessions.push(dialed.session);
      const opened = await dialed.session.openDirectTcpip(innerTarget.stdioForward.host, innerTarget.stdioForward.port);
      if (isOk(opened)) return opened.value as Awaited<ReturnType<TcpConnector>>;
      const reason = opened.error.kind === 'CHANNEL_ERROR' ? opened.error.message : opened.error.kind;
      diagnostics.push(`channel 0: open failed: ${reason}`, 'stdio forwarding failed');
      return refused;
    };
    return { connector, diagnostics, sessions };
  }

  private async runSshExecOnSession(
    session: SshSession,
    wire: { notices: string[] },
    resolution: { address: string },
    args: string[],
    target: WireExecTarget,
    opts: SshClientOpts,
    skipLines: number,
    backgroundPid: number | null,
    typedAhead: readonly string[],
    standardInput?: string,
  ): Promise<SshClientOutcome> {
    const forwardedAgent = target.forwardAgent ? this.agentPort() : undefined;
    if (forwardedAgent !== undefined) session.forwardAgent(forwardedAgent);
    const joined = joinRemoteCommand(target.commandWords);
    const command = /^(exit|logout)\s*$/i.test(joined) ? '' : joined;
    const piped = readsNothing(args) ? '' : standardInput;
    const requested = execChannelOptionsFor(opts, args, piped !== undefined);
    const keyboard = [...typedAhead];
    const execOptions = { ...requested, ...(requested.pty === undefined ? {} : { answer: () => keyboard.shift() ?? null }), ...(piped === undefined ? {} : { stdin: piped }) };
    const settled = command && !target.holdOnly
      ? await this.relayOverWire(session, command, execOptions)
      : null;
    const interactif = !command && !target.holdOnly;
    const scripted = interactif && piped !== undefined && runsPipedScripts(session.serverIdentification);
    const relayedShell = !interactif ? null
      : scripted ? await this.relayOverWire(session, '', { ...execOptions, loginShell: true })
      : await this.relayShellOverWire(session, piped === undefined ? skipLines : 0, true, target.forwardAgent, piped);
    const client = this.sshClientProcess(args, target.forksToBackground);
    try {
      const flags = splitSshFlags(args);
      return this.finishSshClientResult(sshWireSuccessResult({
        ...opts,
        clientProcess: client.pid,
        forwardingSession: {
          session,
          clientHost: this.localDevice as unknown as { getTcpStack(): TcpStack },
          resolveHost: (name) => this.resolveHostIpv4(name),
        },
      }, flags, {
        ...verboseConnectionOf(session, { host: target.host, address: resolution.address, port: target.port }, this.certificateZoneOffset),
        command,
        settled: scripted ? relayedShell : settled,
        onTerminal: requested.pty !== undefined,
        shell: scripted ? null : relayedShell,
        notices: [
          ...(interactif ? wire.notices : wire.notices.filter((notice) => !notice.startsWith(HOST_KEY_ADDED_NOTICE))),
          ...(terminalRefusedByStdin(args, interactif, piped !== undefined) ? [NO_TERMINAL_ON_STDIN] : []),
        ],
      }), true);
    } finally {
      if (target.holdOnly || backgroundPid !== null) this.forwarding?.holdOpen(session);
      if (this.forwarding?.holds(session)) {
        this.handSshSessionTo(session, backgroundPid ?? client.pid(), this.userMgr.currentUid);
        if (backgroundPid !== null) client.retire();
      } else {
        session.disconnect();
        client.retire();
      }
    }
  }

  private runningBackgroundJobPid: number | null = null;

  private takeBackgroundJobPid(): number | null {
    const pid = this.runningBackgroundJobPid;
    this.runningBackgroundJobPid = null;
    return pid;
  }

  private sshClientProcess(
    args: readonly string[], detached: boolean,
  ): { readonly pid: () => number; readonly retire: () => void } {
    let pid: number | null = null;
    return {
      pid: () => {
        if (pid === null) pid = this.spawnSshClient(args, this.ownSshClientPlacement(detached));
        return pid;
      },
      retire: () => {
        if (pid === null) return;
        this.processMgr.exit(pid, 0);
        this.processMgr.reap(pid);
      },
    };
  }

  private ownSshClientPlacement(detached: boolean): SshClientPlacement {
    const c = this.ctx();
    return {
      ppid: detached ? 1 : this.currentBashPid(),
      forkedBy: this.currentBashPid(),
      tty: detached ? '?' : this.controllingTerminal(),
      user: this.userMgr.currentUser,
      uid: c.uid,
      gid: c.gid,
      cwd: this.cwd,
    };
  }

  private spawnSshClient(args: readonly string[], placement: SshClientPlacement): number {
    return this.processMgr.spawn({
      command: ['ssh', ...args].join(' '),
      comm: 'ssh',
      user: placement.user,
      uid: placement.uid,
      gid: placement.gid,
      ppid: placement.ppid,
      forkedBy: placement.forkedBy,
      tty: placement.tty,
      cwd: placement.cwd,
    }).pid;
  }

  openTerminalSshClient(
    args: readonly string[], session: SshSession, placement: SshClientPlacement,
  ): SshClientHandle {
    const pid = this.spawnSshClient(args, placement);
    this.handSshSessionTo(session, pid, placement.uid);
    return {
      pid,
      retire: () => {
        this.forwarding?.closeOwnedBy(pid);
        if (this.processMgr.get(pid)) this.processMgr.exit(pid, 0);
      },
    };
  }

  private handSshSessionTo(session: SshSession, pid: number, uid: number): void {
    this.forwarding?.adopt(session, pid);
    const endpoint = session.localEndpoint;
    if (endpoint === null || this.socketTable === null) return;
    const connection = this.socketTable.getAll().find((entry) => entry.protocol === 'tcp'
      && entry.state === 'ESTABLISHED'
      && entry.localAddress === endpoint.ip && entry.localPort === endpoint.port);
    if (connection === undefined) return;
    connection.pid = pid;
    connection.processName = 'ssh';
    connection.uid = uid;
  }

  releaseSshClient(pid: number): void {
    this.forwarding?.closeOwnedBy(pid);
  }

  private machineAnswering(session: SshSession): string | null {
    const blob = session.serverHostKeyBlob;
    if (blob === null) return null;
    const wanted = bytesToBase64(blob);
    for (const equipment of EquipmentRegistry.getInstance().getAll()) {
      const context = (equipment as { getSshServerContext?: () => { hostKey?: { publicKey: string } } }).getSshServerContext?.();
      if (context?.hostKey?.publicKey === wanted) return firstConfiguredIp(equipment);
    }
    return null;
  }

  private finishSshClientResult(
    result: SshClientResult, onWire = false,
  ): SshClientOutcome {
    if (result.connection && !onWire) {
      const entry = this.socketTable?.connect(
        'tcp', result.connection.localIp, 0,
        result.connection.peerIp, result.connection.peerPort,
        undefined, 'ssh',
      );
      const srcPort = entry?.localPort
        ?? this.sshServerViewOfClientPort(result.connection.localIp, result.connection.peerIp)
        ?? 49152 + Math.floor(Math.random() * 16000);
      this.mirrorSshHandshakeCapture(
        { ip: result.connection.localIp, port: srcPort },
        { ip: result.connection.peerIp, port: result.connection.peerPort },
      );
      if (entry) this.socketTable?.transition(entry.id, 'TIME_WAIT');
    }
    if (result.droppedSyn) {
      const srcPort = this.socketTable?.allocateEphemeralPort()
        ?? 49152 + Math.floor(Math.random() * 16000);
      this.captureLog.captureTcpSynDropped(
        { ip: result.droppedSyn.localIp, port: srcPort },
        { ip: result.droppedSyn.peerIp, port: result.droppedSyn.peerPort },
      );
    }
    return {
      output: result.output, exitCode: result.exitCode, ...(result.stderr === undefined ? {} : { stderr: result.stderr }),
      ...(result.chunks === undefined ? {} : { chunks: result.chunks, interleaved: result.chunks.map(({ text }) => text).join('') }),
    };
  }

  /**
   * `ssh` lit le `~/.ssh` de CELUI QUI LE TAPE.
   *
   * Cette methode rendait le foyer de `root` quel que soit l'utilisateur
   * courant : un compte non privilegie voyait donc sa propre
   * configuration cliente ignoree, et obeissait a celle de root — sa
   * cle d'identite, son `ProxyJump`, son `StrictHostKeyChecking`, et
   * son `known_hosts`. C'est le raccourci que ce depot refuse : la
   * privilegie s'y perdait sans un mot.
   */
  private sshHomeDir(): string {
    return this.homeDirectoryOf(this.userMgr.currentUser);
  }

  homeDirectoryOf(user: string): string {
    return this.userMgr.getUser(user)?.home ?? (user === 'root' ? '/root' : `/home/${user}`);
  }

  /** Build the standard SshClientOpts (used by `ssh` and ssh-transport). */
  resolveServiceName(port: number, proto: string): string | null {
    const r = this.nss.lookup<NssServiceEntry>('services', s => s.getservbyport?.(port, proto));
    return r.status === 'SUCCESS' && r.entry ? r.entry.name : null;
  }

  resolveServicePort(name: string, proto?: string): number | null {
    const r = this.nss.lookup<NssServiceEntry>('services', s => s.getservbyname?.(name, proto));
    return r.status === 'SUCCESS' && r.entry ? r.entry.port : null;
  }

  exportedEnvironment(): Array<[string, string]> {
    return [...this.env];
  }

  private buildSshClientOpts(args: string[], callerEnv?: Record<string, string>, offeredPassword?: string) {
    const password = offeredPassword ?? this.sshpassPassword;
    const hostname = kernelHostname(this.vfs);
    const sourceIp = this.firstConfiguredIp() ?? '127.0.0.1';
    const user = this.userMgr.currentUser;
    const home = this.sshHomeDir();
    // Overlay TTY-geometry env (COLUMNS/LINES/TERM) the operator set via
    // stty — when -t/-tt is given, runSshClient propagates these onto
    // the remote shell. The caller's per-command env always wins.
    const env: Record<string, string> = { ...(callerEnv ?? {}) };
    for (const key of ['COLUMNS', 'LINES', 'TERM']) {
      if (env[key] === undefined && this.env.has(key)) env[key] = this.env.get(key)!;
    }
    env.COLUMNS ??= String(this.terminalColumns());
    env.LINES ??= String(this.windowSize.rows > 0 ? this.windowSize.rows : DEFAULT_WINDOW_SIZE.rows);
    return {
      args,
      sourceDevice: this.localDevice,
      sourceHostname: hostname,
      sourceIp,
      sourceUser: user,
      sourceHome: home,
      sourceUid: this.userMgr.currentUid,
      sourceGid: this.userMgr.currentGid,
      callerEnv: env,
      localForwarding: this.forwarding ?? undefined,
      offeredPassword: password,
      localVfs: {
        readFile: (p: string) => this.vfs.readFile(p),
        writeFile: (p: string, c: string, uid: number, gid: number, umask: number) =>
          this.vfs.writeFile(p, c, uid, gid, umask),
        resolveInode: (p: string) => this.vfs.resolveInode(p),
        mkdirp: (p: string, perm: number, uid: number, gid: number) => this.vfs.mkdirp(p, perm, uid, gid),
      },
      resolveName: (name: string): string | null =>
        IPAddress.isValid(name) ? null : this.resolveHostIpv4(name),
    };
  }

  resolveHostAddresses(name: string): string[] {
    const found: string[] = [];
    for (const family of [2, 10] as const) {
      const r = this.nss.lookup<NssHostEntry[]>('hosts', s => s.gethostbyname?.(name, family));
      if (r.status === 'SUCCESS' && r.entry) {
        for (const h of r.entry) if (h.addressFamily === family) found.push(h.address);
      }
    }
    return found;
  }

  resolveHostIpv4(name: string): string | null {
    const r = this.nss.lookup<NssHostEntry[]>('hosts', s => s.gethostbyname?.(name, 2));
    if (r.status === 'SUCCESS' && r.entry) {
      for (const h of r.entry) if (h.addressFamily === 2) return h.address;
    }
    return null;
  }

  /**
   * `ssh-keyscan <host>` — print the remote's host public key in the
   * same format as a known_hosts line. Used to seed known_hosts non-
   * interactively.
   */
  private telnetRouteFailure(address: string): string | null {
    if (IPAddress.tryParse(address)?.isLoopback() === true || IPv6Address.tryParse(address)?.isLoopback() === true) return null;
    const sourceIp = this.firstConfiguredIp();
    if (!sourceIp || sourceIp === '127.0.0.1') return 'Network is unreachable';
    const found = findHostByAddress(address, { readFile: (p) => this.vfs.readFile(p) }, this.localDevice as never);
    if (!found) return parseDialAddress(address) ? sshUnreachableReason(this.localDevice, address) : null;
    const reachable = findReachableHost(sourceIp, found.ip, this.localDevice as never);
    if (found.poweredOff || found.interfaceDown
      || (!reachable && !isPathReachable(sourceIp, found.ip, this.localDevice as never))) {
      return 'No route to host';
    }
    return null;
  }

  /**
   * `telnet host [port]` — open a Telnet (TCP/23) session to a remote device.
   * Resolution and reachability reuse the shared topology helpers; a network
   * device's incoming-VTY auth verdict decides whether the session is accepted
   * (a line that mandates a password but has none set is refused, matching
   * IOS "Password required, but none set").
   *
   * On success this prints the banner and returns — it does not push a
   * nested interactive session the way `ssh` does (see the Telnet note in
   * CLAUDE.md's Terminal emulation section).
   */
  private runTelnetClient(
    args: string[],
  ): { output: string; exitCode: number; wireTarget?: { ip: string; port: number } } {
    const positional = args.filter(a => !a.startsWith('-'));
    const host = positional[0];
    if (!host) return { output: 'usage: telnet host-name [port]', exitCode: 1 };
    const port = positional[1] ? parseInt(positional[1], 10) : 23;

    const sourceIp = this.firstConfiguredIp();
    if (!sourceIp || sourceIp === '127.0.0.1') {
      return { output: `telnet: connect to address ${host}: Network is unreachable`, exitCode: 1 };
    }
    const found = findHostByAddress(host, { readFile: (p) => this.vfs.readFile(p) }, this.localDevice as never);
    const failure = this.telnetRouteFailure(host);
    if (!found && failure === null) {
      return { output: `telnet: could not resolve ${host}/${port}: ${this.lookupFailure(host)}`, exitCode: 1 };
    }
    if (failure !== null || !found) {
      const shown = found?.ip ?? host;
      return { output: `Trying ${shown}...\ntelnet: connect to address ${shown}: ${failure}`, exitCode: 1 };
    }
    const reachable = findReachableHost(sourceIp, found.ip, this.localDevice as never);

    const wireCapable = typeof ((reachable ?? found.device) as unknown as {
      getTcpStack?: () => unknown;
    }).getTcpStack === 'function';
    const reach = wireCapable && this.wireProbe ? this.wireProbe(found.ip, port) : 'open';
    if (reach !== 'open') {
      return {
        output: telnetWireFailure(BSD_TELNET, reach, host, found.ip, port).join('\n'),
        exitCode: 1,
      };
    }

    const header = `Trying ${found.ip}...\nConnected to ${host}.\nEscape character is '^]'.`;
    const dev = (reachable ?? found.device) as unknown as {
      vtyAdmissionVerdict?: (transport: 'telnet', sourceIp: string) => {
        accept: boolean; kind?: 'acl' | 'line-password' | 'no-line'; reason?: string;
      };
      _getVtyLineConfig?: () => { incomingVerdict: () => { accept: boolean; reason: string } };
    };
    const admission = dev.vtyAdmissionVerdict?.('telnet', sourceIp);
    if (admission && !admission.accept) {
      if (admission.kind === 'line-password') {
        return { output: `${header}\n\n[${admission.reason}]\n\nConnection closed by foreign host.`, exitCode: 1 };
      }
      return { output: `Trying ${found.ip}...\ntelnet: connect to address ${found.ip}: Connection refused`, exitCode: 1 };
    }
    if (!admission) {
      const verdict = dev._getVtyLineConfig?.().incomingVerdict();
      if (verdict && !verdict.accept) {
        return { output: `${header}\n\n[${verdict.reason}]\n\nConnection closed by foreign host.`, exitCode: 1 };
      }
    }
    if (wireCapable) {
      return { output: `${header}\n`, exitCode: 0, wireTarget: { ip: found.ip, port } };
    }
    return { output: `${header}\n`, exitCode: 0 };
  }

  private sshPeerDevice(peerIp: string): unknown {
    return findHostByAddress(peerIp, { readFile: (p) => this.vfs.readFile(p) }, this.localDevice as never)?.device;
  }

  private sshServerViewOfClientPort(localIp: string, peerIp: string): number | undefined {
    const server = this.sshPeerDevice(peerIp) as { sshClientPort?: (ip: string) => number } | undefined;
    return server?.sshClientPort?.(localIp);
  }

  private mirrorSshHandshakeCapture(
    src: { ip: string; port: number },
    dst: { ip: string; port: number },
  ): void {
    this.captureLog.captureTcpHandshake(src, dst);
    const remoteCap = (this.sshPeerDevice(dst.ip) as unknown as
      { executor?: { captureLog?: PacketCaptureLog } } | undefined)?.executor?.captureLog;
    if (remoteCap && remoteCap !== this.captureLog) remoteCap.captureTcpHandshake(src, dst);
  }

  private static async settleWire(times = 12): Promise<void> {
    for (let i = 0; i < times; i++) {
      await Promise.resolve();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  async runTelnetExecAsync(args: string[], piped?: string): Promise<ForegroundResult> {
    const vfsReader = { readFile: (path: string) => this.vfs.readFile(path) };
    const terminal = new TranscriptTerminal();
    const host = new DeviceNetkitHost({
      ...deviceWireDeps(this.localDevice as never, vfsReader),
      routeFailure: (ip) => this.telnetRouteFailure(ip),
      environment: () => this.exportedEnvironment(),
      user: () => ({ name: this.userMgr.currentUser, uid: this.userMgr.currentUid }),
      lookupUser: (name) => this.userMgr.getUser(name) ?? null,
      hostname: () => kernelHostname(this.vfs),
      size: () => null,
      readFile: (path) => this.vfs.readFile(path),
      tty: false,
    });
    const client = new NetkitTelnetClient(host, terminal);
    let exitCode = 0;
    client.onExit((code) => { exitCode = code; });
    await client.start(args);
    await client.idle();
    if (!client.exited) {
      await LinuxCommandExecutor.settleWire();
      const input = piped ?? this._scenarioStdin ?? '';
      const lines = input.split('\n');
      if (lines[lines.length - 1] === '') lines.pop();
      for (const line of lines) {
        if (client.exited) break;
        client.input(`${line}\n`);
        await client.idle();
        await LinuxCommandExecutor.settleWire();
      }
      if (!client.exited) {
        client.endOfInput();
        await LinuxCommandExecutor.settleWire();
      }
    }
    client.dispose();
    return terminal.result(exitCode);
  }

  private runSshKeyscan(args: string[], stdin?: string): { output: string; exitCode: number; stderr?: string; interleaved?: string } {
    const { output, stderr, exitCode, lines } = runSshKeyscanCommand(args, {
      resolve: (target: string) => this.resolvedHost(target),
      lookupFailure: (name) => this.lookupFailure(name),
      probe: (ip, port, hostKeyAlgorithms) => this.sshHostKeyProbe?.(ip, port, hostKeyAlgorithms) ?? null,
      readFile: (path) => {
        const absolute = this.vfs.normalizePath(path, this.cwd);
        return this.fileAccess().readFile(absolute);
      },
      readFailure: (path) => this.readFailureForUser(path),
      stdin,
    });
    return { output, exitCode, ...(stderr === '' ? {} : { stderr, interleaved: lines.map((line) => line.text).join('\n') }) };
  }

  private keygenHost(): SshKeygenHost {
    return vfsKeygenHost(this.fileAccess(), {
      uid: this.userMgr.currentUid,
      gid: this.userMgr.currentGid,
      user: this.userMgr.currentUser,
      hostname: kernelHostname(this.vfs),
      sshDir: `${this.sshHomeDir()}/.ssh`,
      cwd: this.cwd,
      release: OPENSSH_UBUNTU_22_04,
      zoneOffsetMinutes: (atMs) => ZonedDate.in(atMs, this.localZone()).offsetMinutes(),
      nowSeconds: () => Math.floor(this.simulatedDate().getTime() / 1000),
      agent: keygenAgentOf(this.agentPort()),
      writeRefusal: (absolute) => this.openRefusal(absolute),
    });
  }

  private runSshKeygen(args: string[], stdin?: string): SshKeygenOutcome {
    return runSshKeygenCommand(args, this.keygenHost(), stdin ?? this._scenarioStdin);
  }

  runSshKeygenInteractive(args: readonly string[], terminal: SshKeygenTerminal): Promise<number> {
    return runSshKeygenInteractiveOn(args.map(word => this.expandTilde(word)), this.keygenHost(), terminal);
  }

  /**
   * `ssh-copy-id [-i identity] [-p port] [user@]host` — install the local
   * public key into the remote user's ~/.ssh/authorized_keys so subsequent
   * logins can use public-key authentication.
   */
  private newestFirstPublicKeys(sshDirectory: string): string[] {
    const names = (this.vfs.listDirectory(sshDirectory) ?? [])
      .map((entry) => entry.name)
      .filter((name) => /^id.*\.pub$/.test(name) && !name.endsWith('-cert.pub'));
    const stamped = names.map((name) => ({ name, mtime: this.vfs.lstat(`${sshDirectory}/${name}`)?.mtime ?? 0 }));
    stamped.sort((a, b) => b.mtime - a.mtime || (a.name < b.name ? -1 : 1));
    return stamped.map((entry) => `${sshDirectory}/${entry.name}`);
  }

  async runSshCopyIdAsync(args: string[], offeredPassword: string): Promise<{ output: string; exitCode: number }> {
    const home = this.sshHomeDir();
    const typedPassword = (this._scenarioStdin ?? '').split('\n')[0];
    const password = offeredPassword !== '' ? offeredPassword : this.sshpassPassword ?? (typedPassword === '' ? undefined : typedPassword);
    return runSshCopyId(args.map((word) => this.expandTilde(word)), {
      home,
      readable: (path) => this.readForUser(path),
      refusal: (path) => this.readFailureForUser(path),
      newestPublicKey: () => this.newestFirstPublicKeys(`${home}/.ssh`)[0] ?? null,
      agentKeys: async () => {
        const port = this.agentPort();
        if (port === undefined) return [];
        const held = await port.identities();
        return held.map((entry) => `${sshPublicKeyFromBlob(entry.blob)?.algorithm ?? 'ssh-ed25519'} ${bytesToBase64(entry.blob)} ${entry.comment}`);
      },
      ssh: async (sshArgs, stdin) => {
        return this.runSshExecAsync([...sshArgs], password, undefined, stdin);
      },
      sftp: async (sftpArgs, keys) => this.installKeysOverSftp(sftpArgs, keys, password),
    });
  }

  private async installKeysOverSftp(
    args: readonly string[], keys: string, password: string | undefined,
  ): Promise<{ output: string; exitCode: number }> {
    const flagged = splitSshCommandLine([...args]);
    const target = flagged.positional[0] ?? '';
    const authority = /^(?:([^@]+)@)?(.+)$/.exec(target);
    const host = authority?.[2] ?? target;
    const user = authority?.[1] ?? this.userMgr.currentUser;
    const portIndex = args.indexOf('-p');
    const options = this.transferWireOptions(portIndex < 0 ? [] : ['-P', args[portIndex + 1]]);
    const resolution = await resolveSshTarget(this.localDevice as never, host, options.port, OPENSSH_SSH);
    if (resolution.kind === 'failed') return { output: resolution.line, exitCode: 255 };
    const opened = await this.tryOpenWireSftpFs(host, user, password ?? '', options, 'sftp', resolution.address);
    if (opened.fs === null) return { output: opened.denial ?? `${user}@${host}: Permission denied (publickey,password).`, exitCode: 255 };
    const fs = opened.fs;
    const directory = '.ssh';
    fs.mkdir(directory);
    const existing = fs.readFile(`${directory}/authorized_keys`);
    const previous = isOk(existing) ? existing.value : '';
    const separator = previous === '' || previous.endsWith('\n') ? '' : '\n';
    fs.writeFile(`${directory}/authorized_keys`, `${previous}${separator}${keys}`);
    fs.setPermissions(directory, 0o700);
    fs.setPermissions(`${directory}/authorized_keys`, 0o600);
    opened.release?.();
    return { output: '', exitCode: 0 };
  }

  /** All configured IPv4 addresses (for Host_Alias/CIDR matching in sudoers). */
  private getHostIps(): string[] {
    if (!this.ipNetworkCtx) return [];
    const ips: string[] = [];
    for (const name of this.ipNetworkCtx.getInterfaceNames()) {
      const info = this.ipNetworkCtx.getInterfaceInfo(name);
      if (info?.ip) ips.push(info.ip);
    }
    return ips;
  }

  private sudoActor(user: string): SudoActor {
    const groups = this.userMgr.getUserGroups(user);
    return { user, uid: this.userMgr.getUser(user)?.uid ?? -1, groups: groups.map((group) => group.name), gids: groups.map((group) => group.gid) };
  }

  private sudoPolicy(): SudoPolicyLoadResult {
    return loadSudoPolicy(this.vfs, { name: kernelHostname(this.vfs), addresses: this.getHostIps() }, () => this.wallNow());
  }

  private sudoRun(argv: readonly string[]): SudoInvocation | null {
    const invocation = argv[0] === 'sudo' ? sudoRunInvocation(argv.slice(1)) : null;
    return invocation === null ? null : this.runByPolicy(invocation);
  }

  private runByPolicy(invocation: SudoInvocation): SudoInvocation {
    if (invocation.settings.runasUser !== null || invocation.mode !== 'run') return invocation;
    const engine = this.sudoPolicy().engine;
    const [name = '', ...args] = this.sudoAuditedCommand(invocation);
    const oneself = engine?.runsAsOneself(this.sudoActor(this.userMgr.currentUser), this.sudoTarget(engine.runasDefault()), { path: resolveExePath(name), args });
    const runasUser = oneself === true ? this.userMgr.currentUser : engine?.runasDefault() ?? 'root';
    return runasUser === 'root' ? invocation : { ...invocation, settings: { ...invocation.settings, runasUser } };
  }

  private sudoTarget(runasUser: string): SudoTarget {
    return { actor: this.sudoActor(runasUser) };
  }

  private sudoDefaults(user = this.userMgr.currentUser, runasUser: string | null = null, command: readonly string[] | null = null): SudoDefaults {
    return this.sudoPolicy().engine?.defaultsFor(
      this.sudoActor(user), runasUser === null ? null : this.sudoTarget(runasUser),
      command === null ? null : { path: this.sudoJudgedPath(command[0]), args: command.slice(1) },
    ) ?? new SudoDefaults([]);
  }

  private sudoComplaints(): string {
    const load = this.sudoPolicy();
    const lines = [
      ...load.diagnostics.flatMap((diagnostic) => (diagnostic.kind === 'syntax' ? diagnostic.lines : [`sudo: ${diagnostic.text}`])),
      ...checkDefaults(load.tree.defaults).map((problem) => `sudo: ${problem.text}`),
      ...(load.engine === null ? ['sudo: no valid sudoers sources found, quitting', 'sudo: error initializing audit plugin sudoers_audit'] : []),
    ];
    return lines.map((line) => `${line}\n`).join('');
  }

  /**
   * The single real authorization decision for a `sudo <cmd> …`
   * invocation, shared by every dispatch path (the bash-interpreter
   * sudo-prefix handling and the network-command registry gate) so
   * they can never silently diverge on who's allowed to run what.
   */
  authorizeSudo(cmdName: string, args: readonly string[], runasUser = 'root', invokingUser = this.userMgr.currentUser): SudoAuthorization {
    const hostname = kernelHostname(this.vfs);
    if (!this.userMgr.getUser(runasUser)) {
      return { allowed: false, nopasswd: false, reason: 'unknown-target-user', invokingUser, runasUser, hostname };
    }
    const engine = this.sudoPolicy().engine;
    const actor = this.sudoActor(invokingUser);
    const target = this.sudoTarget(runasUser);
    const command = { path: this.sudoJudgedPath(cmdName), args };
    const defaults = engine?.defaultsFor(actor, target, command);
    const facts = { invokingUser, runasUser, hostname, logfile: defaults?.logfile };
    if (engine === null || defaults === undefined) return { ...facts, allowed: false, nopasswd: false, reason: 'sudoers-missing' };
    const authenticates = defaults.flag('authenticate', true);
    const verdict = engine.evaluate(actor, target, command);
    if (verdict.kind === 'allowed') return { ...facts, allowed: true, nopasswd: verdict.spec.tags.nopasswd ?? !authenticates, reason: 'ok', spec: verdict.spec };
    const reason = verdict.kind === 'unknown-user' ? 'not-in-sudoers' : verdict.kind === 'unknown-host' ? 'not-on-host' : 'command-not-allowed';
    return { ...facts, allowed: false, nopasswd: !authenticates, reason };
  }

  /** Append the matching `/var/log/auth.log` line for a sudo decision
   *  (a no-op when rsyslog isn't running, exactly like real syslog). Real
   *  sudo additionally appends to `Defaults logfile=PATH` when set — *in
   *  addition to* syslog, not instead of it. */
  writeSudoAuditLine(kind: 'success' | 'password-required' | 'not-in-sudoers' | 'not-on-host' | 'command-not-allowed' | number, auth: SudoAuthorization, loggedCommand: string, argv: readonly string[] = [loggedCommand]): void {
    const tty = this.terminalName();
    const reason = kind === 'password-required' ? 'a password is required ; ' : typeof kind === 'number'
      ? `${kind} incorrect password attempt${kind === 1 ? '' : 's'} ; `
      : kind === 'success' ? '' : kind === 'not-in-sudoers' ? 'user NOT in sudoers ; ' : kind === 'not-on-host' ? 'user NOT authorized on host ; ' : 'command not allowed ; ';
    const text = `${padToWidth(auth.invokingUser, 8, 'right')} : ${reason}${tty === null ? '' : `TTY=${tty} ; `}PWD=${this.cwd} ; USER=${auth.runasUser} ; COMMAND=${loggedCommand}`;
    this.logMgr.logAuth('sudo', text, 0);
    this.auditLog.record('USER_CMD', userMessageFields(
      { ...this.auditSender(), pid: this.currentBashPid() },
      userCommandBody({ cwd: this.cwd, argv, exe: resolveExePath('sudo'), tty: tty ?? '?', success: kind === 'success' }),
    ));
    if (auth.logfile) {
      const existingCustom = this.vfs.readFile(auth.logfile) ?? '';
      this.vfs.writeFile(auth.logfile, `${existingCustom}${fmtSyslogTimestamp(simulationDate(), this.identity.timezone)} ${auth.hostname} sudo: ${text}\n`, 0, 0, 0o022);
    }
  }

  private readonly sudoTickets = new SudoTickets();

  private addPamEnvironment(entries: readonly string[]): void {
    if (this._cmdEnv === undefined) return;
    for (const entry of entries) {
      const end = entry.indexOf('=');
      if (end > 0) this._cmdEnv[entry.slice(0, end)] ??= entry.slice(end + 1);
    }
  }

  private environmentUnderSudo(invocation: SudoInvocation, caller: Readonly<Record<string, string>>): Record<string, string> {
    const target = this.userMgr.getUser(invocation.settings.runasUser ?? 'root') ?? this.userMgr.getUser('root');
    const [name = '', ...args] = this.sudoAuditedCommand(invocation);
    const defaults = this.sudoDefaults(this.userMgr.currentUser, invocation.settings.runasUser ?? 'root', [name, ...args]);
    return sudoEnvironment({
      caller, settings: defaults.settings, securePath: defaults.securePath,
      target: { username: target?.username ?? 'root', home: target?.home ?? '/root', shell: target?.shell ?? '/bin/bash' },
      invoker: { username: this.userMgr.currentUser, uid: this.userMgr.currentUid, gid: this.userMgr.currentGid },
      command: this.sudoLoggedCommand(name, args),
      preservesAll: invocation.flags.has('preserve-env'), preserved: invocation.settings.preservedVariables,
      resetsHome: invocation.flags.has('reset-home'), startsShell: invocation.flags.has('shell'),
      assigned: invocation.environment,
    });
  }

  sudoRemembers(user: string): boolean {
    const terminal = this.sudoTerminal();
    return terminal !== null && this.sudoTickets.remembers(user, terminal, this.wallNow(), this.sudoDefaults(user).timestampTimeoutMinutes);
  }

  private sudoTerminal(): string | null {
    const tty = this.terminalName();
    return tty === null ? null : `${tty}:${this.auditIdentity().ses}`;
  }

  private grantSudoTicket(user: string): void {
    const terminal = this.sudoTerminal();
    if (terminal !== null) this.sudoTickets.grant(user, terminal, this.wallNow());
  }

  private forgetSudoTickets(mode: 'invalidate' | 'kill'): void {
    const terminal = this.sudoTerminal();
    if (mode === 'kill') this.sudoTickets.forgetUser(this.userMgr.currentUser);
    else if (terminal !== null) this.sudoTickets.forget(this.userMgr.currentUser, terminal);
  }

  authenticateSudo(account: string, password: string, loginName = this.loginName()): boolean {
    return this.sudoPam.authenticateAttempt(account, password, this.userMgr.currentUser, loginName);
  }

  abandonSudoAuthentication(attempts: number, commandLine: string): void {
    this.sudoPam.abandonAuthentication();
    const parsed = parseSudoCommandLine(commandLine.trim().split(/\s+/).slice(1), this.terminalColumns());
    if (parsed.ok === false) return;
    const invocation = parsed.invocation;
    const runAs = invocation.settings.runasUser ?? 'root';
    if (invocation.mode !== 'run') {
      const pseudo = invocation.mode === 'validate' ? 'validate' : 'list';
      this.writeSudoAuditLine(attempts, this.authorizeSudo(pseudo, [], runAs), pseudo);
      return;
    }
    const [cmdName, ...args] = this.sudoAuditedCommand(invocation);
    const auth = this.authorizeSudo(cmdName ?? '', args, runAs);
    this.writeSudoAuditLine(attempts, auth, this.sudoLoggedCommand(cmdName ?? '', args), [cmdName ?? '', ...args]);
  }

  private sudoLoggedCommand(cmdName: string, args: readonly string[]): string {
    return [this.sudoCommandPath(cmdName), ...args].join(' ');
  }

  private sudoJudgedPath(name: string): string {
    return name === 'sudoedit' ? name : this.sudoCommandPath(name);
  }

  private sudoCommandPath(name: string): string {
    const resolver = new CommandResolver(this.shellIntrospection(this.sudoDefaults().securePath ?? SUDO_SECURE_PATH));
    return resolver.resolveAll(name, { forcePath: true }).find((candidate) => candidate.kind === 'file')?.path ?? resolveExePath(name);
  }

  private sudoAuditedCommand(invocation: SudoInvocation): string[] {
    if (!invocation.flags.has('shell')) return [...invocation.command];
    const shell = this.sudoShellPath(invocation);
    return invocation.command.length === 0 ? [shell] : [shell, '-c', sudoLoggedArguments(sudoShellCommand(invocation.command))];
  }

  private sudoShellPath(invocation: SudoInvocation): string {
    if (invocation.flags.has('login-shell')) {
      return this.userMgr.getUser(invocation.settings.runasUser ?? 'root')?.shell ?? '/bin/sh';
    }
    const exported = this.environmentOfCommand().SHELL;
    return exported !== undefined && exported !== '' ? exported : this.userMgr.getUser(this.userMgr.currentUser)?.shell ?? '/bin/sh';
  }

  admitSudo(
    cmdName: string, args: readonly string[], runAs: string, standardInput: string | null, request: SudoRequest = {},
  ): SudoAdmission {
    const { service, asksNobody = false } = request;
    const said = { prompts: this.sudoComplaints(), input: standardInput ?? '' };
    const refuse = (stderr: string): SudoAdmission => ({
      refusal: { output: '', stderr: `${said.prompts}${stderr === '' ? '' : `${stderr}\n`}`, exitCode: 1 },
      close: () => undefined, sessionUmask: SESSION_UMASK, sessionLimits: defaultRlimits(), environment: () => [], prompts: '', input: '',
    });
    if (this.sudoLosesPrivileges()) return refuse(SUDO_NO_NEW_PRIVILEGES);
    const auth = this.authorizeSudo(cmdName, args, runAs);
    const command = this.sudoLoggedCommand(cmdName, args);
    const argv = [cmdName, ...args];
    const user = auth.invokingUser;
    if (auth.reason === 'unknown-target-user') return refuse(`sudo: unknown user ${runAs}`);
    if (auth.reason === 'sudoers-missing') return refuse('');
    if (this.sudoLacksRequiredTerminal()) return refuse(SUDO_NEEDS_TTY);
    const denied = !auth.allowed;
    const challenge = this.sudoChallenge(user, runAs, [cmdName, ...args], request.prompt ?? null);
    const identified = this.sudoPam.isAuthenticated(challenge.account) || this.sudoRemembers(user);
    const actsAsSelf = this.userMgr.getUser(runAs)?.uid === this.userMgr.currentUid;
    const mustAnswer = !auth.nopasswd && this.userMgr.currentUid !== 0 && !actsAsSelf && !identified;
    if (standardInput === null && mustAnswer && this.sudoCannotAsk(asksNobody)) {
      this.writeSudoAuditLine('password-required', auth, command, argv);
      return refuse(asksNobody ? SUDO_NEEDS_PASSWORD : `${SUDO_NEEDS_TERMINAL}\n${SUDO_NEEDS_PASSWORD}`);
    }
    if (denied && standardInput !== null && mustAnswer) {
      const answered = this.sudoIdentify(said, user, challenge, service);
      if (answered.ok === false) return this.sudoIdentityRefusal(answered, auth, command, argv, refuse);
      answered.abandon();
    }
    if (denied) this.sudoPam.abandonAuthentication();
    if (auth.reason === 'not-in-sudoers') {
      this.writeSudoAuditLine('not-in-sudoers', auth, command, argv);
      return refuse(sudoNotInSudoers(user));
    }
    if (auth.reason === 'not-on-host') {
      this.writeSudoAuditLine('not-on-host', auth, command, argv);
      return refuse(`${user} is not allowed to run sudo on ${auth.hostname}.  This incident will be reported.`);
    }
    if (auth.reason === 'command-not-allowed') {
      this.writeSudoAuditLine('command-not-allowed', auth, command, argv);
      return refuse(`Sorry, user ${user} is not allowed to execute '${command}' as ${runAs} on ${auth.hostname}.`);
    }
    const entry = standardInput !== null && mustAnswer ? this.sudoIdentify(said, user, challenge, service)
      : { ...this.sudoPam.enter(challenge.account, null, service, user), attempts: 0 };
    if (entry.ok === false) return this.sudoIdentityRefusal(entry, auth, command, argv, refuse);
    this.writeSudoAuditLine('success', auth, command, argv);
    if (!auth.nopasswd && this.userMgr.currentUid !== 0 && (standardInput !== null || identified)) this.grantSudoTicket(user);
    const { umask: sessionUmask, limits: sessionLimits } = entry.begin(runAs);
    const close = this.enterSudoDirectory(auth, runAs, entry.close);
    return { refusal: null, close, sessionUmask, sessionLimits, environment: entry.environment, prompts: said.prompts, input: said.input };
  }

  sudoChallengeAs(user: string, words: readonly string[]): SudoChallenge | null {
    return this.runAsUserSync(user, () => this.sudoChallengeFor(words));
  }

  authenticateSudoAs(user: string, account: string, password: string): boolean {
    const loginName = this.loginName();
    return this.runAsUserSync(user, () => this.authenticateSudo(account, password, loginName));
  }

  sudoChallengeFor(words: readonly string[]): SudoChallenge | null {
    const parsed = parseSudoCommandLine(words, this.terminalColumns());
    if (parsed.ok === false) return null;
    const invocation = parsed.invocation;
    const user = this.userMgr.currentUser;
    const runAs = this.userMgr.getUser(invocation.settings.runasUser ?? 'root');
    if (this.userMgr.currentUid === 0 || runAs === undefined || this.sudoPolicy().engine === null || this.sudoLacksRequiredTerminal()) return null;
    if (!invocation.settings.ignoreTicket && this.sudoRemembers(user)) return null;
    if (invocation.mode === 'run') {
      const [name = '', ...args] = this.sudoAuditedCommand(invocation);
      const due = !this.authorizeSudo(name, args, runAs.username).nopasswd && runAs.uid !== this.userMgr.currentUid;
      return due ? this.sudoChallenge(user, runAs.username, [name, ...args], invocation.settings.prompt) : null;
    }
    const pseudo = invocation.mode === 'validate' ? 'validate' : 'list';
    if (this.sudoPseudoCommandWaived(pseudo, user)) return null;
    return this.sudoChallenge(user, runAs.username, pseudo === 'list' ? null : [pseudo], invocation.settings.prompt);
  }

  private sudoPseudoCommandWaived(pseudo: 'list' | 'validate', user: string): boolean {
    return this.userMgr.currentUid === 0 || this.sudoPolicy().engine?.waivesPassword(this.sudoActor(user), pseudo === 'list' ? 'listpw' : 'verifypw') === true;
  }

  private sudoLacksRequiredTerminal(): boolean {
    return !this.hasControllingTty() && this.sudoDefaults().flag('requiretty', false);
  }

  private sudoCannotAsk(asksNobody: boolean): boolean {
    return asksNobody || !this.hasControllingTty();
  }

  private enterSudoDirectory(auth: SudoAuthorization, runAs: string, close: () => void): () => void {
    const configured = auth.spec?.options.cwd ?? this.sudoDefaults(auth.invokingUser, runAs).text('runcwd');
    if (configured === undefined || configured === '*') return close;
    const home = this.userMgr.getUser(runAs)?.home ?? '/';
    const directory = configured.startsWith('~') ? `${home}${configured.slice(1)}` : configured;
    if (this.vfs.resolveInode(directory)?.type !== 'directory') return close;
    const outer = this.cwd;
    this.cwd = directory;
    if (this._cmdEnv !== undefined) this._cmdEnv.PWD = directory;
    return () => {
      close();
      this.cwd = outer;
    };
  }

  sudoChallenge(user: string, runAs: string, command: readonly string[] | null, typedPrompt: string | null = null): SudoChallenge {
    const defaults = this.sudoDefaults(user, runAs, command);
    const account = command === null ? user
      : defaults.flag('rootpw', false) ? 'root'
        : defaults.flag('runaspw', false) ? defaults.text('runas_default') ?? 'root'
          : defaults.flag('targetpw', false) ? runAs : user;
    const hostname = kernelHostname(this.vfs);
    const words: Readonly<Record<string, string>> = { h: hostname.split('.')[0], H: hostname, p: account, u: user, U: runAs, '%': '%' };
    const prompt = (typedPrompt ?? defaults.text('passprompt') ?? SUDO_PROMPT).replace(/%([hHpuU%])/g, (_, name: string) => words[name]);
    return { account, prompt, tries: defaults.number('passwd_tries', SUDO_PASSWORD_TRIES), wrong: defaults.text('badpass_message') ?? 'Sorry, try again.' };
  }

  private sudoIdentify(
    said: { prompts: string; input: string }, user: string, challenge: SudoChallenge, service: string | undefined,
  ): SudoEntry & { readonly attempts: number } {
    let messages = '';
    for (let attempts = 0; ; attempts++) {
      if (attempts >= challenge.tries) return { ok: false, stage: 'authentication', messages, attempts };
      said.prompts += `${messages}${challenge.prompt}`;
      if (said.input === '') {
        said.prompts += '\nsudo: no password was provided\n';
        return { ok: false, stage: 'authentication', messages: '', attempts };
      }
      const end = said.input.indexOf('\n');
      const typed = end === -1 ? said.input : said.input.slice(0, end);
      said.input = end === -1 ? '' : said.input.slice(end + 1);
      const entry = this.sudoPam.enter(challenge.account, typed, service, user);
      if (entry.ok === true || entry.stage !== 'authentication') return { ...entry, attempts: attempts + 1 };
      messages = entry.messages;
      if (attempts + 1 < challenge.tries) said.prompts += `${challenge.wrong}\n`;
    }
  }

  private sudoIdentityRefusal<T>(
    entry: Extract<SudoEntry, { ok: false }> & { readonly attempts: number }, auth: SudoAuthorization, command: string, argv: readonly string[], refuse: (stderr: string) => T,
  ): T {
    if (entry.stage !== 'authentication') return refuse(`${entry.messages}sudo: account validation failure, is your account locked?`);
    if (entry.attempts === 0) {
      this.writeSudoAuditLine('password-required', auth, command, argv);
      return refuse(SUDO_NEEDS_PASSWORD);
    }
    this.writeSudoAuditLine(entry.attempts, auth, command, argv);
    return refuse(`${entry.messages}sudo: ${entry.attempts} incorrect password attempt${entry.attempts === 1 ? '' : 's'}`);
  }

  /** First non-loopback IPv4 address configured on this machine. */
  private firstConfiguredIp(): string | null {
    if (!this.ipNetworkCtx) return null;
    for (const name of this.ipNetworkCtx.getInterfaceNames()) {
      if (name === 'lo') continue;
      const info = this.ipNetworkCtx.getInterfaceInfo(name);
      if (info?.ip && info.isUp) return info.ip;
    }
    return null;
  }

  private firstConfiguredIpv6(): string | null {
    if (!this.ipNetworkCtx) return null;
    for (const name of this.ipNetworkCtx.getInterfaceNames()) {
      if (name === 'lo') continue;
      const info = this.ipNetworkCtx.getInterfaceInfo(name);
      if (!info?.isUp) continue;
      for (const v6 of info.ipv6 ?? []) {
        if (v6.scope === 'global') return v6.address;
      }
    }
    return null;
  }

  private isIPv6Literal(host: string): boolean {
    return host.includes(':') && /^[0-9a-fA-F:]+(%[a-zA-Z0-9_-]+)?$/.test(host);
  }

  /** Wire the device's socket table so netstat/ss output is dynamic */
  setSocketTable(table: SocketTable): void {
    this.socketTable = table;
    this.localDatagramSockets.shareInodes(table.inodes);
    // SSH port-forwards bind their listeners on the very same table, so
    // `-L`/`-R`/`-D` tunnels surface through `ss` / `netstat`.
    const ownStack = (this.localDevice as { getTcpStack?: () => TcpStack } | null)?.getTcpStack?.();
    this.forwarding = new SshForwardingTable(table, ownStack);
    this.forwarding.onClientReleased((pid) => {
      if (this.processMgr.get(pid)) this.processMgr.exit(pid, 0);
    });
    // Now that the socket table exists, expose /proc/net/{tcp,udp} as
    // generated files that always reflect the live table. `/etc/services`
    // is seeded once at construction from the canonical SystemFiles list.
    const portsFs = new PortsFilesystem(this.vfs);
    portsFs.registerProcNet(
      () => this.kernelSocketRows(), () => this.protocolCounters(), () => this.kernelIpFacts(), () => this.localDatagramSockets.rows(),
    );
  }

  /** The SSH port-forwarding table — `-R` listeners are bound here too. */
  get forwardingTable(): SshForwardingTable | null {
    return this.forwarding;
  }

  /**
   * Share the owning machine's SSH session table so `who` / `w` / `last`
   * render from it — even inside compound commands and ssh exec mode,
   * which bypass LinuxMachine's standalone-only fast path.
   */
  setSessionTable(table: SshSessionTable): void {
    this.sessionTable = table;
  }

  private loginctlAction: LoginctlSessionAction | undefined;

  setLoginctlAction(action: LoginctlSessionAction): void {
    this.loginctlAction = action;
  }

  readonly commandPrivileges: CommandPrivilegePolicy = createDefaultCommandPrivileges();

  private portBindingPolicy: PortBindingPolicy | null = null;

  setPortBindingPolicy(policy: PortBindingPolicy): void {
    this.portBindingPolicy = policy;
  }

  portBindPermitted(port: number, uid = this.userMgr.currentUid): boolean {
    return this.portBindingPolicy === null || this.portBindingPolicy.permits(port, { uid });
  }

  holdsCapability(capability: LinuxCapability, program?: string): boolean {
    if (holdsCapability(this.privilegeActor(), capability)) return true;
    const granted = program === undefined ? null : this.vfs.fileCapabilitiesOf(program);
    return granted !== null && permitsCapability(granted, capability);
  }

  private privilegeActor(): PrivilegeActor {
    return {
      uid: this.userMgr.currentUid,
      user: this.userMgr.currentUser,
      groups: this.userMgr.processGroups().map(g => g.name),
      sysctl: (key: string) => {
        const text = this.vfs.readFile(`/proc/sys/${key.replace(/\./g, '/')}`);
        const value = text === null ? Number.NaN : Number.parseInt(text, 10);
        return Number.isNaN(value) ? null : value;
      },
    };
  }


  /**
   * The machine this shell runs on. Client commands anchor their host
   * lookup to it so a target is resolved by walking the cable plant from
   * here, not by scanning every device in the simulation
   * (docs/PRD-Frame-Only-Refactor.md P6).
   */
  private localDevice: object | null = null;

  /**
   * Ce que le noyau a vu au demarrage, lu la ou chaque fait vit deja :
   * l'identite pour la banniere et la version, le profil materiel pour
   * le processeur, la memoire, le chassis, le disque racine et les
   * cartes. `dmesg` en portait sa propre copie, qui contredisait
   * `/proc/version`, `/proc/cpuinfo`, `/proc/meminfo` et `/sys/…/dmi`.
   */
  private bootFacts(): KernelBootFacts {
    const hw = this.hardware;
    const racine = hw.storage.flatMap((d) => d.partitions).find((p) => p.mountPoint === '/');
    return {
      procVersion: this.identity.kernel.toProcVersion().trim(),
      kernelRelease: this.identity.kernel.release,
      cpuModel: hw.cpu.modelName,
      cpuFamily: hw.cpu.cpuFamily,
      cpuModelId: hw.cpu.model,
      cpuStepping: hw.cpu.stepping,
      memTotalKib: hw.memory.totalKib,
      installedKib: hw.memory.installedKib,
      dmiVendor: hw.manufacturer,
      dmiProduct: hw.productName,
      biosVersion: hw.firmware.version,
      biosDate: hw.firmware.releaseDate,
      rootPartition: racine?.name ?? 'sda1',
      rootFsType: racine?.fsType ?? 'ext4',
      adapters: hw.adapters.map((a) => ({ name: a.name, driver: a.driver, busInfo: a.busInfo })),
    };
  }

  private socketProcesses(): ProcessDirectory {
    return {
      get: (pid) => this.processMgr.get(pid),
      firstWithName: (comm) => this.processMgr.list({ comm })[0]?.pid,
      workersOf: (pid) => this.serviceMgr.workersOfMain(pid),
      mainOf: (pid) => this.serviceMgr.mainOfWorker(pid),
      socketDescriptorsOf: (pid) => {
        const sockets = new Map<number, number>();
        for (const descriptor of openDescriptors(this.descriptorSourcesFor(pid))) {
          const inode = /^socket:\[(\d+)\]$/.exec(descriptor.target)?.[1];
          if (inode !== undefined && !sockets.has(Number(inode))) sockets.set(Number(inode), descriptor.fd);
        }
        return sockets;
      },
    };
  }

  unixSocketOwners(row: UnixSocketRow): Array<{ pid: number; uid: number; name: string; fd: number }> {
    const target = socketName(row.inode);
    const owners: Array<{ pid: number; uid: number; name: string; fd: number }> = [];
    for (const pid of row.holders) {
      const process = this.processMgr.get(pid);
      const fd = openDescriptors(this.descriptorSourcesFor(pid)).find((descriptor) => descriptor.target === target)?.fd;
      if (process !== undefined && fd !== undefined) owners.push({ pid, uid: process.uid, name: kernelComm(process.comm), fd });
    }
    return owners;
  }

  unixFileDevice(path: string): number {
    return this.mountTable.deviceOf(path);
  }

  kernelSocketRows(): KernelSocketRow[] {
    if (this.socketTable === null) return [];
    return kernelSocketRows({
      table: this.socketTable,
      stack: this.tcpStackOfHost(),
      processes: this.socketProcesses(),
    });
  }

  private tcpStackOfHost(): TcpStack | null {
    const holder = this.localDevice as { getTcpStack?: () => TcpStack } | null;
    return holder?.getTcpStack?.() ?? null;
  }

  readonly socketCookies = new SocketCookies();

  destroySocket(row: KernelSocketRow): SocketDestroyOutcome {
    return destroyKernelSocket(row, this.tcpStackOfHost(), this.userMgr.currentUid === 0);
  }

  netstatInterfaces(): string {
    return renderNetstatInterfaces(this.ipNetworkCtx);
  }

  private ttyDevice: TtyDevice;
  private ttyLookup: (name: string) => TtyDevice | undefined = () => undefined;

  private get windowSize(): WindowSize { return this.ttyDevice.windowSize; }

  getWindowSize(): WindowSize { return this.ttyDevice.windowSize; }

  setWindowSize(size: WindowSize): void {
    this.ttyDevice.windowSize = size;
  }

  attachTtyDevices(lookup: (name: string) => TtyDevice | undefined): void {
    this.ttyLookup = lookup;
  }

  private runsOnTerminal(): boolean {
    return this._cmdEnv?.['SSH_NO_TTY'] !== '1' && this.env.get('SSH_NO_TTY') !== '1';
  }

  private hasControllingTty(): boolean {
    return this.runsOnTerminal() && !this.suStack.some((frame) => frame.ownSession === true);
  }

  private hostidAddress(): string {
    const hosts = this.vfs.readFile('/etc/hosts') ?? '';
    const name = (this.localDevice as { getHostname?: () => string } | null)?.getHostname?.() ?? 'localhost';
    for (const line of hosts.split('\n')) {
      const fields = line.replace(/#.*/, '').trim().split(/\s+/);
      if (fields.length > 1 && /^\d+\.\d+\.\d+\.\d+$/.test(fields[0]) && fields.slice(1).includes(name)) return fields[0];
    }
    return '127.0.0.1';
  }

  private runClosed(argv: readonly string[], isSudo: boolean): { stdout: string; stderr: string; exitCode: number } {
    const aliasColor = this.displayColor;
    this.displayColor = false;
    const program = this.shippedBinaryInvocation([...argv]);
    let result: ReturnType<LinuxCommandExecutor['dispatch']>;
    try {
      this.startedFrom = this.noteProgramTyped(program[0], argv[0]);
      const ran = this.dispatch(program[0], program.slice(1), undefined, isSudo);
      result = program[0] === argv[0] ? ran : underTypedName(ran, program[0], argv[0]);
    } finally {
      this.displayColor = aliasColor;
    }
    const closed = endedLine;
    const printsNothing = program[0] === 'echo' && argv.slice(1).some((word) => /^-[neE]*n[neE]*$/.test(word));
    const echoLine = program[0] === 'echo' && !printsNothing && result.exitCode === 0;
    return { stdout: echoLine ? `${result.output}\n` : writesLines(program) ? closed(result.output) : result.output, stderr: closed(result.stderr ?? ''), exitCode: result.exitCode };
  }

  private sttyHost(standardInputIsTerminal: boolean, outputPiped: boolean): SttyHost {
    const exported = Number.parseInt(this._cmdEnv?.['COLUMNS'] ?? '', 10);
    const fallback = Number.isFinite(exported) && exported > 0 ? exported : 80;
    const windowColumns = this.windowSize.cols;
    return {
      standardInput: standardInputIsTerminal ? this.ttyDevice : null,
      columns: !outputPiped && windowColumns > 0 ? windowColumns : fallback,
      openDevice: (path) => this.openTtyDevice(path),
    };
  }

  private openTtyDevice(path: string): TtyDevice | { readonly errno: SttyErrno } {
    const absolute = this.vfs.normalizePath(path, this.cwd);
    if (absolute === '/dev/tty') return this.hasControllingTty() ? this.ttyDevice : { errno: 'ENXIO' };
    const slave = /^\/dev\/(pts\/\d+|tty\d+)$/.exec(absolute);
    const live = slave !== null ? this.ttyLookup(slave[1]) : undefined;
    const inode = this.vfs.resolveInode(absolute);
    if (inode === null && live === undefined) return { errno: 'ENOENT' };
    if (inode !== null && !this.checkPermission(inode, 'r')) return { errno: 'EACCES' };
    return live ?? { errno: 'ENOTTY' };
  }

  ptyExists(name: string): boolean {
    return name === this.defaultTty.name || this.ttyLookup(name) !== undefined || (this.sessionTable?.list().some((session) => session.onTerminal && session.tty === name) ?? false);
  }

  terminalColumns(): number {
    const columns = Number.parseInt(this.env.get('COLUMNS') ?? '', 10);
    if (Number.isFinite(columns) && columns > 0) return columns;
    return this.windowSize.cols > 0 ? this.windowSize.cols : DEFAULT_WINDOW_SIZE.cols;
  }

  protocolCounters(): ProtocolCounters {
    const holder = this.localDevice as { getProtocolCounters?: () => ProtocolCounters } | null;
    return holder?.getProtocolCounters?.() ?? newProtocolCounters();
  }

  kernelIpFacts(): KernelIpFacts {
    const holder = this.localDevice as Partial<KernelIpFactsSource> | null;
    return holder?.getKernelIpFacts?.() ?? STANDALONE_KERNEL_IP_FACTS;
  }
  setLocalDevice(device: object): void { this.localDevice = device; }
  getLocalDevice(): object | null { return this.localDevice; }

  private sshHostKeyProbe: SshHostKeyProbe | null = null;
  setSshHostKeyProbe(probe: SshHostKeyProbe): void {
    this.sshHostKeyProbe = probe;
  }

  private setStackEphemeralRangeFn: ((min: number, max: number) => void) | null = null;
  setEphemeralRangeApplier(fn: (min: number, max: number) => void): void {
    this.setStackEphemeralRangeFn = fn;
  }
  applyUnprivilegedPortStart(start: number): boolean {
    if (this.portBindingPolicy === null || this.socketTable === null) return false;
    if (!Number.isInteger(start) || start < 0 || start > 65535) return false;
    if (this.socketTable.getEphemeralRange().min < start) return false;
    this.portBindingPolicy.unprivilegedPortStart = start;
    return true;
  }

  acceptsEphemeralRange(min: number, max: number): boolean {
    if (!Number.isInteger(min) || !Number.isInteger(max)) return false;
    if (min < 1 || max > 65535 || max < min) return false;
    return this.portBindingPolicy === null || min >= this.portBindingPolicy.unprivilegedPortStart;
  }

  applyEphemeralRange(min: number, max: number): void {
    this.socketTable?.setEphemeralRange(min, max);
    this.setStackEphemeralRangeFn?.(min, max);
  }

  private ephemeralPoolFreeChecker: (() => boolean) | null = null;
  setEphemeralPoolFreeChecker(fn: () => boolean): void {
    this.ephemeralPoolFreeChecker = fn;
  }
  hasFreeEphemeralPort(): boolean {
    return this.ephemeralPoolFreeChecker ? this.ephemeralPoolFreeChecker() : true;
  }

  private utmpSync: import('./network/UtmpSync').UtmpSync | null = null;

  setUtmpSync(sync: import('./network/UtmpSync').UtmpSync): void {
    this.utmpSync = sync;
  }

  spawnSystemProcess(user: string, command: string): number {
    const account = this.userMgr.getUser(user);
    const uid = account?.uid ?? 0;
    return this.processMgr.spawn({ command, user, uid, gid: account?.gid ?? uid }).pid;
  }

  nameSystemProcess(pid: number, comm: string): void {
    this.processMgr.nameThread(pid, comm);
  }

  reapSystemProcess(pid: number): void {
    this.processMgr.kill(pid, 'SIGKILL', { silent: true });
  }

  /** Build the context object passed to ps/top/kill/pgrep/pkill commands. */
  private processCmdContext() {
    return {
      pm: this.processMgr,
      userUid: (name: string) => this.userMgr.resolveUid(name),
      utf8Locale: isUtf8Locale(localeCategory(this.commandEnvironment(), 'LC_CTYPE')),
      groupGid: (name: string) => this.userMgr.resolveGid(name),
      currentUser: this.userMgr.currentUser,
      currentUid: this.userMgr.currentUid,
      tty: this.controllingTerminal(),
      shellPid: this.shellPid,
      zone: this.localZone(),
      currentPid: this.currentBashPid(),
      readFile: (path: string) => this.vfs.readFile(this.vfs.normalizePath(path, this.cwd)),
      cgroupOf: (pid: number) => this.cgroupPathFor(pid),
      jobs: this.jobTable,
      uptimeSeconds: this.lifecycle.uptimeSeconds(),
      memory: this.hardware.memory,
    };
  }

  private runWrapped(
    command: readonly string[], env: Record<string, string> | undefined, stdin: string | undefined, outputPiped: boolean | undefined,
  ): { output: string; exitCode: number; stderr?: string } {
    return this.dispatchFromInterpreter(stdin ? [...command, stdin] : [...command], env, undefined, outputPiped, stdin);
  }

  private journaling(streams: SystemdCatPlan, pid: number, name: string): (result: DispatchedCommand) => DispatchedCommand {
    const { journald } = this.logMgr;
    const ucred = { pid, uid: this.userMgr.currentUid, gid: this.userMgr.currentGid };
    const encoder = new TextEncoder();
    const connected = (request: JournalStreamRequest) => {
      const stream = journald.openStdoutStream(ucred);
      stream.feed(encoder.encode(streamPreamble(request)));
      return stream;
    };
    const out = connected(streams.stdout);
    const error = streams.stderr === null ? out : connected(streams.stderr);
    return (result) => {
      const stdout = result.output !== '' && writesLines([name]) && !result.output.endsWith('\n') ? `${result.output}\n` : result.output;
      const stderr = result.stderr ?? '';
      const written = result.chunks ?? [{ fd: 1 as const, text: stdout }, { fd: 2 as const, text: stderr === '' || stderr.endsWith('\n') ? stderr : `${stderr}\n` }];
      for (const { fd, text } of written) (fd === 1 ? out : error).feed(encoder.encode(text));
      for (const stream of new Set([out, error])) stream.close();
      return { output: '', stderr: '', exitCode: result.exitCode };
    };
  }

  private runAaExec(args: string[], stdin: string | undefined, outputPiped: boolean): DispatchedCommand {
    const own = this.toolProcess(['aa-exec', ...args]);
    const { pid } = own.process;
    const plan = planAaExec(args, pid);
    const refused = (out: ToolOutput): DispatchedCommand => {
      this.endToolProcess(own, out.exitCode);
      return asDispatch({ stdout: out.stdout, stderr: out.stderr, exitCode: out.exitCode, interleaved: out.combined });
    };
    if (!('command' in plan)) return refused(plan);
    if (plan.profile !== null) {
      const changed = this.appArmor.changesLabelTo(plan.profile);
      if (changed === 'ENOENT') return refused(aaExecFailure(pid, `profile '${plan.profile}' does not exist`));
      if (changed === 'EACCES') return refused(aaExecFailure(pid, `insufficient permissions to change to the profile '${plan.profile}'`));
    }
    const errno = this.execvpErrno(plan.command[0]);
    if (errno !== null) return refused(aaExecFailure(pid, `Failed to execute "${plan.command[0]}": ${strerror(errno)}`));
    if (plan.profile !== null) this.appArmor.nextProgramTakes(plan.profile);
    const outcome = this.execInto('aa-exec', own, plan.command, this._cmdEnv, stdin, outputPiped, SILENT);
    const told = narrated(plan, pid);
    return told === '' ? outcome : { ...outcome, stderr: told + (outcome.stderr ?? '') };
  }

  private profileModeHost(): ProfileModeHost {
    const { vfs } = this;
    return {
      files: this.policyFilesystem(), mayWritePolicy: this.userMgr.currentUid === 0, workingDirectory: this.cwd,
      which: (program) => {
        const located = this.executableNamed(program, this.commandEnvironment());
        return typeof located === 'string' ? null : located.path;
      },
      realPath: (path) => vfs.realpath(path), exists: (path) => vfs.exists(path),
      write: (path, text) => { vfs.writeFile(path, text, 0, 0, 0o022); },
      link: (path, target) => { vfs.createSymlink(path, target, 0, 0); },
      unlink: (path) => { if (vfs.getType(path) !== null) vfs.deleteFile(path); },
      parser: (args) => this.runApparmorParser('/sbin/apparmor_parser', args),
    };
  }

  changeProfileMode(verb: ProfileModeVerb, args: readonly string[]): ToolOutput { return runProfileModeTool(this.profileModeHost(), verb, args); }

  private learningToolHost(): LearningToolHost {
    const { vfs } = this;
    const lines = (command: string, args: string[]): string => this._registryCommandHook?.(command, args)?.output ?? '';
    const { files, mayWritePolicy, workingDirectory, which, realPath, exists, write, unlink, parser } = this.profileModeHost();
    return {
      files, mayWritePolicy, workingDirectory, which, realPath, exists, write, unlink, parser,
      isExecutable: (path) => ((vfs.resolveInode(path)?.permissions ?? 0) & 0o111) !== 0,
      librariesOf: (program) => (shippedCommandAt(program, vfs.readFile(program, false)) === null ? [] : [C_LIBRARY]),
      diff: (from, to) => cmdDiff({
        readFile: (path) => [from, to].find(({ name }) => name === path)?.text ?? null, normalizePath: (path) => path, linkTarget: () => null, list: () => null,
        stat: () => ({ type: 'file', mtimeMs: this.wallNow() }), lstat: () => ({ type: 'file', mtimeMs: this.wallNow() }), now: () => this.wallNow(),
        formatTime: (ms) => formatStatTime(ms, this.localZone()),
      }, '/', ['-u', '-p', from.name, to.name]).output,
      dateText: () => formatLocalTime('%a %b %e %H:%M:%S %Y', this.wallNow(), this.identity.timezone),
      appArmorMounted: this.vfs.exists('/sys/kernel/security/apparmor/profiles') && mayWritePolicy,
      rateLimit: {
        get: () => vfs.readFile(PRINTK_RATE_LIMIT) ?? '5',
        set: (value) => { vfs.writeFile(PRINTK_RATE_LIMIT, value, 0, 0, 0o022); },
      },
      logWarning: (text) => { this._registryCommandHook?.('logger', ['-p', 'kern.warn', text]); },
      newMark: () => md5Hex(`${this.wallNow()}`),
      listeners: (program) => (program === 'ss'
        ? ['inet', 'inet6', 'link'].map((family) => lines('ss', ['-nlp', '--family', family])).join('\n') : lines('netstat', ['-nlp', '--protocol', 'inet,inet6'])),
      processes: () => this.processMgr.list().map(({ pid }) => pid),
      executableOf: (pid) => exeLinkOf(this.processLinkSources(), pid),
      labelOf: (pid) => this.appArmor.describeProcess(this.linuxProcess(pid)?.securityLabel ?? null, pid),
      argumentsOf: (pid) => (vfs.readFile(`/proc/${pid}/cmdline`) ?? '').replace(/\0$/, '').split('\0'),
    };
  }

  runLearningTool(tool: LearningTool, args: readonly string[], stdin: string | undefined): ToolOutput {
    const session = learningSession(this.learningToolHost(), tool, args);
    if (stdin !== undefined || !this.interactiveTerminal || this.childShellRunning) {
      return answeredFrom(session, stdin ?? '', (text) => {
        const path = `/tmp/apparmor-bugreport-${md5Hex(`${this.wallNow()}`).slice(0, 8)}.txt`;
        this.vfs.writeFile(path, text, this.userMgr.currentUid, this.userMgr.currentGid, 0o077);
        return path;
      });
    }
    const first = session.start();
    if (first.question === null) return first.output;
    const { currentUser } = this.userMgr;
    const shown: string[] = [];
    this.offerInteractive({
      kind: 'keyed-dialog', first, answer: (typed) => this.runAsUserSync(currentUser, () => session.answer(typed)),
      pagerFile: (text) => {
        const path = `/tmp/tmp${md5Hex(`${this.wallNow()} ${shown.length}`).slice(0, 8)}`;
        this.vfs.writeFile(path, text, 0, 0, 0o022);
        shown.push(path);
        return path;
      },
      leave: () => {
        this.runAsUserSync(currentUser, () => session.abandon());
        for (const path of shown) this.vfs.deleteFile(path);
      },
    });
    return first.output;
  }

  private runSystemdCat(args: string[], stdin: string | undefined, outputPiped: boolean): DispatchedCommand {
    try {
      const plan = planSystemdCat(args);
      if (plan === 'help') return { output: systemdCatHelp(this.systemdPalette(outputPiped)), exitCode: 0 };
      if (plan === 'version') return { output: `${systemdVersionText(installedVersionIn(this.vfs, 'systemd'))}\n`, exitCode: 0 };
      const refused = this.execvpErrno(plan.command[0]);
      if (refused !== null) throw new ToolFailure(`Failed to execute process: ${strerror(refused)}`);
      const own = this.toolProcess(['systemd-cat', ...args]);
      return this.execInto('systemd-cat', own, plan.command, this._cmdEnv, stdin, true, SILENT, this.journaling(plan, own.process.pid, plan.command[0]));
    } catch (error) {
      if (!(error instanceof ToolFailure)) throw error;
      return { output: '', stderr: `${error.message}\n`, exitCode: 1 };
    }
  }

  private processOfNextTool: number | null = null;

  private toolProcess(words: readonly string[]): { readonly process: LinuxProcess; readonly forked: boolean } {
    const waiting = this.processOfNextTool;
    this.processOfNextTool = null;
    const present = waiting === null || waiting !== this.currentBashPid() ? undefined : this.processMgr.get(waiting);
    if (present instanceof LinuxProcess) return { process: present, forked: false };
    const child = this.processMgr.spawn({
      command: words.join(' '),
      user: this.userMgr.currentUser,
      uid: this.userMgr.currentUid,
      gid: this.userMgr.currentGid,
      ppid: this.currentBashPid(),
      tty: this.controllingTerminal(),
      cwd: this.cwd,
    });
    return { process: child as LinuxProcess, forked: true };
  }

  private endToolProcess(own: { readonly process: LinuxProcess; readonly forked: boolean } | null, exitCode: number): void {
    if (own === null || !own.forked) return;
    this.processMgr.exit(own.process.pid, exitCode);
    this.processMgr.reap(own.process.pid);
  }

  private processToolHost(own: () => LinuxProcess): ProcessToolHost {
    return {
      uid: this.userMgr.currentUid,
      cpuCount: this.hardware.cpu.logicalCpus,
      totalPages: this.memoryPages(),
      own,
      find: (pid) => this.linuxProcess(pid),
      list: () => this.processMgr.list().filter((process): process is LinuxProcess => process instanceof LinuxProcess),
      uidOf: (name) => this.userMgr.getUser(name)?.uid ?? null,
      renice: (pid, nice) => { this.processMgr.renice(pid, nice); },
    };
  }

  private linuxProcess(pid: number): LinuxProcess | undefined {
    const process = this.processMgr.get(pid);
    return process instanceof LinuxProcess ? process : undefined;
  }

  private memoryPages(): number {
    return Math.floor((this.hardware.memory.totalKib * 1024) / PAGE_SIZE_BYTES);
  }

  schedulableCpus(): number {
    const caller = this.linuxProcess(this.currentBashPid());
    return caller === undefined ? this.hardware.cpu.logicalCpus : affinityOf(caller, this.hardware.cpu.logicalCpus).length;
  }

  private runProcessTool(name: string, args: string[], stdin: string | undefined, outputPiped: boolean | undefined): DispatchedCommand {
    const environment = this._cmdEnv;
    let own: ReturnType<LinuxCommandExecutor['toolProcess']> | null = null;
    const plan = PROCESS_TOOLS[name](args, this.processToolHost(() => (own ??= this.toolProcess([name, ...args])).process));
    const lent = own as ReturnType<LinuxCommandExecutor['toolProcess']> | null;
    if (plan.exec === undefined || lent === null) {
      this.endToolProcess(lent, plan.exitCode);
      return asDispatch(plan);
    }
    return this.execInto(name, lent, plan.exec, environment, stdin, outputPiped, plan);
  }

  private execInto(
    name: string, own: { readonly process: LinuxProcess; readonly forked: boolean }, command: readonly string[],
    environment: Record<string, string> | undefined, stdin: string | undefined, outputPiped: boolean | undefined,
    before: ToolStreams = SILENT, received: (ran: DispatchedCommand) => DispatchedCommand = (ran) => ran,
  ): DispatchedCommand {
    const refused = this.execvpErrno(command[0], environment);
    if (refused !== null) {
      const failure = this.wrapperExecFailure(name, command[0], refused, name === 'nice' ? 'quoted' : 'failed-to-execute');
      this.endToolProcess(own, failure.exitCode);
      return precededBy(before, failure);
    }
    this.replaceImage(own.process, command);
    this.processOfNextTool = takesOverItsProcess(command) ? own.process.pid : null;
    let exitCode = 0;
    try {
      const ran = received(this.withProcessIdentity(own.process.pid, () => this.runWrapped(command, environment, stdin, outputPiped)));
      ({ exitCode } = ran);
      return precededBy(before, ran);
    } finally {
      this.endToolProcess(own, exitCode);
    }
  }

  private replaceImage(process: LinuxProcess, command: readonly string[]): void {
    process.command = command.join(' ');
    process.comm = basenameOf(command[0]);
    process.args = command.slice(1);
    process.exe = this.resolveExecutablePath(command[0]) ?? command[0];
  }

  private runSetsid(args: string[], stdin: string | undefined, outputPiped: boolean | undefined): DispatchedCommand {
    const environment = this._cmdEnv;
    const request = planSetsid(args);
    const { outcome, keepsTerminal } = request;
    if (outcome.exec === undefined) return asDispatch(outcome);
    if (this.leavesTheSessionAtOnce(request)) return this.runInNewSession(outcome.exec, keepsTerminal, environment);
    return this.execInto('setsid', this.processInNewSession(args, keepsTerminal), outcome.exec, environment, stdin, outputPiped);
  }

  private leavesTheSessionAtOnce({ forks, waits }: SetsidRequest): boolean {
    const adopted = this.processOfNextTool === this.currentBashPid() ? this.linuxProcess(this.currentBashPid()) : undefined;
    const leadsItsGroup = adopted === undefined ? this.currentBashPid() === this.typedShellPid() && this.monitorMode() : adopted.pgid === adopted.pid;
    return (forks || leadsItsGroup) && !waits;
  }

  private processInNewSession(args: readonly string[], keepsTerminal: boolean): ReturnType<LinuxCommandExecutor['toolProcess']> {
    const own = this.toolProcess(['setsid', ...args]);
    enterNewSession(own.process, keepsTerminal ? own.process.tty : '?');
    return own;
  }

  private runInNewSession(command: readonly string[], keepsTerminal: boolean, environment: Record<string, string> | undefined): DispatchedCommand {
    const refused = this.execvpErrno(command[0], environment);
    if (refused !== null) return { ...this.wrapperExecFailure('setsid', command[0], refused, 'failed-to-execute'), exitCode: 0 };
    const lastBackground = this.env.get('!');
    const spawned = this.spawnBackgroundJob(command.map(shellQuote).join(' '), false, undefined, environment, false, keepsTerminal ? this.controllingTerminal() : '?');
    if (lastBackground === undefined) this.env.delete('!');
    else this.env.set('!', lastBackground);
    if (spawned === null) return { output: '', exitCode: 0 };
    this.jobTable.abandon(spawned.jobId);
    return { output: '', exitCode: 0 };
  }

  private machineMs(): number {
    return this.clockPort.monotonic() + this.pendingWaitMs();
  }

  private readonly holdsLocks = (pid: number): boolean => this.processMgr.get(pid)?.isAlive() ?? false;

  private lslocksHost(): LslocksHost {
    return {
      procLocks: () => this.vfs.readFile('/proc/locks') ?? '',
      commandNameOf: (pid) => this.processMgr.get(pid)?.comm ?? null,
      fileHeldBy: (pid, inode) => {
        const directory = `/proc/${pid}/fd`;
        if (this.readRefusal(directory, this.userMgr.currentUid, this.userMgr.currentGid) !== null) return null;
        const held = openDescriptors(this.descriptorSourcesFor(pid)).find(({ fd, target }) => fd !== 0 && this.vfs.resolveInode(target)?.id === inode);
        return held === undefined ? null : { path: held.target, size: this.vfs.resolveInode(held.target)?.size ?? 0 };
      },
      mountPointOf: (major, minor) => this.mountTable.mountPointOfDevice({ major, minor }),
    };
  }

  private lockTarget(target: FlockRequest['target']): { readonly inode: number | null; readonly path: string; readonly owner: object } | string {
    if ('path' in target) {
      const path = this.vfs.normalizePath(target.path, this.cwd);
      if (this.vfs.resolveInode(path) === null) {
        const refusal = this.openRefusal(this.vfs.path(target.path, this.cwd).named, false);
        if (refusal !== null) return refusal === strerror('EISDIR') ? this.absenceReason(path) : refusal;
        const { uid, gid } = this.currentPathActor();
        if (!this.vfs.writeFile(path, '', uid, gid, this.umask)) return strerror('ENOSPC');
      } else {
        const refusal = this.readRefusal(path, this.userMgr.currentUid, this.userMgr.currentGid);
        if (refusal !== null) return refusal;
      }
      return { inode: this.vfs.resolveInode(path)?.id ?? null, path, owner: {} };
    }
    const { descriptor } = target;
    if (descriptor >= 0 && descriptor <= 2) {
      const path = openDescriptors(this.descriptorSourcesFor(this.currentBashPid())).find(({ fd }) => fd === descriptor)?.target ?? '';
      return { inode: this.vfs.resolveInode(path)?.id ?? null, path, owner: this.shellMemory };
    }
    const { descriptorOutputs, descriptorInputs } = this.shellMemory;
    const description = descriptorOutputs.get(descriptor) ?? descriptorInputs.get(descriptor);
    if (description === undefined) return strerror('EBADF');
    const path = 'path' in description ? description.path ?? '' : '';
    return { inode: path === '' ? null : this.vfs.resolveInode(path)?.id ?? null, path, owner: description };
  }

  private takeLock(request: FlockRequest, inode: number, owner: object, kind: LockKind): 'taken' | 'busy' | 'timed-out' {
    const { locks } = this.vfs;
    const patience = request.patienceSeconds ?? Infinity;
    const began = this.machineMs();
    for (;;) {
      const now = this.machineMs();
      const free = locks.freeAt(inode, kind, owner, now, this.holdsLocks);
      if (free <= now) return 'taken';
      if (patience <= 0) return 'busy';
      const left = patience - (now - began) / 1000;
      if (left <= 0) return 'timed-out';
      if (free === Infinity && now - began >= LONGEST_LOCK_WATCH_SECONDS * 1000) throw new InterruptSignal(128 + SIGNAL_NUMBERS.SIGINT);
      this.waitSeconds(Math.min(left, free === Infinity ? 1 : (free - now) / 1000));
    }
  }

  private runFlock(args: string[], stdin: string | undefined, outputPiped: boolean | undefined): DispatchedCommand {
    const environment = this._cmdEnv;
    const locked = this.lockFor(args);
    if ('answer' in locked) return locked.answer;
    const { own, command, before, release } = locked;
    const refused = this.execvpErrno(command[0], environment);
    if (refused !== null) {
      release(FLOCK_EXIT.unavailable);
      return precededBy(before, { output: '', stderr: `flock: failed to execute ${command[0]}: ${strerror(refused)}\n`, exitCode: FLOCK_EXIT.unavailable });
    }
    let exitCode = 0;
    try {
      const ran = this.withProcessIdentity(own.pid, () => this.runWrapped(command, environment, stdin, outputPiped));
      ({ exitCode } = ran);
      return precededBy(before, ran);
    } finally {
      release(exitCode);
    }
  }

  private lockFor(args: readonly string[]): { readonly answer: DispatchedCommand } | {
    readonly own: LinuxProcess; readonly command: readonly string[]; readonly before: ToolStreams; readonly release: (exitCode: number) => void;
  } {
    const plan = planFlock(args, this.commandEnvironment().SHELL);
    if ('answer' in plan) return { answer: asDispatch(plan.answer) };
    const { request } = plan;
    const name = 'path' in request.target ? request.target.path : String(request.target.descriptor);
    const failure = (message: string, exitCode: number) => ({ answer: { output: '', stderr: `flock: ${message}\n`, exitCode } });
    const target = this.lockTarget(request.target);
    if (typeof target === 'string') {
      return 'path' in request.target ? failure(`cannot open lock file ${name}: ${target}`, FLOCK_EXIT.noInput) : failure(`${name}: ${target}`, FLOCK_EXIT.data);
    }
    const { locks } = this.vfs;
    const { inode, owner } = target;
    const began = this.machineMs();
    if (request.kind === 'unlock') locks.release(owner, began);
    else if (inode !== null) {
      const answer = this.takeLock(request, inode, owner, request.kind);
      if (answer !== 'taken') {
        return {
          answer: {
            output: '', exitCode: request.conflictStatus,
            stderr: request.verbose ? `flock: ${answer === 'busy' ? 'failed to get lock' : 'timeout while waiting to get lock'}\n` : '',
          },
        };
      }
    }
    const waited = this.machineMs() - began;
    let output = request.verbose ? `flock: getting lock took ${(waited / 1000).toFixed(6)} seconds\n` : '';
    const own = this.toolProcess(['flock', ...args]);
    if ('path' in request.target) own.process.addOpenFile(target.path, 'r');
    this.refreshProcDescriptors(own.process.pid);
    if (inode !== null && request.kind !== 'unlock') {
      locks.acquire({ inode, device: this.mountTable.deviceOf(target.path), kind: request.kind, owner, pid: own.process.pid, holders: [this.shellMemory.outermostShellHolds(owner) ? this.shellPid : this.lockHolder(own)] }, this.machineMs());
    }
    if (request.command === null) {
      this.shellMemory.onFileClosed(owner, () => {
        const heirs = this.processesHolding(owner);
        if (heirs.length === 0) locks.release(owner, this.machineMs());
        else locks.leaveTo(owner, heirs);
      });
      this.endToolProcess(own, 0);
      return { answer: { output, exitCode: 0 } };
    }
    if (request.verbose) output += `flock: executing ${request.command[0]}\n`;
    const older = new Set(this.processMgr.list().map(({ pid }) => pid));
    return {
      own: own.process, command: request.command, before: { ...SILENT, stdout: output, interleaved: output },
      release: (exitCode) => {
        const left = ({ ppid }: ProcessInfo): boolean => ppid === own.process.pid || ppid === 1 || !this.holdsLocks(ppid);
        const heirs = request.closesBeforeRunning ? []
          : this.processMgr.list().filter((process) => !older.has(process.pid) && process.state !== 'Z' && process.pid !== own.process.pid && left(process)).map(({ pid }) => pid);
        if (heirs.length === 0) locks.release(owner, this.machineMs());
        else locks.leaveTo(owner, heirs);
        this.endToolProcess(own, exitCode);
      },
    };
  }

  private readonly descriptionsHeldBy = new Map<number, ReadonlySet<object>>();

  private processesHolding(description: object): number[] {
    for (const pid of [...this.descriptionsHeldBy.keys()]) if (!this.holdsLocks(pid)) this.descriptionsHeldBy.delete(pid);
    return [...this.descriptionsHeldBy].filter(([, held]) => held.has(description)).map(([pid]) => pid);
  }

  private lockHolder(own: { readonly process: LinuxProcess; readonly forked: boolean }): number {
    let holder = own.forked ? this.currentBashPid() : own.process.pid;
    for (let process = this.processMgr.get(holder); process !== undefined; process = this.processMgr.get(process.ppid)) {
      holder = process.pid;
      if (process.pid === this.shellPid || process.ppid === this.shellPid || process.ppid <= 1) break;
    }
    return holder;
  }

  private renderProcLocks(): string {
    return this.vfs.locks.current(this.machineMs(), this.holdsLocks)
      .map(({ kind, pid, device, inode }, index) =>
        `${index + 1}: FLOCK  ADVISORY  ${kind === 'exclusive' ? 'WRITE' : 'READ'} ${pid} ${hexByte(device >> 8)}:${hexByte(device & 0xff)}:${inode} 0 EOF\n`)
      .join('');
  }

  /** Context for job builtins (jobs/bg/fg/wait/disown/pstree). */
  private jobsCmdContext() {
    this.followJobProcesses();
    return { pm: this.processMgr, jobs: this.jobTable, followStates: () => this.followJobProcesses() };
  }

  private endsOn(pid: number, signal: Signal): boolean {
    return signal === 'SIGKILL' || !this.signalAwarePids.has(pid);
  }

  private noticeChildrenAfter(argv: readonly string[]): void {
    if (argv.length > 0 && !isShellBuiltinName(argv[0])) this.followJobProcesses();
  }

  private followJobProcesses(): void {
    for (const job of this.jobTable.list()) {
      const state = this.processMgr.get(job.pid)?.state;
      const held = state === 'T';
      const killedBy = state === undefined || state === 'Z' ? this.processMgr.lastKillSignal(job.pid) : undefined;
      if (killedBy !== undefined && !job.isFinished() && this.endsOn(job.pid, killedBy)) {
        job.complete({ signal: killedBy });
        job.exitCode = 128 + SIGNAL_NUMBERS[killedBy];
        this.jobTable.output.silence(job.pid, this.currentTime());
        job.completesAt = this.logicalNow();
        job.notified = false;
        continue;
      }
      if (state === undefined && !job.isFinished() && job.exitCode !== undefined && (job.completesAt ?? Infinity) > this.logicalNow()) {
        job.complete({ exitCode: job.exitCode });
        job.completesAt = this.logicalNow();
        continue;
      }
      if (held && job.isRunning() && this.monitorMode()) {
        job.suspend(this.processMgr.lastKillSignal(job.pid), this.logicalNow());
        this.jobTable.promote(job.id);
      } else if (!held && job.isStopped()) {
        job.resume(this.logicalNow());
      }
    }
  }

  /**
   * Pre-scan the input for trailing `&` and, if present, treat the
   * preceding command as a background job: spawn a process entry,
   * register the job, and return the announcement.
   *
   * Returns null when the input is not a backgrounded command.
   */
  private handleBackgroundIfTrailing(input: string): string | null {
    return this.startBackgroundJob(input, false)?.announcement ?? null;
  }

  private async handleBackgroundIfTrailingAsync(input: string): Promise<string | null> {
    const started = this.startBackgroundJob(input, true);
    if (started === null) return null;
    if (!started.waitsForTraffic) await started.settled;
    return started.announcement;
  }

  private startBackgroundJob(input: string, awaitedByTheLine: boolean): { announcement: string; settled: Promise<unknown>; waitsForTraffic: boolean } | null {
    if (!endsWithUnquotedAmp(input)) return null;
    let cmdLine = input.replace(/\s*&\s*$/, '').trim();
    if (!cmdLine || !isSingleSimpleCommand(cmdLine)) return null;
    if (this.aliases.has(cmdLine.split(/\s/, 1)[0])) return null;

    // `nohup CMD &` — strip the nohup wrapper and detach from the shell.
    let nohup = false;
    if (/^nohup\s+/.test(cmdLine)) {
      nohup = true;
      cmdLine = cmdLine.replace(/^nohup\s+/, '');
    }

    // §F5.8 — la table des processus de cet utilisateur est pleine : le
    // `fork()` échoue et le job n'existe jamais.
    const refusal = this.forkRefusal();
    if (refusal) return { announcement: refusal, settled: Promise.resolve(), waitsForTraffic: false };
    const spawned = this.spawnBackgroundJob(cmdLine, nohup, undefined, undefined, awaitedByTheLine && !waitsForTraffic(cmdLine));
    if (!spawned) return null;
    const lines: string[] = [];
    if (nohup) lines.push(`nohup: ignoring input and appending output to 'nohup.out'`);
    lines.push(`[${spawned.jobId}] ${spawned.pid}`);
    return { announcement: lines.join('\n'), settled: spawned.settled, waitsForTraffic: waitsForTraffic(cmdLine) };
  }

  /**
   * Le serveur d'un montage réseau est-il encore joignable ? Fourni par
   * l'équipement, qui seul connaît la topologie. Absent (tests unitaires
   * sans réseau) ⇒ tout est joignable, donc aucune panne ne s'invente.
   */
  mountServerReachable?: (host: string) => boolean;

  /**
   * Le montage réseau MORT qui recouvre ce chemin, s'il y en a un
   * (docs/PRD-Pannes.md §F5.7). Ce qui décide, c'est que le serveur soit
   * encore joignable dans la topologie — le fait physique que le
   * simulateur connaît vraiment.
   */
  staleNetworkMount(path: string): MountEntry | null {
    const probe = this.mountServerReachable;
    if (!probe) return null;
    const abs = this.vfs.normalizePath(path, this.cwd);
    const entry = this.mountTable.resolve(abs);
    if (!entry?.serverHost) return null;
    return probe(entry.serverHost) ? null : entry;
  }

  /**
   * Le transcript exact de bash quand `fork()` rend EAGAIN : il réessaie
   * quatre fois avant d'abandonner (`execute_cmd.c`), et c'est cette
   * répétition qui fait reconnaître la panne sur une vraie machine.
   */
  private static readonly FORK_EAGAIN = [
    'bash: fork: retry: Resource temporarily unavailable',
    'bash: fork: retry: Resource temporarily unavailable',
    'bash: fork: retry: Resource temporarily unavailable',
    'bash: fork: retry: Resource temporarily unavailable',
    'bash: fork: Resource temporarily unavailable',
  ].join('\n');

  /** Message d'échec de fork si la limite de l'UID courant est atteinte. */
  forkRefusal(): string | null {
    return this.processMgr.canFork(this.ctx().uid, this.currentBashPid())
      ? null
      : LinuxCommandExecutor.FORK_EAGAIN;
  }

  private spawnBackgroundJob(
    cmdLine: string, nohup: boolean, pipedInput?: string,
    inheritedEnvironment: Readonly<Record<string, string>> = this.buildEnvVars(false),
    awaitedByTheLine = false,
    sessionTerminal: string | null = null,
  ): { pid: number; jobId: number; settled: Promise<unknown> } | null {
    const typed = simpleTokenize(cmdLine);
    const { assigned, rest: argv } = leadingAssignments(typed);
    if (argv.length === 0) return null;
    const c = this.ctx();
    const privileged = argv[0] === 'sudo' ? sudoRunCommand(argv.slice(1)) : argv;
    const program = programAfterExecs(privileged);
    const replaced = program[0] === 'exec' ? imageOfExec(program.slice(1)) : null;
    const spawnCommand = splitRedirections([...(replaced?.argv ?? program)]).argv.join(' ');
    const spawnComm = basenameOf(replaced?.file ?? program[0] ?? 'sudo');
    const sudoLead = argv[0] === 'sudo' ? sudoRunInvocation(argv.slice(1)) : null;
    const runAs = argv[0] === 'sudo' ? this.userMgr.getUser(sudoLead?.settings.runasUser ?? 'root') : undefined;
    const proc = this.processMgr.spawn({
      command: spawnCommand,
      comm: spawnComm,
      user: runAs?.username ?? this.userMgr.currentUser,
      uid: runAs?.uid ?? c.uid,
      gid: runAs?.gid ?? c.gid,
      ppid: nohup || sessionTerminal !== null ? 1 : this.currentBashPid(),
      forkedBy: this.currentBashPid(),
      tty: nohup ? '?' : this.controllingTerminal(),
      cwd: this.cwd,
      environ: { ...inheritedEnvironment, ...assigned },
    });
    if (!nohup && this.monitorMode(inheritedEnvironment) && this.currentBashPid() === this.typedShellPid()) proc.pgid = proc.pid;
    if (sessionTerminal !== null && proc instanceof LinuxProcess) enterNewSession(proc, sessionTerminal);
    this.holdDescriptorsOfBackgroundJob(proc.pid, cmdLine);
    this.descriptionsHeldBy.set(proc.pid, this.shellMemory.openDescriptions());
    // §F5.7 — un accès à un montage réseau mort part en attente
    // ininterruptible et n'en revient pas. Le job est enregistré mais son
    // travail n'est jamais exécuté : c'est ce que « bloqué » veut dire, et
    // c'est la seule forme observable ici, une commande au premier plan ne
    // pouvant pas figer ce shell (limite assumée, cf. PRD §F5.7).
    const deadMount = argv.slice(1)
      .filter((a) => !a.startsWith('-'))
      .map((a) => this.staleNetworkMount(a))
      .find((m) => m !== null);
    if (deadMount) {
      const job = this.jobTable.add(proc.pid, `${cmdLine} &`);
      this.processMgr.enterUninterruptibleSleep(proc.pid, deadMount.target);
      this.env.set('!', String(proc.pid));
      return { pid: proc.pid, jobId: job.id, settled: Promise.resolve() };
    }
    const job = this.jobTable.add(proc.pid, `${cmdLine} &`);
    // `$!` — PID of the most-recently backgrounded process. Bash exposes
    // this through the special parameter table; we propagate it via the
    // environment so `echo $!` / `kill -15 $!` resolve correctly.
    this.env.set('!', String(proc.pid));
    // Actually carry out the work: the only thing "background" skips is
    // blocking the foreground shell. Side effects — an SSH connection's
    // auth.log line and session-table entry, file writes, … — must still
    // happen so `jobs`, `who`, `w` and the logs stay coherent. The
    // command's own stdout is detached from the terminal.
    let captured: readonly TimedOutput[] = [];
    let spentSeconds = 0;
    let exitCode = 0;
    let parked = false;
    const networkProgram = this.commandNamed(programBehindWrappers(privileged)[0] ?? '');
    const runsOnTheNetwork = this.networkRunner !== null && this.isNetworkCommandName(networkProgram) && !typed.some((word) => COMMAND_LIST_OPERATORS.has(word));
    const runHere = (): void => {
      const parentUmask = this.umask;
      const parentDirectory = this.cwd;
      this.waitScopes.push(0);
      this.jobScriptPid = SHELL_INTERPRETERS.has(basenameOf(argv[0])) ? proc.pid : null;
      this.processOfNextTool = takesOverItsProcess(privileged) ? proc.pid : null;
      try {
        this.withProcessIdentity(proc.pid, () => {
          const r = this.runNonInteractive(() => this.executeCoreWithResult(cmdLine, true, pipedInput));
          captured = r.chunks;
          exitCode = this.lastExitCode;
          if (r.parked) {
            parked = true;
            job.parkedInterp = r.interp;
            this.processMgr.setState(proc.pid, 'S');
          }
        });
      } catch { /* background failures are silent */ } finally { spentSeconds = this.waitScopes.pop() ?? 0; this.umask = parentUmask; this.cwd = parentDirectory; this.jobScriptPid = null; }
    };
    if (!runsOnTheNetwork) runHere();
    // The job's own command (e.g. `nc -l` binding a socket) runs *after*
    // syncProcPids() already materialized its fresh /proc/<pid>/fd/ — so
    // anything it opens during that run is invisible until refreshed here.
    this.refreshProcDescriptors(proc.pid);
    const noNetworkWork: Promise<unknown> = Promise.resolve();
    let settled: Promise<unknown> = noNetworkWork;
    if ((runsOnTheNetwork || exitCode === 127) && this.networkRunner) {
      const typedTokens = leadingAssignments(simpleTokenize(cmdLine)).rest;
      const redirected = splitRedirections(typedTokens[0] === 'sudo' ? sudoRunCommand(typedTokens.slice(1)) : typedTokens);
      const { stdinPath } = redirected;
      const behindNohup = basenameOf(redirected.argv[0] ?? '') === 'nohup';
      const netArgv = behindNohup ? redirected.argv.slice(1) : redirected.argv;
      const kept = (nohup || behindNohup) && redirected.stdoutPath === undefined ? this.nohupOutputFile() : null;
      const stdoutPath = redirected.stdoutPath ?? kept?.path;
      const stdoutAppend = redirected.stdoutAppend || kept !== null;
      const stderrPath = redirected.stderrPath ?? kept?.path;
      const stderrAppend = redirected.stderrAppend || kept !== null;
      if (kept !== null) this.vfs.writeFile(kept.path, '', this.ctx().uid, this.ctx().gid, NOHUP_OUT_UMASK, true, undefined, false);
      if (behindNohup && kept !== null) {
        const at = this.currentTime();
        this.jobTable.output.add(proc.pid, [{ fd: 2, text: `nohup: ignoring input and appending output to '${kept.shown}'\n`, at }], at);
      }
      const refused = stdoutPath === undefined || !runsOnTheNetwork ? null : this.openBackgroundStdout(stdoutPath, stdoutAppend);
      if (refused !== null) {
        job.exitCode = 1;
        job.completesAt = this.currentTime();
        this.jobTable.output.add(proc.pid, [{ fd: 2, text: `${refused}\n`, at: job.completesAt }], job.completesAt);
        return { pid: proc.pid, jobId: job.id, settled };
      }
      if (stdoutPath !== undefined) this.ioContext().bindBackgroundStdout?.(proc.pid, this.vfs.normalizePath(stdoutPath, this.cwd));
      if (stderrPath !== undefined) this.bindBackgroundStderr(proc.pid, this.vfs.normalizePath(stderrPath, this.cwd), stderrAppend);
      const netStdin = stdinPath === undefined ? pipedInput
        : this.readForUser(stdinPath) ?? undefined;
      const runner = this.networkRunner;
      this.runningBackgroundJobPid = proc.pid;
      const callerIdentity = { user: this.userMgr.currentUser, uid: this.userMgr.currentUid, gid: this.userMgr.currentGid };
      if (runAs !== undefined) {
        this.userMgr.currentUser = runAs.username;
        this.userMgr.currentUid = runAs.uid;
        this.userMgr.currentGid = runAs.gid;
      }
      let pending: ReturnType<typeof runner> | null = null;
      const startedAt = this.logicalNow();
      const ownTimeline = awaitedByTheLine ? this.clockPort.detach() : null;
      this.processOfNextTool = takesOverItsProcess(privileged) ? proc.pid : null;
      try {
        pending = netArgv.length > 0
          ? this.withProcessIdentity(proc.pid, () => runner(netArgv, undefined, undefined, netStdin)
            ?? this.networkCommandBehindWrapper(netArgv, undefined, null, netStdin, stdoutPath !== undefined))
          : null;
      } finally {
        this.userMgr.currentUser = callerIdentity.user;
        this.userMgr.currentUid = callerIdentity.uid;
        this.userMgr.currentGid = callerIdentity.gid;
        if (pending === null) ownTimeline?.close();
      }
      this.runningBackgroundJobPid = null;
      this.refreshProcDescriptors(proc.pid);
      if (pending === null && runsOnTheNetwork) runHere();
      if (pending) {
        captured = [];
        exitCode = 0;
        let unshown = '';
        const finished = pending
          .then((r) => {
            job.exitCode = r.exitCode;
            const stdoutFile = this.lateStdout.get(proc.pid)?.file;
            if (stdoutFile !== undefined && r.interleaved !== undefined && this.lateStderr.get(proc.pid)?.file?.path === stdoutFile.path) {
              this.emitLateStdout(proc.pid, withTrailingNewline(r.interleaved));
              return;
            }
            if (stdoutFile === undefined && this.lateStderr.get(proc.pid)?.file === undefined) {
              unshown = shownOnTerminal(r);
              return;
            }
            if (stdoutFile === undefined) unshown = r.output;
            else if (r.output !== '') this.emitLateStdout(proc.pid, withTrailingNewline(r.output));
            if (r.stderr) this.emitLateStderr(proc.pid, `${r.stderr}\n`);
          })
          .catch(() => { job.exitCode = 1; })
          .then(() => {
            const spentMs = ownTimeline?.close();
            if (parked) return;
            const serves = isBackgroundListener(cmdLine) || this.jobServesUntilKilled(proc.pid, job);
            if (spentMs === undefined || serves) {
              job.durationMs = serves ? FOREVER_MS : 0;
              job.completesAt = this.logicalNow() + job.durationMs;
            } else {
              job.durationMs = Math.round(spentMs);
              job.completesAt = startedAt + job.durationMs;
            }
            const shownAt = serves ? this.logicalNow() : job.completesAt;
            this.jobTable.output.add(proc.pid, [{ fd: 1, text: withTrailingNewline(unshown), at: shownAt }], job.completesAt);
          });
        const running = new Promise<void>((resolve) => {
          this.backgroundRunning.set(proc.pid, () => { ownTimeline?.close(); resolve(); });
        });
        settled = Promise.race([finished, running]);
        if (!waitsForTraffic(cmdLine) || endsByItself(cmdLine)) {
          this.unsettledJobs.set(proc.pid, settled);
          void settled.then(() => this.unsettledJobs.delete(proc.pid));
        }
      }
    }
    // The sync simulator executes the work eagerly. We still want
    // `jobs` to report the job as Running until the user explicitly
    // brings it forward with `fg`/`wait`/`bg`, mirroring how a real
    // bash shows `sleep 60 &` for the duration of the sleep. The
    // captured output and exit code are stashed on the job for cmdFg
    // to drain when the user actually waits on it. A parked job never
    // auto-completes — only actually signalling it removes it.
    if (!parked && settled === noNetworkWork) {
      job.durationMs = isBackgroundListener(cmdLine) || this.jobServesUntilKilled(proc.pid, job) ? FOREVER_MS : Math.round(spentSeconds * 1000);
      job.completesAt = this.currentTime() + job.durationMs;
    }
    if (settled === noNetworkWork) {
      if (nohup) {
        this.appendToNohupOutput(cmdLine, captured.map((chunk) => chunk.text).join(''));
        captured = [];
      }
      job.exitCode = exitCode;
      const endsAt = job.completesAt ?? this.currentTime();
      this.jobTable.output.add(proc.pid, captured.map((chunk) => ({ ...chunk, at: parked ? this.currentTime() : Math.min(chunk.at, endsAt) })), endsAt);
    }
    return { pid: proc.pid, jobId: job.id, settled };
  }

  /** Current simulated-clock time in milliseconds. */
  simulatedNow(): number {
    return this.logicalNow();
  }

  bindClock(port: HostClockPort): void {
    this.clockPort = port;
    this.rtc = this.rtcSetToSystemTime();
    this.bootMonotonicMs = port.monotonic();
  }

  private currentTime(): number {
    return this.logicalNow() + this.pendingWaitMs();
  }

  private logicalNow(): number {
    return this.clockPort.monotonic() - this.bootMonotonicMs;
  }

  get realTimeClock(): RealTimeClock {
    this.followSynchronizedClock();
    return this.rtc;
  }

  private followSynchronizedClock(): void {
    if (this.clockSynchronized()) this.rtc.setMs(this.systemTimeOnRtcScale());
  }

  private rtcSetToSystemTime(): RealTimeClock {
    return new RealTimeClock(() => this.clockPort.monotonic() + this.pendingWaitMs(), this.clockPort.wall());
  }

  private systemTimeOnRtcScale(): number {
    const now = this.wallClockMs();
    return rtcRunsOnLocalTime(this.vfs.readFile(ADJTIME_PATH)) ? now + decalageA(this.identity.timezone, now) * MINUTE_MS : now;
  }

  private readRtcAtBoot(): void {
    const raw = this.realTimeClock.readMs();
    const zone = TimeZone.parse(this.identity.timezone);
    const kept = rtcRunsOnLocalTime(this.vfs.readFile(ADJTIME_PATH)) && zone !== null ? utcMsForLocal(zone, raw) : raw;
    if (Math.abs(kept - this.wallClockMs()) >= RTC_RESOLUTION_MS) this.clockPort.set(kept);
  }

  private pendingWaitMs(): number {
    return this.waitScopes.reduce((total, seconds) => total + seconds, 0) * 1000;
  }

  waitInCommand(seconds: number): void { this.spendSeconds(seconds); }

  replaceFileAsCurrentUser(absPath: string, content: string): string | null {
    const refusal = this.openRefusal(absPath);
    if (refusal !== null) return refusal;
    const { uid, gid } = this.currentPathActor();
    return this.vfs.writeFile(absPath, content, uid, gid, this.umask) ? null : strerror('ENOSPC');
  }

  pathAsCurrentUser(file: string): import('./VfsPath').VfsPath { return this.path(file); }

  recordAuditOperation(type: string, op: string, exe: string, success: boolean): void {
    this.auditLog.record(type, userMessageFields(this.auditSender(), operationBody({ op, exe, tty: this.terminalName(), success })));
  }

  kernelClockMaxErrorMicros(): number | null {
    if (!this.chronyService?.isRunning() || !this.chronyService.getConf().rtcsync) return null;
    return this.ntpAgent?.().kernelMaxErrorMicros() ?? null;
  }

  clockSynchronized(): boolean { return this.kernelClockMaxErrorMicros() !== null; }

  syncHardwareClock(): void { this.realTimeClock.setMs(this.systemTimeOnRtcScale()); }

  setSystemTime(epochMs: number): void {
    const jump = Math.abs(epochMs - this.clockPort.wall());
    this.clockPort.set(epochMs);
    if (jump >= CLOCK_JUMP_CRON_ADOPTS_MS) this.cronEngine?.alignTo(this.simulatedDate());
    this.notifyClockAdvanced();
  }

  stepClock(deltaMs: number): void {
    for (let left = deltaMs; left > 0;) {
      const step = Math.min(left, this.untilNextDeadline());
      this.clockPort.step(step);
      this.notifyClockAdvanced();
      left -= step;
    }
  }

  private untilNextDeadline(): number {
    const now = this.logicalNow();
    let nearest = Infinity;
    for (const due of [...this.jobDeadlines, ...this.wakeDeadlines]) if (due > now) nearest = Math.min(nearest, due - now);
    return nearest;
  }

  private processTimers: { schedule(callback: () => void, delayMs: number): () => void } = {
    schedule: (callback, delayMs) => {
      const timer = setTimeout(callback, delayMs);
      return () => clearTimeout(timer);
    },
  };

  attachProcessTimers(timers: { schedule(callback: () => void, delayMs: number): () => void }): void {
    this.processTimers = timers;
  }

  private shellNetwork: ShellNetwork | null = null;

  setShellNetwork(network: ShellNetwork): void {
    this.shellNetwork = network;
  }

  shellHoldsConnections(): boolean {
    return (this.shellMemory?.connections.size ?? 0) > 0;
  }

  scheduleAfter(delayMs: number, callback: () => void): () => void {
    return this.processTimers.schedule(callback, delayMs);
  }

  private unitProcesses: UnitProcesses | null = null;
  private readonly jobDeadlines = new Set<number>();

  private readonly wakeDeadlines = new Set<number>();

  private scheduleAtDeadline(deadlines: Set<number>, delayMs: number, run: () => void): () => void {
    const due = this.logicalNow() + delayMs;
    deadlines.add(due);
    const cancel = this.scheduleAfter(delayMs, () => {
      deadlines.delete(due);
      run();
    });
    return () => {
      deadlines.delete(due);
      cancel();
    };
  }

  private readonly unitTimers: UnitTimers = {
    after: (seconds, run) => this.scheduleAtDeadline(this.jobDeadlines, seconds * 1000, run),
    wakeIn: (delayMs, wake) => this.scheduleAtDeadline(this.wakeDeadlines, delayMs, wake),
    passUntil: (settled, patient) => {
      if (!patient && (!this.awaitsUnitJobs || this.waitScopes.length > 0)) return;
      for (let step = 0; step < MOST_STEPS_AWAITED && !settled() && this.jobDeadlines.size > 0; step++) {
        this.passTime(Math.max(1, Math.min(...this.jobDeadlines) - this.logicalNow()));
      }
    },
  };

  private awaitsUnitJobs = false;

  private awaitingUnitJobs<T>(run: () => T): T {
    const outer = this.awaitsUnitJobs;
    this.awaitsUnitJobs = true;
    try {
      return run();
    } finally {
      this.awaitsUnitJobs = outer;
    }
  }

  private runSystemctl(args: readonly string[], run: () => SysCtlResult): SysCtlResult {
    return args.includes('--no-block') ? run() : this.awaitingUnitJobs(run);
  }

  private polkitDecisions: PolkitDecision[] = [];
  private polkitRehearsal: PolkitChallenge['questions'][number][] | null = null;

  get rehearsesPolkit(): boolean { return this.polkitRehearsal !== null; }

  askPolkit(action: string, interactive: boolean): PolkitDecision {
    if (this.userMgr.currentUid === 0 || grantedToAnyone(action)) return 'granted';
    if (!interactive) return 'unasked';
    if (this.polkitRehearsal === null) return this.polkitDecisions.shift() ?? 'unasked';
    this.polkitRehearsal.push({ ...policyQuestion(action), decisive: true });
    return 'granted';
  }

  private polkitQuestionsRaisedBy(run: () => void): PolkitChallenge['questions'] {
    if (this.userMgr.currentUid === 0) return [];
    const raised: PolkitChallenge['questions'][number][] = [];
    this.polkitRehearsal = raised;
    try { run(); } finally { this.polkitRehearsal = null; }
    return raised;
  }

  private unprivilegedManagerCalls(args: readonly string[]): ManagerCall[] {
    return this.userMgr.currentUid === 0 ? [] : managerCallsOf(args);
  }

  private systemctlQuestions(args: readonly string[]): ManagerCall[] {
    const calls = this.unprivilegedManagerCalls(args);
    const [verb, ...rest] = args;
    if (calls.length === 0 || (verb !== 'enable' && verb !== 'disable')) return calls;
    const links = new RcLinks(this.vfs);
    const reload = managerCallsOf(['daemon-reload']);
    const asked: ManagerCall[] = [];
    for (const word of rest.filter((operand) => !operand.startsWith('-'))) {
      const name = word.replace(/\.service$/, '');
      const script = this.vfs.readFile(initScriptPath(name));
      if (script === null) continue;
      asked.push(...reload);
      if (links.toggled(name, verb, defaultLevels(script).start).some(({ from, to }) => from !== to)) return asked;
      asked.push(...reload);
    }
    return [...asked, ...calls];
  }

  private polkitAdministrators(): PolkitIdentity[] {
    const members = POLKIT_ADMIN_GROUPS.flatMap((group) => this.userMgr.getGroup(group)?.members ?? []).filter((name) => name !== 'root');
    const known = members.flatMap((name) => this.userMgr.getUser(name) ?? []);
    return (known.length === 0 ? [this.userMgr.getUser('root')!] : known).map(({ username, gecos }) => ({ name: username, gecos }));
  }

  polkitChallengeFor(commands: ReadonlyArray<readonly string[]>, rehearse: (command: string, args: string[]) => void): PolkitChallenge | null {
    this.polkitDecisions = [];
    if (!this.hasControllingTty()) return null;
    const questions = commands.flatMap((words) => {
      const [command, ...args] = this.behindServiceWrapper(words);
      if (command === 'loginctl') return this.polkitQuestionsRaisedBy(() => this.runLoginctl(args));
      if (command !== 'systemctl') return this.polkitQuestionsRaisedBy(() => rehearse(command, args));
      if (args.includes('--no-ask-password')) return [];
      const asked = this.unitCommand(args);
      return asked.matched ? this.systemctlQuestions(asked.args) : [];
    });
    if (questions.length === 0) return null;
    const keeps = this.powerCommandHost().inActiveLocalSession;
    return {
      questions,
      identities: this.polkitAdministrators(),
      alreadyGranted: (action, granted) => keeps && retainedAuthorization(action, granted),
    };
  }

  decidePolkitQuestion(decision: PolkitDecision): void {
    this.polkitDecisions.push(decision);
  }

  authenticateForPolkit(account: string, password: string): boolean {
    const caller = { uid: this.userMgr.currentUid, euid: 0, loginName: this.loginName() };
    const session = new PamServiceSession(
      this.pam, POLKIT_PAM_SERVICE, { caller, identity: { tag: POLKIT_AGENT_TAG, pid: this.logMgr.allocatePid() } }, { user: account, ruser: account },
    );
    const accepted = session.authenticate(() => password, true) === PamReturn.SUCCESS && session.account() === PamReturn.SUCCESS;
    session.end();
    return accepted;
  }

  private runLoginctl(args: readonly string[]): ToolOutput | null {
    if (this.sessionTable === null) return null;
    this.sessionTable.ensureConsoleSession(this.userMgr.currentUser, this.userMgr.currentUid);
    return runLoginctlOn(this, { table: this.sessionTable, utmp: this.utmpSync, action: this.loginctlAction }, args);
  }

  private managerAuthorization(args: readonly string[]): { readonly allowed: string[] | null; answer(result: SysCtlResult): SysCtlResult } {
    const calls = this.unprivilegedManagerCalls(args);
    if (calls.length === 0) return { allowed: [...args], answer: (result) => result };
    const { args: allowed, refusals } = authorizedCommand(args, calls, this.polkitDecisions.splice(0, calls.length));
    return { allowed, answer: (result) => withRefusals(result, refusals) };
  }

  private asManagerClient(args: readonly string[], run: (allowed: string[]) => SysCtlResult): SysCtlResult {
    const { allowed, answer } = this.managerAuthorization(args);
    return answer(allowed === null ? { output: '', exitCode: 0 } : run(allowed));
  }

  private importManagerEnvironment(names: readonly string[]): SysCtlResult {
    const invalid = names.find((name) => !ENVIRONMENT_NAME.test(name));
    if (invalid !== undefined) return { output: '', stderr: `Not a valid environment variable name: ${invalid}`, exitCode: 1 };
    const environ = this.environmentOfCommand();
    const imported = (names.length === 0 ? Object.keys(environ) : names).filter((name) => environ[name] !== undefined);
    this.serviceMgr.environment.set(imported.map((name) => `${name}=${environ[name]}`));
    const told = names.length === 0
      ? ['Calling import-environment without a list of variable names is deprecated.']
      : names.filter((name) => environ[name] === undefined).map((name) => `Environment variable $${name} not set, ignoring.`);
    return { output: '', stderr: told.join('\n'), exitCode: 0 };
  }

  unitJournal(
    unit: string, notBefore: { readonly realtimeUsec: number; readonly journalMark?: number } | undefined, lines: number, mode: OutputMode = 'short',
    onTerminal = false, palette: SystemdPalette = this.systemdPalette(),
  ): string {
    const since = notBefore === undefined ? { monotonicUsec: 0 } : { monotonicUsec: this.logMgr.journald.monotonicAt(notBefore.realtimeUsec), seqnum: notBefore.journalMark };
    return showJournalByUnit(journalctlHost(this, onTerminal, palette), unit, since, lines, mode);
  }

  private isExecutableFile(path: string): boolean {
    return ((this.vfs.resolveInode(path)?.permissions ?? 0) & 0o111) !== 0;
  }

  private withSysvScripts(args: readonly string[], run: (args: string[]) => SysCtlResult): SysCtlResult {
    const [verb = ''] = args;
    if (!isSynchronizedVerb(verb, this.environmentOfCommand()) || args.includes('--user') || args.includes('--global')) return run([...args]);
    const operands = operandsAfterVerb(args);
    const quiet = args.includes('--quiet') || args.includes('-q');
    const sysv = synchronizeSysvScripts(verb, operands, quiet, {
      hasNativeUnit: (id) => !([null, 'generated'] as (string | null)[]).includes(this.serviceMgr.unitFileState(id)),
      hasInitScript: (name) => this.vfs.exists(initScriptPath(name)),
      execute: (argv) => this.executeChild(argv.map(shellQuote).join(' ')),
    });
    const told = (result: SysCtlResult): SysCtlResult => ({
      ...result,
      ...(result.output === '' && sysv.stdout.length > 0 ? { interleaved: [...sysv.stderr, ...sysv.stdout, ''].join('\n') } : {}),
      output: [...sysv.stdout, result.output].filter((text) => text !== '').join('\n'),
      stderr: [...sysv.stderr, result.stderr ?? ''].filter((text) => text !== '').join('\n'),
    });
    if (sysv.failed) return told({ output: '', exitCode: 1 });
    if (operands.length > 0 && sysv.nativeUnits.length === 0) {
      if (verb === 'is-enabled') return told({ output: '', exitCode: sysv.enabled ? 0 : 1 });
      if (!args.includes('--no-reload')) this.serviceMgr.daemonReload();
      return told({ output: '', exitCode: 0 });
    }
    const natives = new Set(sysv.nativeUnits);
    const result = run(args.filter((word) => !operands.includes(word) || natives.has(word)));
    return told(sysv.enabled && result.exitCode === 1 && result.stderr === undefined ? { ...result, exitCode: 0 } : result);
  }

  private systemctl(args: string[], onTerminal: boolean, palette: SystemdPalette): SysCtlResult {
    const restartsAuditd = args[0] === 'restart' && (args[1] ?? '').replace(/\.service$/, '') === 'auditd';
    if (restartsAuditd) this.auditRules.deleteAll();
    const out = this.runSystemctl(args, () => cmdSystemctl(args, this.serviceMgr, palette.normal !== '', (unitId, notBefore, lines, mode) => this.unitJournal(unitId, notBefore, lines, mode, onTerminal, palette)));
    const warning = restartsAuditd && out.exitCode === 0 ? this.auditdRulesetWarning() : '';
    return warning ? { output: warning, exitCode: 0 } : out;
  }

  attachUnitPrograms(): void {
    const processes = new UnitProcesses(this.unitProcessMachine());
    this.unitProcesses = processes;
    const programs = new UnitPrograms({
      vfs: this.vfs,
      processes,
      managerEnvironment: () => this.serviceMgr.managerEnvironment(),
      account: (name) => {
        const entry = this.userMgr.getUser(name) ?? (/^\d+$/.test(name) ? this.userMgr.getUserByUid(Number(name)) : undefined);
        if (entry !== undefined) return { name: entry.username, uid: entry.uid, gid: entry.gid, home: entry.home, shell: entry.shell };
        const transient = this.dynamicUsers.byName(name);
        return transient === null ? null : { ...transient, home: '/', shell: '/usr/sbin/nologin' };
      },
      groupId: (name) => (this.userMgr.getGroup(name) ?? (/^\d+$/.test(name) ? this.userMgr.getGroupByGid(Number(name)) : undefined))?.gid
        ?? this.dynamicUsers.byName(name)?.gid ?? null,
      within: (confinement, task) => {
        const leave = this.confine(confinement);
        try { return task(); } finally { leave(); }
      },
      forgetConfinement: (unit) => this.forgetPrivateTmp(unit),
      executable: (command, account) => this.unitExecutable(command, account),
      journal: (unit, identifier, line, pid, priority) => this.logMgr.logService(unit, identifier, line, pid, priority),
      report: (unit, message) => this.logMgr.logSystemd(unit, `${unit}: ${message}`, 'err'),
      clientStreams: (unit) => this.unitClients.get(unit) ?? null,
      complain: (unit, path, pid, message) => this.logMgr.logService(unit, `(${basenameOf(path).slice(-8)})`, `${unit}: ${message}`, pid, PRIORITY_ERR),
      schedule: (unit, pid) => this.serviceMgr.schedule(unit, pid),
    });
    this.serviceMgr.journalGenerator = (program, messages) => {
      const pid = this.processMgr.reservePid();
      for (const message of messages) this.logMgr.logService('init.scope', program, message, pid, PRIORITY_WARNING);
    };
    this.serviceMgr.attachPrograms(programs, this.unitTimers, (path) => this.runsAsUnitProgram(path), () => ({
      hostname: () => kernelHostname(this.vfs),
      machineId: () => this.identity.machineId,
      bootId: () => this.identity.bootId,
      kernelRelease: () => this.identity.kernel.release,
      architecture: () => systemdArchitecture(this.identity.kernel.machine),
    }));
    const memoryBytes = this.hardware.memory.totalKib * 1024;
    const maximumTasks = (): number => {
      const limitIn = (file: string): number => Number(this.vfs.readFile(`/proc/sys/kernel/${file}`)?.trim() ?? NaN);
      return Math.min(...[limitIn('threads-max'), limitIn('pid_max') - 1].filter((limit) => limit > 0));
    };
    this.serviceMgr.setMachine({
      limits: { memoryBytes, get tasks() { return maximumTasks(); } },
      cpuCount: this.hardware.cpu.logicalCpus,
      virtualization: this.identity.virtualization,
      architecture: systemdArchitecture(this.identity.kernel.machine),
      bootUsec: () => (this.lifecycle.bootedAt() ?? this.simulatedDate()).getTime() * 1000,
      quietBoot: /(^|\s)quiet(\s|$)/.test(this.logMgr.kernelCommandLine()),
      hostname: () => kernelHostname(this.vfs),
      kernelError: (message) => this.logMgr.logKernel('kernel', message, 'err'),
      processes: () => this.processMgr.list().map((process) => inspectedProcess(process, this.cgroupPathFor(process.pid))),
      accountId: (kind, name) => (kind === 'user' ? this.userMgr.getUser(name)?.uid : this.userMgr.getGroup(name)?.gid) ?? this.dynamicUsers.byName(name)?.[kind === 'user' ? 'uid' : 'gid'] ?? null,
    });
  }

  unitExecutable(command: string, account: { name: string; uid: number; gid: number }): { path: string } | { error: string } {
    const candidates = command.startsWith('/') ? [command] : UNIT_SEARCH_DIRECTORIES.map((directory) => `${directory}/${command}`);
    const path = candidates.find((candidate) => this.vfs.exists(candidate));
    if (path === undefined) return { error: strerror('ENOENT') };
    const allowed = this.asAccount(account, '/', () => this.vfs.getType(path) === 'file' && this.mayExecute(this.vfs.normalizePath(path, '/')));
    return allowed ? { path } : { error: strerror('EACCES') };
  }

  private runsAsUnitProgram(command: string): boolean {
    const candidates = command.startsWith('/') ? [command] : UNIT_SEARCH_DIRECTORIES.map((directory) => `${directory}/${command}`);
    const path = candidates.find((candidate) => this.vfs.exists(candidate));
    const content = path === undefined ? null : this.vfs.readFile(path);
    if (path === undefined || content === null) return true;
    const shipped = shippedCommandAt(path, content);
    if (shipped !== null) return SHELL_INTERPRETERS.has(shipped) || (!isVendorDaemon(shipped) && (this.knownCommandSet().has(shipped) || this.isNetworkCommandName(shipped)));
    const line = parseShebangLine(content);
    if (line === null) return false;
    const interpreter = basenameOf(line.interpreter);
    return SHELL_INTERPRETERS.has(interpreter === 'env' ? line.argument ?? '' : interpreter);
  }

  private unitProcessMachine(): UnitProcessMachine {
    interface UnitShell { readonly jobs: LinuxJobTable; memory: ShellMemory; openScopes: number[] }
    const shells = new Map<number, UnitShell>();
    const shellOf = (pid: number): UnitShell => {
      const shell = shells.get(pid) ?? { jobs: new LinuxJobTable(), memory: new ShellMemory(false), openScopes: [] };
      shells.set(pid, shell);
      return shell;
    };
    return {
      processes: this.processMgr,
      now: () => this.logicalNow(),
      after: (delayMs, run) => this.unitTimers.after(delayMs / 1000, run),
      post: (pid, signal) => this.shellSignals.post(pid, signal),
      forget: (pid) => {
        this.shellSignals.forget(pid);
        shells.delete(pid);
      },
      lateOutput: (pid) => {
        const jobs = shells.get(pid)?.jobs;
        return jobs === undefined ? [] : jobs.output.takeUntil(this.logicalNow());
      },
      image: ({ path, argv }) => {
        const content = this.vfs.readFile(path);
        const script = content !== null && shippedCommandAt(path, content) === null ? parseShebangLine(content) : null;
        return {
          command: (script === null ? argv : [script.interpreter, ...(script.argument === null ? [] : [script.argument]), path, ...argv.slice(1)]).join(' '),
          exe: script === null ? path : script.interpreter, comm: basenameOf(path),
        };
      },
      inside: (context, run) => {
        const shell = shellOf(context.pid);
        const outer = { jobs: this.jobTable, memory: this.shellMemory, awaits: this.awaitsUnitJobs };
        this.jobTable = shell.jobs;
        this.shellMemory = shell.memory;
        this.awaitsUnitJobs = false;
        const unconfine = this.confine(context.confinement);
        const own = this.waitScopes.push(0) - 1;
        this.waitScopes.push(...shell.openScopes);
        let value: ReturnType<typeof run>;
        let seconds = 0;
        try {
          value = this.asAccount(context.account, context.cwd, () => this.withProcessIdentity(context.pid, () => {
            this._cmdEnv = { ...context.environment };
            this.umask = context.umask;
            try {
              return this.runNonInteractive(run);
            } finally {
              context.cwd = this.cwd;
              context.umask = this.umask;
            }
          }));
        } finally {
          shell.openScopes = this.waitScopes.splice(own + 1);
          seconds = this.waitScopes.pop() ?? 0;
          this.jobTable = outer.jobs;
          this.shellMemory = outer.memory;
          this.awaitsUnitJobs = outer.awaits;
          unconfine();
        }
        return { value, seconds };
      },
      load: (launch, pid) => this.loadUnitProgram(launch, pid, (memory) => { shellOf(pid).memory = memory; }),
      dispatch: (request, context) => this.dispatchForUnit({ ...request, outputPiped: true }, context),
    };
  }

  private loadUnitProgram({ path, argv, input, typedAt }: ProcessLaunch, pid: number, adopt: (memory: ShellMemory) => void): LoadedProgram {
    const content = this.vfs.readFile(path) ?? '';
    const shipped = shippedCommandAt(path, content);
    const ppid = this.processMgr.get(pid)?.ppid ?? 1;
    const opened = (text: string, name: string, args: readonly string[], variables: Record<string, string>, identity: { readonly dashDiagnostics?: boolean; readonly commandString?: boolean; readonly memory?: ShellMemory; readonly login?: boolean; readonly restricted?: boolean }): LoadedProgram => {
      try {
        const { dashDiagnostics, commandString, login, restricted } = identity;
        const childMemory = identity.memory ?? this.childShellMemory(false);
        adopt(childMemory);
        return openScript(text, name, args, variables, this.buildIOContext(), { dashDiagnostics, commandString, login, restricted, pid, ppid, childMemory, stdin: input });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { steps: finishedProgram({ output: '', stderr: `${name}: ${message.replace(/Lexer error|Parse error/, 'syntax error')}\n`, exitCode: 2 }), interpreter: null };
      }
    };
    if (typedAt !== undefined) return { steps: typedShell(typedAt), interpreter: null };
    if (shipped !== null && SHELL_INTERPRETERS.has(shipped)) {
      const launch = this.shellLaunch(shipped, [...argv.slice(1)], undefined);
      if (launch.kind === 'exit') return { steps: finishedProgram(launch.result), interpreter: null };
      const { dashDiagnostics, login, restricted } = launch.identity;
      const identity = { dashDiagnostics, login, restricted, memory: launch.memory };
      if (launch.kind === 'command') return opened(launch.text, launch.arg0, launch.positional, launch.variables, { ...identity, commandString: true });
      const preflight = scriptPreflight(this.ctx(), launch.text, 'interpreter', dashDiagnostics, launch.identity.shellName);
      if ('refused' in preflight) return { steps: finishedProgram({ exitCode: preflight.refused.exitCode, output: '', stderr: preflight.refused.output }), interpreter: null };
      return opened(preflight.content, launch.arg0, launch.positional, launch.variables, identity);
    }
    if (shipped !== null) return { steps: loneCommand([path, ...argv.slice(1)], input), interpreter: null };
    const verdict = execveScript(this.ctx(), content);
    if (verdict.kind !== 'script') return { failure: EXIT_EXEC, reason: strerror(verdict.errno) };
    const line = parseShebangLine(content);
    const interpreter = basenameOf(line?.interpreter ?? '');
    const shell = interpreter === 'env' ? line?.argument ?? '' : interpreter;
    return opened(content, path, argv.slice(1), this.directScriptStartup(path, path).variables, { dashDiagnostics: shell !== 'bash' });
  }

  private unitsAwaited = 0;

  private dispatchForUnit(request: ExternalRequest, context: ProcessContext): ExternalCommandResult | Promise<NetworkAnswer> {
    const { argv, env, background, outputPiped, stdin } = request;
    if (background === true || this.networkRunner === null || argv.length === 0 || !this.waitsForReplies(this.commandNamed(argv[0]))) {
      const result = this.dispatchFromInterpreter(argv, env ?? this._cmdEnv, background, outputPiped, stdin);
      const heldUntil = this.takeHeldProgram(context.pid);
      return heldUntil === undefined ? result : Promise.resolve({ result, seconds: 0, heldUntil });
    }
    const onTheNetwork = (): Promise<NetworkAnswer> => this.networkCommandOf(context, request);
    return this.unitsAwaited > 0 ? Promise.resolve().then(onTheNetwork) : this.besideTheForeground(onTheNetwork);
  }

  private async networkCommandOf({ account, confinement, cwd, umask, pid, environment }: ProcessContext, { argv, env, outputPiped, stdin }: ExternalRequest): Promise<NetworkAnswer> {
    const unconfine = this.confine(confinement);
    const leave = this.enterAccount(account, cwd);
    this._cmdEnv = { ...environment };
    this.umask = umask;
    this.bashPids.push(pid);
    this.nonInteractiveDepth++;
    const timeline = this.clockPort.detach();
    let seconds = 0;
    let result: ExternalCommandResult;
    try {
      result = await (this.networkRunner?.(argv, env, undefined, stdin, outputPiped) ?? this.dispatchFromInterpreter(argv, env ?? this._cmdEnv, false, outputPiped, stdin));
    } catch {
      result = { output: '', exitCode: 1 };
    } finally {
      seconds = timeline.close() / 1000;
      this.nonInteractiveDepth--;
      this.bashPids.splice(this.bashPids.lastIndexOf(pid), 1);
      leave();
      unconfine();
    }
    const heldUntil = this.takeHeldProgram(pid);
    return { result, seconds, ...(heldUntil === undefined ? {} : { heldUntil }) };
  }

  private readonly heldPrograms = new Map<number, Promise<ExternalCommandResult>>();

  holdUnitProgram(pid: number, until: Promise<ExternalCommandResult>): void { this.heldPrograms.set(pid, until); }

  private takeHeldProgram(pid: number): Promise<ExternalCommandResult> | undefined {
    const heldUntil = this.heldPrograms.get(pid);
    this.heldPrograms.delete(pid);
    return heldUntil;
  }

  private jobServesUntilKilled(pid: number, job: { exitCode?: number; completesAt?: number }): boolean {
    const heldUntil = this.takeHeldProgram(pid);
    void heldUntil?.then(({ exitCode }) => {
      if (this.processMgr.get(pid) === undefined) return;
      job.exitCode = exitCode;
      job.completesAt = this.logicalNow();
    });
    return heldUntil !== undefined;
  }

  listeningProcess(comm: string): number | null {
    const pid = this.currentBashPid();
    return this.processMgr.get(pid)?.comm === comm ? pid : null;
  }

  private readonly clockListeners: Array<() => void> = [];

  onClockAdvanced(listener: () => void): void {
    this.clockListeners.push(listener);
  }

  private notifyClockAdvanced(): void {
    for (const listener of this.clockListeners) listener();
  }

  private spendSeconds(seconds: number): void {
    if (this.waitScopes.length > 0) this.waitScopes[this.waitScopes.length - 1] += seconds;
    else this.passTime(seconds * 1000);
  }

  private timeKeepersAreAtWork = false;

  private passTime(ms: number): void {
    const minutes = this.minutesOf(ms);
    while (minutes.next().done !== true);
  }

  private *minutesOf(ms: number): Generator<void> {
    const watched = !this.timeKeepersAreAtWork && (this.serviceMgr.isActive('cron') || this.serviceMgr.isActive('atd') || this.serviceMgr.hasArmedTimers());
    let left = ms;
    if (watched) {
      const unwatched = left - MOST_MINUTES_WATCHED * MINUTE_MS;
      if (unwatched > 0) {
        this.stepClock(unwatched);
        left -= unwatched;
      }
      for (let toTheMinute = this.untilNextMinute(); toTheMinute <= left; toTheMinute = this.untilNextMinute()) {
        this.stepClock(toTheMinute);
        left -= toTheMinute;
        this.wakeTimeKeepers();
        yield;
      }
    }
    this.stepClock(left);
  }

  private untilNextMinute(): number {
    return MINUTE_MS - (this.clockPort.wall() % MINUTE_MS);
  }

  private wakeTimeKeepers(): void {
    this.timeKeepersAreAtWork = true;
    try {
      this.fireDueAtJobs();
      this.cronTick(this.simulatedDate());
      this.serviceMgr.timerTick();
    } finally {
      this.timeKeepersAreAtWork = false;
    }
  }

  /** L'heure de la machine simulée, pas celle du navigateur. */
  simulatedDate(): Date {
    return new Date(this.wallNow());
  }

  localTimeText(format: string): string {
    return formatLocalTime(format, this.simulatedDate().getTime(), this.identity.timezone);
  }

  advanceTime(ms: number): void {
    this.passTime(ms);
    this.processMgr.accrueCpu(ms);
    this.reapDueBackgroundJobs();
  }

  cronDaemon(): CronEngine {
    if (this.cronEngine) return this.cronEngine;
    const source = new SystemCron({
      readFile: (p) => this.vfs.readFile(p),
      listDirectory: (p) => this.vfs.listDirectory(p) ?? null,
      modifiedAt: (p) => this.vfs.lstat(p)?.mtime ?? null,
    }, () => this.identity.getTimeZone());
    this.cronEngine = new CronEngine({
      sources: [source],
      runner: (command, ctx) => this.runCronJob(command, ctx),
      openSession: (user) => this.openDaemonSession({ service: 'cron', tag: 'CRON', user, tty: 'cron' }),
      syslog: (tag, message) => this.logMgr.logDaemon(tag, message, undefined, undefined, 'info', 'cron'),
      deliverMail: (recipient, body) => this.mailFromDaemon(recipient, body, 'cron'),
      homeFor: (user) => this.userMgr.getUser(user)?.home ?? `/home/${user}`,
      hostname: () => kernelHostname(this.vfs),
      now: () => this.simulatedDate(),
    });
    return this.cronEngine;
  }

  private openDaemonSession(daemon: { service: string; tag: string; user: string; tty?: string }): CronSession | null {
    const master = this.linuxProcess(this.serviceMgr.status(daemon.service)?.mainPid ?? 0);
    const { command, ...image } = master ?? { command: `/usr/sbin/${daemon.service}`, exe: `/usr/sbin/${daemon.service}`, comm: daemon.service, cwd: '/' };
    const child = this.processMgr.spawn({
      command: command.replace(daemon.service, daemon.tag), exe: image.exe, comm: image.comm, cwd: image.cwd, user: 'root', uid: 0, gid: 0, ppid: master?.pid,
    });
    const { pid } = child;
    const leave = (): void => {
      this.processMgr.exit(pid, 0);
      this.processMgr.reap(pid);
    };
    const session = new PamServiceSession(
      this.pam, daemon.service, { limits: child.rlimits, caller: { uid: 0, euid: 0, loginName: '' }, identity: { tag: daemon.tag, pid } },
      { user: daemon.user, ...(daemon.tty === undefined ? {} : { tty: daemon.tty }) },
    );
    const refusal = session.account();
    if (refusal !== PamReturn.SUCCESS) {
      this.logMgr.logDaemon(daemon.tag, pamStrError(refusal), pid, undefined, 'err', 'cron');
      session.end();
      leave();
      return null;
    }
    session.openSession();
    child.rlimits = copyRlimits(session.sessionLimits);
    return {
      pid,
      environment: Object.fromEntries(environmentEntries(session.transaction.handle.environmentList())),
      close: () => {
        session.closeSession();
        session.end();
        leave();
      },
    };
  }

  private mailFromDaemon(recipient: string, message: string, sender: string): void {
    if (this.mailSubmission?.isRunning() === true) {
      this.mailSubmission.submit(0, { sender, fullName: '', recipients: [recipient], lines: message.replace(/\n$/, '').split('\n') });
      return;
    }
    const entry = this.userMgr.getUser(recipient);
    deliverLocalMessage(
      this.vfs, recipient,
      { envelopeFrom: `${sender}@${kernelHostname(this.vfs)}`, receivedAt: this.wallNow(), rawMessage: message, zone: this.identity.timezone },
      { uid: entry?.uid ?? 0, gid: entry?.gid ?? 0 },
    );
  }

  private inProgramQueue: <T>(task: () => Promise<T>) => Promise<T> = (task) => task();

  setProgramQueue(queue: <T>(task: () => Promise<T>) => Promise<T>): void { this.inProgramQueue = queue; }

  awaitsNetwork(text: string, visited: Set<string> = new Set()): boolean {
    const words: readonly string[] = text.match(/[A-Za-z0-9_.+/-]+/g) ?? [];
    return words.some((word) => {
      const name = word.slice(word.lastIndexOf('/') + 1);
      const script = word.startsWith('/') ? word : this.pathScript(word);
      if (script === null || this.vfs.getType(script) !== 'file') return this.waitsForReplies(name);
      if (visited.has(script)) return false;
      visited.add(script);
      const content = this.vfs.readFile(script) ?? '';
      if (!this.holdsScript(script, content)) return this.waitsForReplies(name);
      return this.awaitsNetwork(content, visited);
    });
  }

  private holdsScript(path: string, content: string): boolean {
    return shippedCommandAt(path, content) === null && parseShebangLine(content) !== null;
  }

  private enterAccount(account: ProcessAccount, directory: string): () => void {
    const um = this.userMgr;
    const saved = {
      user: um.currentUser, uid: um.currentUid, gid: um.currentGid, supplementaryGids: um.supplementaryGids,
      cwd: this.getCwd(), exit: this.lastExitCode, commandEnv: this._cmdEnv, umask: this.umask,
    };
    um.currentUser = account.name;
    um.currentUid = account.uid;
    um.currentGid = account.gid;
    const added = account.supplementaryGids ?? [];
    um.supplementaryGids = added.length === 0 ? null : [...new Set([...um.getUserGroups(account.name).map(({ gid }) => gid), ...added])];
    const home = this.vfs.normalizePath(directory, '/');
    this.setCwd(this.vfs.getType(home) === 'directory' ? home : '/');
    return () => {
      um.currentUser = saved.user;
      um.currentUid = saved.uid;
      um.currentGid = saved.gid;
      um.supplementaryGids = saved.supplementaryGids;
      this.setCwd(saved.cwd);
      this.lastExitCode = saved.exit;
      this._cmdEnv = saved.commandEnv;
      this.umask = saved.umask;
    };
  }

  duringImageBuild<T>(work: () => T): T {
    const shell = this.shellMemory;
    this.shellMemory = ShellMemory.withoutTerminal();
    try {
      return this.asAccount({ name: 'root', uid: 0, gid: 0 }, '/', () => this.userMgr.whileSyslogIsAbsent(work));
    } finally {
      this.shellMemory = shell;
    }
  }

  private asAccount<T>(account: ProcessAccount, directory: string, run: () => T): T {
    const leave = this.enterAccount(account, directory);
    try {
      return run();
    } finally {
      leave();
    }
  }

  private unattendedShell(process: UnattendedProcess): () => void {
    const jobs = this.jobTable;
    const entry = this.userMgr.getUser(process.user);
    const leave = this.enterAccount(entry ? { name: process.user, uid: entry.uid, gid: process.gid ?? entry.gid }
      : { name: this.userMgr.currentUser, uid: this.userMgr.currentUid, gid: this.userMgr.currentGid }, process.directory);
    this.jobTable = new LinuxJobTable();
    if (process.parentPid !== undefined) this.bashPids.push(process.parentPid);
    return () => {
      if (process.parentPid !== undefined) this.bashPids.splice(this.bashPids.lastIndexOf(process.parentPid), 1);
      this.jobTable = jobs;
      leave();
    };
  }

  setPrivateNetwork(enter: () => () => void): void { this.enterPrivateNetwork = enter; }

  confinedReach(address: string): boolean { return this.confinement?.mayReach(address) ?? true; }

  private privateTmpOf(confinement: UnitConfinement): Readonly<Record<string, string>> {
    if (!confinement.privateTmp) return {};
    const known = this.privateTmp.get(confinement.unit);
    if (known !== undefined) return known;
    const made = Object.fromEntries(['/tmp', '/var/tmp'].map((root) => {
      const holder = fillTemplate(`${root}/systemd-private-${this.identity.bootId.replace(/-/g, '')}-${confinement.unit}-XXXXXX`);
      this.vfs.mkdirp(holder, 0o700, 0, 0);
      this.vfs.mkdir(`${holder}/tmp`, 0o1777, 0, 0);
      return [root, `${holder}/tmp`];
    }));
    this.privateTmp.set(confinement.unit, made);
    return made;
  }

  private forgetPrivateTmp(unit: string): void {
    for (const path of Object.values(this.privateTmp.get(unit) ?? {})) this.vfs.rmrf(path.slice(0, path.lastIndexOf('/')));
    this.privateTmp.delete(unit);
  }

  private confine(confinement: UnitConfinement | null): () => void {
    if (confinement === null) return () => undefined;
    const saved = { table: this.currentMountTable, confinement: this.confinement };
    const exists = (path: string): boolean => this.vfs.exists(path);
    const tmp = this.privateTmpOf(confinement);
    const outside = this.mountsOutsideUnits;
    this.mountsOutsideUnits ??= saved.table;
    this.currentMountTable = confinedMountTable(saved.table, confinement, exists, Object.keys(tmp));
    const uncover = this.vfs.cover(coversOf(confinement, exists, tmp));
    this.confinement = confinement;
    const leaveNetwork = confinement.privateNetwork ? this.enterPrivateNetwork() : null;
    return () => {
      leaveNetwork?.();
      uncover();
      this.mountsOutsideUnits = outside;
      this.currentMountTable = saved.table;
      this.confinement = saved.confinement;
    };
  }

  private mountsOutsideUnits: MountTable | null = null;

  private asDaemonOfTheMachine(run: () => void): void {
    const unit = { table: this.currentMountTable, outside: this.mountsOutsideUnits };
    this.currentMountTable = unit.outside ?? unit.table;
    this.mountsOutsideUnits = null;
    try {
      this.appArmor.unmediated(run);
    } finally {
      this.currentMountTable = unit.table;
      this.mountsOutsideUnits = unit.outside;
    }
  }

  private unattendedOutput(result: { output: string; exitCode: number; stderr?: string; interleaved?: string }, waits: boolean): { output: string; exitCode: number } {
    const late = waits ? this.jobTable.output.takeAll().map(({ text }) => text).join('') : '';
    const own = result.interleaved ?? result.output;
    return { output: late !== '' && own !== '' ? `${withTrailingNewline(own)}${late}` : own + late, exitCode: result.exitCode };
  }

  private runUnattendedNow(process: UnattendedProcess): UnattendedOutcome {
    const leave = this.unattendedShell(process);
    this.waitScopes.push(0);
    try {
      const result: { output: string; exitCode: number; stderr?: string; interleaved?: string } = this.runNonInteractive(
        () => this.readingExecInput(process.input, () => this.dispatchFromInterpreter([...process.argv], process.environment)));
      return this.unattendedOutput(withBothStreams(result), process.waitsForWriters);
    } catch {
      return { output: '', exitCode: 1 };
    } finally {
      this.waitScopes.pop();
      leave();
    }
  }

  private async runUnattendedLater(process: UnattendedProcess): Promise<UnattendedOutcome> {
    const leave = this.unattendedShell(process);
    this.waitScopes.push(0);
    this.nonInteractiveDepth++;
    try {
      const [program, ...rest] = process.argv;
      const stub = program.startsWith('/') && !this.holdsScript(program, this.vfs.readFile(program) ?? '');
      const result: { output: string; exitCode: number; stderr?: string; interleaved?: string } = await this.dispatchMaybeNetwork(
        [stub ? basenameOf(program) : program, ...rest], process.environment, false, process.input, true);
      return this.unattendedOutput(withBothStreams(result), process.waitsForWriters);
    } catch {
      return { output: '', exitCode: 1 };
    } finally {
      this.nonInteractiveDepth--;
      this.waitScopes.pop();
      leave();
    }
  }

  private runUnattended(process: UnattendedProcess): Eventual<UnattendedOutcome> {
    const text = process.argv.length === 1 ? process.input ?? '' : process.argv.join(' ');
    return this.awaitsNetwork(text) ? this.besideTheForeground(() => this.runUnattendedLater(process)) : this.runUnattendedNow(process);
  }

  private freshLoginMessage(): string | null {
    if (this.vfs.getType(MOTD_SCRIPTS) !== 'directory') return null;
    const { output, exitCode } = this.runUnattendedNow({
      argv: ['run-parts', '--lsbsysinit', MOTD_SCRIPTS], environment: { PATH: MOTD_SCRIPT_PATH }, user: 'root', directory: '/', waitsForWriters: false,
    });
    return exitCode === 0 ? output : null;
  }

  private runCronJob(command: string, ctx: CronRunContext): Eventual<{ output: string; exitCode: number }> {
    return this.runUnattended({
      argv: [ctx.env.SHELL, '-c', command], environment: ctx.env, user: ctx.user,
      directory: ctx.env.HOME, parentPid: ctx.sessionPid, input: ctx.input, waitsForWriters: true,
    });
  }

  cronTick(at: Date, tour: 'run' | 'align' = 'run'): void {
    const engine = this.cronDaemon();
    const active = this.serviceMgr.isActive('cron');
    if (active && !engine.isRunning) engine.start();
    else if (!active && engine.isRunning) engine.stop();
    if (tour === 'align') engine.alignTo(at);
    else engine.tick(at);
  }

  private readonly atSpool = new AtSpool({
    readFile: (path) => this.vfs.readFile(path),
    createFileAt: (path, content, permissions, uid, gid) => this.vfs.createFileAt(path, content, permissions, uid, gid),
    listDirectory: (path) => this.vfs.listDirectory(path),
    lstat: (path) => this.vfs.lstat(path),
    deleteFile: (path) => this.vfs.deleteFile(path),
    rename: (from, to) => this.vfs.rename(from, to),
  });

  private readonly atDaemon = new AtDaemon({
    spool: this.atSpool,
    loadAverage: () => loadSnapshot(this.processMgr).one,
    account: (uid) => this.accountOf(uid),
    openSession: (account) => this.openDaemonSession({ service: 'atd', tag: 'atd', user: account.name }),
    runScript: (script, account, gid, niceness, sessionPid) => this.runAtScript(script, account, gid, niceness, sessionPid),
    mail: (recipient, message, sender) => this.mailFromDaemon(recipient, message, sender.name),
    log: (message) => this.logMgr.logDaemon('atd', message, this.serviceMgr.status('atd')?.mainPid, undefined, 'err', 'cron'),
  });

  private atdHasBeenSignalled = false;
  private atdThatScanned: number | undefined = undefined;

  private accountOf(uid: number): { name: string; uid: number; gid: number } | null {
    const entry = this.userMgr.getUserByUid(uid);
    return entry === undefined || entry === null ? null : { name: entry.username, uid: entry.uid, gid: entry.gid };
  }

  fireDueAtJobs(at: Date = this.simulatedDate()): void {
    if (this.serviceMgr.status('atd')?.state === 'active') this.atDaemon.scan(at.getTime());
  }

  private answerAtSignal(): void {
    const daemon = this.serviceMgr.status('atd')?.mainPid;
    if (daemon === undefined || (!this.atdHasBeenSignalled && daemon === this.atdThatScanned)) return;
    this.atdHasBeenSignalled = false;
    this.atdThatScanned = daemon;
    this.fireDueAtJobs();
  }

  private runAtScript(script: string, account: { name: string; uid: number }, gid: number, niceness: number, sessionPid: number): Eventual<string> {
    if (niceness > 0) this.processMgr.renice(sessionPid, (this.processMgr.get(sessionPid)?.nice ?? 0) + niceness);
    const ran = this.runUnattended({ argv: ['sh'], environment: {}, user: account.name, gid, directory: '/', parentPid: sessionPid, input: script, waitsForWriters: false });
    return whenReady(ran, ({ output }) => output);
  }

  private runAtCommand(name: 'at' | 'atq' | 'atrm' | 'batch', args: string[], stdin: string | undefined): AtResult {
    const host = this.atHost(stdin);
    if (stdin === undefined && this.interactiveTerminal && !this.childShellRunning && (name === 'at' || name === 'batch')) {
      return this.typeAtJob(name, args, host);
    }
    return name === 'batch' ? runBatch(args, host) : runAt(name, args, host);
  }

  private typeAtJob(name: 'at' | 'batch', args: readonly string[], host: AtHost): AtResult {
    const said = typeAtJob(name, args, { ...host, typedAtTheTerminal: true });
    if (!('finish' in said)) return said;
    this.offerInteractive({ kind: 'at', typing: { ...said, finish: (typed) => this.answeringAtSignal(() => said.finish(typed)) } });
    return { output: said.said.slice(0, -AT_PROMPT.length), stderr: '', exitCode: 0 };
  }

  private answeringAtSignal<T>(run: () => T): T {
    const result = run();
    this.answerAtSignal();
    return result;
  }

  private atHost(stdin: string | undefined): AtHost {
    const um = this.userMgr;
    return {
      spool: this.atSpool,
      caller: {
        uid: um.currentUid, gid: um.currentGid, loginName: this.loginName(), umask: this.umask,
        directory: this.cwd, environment: this.commandEnvironment(),
      },
      now: this.simulatedDate().getTime(),
      zone: this.identity.getTimeZone(),
      userName: (uid) => this.accountOf(uid)?.name ?? null,
      hasUser: (user) => um.getUser(user) !== undefined,
      mayUse: () => atPermission({ uid: um.currentUid, name: um.currentUser }, this.vfs),
      input: () => stdin ?? '',
      typedAtTheTerminal: stdin === undefined && this.promptFollows(),
      openInput: (path) => {
        const absolute = this.vfs.normalizePath(path, this.cwd);
        const refusal = this.openForReadingRefusal(absolute);
        return refusal === null ? { text: this.vfs.readFile(absolute) ?? '' } : { refusal };
      },
      signalDaemon: () => signalAtDaemon(this.vfs, this.processMgr, () => { this.atdHasBeenSignalled = true; }),
    };
  }

  private reapDueBackgroundJobs(): void {
    this.followJobProcesses();
    for (const job of this.jobTable.list()) {
      if (!job.notified || !job.isFinished()) continue;
      this.processMgr.reap(job.pid);
      this.jobTable.remove(job.id);
    }
    const now = this.logicalNow();
    this.completeJobsEndedBy((_job, completesAt) => completesAt <= now);
  }

  private async killedJobsEnd(): Promise<void> {
    const ending = (): boolean => this.jobTable.list().some((job) => job.isRunning() && job.completesAt === undefined
      && this.processMgr.lastKillSignal(job.pid) !== undefined);
    for (let turn = 0; turn < KILLED_JOB_TURNS && ending(); turn++) await Promise.resolve();
  }

  private outlivedByItsLine(job: import('./jobs/LinuxJob').LinuxJob): boolean {
    return (job.durationMs ?? 0) > 0 || this.processMgr.lastKillSignal(job.pid) !== undefined;
  }

  private completeJobsEndedBy(ended: (job: import('./jobs/LinuxJob').LinuxJob, completesAt: number) => boolean): void {
    for (const job of this.jobTable.list()) {
      if (job.isRunning() && job.completesAt !== undefined && ended(job, job.completesAt)) this.completeBackgroundJob(job);
    }
    for (const orphan of this.jobTable.takeOrphans((job) => job.completesAt !== undefined && ended(job, job.completesAt))) {
      this.completeBackgroundJob(orphan);
      this.processMgr.reap(orphan.pid);
    }
  }

  private completeBackgroundJob(job: import('./jobs/LinuxJob').LinuxJob): void {
    const proc = this.processMgr.get(job.pid);
    job.wallTimeMs = job.durationMs ?? 0;
    job.cpuTimeMs = proc?.cpuTime ?? 0;
    job.complete({ exitCode: job.exitCode ?? 0 });
    this.forwarding?.closeOwnedBy(job.pid);
    if (proc) this.processMgr.setState(job.pid, 'Z');
  }

  private withJobNotices(foreground: string): string {
    this.answerAtSignal();
    const lineEnd = this.logicalNow();
    this.showLateOutput();
    const written = this.jobTable.output.takeUntil(lineEnd).map(({ text }) => text).join('').replace(/\n$/, '');
    const output = foreground !== '' && written !== '' ? `${foreground}\n${written}` : foreground + written;
    this.completeJobsEndedBy((job, completesAt) => completesAt <= lineEnd && this.outlivedByItsLine(job));
    const notices = this.drainFinishedJobNotices();
    this.followJobProcesses();
    if (!this.monitorMode()) this.drainFinishedJobNotices();
    if (notices.length === 0) return output;
    return output ? `${output}\n${notices.join('\n')}` : notices.join('\n');
  }

  private endedJobNotices(): string {
    if (!this.promptFollows() || !this.monitorMode()) return '';
    const now = this.logicalNow();
    this.completeJobsEndedBy((job, completesAt) => completesAt <= now && this.outlivedByItsLine(job));
    const notices = this.drainFinishedJobNotices();
    if (notices.length === 0) return '';
    const written = this.backgroundOutput().takeUntil(now).map(({ text }) => text).join('');
    return `${written}${written === '' || written.endsWith('\n') ? '' : '\n'}${notices.join('\n')}\n`;
  }

  private drainFinishedJobNotices(): string[] {
    const out: string[] = [];
    const announced = this.monitorMode();
    const now = this.logicalNow();
    for (const job of this.jobTable.list()) {
      if (job.isStopped() && !job.notified) out.push('', formatJob(this.jobTable, job, false));
      if (!job.isFinished() || job.notified) continue;
      if (job.retired) {
        job.notified = true;
        continue;
      }
      if (job.completesAt === undefined || job.completesAt > now) continue;
      if (announced) out.push(formatJob(this.jobTable, job, false));
      else job.notified = true;
    }
    return out;
  }

  private statusOfEndedJob(spec: string | undefined): number {
    if (spec === undefined) return 0;
    this.followJobProcesses();
    const job = spec.startsWith('%') ? this.jobTable.resolve(spec) : this.jobTable.findByPid(Number(spec));
    return job?.isFinished() === true ? job.exitCode ?? 0 : 0;
  }

  private promptFollows(): boolean {
    return this.waitScopes.length === 0 && !this.childShellRunning && this.currentBashPid() === this.typedShellPid();
  }

  private waitIsInterrupted(completesAt: number): boolean {
    const interruptedAt = this.shellSignals.nextAt(this.currentBashPid());
    if (interruptedAt === undefined || interruptedAt > completesAt) return false;
    this.spendSeconds(Math.max(0, interruptedAt - this.currentTime()) / 1000);
    return true;
  }

  private handleWait(args: string[]): string {
    const specs = args.filter((a) => !a.startsWith('-'));
    const scoped = this.waitScopes.length > 0;
    const ownChild = (job: { readonly pid: number }): boolean => this.processMgr.get(job.pid)?.ppid === this.currentBashPid();
    const running = this.jobTable.list().filter((j) => j.isRunning() && (!scoped || ownChild(j)));
    let targets = running;
    if (specs.length > 0) {
      targets = [];
      for (const spec of specs) {
        const job = spec.startsWith('%')
          ? this.jobTable.resolve(spec)
          : this.jobTable.list().find((j) => j.pid === Number(spec));
        if (job && job.isRunning()) targets.push(job);
      }
    }
    let last = this.statusOfEndedJob(specs[specs.length - 1]);
    for (const job of targets) {
      if (job.completesAt !== undefined && this.waitIsInterrupted(job.completesAt)) return '';
      if (job.completesAt !== undefined && scoped) {
        this.spendSeconds(Math.max(0, job.completesAt - this.currentTime()) / 1000);
        job.notified = true;
      } else if (job.completesAt !== undefined) {
        this.stepClock(job.completesAt - this.logicalNow());
        this.completeBackgroundJob(job);
        last = job.exitCode ?? 0;
        if (this.promptFollows()) continue;
        this.processMgr.reap(job.pid);
        this.jobTable.remove(job.id);
      }
    }
    this.lastExitCode = specs.length === 0 ? 0 : last;
    return '';
  }

  private runJobBuiltin(cmd: string, args: string[]): { output: string; stderr?: string; exitCode: number } | null {
    if (cmd === 'jobs' || cmd === 'fg' || cmd === 'wait') this.reapDeadSshJobs();
    if (cmd === 'jobs') return cmdJobs(args, this.jobsCmdContext());
    if (cmd === 'bg') return cmdBg(args, this.jobsCmdContext());
    if (cmd === 'disown') return cmdDisown(args, this.jobsCmdContext());
    if (cmd === 'wait') return { output: this.handleWait(args), exitCode: this.lastExitCode };
    if (cmd !== 'fg') return null;
    const ctx = this.jobsCmdContext();
    const job = ctx.jobs.resolve(args[0] ?? '%+');
    const host = job?.exitCode === SSH_CONNECTION_LOST ? LinuxCommandExecutor.sshTargetHost(job.command) : null;
    if (job && host) {
      ctx.jobs.remove(job.id);
      return { output: `Connection closed by ${host}`, exitCode: 0 };
    }
    return cmdFg(args, ctx);
  }

  /**
   * Extract the host (IP or name) an `ssh` command line connects to, or
   * null when the command is not an ssh invocation. Value-taking short
   * options consume the following token so the host is not misread.
   */
  private static sshTargetHost(command: string): string | null {
    const argv = simpleTokenize(command.replace(/\s*&\s*$/, ''));
    if (argv[0] !== 'ssh') return null;
    for (let i = 1; i < argv.length; i++) {
      const a = argv[i];
      if (a.startsWith('-')) {
        // A bundle ending in a value-taking flag eats the next token.
        if (/[bcDEeFIiJLlmOopRSWw]$/.test(a)) i++;
        continue;
      }
      const at = a.indexOf('@');
      return at >= 0 ? a.slice(at + 1) : a;
    }
    return null;
  }

  /**
   * Reap background `ssh host …` jobs whose remote transport is dead. The
   * check is a real TCP probe on the wire (a powered-off or killed remote
   * refuses / times out), never a registry or bus lookup.
   */
  private reapDeadSshJobs(): void {
    if (!this.wireProbe) return;
    for (const job of this.jobTable.list()) {
      if (!job.isRunning()) continue;
      const host = LinuxCommandExecutor.sshTargetHost(job.command);
      if (!host || !/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) continue;
      if (this.wireProbe(host, 22) !== 'open') {
        job.complete({ exitCode: SSH_CONNECTION_LOST });
      }
    }
  }

  /**
   * Sync `this.cwd` to a script's live PWD before dispatching a
   * network-registry command mid-script (e.g. `cd /mnt && umount /mnt`) —
   * `this.cwd` otherwise only gets synced from the interpreter once the
   * whole composite line finishes (see `applyInterpreterResult`), which is
   * too late for a command whose behavior depends on the *current*
   * directory, like `umount`'s busy-mountpoint check.
   */
  syncCwdFromScript(pwd: string): void {
    if (pwd === this.cwd) return;
    const inode = this.vfs.resolveInode(pwd);
    if (inode && inode.type === 'directory') this.cwd = pwd;
  }

  localZone(): string {
    return this.zoneCalled(this.commandEnvironment().TZ);
  }

  private zoneCalled(named: string | undefined): string {
    return named === undefined ? this.identity.timezone || 'UTC' : zoneNamedByEnvironment(named);
  }

  splitHost(): SplitHost {
    return {
      runFilter: (command, file, input) => {
        const previous = this.env.get('FILE');
        this.env.set('FILE', file);
        try {
          return this.dispatch('sh', ['-c', command], input);
        } finally {
          if (previous === undefined) this.env.delete('FILE'); else this.env.set('FILE', previous);
        }
      },
    };
  }

  shippedFiles: ReadonlyMap<string, ShippedFile> = new Map();

  recordShippedFiles(): void {
    this.shippedFiles = captureShippedFiles(this.vfs);
  }

  shippedFile(path: string): ShippedFile | undefined {
    return this.shippedFiles.get(path);
  }

  private userFiles: VirtualFileSystem | null = null;

  fileAccess(): VirtualFileSystem {
    if (this.userMgr.currentUid === 0 && this.vfs.mediator === null) return this.vfs;
    this.userFiles ??= userFileView(this.vfs, () => this.currentPathActor());
    return this.userFiles;
  }

  oracleClientFiles(): ClientFiles {
    const files = this.fileAccess();
    const absolute = (path: string): string => files.normalizePath(path, this.cwd);
    return {
      exists: path => files.exists(absolute(path)),
      read: path => files.readFile(absolute(path)),
      write: (path, content, umask = OWNER_WRITES_GROUP_READS_UMASK) => files.writeFile(absolute(path), content, this.userMgr.currentUid, this.userMgr.currentGid, umask, false, undefined, false),
    };
  }

  oracleWalletHost(): WalletHost {
    this._layOracleHome?.();
    const files = this.fileAccess();
    const absolute = (path: string): string => files.normalizePath(path, this.cwd);
    const { read, write } = this.oracleClientFiles();
    return {
      read,
      write: (path, content, secret) => write(path, content, secret ? OWNER_ONLY_UMASK : OWNER_WRITES_GROUP_READS_UMASK),
      makeDirectory: (path) => files.exists(absolute(path)) || files.mkdir(absolute(path), WALLET_DIRECTORY_MODE, this.userMgr.currentUid, this.userMgr.currentGid),
      remove: (path) => { files.deleteFile(absolute(path)); },
      nowMs: () => simulationNowMs(),
    };
  }

  oracleDatafileFiles(): DbVerifyFiles {
    const files = this.fileAccess();
    const client = this.oracleClientFiles();
    return {
      open: (path) => {
        const absolute = files.normalizePath(path, this.cwd);
        const inode = files.resolveInode(absolute);
        const content = inode?.type === 'directory' ? null : client.read(path);
        const kind = inode?.type === 'directory' ? 'directory' : content === null ? 'missing' : 'file';
        return { kind, content, overwritten: files.overwrittenRanges(absolute) };
      },
      write: (path, content) => client.write(path, content),
    };
  }

  get machineExecutor(): LinuxCommandExecutor { return this; }

  forCommands(): LinuxCommandExecutor {
    const executor = this as LinuxCommandExecutor;
    return withOverrides(executor, { get vfs() { return executor.fileAccess(); } } as Partial<LinuxCommandExecutor>);
  }

  private readFailureForUser(path: string): string {
    const files = this.fileAccess();
    const absolute = files.normalizePath(path, this.cwd);
    return files.readRefusal(absolute) ?? files.absenceOf(absolute);
  }

  private readForUser(path: string): string | null {
    return this.fileAccess().readFile(this.vfs.normalizePath(path, this.cwd));
  }

  ctx(outputPiped = false): ShellContext {
    return {
      vfs: this.fileAccess(),
      userMgr: this.userMgr,
      cwd: this.cwd,
      umask: this.umask,
      uid: this.userMgr.currentUid,
      gid: this.userMgr.currentGid,
      color: this.displayColor && !outputPiped && !this.stdoutCaptured,
      isPiped: outputPiped || this.stdoutCaptured || this.childShellRunning,
      openRefusal: (absPath: string, append?: boolean) => this.openRefusal(absPath, append),
      zone: this.localZone(),
      nowMs: this.wallNow,
      deviceOf: (absPath: string) => this.mountTable.deviceOf(absPath),
      hostname: () => kernelHostname(this.vfs),
      environment: () => this.environmentOfCommand(),
    };
  }

  displayColor = false;

  systemdPalette(outputPiped = false): SystemdPalette {
    return systemdPalette(systemdColorsEnabled(this.ctx(outputPiped).color === true, this.environmentOfCommand()));
  }

  /**
   * Execute a command string through the bash interpreter.
   * Handles variables, control structures, pipes, redirections, functions, etc.
   */
  /** Exit code of the most recent execute() call. Cleared per call. */
  lastExitCode = 0;
  private lastRan: RanScript | null = null;
  private childShellRunning = false;
  private stdoutCaptured = false;

  sessionHoldSeconds = 0;

  /**
   * Run a command in the context of a specific shell session. Implements the
   * per-terminal isolation required by terminal_gap.md §2.
   *
   * Real-OS analogy: the kernel scheduler pins one process state to the
   * single CPU at a time. Here we briefly pin `session`'s state onto the
   * executor's fields, run the synchronous bash interpreter (and any
   * sync-dispatched builtins), then capture the mutations back into the
   * session and restore the executor's default state.
   *
   * Safety: `execute()` and `dispatchFromInterpreter()` are synchronous, so
   * no other code can interleave between swap-in and swap-out. Concurrent
   * `executeInSession` calls from different terminals are serialised by the
   * owning `LinuxMachine` (see `LinuxMachine.executeCommandInSession`).
   */
  executeInSession(input: string, session: LinuxShellSession): string {
    if (session.disposed) return '';
    const baseline = this.snapshotState();
    this.swapInSession(session);
    try {
      const result = this.execute(input);
      this.captureStateInto(session);
      return result;
    } finally {
      this.restoreFromSnapshot(baseline);
    }
  }

  /**
   * Snapshot the per-process state of the executor (for swap-and-restore).
   * @internal — used by LinuxMachine.executeCommandInSession. Do not call
   * from outside the device layer.
   */
  snapshotState() {
    return {
      cwd: this.cwd,
      user: this.userMgr.currentUser,
      uid: this.userMgr.currentUid,
      gid: this.userMgr.currentGid,
      umask: this.umask,
      env: new Map(this.env),
      suStack: [...this.suStack],
      shellMemory: this.shellMemory,
      shellReadsTerminal: this.shellReadsTerminal,
      shellExitStatus: this.shellExitStatus,
      realIdentity: this.userMgr.realIdentity,
      lineAlreadyRead: this.lineAlreadyRead,
      shellPid: this.shellPid,
      shellPpid: this.shellPpid,
      jobTable: this.jobTable,
      lastExitCode: this.lastExitCode,
      ttyDevice: this.ttyDevice,
    };
  }

  /** @internal */
  swapInSession(s: LinuxShellSession): void {
    this.cwd = s.cwd;
    this.userMgr.currentUser = s.user;
    this.userMgr.currentUid = s.uid;
    this.userMgr.currentGid = s.gid;
    this.umask = s.umask;
    this.env = new Map(s.env);
    this.suStack = [...s.suStack];
    this.shellMemory = s.memory;
    this.shellReadsTerminal = s.readsTerminal;
    this.shellExitStatus = s.exitStatus;
    this.userMgr.realIdentity = s.realIdentity;
    this.lineAlreadyRead = true;
    this.shellPid = s.shellPid;
    this.shellPpid = s.shellPpid;
    this.jobTable = s.jobTable;
    this.lastExitCode = s.lastExitCode;
    this.ttyDevice = s.ttyDevice;
  }

  /** @internal */
  captureStateInto(s: LinuxShellSession): void {
    s.cwd = this.cwd;
    s.user = this.userMgr.currentUser;
    s.uid = this.userMgr.currentUid;
    s.gid = this.userMgr.currentGid;
    s.umask = this.umask;
    s.env = new Map(this.env);
    s.suStack = [...this.suStack];
    s.memory = this.shellMemory;
    s.exitStatus = this.shellExitStatus;
    s.realIdentity = this.userMgr.realIdentity;
    s.lastExitCode = this.lastExitCode;
    // jobTable is passed by reference, so any in-place
    // mutations during execute() are already reflected on the session.
  }

  /** @internal */
  restoreFromSnapshot(b: ReturnType<LinuxCommandExecutor['snapshotState']>): void {
    this.cwd = b.cwd;
    this.userMgr.currentUser = b.user;
    this.userMgr.currentUid = b.uid;
    this.userMgr.currentGid = b.gid;
    this.umask = b.umask;
    this.env = b.env;
    this.suStack = b.suStack;
    this.shellMemory = b.shellMemory;
    this.shellReadsTerminal = b.shellReadsTerminal;
    this.shellExitStatus = b.shellExitStatus;
    this.userMgr.realIdentity = b.realIdentity;
    this.lineAlreadyRead = b.lineAlreadyRead;
    const consoleEnded = b.shellPid === this.endedConsoleShellPid;
    this.shellPid = consoleEnded ? this.consoleShellPid : b.shellPid;
    this.shellPpid = consoleEnded ? this.consoleLoginPid : b.shellPpid;
    this.jobTable = b.jobTable;
    this.lastExitCode = b.lastExitCode;
    this.ttyDevice = b.ttyDevice;
  }

  private executeRaw(input: string): RanShell {
    this.lastRan = null;
    const text = this.execute(input);
    return this.ranShell(text);
  }

  async runAsCommandString(run: () => Promise<string>): Promise<RanShell> {
    this.lastRan = null;
    return this.ranShell(await this.inCommandStringShell(run));
  }

  private ranShell(text: string): RanShell {
    const ran = this.lastRan as RanScript | null;
    if (ran === null) return { output: text, status: this.lastExitCode };
    return { output: ran.output, stdout: ran.stdout, stderr: ran.stderr, chunks: ran.chunks, status: this.lastExitCode };
  }

  executeChild(input: string, stdin?: string): RanShell {
    return this.readingExecInput(stdin, () => {
      const outer = this.childShellRunning;
      this.childShellRunning = true;
      try {
        return this.executeRaw(input);
      } finally {
        this.childShellRunning = outer;
      }
    });
  }

  private commandStringShell = false;

  private async inCommandStringShell<T>(run: () => T | Promise<T>): Promise<T> {
    const outer = this.commandStringShell;
    this.commandStringShell = true;
    try {
      return await run();
    } finally {
      this.commandStringShell = outer;
    }
  }

  private executeCommandString(command: string): RanShell {
    const outer = this.commandStringShell;
    this.commandStringShell = true;
    try {
      return this.executeRaw(command);
    } finally {
      this.commandStringShell = outer;
    }
  }

  private get shellIsInteractive(): boolean {
    return !this.childShellRunning && !this.commandStringShell;
  }

  private readingExecInput<T>(input: string | undefined, run: () => T): T {
    const outer = this.execInput;
    this.execInput = input;
    try {
      return run();
    } finally {
      this.execInput = outer;
    }
  }

  execute(input: string): string {
    this.executeDepth++;
    const outerEnv = this._cmdEnv;
    try {
      const top = this.executeDepth === 1;
      if (top) this.reapDueBackgroundJobs();
      const out = this.executeCore(input);
      return top ? this.withJobNotices(out) : out;
    } finally {
      this.executeDepth--;
      this._cmdEnv = outerEnv;
      if (this.executeDepth === 0 && this.powerSupply === null) this.settlePowerChange();
    }
  }

  private executeDepth = 0;

  private executeCore(input: string): string {
    return this.executeCoreWithResult(input, false).text;
  }

  /** Shared core behind `execute()` and `spawnBackgroundJob`; `daemonMode`
   *  makes an unconditional loop park instead of looping (see
   *  {@link DaemonParkSignal}) and returns the live interpreter for it. */
  private executeCoreWithResult(
    input: string,
    daemonMode: boolean,
    stdin?: string,
  ): { text: string; chunks: readonly TimedOutput[]; parked: boolean; interp?: BashInterpreter } {
    const trimmed = input.trim();
    if (!trimmed) { this.lastExitCode = 0; return { text: '', chunks: [], parked: false }; }
    this.currentCommandHead = extractCommandHead(trimmed);

    this.syncProcPids();

    // Track command in history (store the raw input, like bash)
    this.recordHistory(trimmed);

    if (!daemonMode) {
      // Handle top-level background `cmd &` (and `nohup cmd &`).
      const bgHandled = this.handleBackgroundIfTrailing(trimmed);
      if (bgHandled !== null) return { text: bgHandled, chunks: [], parked: false };
    }

    const savedDaemonMode = this.daemonMode;
    if (daemonMode) this.daemonMode = true;
    const memory = daemonMode ? undefined : this.memoryOfTerminalShell();
    const framesBefore = this.suStack.length;

    // Route through the bash interpreter for full bash syntax support
    const io = this.buildIOContext();
    const initialPwd = this.cwd;
    const initialVars = this.buildEnvVars();
    let result: ScriptResult;
    try {
      result = runScriptContent(
        trimmed,
        this.shellMemory.argumentZero,
        [],
        (argv, env, background, outputPiped, stdin) => this.dispatchFromInterpreter(argv, env, background, outputPiped, stdin),
        initialVars,
        io,
        { pid: this.currentBashPid(), ppid: this.shellPpid, initialExitCode: this.lastExitCode, daemonMode, asyncJob: daemonMode, stdin, interactive: this.shellIsInteractive, memory, firstLine: memory?.firstLine },
        this.aliases,
        this.functions,
      );
    } finally {
      this.daemonMode = savedDaemonMode;
    }

    const text = this.applyInterpreterResult(result, initialPwd, initialVars);
    if (memory !== undefined) this.leaveTerminalShell(result, framesBefore);
    return { text, chunks: result.chunks ?? [{ fd: 1, text: result.output, at: this.currentTime() }], parked: !!result.parked, interp: result.interp };
  }

  /**
   * Sync interpreter state (cwd, variables, exit code) back onto the
   * executor and normalize the terminal output — shared by the sync and
   * async execution paths.
   */
  private cwdSetByDispatch: string | null = null;

  private get shellOnlyVariables(): Set<string> { return this.shellMemory.shellOnlyVariables; }

  private applyInterpreterResult(
    result: { output: string; stdout?: string; stderr?: string; chunks?: readonly WrittenChunk[]; exitCode?: number; env?: Record<string, string>; exported?: string[] },
    initialPwd: string,
    initialVars: Record<string, string>,
  ): string {
    if (result.env) {
      // Sync PWD → this.cwd only if the interpreter's cd builtin changed it
      // (not if an external command like su changed this.cwd through dispatch)
      const interpPwd = result.env['PWD'];
      if (interpPwd && interpPwd !== initialPwd && this.cwd === initialPwd) {
        const inode = this.vfs.resolveInode(interpPwd);
        if (inode && inode.type === 'directory') {
          this.cwd = interpPwd;
        }
      } else if (interpPwd === initialPwd && this.cwd !== initialPwd && this.cwd === this.cwdSetByDispatch) {
        this.cwd = initialPwd;
      }
      this.cwdSetByDispatch = null;
      for (const key of [...this.env.keys()]) {
        if (key in initialVars && !(key in result.env)) {
          this.env.delete(key);
          this.shellOnlyVariables.delete(key);
        }
      }
      const exported = result.exported === undefined ? null : new Set(result.exported);
      for (const [key, value] of Object.entries(result.env)) {
        if (/^\d+$/.test(key) || ['?', '$', '!', '@', '#', '*', '0', 'PWD', 'OLDPWD'].includes(key)) continue;
        const changed = value !== initialVars[key];
        if (changed) this.env.set(key, value);
        if (exported !== null && (changed || this.env.has(key))) {
          if (exported.has(key)) this.shellOnlyVariables.delete(key);
          else this.shellOnlyVariables.add(key);
        }
      }
    }

    this.lastExitCode = result.exitCode ?? 0;
    this.lastRan = { output: result.output, stdout: result.chunks === undefined ? result.output : result.chunks.filter(({ fd }) => fd === 1).map(({ text }) => text).join(''), stderr: result.stderr ?? '', chunks: result.chunks };

    // A terminal does not echo a trailing blank line after a command
    // (e.g. `echo x` shows one line, not two). Drop a single trailing
    // newline so output is consistent across builtins and externals.
    return result.output.replace(/\n$/, '');
  }

  /**
   * Hook installed by the owning machine: returns a Promise for argv that
   * resolve to network-aware commands (ping, dig, ssh, …), or null when
   * argv is not a network command and the synchronous dispatch applies.
   */
  private networkRunner:
    | ((argv: string[], env?: Record<string, string>, viaSudo?: SudoLead | null, stdin?: string, outputPiped?: boolean) => Promise<ForegroundResult> | null)
    | null = null;

  setNetworkCommandRunner(
    runner: (argv: string[], env?: Record<string, string>, viaSudo?: SudoLead | null, stdin?: string, outputPiped?: boolean, typedAs?: string) => Promise<ForegroundResult> | null,
  ): void {
    this.networkRunner = (argv, env, viaSudo, stdin, outputPiped) => {
      const typed = argv[0] ?? '';
      if (typed === '' || this.commandBehind(typed) === typed) return runner(argv, env, viaSudo, stdin, outputPiped);
      const behind = this.shippedBinaryInvocation(argv);
      if (behind[0].startsWith('/') || this.unexecutableShippedBinary(typed) !== null) return null;
      return runner(behind, env, viaSudo, stdin, outputPiped, typed)?.then((result) => underTypedName(result, behind[0], typed)) ?? null;
    };
  }

  private isForegroundClient: (name: string) => boolean = () => false;

  setForegroundClientPredicate(pred: (name: string) => boolean): void {
    this.isForegroundClient = pred;
  }

  /** Side-effect-free companion to `networkRunner`: is `name` a network-routed command? */
  private isNetworkCommandName: (name: string) => boolean = () => false;
  private waitsForReplies: (name: string) => boolean = () => false;

  setReplyWaitingPredicate(pred: (name: string) => boolean): void {
    this.waitsForReplies = (name) => pred(this.commandBehind(name));
  }

  setNetworkCommandNamePredicate(pred: (name: string) => boolean): void {
    this.isNetworkCommandName = (name) => {
      const behind = this.commandBehind(name);
      return (behind !== name && behind.startsWith('/')) || pred(behind);
    };
  }

  private scheduler: () => IScheduler = getDefaultScheduler;

  setScheduler(source: () => IScheduler): void {
    this.scheduler = source;
  }

  private readonly supervisedPids = new Set<number>();

  isSupervised(pid: number): boolean {
    return this.supervisedPids.has(pid);
  }

  async runSingleCommandLine(run: () => Promise<string | null>): Promise<string | null> {
    this.executeDepth++;
    try {
      const top = this.executeDepth === 1;
      if (top) this.reapDueBackgroundJobs();
      const out = await run();
      if (!top || out === null) return out;
      this.followJobProcesses();
      settleOrderedDeliveries();
      return this.withJobNotices(out);
    } finally {
      this.executeDepth--;
    }
  }

  /**
   * Async twin of {@link execute}: same pipeline, driven through the
   * interpreter's async driver so network commands compose with full
   * shell syntax (pipes, redirections, conditionals, substitutions).
   */
  async executeAsync(input: string): Promise<string> {
    this.executeDepth++;
    const outerEnv = this._cmdEnv;
    try {
      const top = this.executeDepth === 1;
      if (top) this.reapDueBackgroundJobs();
      const out = await this.executeCoreAsync(input);
      settleOrderedDeliveries();
      if (!top) return out;
      await this.killedJobsEnd();
      return this.withJobNotices(out);
    } finally {
      this.executeDepth--;
      this._cmdEnv = outerEnv;
    }
  }

  private async executeCoreAsync(input: string): Promise<string> {
    const trimmed = input.trim();
    if (!trimmed) { this.lastExitCode = 0; return ''; }
    this.currentCommandHead = extractCommandHead(trimmed);

    this.syncProcPids();
    this.recordHistory(trimmed);

    const memory = this.memoryOfTerminalShell();
    const framesBefore = this.suStack.length;
    const bgHandled = await this.handleBackgroundIfTrailingAsync(trimmed);
    if (bgHandled !== null) return bgHandled;

    const io = this.buildIOContext();
    const initialPwd = this.cwd;
    const initialVars = this.buildEnvVars();
    const outerInterrupt = this.interpreterInterrupt;
    const interrupt = new ForegroundInterrupt();
    this.interpreterInterrupt = interrupt;
    const result = await runScriptContentAsync(
      trimmed,
      this.shellMemory.argumentZero,
      [],
      (argv, env, background, outputPiped, stdin) => this.dispatchMaybeNetwork(argv, env, background, stdin, outputPiped),
      initialVars,
      io,
      { pid: this.currentBashPid(), ppid: this.shellPpid, initialExitCode: this.lastExitCode, interactive: this.shellIsInteractive, memory, interrupt, firstLine: memory?.firstLine },
      this.aliases,
      this.functions,
    ).finally(() => { this.interpreterInterrupt = outerInterrupt; });
    const text = this.applyInterpreterResult(result, initialPwd, initialVars);
    if (memory !== undefined) this.leaveTerminalShell(result, framesBefore);
    return text;
  }

  /**
   * `getent`, avec le droit d'attendre. Seule la base `hosts` en profite,
   * mais c'est celle qui compte : sous DNSSEC ou DoT, la réponse ne peut
   * pas revenir dans la pile d'appel de l'appelant.
   */
  getentAsync(args: string[]): Promise<GetentResult> {
    return runGetentAsync(this.nss, args, this.filesNss);
  }

  /** Repli synchrone, pour les appels imbriqués qui ne peuvent pas attendre. */
  getentSync(args: string[]): GetentResult {
    return runGetent(this.nss, args, this.filesNss);
  }

  private dispatchMaybeNetwork(
    argv: string[],
    env?: Record<string, string>,
    background?: boolean,
    stdin?: string,
    outputPiped?: boolean,
  ): { output: string; exitCode: number; stderr?: string; lineOriented?: boolean } | Promise<{ output: string; exitCode: number; stderr?: string; lineOriented?: boolean }> {
    const oracle = loadedOraclePlatform() === null ? oracleWantedBy(argv.join(' ')) : null;
    if (oracle !== null) return oracle.then(() => this.dispatchMaybeNetwork(argv, env, background, stdin, outputPiped));
    const outcome = this.sleepsInForeground(argv[0], background) ? this.sleepPatiently(argv.slice(1))
      : this.dispatchNetworkAware(argv, env, background, stdin, outputPiped);
    const lineOriented = writesLines(argv);
    return outcome instanceof Promise
      ? outcome.then((result) => {
        this.noticeChildrenAfter(argv);
        return { ...result, lineOriented: lineOriented || reportsOwnFailure(argv, result.exitCode) };
      })
      : { ...outcome, lineOriented: lineOriented || reportsOwnFailure(argv, outcome.exitCode) };
  }

  private serviceWrapperHost(): ServiceWrapperHost {
    return {
      hasInitScript: (name) => this.isExecutableFile(initScriptPath(name)),
      canReload: (unit) => (this.serviceMgr.status(unit)?.execReload ?? '') !== '',
      socketsTriggering: (unit) => this.serviceMgr.socketsTriggering(unit),
    };
  }

  private behindServiceWrapper(command: readonly string[]): readonly string[] {
    if (command[0] !== 'service' && command[0] !== '/usr/sbin/service') return command;
    const invocation = serviceInvocation(command.slice(1), this.serviceWrapperHost());
    return 'argv' in invocation && command[1] !== '--status-all' ? invocation.argv : command;
  }

  readonly systemBus = new SystemBus((unit) => (this.serviceMgr.isActive(unit) ? this.serviceMgr.status(unit)?.mainPid : undefined));

  loginHost(): LoginctlHost | null {
    return this.sessionTable === null ? null : loginctlHostOf(this, { table: this.sessionTable, utmp: this.utmpSync, action: this.loginctlAction });
  }

  private readonly unitClients = new Map<string, ClientStreams>();

  connectUnitClient(unit: string, streams: ClientStreams): () => void {
    this.unitClients.set(unit, streams);
    return () => { this.unitClients.delete(unit); };
  }

  typesAtTerminal(command: readonly string[], input: string | undefined): boolean {
    return input === undefined && this.interactiveTerminal && !this.childShellRunning && SHELL_INTERPRETERS.has(basenameOf(command[0] ?? '')) && command.slice(1).every((option) => /^-[il]+$|^--login$/.test(option));
  }

  enterUnitShell(id: string, left: (exitCode: number) => void, over: () => void): string {
    const pid = this.serviceMgr.status(id)?.mainPid;
    const process = pid === undefined ? undefined : this.processMgr.get(pid);
    if (pid === undefined || process === undefined) return '';
    const account = this.userMgr.getUserByUid(process.uid);
    const startup = this.enterUserShell({ username: process.user, uid: process.uid, gid: process.gid, home: account?.home ?? '/' }, {
      loginShell: false, shell: process.exe, interactive: true, shellPid: pid, environment: process.environ, pamEnvironment: [], umask: 0o022, limits: this.shellRlimits(),
      close: (exitCode = 0) => {
        left(exitCode);
        this.unitProcesses?.interrupt(pid);
        over();
      },
    });
    this.cwd = process.cwd;
    return startup.replace(/\n+$/, '');
  }

  startUnitJob(id: string, patient: boolean): Eventual<OperationResult> {
    return patient ? this.serviceMgr.patiently('start', id) : this.awaitingUnitJobs(() => this.serviceMgr.start(id));
  }

  unitIsOver(id: string, patient: boolean): Eventual<void> {
    return patient ? this.serviceMgr.untilOver(id, true) : this.awaitingUnitJobs(() => this.serviceMgr.untilOver(id, false));
  }

  async whileAwaitingUnits<T>(run: () => Eventual<T>): Promise<T> {
    this.unitsAwaited++;
    try {
      return await run();
    } finally {
      this.unitsAwaited--;
    }
  }

  private readonly scopes = new Map<number, string>();

  private scopeOf(pid: number): string | null {
    for (let at: number | undefined = pid; at !== undefined && at > 1; at = this.processMgr.get(at)?.ppid) {
      const scope = this.scopes.get(at);
      if (scope !== undefined) return scope;
    }
    return null;
  }

  enterScope(id: string, text: string): (() => void) | string {
    return this.serviceMgr.startScope(id, text) ?? (() => this.serviceMgr.endScope(id));
  }

  runInScope(launch: ScopeLaunch, stdin: string | undefined, outputPiped: boolean): Eventual<DispatchedCommand> {
    const { command, account, nice, environment, controlGroup } = launch;
    const pid = this.processMgr.spawn({
      command: command.join(' '), user: account.name, uid: account.uid, gid: account.gid, ppid: this.currentBashPid(), tty: this.controllingTerminal(), nice, environ: { ...environment },
    }).pid;
    this.scopes.set(pid, controlGroup);
    this.processOfNextTool = takesOverItsProcess(command) ? pid : null;
    const env = { ...environment };
    const finished = (result: DispatchedCommand): DispatchedCommand => {
      this.scopes.delete(pid);
      this.processMgr.exit(pid, result.exitCode);
      this.processMgr.reap(pid);
      return result;
    };
    const networked = this.networkCommandBehindWrapper(['env', ...command], env, null, stdin, outputPiped);
    return networked === null
      ? finished(this.asAccount(account, this.cwd, () => this.withProcessIdentity(pid, () => this.runWrapped(command, env, stdin, outputPiped))))
      : networked.then(finished);
  }

  private unitCommand(args: readonly string[]): UnitCommand {
    return expandUnitPatterns(verbFirst(args), () => this.serviceMgr.list());
  }

  private systemctlWaitsFor(command: string, args: readonly string[]): boolean {
    if (command !== 'systemctl' || args.includes('--no-block')) return false;
    const words = this.unitCommand(args).args;
    return (/^(start|stop|restart|reload)$/.test(words[0] ?? '') || (args.includes('--now') && /^(enable|disable)$/.test(words[0] ?? '')))
      && operandsAfterVerb(words).some((unit) => this.serviceMgr.runsOwnPrograms(unit));
  }

  private async systemctlPatiently(args: string[], piped: boolean): Promise<{ output: string; exitCode: number; stderr?: string }> {
    const refused = this.dispatchFromInterpreter(['systemctl', '--version'], this._cmdEnv, false, piped, undefined);
    if (refused.exitCode !== 0) return refused;
    const command = this.unitCommand(args);
    const ordered = command.args;
    let natives: string[] = [];
    const sysv = this.withSysvScripts(ordered, (rest) => { natives = rest; return { output: '', exitCode: 0 }; });
    if (natives.length === 0) return sysv;
    const synchronized = (result: SysCtlResult): SysCtlResult => withStartWarning(command, !piped, {
      ...result, stderr: [sysv.stderr ?? '', result.stderr ?? ''].filter((text) => text !== '').join('\n'),
    });
    const { allowed, answer } = this.managerAuthorization(natives);
    if (allowed === null) return synchronized(answer({ output: '', exitCode: 0 }));
    return synchronized(answer(asDiagnostic(ordered[0], await this.whileAwaitingUnits(() => runSystemctlJobs(allowed, this.serviceMgr, !piped)))));
  }

  private readonly resolvedNames = new Map<string, string>();

  resolvedHost(name: string): string | null {
    const literal = IPAddress.tryParse(name);
    if (literal !== null) return literal.toString();
    return this.resolvedNames.get(name) ?? nssAddress(this.nss, name);
  }

  revocationHostsIn(line: string): string[] {
    if (!line.includes('-crl_download')) return [];
    const texts = line.split(/\s+/).map((word) => this.vfs.storedText(this.vfs.normalizePath(word.replace(/^['"]|['"]$/g, ''), this.cwd)) ?? '');
    return texts.flatMap(pemToCertChain).flatMap(revocationHosts).filter((name) => IPAddress.tryParse(name) === null);
  }

  lookupFailure(name: string): string {
    return lookupFailureFor(this.localDevice, name);
  }

  async withResolvedNames<T>(names: readonly string[], run: () => Promise<T>): Promise<T> {
    const pending = names.filter((name) => !this.resolvedNames.has(name));
    for (const name of pending) {
      const address = await resolveHostnameFor(this.localDevice, name);
      if (address !== null) this.resolvedNames.set(name, address);
    }
    try {
      return await run();
    } finally {
      for (const name of pending) this.resolvedNames.delete(name);
    }
  }

  oracleWantedByLine(line: string): Promise<unknown> | null {
    return oracleWantedBy(line, (word) => {
      const stored = this.vfs.storedText(this.vfs.normalizePath(word, this.cwd));
      return stored !== null || word.includes('/') ? stored : this.vfs.storedText(`${LOCAL_PROGRAMS}/${word}`);
    });
  }

  private environmentBehind(sudo: SudoInvocation | null, env: Record<string, string> | undefined): Record<string, string> | undefined {
    if (sudo === null || sudo.flags.has('login-shell')) return env;
    return this.environmentUnderSudo(sudo, env ?? this.environmentOfCommand());
  }

  private dispatchNetworkAware(
    argv: string[],
    env?: Record<string, string>,
    background?: boolean,
    stdin?: string,
    outputPiped?: boolean,
  ): { output: string; exitCode: number; stderr?: string } | Promise<{ output: string; exitCode: number; stderr?: string }> {
    const awaited = background ? [] : this.jobsAwaitedBy(argv);
    if (awaited.length > 0) return Promise.all(awaited).then(() => this.dispatchFromInterpreter(argv, env));
    if (!background && this.networkRunner && argv.length > 0) {
      const typed = stdin !== undefined && stdin !== '' && argv.length > 1 && argv[argv.length - 1] === stdin ? argv.slice(0, -1) : argv;
      const sudoLead = this.sudoRun(argv);
      if (sudoLead !== null && env?.PWD) this.syncCwdFromScript(env.PWD);
      const childEnv = this.environmentBehind(sudoLead, env);
      const viaSudo: SudoLead | null = argv[0] !== 'sudo' ? null
        : sudoLeadOf(sudoLead);
      const effective = [...this.behindServiceWrapper(argv[0] !== 'sudo' ? argv : sudoLead?.command ?? [])];
      const previousEnv = this._cmdEnv;
      this._cmdEnv = childEnv;
      const runner = this.networkRunner;
      const pending = effective.length > 0
        ? this.runNetworkConfined(effective, viaSudo !== null, () => this.runNetworkInForeground(effective, () => runner(effective, childEnv, viaSudo, stdin, outputPiped)))
        : null;
      if (pending) return pending.finally(() => { this._cmdEnv = previousEnv; });
      const wrapped = this.networkCommandBehindWrapper(effective, childEnv, viaSudo, stdin, outputPiped);
      if (wrapped) return wrapped.finally(() => { this._cmdEnv = previousEnv; });
      const suPending = this.tryAwaitedSuCommand(typed, stdin ?? this._scenarioStdin);
      if (suPending) return suPending.finally(() => { this._cmdEnv = previousEnv; });
      this._cmdEnv = previousEnv;
    }
    // A `bash script.sh` / `./script.sh` / `run-parts dir` reached through
    // this (already async-capable) entry point may contain a network
    // command invisible to the caller's own string scan — route these
    // script-invoking forms to their async twins instead of the
    // synchronous `dispatchFromInterpreter` so any `ssh`/`curl`/… inside
    // the script file is genuinely awaited (see Phase 2 of the SSH
    // wire-fidelity refactor). Deep, irreducibly synchronous nested calls
    // never reach `dispatchMaybeNetwork` and keep using the unchanged sync
    // `case 'bash':`/`'sh':`/`'run-parts':`/default-script handling.
    //
    // Deliberately NOT applied when `argv[0] === 'sudo'`: the real sudo
    // authorization/audit/user-switch logic lives in the synchronous
    // `dispatch()` (~2813 `if (cmdArgs[0] === 'sudo')`), which recurses
    // into `dispatch()` itself under the elevated user — stripping `sudo`
    // here and jumping straight to the async twins would silently skip
    // that policy check entirely. `sudo bash script.sh` therefore still
    // takes the pre-existing synchronous path (a known, narrower residual
    // gap) rather than risk bypassing sudoers enforcement.
    const rmanAsync = this._oracleRmanAsync;
    if (!background && argv.length > 0 && /(^|\/)rman$/.test(argv[0]) && stdin && this.isServer && rmanAsync) {
      const launch = this.prepareOracleProgram(argv[0], env ?? this.commandEnvironment());
      if (launch?.kind === 'refused') return { output: launch.output, exitCode: launch.exitCode };
      if (launch !== null) {
        const outerEnv = this._cmdEnv;
        this._cmdEnv = launch.environment;
        return rmanAsync(withoutTrailingStdin(argv, stdin).slice(1), stdin).then(run => ({ ...run, stderr: '' })).finally(() => { this._cmdEnv = outerEnv; });
      }
    }
    if (!background && argv.length > 0) {
      const sudoLead = this.sudoRun(argv);
      const effective = argv[0] !== 'sudo' ? argv : [...(sudoLead?.command ?? [])];
      const typed0 = effective[0] ?? '';
      const behind0 = this.commandBehind(typed0);
      const cmd0 = SHELL_INTERPRETERS.has(behind0) && this.unexecutableShippedBinary(typed0) === null && this.setuidOwnerOf(typed0) === null ? behind0 : typed0;
      const rest = withoutTrailingStdin(effective, stdin).slice(1);
      if (env?.PWD) this.syncCwdFromScript(env.PWD);
      const childEnv = this.environmentBehind(sudoLead, env);
      const underCommandEnv = <T extends Promise<unknown> | null>(start: () => T): T => {
        const outerEnv = this._cmdEnv;
        const outerCapture = this.stdoutCaptured;
        const restore = (): void => {
          this._cmdEnv = outerEnv;
          this.stdoutCaptured = outerCapture;
        };
        this._cmdEnv = childEnv ?? outerEnv;
        this.stdoutCaptured = outerCapture || outputPiped === true;
        const started = start();
        if (started === null) restore();
        return started === null ? started : started.finally(restore) as T;
      };
      const scriptForm = (input: string | undefined): Promise<{ output: string; exitCode: number; stderr?: string }> | null => {
        if (cmd0 === 'bash' || cmd0 === 'sh' || cmd0 === 'dash') {
          this.shellTypedAs = this.nameOfNextImage() ?? (cmd0 === typed0 ? undefined : typed0);
          return this.whileEntered(cmd0, sudoLead !== null, () => this.runBashOrShAsync(cmd0, rest, input));
        }
        if (cmd0 === 'run-parts') return this.handleRunPartsAsync(rest);
        if (this.systemctlWaitsFor(cmd0, rest)) return this.systemctlPatiently(rest, outputPiped === true);
        if (cmd0.startsWith('./') || cmd0.startsWith('/')) {
          return this.runDirectScriptMediated(cmd0, rest, input, sudoLead !== null).then(
            (r) => r ?? this.dispatchFromInterpreter(effective, childEnv, background, outputPiped, input),
          );
        }
        const onPath = this.pathScript(cmd0);
        if (onPath !== null) {
          return this.runDirectScriptMediated(onPath, rest, input, sudoLead !== null).then(
            (r) => r ?? this.dispatchFromInterpreter(effective, childEnv, background, outputPiped, input),
          );
        }
        return null;
      };
      if (sudoLead !== null) {
        const isScriptForm = ['bash', 'sh', 'dash', 'run-parts', ...(this.systemctlWaitsFor(cmd0, rest) ? ['systemctl'] : [])].includes(cmd0) || (/^\.?\//.test(cmd0) && !this.sudoCommandMissing(cmd0))
          || this.pathScript(cmd0) !== null;
        if (isScriptForm) return underCommandEnv(() => this.runScriptElevated(effective, scriptForm, sudoLeadOf(sudoLead), stdin));
      } else {
        const pending = underCommandEnv(() => scriptForm(stdin));
        if (pending) return pending;
      }
      const transfer = this.sshTransferInvocation(argv);
      if (transfer) {
        return this.runSshTransportAsync(transfer.cmd, transfer.args, transfer.password, stdin);
      }
    }
    return this.dispatchFromInterpreter(argv, env, background, outputPiped, stdin);
  }

  /**
   * Run a command line with extra environment variables overlaid for the
   * duration of the command, then restore the prior environment. Used by
   * inbound SSH exec-mode to apply AcceptEnv-forwarded variables on the
   * remote side without leaking them into the persistent shell env.
   */
  executeWithEnv(input: string, extraEnv: Record<string, string>): string {
    const saved = new Map<string, string | undefined>();
    for (const [k, v] of Object.entries(extraEnv)) {
      saved.set(k, this.env.has(k) ? this.env.get(k) : undefined);
      this.env.set(k, v);
    }
    try {
      return this.execute(input);
    } finally {
      for (const [k, v] of saved) {
        if (v === undefined) this.env.delete(k);
        else this.env.set(k, v);
      }
    }
  }

  /**
   * Bridge between the bash interpreter and the command dispatcher.
   * Called by the interpreter for external (non-builtin) commands.
   */
  runScriptWithCollector(
    script: string,
    collector: (argv: string[], env?: Record<string, string>) => { output: string; exitCode: number },
  ): void {
    const io = this.buildIOContext();
    runScriptContent(
      script,
      'bash',
      [],
      collector,
      this.buildEnvVars(),
      io,
      { pid: this.currentBashPid(), ppid: this.shellPpid, initialExitCode: this.lastExitCode, daemonMode: this.daemonMode },
      this.aliases,
      this.functions,
    );
  }

  runAsUserSync<T>(username: string, fn: () => T): T {
    const user = this.userMgr.getUser(username);
    if (!user) return fn();
    const prev = {
      user: this.userMgr.currentUser,
      uid: this.userMgr.currentUid,
      gid: this.userMgr.currentGid,
    };
    this.userMgr.currentUser = user.username;
    this.userMgr.currentUid = user.uid;
    this.userMgr.currentGid = user.gid;
    try {
      return fn();
    } finally {
      this.userMgr.currentUser = prev.user;
      this.userMgr.currentUid = prev.uid;
      this.userMgr.currentGid = prev.gid;
    }
  }

  async runAsUser<T>(username: string, fn: () => Promise<T>): Promise<T> {
    const user = this.userMgr.getUser(username);
    if (!user) return fn();
    const prev = {
      user: this.userMgr.currentUser,
      uid: this.userMgr.currentUid,
      gid: this.userMgr.currentGid,
    };
    const framesBefore = this.suStack.length;
    this.userMgr.currentUser = user.username;
    this.userMgr.currentUid = user.uid;
    this.userMgr.currentGid = user.gid;
    try {
      return await fn();
    } finally {
      this.returnToCaller(prev, framesBefore);
    }
  }

  get openShells(): number { return this.suStack.length; }

  returnToCaller(caller: { readonly user: string; readonly uid: number; readonly gid: number; readonly cwd?: string }, framesBefore: number, close: () => void = () => undefined): void {
    const openedShell = this.suStack.length > framesBefore ? this.suStack.pop() : undefined;
    if (openedShell !== undefined) {
      this.suStack.push({ ...openedShell, ...caller, release: (exitCode) => { openedShell.release?.(exitCode); close(); } });
      return;
    }
    close();
    this.userMgr.currentUser = caller.user;
    this.userMgr.currentUid = caller.uid;
    this.userMgr.currentGid = caller.gid;
  }

  private readonly bashPids: number[] = [];

  private foregroundNetworkPid: number | null = null;

  foregroundProcessId(): number | null {
    return this.foregroundNetworkPid;
  }

  private interpreterInterrupt: ForegroundInterrupt | null = null;

  interruptInterpreter(): boolean {
    if (this.interpreterInterrupt === null || this.interpreterInterrupt.requested) return false;
    this.interpreterInterrupt.request();
    return true;
  }

  private readonly signalAwarePids = new Set<number>();

  markSignalAware(pid: number): void {
    if (pid === this.foregroundNetworkPid || this.supervisedPids.has(pid) || this.isBackgroundJob(pid)) this.signalAwarePids.add(pid);
  }

  private runNetworkConfined(argv: readonly string[], isSudo: boolean, start: () => Promise<ForegroundResult> | null): Promise<ForegroundResult> | null {
    if (!this.isNetworkCommandName(argv[0])) return start();
    const entered = this.enterProgram(argv[0], isSudo);
    if (entered === null) return start();
    if (entered.refusal !== null) {
      entered.leave();
      return Promise.resolve({ output: entered.refusal.text, exitCode: entered.refusal.exitCode });
    }
    const unconnected = this.vfs.mediator === null || entered.interpreted ? null : socketRefusal(this.appArmor, argv[0], argv.slice(1));
    if (unconnected !== null) {
      entered.leave();
      return Promise.resolve({ output: unconnected.text, exitCode: unconnected.exitCode });
    }
    const pending = start();
    if (pending === null || PROGRAMS_BOUND_TO_THEIR_LABEL.has(argv[0])) {
      entered.leave();
      return pending;
    }
    return pending.finally(() => entered.leave());
  }

  private runNetworkInForeground(
    argv: string[],
    start: () => Promise<ForegroundResult> | null,
  ): Promise<ForegroundResult> | null {
    if (!this.isForegroundClient(argv[0])) return start();
    const launched: { pending: Promise<ForegroundResult> | null } = { pending: null };
    const outcome = this.runForegroundCommand(argv, () => {
      launched.pending = start();
      return launched.pending ?? Promise.resolve({ output: '', exitCode: 0 });
    });
    return launched.pending === null ? null : outcome;
  }

  async runForegroundCommand<R extends ForegroundResult>(argv: string[], start: () => Promise<R>): Promise<R | ForegroundResult> {
    const proc = this.spawnForegroundProcess(argv);
    let stopListening = (): void => undefined;
    let outcome: R | ForegroundResult = { output: '', exitCode: 1 };
    try {
      const pending = this.withProcessIdentity(proc.pid, start);
      pending.catch(() => undefined);
      const preempted = new Promise<ForegroundResult>((resolve) => {
        stopListening = this.processMgr.whenKilled(proc.pid, (signal) => {
          if (!this.signalAwarePids.has(proc.pid)) resolve({ output: '', exitCode: 128 + SIGNAL_NUMBERS[signal] });
        });
      });
      outcome = await Promise.race([pending, preempted]);
      return outcome;
    } finally {
      stopListening();
      this.signalAwarePids.delete(proc.pid);
      this.reapForegroundProcess(proc.pid, outcome.exitCode);
    }
  }

  private spawnForegroundProcess(argv: string[]) {
    const proc = this.processMgr.spawn({
      command: argv.join(' '),
      comm: argv[0].split('/').pop() ?? argv[0],
      user: this.userMgr.currentUser,
      uid: this.userMgr.currentUid,
      gid: this.userMgr.currentGid,
      ppid: this.currentBashPid(),
      tty: this.controllingTerminal(),
      cwd: this.cwd,
      environ: this.environmentOfCommand(),
    });
    this.foregroundNetworkPid = proc.pid;
    return proc;
  }

  private reapForegroundProcess(pid: number, exitCode: number): void {
    if (this.foregroundNetworkPid === pid) this.foregroundNetworkPid = null;
    if (!this.processMgr.get(pid)) return;
    if ((this.socketTable?.listByPid(pid).length ?? 0) > 0) return;
    if (this.localDatagramSockets.inodesHeldBy(pid).length > 0) return;
    this.processMgr.exit(pid, exitCode);
  }

  /** True while executing a backgrounded job's own script — inherited by
   *  anything it dispatches (e.g. a nested `bash -c`), so an unconditional
   *  loop parks no matter how deep it's nested. See executeCoreWithResult. */
  private daemonMode = false;

  runsDetached(): boolean { return this.daemonMode; }

  private readonly shellSignals = new ShellSignals(() => this.currentTime());

  private interpretsNow(pid: number): boolean {
    return this.bashPids.includes(pid) || (pid === this.typedShellPid() && this.executeDepth > 0);
  }

  currentBashPid(): number {
    return this.bashPids[this.bashPids.length - 1] ?? this.typedShellPid();
  }

  private typedShellPid(): number {
    return this.suStack.reduce((pid, frame) => frame.shellPid ?? pid, this.shellPid);
  }

  currentPid(): number {
    return this.currentBashPid();
  }

  announceNetworkdDhcpv4Address(iface: string, address: string, prefixLength: number, gateway: string | null): void {
    this.portActivityLog?.announceDhcpv4Address(iface, address, prefixLength, gateway);
  }

  announceNetworkdDhcpLeaseLost(iface: string): void {
    this.portActivityLog?.announceDhcpLeaseLost(iface);
  }

  isUnderSsh(): boolean {
    const visited = new Set<number>();
    let process = this.processMgr.get(this.currentBashPid());
    while (process !== undefined && process.ppid > 1 && !visited.has(process.pid)) {
      visited.add(process.pid);
      process = this.processMgr.get(process.ppid);
      if (process?.comm === 'sshd') return true;
    }
    return false;
  }

  withProcessIdentity<T>(pid: number, fn: () => T): T {
    this.bashPids.push(pid);
    try {
      return fn();
    } finally {
      this.bashPids.pop();
    }
  }

  private runningClient: ClientProgram | null = null;

  clientProgram(): ClientProgram | null {
    return this.runningClient;
  }

  startClientProcess(command: string, user: string = this.userMgr.currentUser): ClientProcess {
    const account = this.userMgr.getUser(user);
    const { pid } = this.processMgr.spawn({
      command, comm: command.split(' ')[0], user,
      uid: account?.uid ?? this.userMgr.currentUid, gid: account?.gid ?? this.userMgr.currentGid,
      ppid: this.currentBashPid(), tty: this.controllingTerminal(), cwd: this.cwd, environ: this.environmentOfCommand(),
    });
    return {
      pid,
      run: (work) => {
        const outer = this.runningClient;
        this.runningClient = { pid, name: command.split(' ')[0], user };
        try {
          return this.withProcessIdentity(pid, work);
        } finally {
          this.runningClient = outer;
        }
      },
      end: (exitCode) => {
        if (this.processMgr.get(pid) !== undefined) this.processMgr.exit(pid, exitCode);
      },
    };
  }

  async withProcessIdentityAsync<T>(pid: number, fn: () => Promise<T>): Promise<T> {
    this.bashPids.push(pid);
    try {
      return await fn();
    } finally {
      this.bashPids.splice(this.bashPids.lastIndexOf(pid), 1);
    }
  }

  private shellRlimits(): ResourceLimits {
    return this.linuxProcess(this.currentBashPid())?.rlimits ?? defaultRlimits();
  }

  private fileSizeExceeded = false;

  private fileSizeCeiling(): FileSizeCeiling | null {
    const { soft } = rlimitOf(this.shellRlimits(), 'fsize');
    return soft === RLIM_INFINITY ? null : { bytes: soft, exceeded: () => { this.fileSizeExceeded = true; } };
  }

  private takeFileSizeExcess(): number | null {
    const exceeded = this.fileSizeExceeded;
    this.fileSizeExceeded = false;
    return exceeded ? this.processMgr.latestPid : null;
  }

  private shellLimitsPort(): ShellLimitsPort {
    const { uid } = this.ctx();
    return {
      privileged: uid === 0,
      read: (resource) => rlimitOf(this.shellRlimits(), resource),
      write: (resource, limit) => setRlimit(this.shellRlimits(), resource, limit, uid === 0),
    };
  }

  private forkShellLimits(session: ResourceLimits = this.shellRlimits()): () => void {
    const shell = this.linuxProcess(this.currentBashPid());
    if (shell === undefined) return () => undefined;
    const own = shell.rlimits;
    shell.rlimits = copyRlimits(session);
    return () => { shell.rlimits = own; };
  }

  private lendShellLimits(session: ResourceLimits): () => void {
    const own = this.shellRlimits();
    const lent = [...session].filter(([resource, { soft, hard }]) => {
      const before = rlimitOf(own, resource);
      return before.soft !== soft || before.hard !== hard;
    });
    const kept = copyRlimits(own);
    for (const [resource, limit] of lent) own.set(resource, { ...limit });
    return () => { for (const [resource] of lent) own.set(resource, rlimitOf(kept, resource)); };
  }

  private jobScriptPid: number | null = null;

  private adoptedJobScript() {
    const pid = this.jobScriptPid;
    if (pid === null || pid !== this.currentBashPid()) return null;
    this.jobScriptPid = null;
    return this.processMgr.get(pid) ?? null;
  }

  private childShellMemory(login: boolean): ShellMemory {
    return new ShellMemory(login, new Set(this.shellOnlyVariables), this.shellMemory);
  }

  private runScriptProcess(
    command: string,
    run: (
      identity: { pid: number; ppid: number; childMemory: ShellMemory },
      bridge: (argv: string[], env?: Record<string, string>, background?: boolean, outputPiped?: boolean, stdin?: string) => { output: string; exitCode: number },
    ) => ScriptResult,
    memory = this.childShellMemory(false),
    comm = scriptProcessName(command),
  ): { output: string; exitCode: number; stderr?: string; interleaved?: string } {
    const adopted = this.adoptedJobScript();
    const ppid = adopted?.ppid ?? this.currentBashPid();
    const proc = adopted ?? this.processMgr.spawn({
      command,
      comm,
      user: this.userMgr.currentUser,
      uid: this.userMgr.currentUid,
      gid: this.userMgr.currentGid,
      ppid,
      tty: this.controllingTerminal(),
      cwd: this.cwd,
      environ: this.environmentOfCommand(),
    });
    const killedCode = () =>
      128 + (SIGNAL_NUMBERS[this.processMgr.lastKillSignal(proc.pid) ?? 'SIGTERM'] ?? 15);
    const bridge = (argv: string[], env?: Record<string, string>, background?: boolean, outputPiped?: boolean, stdin?: string) => {
      if (!this.processMgr.get(proc.pid)) throw new ExitSignal(killedCode());
      const result = this.dispatchFromInterpreter(argv, env, background, outputPiped, stdin);
      if (!this.processMgr.get(proc.pid)) throw new ExitSignal(killedCode());
      return result;
    };
    const outerJobs = this.jobTable;
    const outerMemory = this.shellMemory;
    this.shellMemory = memory;
    if (adopted === null) {
      this.bashPids.push(proc.pid);
      this.jobTable = new LinuxJobTable();
    }
    this.syncProcPids();
    const callerDirectory = this.cwd;
    try {
      const result = this.appArmor.asShell(proc, () => run({ pid: proc.pid, ppid, childMemory: memory }, bridge));
      if (result.parked) {
        // The nested fork parked in an unconditional loop — it never gets
        // a normal exit, and this inner PID is just a fork/exec artifact
        // of dispatching `bash -c`, not a separately observable process;
        // drop it silently and let the DaemonParkSignal re-propagate so
        // the *outer* backgrounded job (spawnBackgroundJob's own PID)
        // ends up parked instead.
        if (adopted === null && this.processMgr.get(proc.pid)) this.processMgr.kill(proc.pid, 'SIGKILL', { silent: true });
        throw new DaemonParkSignal(result.output, result.interp);
      }
      if (adopted === null && this.processMgr.get(proc.pid)) this.processMgr.exit(proc.pid, result.exitCode);
      return { ...LinuxCommandExecutor.separateStreams(result), ...(result.killedBy === undefined ? {} : { killedBy: { signal: result.killedBy, pid: proc.pid } }) };
    } finally {
      this.shellMemory = outerMemory;
      if (adopted === null) {
        this.bashPids.pop();
        outerJobs.output.inherit(this.jobTable.output);
        outerJobs.adoptOrphansOf(this.jobTable);
        this.jobTable = outerJobs;
        this.cwd = callerDirectory;
      }
    }
  }

  private static separateStreams(result: ScriptResult): { output: string; exitCode: number; stderr?: string; interleaved?: string; chunks?: readonly TimedOutput[] } {
    const stderr = result.stderr ?? '';
    if (stderr === '') return { output: result.output, exitCode: result.exitCode, chunks: result.chunks };
    const stdoutOnly = (result.chunks ?? []).filter(({ fd }) => fd === 1).map(({ text }) => text).join('');
    return { output: stdoutOnly, exitCode: result.exitCode, stderr, interleaved: result.output, chunks: result.chunks };
  }

  /**
   * Async twin of {@link runScriptProcess}: same PID bookkeeping, but its
   * `bridge` calls {@link dispatchMaybeNetwork} (already async-capable —
   * the mechanism that already makes `ping`/`traceroute` genuinely wire-real
   * at the top level) instead of the synchronous `dispatchFromInterpreter`.
   * Used when a script is reached through the async dispatch path
   * (`bash script.sh`, `./script.sh`, `run-parts`, or one of these nested
   * inside another script) so a network command anywhere inside the script
   * file is correctly awaited instead of silently discarded.
   */
  private async runScriptProcessAsync(
    command: string,
    run: (
      identity: { pid: number; ppid: number; childMemory: ShellMemory },
      bridge: (argv: string[], env?: Record<string, string>, background?: boolean, outputPiped?: boolean, stdin?: string) =>
        { output: string; exitCode: number; stderr?: string } | Promise<{ output: string; exitCode: number; stderr?: string }>,
    ) => Promise<ScriptResult>,
    memory = this.childShellMemory(false),
    comm = scriptProcessName(command),
  ): Promise<{ output: string; exitCode: number; stderr?: string; interleaved?: string }> {
    const adopted = this.adoptedJobScript();
    const ppid = adopted?.ppid ?? this.currentBashPid();
    const proc = adopted ?? this.processMgr.spawn({
      command,
      comm,
      user: this.userMgr.currentUser,
      uid: this.userMgr.currentUid,
      gid: this.userMgr.currentGid,
      ppid,
      tty: this.controllingTerminal(),
      cwd: this.cwd,
      environ: this.environmentOfCommand(),
    });
    const killedCode = () =>
      128 + (SIGNAL_NUMBERS[this.processMgr.lastKillSignal(proc.pid) ?? 'SIGTERM'] ?? 15);
    const bridge = async (argv: string[], env?: Record<string, string>, background?: boolean, outputPiped?: boolean, stdin?: string) => {
      if (!this.processMgr.get(proc.pid)) throw new ExitSignal(killedCode());
      const result = await this.dispatchMaybeNetwork(argv, env, background, stdin, outputPiped);
      if (!this.processMgr.get(proc.pid)) throw new ExitSignal(killedCode());
      return result;
    };
    const outerJobs = this.jobTable;
    const outerMemory = this.shellMemory;
    this.shellMemory = memory;
    if (adopted === null) {
      this.bashPids.push(proc.pid);
      this.jobTable = new LinuxJobTable();
    }
    this.syncProcPids();
    const callerDirectory = this.cwd;
    try {
      const result = await this.appArmor.asShell(proc, () => run({ pid: proc.pid, ppid, childMemory: memory }, bridge));
      if (result.parked) {
        // Same reasoning as the sync version — see runScriptProcess.
        if (adopted === null && this.processMgr.get(proc.pid)) this.processMgr.kill(proc.pid, 'SIGKILL', { silent: true });
        throw new DaemonParkSignal(result.output, result.interp);
      }
      if (adopted === null && this.processMgr.get(proc.pid)) this.processMgr.exit(proc.pid, result.exitCode);
      return { ...LinuxCommandExecutor.separateStreams(result), ...(result.killedBy === undefined ? {} : { killedBy: { signal: result.killedBy, pid: proc.pid } }) };
    } finally {
      this.shellMemory = outerMemory;
      if (adopted === null) {
        this.bashPids.pop();
        outerJobs.output.inherit(this.jobTable.output);
        outerJobs.adoptOrphansOf(this.jobTable);
        this.jobTable = outerJobs;
        this.cwd = callerDirectory;
      }
    }
  }

  private shellLaunch(cmd: string, args: string[], stdin: string | undefined): ShellLaunch {
    const callerMemory = this.shellMemory;
    const memory = this.childShellMemory(false);
    this.shellMemory = memory;
    try {
      const launch = this.planShellLaunch(cmd, args, stdin);
      if (launch.kind !== 'exit') memory.bindArguments(launch.positional);
      return { ...launch, memory };
    } finally {
      this.shellMemory = callerMemory;
    }
  }

  private shellTypedAs: string | undefined;
  private imageName: string | undefined;

  private nameOfNextImage(): string | undefined {
    const name = this.imageName;
    this.imageName = undefined;
    return name;
  }

  private planShellLaunch(cmd: string, args: string[], stdin: string | undefined): PlannedLaunch {
    const program: ShellProgram = cmd === 'bash' ? 'bash' : 'dash';
    const name = this.shellTypedAs ?? cmd;
    this.shellTypedAs = undefined;
    const outcome = parseShellInvocation(program, name, args);
    if (outcome.kind === 'exit') {
      return { kind: 'exit', result: { output: outcome.output, exitCode: outcome.exitCode, ...(outcome.stderr === '' ? {} : { stderr: outcome.stderr }) } };
    }
    const dump = stringDumpOf(outcome.invocation);
    const invocation: ShellInvocation = dump === null ? outcome.invocation
      : { ...outcome.invocation, setOptions: [...outcome.invocation.setOptions, ['noexec', true]] };
    this.shellMemory.login = program === 'bash' && invocation.login;
    const { commandString, operands } = invocation;
    const mode: ShellLaunchMode = commandString !== null ? 'command'
      : operands.length > 0 && !invocation.readFromStdin ? 'script'
        : stdin !== undefined && stdin !== '' ? 'stdin' : 'none';
    if (mode === 'none') return { kind: 'exit', result: { output: invocation.listing, exitCode: 0 } };
    const initial = this.shellStartup(program, name, program === 'bash' && invocation.login);
    const startup = this.runShellStartupFiles(program, invocation, invocationVariables(program, initial.variables, invocation), dump);
    const arg0 = mode === 'command' ? operands[0] ?? name : mode === 'script' ? operands[0] : name;
    const debuggerStart = program === 'bash' && invocation.longOptions.has('debugger') && (mode !== 'stdin' || !invocation.interactive)
      ? this.startDebugger(program, arg0, startup.variables) : { variables: startup.variables, output: '', stderr: '' };
    const inputDump = dump === null ? '' : dumpTranslatableStrings(
      mode === 'command' ? commandString as string : mode === 'script' ? this.readForUser(operands[0]) ?? '' : stdin as string,
      mode === 'command' ? '-c' : arg0, dump,
    );
    const variables = debuggerStart.variables;
    const prettyPrintRequested = program === 'bash' && invocation.longOptions.has('pretty-print') && mode !== 'command';
    const prettyPrintWarning = prettyPrintRequested && invocation.interactive ? `${name}: warning: pretty-printing mode ignored in interactive shells\n` : '';
    const preamble = {
      output: initial.warning + invocation.listing + startup.output + debuggerStart.output + inputDump + prettyPrintWarning,
      stderr: initial.warning + startup.stderr + debuggerStart.stderr + prettyPrintWarning,
    };
    const identity = {
      shellName: name, dashDiagnostics: program === 'dash', restricted: invocation.restricted, interactive: invocation.interactive,
      login: program === 'bash' && invocation.login, prettyPrint: prettyPrintRequested && !invocation.interactive,
    };
    if (mode === 'command') {
      return { kind: 'command', text: commandString as string, arg0, positional: operands.slice(1), variables, preamble, identity };
    }
    if (mode === 'script') {
      return { kind: 'script', text: operands[0], arg0, positional: operands.slice(1), variables, preamble, identity };
    }
    return { kind: 'stdin', text: stdin as string, arg0, positional: [...operands], variables, preamble, identity };
  }

  private startDebugger(program: ShellProgram, shellName: string, variables: Record<string, string>): { variables: Record<string, string>; output: string; stderr: string } {
    const started = this.sourceStartupFile(program, DEBUGGER_START_FILE, variables);
    if (started !== null) return started;
    const warning = `${shellName}: ${DEBUGGER_START_FILE}: No such file or directory\n${shellName}: warning: cannot start debugger; debugging mode disabled\n`;
    return { variables, output: warning, stderr: warning };
  }

  private sourceStartupFile(program: ShellProgram, path: string, variables: Record<string, string>, shell: { readonly interactive: boolean; readonly login: boolean; readonly completing?: TypedCompletion } = { interactive: false, login: false }): { variables: Record<string, string>; output: string; stderr: string; exported: readonly string[] | null } | null {
    if (!this.vfs.exists(path)) return null;
    const result = this.runInsideShell(program, `. ${quoteShellWord(path)}`, variables, shell);
    return { variables: result.env ?? variables, output: result.output, stderr: result.stderr ?? '', exported: result.exported ?? null };
  }

  private sudoPrompts = '';

  private static withPreamble(preamble: { readonly output: string; readonly stderr: string }, result: ScriptResult): ScriptResult {
    if (preamble.output === '' && preamble.stderr === '') return result;
    const before: TimedOutput[] = preamble.output === '' ? [] : [{ fd: preamble.output === preamble.stderr ? 2 : 1, text: preamble.output, at: result.chunks?.[0]?.at ?? 0 }];
    return {
      ...result,
      output: preamble.output + result.output,
      stderr: preamble.stderr + (result.stderr ?? ''),
      ...(result.chunks === undefined ? {} : { chunks: [...before, ...result.chunks] }),
    };
  }

  /**
   * Async twin of the synchronous `case 'bash':`/`case 'sh':` dispatch —
   * reached only via {@link dispatchMaybeNetwork} when a `bash`/`sh`
   * invocation is encountered on the async path (top-level, or nested
   * inside another script/wrapper already running async). Without this,
   * a network command (`ssh`, `curl`, …) inside the script file's content
   * would silently resolve to "command not found" while its real network
   * operation kept running detached in the background — see Phase 2 of
   * the SSH wire-fidelity refactor.
   */
  private async runBashOrShAsync(
    cmd: string,
    args: string[],
    stdin?: string,
  ): Promise<{ output: string; exitCode: number; stderr?: string }> {
    // Même raison que dans {@link runDirectScriptAsync} : c'est le
    // préambule de `dispatch()` qui émet l'`execve` de l'interpréteur, et
    // le détour par le jumeau async le sautait.
    this.asAuditedProgram([cmd, ...args], () => undefined);
    const input = this.scriptInput(stdin);
    const launch = this.shellLaunch(cmd, args, stdin);
    if (launch.kind === 'exit') return launch.result;
    if (launch.kind === 'command') {
      return this.runScriptProcessAsync(`${cmd} -c ${launch.text}`, async (identity, bridge) =>
        LinuxCommandExecutor.withPreamble(launch.preamble, await runScriptContentAsync(
          launch.text, launch.arg0, launch.positional, bridge,
          launch.variables, this.buildIOContext(),
          { ...identity, ...launch.identity, daemonMode: this.daemonMode, stdin: input, commandString: true }, this.aliases, this.functions,
        )), launch.memory);
    }
    if (launch.kind === 'script') {
      return this.runScriptProcessAsync(`${cmd} ${[launch.text, ...launch.positional].join(' ')}`, async (identity, bridge) =>
        LinuxCommandExecutor.withPreamble(launch.preamble, await runScriptAsync(this.ctx(), launch.text, launch.positional, bridge, this.aliases, this.functions, 'interpreter', { ...identity, ...launch.identity, stdin: input }, this.buildIOContext(), launch.variables)), launch.memory);
    }
    return this.runScriptProcessAsync(cmd, async (identity, bridge) =>
      LinuxCommandExecutor.withPreamble(launch.preamble, await runScriptContentAsync(
        launch.text, launch.arg0, launch.positional, bridge, launch.variables, this.buildIOContext(),
        { ...identity, ...launch.identity, daemonMode: this.daemonMode, fromStandardInput: true }, this.aliases, this.functions,
      )), launch.memory);
  }

  /**
   * Async twin of the `default:` branch's direct-executable-script handling
   * (`./script.sh`, `/path/to/script.sh`) — reached via
   * {@link dispatchMaybeNetwork} on the async path, for the same reason as
   * {@link runBashOrShAsync}. Returns `null` when `cmd` isn't a script-path
   * form or the file doesn't exist, so the caller can fall through to the
   * normal (synchronous) dispatch.
   */
  /**
   * L'`execve` d'une commande résolue par le PATH, tel que le préambule de
   * `dispatch()` l'émet. Les jumeaux async court-circuitent ce préambule ;
   * ils passent donc par ici pour que `auditctl`, `strace` et
   * `/proc` voient la même exécution, quel que soit le chemin pris.
   */
  noteSudoExec(argv: readonly string[]): void {
    this.logMgr.startUnnamed('sudo');
    this.asAuditedProgram(argv, () => undefined);
  }

  asAuditedProgram<T>(argv: readonly string[], start: () => T): T {
    const program = argv[0].slice(argv[0].lastIndexOf('/') + 1);
    const outer = { head: this.currentCommandHead, argv: this.auditedArgv, reads: this.openedForReading };
    this.currentCommandHead = program;
    this.auditedArgv = argv;
    this.openedForReading = new Set();
    const path = resolveExePath(argv[0]);
    this.publishFsAccess(path, 'x', 'execve');
    this.publishSyscall('execve', path);
    try {
      return start();
    } finally {
      this.currentCommandHead = outer.head;
      this.auditedArgv = outer.argv;
      this.openedForReading = outer.reads;
    }
  }

  private async runDirectScriptMediated(
    program: string, args: string[], stdin: string | undefined, isSudo: boolean,
  ): Promise<{ output: string; exitCode: number; stderr?: string } | null> {
    const path = this.vfs.normalizePath(program, this.cwd);
    if (this.vfs.getType(path) !== 'file' || this.shippedBinaryInvocation([program])[0] !== program) return this.runDirectScriptAsync(program, args, stdin);
    return this.whileEntered(program, isSudo, async () => (await this.runDirectScriptAsync(program, args, stdin)) ?? { output: '', exitCode: 0 });
  }

  private async runDirectScriptAsync(
    cmd: string,
    args: string[],
    stdin?: string,
  ): Promise<{ output: string; exitCode: number; stderr?: string } | null> {
    if (!cmd.startsWith('./') && !cmd.startsWith('/')) return null;
    const absPath = this.vfs.normalizePath(cmd, this.cwd);
    if (!this.vfs.exists(absPath)) return null;
    if (this.shippedBinaryInvocation([cmd])[0] !== cmd) return null;
    // Le préambule de `dispatch()` émet l'`execve` — c'est lui que lit une
    // règle `auditctl -w <script> -p x`. Router ce script vers le jumeau
    // async faisait sauter ce préambule, donc la règle ne voyait plus rien
    // exécuter : l'audit s'arrêtait précisément sur la forme que Phase 2 a
    // détournée. On l'émet ici, à l'identique, une fois qu'on sait qu'on
    // prend la main (un retour `null` retombe sur le chemin synchrone, qui
    // l'émet lui-même — l'émettre avant ferait double).
    const canExec = this.mayExecute(absPath);
    this.publishFsAccessOutcome(absPath, 'x', 'execve', canExec);
    this.publishSyscallOutcome('execve', absPath, canExec, canExec ? 0 : -13);
    if (!canExec) return { output: `${cmd}: Permission denied`, exitCode: 126 };
    const startup = this.directScriptStartup(absPath, cmd);
    const commandLine = [startup.interpreter, absPath, ...args].join(' ');
    return this.runScriptProcessAsync(commandLine, async (identity, bridge) =>
      LinuxCommandExecutor.withPreamble({ output: startup.warning, stderr: startup.warning },
        await runScriptAsync(this.ctx(), cmd, args, bridge, this.aliases, this.functions, 'direct', { ...identity, dashDiagnostics: startup.dash, stdin: this.scriptInput(stdin) }, this.buildIOContext(), startup.variables)), undefined, basenameOf(absPath));
  }

  execvpErrno(program: string, environment: Record<string, string> = this.commandEnvironment()): Errno | null {
    const located = this.executableNamed(program, environment);
    return typeof located === 'string' ? located : null;
  }

  executableNamed(program: string, environment: Record<string, string> = this.commandEnvironment()): { readonly path: string } | Errno {
    if (program.includes('/')) {
      const path = this.vfs.normalizePath(program, this.cwd);
      return this.execveErrno(path) ?? { path };
    }
    const candidates = new CommandResolver(this.shellIntrospection(environment.PATH ?? CONFSTR_CS_PATH))
      .resolveAll(program, { forcePath: true })
      .flatMap(({ kind, path }) => (kind === 'file' && path !== undefined ? [path] : []));
    if (candidates.length === 0) return 'ENOENT';
    const path = candidates.find((candidate) => this.execveErrno(candidate) === null);
    return path === undefined ? 'EACCES' : { path };
  }

  prepareOracleProgram(typed: string, environment: Readonly<Record<string, string>>): OracleProgramLaunch | null {
    const program = typed.slice(typed.lastIndexOf('/') + 1);
    if (this._oracleProvision === null || !isOracleHomeProgram(program)) return null;
    if (program !== typed && this.vfs.normalizePath(typed, this.cwd) !== oracleProgramPath(program)) return null;
    this._oracleProvision();
    const adopted = this.withOracleProfile(environment);
    const failure = this.execvpErrno(typed, adopted);
    if (failure === 'ENOENT') return { kind: 'refused', output: `${typed}: ${typed === program ? 'command not found' : 'No such file or directory'}`, exitCode: 127 };
    if (failure !== null) return { kind: 'refused', output: `${typed}: ${strerror(failure)}`, exitCode: 126 };
    const report = missingHomeReport(program, (name) => adopted[name]);
    if (report !== null) return { kind: 'refused', ...report };
    return { kind: 'ready', program, environment: adopted };
  }

  oracleClientEnvironment(): Readonly<Record<string, string>> {
    const environment = this.commandEnvironment();
    if (this._oracleProvision === null) return { ORACLE_HOME: ORACLE_CONFIG.HOME, ...environment };
    this._oracleProvision();
    return this.withOracleProfile(environment);
  }

  private withOracleProfile(environment: Readonly<Record<string, string>>): Record<string, string> {
    if (environment.ORACLE_HOME !== undefined || !this.pathsOfLoginShells().has(environment.PATH ?? '')) return { ...environment };
    const profile = this.sourceStartupFile('bash', ORACLE_PROFILE_SCRIPT, { ...environment });
    if (profile === null) return { ...environment };
    const adopted = { ...environment };
    for (const name of profile.exported ?? []) {
      const value = profile.variables[name];
      if (value === undefined || (name !== 'PATH' && environment[name] !== undefined)) continue;
      adopted[name] = value;
      if (value !== environment[name] && (name === 'PATH' || !this.env.has(name))) this.env.set(name, value);
    }
    return adopted;
  }

  private pathsOfLoginShells(): ReadonlySet<string> {
    const loginDefs = this.vfs.readFile('/etc/login.defs');
    return new Set([
      CONSOLE_PATH,
      loginDefsEnvironment(loginDefs, 'PATH', 'ENV_PATH', SU_DEFAULT_PATH),
      loginDefsEnvironment(loginDefs, 'PATH', 'ENV_SUPATH', null) ?? SU_DEFAULT_ROOT_PATH,
    ].flatMap((path) => path ?? []));
  }

  private execveErrno(path: string): Errno | null {
    const inode = this.vfs.resolveInode(path);
    if (inode === null) return this.vfs.lookupFailure(path);
    return inode.type === 'directory' || !this.mayExecute(path) ? 'EACCES' : null;
  }

  private envExecFailure(
    program: string, errno: Errno, notes: string,
  ): { output: string; exitCode: number; stderr: string; interleaved: string } {
    const failure = this.wrapperExecFailure('env', program, errno, 'quoted', notes);
    if (errno !== 'ENOENT' || !/\s/.test(program)) return failure;
    const hint = 'env: use -[v]S to pass options in shebang lines\n';
    return { ...failure, stderr: failure.stderr + hint, interleaved: failure.interleaved + hint };
  }

  private wrapperExecFailure(
    wrapper: string, program: string, errno: Errno, form: 'quoted' | 'failed-to-run' | 'failed-to-execute', before = '',
  ): { output: string; exitCode: number; stderr: string; interleaved: string } {
    const what = form === 'quoted' ? quoteLocale(program)
      : form === 'failed-to-execute' ? `failed to execute ${program}` : `failed to run command ${wrapper === 'nohup' ? quoteShell(program) : quoteLocale(program)}`;
    const line = `${before}${wrapper}: ${what}: ${strerror(errno)}\n`;
    return { output: '', exitCode: errno === 'ENOENT' ? 127 : 126, stderr: line, interleaved: line };
  }

  private mayExecute(absPath: string): boolean {
    if (this.mountTable.resolve(absPath)?.options.has('noexec') === true) return false;
    return this.path(absPath).canExecute();
  }

  private unexecutableShippedBinary(command: string): { output: string; exitCode: number } | null {
    const searched = !command.includes('/');
    if (command === '' || (searched && this.isKnownCommand(command))) return null;
    const path = searched ? this.resolveExecutablePath(command, this.commandEnvironment().PATH) : this.vfs.normalizePath(command, this.cwd);
    if (path === null || shippedCommandAt(path, this.vfs.readFile(path)) === null || this.mayExecute(path)) return null;
    return { output: `${searched ? path : command}: Permission denied`, exitCode: 126 };
  }

  private startedFrom: string | null = null;
  private typedProgram: { readonly name: string; readonly word: string } | null = null;

  private noteProgramTyped(name: string, word: string): string | null {
    this.typedProgram = name === word ? null : { name, word };
    return name === word ? null : this.programFileTyped(word);
  }

  private takeWordTyped(command: string): string {
    const typed = this.typedProgram;
    this.typedProgram = null;
    return typed?.name === command ? typed.word : command;
  }


  private programFileTyped(word: string): string {
    return word.includes('/') ? this.vfs.normalizePath(word, this.cwd) : this.resolveExecutablePath(word, this.commandEnvironment().PATH) ?? resolveExePath(word);
  }

  private takeStartedFrom(command: string): string | null {
    const file = this.startedFrom;
    this.startedFrom = null;
    return file === null || canonicalBinPath(file) === canonicalBinPath(resolveExePath(command)) ? null : file;
  }

  private shippedBinaryInvocation(argv: string[]): string[] {
    if (!argv[0].includes('/')) return [...this.linkedProgram(argv[0]) ?? [argv[0]], ...argv.slice(1)];
    const path = this.vfs.normalizePath(argv[0], this.cwd);
    const command = shippedCommandAt(path, this.vfs.readFile(path));
    const interpreter = command === null ? this.programInterpreting(path) : null;
    if (interpreter !== null) return [...interpreter.words, argv[0], ...argv.slice(1)];
    return command === null ? [...this.linkedProgram(argv[0]) ?? [argv[0]], ...argv.slice(1)] : [command, ...optionsImpliedByName(command, basenameOf(path)), ...argv.slice(1)];
  }

  private programInterpreting(path: string): { readonly name: string; readonly words: readonly string[] } | null {
    if (this.vfs.getType(path) !== 'file' || !this.mayExecute(path)) return null;
    const line = parseShebangLine(this.vfs.readFile(path, false) ?? '');
    if (line === null || !line.interpreter.startsWith('/')) return null;
    const program = shippedCommandAt(line.interpreter, this.vfs.readFile(line.interpreter, false));
    if (program === null || SHELL_INTERPRETERS.has(program)) return null;
    if (program === 'env' && (line.argument === null || SHELL_INTERPRETERS.has(line.argument) || shippedCommandAt(resolveExePath(line.argument), this.vfs.readFile(resolveExePath(line.argument), false)) === null)) return null;
    return { name: line.interpreter, words: [program, ...(line.argument === null ? [] : [line.argument])] };
  }

  private linkedProgram(word: string): readonly string[] | null {
    if (word === '') return null;
    const path = word.includes('/') ? this.vfs.normalizePath(word, this.cwd)
      : this.isKnownCommand(word) ? this.fileInPlaceOf(word) : this.resolveExecutablePath(word, this.commandEnvironment().PATH);
    const program = path === null ? null : this.vfs.realpath(path);
    if (path === null || program === null) return null;
    const command = shippedCommandAt(basenameOf(program) === basenameOf(path) || nameOnNftBackend(basenameOf(path)) !== null ? path : program, this.vfs.readFile(program, false));
    const interpreter = command === null && !word.includes('/') ? this.programInterpreting(program) : null;
    if (interpreter !== null) return [...interpreter.words, path];
    if (command === null && !word.includes('/') && this.isKnownCommand(word) && this.holdsScript(path, this.vfs.readFile(path, false) ?? '')) return [path];
    return command === null ? null : [command, ...optionsImpliedByName(command, basenameOf(path))];
  }

  commandBehind(word: string): string {
    return word === '' ? word : this.shippedBinaryInvocation([word])[0];
  }

  private commandNamed(word: string): string {
    return basenameOf(this.commandBehind(word));
  }

  private interpreterTyped(word: string): string | null {
    return word === '' || (!word.includes('/') && this.isKnownCommand(word)) ? null : this.programInterpreting(this.programFileTyped(word))?.name ?? null;
  }

  startsRenamedProgram(word: string): boolean {
    return word !== 'sudo' && this.linkedProgram(word) !== null;
  }

  screenLineBehindLinks(line: string): string {
    const head = /^((?:sudo\s+)?)([^\s;|&<>()$'"`]+)(?=\s|$)/.exec(line);
    const program = head === null ? null : this.linkedProgram(head[2]);
    return head === null || program === null || !SCREEN_PROGRAMS.has(program[0]) ? line : `${head[1]}${program.join(' ')}${line.slice(head[0].length)}`;
  }

  unitEditHost(): UnitEditHost {
    const { uid, gid } = this.ctx();
    const bare = (name: string): string => name.replace(/\.service$/, '');
    const writable = (path: string): string | null => this.openRefusal(path);
    return {
      resolveUnit: (name) => fullUnitName(this.serviceMgr.canonicalName(name)),
      unitFiles: (name) => this.serviceMgr.unitFiles(bare(name)),
      exists: (path) => this.vfs.exists(path),
      read: (path) => this.vfs.readFile(path),
      write: (path, content) => {
        const refused = writable(path);
        if (refused === null) this.vfs.writeFile(path, content, uid, gid, 0o022);
        return refused;
      },
      makeParents: (path) => {
        const names = path.split('/').slice(1, -1);
        const missing = names.map((_, depth) => `/${names.slice(0, depth + 1).join('/')}`).find((directory) => !this.vfs.exists(directory));
        if (missing === undefined) return null;
        const refused = writable(missing);
        if (refused === null) this.vfs.mkdirp(`/${names.join('/')}`, 0o755, uid, gid);
        return refused;
      },
      rename: (from, to) => {
        const refused = writable(to);
        if (refused === null) this.vfs.rename(from, to);
        return refused;
      },
      unlink: (path) => { if (this.vfs.exists(path) && writable(path) === null) this.vfs.deleteFile(path); },
      removeDirectoryIfEmpty: (path) => { this.vfs.rmdir(path); },
      randomHex: (digits) => bytesToHex(crypto.getRandomValues(new Uint8Array(digits / 2))),
      daemonReload: () => { this.serviceMgr.daemonReload(); },
    };
  }

  private runUnitEditor(request: UnitEditRequest): { output: string; exitCode: number; stderr?: string } {
    const refuse = (messages: readonly string[]) => ({ output: '', stderr: messages.join('\n'), exitCode: 1 });
    const editor = unitEditorWords((name) => this.commandEnvironment()[name]);
    if (!this.hasControllingTty() || isFullScreenEditor(editor[0])) return refuse(['Cannot edit units if not on a tty.']);
    const opening = openUnitEdit(request, this.unitEditHost());
    if ('messages' in opening) return refuse(opening.messages);
    const { session } = opening;
    const edited = this.dispatchFromInterpreter([...editor, ...session.files.map(({ temporary }) => temporary)], this._cmdEnv);
    const { messages, exitCode } = closeUnitEdit(session, this.unitEditHost());
    return { output: edited.output, stderr: [edited.stderr ?? '', ...messages].filter((text) => text !== '').join('\n'), exitCode };
  }

  private dispatchFromInterpreter(
    argv: string[],
    env?: Record<string, string>,
    background?: boolean,
    outputPiped?: boolean,
    interpreterStdin?: string,
  ): { output: string; exitCode: number; stderr?: string; backgroundPid?: number; lineOriented?: boolean } {
    const callerLocale = localeCategory(this.commandEnvironment(), 'LC_CTYPE');
    const outerPrompts = this.sudoPrompts;
    this.sudoPrompts = '';
    const outerCapture = this.stdoutCaptured;
    this.stdoutCaptured = outerCapture || outputPiped === true;
    const typedAs = this.imageName ?? argv[0] ?? '';
    const command = this.commandBehind(argv[0] ?? '');
    const named = command === argv[0] ? argv : [command, ...argv.slice(1)];
    let ran: ReturnType<LinuxCommandExecutor['dispatchResolved']>;
    try {
      const dispatch = () => this.readingStandardInputByName(argv, interpreterStdin, () => this.dispatchResolved(argv, env, background, outputPiped, interpreterStdin));
      ran = writesOnlyItsOwnFiles(basenameOf(command)) ? this.vfs.underFileSizeCeiling(this.fileSizeCeiling(), dispatch) : dispatch();
    } finally {
      this.stdoutCaptured = outerCapture;
      this.imageName = undefined;
    }
    const result = afterPrompts(this.sudoPrompts, command === typedAs ? ran : underTypedName(ran, command, this.interpreterTyped(typedAs) ?? typedAs));
    this.sudoPrompts = outerPrompts;
    this.noticeChildrenAfter(argv);
    useLocaleQuotes(callerLocale);
    const innerLineOriented = (result as { lineOriented?: boolean }).lineOriented === true;
    return { ...result, lineOriented: innerLineOriented || writesLines(named) || reportsOwnFailure(named, result.exitCode) };
  }

  private readingStandardInputByName<T>(argv: readonly string[], stdin: string | undefined, run: () => T): T {
    if (stdin === undefined || !argv.some((word) => STANDARD_INPUT_NAMES.has(word))) return run();
    const close = this.vfs.openDescriptor(0, stdin, this.ctx().uid, this.ctx().gid);
    try {
      return run();
    } finally {
      close?.();
    }
  }

  private dispatchResolved(
    argv: string[],
    env?: Record<string, string>,
    background?: boolean,
    outputPiped?: boolean,
    interpreterStdin?: string,
    startedFrom: string | null = null,
  ): { output: string; exitCode: number; backgroundPid?: number; stderr?: string } {
    this._cmdEnv = env;
    if (env && env['PWD'] && env['PWD'] !== this.cwd && this.vfs.resolveInode(env['PWD'])) {
      this.cwd = env['PWD'];
      this.cwdSetByDispatch = env['PWD'];
    }
    if (argv.length === 0) return { output: '', exitCode: 0 };
    const oracle = background ? null : this.prepareOracleProgram(argv[0], this.commandEnvironment());
    if (oracle?.kind === 'refused') return { output: oracle.output, exitCode: oracle.exitCode, ...(oracle.stderr === undefined ? {} : { stderr: oracle.stderr }) };
    if (oracle !== null) {
      argv = [oracle.program, ...argv.slice(1)];
      env = oracle.environment;
      this._cmdEnv = env;
    }
    const unexecutable = this.unexecutableShippedBinary(argv[0]);
    if (unexecutable !== null) return unexecutable;
    const setuidOwner = this.setuidOwnerOf(argv[0]);
    const typed = argv;
    argv = this.shippedBinaryInvocation(argv);
    this.shellTypedAs = this.nameOfNextImage() ?? (argv[0] === typed[0] ? undefined : typed[0]);
    if (argv[0] !== typed[0]) startedFrom = this.noteProgramTyped(argv[0], typed[0]);
    this.startedFrom = startedFrom;
    if (setuidOwner !== null && !background) {
      const shell = SETUID_DROPPING_SHELLS.has(argv[0]);
      const options = argv.slice(1).filter((word, index, words) => words.slice(0, index + 1).every((w) => /^-[A-Za-z]+$/.test(w)));
      const privileged = options.some((word) => word.includes('p'));
      if (!shell || privileged) {
        const interactive = shell && argv.slice(1).every((word) => /^-[A-Za-z]+$/.test(word)) && !options.some((word) => word.includes('c'));
        if (interactive) {
          this.enterSetuidShell(setuidOwner);
          return { output: '', exitCode: 0 };
        }
        const resolved = argv;
        return this.runSetuid(setuidOwner, () => this.dispatchResolved(resolved, env, background, outputPiped, interpreterStdin, startedFrom));
      }
    }
    if (background) {
      const fed = interpreterStdin !== undefined && interpreterStdin !== '' && typed[typed.length - 1] === interpreterStdin;
      const redirections = this.takeBackgroundRedirections();
      const spawned = this.spawnBackgroundJob(`${(fed ? typed.slice(0, -1) : typed).map(quoteShellWord).join(' ')}${redirections}`, false, fed ? interpreterStdin : undefined, env ?? this.environmentOfCommand());
      if (!spawned) return { output: '', exitCode: 0 };
      return { output: '', exitCode: 0, backgroundPid: spawned.pid };
    }

    const cmd = argv[0];
    const args = argv.slice(1);

    // Can this command run at all? A shipped binary the user has deleted
    // makes the shell fail to exec it (127), and a command whose data file
    // is gone refuses to work (1) — both with the real tool's own wording
    // (docs/PRD-Pannes.md §F7.7). Only binaries the image really ships are
    // judged, so this can never fire for a name that was never on disk.
    const missing = startedFrom === null ? checkCommandDependencies(this.vfs, cmd, 'bash') : null;
    if (missing) return { output: missing.message, exitCode: missing.exitCode };

    const jobBuiltin = this.runJobBuiltin(cmd, args);
    if (jobBuiltin !== null) return jobBuiltin;

    // Handle sudo prefix
    let cmdArgs = [...argv];
    let isSudo = false;
    let savedUser: { user: string; uid: number; gid: number; cwd: string } | null = null;
    let sudoParentUmask: number | null = null;
    let closeSudo: () => void = () => undefined;
    let sudoSessionUmask = SESSION_UMASK;
    if (cmdArgs[0] === 'sudo') {
      isSudo = true;
      if (this.sudoLosesPrivileges()) return { output: '', stderr: SUDO_NO_NEW_PRIVILEGES, exitCode: 1 };
      const typed = cmdArgs.slice(1);
      const stdinWord = interpreterStdin !== undefined && typed.length > 0 && typed[typed.length - 1] === interpreterStdin
        ? typed.pop() : undefined;
      const parsed = parseSudoCommandLine(typed, this.terminalColumns());
      if (parsed.ok === false) return { output: '', stderr: parsed.diagnostic, exitCode: 1 };
      this.noteSudoExec(cmdArgs);
      const invocation = this.runByPolicy(parsed.invocation);
      const answered = this.sudoWithoutCommand(invocation, invocation.settings.stdinPassword ? stdinWord ?? interpreterStdin ?? null : null);
      if (answered !== null) return answered;
      const callerEnvironment = this.environmentOfCommand();
      if (callerEnvironment.PWD !== undefined) this.syncCwdFromScript(callerEnvironment.PWD);
      if (!invocation.flags.has('login-shell')) this._cmdEnv = this.environmentUnderSudo(invocation, callerEnvironment);
      cmdArgs = [...invocation.command, ...(stdinWord === undefined ? [] : [stdinWord])];
      if (invocation.flags.has('shell')) return this.runSudoShell(invocation, cmdArgs);
      const readsStdinPassword = invocation.settings.stdinPassword;
      const runasUser = invocation.settings.runasUser ?? 'root';
      const lastArg = cmdArgs[cmdArgs.length - 1];
      const passwordInput = readsStdinPassword && lastArg !== undefined && (stdinWord !== undefined || lastArg.includes('\n'))
        ? cmdArgs.pop()! : readsStdinPassword && interpreterStdin === '' ? '' : null;
      const trailing = cmdArgs[cmdArgs.length - 1];
      const carriesStdin = cmdArgs.length > 1 && trailing !== undefined
        && (trailing === interpreterStdin || trailing.includes('\n'));
      const audited = carriesStdin ? cmdArgs.slice(0, -1) : cmdArgs;
      const admission = this.admitSudo(audited[0], audited.slice(1), runasUser, passwordInput, { asksNobody: invocation.flags.has('non-interactive'), prompt: invocation.settings.prompt });
      if (admission.refusal !== null) return admission.refusal;
      this.addPamEnvironment(admission.environment());
      this.sudoPrompts += admission.prompts;
      if (admission.input !== '' && readsStandardInput(audited[0], audited.slice(1))) {
        interpreterStdin = admission.input;
        cmdArgs.push(admission.input);
      }
      const takeLimitsBack = this.lendShellLimits(admission.sessionLimits);
      closeSudo = () => {
        admission.close();
        takeLimitsBack();
      };
      sudoSessionUmask = admission.sessionUmask;
      savedUser = { user: this.userMgr.currentUser, uid: this.userMgr.currentUid, gid: this.userMgr.currentGid, cwd: this.cwd };
      const targetUserEntry = this.userMgr.getUser(runasUser)!;
      this.userMgr.currentUser = targetUserEntry.username;
      this.userMgr.currentUid = targetUserEntry.uid;
      this.userMgr.currentGid = targetUserEntry.gid;
      sudoParentUmask = this.umask;
      this.umask = sudoSessionUmask;
    }

    if (cmdArgs.length === 0) {
      if (savedUser) { this.userMgr.currentUser = savedUser.user; this.userMgr.currentUid = savedUser.uid; this.userMgr.currentGid = savedUser.gid; }
      if (sudoParentUmask !== null) this.umask = sudoParentUmask;
      closeSudo();
      return { output: '', exitCode: 0 };
    }

    if (isSudo && this.sudoCommandMissing(cmdArgs[0])) {
      if (savedUser) { this.userMgr.currentUser = savedUser.user; this.userMgr.currentUid = savedUser.uid; this.userMgr.currentGid = savedUser.gid; }
      if (sudoParentUmask !== null) this.umask = sudoParentUmask;
      closeSudo();
      return { output: '', stderr: sudoCommandNotFound(cmdArgs[0]), exitCode: 1 };
    }

    const actualCmd = isSudo ? cmdArgs[0] : cmd;
    const actualArgs = isSudo ? cmdArgs.slice(1) : args;

    // Detect pipe input: the interpreter appends stdin content as last arg
    let stdin: string | undefined;
    // …but it also tells us, now, what that content actually was. When the
    // caller passed it through, no detection is needed: the last word *is*
    // stdin, even if it holds no newline (`printf abc | cmd`) — a case the
    // heuristic below reads as a filename.
    if (interpreterStdin !== undefined
        && actualArgs.length > 0
        && actualArgs[actualArgs.length - 1] === interpreterStdin) {
      stdin = interpreterStdin;
      actualArgs.pop();
    } else if (interpreterStdin === '') {
      stdin = '';
    }

    const framesBefore = this.suStack.length;
    let result: { output: string; exitCode: number };
    try {
      result = this.dispatch(actualCmd, actualArgs, stdin, isSudo, outputPiped);
    } catch (e) {
      if (e instanceof DaemonParkSignal || e instanceof ExitSignal) { closeSudo(); throw e; }
      result = { output: `${actualCmd}: error`, exitCode: 1 };
    }
    const suLeftSessionOpen = this.leavesShellOpen(actualCmd, framesBefore);
    if (savedUser) {
      this.returnToCaller(savedUser, framesBefore, closeSudo);
      if (!suLeftSessionOpen && sudoParentUmask !== null) this.umask = sudoParentUmask;
    } else closeSudo();

    return result;
  }

  private sudoWithoutCommand(invocation: SudoInvocation, standardInput: string | null): { output: string; exitCode: number; stderr?: string } | null {
    const columns = this.terminalColumns();
    const usage = { output: '', stderr: sudoUsage(columns), exitCode: 1 };
    if (invocation.mode === 'help') return { output: sudoHelp(columns).replace(/\n$/, ''), exitCode: 0 };
    if (invocation.mode === 'invalidate' || invocation.mode === 'kill') {
      this.forgetSudoTickets(invocation.mode);
      return { output: '', exitCode: 0 };
    }
    if (invocation.mode === 'version' || invocation.mode === 'edit') return usage;
    if (!this.sudoCarries(invocation)) return usage;
    if (invocation.mode === 'list') return this.listSudoPrivileges(invocation, standardInput);
    if (invocation.mode === 'check') return this.checkSudoCommand(invocation, standardInput);
    if (invocation.mode === 'validate') return this.validateSudo(invocation, standardInput);
    return invocation.flags.has('implied-shell') ? usage : null;
  }

  private sudoCarries(invocation: SudoInvocation): boolean {
    const settings = invocation.settings;
    const unset = [settings.closeFrom, settings.chdir, settings.chroot, settings.timeout, settings.role, settings.type,
      settings.remoteHost, settings.runasGroup].every((value) => value === null);
    return unset && !settings.askpass && !settings.bell
      && !invocation.flags.has('background') && !invocation.flags.has('preserve-groups');
  }

  private admitSudoPseudoCommand(
    pseudo: 'list' | 'validate', invocation: SudoInvocation, standardInput: string | null, otherUser: string | null = null,
  ): { readonly refusal: { output: string; exitCode: number; stderr?: string } | null; readonly prompts: string } {
    const said = { prompts: this.sudoComplaints(), input: standardInput ?? '' };
    const refuse = (stderr: string): { refusal: { output: string; exitCode: number; stderr: string }; prompts: string } =>
      ({ refusal: { output: '', stderr: `${said.prompts}${stderr === '' ? '' : `${stderr}\n`}`, exitCode: 1 }, prompts: '' });
    const words = invocation.command.length === 0 ? [pseudo] : [this.sudoCommandPath(invocation.command[0]), ...invocation.command.slice(1)];
    const command = words.join(' ');
    const auth = this.authorizeSudo(pseudo, [], otherUser ?? invocation.settings.runasUser ?? 'root');
    const user = auth.invokingUser;
    if (auth.reason === 'unknown-target-user') return refuse(`sudo: unknown user ${auth.runasUser}`);
    if (auth.reason === 'sudoers-missing') return refuse('');
    if (this.sudoLacksRequiredTerminal()) return refuse(SUDO_NEEDS_TTY);
    const isRoot = this.userMgr.currentUid === 0;
    const engine = this.sudoPolicy().engine;
    const actor = this.sudoActor(user);
    const challenge = this.sudoChallenge(user, invocation.settings.runasUser ?? 'root', pseudo === 'list' ? null : [pseudo], invocation.settings.prompt);
    const other = otherUser !== null && otherUser !== user;
    const permitted = isRoot || (engine?.hasAnyAccess(actor) === true && (!other || engine.mayList(actor, { path: words[0], args: words.slice(1) })));
    const waived = this.sudoPseudoCommandWaived(pseudo, user);
    const answered = this.sudoPam.isAuthenticated(challenge.account);
    if (!waived && !answered && !this.sudoRemembers(user)) {
      const asksNobody = invocation.flags.has('non-interactive');
      if (standardInput === null && this.sudoCannotAsk(asksNobody)) {
        this.writeSudoAuditLine('password-required', auth, command, words);
        return refuse(asksNobody ? SUDO_NEEDS_PASSWORD : `${SUDO_NEEDS_TERMINAL}\n${SUDO_NEEDS_PASSWORD}`);
      }
      if (standardInput !== null) {
        const entry = this.sudoIdentify(said, user, challenge, undefined);
        if (entry.ok === false) return this.sudoIdentityRefusal(entry, auth, command, words, refuse);
        entry.abandon();
      }
    }
    const proved = answered || standardInput !== null;
    if (answered) this.sudoPam.abandonAuthentication();
    if (!permitted) {
      this.writeSudoAuditLine('command-not-allowed', auth, command, words);
      return refuse(other
        ? `Sorry, user ${user} is not allowed to execute '${command}' as ${otherUser} on ${auth.hostname}.`
        : `Sorry, user ${user} may not run sudo on ${auth.hostname}.`);
    }
    if (!waived && proved) this.grantSudoTicket(user);
    return { refusal: null, prompts: said.prompts };
  }

  private listSudoPrivileges(invocation: SudoInvocation, standardInput: string | null): { output: string; exitCode: number; stderr?: string } {
    const user = invocation.settings.listUser ?? this.userMgr.currentUser;
    if (!this.userMgr.getUser(user)) return { output: '', stderr: `sudo: unknown user ${user}\n`, exitCode: 1 };
    const admission = this.admitSudoPseudoCommand('list', invocation, standardInput, invocation.settings.listUser);
    if (admission.refusal !== null) return admission.refusal;
    const hostname = kernelHostname(this.vfs);
    const actor = this.sudoActor(user);
    const engine = this.sudoPolicy().engine;
    if (engine === null || !engine.hasAnyAccess(actor)) {
      return afterPrompts(admission.prompts, { output: `User ${user} is not allowed to run sudo on ${hostname}.\n`, exitCode: 0 });
    }
    const defaults = engine.listedDefaults(actor);
    const bound = engine.listedBoundDefaults();
    const defaultsBlock = [
      ...(defaults.length === 0 ? [] : [`Matching Defaults entries for ${user} on ${hostname}:`, ...sudoLbufLines(`    ${defaults.join(', ')}`, 4), '']),
      ...(bound.length === 0 ? [] : [`Runas and Command-specific defaults for ${user}:`, ...bound.flatMap((line) => sudoLbufLines(line, 4)), '']),
    ];
    return afterPrompts(admission.prompts, {
      output: [
        ...defaultsBlock,
        `User ${user} may run the following commands on ${hostname}:`,
        ...(invocation.flags.has('long-list')
          ? engine.listedEntries(actor) : engine.listedPrivileges(actor)).flatMap((line) => (line === '' ? [line] : sudoLbufLines(line, 8))),
      ].join('\n') + '\n',
      exitCode: 0,
    });
  }

  private checkSudoCommand(invocation: SudoInvocation, standardInput: string | null): { output: string; exitCode: number; stderr?: string } {
    const listed = invocation.settings.listUser ?? this.userMgr.currentUser;
    if (!this.userMgr.getUser(listed)) return { output: '', stderr: `sudo: unknown user ${listed}\n`, exitCode: 1 };
    const admission = this.admitSudoPseudoCommand('list', invocation, standardInput, invocation.settings.listUser);
    if (admission.refusal !== null) return admission.refusal;
    const [name, ...args] = invocation.command;
    const runAs = invocation.settings.runasUser ?? 'root';
    if (this.sudoCommandMissing(name)) return afterPrompts(admission.prompts, { output: '', stderr: `sudo: ${name}: command not found\n`, exitCode: 1 });
    const auth = this.authorizeSudo(name, args, runAs, listed);
    if (auth.reason === 'unknown-target-user') return { output: '', stderr: `sudo: unknown user ${runAs}\n`, exitCode: 1 };
    return afterPrompts(admission.prompts, auth.allowed ? { output: `${this.sudoLoggedCommand(name, args)}\n`, exitCode: 0 } : { output: '', exitCode: 1 });
  }

  private sudoCommandMissing(name: string): boolean {
    return typeof this.executableNamed(name, { ...this.commandEnvironment(), PATH: this.sudoDefaults().securePath ?? SUDO_SECURE_PATH }) === 'string';
  }

  private validateSudo(invocation: SudoInvocation, standardInput: string | null): { output: string; exitCode: number; stderr?: string } {
    const admission = this.admitSudoPseudoCommand('validate', invocation, standardInput);
    return admission.refusal ?? afterPrompts(admission.prompts, { output: '', exitCode: 0 });
  }

  private runSudoShell(invocation: SudoInvocation, typedWords: readonly string[]): { output: string; exitCode: number; stderr?: string } {
    const words = [...typedWords];
    if (invocation.flags.has('login-shell') && words.some(isOracleHomeProgram)) this._oracleProvision?.();
    const last = words[words.length - 1];
    const piped = last !== undefined && last.includes('\n') ? words.pop() : undefined;
    const passwordInput = invocation.settings.stdinPassword ? piped ?? null : null;
    const runAs = invocation.settings.runasUser ?? 'root';
    const loginShell = invocation.flags.has('login-shell');
    const environment = this.environmentUnderSudo({ ...invocation, command: words }, this.environmentOfCommand());
    const [shell, ...auditedArgs] = this.sudoAuditedCommand({ ...invocation, command: words });
    const admission = this.admitSudo(shell, auditedArgs, runAs, passwordInput, {
      service: loginShell ? SUDO_LOGIN_SERVICE : undefined, asksNobody: invocation.flags.has('non-interactive'), prompt: invocation.settings.prompt,
    });
    if (admission.refusal !== null) return admission.refusal;
    this.sudoPrompts += admission.prompts;
    const commandStdin = passwordInput === null ? piped : admission.input || undefined;
    if (!this.vfs.exists(shell)) {
      admission.close();
      return { output: '', stderr: sudoCommandNotFound(shell), exitCode: 1 };
    }
    const target = this.userMgr.getUser(runAs)!;
    const startup = this.enterUserShell(target, {
      ...(loginShell ? {} : { environment, argumentZero: shell }), loginShell, shell, interactive: words.length === 0, pamEnvironment: admission.environment(),
      umask: admission.sessionUmask, limits: admission.sessionLimits, close: admission.close,
    });
    if (words.length === 0) return { output: startup.replace(/\n+$/, ''), exitCode: 0 };
    let ran: RanShell;
    try {
      const command = sudoShellCommand(words);
      ran = commandStdin === undefined ? this.executeCommandString(command) : this.executeChild(command, commandStdin);
    } finally {
      this.popSuFrame();
    }
    return shellOutcome(startup, ran);
  }

  handleMount(args: string[]): { output: string; exitCode: number } {
    const refused = mountUsageRefusal('mount', args);
    if (refused) return refused;
    if (args.length === 0 || (args.length === 1 && args[0] === '-l')) {
      return { output: this.mountTable.toMountOutput(), exitCode: 0 };
    }

    const options: string[] = [];
    const positionals: string[] = [];
    let fstype: string | undefined;
    let bind = false;
    let readOnly = false;
    let mountAll = false;
    // `--fake` (also spelled `-f`): do everything except the actual mount
    // syscall — validates fstab/target without mutating mount state.
    // Real-world use: `mount --fake -a` before a reboot to catch a broken
    // /etc/fstab without touching the live mount table.
    let fake = false;

    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '-o' || a === '--options') {
        const v = args[++i] ?? '';
        for (const o of v.split(',')) if (o.trim()) options.push(o.trim());
      } else if (a === '-t' || a === '--types') {
        fstype = args[++i];
      } else if (a === '--bind' || a === '-B') {
        bind = true;
      } else if (a === '--rbind' || a === '-R') {
        bind = true;
      } else if (a === '-r' || a === '--read-only') {
        readOnly = true;
      } else if (a === '-w' || a === '--rw') {
        options.push('rw');
      } else if (a === '-a' || a === '--all') {
        mountAll = true;
      } else if (a === '--fake' || a === '-f') {
        fake = true;
      } else if (a === '-l' || a === '-v' || a === '--make-private' || a === '-n') {
        continue;
      } else if (a.startsWith('-')) {
        continue;
      } else {
        positionals.push(a);
      }
    }

    if (readOnly) options.push('ro');
    const isLoop = options.includes('loop');

    if (mountAll) {
      const errors: string[] = [];
      let worst = 0;
      for (const entry of this.fstabEntries(errors)) {
        if (entry.options.includes('noauto') || this.mountTable.find(entry.target)) continue;
        const outcome = this.mountFstabEntry(entry, fake);
        if (outcome.exitCode !== 0) { errors.push(outcome.output); worst = outcome.exitCode; }
      }
      return { output: errors.join('\n'), exitCode: errors.length > 0 ? (worst || 32) : 0 };
    }

    if (positionals.length === 0) {
      if (fstype) return { output: this.mountTable.toMountOutput(fstype), exitCode: 0 };
      return { output: this.mountTable.toMountOutput(), exitCode: 0 };
    }

    if (bind) {
      if (positionals.length < 2) {
        return { output: 'mount: missing mount point', exitCode: 1 };
      }
      const source = this.vfs.normalizePath(positionals[0], this.cwd);
      const target = this.vfs.normalizePath(positionals[1], this.cwd);
      const refusal = this.mountPointRefusal(positionals[1], this.vfs.getType(source) !== 'file') ?? this.mountSourceRefusal(positionals[0], positionals[1]);
      if (refusal !== null) return { output: refusal, exitCode: 32 };
      const entry = this.mountTable.bind(source, target, options);
      this.publishMountEvent('linux.mount.mounted', entry);
      return { output: '', exitCode: 0 };
    }

    if (options.includes('remount')) {
      const target = this.vfs.normalizePath(positionals[positionals.length - 1], this.cwd);
      const entry = this.mountTable.remount(target, options);
      if (entry === null) return { output: `mount: ${target}: mount point not mounted or bad option.`, exitCode: 32 };
      if (entry.fstype === 'tmpfs') this.vfs.resizeFilesystem(entry.target, tmpfsCapacityKb(entry, this.vfs) * 1024);
      this.publishMountEvent('linux.mount.mounted', entry);
      return { output: '', exitCode: 0 };
    }

    if (positionals.length < 2) {
      const wanted = positionals[0];
      const entry = this.fstabEntries([]).find((candidate) => candidate.target === wanted || candidate.source === wanted
        || candidate.target === this.vfs.normalizePath(wanted, this.cwd));
      if (!entry) return { output: `mount: ${positionals[0]}: can't find in /etc/fstab.`, exitCode: 1 };
      return this.mountFstabEntry(entry, fake);
    }
    // `10.0.0.2:/export` is not a local path: normalising it would mangle
    // the host part and lose the server the mount depends on.
    const rawSource = positionals[0];
    const tag = /^(UUID|LABEL|PARTUUID|PARTLABEL)="?(.*?)"?$/.exec(rawSource);
    const tagged = tag === null ? null : deviceCarryingTag(this.hardware.storage, tag[1], tag[2]);
    if (tag !== null && tagged === null) return { output: `mount: ${positionals[1]}: can't find ${rawSource}.`, exitCode: 1 };
    if (fstype === undefined && tag === null && !this.vfs.path(rawSource, this.cwd).exists()) {
      fstype = rawSource.includes(':') ? 'nfs' : rawSource.startsWith('//') ? 'cifs' : undefined;
    }
    const isNetworkSource = /^nfs/.test(fstype ?? '') || fstype === 'cifs' || rawSource.startsWith('//');
    const names = isNetworkSource || (fstype !== undefined && !rawSource.includes('/'));
    const source = tagged ?? (names ? rawSource : this.vfs.normalizePath(rawSource, this.cwd));
    const target = this.vfs.normalizePath(positionals[1], this.cwd);
    if (isLoop) {
      if (this.vfs.getType(source) !== 'file') return { output: `mount: ${positionals[1]}: failed to setup loop device for ${rawSource}.`, exitCode: 32 };
    }
    const throughNfs = isNetworkSource && /^nfs/.test(fstype ?? '');
    if (throughNfs) {
      const refusal = this.nfsMountPointRefusal(positionals[1]);
      if (refusal !== null) return { output: refusal, exitCode: 1 };
    }
    const refusal = this.mountPointRefusal(positionals[1]) ?? (isNetworkSource || !source.startsWith('/') || this.isStorageDevice(source) ? null : this.mountSourceRefusal(rawSource, positionals[1]));
    if (refusal !== null) return { output: refusal, exitCode: 32 };
    if (fake) return { output: '', exitCode: 0 }; // validated only — no mount syscall, no state change
    if (throughNfs) {
      const failure = this.attachNfsExport(source, target, options);
      if (failure) return { output: failure, exitCode: 32 };
    }
    const entry = this.mountTable.stack(new MountEntry({
      source: isLoop ? this.firstFreeLoopDevice() : source,
      target,
      fstype: fstype ?? 'ext4',
      options: withKernelAtimeDefault(options),
    }));
    if (entry.fstype === 'tmpfs') this.vfs.mountFilesystem(target, tmpfsRootOf(entry.options), tmpfsCapacityKb(entry, this.vfs) * 1024);
    this.publishMountEvent('linux.mount.mounted', entry);
    return { output: '', exitCode: 0 };
  }

  private exposeDisks(): void {
    const diskGid = this.userMgr.getGroup('disk')?.gid ?? 0;
    for (const name of this.hardware.storage.flatMap((disk) => [disk.name, ...disk.partitions.map((partition) => partition.name)])) {
      const number = blockDeviceNumber(name);
      if (number !== null) this.vfs.createDevice(`/dev/${name}`, 'blockdev', number.major, number.minor, 0o660, 0, diskGid);
    }
  }

  private giveConsolesToTheirGroup(): void {
    const group = this.userMgr.resolveGid('tty');
    for (let console = 0; console <= LAST_CONSOLE; console++) {
      this.vfs.chown(`/dev/tty${console}`, 0, group);
      this.vfs.chmod(`/dev/tty${console}`, 0o620);
    }
  }

  private isStorageDevice(path: string): boolean {
    return this.hardware.storage.some((disk) => disk.devicePath === path || disk.partitions.some((partition) => `/dev/${partition.name}` === path));
  }

  private shownMountPoint(typed: string): string {
    const path = this.vfs.path(typed, this.cwd);
    return path.exists() ? path.realpath()?.value ?? typed : typed;
  }

  private mountPointRefusal(typed: string, wantsDirectory = true): string | null {
    const target = this.vfs.path(typed, this.cwd);
    const refused = (reason: string): string => `mount: ${this.shownMountPoint(typed)}: ${reason}.`;
    if (target.exists()) return wantsDirectory && !target.isDirectory() ? refused('mount point is not a directory') : null;
    const errno = target.absenceErrno();
    if (errno === 'ENOTDIR') return refused('mount point is not a directory');
    if (errno !== 'ENOENT') return refused(`mount(2) system call failed: ${strerror(errno)}`);
    return refused(!target.lexists() ? 'mount point does not exist' : 'mount point is a symbolic link to nowhere');
  }

  private mountSourceRefusal(typed: string, mountPoint: string): string | null {
    const source = this.vfs.path(typed, this.cwd);
    if (source.exists()) return null;
    const errno = source.absenceErrno();
    const missing = `special device ${typed} does not exist`;
    const reason = errno === 'ENOENT' ? missing : errno === 'ENOTDIR' ? `${missing} (a path prefix is not a directory)` : `mount(2) system call failed: ${strerror(errno)}`;
    return `mount: ${this.shownMountPoint(mountPoint)}: ${reason}.`;
  }

  private nfsMountPointRefusal(typed: string): string | null {
    const target = this.vfs.normalizePath(typed, this.cwd);
    const type = this.vfs.getType(target);
    if (type === 'directory') return null;
    const errno = type === null ? this.vfs.path(target).absenceErrno() : 'ENOTDIR';
    if (errno === 'ENOTDIR') return `mount.nfs: mount point ${typed} is not a directory`;
    return errno === 'ENOENT' ? `mount.nfs: mount point ${typed} does not exist` : `mount.nfs: ${strerror(errno)}`;
  }

  private firstFreeLoopDevice(): string {
    const attached = new Set(this.mountTable.list().map((entry) => entry.source));
    let index = 0;
    while (attached.has(`/dev/loop${index}`)) index++;
    return `/dev/loop${index}`;
  }

  private fstabEntries(errors: string[]): Array<{ source: string; target: string; fstype: string; options: string[] }> {
    const entries: Array<{ source: string; target: string; fstype: string; options: string[] }> = [];
    for (const raw of (this.vfs.readFile('/etc/fstab') ?? '').split('\n')) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const parts = line.split(/\s+/);
      if (parts.length < 3) { errors.push(`mount: error: bad line in /etc/fstab: "${line}"`); continue; }
      const options = (parts[3] ?? 'defaults').split(',').filter((option) => option !== '' && option !== 'defaults');
      entries.push({ source: parts[0], target: parts[1], fstype: parts[2], options });
    }
    return entries;
  }

  mountFstabFileSystems(): void {
    for (const entry of this.fstabEntries([])) {
      if (!(mountIsNetwork(entry.fstype, entry.options) || entry.fstype === 'tmpfs') || entry.options.includes('noauto') || this.mountTable.find(entry.target)) continue;
      const unit = unitNameFromPath(entry.target, '.mount');
      this.logMgr.logSystemd(unit, `Mounting ${entry.target}...`);
      if (!this.vfs.exists(entry.target)) this.vfs.mkdirp(entry.target, 0o755, 0, 0);
      const outcome = this.mountFstabEntry(entry, false);
      if (outcome.exitCode === 0) {
        this.logMgr.logSystemd(unit, `Mounted ${entry.target}.`);
        continue;
      }
      this.logMgr.logSystemd(unit, `${unit}: Mount process exited, code=exited, status=${outcome.exitCode}/n/a`, 'notice');
      this.logMgr.logSystemd(unit, `${unit}: Failed with result 'exit-code'.`, 'warning');
      this.logMgr.logSystemd(unit, `Failed to mount ${entry.target}.`, 'err');
    }
  }

  private mountFstabEntry(entry: { source: string; target: string; fstype: string; options: string[] }, fake: boolean): { output: string; exitCode: number } {
    const args = ['-t', entry.fstype, ...(entry.options.length > 0 ? ['-o', entry.options.join(',')] : []), ...(fake ? ['--fake'] : []), entry.source, entry.target];
    return this.handleMount(args);
  }

  private nfsClient(): NfsClient | null {
    const stack = (this.localDevice as { getTcpStack?: () => TcpStack } | null)?.getTcpStack?.();
    if (!stack) return null;
    const machineName = (this.localDevice as { getHostname?: () => string } | null)
      ?.getHostname?.() ?? 'localhost';
    return new NfsClient(new TcpRpcTransport(stack), { machineName, uid: 0, gid: 0, gids: [] });
  }

  private attachNfsExport(source: string, target: string, options: string[]): string | null {
    const mounts = this.nfsMounts;
    if (!mounts) return `mount.nfs: ${source} is not a supported filesystem on this host`;
    const split = source.indexOf(':');
    const host = source.slice(0, split);
    const exportPath = source.slice(split + 1);
    const resolved = this.resolveMountServer(host);
    if (!resolved) {
      return `mount.nfs: Failed to resolve server ${host}: ${this.lookupFailure(host)}`;
    }
    const client = this.nfsClient();
    if (!client) return `mount.nfs: ${source} is not a supported filesystem on this host`;
    const mountdPort = client.queryPort(resolved, MOUNT_PROGRAM, MOUNT_V3) || MOUNTD_PORT;
    const outcome = client.mount(resolved, exportPath, mountdPort);
    if (!(outcome instanceof Uint8Array)) {
      return outcome === MountStatus.MNT3ERR_ACCES
        ? `mount.nfs: access denied by server while mounting ${source}`
        : `mount.nfs: mounting ${source} failed, reason given by server: `
          + `${MOUNT_STATUS_REASON[outcome] ?? 'Remote I/O error'}`;
    }
    mounts.attach({
      mountPoint: target,
      server: resolved,
      exportPath,
      rootHandle: outcome,
      readOnly: options.includes('ro'),
      options,
    });
    return null;
  }

  private detachNfsExport(target: string): void {
    const binding = this.nfsMounts?.detach(target);
    const client = binding ? this.nfsClient() : null;
    if (!binding || !client) return;
    client.unmount(binding.server, binding.exportPath, client.queryPort(binding.server, MOUNT_PROGRAM, MOUNT_V3) || MOUNTD_PORT);
  }

  private resolveMountServer(host: string): IPAddress | null {
    if (IPAddress.isValid(host)) return new IPAddress(host);
    return IPAddress.tryParse(this.resolvedHost(host) ?? '');
  }

  handleExportfs(args: string[]): { output: string; exitCode: number } {
    const service = this.nfsService;
    if (!service) return { output: 'exportfs: command not found', exitCode: 127 };
    const flags = args.filter((a) => a.startsWith('-')).join('');
    const targets = args.filter((a) => !a.startsWith('-'));
    if (flags.includes('u')) {
      if (targets.length === 0) {
        service.unexportAll();
        return { output: '', exitCode: 0 };
      }
      const path = targets[0].includes(':') ? targets[0].split(':')[1] : targets[0];
      if (!service.unexport(path)) {
        return { output: `exportfs: Could not find '${targets[0]}' to unexport.`, exitCode: 1 };
      }
      return { output: '', exitCode: 0 };
    }
    if (flags.includes('a') || flags.includes('r')) {
      service.reloadExports();
      return { output: flags.includes('v') ? renderExportList(service.publishedExports(), true) : '', exitCode: 0 };
    }
    if (flags.includes('s')) {
      return { output: renderExportsSource(service.publishedExports()), exitCode: 0 };
    }
    return { output: renderExportList(service.publishedExports(), flags.includes('v')), exitCode: 0 };
  }

  handleShowmount(args: string[]): { output: string; exitCode: number } {
    const flags = args.filter((a) => a.startsWith('-')).join('');
    const host = args.find((a) => !a.startsWith('-')) ?? 'localhost';
    const client = this.nfsClient();
    const server = this.resolveMountServer(host);
    if (!client || !server) {
      return { output: `clnt_create: RPC: Unknown host`, exitCode: 1 };
    }
    const mountdPort = client.queryPort(server, MOUNT_PROGRAM, MOUNT_V3);
    if (mountdPort === 0) {
      return {
        output: `clnt_create: RPC: Program not registered`,
        exitCode: 1,
      };
    }
    if (flags.includes('e')) {
      const exported = client.listExports(server, mountdPort);
      return {
        output: renderShowmountExports(host, exported.map((node) => ({
          path: node.directory,
          clients: node.groups.map((pattern) => ({
            pattern,
            readOnly: true, rootSquash: true, allSquash: false,
            anonUid: 65534, anonGid: 65534, secure: true, sync: true, subtreeCheck: false,
          })),
        }))),
        exitCode: 0,
      };
    }
    const mounts = client.listMounts(server, mountdPort);
    if (flags.includes('a')) return { output: renderShowmountMounts(host, mounts), exitCode: 0 };
    if (flags.includes('d')) return { output: renderShowmountDirectories(host, mounts), exitCode: 0 };
    return { output: renderShowmountHosts(host, mounts), exitCode: 0 };
  }

  handleUmount(args: string[]): { output: string; exitCode: number } {
    const refused = mountUsageRefusal('umount', args);
    if (refused) return refused;
    const positionals = args.filter((a) => !a.startsWith('-'));
    if (positionals.length === 0) return umountBadUsage();
    const lazy = args.includes('-l') || args.includes('--lazy');
    const lines: string[] = [];
    let status = 0;
    let restricted = this.userMgr.currentUid !== 0;
    for (const raw of positionals) {
      const target = this.vfs.normalizePath(raw, this.cwd);
      if (restricted) {
        const refusal = this.restrictedUnmountRefusal(raw);
        lines.push(refusal.line);
        if (refusal.stops) return { output: lines.join('\n'), exitCode: 1 };
        status += refusal.staysRestricted ? UMOUNT_USAGE : UMOUNT_FAILED;
        restricted = refusal.staysRestricted;
        continue;
      }
      if (!lazy && (this.cwd === target || this.cwd.startsWith(target + '/'))) {
        lines.push(`umount: ${raw}: target is busy.`);
        status += UMOUNT_FAILED;
        continue;
      }
      const entry = this.mountTable.find(target) ?? this.mountTable.find(raw);
      if (!entry) {
        lines.push(`umount: ${raw}: ${this.unmountFailure(target)}`);
        status += UMOUNT_FAILED;
        continue;
      }
      if (!this.mountTable.umount(entry.target)) {
        lines.push(`umount: ${raw}: not mounted.`);
        status += UMOUNT_FAILED;
        continue;
      }
      if (entry.fstype === 'tmpfs') this.vfs.unmountFilesystem(entry.target);
      this.detachNfsExport(entry.target);
      this.processMgr.wakeAllBlockedOn(entry.target);
      this.publishMountEvent('linux.mount.unmounted', entry);
    }
    return { output: lines.join('\n'), exitCode: Math.min(status, 255) };
  }

  private restrictedUnmountRefusal(raw: string): { readonly line: string; readonly stops: boolean; readonly staysRestricted: boolean } {
    const files = this.fileAccess();
    const named = files.normalizePath(raw, this.cwd);
    const target = files.exists(named) ? files.realpath(named) : null;
    if (target === null) return { line: `umount: ${raw}: ${files.absenceOf(named)}`, stops: true, staysRestricted: true };
    const mounted = (this.mountTable.find(target) ?? this.mountTable.find(raw)) !== undefined;
    return { line: `umount: ${target}: ${mounted ? 'must be superuser to unmount.' : 'not mounted.'}`, stops: false, staysRestricted: !mounted };
  }

  private unmountFailure(target: string): string {
    if (this.vfs.exists(target)) return 'not mounted.';
    const errno = this.vfs.lookupFailure(target);
    return errno === 'ENOENT' ? 'no mount point specified.' : `umount(2) system call failed: ${strerror(errno)}.`;
  }

  private handleFindmnt(args: string[]): { output: string; exitCode: number } {
    const toRow = (e: MountEntry): MountRow => ({ target: e.target, source: e.source, fstype: e.fstype, options: e.optionString() });
    const host: FindmntHost = {
      mounts: () => this.mountTable.list().map(toRow),
      fstab: () => (this.vfs.readFile('/etc/fstab') ?? '').split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '' && !line.startsWith('#'))
        .map((line) => line.split(/\s+/))
        .filter((parts) => parts.length >= 3)
        .map(([source, target, fstype, options]) => ({ source, target, fstype, options: options ?? 'defaults' })),
      normalize: (path) => this.vfs.normalizePath(path, this.cwd),
      resolve: (path) => {
        const target = this.vfs.normalizePath(path, this.cwd);
        const found = this.mountTable.find(target) ?? this.mountTable.resolve(target);
        return found ? toRow(found) : undefined;
      },
      versionBanner: 'findmnt from util-linux 2.37.2',
    };
    return runFindmnt(args, host);
  }

  private publishMountEvent(
    topic: 'linux.mount.mounted' | 'linux.mount.unmounted',
    entry: MountEntry,
  ): void {
    if (!this.bus || !this.attachedDeviceId) return;
    this.bus.publish({
      topic,
      payload: {
        deviceId: this.attachedDeviceId,
        source: entry.source,
        target: entry.target,
        fstype: entry.fstype,
        options: entry.optionString(),
        bind: entry.isBind,
      },
    });
  }

  private gawkHost(name: string, stdin: string | undefined): GawkHost {
    const { currentUid: uid, currentGid: gid } = this.userMgr;
    const ppid = this.currentBashPid();
    return gawkHost({
      name, standardInput: stdin ?? '', environment: this.commandEnvironment(), vfs: this.vfs, cwd: this.cwd, zone: this.localZone(), umask: this.umask,
      process: {
        pid: this.processMgr.latestPid + 1, ppid, pgrp: ppid, uid: this.userMgr.realIdentity?.uid ?? uid, euid: uid, gid: this.userMgr.realIdentity?.gid ?? gid, egid: gid,
        groups: this.userMgr.processGroups().map((group) => group.gid),
      },
      nowMs: () => this.wallNow(),
      readRefusal: (path) => this.readRefusal(path, uid, gid),
      writeRefusal: (path, append) => this.openRefusal(path, append),
      run: (argv, input) => {
        const ran = this.runInnerCommandSync(argv, input ?? undefined);
        return { stdout: ran.output, stderr: ran.stderr ?? '', status: ran.exitCode };
      },
    });
  }

  private openRefusal(named: string, append = false): string | null {
    const path = this.vfs.path(named, '/', this.currentPathActor());
    const absPath = path.value;
    if (this.vfs.protectedSymlinkRefuses(absPath, this.currentPathActor().uid)) return this.refuseOpen(absPath, 'Permission denied');
    const unreachable = path.creationRefusal();
    if (unreachable !== null) return this.refuseOpen(absPath, unreachable);
    const existing = this.vfs.resolveInode(absPath);
    if (existing && existing.type === 'directory') return 'Is a directory';
    if (this.vfs.isReadOnly(absPath)) return strerror('EROFS');
    if (existing) {
      if (this.vfs.mayOpenForWrite(absPath, { append: true, truncate: false }) !== null) return this.refuseOpen(absPath, 'Operation not permitted');
      if (!this.checkPermission(existing, 'w')) return this.refuseOpen(absPath, 'Permission denied');
      if (this.vfs.deniedByProtectedCreate(absPath, existing, this.currentPathActor().uid)) return this.refuseOpen(absPath, 'Permission denied');
      if (this.vfs.mayOpenForWrite(absPath, { append, truncate: !append }) !== null) return this.refuseOpen(absPath, 'Operation not permitted');
      return this.vfs.mediator?.opens(absPath, append ? 'a' : 'w') === false ? this.refuseOpen(absPath, 'Permission denied') : null;
    }
    if (this.vfs.isVirtualTree(absPath)) return this.refuseOpen(absPath, 'No such file or directory');
    const parent = path.parent().inode()!;
    if (this.vfs.mayCreate(absPath) !== null) return this.refuseOpen(absPath, 'Operation not permitted');
    if (!this.checkPermission(parent, 'w') || this.vfs.mediator?.creates(absPath, 'mknod') === false) return this.refuseOpen(absPath, 'Permission denied');
    return null;
  }

  writeRefusal(absPath: string, append = false): string | null {
    return this.openRefusal(absPath, append);
  }

  private absenceReason(absPath: string): string {
    return this.vfs.path(absPath, '/', this.currentPathActor()).absence();
  }

  private openForReadingRefusal(absPath: string): string | null {
    const path = this.vfs.path(absPath, '/', this.currentPathActor());
    const refusal = path.traversalRefusal() ?? (!path.exists() ? path.absence() : path.canRead() ? null : strerror('EACCES'));
    return refusal === null ? null : this.refuseOpen(absPath, refusal, 'r');
  }

  private openedByShell<T>(open: () => T): T {
    const { currentCommandHead, auditedArgv } = this;
    this.currentCommandHead = null;
    this.auditedArgv = null;
    try {
      return open();
    } finally {
      this.currentCommandHead = currentCommandHead;
      this.auditedArgv = auditedArgv;
    }
  }

  private refuseOpen(absPath: string, reason: string, access: 'r' | 'w' = 'w'): string {
    this.publishFsAccessOutcome(absPath, access, 'openat', false);
    return reason;
  }

  private readonly lateStdout = new Map<number, {
    file?: { path: string; uid: number; gid: number; umask: number };
    pending: TimedOutput[];
  }>();

  private appendLateStdout(file: { path: string; uid: number; gid: number; umask: number }, text: string): void {
    this.vfs.writeFile(file.path, text, file.uid, file.gid, file.umask, true, undefined, false);
  }

  private readonly lateStderr = new Map<number, {
    file?: { path: string; uid: number; gid: number; umask: number };
    pending: TimedOutput[];
  }>();

  private openBackgroundStdout(path: string, append: boolean): string | null {
    try {
      this.ioContext().writeFile(path, '', append);
      return null;
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      return error.message;
    }
  }

  private bindBackgroundStderr(pid: number, path: string, append: boolean): void {
    const file = { path, uid: this.ctx().uid, gid: this.ctx().gid, umask: this.umask };
    if (!append) this.vfs.writeFile(file.path, '', file.uid, file.gid, file.umask, false, undefined, false);
    this.processMgr.redirectStandardStream(pid, 2, path, append ? 'a' : 'w');
    const sink = this.lateStderr.get(pid) ?? { pending: [] };
    sink.file = file;
    this.lateStderr.set(pid, sink);
    for (const { text } of sink.pending.splice(0)) this.appendLateStdout(file, text);
  }

  private readonly backgroundRunning = new Map<number, () => void>();
  private readonly unsettledJobs = new Map<number, Promise<unknown>>();

  private jobsAwaitedBy(argv: readonly string[]): Promise<unknown>[] {
    if (argv[0] !== 'wait' || this.unsettledJobs.size === 0) return [];
    const specs = argv.slice(1).filter((word) => !word.startsWith('-'));
    const pids = specs.length === 0 ? [...this.unsettledJobs.keys()]
      : specs.map((spec) => (spec.startsWith('%') ? this.jobTable.resolve(spec)?.pid ?? -1 : Number(spec)));
    return pids.flatMap((pid) => this.unsettledJobs.get(pid) ?? []);
  }

  announceBackgroundRunning(pid: number): void {
    this.backgroundRunning.get(pid)?.();
    this.backgroundRunning.delete(pid);
  }

  isBackgroundJob(pid: number): boolean {
    return this.jobTable.findByPid(pid) !== undefined;
  }

  emitLateStderr(pid: number, text: string): void {
    if (text === '') return;
    if (!this.processMgr.get(pid) && !this.isBackgroundJob(pid)) {
      this.lateStderr.delete(pid);
      return;
    }
    const sink = this.lateStderr.get(pid) ?? { pending: [] };
    this.lateStderr.set(pid, sink);
    if (sink.file) this.appendLateStdout(sink.file, text);
    else sink.pending.push({ fd: 2, text, at: this.currentTime() });
  }

  emitLateStdout(pid: number, text: string): void {
    if (text === '') return;
    if (!this.processMgr.get(pid) && !this.isBackgroundJob(pid)) {
      this.lateStdout.delete(pid);
      return;
    }
    const sink = this.lateStdout.get(pid) ?? { pending: [] };
    this.lateStdout.set(pid, sink);
    if (sink.file) this.appendLateStdout(sink.file, text);
    else sink.pending.push({ fd: 1, text, at: this.currentTime() });
  }

  private backgroundOutput(): BackgroundOutput {
    this.showLateOutput();
    return this.jobTable.output;
  }

  private showLateOutput(): void {
    for (const sinks of [this.lateStdout, this.lateStderr]) {
      for (const [pid, sink] of sinks) this.jobTable.output.add(pid, sink.pending.splice(0), this.jobTable.findByPid(pid)?.completesAt ?? this.currentTime());
    }
  }

  private ioContext(): import('@/bash/interpreter/BashInterpreter').IOContext {
    return this.buildIOContext();
  }

  /** Build an IOContext for the bash interpreter. */
  private buildIOContext(): import('@/bash/interpreter/BashInterpreter').IOContext {
    return {
      writeFile: (path: string, content: string, append: boolean) => {
        const absPath = this.vfs.normalizePath(path, this.cwd);
        const existing = this.vfs.resolveInode(absPath);
        const refusal = this.openedByShell(() => this.openRefusal(absPath, append));
        if (refusal !== null) throw new Error(`bash: ${path}: ${refusal}`);
        const room = this.vfs.hasRoomFor(absPath, content, append);
        const written = this.vfs.underFileSizeCeiling(this.fileSizeCeiling(), () => this.openedByShell(() => this.vfs.writeFile(
          absPath, content, this.ctx().uid, this.ctx().gid, this.umask, append,
          undefined, false, this.currentPathActor().gids ?? [])));
        const childPid = this.takeFileSizeExcess();
        if (childPid !== null) throw new RedirectWriteError(strerror('EFBIG'), { name: 'XFSZ', childPid });
        if (!written && existing?.writer !== undefined) throw new RedirectWriteError('Invalid argument');
        if (!written && !room) throw new RedirectWriteError(strerror('ENOSPC'));
        this.auditRules.onAccessIndirect(absPath, 'w', 'openat', this.openedByShell(() => this.snapshotActor()));
      },
      openPipe: (fd: number, content: string) => this.vfs.openDescriptor(fd, content, this.ctx().uid, this.ctx().gid),
      readFile: (path: string) => this.readForUser(path),
      tellTestFacts: (facts) => { this.testFacts = facts; },
      openRefusal: (path, access) => {
        const absPath = this.vfs.normalizePath(path, this.cwd);
        const shell = this.currentBashPid();
        if (!this.processMgr.canOpenDescriptor(shell, this.descriptorSourcesFor(shell))) return strerror('EMFILE');
        return this.openedByShell(() => {
          if (access === 'read') return this.openForReadingRefusal(absPath);
          const unreadable = access === 'update' && this.vfs.exists(absPath) ? this.openForReadingRefusal(absPath) : null;
          return unreadable ?? this.openRefusal(this.vfs.path(path, this.cwd).named, access !== 'write');
        });
      },
      resolvePath: (path: string, cwd?: string) => {
        return this.vfs.normalizePath(path, cwd ?? this.cwd);
      },
      physicalPath: (path: string) => this.vfs.realpath(this.vfs.normalizePath(path, this.cwd)),
      getUmask: () => this.umask,
      setUmask: (mask: number) => { this.umask = mask; },
      shellLimits: this.shellLimitsPort(),
      takeFileSizeExcess: () => this.takeFileSizeExcess(),
      forkLimits: () => this.forkShellLimits(),
      bindBackgroundStderr: (pid: number, path: string, append: boolean) => {
        this.bindBackgroundStderr(pid, this.vfs.normalizePath(path, this.cwd), append);
      },
      backgroundAnnouncement: (pid: number) => {
        const job = this.jobTable.findByPid(pid);
        return job === undefined ? null : `[${job.id}] ${pid}`;
      },
      endedJobNotices: () => this.endedJobNotices(),
      forkJobs: () => {
        const known = new Set(this.jobTable.list().map((job) => job.id));
        return () => {
          for (const job of this.jobTable.list()) if (!known.has(job.id)) this.jobTable.retire(job.id);
        };
      },
      labelBackgroundJob: (pid: number, command: string) => {
        const job = this.jobTable.findByPid(pid);
        if (job !== undefined) job.command = `${command} &`;
      },
      ignoresStdin: (argv: readonly string[]) => this.leavesStandardInput(argv),
      inputNeeds: (argv: readonly string[]) => inputNeedsOf(argv),
      network: this.shellNetwork ?? undefined,
      shellJobs: () => this.shellJobs(),
      tracksJobs: (operands) => (operands.length === 0 ? this.jobTable.list().some((job) => job.isRunning())
        : operands.every((operand) => (operand.startsWith('%') ? this.jobTable.resolve(operand) !== null : this.isBackgroundJob(Number(operand))))),
      backgroundJobs: () => this.jobTable.list().map(({ pid, completesAt }) => ({ pid, completesAt })),
      completionNames: (source, word) => this.completionNames(source, word),
      presentShell: (shell) => { this.presentedShell = shell; },
      settleJobs: (discard) => {
        const now = this.currentTime();
        this.completeJobsEndedBy((_job, completesAt) => completesAt < now - CLOCK_TICK_MS);
        const ended = discard ? this.jobTable.list().filter((job) => !job.isRunning() && !job.isStopped()) : [];
        for (const job of ended) this.jobTable.remove(job.id);
        return ended.map(({ pid, exitCode }) => ({ pid, status: exitCode ?? 0 }));
      },
      reservePid: () => this.processMgr.reservePid(),
      jobAwaited: (pid) => {
        const job = this.jobTable.findByPid(pid);
        if (job !== undefined) this.jobTable.remove(job.id);
      },
      jobProcess: (specification) => {
        const job = this.jobTable.search(specification);
        return job === null ? null : typeof job === 'string' ? job : job.pid;
      },
      promptFacts: () => this.promptFacts(),
      historyHost: (variable) => this.historyHost(variable),
      redirectNextBackgroundJob: (outputs: BackgroundOutputs) => { this.nextBackgroundOutputs = outputs; },
      nameNextImage: (argumentZero: string) => { this.imageName = argumentZero; },
      executablePath: (name: string, searchPath: string) => this.resolveExecutablePath(name, searchPath),
      beginBackgroundSubshell: (label: string) => this.beginBackgroundSubshell(label),
      beginBackgroundPipeline: () => { this.waitScopes.push(0); },
      endBackgroundPipeline: () => { this.waitScopes.pop(); },
      endBackgroundSubshell: (pid, outcome) => this.endBackgroundSubshell(pid, outcome),
      elapsedClock: () => this.currentTime(),
      awaitBackground: (pid: number) => {
        this.followJobProcesses();
        const job = this.jobTable.findByPid(pid);
        if (job?.completesAt === undefined) return undefined;
        if (job.state === 'Killed') return job.exitCode;
        if (this.waitIsInterrupted(job.completesAt)) return 'interrupted';
        this.spendSeconds(Math.max(0, job.completesAt - this.currentTime()) / 1000);
        if (this.promptFollows() && job.isRunning()) this.completeBackgroundJob(job);
        return undefined;
      },
      shellSignals: this.shellSignals,
      backgroundOutput: {
        before: (writers) => this.backgroundOutput().takeUntil(this.currentTime() - CLOCK_TICK_MS, writers),
        upToNow: (writers) => this.backgroundOutput().takeUntil(this.currentTime(), writers),
        allOf: (writers) => this.backgroundOutput().takeOf(writers),
        orphan: (writers) => this.backgroundOutput().orphan(writers),
      },
      holdShellDescriptor: (fd: number, path: string, mode: 'r' | 'w' | 'rw' | 'a') => {
        const pid = this.currentBashPid();
        this.processMgr.holdDescriptor(pid, fd, path, mode);
        this.refreshProcDescriptors(pid);
      },
      releaseShellDescriptor: (fd: number) => {
        const pid = this.currentBashPid();
        this.processMgr.releaseDescriptor(pid, fd);
        this.refreshProcDescriptors(pid);
      },
      holdBackgroundStdin: (pid: number, path: string) => {
        this.processMgr.redirectStandardStream(pid, 0, this.vfs.normalizePath(path, this.cwd), 'r');
      },
      bindBackgroundStdout: (pid: number, path: string) => {
        this.processMgr.redirectStandardStream(pid, 1, path, 'w');
        const sink = this.lateStdout.get(pid) ?? { pending: [] };
        sink.file = { path, uid: this.ctx().uid, gid: this.ctx().gid, umask: this.umask };
        this.lateStdout.set(pid, sink);
        const pending = sink.pending.splice(0);
        for (const { text } of pending) this.appendLateStdout(sink.file, text);
      },
      stat: (path: string) => {
        const absPath = this.vfs.normalizePath(path, this.cwd);
        const inode = this.fileAccess().resolveInode(absPath);
        if (!inode) return null;
        if (inode.type !== 'directory') return { type: 'file' as const, executable: this.mayExecute(absPath), regular: inode.type === 'file' && inode.writer === undefined };
        return { type: 'directory' as const, searchable: this.vfs.path(absPath, '/', this.currentPathActor()).canExecute() };
      },
      absenceOf: (path: string) => this.absenceReason(this.vfs.normalizePath(path, this.cwd)),
      globExpand: (pattern: string, cwd: string, options) => this.fileAccess().globExpand(pattern, cwd, options),
      homeFor: (user: string) => {
        const u = this.userMgr.getUser(user);
        return u ? u.home : null;
      },
      wallClock: () => ({
        nowMs: () => this.simulatedDate().getTime(),
        format: (pattern: string, epochMs: number, zone?: string) => formatLocalTime(pattern, epochMs, this.zoneCalled(zone)),
      }),
    };
  }

  private runShellStartupFiles(program: ShellProgram, invocation: ShellInvocation, inherited: Record<string, string>, dump: StringDump | null): { variables: Record<string, string>; output: string; stderr: string; exported: readonly string[] | null } {
    let variables = invocation.interactive && !inherited.PS1 ? seedWithShellOnly({ ...inherited, PS1: DEFAULT_PRIMARY_PROMPT }, shellOnlyNames(inherited)) : inherited;
    let output = '';
    let stderr = '';
    let exported: readonly string[] | null = null;
    const home = variables.HOME ?? (this.userMgr.currentUid === 0 ? '/root' : `/home/${this.userMgr.currentUser}`);
    const source = (file: string): boolean => {
      const named = file.startsWith('~/') ? `${home}${file.slice(1)}` : file;
      const path = this.vfs.normalizePath(named, this.cwd);
      if (dump !== null) {
        const content = this.fileAccess().readFile(path);
        if (content === null) return false;
        output += dumpTranslatableStrings(content, named, dump);
        return true;
      }
      const result = this.sourceStartupFile(program, path, variables, { interactive: invocation.interactive, login: program === 'bash' && invocation.login });
      if (result === null && program === 'bash' && this.vfs.path(path).absenceErrno() !== 'ENOENT') {
        const refusal = `bash: ${named}: ${this.vfs.absenceOf(path)}\n`;
        output += refusal;
        stderr += refusal;
      }
      if (result === null) return false;
      variables = result.variables;
      exported = result.exported;
      output += result.output;
      stderr += result.stderr;
      return true;
    };
    const posix = isPosixInvocation(invocation);
    const privileged = invocation.setOptions.some(([name, on]) => name === 'privileged' && on);
    if (program === 'dash') {
      if (invocation.login) {
        source('/etc/profile');
        source('~/.profile');
      }
      if (invocation.interactive && !privileged && variables.ENV) source(variables.ENV);
      return { variables, output, stderr, exported };
    }
    if (invocation.login && !posix && !invocation.noProfile) {
      source('/etc/profile');
      if (!source('~/.bash_profile') && !source('~/.bash_login')) source('~/.profile');
    }
    if (!invocation.interactive) {
      if (!posix && !privileged && variables.BASH_ENV) source(variables.BASH_ENV);
      return { variables, output, stderr, exported };
    }
    if (posix) {
      if (!privileged && variables.ENV) source(variables.ENV);
    } else if (!invocation.login && !invocation.noRc) {
      source('/etc/bash.bashrc');
      source(invocation.rcFile ?? '~/.bashrc');
    }
    return { variables, output, stderr, exported };
  }

  commandEnvironment(): Readonly<Record<string, string>> {
    return { ...(this._cmdEnv ?? this.buildEnvVars(false)) };
  }

  private shellStartup(program: ShellProgram, name: string, login: boolean): ShellStartup {
    const account = this.userMgr.getUser(this.userMgr.currentUser);
    const cwd = this.vfs.resolveInode(this.cwd);
    const { '!': _ownBackground, ...inherited } = this.commandEnvironment();
    return shellStartupVariables(program, inherited, {
      name,
      cwd: this.cwd,
      hostname: kernelHostname(this.vfs),
      uid: this.userMgr.currentUid,
      euid: this.userMgr.currentUid,
      passwdShell: account?.shell ?? '/bin/sh',
      passwdHome: this.homeDirectoryOf(this.userMgr.currentUser),
      login,
      namesCwd: (path) => cwd !== null && cwd !== undefined && this.vfs.resolveInode(path) === cwd,
    });
  }

  private directScriptStartup(absPath: string, name: string): ShellStartup & { readonly interpreter: string; readonly dash: boolean } {
    const line = parseShebangLine(this.vfs.readFile(absPath) ?? '');
    const interpreter = line?.interpreter ?? '/bin/bash';
    const dash = /\/(sh|dash)$/.test(interpreter);
    return { ...this.shellStartup(dash ? 'dash' : 'bash', name, false), interpreter, dash };
  }

  private liveShellOptions(live: Readonly<Record<string, string>>): readonly string[] {
    return (parentShellOptions(live) ?? live.SHELLOPTS ?? this.env.get('SHELLOPTS') ?? INTERACTIVE_SHELLOPTS).split(':');
  }

  private monitorMode(live: Readonly<Record<string, string>> = {}): boolean {
    return this.liveShellOptions(live).includes('monitor');
  }

  environmentOfCommand(): Readonly<Record<string, string>> {
    return this.commandEnvironment();
  }

  /** Build initial environment variables for the bash interpreter. */
  private buildEnvVars(forShell = true): Record<string, string> {
    const user = this.userMgr.currentUser;
    const home = this.userMgr.currentUid === 0 ? '/root' : `/home/${user}`;
    const hostname = kernelHostname(this.vfs);
    const vars: Record<string, string> = {
      HOME: home,
      PWD: this.cwd,
      USER: user,
      LOGNAME: user,
      UID: String(this.userMgr.currentUid),
      EUID: String(this.userMgr.currentUid),
      SHELL: '/bin/bash',
      PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
      // Standard interactive-session variables a real login shell exports.
      HOSTNAME: hostname,
      TERM: 'xterm-256color',
      MAIL: `/var/mail/${user}`,
      SHLVL: '1',
    };
    for (const [k, v] of this.env) {
      vars[k] = v;
    }
    if (!forShell) {
      for (const name of this.shellOnlyVariables) delete vars[name];
      return vars;
    }
    vars.SHELLOPTS ??= INTERACTIVE_SHELLOPTS;
    vars.COLUMNS ??= String(this.terminalColumns());
    vars.LINES ??= String(this.windowSize.rows > 0 ? this.windowSize.rows : DEFAULT_WINDOW_SIZE.rows);
    return seedWithShellOnly(vars, this.shellOnlyVariables);
  }

  private seedSetuidBinaries(): void {
    // Every shipped binary is laid down first, so that a path missing later
    // can only mean the user deleted it — that is what makes `rm /bin/ls`
    // answerable at all (docs/PRD-Pannes.md §F7.7). Without this step a
    // presence check would fire for paths the image never provisioned.
    const absent = new Set(binariesAbsentFromImage());
    for (const [name, declared] of Object.entries(STANDARD_BIN_PATHS)) {
      if (absent.has(name)) continue;
      const path = canonicalBinPath(declared);
      if (!this.vfs.exists(path)) this.vfs.shipProgram(path);
    }
    for (const name of SETUID_ROOT_PROGRAMS) {
      if (absent.has(name)) continue;
      const path = resolveExePath(name);
      if (!this.vfs.exists(path)) {
        this.vfs.shipProgram(path);
      }
      this.vfs.chown(path, 0, 0);
      this.vfs.chmod(path, 0o4755);
    }
    for (const [name, group] of SETGID_BINARIES) {
      const path = resolveExePath(name);
      const gid = baseGroupGid(group);
      if (gid === null) continue;
      if (!this.vfs.exists(path)) this.vfs.shipProgram(path);
      this.vfs.chown(path, 0, gid);
      this.vfs.chmod(path, 0o2755);
    }
    for (const [path, text] of FILE_CAPABILITY_BINARIES) {
      const state = capabilitiesFromText(text);
      const encoded = state === null ? 'EINVAL' : stateToFileCapabilities(state);
      if (encoded === 'EINVAL') continue;
      if (!this.vfs.exists(path)) this.vfs.shipProgram(path);
      this.vfs.chmod(path, 0o755);
      this.vfs.setFileCapabilities(path, encoded);
    }
  }

  private auditSender(): AuditSender {
    return { pid: this.shellPid ?? 1, uid: this.userMgr.currentUid, ...this.auditIdentity() };
  }

  private startedDuringSleep: Promise<unknown> | null = null;
  private foregroundSleeps = false;

  private besideTheForeground<T>(task: () => Promise<T>): Promise<T> {
    if (!this.foregroundSleeps) return this.inProgramQueue(task);
    const turn = (this.startedDuringSleep ?? Promise.resolve()).then(task);
    this.startedDuringSleep = turn.catch(() => undefined);
    return turn;
  }

  private async sleepWhileDaemonsWork(seconds: number): Promise<void> {
    this.sessionHoldSeconds += seconds;
    this.foregroundSleeps = true;
    try {
      for (const _minute of this.minutesOf(seconds * 1000)) {
        while (this.startedDuringSleep !== null) {
          const started = this.startedDuringSleep;
          await started;
          if (this.startedDuringSleep === started) this.startedDuringSleep = null;
        }
      }
    } finally {
      this.foregroundSleeps = false;
    }
  }

  daemonsAwaitReplies(): boolean {
    const files = [...['/etc/cron.d', CRONTABS_DIRECTORY, AT_JOB_DIRECTORY]
      .flatMap((directory) => (this.vfs.listDirectory(directory) ?? []).map(({ name }) => `${directory}/${name}`)), '/etc/crontab'];
    return files.some((path) => this.awaitsNetwork(this.vfs.readFile(path) ?? '')) || this.serviceMgr.programsOfArmedTimers().some((text) => this.awaitsNetwork(text));
  }

  private sleepsInForeground(command: string, background: boolean | undefined): boolean {
    return command === 'sleep' && background !== true && this.waitScopes.length === 0 && !this.foregroundSleeps;
  }

  private async sleepPatiently(args: readonly string[]): Promise<{ output: string; exitCode: number }> {
    const { output, exitCode, seconds } = runSleep(args);
    if (exitCode === 0) {
      if (seconds >= FOREVER_MS / 1000) throw new InterruptSignal(128 + SIGNAL_NUMBERS.SIGINT);
      await this.sleepWhileDaemonsWork(seconds);
    }
    return { output, exitCode };
  }

  waitSeconds(seconds: number): void {
    this.sessionHoldSeconds += seconds;
    this.spendSeconds(seconds);
  }

  recordUserMessage(type: string, message: string, program: string): void {
    const terminal = this.terminalName() ?? '?';
    this.auditLog.record(type, userMessageFields(
      { ...this.auditSender(), pid: this.currentBashPid() },
      `${message} exe="${resolveExePath(program)}" hostname=? addr=? terminal=${terminal} res=failed`,
    ));
  }

  private auditIdentity(): { auid: number; ses: number } {
    const pid = this.currentBashPid();
    const { loginuid, sessionid } = this.auditAttrs(pid);
    if (loginuid !== AUDIT_UNSET) return { auid: loginuid, ses: sessionid };
    if (this.processMgr.get(pid)?.tty === '?') return { auid: AUDIT_UNSET, ses: AUDIT_UNSET };
    return { auid: this.suStack.length > 0 ? this.suStack[0].uid : this.userMgr.currentUid, ses: 1 };
  }

  controllingTerminal(): string {
    return this.processMgr.get(this.currentBashPid())?.tty ?? this.defaultTty.name;
  }

  terminalName(attached = this.hasControllingTty()): string | null {
    if (!attached) return null;
    const pid = this.currentBashPid();
    const session = this.sessionOwning(pid);
    return session !== undefined && session.transport === 'ssh' ? session.tty : this.controllingTerminal();
  }

  private terminalPath(): string | undefined {
    const name = this.terminalName();
    return name === null ? undefined : `/dev/${name}`;
  }

  private programPath(name: string): string {
    const daemon = `/usr/sbin/${name}`;
    return this.vfs.exists(daemon) ? daemon : canonicalBinPath(resolveExePath(name));
  }

  private auditSessionOf(pid: number): number {
    const { sessionid } = this.auditAttrs(pid);
    return sessionid !== AUDIT_UNSET ? sessionid : this.sessionTable?.upcomingAuditId ?? AUDIT_UNSET;
  }

  private recordPamEvent(event: PamAuditEvent, origin: PamAuditOrigin): void {
    const { type, message } = pamAuditRecord(event, {
      exe: this.programPath(origin.program), ownTty: origin.daemon ? null : this.terminalName(), ownHostname: kernelHostname(this.vfs),
      resolve: (host) => this.resolveHostAddresses(host)[0] ?? null,
    });
    const identity = !origin.daemon ? this.auditIdentity()
      : origin.loginUid === null ? { auid: AUDIT_UNSET, ses: AUDIT_UNSET }
        : { auid: origin.loginUid, ses: this.auditSessionOf(origin.pid) };
    const asRoot = origin.daemon || (origin.program === 'sudo' && /^(setcred|open_session|close_session)$/.test(event.choice));
    this.auditLog.record(type, acctMessageFields(
      { pid: origin.pid === 0 ? this.currentBashPid() : origin.pid, uid: asRoot ? 0 : this.userMgr.currentUid, ...identity }, message,
    ));
  }

  recordAuditLogin(pid: number, message: Pick<AcctMessage, 'name' | 'id' | 'tty' | 'success' | 'hostname' | 'addr'>): void {
    const { loginuid, sessionid } = message.success ? this.auditAttrs(pid) : { loginuid: AUDIT_UNSET, sessionid: AUDIT_UNSET };
    this.auditLog.record('USER_LOGIN', acctMessageFields(
      { pid, uid: 0, auid: loginuid, ses: sessionid }, { ...message, op: 'login', exe: this.programPath('sshd') },
    ));
  }

  private snapshotActor(): import('./audit/LinuxAuditRules').AuditActorContext {
    const cur = this.userMgr.currentUid;
    const realUid = this.userMgr.realIdentity?.uid ?? cur;
    const gid = this.userMgr.currentGid;
    const head = this.currentCommandHead;
    const comm = head ?? 'bash';
    const exe = canonicalBinPath(head ? resolveExePath(head) : '/bin/bash');
    // Effective uid: 0 when already privileged (sudo/su to root), or when the
    // running binary carries the setuid bit and is owned by root, exactly as
    // the kernel raises euid on execve of an suid file (read from the VFS).
    const exeInode = head ? this.vfs.resolveInode(exe) : null;
    const suidRoot = !!exeInode && (exeInode.permissions & 0o4000) !== 0 && exeInode.uid === 0
      && !this.keepsPrivileges(exe);
    const euid = cur === 0 ? 0 : (suidRoot ? 0 : cur);
    return {
      pid: this.currentBashPid() || 1,
      ppid: this.processMgr.get(this.currentBashPid())?.ppid ?? this.shellPpid ?? 1,
      uid: realUid,
      euid,
      gid,
      egid: euid === 0 ? 0 : gid,
      ...this.auditIdentity(),
      argv: this.auditedArgv ?? [comm],
      comm,
      exe,
      tty: this.terminalName() ?? '(none)',
      success: true,
      cwd: this.cwd,
    };
  }

  private publishFsAccess(path: string, perm: FileAccessPerm, syscall?: string): void {
    if (perm === 'r') this.openedForReading?.add(path);
    if (!this.bus || !this.attachedDeviceId) {
      this.auditRules.onAccess(path, perm, syscall);
      return;
    }
    const actor = this.snapshotActor();
    const payload: FileAccessedPayload = {
      deviceId: this.attachedDeviceId, path, perm,
      syscall: syscall ?? (perm === 'x' ? 'execve' : perm === 'w' ? 'open' : perm === 'a' ? 'chmod' : 'openat'),
      ...actor,
      success: actor.success, exit: actor.success ? 0 : -13,
    };
    this.bus.publish({ topic: 'linux.fs.accessed', payload });
  }

  private auditOpenForReading(path: string, granted: boolean): void {
    if (this.openedForReading === null || !this.auditRules.watchesReads || this.openedForReading.has(path)) return;
    this.openedForReading.add(path);
    this.publishFsAccessOutcome(path, 'r', 'openat', granted);
  }

  private publishFsAccessOutcome(path: string, perm: FileAccessPerm, syscall: string, success: boolean): void {
    if (!this.bus || !this.attachedDeviceId) return;
    const actor = this.snapshotActor();
    const payload: FileAccessedPayload = {
      deviceId: this.attachedDeviceId, path, perm, syscall,
      ...actor,
      success, exit: success ? 0 : -13,
    };
    this.bus.publish({ topic: 'linux.fs.accessed', payload });
  }

  handleLast(args: string[], program: string): ToolResult {
    return runLast(lastHost(this), args, program);
  }

  handleAuditctl(args: string[]): { output: string; exitCode: number; stderr?: string; interleaved?: string } {
    const result = runAuditctl(auditctlHost(this, false), args);
    return { output: result.stdout, exitCode: result.exitCode, ...(result.stderr === '' ? {} : { stderr: result.stderr, interleaved: result.interleaved }) };
  }

  followAuditdForeground(line: (text: string) => void, stopped: () => void): () => void {
    if (this.auditDaemon === null) {
      stopped();
      return () => undefined;
    }
    return this.auditDaemon.followForeground(line, stopped);
  }

  unixAccess(): UnixStreamAccess {
    const gids = this.userMgr.processGroups().map((group) => group.gid);
    return { uid: this.userMgr.currentUid, gids: [this.userMgr.currentGid, ...gids] };
  }

  connectUnixStream(path: string, handlers: UnixStreamHandlers, owner?: UnixOwner): UnixStreamConnectOutcome {
    return this.localDatagramSockets.connectStream(this.vfs.normalizePath(path, this.cwd), this.unixAccess(), handlers, owner);
  }

  private changeAuditRunlevel(level: 'single' | 'halt'): void {
    this.serviceMgr.isolate(level === 'single' ? 'rescue.target' : 'halt.target');
  }

  private auditPluginRunning = false;

  private runAuditPluginProgram(pid: number, command: string, input: string): void {
    if (this.auditPluginRunning) return;
    this.auditPluginRunning = true;
    try {
      this.runDaemonCommand(pid, command, input);
    } finally {
      this.auditPluginRunning = false;
    }
  }

  runDaemonCommand(pid: number, command: string, input: string): void {
    const saved = {
      user: this.userMgr.currentUser, uid: this.userMgr.currentUid, gid: this.userMgr.currentGid,
      exit: this.lastExitCode, cwd: this.cwd, head: this.currentCommandHead,
    };
    this.userMgr.currentUser = 'root';
    this.userMgr.currentUid = 0;
    this.userMgr.currentGid = 0;
    this.cwd = '/';
    try {
      this.withProcessIdentity(pid, () => this.executeChild(command, input));
    } finally {
      this.userMgr.currentUser = saved.user;
      this.userMgr.currentUid = saved.uid;
      this.userMgr.currentGid = saved.gid;
      this.lastExitCode = saved.exit;
      this.cwd = saved.cwd;
      this.currentCommandHead = saved.head;
    }
  }

  handleAuditd(args: string[]): { output: string; exitCode: number; stderr?: string; interleaved?: string } {
    const daemon = this.auditDaemon;
    if (daemon === null) return { output: '', exitCode: 1, stderr: 'auditd: audit daemon unavailable\n', interleaved: 'auditd: audit daemon unavailable\n' };
    const result = runAuditdCommand({ isRoot: () => this.userMgr.currentUid === 0, launch: (options) => daemon.launch(options) }, args);
    return { output: result.stdout, exitCode: result.exitCode, ...(result.stderr === '' ? {} : { stderr: result.stderr, interleaved: result.interleaved }) };
  }

  handleAutrace(args: string[]): { output: string; exitCode: number; stderr?: string; interleaved?: string } {
    const result = runAutrace(this.autraceHost(), args);
    return { output: result.stdout, exitCode: result.exitCode, ...(result.stderr === '' ? {} : { stderr: result.stderr, interleaved: result.interleaved }) };
  }

  private autraceHost(): AutraceHost {
    const quote = (word: string): string => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`);
    return {
      isRoot: () => this.userMgr.currentUid === 0,
      executableState: (path) => {
        const absolute = path.startsWith('/') ? path : `${this.cwd.replace(/\/$/, '')}/${path}`;
        const inode = this.vfs.resolveInode(absolute);
        if (inode === null) return 'missing';
        return (inode.permissions & 0o111) !== 0 || inode.type === 'directory' ? 'executable' : 'denied';
      },
      loadedRuleCount: () => this.auditRules.kernel.allRules().length,
      auditctl: (args) => runAuditctl(auditctlHost(this, true), args),
      startChild: (argv) => this.processMgr.spawn({
        command: argv.map(quote).join(' '),
        user: this.userMgr.currentUser,
        uid: this.userMgr.currentUid,
        gid: this.userMgr.currentGid,
        ppid: this.currentBashPid(),
        tty: this.controllingTerminal(),
        cwd: this.cwd,
      }).pid,
      runChild: (pid, argv) => {
        const output = this.withProcessIdentity(pid, () => this.execute(argv.map(quote).join(' ')));
        return { output, exitCode: this.lastExitCode };
      },
      endChild: (pid, exitCode) => {
        this.processMgr.exit(pid, exitCode);
        this.processMgr.reap(pid);
      },
      terminateChild: (pid) => { this.processMgr.kill(pid, 'SIGTERM'); },
      sleepSeconds: (seconds) => this.spendSeconds(seconds),
    };
  }

  handleAugenrules(args: string[]): { output: string; exitCode: number; stderr?: string; interleaved?: string } {
    const result = runAugenrules(augenrulesHost(this), args);
    return { output: result.stdout, exitCode: result.exitCode, ...(result.stderr === '' ? {} : { stderr: result.stderr, interleaved: result.interleaved }) };
  }

  setCommandHead(name: string): void { this.currentCommandHead = name; }

  publishAuditSyscall(syscall: string, path?: string): void { this.publishSyscall(syscall, path); }
  publishAuditFsAccess(path: string, perm: FileAccessPerm, syscall?: string): void { this.publishFsAccess(path, perm, syscall); }

  private publishSyscall(syscall: string, path?: string, perm?: FileAccessPerm, trace?: SyscallInvokedPayload['trace']): void {
    if (!this.bus || !this.attachedDeviceId) {
      this.auditRules.onSyscall(syscall, path, undefined, perm, trace);
      return;
    }
    const actor = this.snapshotActor();
    const payload: SyscallInvokedPayload = {
      deviceId: this.attachedDeviceId, syscall, path, perm, trace,
      ...actor,
      success: actor.success, exit: actor.success ? 0 : -13,
    };
    this.bus.publish({ topic: 'linux.syscall.invoked', payload });
  }

  private publishSyscallOutcome(syscall: string, path: string | undefined, success: boolean, exit?: number): void {
    const actor = { ...this.snapshotActor(), success };
    if (!this.bus || !this.attachedDeviceId) {
      this.auditRules.onSyscall(syscall, path, actor);
      return;
    }
    const payload: SyscallInvokedPayload = {
      deviceId: this.attachedDeviceId, syscall, path,
      ...actor,
      success, exit: exit ?? (success ? 0 : -13),
    };
    this.bus.publish({ topic: 'linux.syscall.invoked', payload });
  }

  private checkAuditdConfig(): { ok: boolean; error?: string; verbatim?: boolean } {
    const loaded = loadAuditdConfig(vfsAuditdConfigFs(this.vfs, this.userMgr, (host) => this.resolveHostAddresses(host).length > 0), { configFile: AUDITD_CONF_PATH, allowLinks: false });
    if (loaded.rc === 0) return { ok: true };
    for (const entry of loaded.messages) this.auditdSyslog(entry.priority, entry.text);
    return { ok: false, verbatim: true, error: jobFailedMessage('auditd', 'exit-code') };
  }

  private auditdSyslog(priority: AuditPriority, text: string): void {
    this.logMgr.logService('auditd.service', 'auditd', text, this.serviceMgr.status('auditd')?.mainPid ?? 0, AUDIT_SYSLOG_PRIORITY[priority]);
  }

  private deliverLocalMail(account: string, subject: string, body: string): void {
    const stamp = new Date(this.wallNow()).toUTCString();
    this.vfs.writeFile(`/var/mail/${account}`, `From auditd ${stamp}\nSubject: ${subject}\n\n${body}\n\n`, 0, 0, 0o117, true);
  }

  private primaryIpv4Address(): string | null {
    const ports = (this.localDevice as { getPorts?: () => Array<{ getIPAddress(): { toString(): string } | null }> } | null)?.getPorts?.() ?? [];
    for (const port of ports) {
      const address = port.getIPAddress();
      if (address !== null) return address.toString();
    }
    return null;
  }

  private auditStateTime(seconds: number): string {
    const local = hostClock(this.localZone()).localTime(seconds);
    const two = (value: number): string => String(value).padStart(2, '0');
    return `${two(local.mon + 1)}/${two(local.mday)}/${two(local.year % 100)} ${two(local.hour)}:${two(local.min)}:${two(local.sec)}`;
  }

  private auditdRulesetWarning(): string {
    const rulesD = '/etc/audit/rules.d';
    const invalid: string[] = [];
    for (const entry of this.vfs.listDirectory(rulesD) ?? []) {
      if (entry.inode.type !== 'file' || !entry.name.endsWith('.rules')) continue;
      const content = this.vfs.readFile(`${rulesD}/${entry.name}`) ?? '';
      for (const raw of content.split('\n')) {
        const line = raw.trim();
        if (!line || line.startsWith('#')) continue;
        if (!line.startsWith('-')) invalid.push(`${entry.name}: '${line}'`);
      }
    }
    if (invalid.length === 0) return '';
    return `augenrules: failed to load some rules (invalid syntax): ${invalid.join(', ')}`;
  }

  private confinementHost(): ConfinementHost {
    return {
      processLabel: () => this.linuxProcess(this.currentBashPid())?.securityLabel ?? null,
      task: () => {
        const shell = this.processMgr.get(this.currentBashPid());
        return { pid: this.currentBashPid(), comm: kernelComm(shell?.comm ?? 'bash'), fsuid: this.userMgr.currentUid };
      },
      forkedPid: () => this.processMgr.reservePid(),
      audit: (fields) => { this.auditLog.record('AVC', fields); },
      realPath: (path) => this.vfs.realpath(path),
      lookup: (path) => {
        const inode = this.vfs.resolveInode(path);
        return inode === null ? null : { uid: inode.uid, directory: inode.type === 'directory' };
      },
    };
  }

  private policyFilesystem(): PolicyFilesystem {
    return {
      read: (path) => (this.vfs.getType(path) === 'file' ? this.vfs.readFile(path, false) : null),
      isDirectory: (path) => this.vfs.getType(path) === 'directory',
      list: (path) => (this.vfs.listDirectory(path) ?? []).map(({ name }) => name).filter((name) => name !== '.' && name !== '..'),
    };
  }

  private apparmorParserHost(): ApparmorParserHost {
    return {
      files: this.policyFilesystem(), kernel: this.appArmor.kernel, isRoot: this.userMgr.currentUid === 0, subject: this.appArmor.label(),
      absolute: (path) => this.vfs.normalizePath(path, this.cwd),
      removeCache: (directory) => { for (const { name } of this.vfs.listDirectory(directory) ?? []) if (name !== '.' && name !== '..') this.vfs.rmrf(`${directory}/${name}`); },
    };
  }

  runApparmorParser(program: string, args: readonly string[], stdin?: string): ReturnType<typeof runApparmorParser> {
    return this.appArmor.asProgram('apparmor_parser', () => runApparmorParser(this.apparmorParserHost(), program, args, stdin));
  }

  appArmorStatusHost(): AaStatusHost {
    const { kernel } = this.appArmor;
    return {
      mayReadPolicy: this.userMgr.currentUid === 0,
      profiles: () => kernel.listing(),
      processes: () => this.processMgr.list().flatMap(({ pid }) => {
        const label = this.linuxProcess(pid)?.securityLabel ?? null;
        const profile = label === null ? null : kernel.find(label);
        const exe = exeLinkOf(this.processLinkSources(), pid);
        return exe === null ? [] : [{ pid, exe, profile: profile?.name ?? null, mode: profile?.mode ?? null }];
      }),
    };
  }

  runApparmorService(action: 'start' | 'reload' | 'stop'): ToolOutput {
    const out = outputOf();
    if (this.userMgr.currentUid !== 0) {
      emit(out, 'stdout', action === 'stop' ? 'Unloading AppArmor profiles \nError: Root privileges not available\n' : 'Error: Loading AppArmor profiles - failed, Do you have the correct privileges?\n');
      out.exitCode = 1;
      return out;
    }
    const { kernel } = this.appArmor;
    if (action === 'stop') {
      emit(out, 'stdout', 'Unloading AppArmor profiles \n');
      for (const { name } of kernel.listing()) if (!name.includes('//')) kernel.remove(name, this.appArmor.label());
      return out;
    }
    emit(out, 'stdout', `Restarting AppArmor\nReloading AppArmor profiles \n`);
    const loaded = this.runApparmorParser('/sbin/apparmor_parser', ['--replace', '--', POLICY_DIRECTORY]);
    for (const { fd, text } of loaded.chunks) emit(out, fd === 1 ? 'stdout' : 'stderr', text);
    if (loaded.exitCode !== 0) {
      emit(out, 'stdout', 'Error: At least one profile failed to load\n');
      out.exitCode = 1;
    }
    return out;
  }

  removeUnknownApparmorProfiles(rehearses: boolean): ToolOutput {
    const out = outputOf();
    if (this.userMgr.currentUid !== 0) {
      emit(out, 'stderr', 'ERROR: Unable to read apparmorfs profiles file\n');
      out.exitCode = 1;
      return out;
    }
    const files = this.policyFilesystem();
    const known = new Set(files.list(POLICY_DIRECTORY).filter((name) => ignoredPolicyFile(name) === null && !files.isDirectory(`${POLICY_DIRECTORY}/${name}`))
      .flatMap((name) => this.runApparmorParser('/sbin/apparmor_parser', ['-N', `${POLICY_DIRECTORY}/${name}`]).stdout.split('\n')));
    for (const { name } of this.appArmor.kernel.listing().filter((profile) => !known.has(profile.name)).sort((a, b) => (a.name < b.name ? 1 : -1))) {
      emit(out, 'stdout', `${rehearses ? 'Would remove' : 'Removing'} '${name}'\n`);
      if (!rehearses) this.appArmor.kernel.remove(name, this.appArmor.label());
    }
    return out;
  }

  loadApparmorPolicy(): void {
    this.appArmor.quietly(() => { this.runApparmorParser('apparmor_parser', ['--replace', '--', POLICY_DIRECTORY]); });
  }

  private enterProgram(typed: string, isSudo: boolean): EnteredProgram | null {
    if (!isSudo && !typed.includes('/') && SHELL_CATALOG.builtin(typed) !== undefined) return null;
    const path = typed.includes('/') ? this.vfs.normalizePath(typed, this.cwd) : this.pathScript(typed) ?? resolveExePath(typed);
    if (this.vfs.getType(path) !== 'file') return null;
    return this.appArmor.enter(typed, path, () => shippedCommandAt(path, this.vfs.readFile(path, false)) === null);
  }

  private dispatch(cmd: string, args: string[], stdin?: string, isSudo = false, outputPiped = false): { output: string; exitCode: number; stderr?: string } {
    const entered = this.enterProgram(cmd, isSudo);
    if (entered === null) return this.dispatchUnmediated(cmd, args, stdin, isSudo, outputPiped);
    try {
      return entered.refusal === null ? this.dispatchUnmediated(cmd, args, stdin, isSudo, outputPiped) : { output: entered.refusal.text, exitCode: entered.refusal.exitCode };
    } finally {
      entered.leave();
    }
  }

  asEnteredProgram<T>(program: string, run: () => T): T {
    if (this.appArmor.runs(program)) return run();
    const entered = this.enterProgram(program, false);
    try {
      return run();
    } finally {
      entered?.leave();
    }
  }

  private async whileEntered<T extends { output: string; exitCode: number }>(program: string, isSudo: boolean, run: () => Promise<T>): Promise<T | { output: string; exitCode: number }> {
    const entered = this.enterProgram(program, isSudo);
    if (entered === null) return run();
    try {
      return entered.refusal === null ? await run() : { output: entered.refusal.text, exitCode: entered.refusal.exitCode };
    } finally {
      entered.leave();
    }
  }

  private leavesShellOpen(program: string, framesBefore: number): boolean {
    return SHELL_OPENING_PROGRAMS.has(program) && this.suStack.length > framesBefore;
  }

  private dispatchUnmediated(cmd: string, args: string[], stdin?: string, isSudo = false, outputPiped = false): { output: string; exitCode: number; stderr?: string } {
    const parentUmask = this.umask;
    const suDepth = this.suStack.length;
    const outer = { argv: this.auditedArgv, reads: this.openedForReading };
    this.auditedArgv = [cmd, ...args];
    this.openedForReading = new Set();
    let result: { output: string; exitCode: number; stderr?: string };
    try {
      result = this.dispatchCommand(cmd, args, stdin, isSudo, outputPiped);
    } finally {
      const openedShell = this.leavesShellOpen(cmd, suDepth);
      if (!RUNS_IN_CURRENT_SHELL.has(cmd) && !openedShell) this.umask = parentUmask;
      this.auditedArgv = outer.argv;
      this.openedForReading = outer.reads;
    }
    this.replayProgramTrace(cmd, args, result);
    return result.stderr === undefined && printsResultOnFailure(cmd, args, result.exitCode) ? { ...result, stderr: '' } : result;
  }

  private tracedOperands(cmd: string, args: readonly string[]): string[] | null {
    const trace = PROGRAM_TRACES[cmd];
    if (trace === undefined || args.some((arg) => arg.startsWith('-'))) return null;
    const operands = args.map((arg) => this.vfs.normalizePath(arg, this.cwd));
    if (trace.singleOperand) {
      return operands.length === 1 && this.vfs.getType(operands[0]) === (trace.operandKind ?? 'directory') ? operands : null;
    }
    if (trace.operandBlock === undefined) return operands.length === 0 ? operands : null;
    if (operands.length === 0 || operands.some((operand) => this.vfs.getType(operand) !== 'file')) return null;
    return operands;
  }

  private traceStdoutLength(cmd: string, operands: readonly string[], output: string): number {
    if (cmd === 'cat') return operands.reduce((sum, operand) => sum + (this.vfs.readFile(operand)?.length ?? 0), 0);
    return output === '' ? 0 : output.length + 1;
  }

  private replayProgramTrace(cmd: string, args: readonly string[], result: { output: string; exitCode: number }): void {
    if (result.exitCode !== 0 || !this.auditRules.hasExitRules) return;
    const operands = this.tracedOperands(cmd, args);
    if (operands === null) return;
    const world = {
      readContent: (path: string) => this.vfs.readFile(path),
      listEntries: (path: string) => this.vfs.listDirectory(path)?.map((entry) => entry.name).filter((name) => name !== '.' && name !== '..') ?? null,
      stdoutLength: this.traceStdoutLength(cmd, operands, result.output),
    };
    for (const call of replayProgram(PROGRAM_TRACES[cmd], operands, world)) {
      this.publishSyscall(call.syscall, call.path, undefined, { args: call.args, exit: call.exit });
    }
  }

  private dispatchCommand(cmd: string, args: string[], stdin?: string, isSudo = false, outputPiped = false): { output: string; exitCode: number; stderr?: string; interleaved?: string } {
    stdin ??= this.takeExecInput(cmd, args);
    if (cmd === 'vdir' || cmd === 'dir') {
      if (args.includes('--help')) return asDispatch(docsResult(cmd, 'help'));
      if (args.includes('--version')) return asDispatch(docsResult(cmd, 'version'));
      const renamed = (text: string | undefined): string | undefined => text?.replace(/^ls: /gm, `${cmd}: `).replace(/Try 'ls --help'/g, `Try '${cmd} --help'`);
      const listed = this.dispatchCommand('ls', [cmd === 'vdir' ? '-l' : '-C', '-b', ...args], stdin, isSudo, outputPiped);
      const refused = /unrecognized option|invalid option/.test(listed.stderr ?? '');
      return { ...listed, exitCode: refused ? 2 : listed.exitCode, output: renamed(listed.output) ?? '', stderr: renamed(listed.stderr), interleaved: renamed(listed.interleaved) };
    }
    const copy = this.takeStartedFrom(cmd);
    const c = this.ctx(outputPiped);
    useLocaleQuotes(localeCategory(this.commandEnvironment(), 'LC_CTYPE'));
    if (!cmd.startsWith('/') && !cmd.startsWith('.')) this.currentCommandHead = cmd;

    // A registered LinuxCommand's own `privilege` field is authoritative
    // when present, so a command fully delegated to it (e.g. `iptables`)
    // is gated the same way here as via the direct single-command registry
    // dispatch, instead of needing a second by-name declaration.
    const registryPrivilege = this._registryPrivilegeHook?.(cmd);
    const privilegeDenial = registryPrivilege !== undefined
      ? evaluatePrivilegeRequirement(registryPrivilege, cmd, args, this.privilegeActor())
      : this.commandPrivileges.check(cmd, args, this.privilegeActor());
    if (privilegeDenial) return privilegeDenial;

    if (cmd.startsWith('/') || cmd.startsWith('./') || cmd.startsWith('../')) {
      const abs = this.vfs.normalizePath(cmd, this.cwd);
      const canExec = this.mayExecute(abs);
      this.publishFsAccessOutcome(abs, 'x', 'execve', canExec);
      this.publishSyscallOutcome('execve', abs, canExec, canExec ? 0 : -13);
      if (!canExec && this.vfs.exists(abs)) {
        return { output: `${cmd}: Permission denied`, exitCode: 126 };
      }
    } else if (copy !== null) {
      this.publishFsAccess(copy, 'x');
      this.publishSyscall('execve', copy);
    } else if (isSudo || SHELL_CATALOG.builtin(cmd) === undefined) {
      this.publishFsAccess(`/usr/bin/${cmd}`, 'x');
      this.publishFsAccess(`/bin/${cmd}`, 'x');
      this.publishSyscall('execve', resolveExePath(cmd));
    }

    const optionRefusal = refuseUnknownGnuOption(cmd, args);
    if (optionRefusal) return asStderrResult(optionRefusal);

    if (isShadowTool(cmd)) return this.runShadowTool(cmd, args, stdin);

    switch (cmd) {
      // File commands
      case 'touch': {
        for (const p of args.filter(a => !a.startsWith('-'))) {
          const abs = this.vfs.normalizePath(p, this.cwd);
          if (this.vfs.isReadOnly(abs)) continue;
          this.publishFsAccess(abs, 'w', 'open');
          this.publishSyscall('open', abs);
        }
        const touched = cmdTouch(c, args);
        return touched.startsWith('touch:') ? { output: '', stderr: `${touched}\n`, exitCode: 1 } : { output: touched, exitCode: 0 };
      }
      case 'ls': {
        for (const p of args.filter(a => !a.startsWith('-'))) {
          this.publishFsAccess(this.vfs.normalizePath(p, this.cwd), 'r');
        }
        const { stdout, stderr } = cmdLs(c, args);
        const exitCode = /^ls: (invalid|ambiguous) argument/.test(stderr) ? 1 : /(^|\n)ls: (cannot|invalid line width|invalid tab size|invalid (suffix in )?--block-size)/.test(stderr) ? 2 : 0;
        if (stderr === '') return { output: stdout, exitCode };
        return { output: stdout, stderr, interleaved: stdout === '' ? stderr : `${stderr}\n${stdout}`, exitCode };
      }
      case 'cat': {
        const fileArgs = args.filter((a) => !a.startsWith('-') || a === '-');
        const traced = this.auditRules.hasExitRules && this.tracedOperands('cat', args) !== null;
        for (const arg of fileArgs) {
          if (arg === '-') continue;
          if (!traced) this.publishSyscall('openat', this.vfs.normalizePath(arg, this.cwd), 'r');
        }
        return asDispatch(runCat(args, coreutilsIO(c, stdin)));
      }
      case 'echo': {
        // Expand env vars in args before echo
        const expanded = args.map(a => this.expandEnvVars(a));
        return { output: cmdEcho(c, expanded), exitCode: 0 };
      }
      case 'cp': {
        for (const p of cpOperands(args)) this.publishFsAccess(this.vfs.normalizePath(p, this.cwd), 'w', 'open');
        return asDispatch(runCp(c, args, stdin));
      }
      case 'install': {
        for (const p of installOperands(args)) this.publishFsAccess(this.vfs.normalizePath(p, this.cwd), 'w', 'open');
        const outInstall = cmdInstall(c, args);
        return { output: outInstall, exitCode: /^(install: (?!creating directory)|strip:)/m.test(outInstall) ? 1 : 0 };
      }
      case 'mv': {
        for (const p of mvOperands(args)) {
          const abs = this.vfs.normalizePath(p, this.cwd);
          this.publishFsAccess(abs, 'w', 'rename');
          this.publishSyscall('rename', abs);
        }
        return asDispatch(runMv(c, args, stdin));
      }
      case 'rm': {
        for (const p of args.filter(a => !a.startsWith('-'))) {
          const abs = this.vfs.normalizePath(p, this.cwd);
          const exists = this.vfs.exists(abs);
          if (exists) this.publishFsAccess(abs, 'w', 'unlink');
          this.publishSyscallOutcome('unlink', abs, exists, exists ? 0 : -2);
        }
        const typedAhead = stdin === undefined ? this.takeTerminalTypeAhead() : [];
        return asDispatch(runRm(c, args, stdin, { stdinIsTerminal: this.runsOnTerminal(), typedAhead }));
      }
      case 'mkdir': {
        for (const p of mkdirOperands(args)) {
          const abs = this.vfs.normalizePath(p, this.cwd);
          this.publishFsAccess(abs, 'w', 'mkdir');
          this.publishSyscall('mkdir', abs);
        }
        return asDispatch(runMkdir(c, args));
      }
      case 'rmdir': {
        for (const p of args.filter(a => !a.startsWith('-'))) {
          const abs = this.vfs.normalizePath(p, this.cwd);
          this.publishFsAccess(abs, 'w', 'rmdir');
          this.publishSyscall('rmdir', abs);
        }
        return asDispatch(runRmdir(c, args));
      }
      case 'ln': {
        const isSymlink = args.includes('-s');
        const paths = args.filter(a => !a.startsWith('-'));
        const sc = isSymlink ? 'symlink' : 'link';
        for (const p of paths) {
          const abs = this.vfs.normalizePath(p, this.cwd);
          this.publishFsAccess(abs, 'w', sc);
          this.publishSyscall(sc, abs);
        }
        return asDispatch(runLn(c, args, stdin));
      }
      case 'pwd': return asDispatch(runPwd(c, args));
      case 'tee': {
        return asDispatch(runTee(c, args, stdin ?? ''));
      }

      // Text commands
      case 'grep': return cmdGrep(c, args, stdin);
      case 'egrep': return cmdGrep(c, args, stdin, 'egrep');
      case 'fgrep': return cmdGrep(c, args, stdin, 'fgrep');
      case 'rgrep': return cmdGrep(c, ['-r', ...args], stdin);
      case 'head': return asDispatch(runHead(args, coreutilsIO(c, stdin)));
      case 'tail': {
        const r = runTail(this.tailFs(), this.cwd, args, stdin);
        if (r.kind === 'snapshot') return asDispatch({ stdout: r.output, stderr: r.stderr ?? '', interleaved: r.interleaved ?? '', exitCode: r.exitCode });
        // Follow mode reached the dispatcher (no interactive sink available):
        // emit the snapshot and exit 0 so non-streaming callers degrade
        // gracefully. Interactive callers should use `startTailFollow()`.
        const preflight = r.preflight();
        const missing = r.options.files.length > 0 && preflight.exitCode !== 0 && r.options.follow !== 'name'
          && r.options.files.every((name) => this.vfs.readFile(this.vfs.normalizePath(name, this.cwd)) === null);
        if (missing) {
          const note = 'tail: no files remaining\n';
          const diagnostics = (preflight.stderr ?? '') + note;
          return asDispatch({ stdout: preflight.output, stderr: diagnostics, interleaved: diagnostics, exitCode: 1 });
        }
        return asDispatch({ stdout: preflight.output, stderr: preflight.stderr ?? '', interleaved: preflight.interleaved ?? '', exitCode: preflight.exitCode });
      }
      case 'wc': return asDispatch(runWc(args, coreutilsIO(c, stdin)));
      case 'sort': return asDispatch(runSort(args, coreutilsIO(c, stdin)));
      case 'cut': return asDispatch(runCut(args, coreutilsIO(c, stdin)));
      case 'uniq': return asDispatch(runUniq(args, coreutilsIO(c, stdin)));
      case 'tr': return asDispatch(runTr(args, coreutilsIO(c, stdin)));
      case 'awk': case 'gawk': case 'nawk': {
        const ran = runGawk(args, this.gawkHost(cmd, stdin));
        return { output: ran.stdout, exitCode: ran.exitCode, ...(ran.stderr === '' ? {} : { stderr: ran.stderr, interleaved: ran.transcript }) };
      }
      case 'sed': return cmdSed(c, args, stdin);

      // Search commands
      case 'find': return cmdFind(c, args, {
        interactive: stdin === undefined && this.runsOnTerminal(),
        run: (argv, cwd) => {
          const saved = this.cwd;
          this.cwd = cwd;
          try {
            const refused = this.execvpErrno(argv[0]);
            if (refused !== null) return { stdout: '', stderr: '', exitCode: refused === 'ENOENT' ? 127 : 126, execErrno: refused };
            return this.runClosed(argv, isSudo);
          } finally {
            this.cwd = saved;
          }
        },
      }, stdin);
      case 'locate': return { output: cmdLocate(c, args), exitCode: 0 };
      case 'which': return this.handleWhich(args);
      case 'whereis': return this.handleWhereis(args);
      case 'type': return this.handleType(args);
      case 'man': return runManual(args, this.manualEnvironment());
      case 'whatis':
      case 'apropos': return runManualSearch(cmd, args, this.manualEnvironment());
      case 'mandb': return runMandb(args);
      case 'manpath': return { output: `${MANUAL_PATH}\n`, exitCode: 0 };
      case 'command': return cmdCommand(c, args, (name) => this.resolveExecutablePath(name));
      case 'updatedb': return { output: cmdUpdatedb(c), exitCode: 0 };

      // Permission commands
      case 'chmod': {
        for (const p of args.filter(a => !a.startsWith('-') && !/^[0-7]+$|^[ugoa]?[+=-]/.test(a))) {
          const abs = this.vfs.normalizePath(p, this.cwd);
          this.publishFsAccess(abs, 'a', 'chmod');
          this.publishSyscall('chmod', abs);
        }
        return asDispatch(runChmod(c, args));
      }
      case 'chown': return asDispatch(runChown(c, args, (abs) => {
        this.publishFsAccess(abs, 'a', 'chown');
        this.publishSyscall('chown', abs);
      }));
      case 'chgrp': return asDispatch(runChgrp(c, args));
      case 'stat': return asDispatch(runStat({ ...c, mounts: this.mountTable.list(), storage: this.hardware.storage, stdin }, args));
      case 'umask': {
        const result = runUmask(args, this.umask);
        if (result.mask !== undefined) this.umask = result.mask;
        return { output: result.stdout, exitCode: result.exitCode, ...(result.stderr === '' ? {} : { stderr: result.stderr, interleaved: result.stderr }) };
      }
      case 'ulimit': {
        const result = runUlimit(args, this.shellLimitsPort());
        return { output: result.output, exitCode: result.exitCode, ...(result.stderr === '' ? {} : { stderr: result.stderr }) };
      }
      case 'test':
      case '[': return this.handleTest(cmd, args);
      case 'expr': return this.handleExpr(args);
      case 'mkfifo': return asDispatch(runMkfifo(c, args));
      case 'factor': return asDispatch(runFactor(args, coreutilsIO(c, stdin)));
      case 'tsort': return asDispatch(runTsort(args, coreutilsIO(c, stdin)));
      case 'ptx': return asDispatch(runPtx(args, coreutilsIO(c, stdin)));
      case 'strings': return asDispatch(runStrings(args, coreutilsIO(c, stdin)));
      case 'dircolors': {
        const environment = this.environmentOfCommand();
        return asDispatch(runDircolors(args, coreutilsIO(c, stdin), { shell: environment.SHELL ?? '', term: environment.TERM ?? '', colorterm: environment.COLORTERM ?? '' }));
      }
      case 'shred': return asDispatch(runShred(args, coreutilsIO(c, stdin)));
      case 'numfmt': return asDispatch(runNumfmt(args, coreutilsIO(c, stdin)));
      case 'csplit': return asDispatch(runCsplit(args, coreutilsIO(c, stdin)));
      case 'shuf': return asDispatch(runShuf(args, coreutilsIO(c, stdin), generatorFromMath()));
      case 'stdbuf': {
        const inherited = this.environmentOfCommand();
        const plan = planStdbuf('stdbuf', args, inherited);
        if (!('command' in plan)) return asDispatch(plan);
        const environment = { ...inherited, ...plan.env };
        const refused = this.execvpErrno(plan.command[0], environment);
        if (refused !== null) return this.wrapperExecFailure('stdbuf', plan.command[0], refused, 'failed-to-run');
        return this.runWrapped(plan.command, environment, stdin, outputPiped);
      }
      case 'systemd-cat': return this.runSystemdCat(args, stdin, outputPiped);
      case 'aa-exec': return this.runAaExec(args, stdin, outputPiped);
      case 'link': return asDispatch(runLink(c, args));
      case 'unlink': return asDispatch(runUnlink(c, args));
      case 'pathchk': return asDispatch(runPathchk(c, args));
      case 'hostid': return asDispatch(runHostid(args, this.hostidAddress()));
      case 'mknod': return asDispatch(runMknod(c, args));

      // User commands
      case 'adduser': return this.handleAdduser(args);
      case 'addgroup': return this.handleAdduser(args, true);
      case 'deluser': case 'delgroup': return this.handleDeluser(args, cmd);
      case 'chpasswd': return runChpasswd(this.chpasswdHost(), args, stdin ?? '');
      case 'faillock': return this.runFaillock(args);
      case 'at':
      case 'atq':
      case 'atrm':
      case 'batch': return this.runAtCommand(cmd, args, stdin);
      case 'ausearch': {
        const result = runAusearch(auditToolHost(this), args, stdin ?? null);
        return { output: result.stdout, exitCode: result.exitCode, ...(result.stderr === '' ? {} : { stderr: result.stderr, interleaved: result.interleaved }) };
      }
      case 'aulast':
      case 'aulastlog': {
        const run = cmd === 'aulast' ? runAulast : runAulastlog;
        const result = run(auditLoginHost(this), args, stdin ?? null);
        return { output: result.stdout, exitCode: result.exitCode, ...(result.stderr === '' ? {} : { stderr: result.stderr, interleaved: result.interleaved }) };
      }
      case 'ausyscall': {
        const result = runAusyscall({ machine: () => this.identity.kernel.machine }, args);
        return { output: result.stdout, exitCode: result.exitCode, ...(result.stderr === '' ? {} : { stderr: result.stderr, interleaved: result.interleaved }) };
      }
      case 'aureport': {
        const result = runAureport(auditToolHost(this), args, stdin ?? null);
        const shaped = { output: result.stdout, exitCode: result.exitCode, ...(result.stderr === '' ? {} : { stderr: result.stderr, interleaved: result.interleaved }) };
        return shaped;
      }
      case 'auditctl': return this.handleAuditctl(args);
      case 'auditd': return this.handleAuditd(args);
      case 'autrace': return this.handleAutrace(args);
      case 'augenrules': return this.handleAugenrules(args);
      case 'vipw': case 'vigr': return this.runVipw(cmd, args);
      case 'login': return this.runLogin(args, stdin);
      case 'newgrp': case 'sg': return this.runGroupShell(cmd, args, stdin);
      case 'finger': return this.handleFinger(args);
      case 'id': return asDispatch(runId(c, args));
      case 'whoami': return { output: cmdWhoami(c), exitCode: 0 };
      case 'groups': return asDispatch(cmdGroups(c, args));
      case 'who': {
        if (this.sessionTable) {
          this.sessionTable.ensureConsoleSession(this.userMgr.currentUser, this.userMgr.currentUid);
          const out = renderWho({
            table: this.sessionTable,
            utmp: this.utmpSync,
            currentUser: this.userMgr.currentUser,
            currentTty: this.terminalName() ?? '',
            bootDate: this.lifecycle.bootedAt(),
            now: this.simulatedDate(),
            zone: this.localZone(),
          }, args);
          const exit = out.startsWith('who: ') ? 1 : 0;
          return { output: out, exitCode: exit };
        }
        return { output: cmdWho(c), exitCode: 0 };
      }
      case 'w': {
        if (this.sessionTable) {
          this.sessionTable.ensureConsoleSession(this.userMgr.currentUser, this.userMgr.currentUid);
          const out = renderW({
            table: this.sessionTable,
            utmp: this.utmpSync,
            uptimeSeconds: this.lifecycle.uptimeSeconds(),
            now: this.simulatedDate(),
            zone: this.localZone(),
          }, args);
          const exit = out.startsWith('w: ') ? 1 : 0;
          return { output: out, exitCode: exit };
        }
        return { output: cmdW(c, this.lifecycle.uptimeSeconds()), exitCode: 0 };
      }
      case 'last':
      case 'lastb': {
        this.sessionTable?.ensureConsoleSession(this.userMgr.currentUser, this.userMgr.currentUid);
        const result = this.handleLast(args, cmd);
        return { output: result.stdout, exitCode: result.exitCode, ...(result.stderr === '' ? {} : { stderr: result.stderr, interleaved: result.interleaved }) };
      }
      case 'loginctl': {
        const ran = this.runLoginctl(args);
        if (ran !== null) {
          const result = commandResultOf(ran);
          return { output: result.output, exitCode: result.exitCode, ...(result.stderr === '' ? {} : { stderr: result.stderr, interleaved: result.interleaved }) };
        }
        return { output: 'loginctl: command not found', exitCode: 127 };
      }
      case 'lastlog': {
        const result = this.handleLastlog(args);
        return { output: result.stdout, exitCode: result.exitCode, ...(result.stderr === '' ? {} : { stderr: result.stderr, interleaved: result.interleaved }) };
      }
      case 'setfacl': return runSetfacl(args, this.aclHost(), stdin);
      case 'getfacl': return runGetfacl(args, this.aclHost(), stdin);
      case 'getent': {
        // Real getent consults `/etc/nsswitch.conf` and walks the
        // declared sources per database. All output / exit-code logic
        // lives in the NSS module; we just pass the argv through.
        return this.getentSync(args);
      }
      case 'sudo': return this.dispatchResolved(['sudo', ...args], this._cmdEnv, false, outputPiped, stdin);

      // su - switch user
      case 'su':
      case 'runuser': return this.handleSu(cmd, args, stdin);

      // source / . — execute file in current shell context
      case 'source':
      case '.': {
        if (args.length === 0) return { output: 'bash: source: filename argument required', exitCode: 2 };
        // In simulator, source is a no-op but we silently succeed
        return { output: '', exitCode: 0 };
      }

      // export — set environment variable
      case 'export': {
        for (const arg of args) {
          const eqIdx = arg.indexOf('=');
          if (eqIdx > 0) {
            const key = arg.slice(0, eqIdx);
            const val = this.expandEnvVars(arg.slice(eqIdx + 1));
            this.env.set(key, val);
          }
        }
        return { output: '', exitCode: 0 };
      }

      case 'env': {
        const plan = planEnv(args, this.environmentOfCommand());
        if (plan.kind === 'docs') return asDispatch(docsResult('env', plan.which));
        if (plan.kind === 'failure') {
          return { output: '', exitCode: plan.exitCode, stderr: `${plan.lines.join('\n')}\n`, interleaved: `${plan.lines.join('\n')}\n` };
        }
        const notes = plan.debug.map((line) => `${line}\n`).join('');
        if (plan.kind === 'print') {
          return notes === '' ? { output: plan.text, exitCode: 0 } : { output: plan.text, exitCode: 0, stderr: notes, interleaved: notes + plan.text };
        }
        const previousCwd = this.cwd;
        if (plan.directory !== null) {
          const directory = this.vfs.path(plan.directory, this.cwd, this.currentPathActor());
          const target = directory.value;
          const reason = directory.directoryRefusal() ?? (directory.canExecute() ? null : strerror('EACCES'));
          if (reason !== null) {
            const line = `${notes}env: cannot change directory to ${quoteShell(plan.directory)}: ${reason}\n`;
            return { output: '', exitCode: 125, stderr: line, interleaved: line };
          }
          this.cwd = target;
          plan.env['PWD'] = target;
        }
        const refused = this.execvpErrno(plan.command[0], plan.env);
        if (refused !== null) {
          this.cwd = previousCwd;
          return this.envExecFailure(plan.command[0], refused, notes);
        }
        let result: { output: string; exitCode: number };
        try {
          result = this.runWrapped(plan.command, plan.env, stdin, outputPiped);
        } finally {
          this.cwd = previousCwd;
        }
        return notes === '' ? result : { ...result, stderr: notes, interleaved: notes + result.output };
      }

      case 'printenv': return asDispatch(runPrintenv(args, this.environmentOfCommand()));

      // time — run a command and report its elapsed wall/user/sys time
      case 'watch': return this.handleWatch(args);

      // locale — report the active locale, sourced from the live shell
      // environment so SSH-forwarded LANG / LC_* are reflected.
      case 'locale': {
        const e = this.environmentOfCommand();
        const lang = e['LANG'] ?? '';
        const lcAll = e['LC_ALL'] ?? '';
        const effective = lcAll || lang || 'C';
        const cat = (name: string) =>
          `${name}="${e[name] ?? effective}"`;
        return {
          output: [
            `LANG=${lang}`,
            `LANGUAGE=${e['LANGUAGE'] ?? ''}`,
            cat('LC_CTYPE'),
            cat('LC_NUMERIC'),
            cat('LC_TIME'),
            cat('LC_COLLATE'),
            cat('LC_MONETARY'),
            cat('LC_MESSAGES'),
            cat('LC_PAPER'),
            cat('LC_NAME'),
            cat('LC_ADDRESS'),
            cat('LC_TELEPHONE'),
            cat('LC_MEASUREMENT'),
            cat('LC_IDENTIFICATION'),
            `LC_ALL=${lcAll}`,
          ].join('\n'),
          exitCode: 0,
        };
      }

      // Crontab
      case 'crontab': return this.handleCrontab(args, stdin);
      case 'mail':
      case 'mailx': return this.handleMail(args, stdin);
      case 'sendmail':
      case 'mailq':
      case 'newaliases': return this.handleSendmail(cmd, args, stdin);
      case 'run-parts': return this.handleRunParts(args);

      // Script execution
      case 'bash':
      case 'sh':
      case 'dash': {
        const launch = this.shellLaunch(cmd, args, stdin);
        if (launch.kind === 'exit') return launch.result;
        if (launch.kind === 'command') {
          const runCommandString = () => this.runScriptProcess(`${cmd} -c ${launch.text}`, (identity, bridge) =>
            LinuxCommandExecutor.withPreamble(launch.preamble, runScriptContent(
              launch.text, launch.arg0, launch.positional, bridge,
              launch.variables, this.buildIOContext(),
              { ...identity, ...launch.identity, daemonMode: this.daemonMode, stdin: this.scriptInput(stdin), commandString: true }, this.aliases, this.functions,
            )), launch.memory);
          return stdin === undefined ? runCommandString() : this.readingExecInput(stdin, runCommandString);
        }
        if (launch.kind === 'script') {
          return this.runScriptProcess(`${cmd} ${[launch.text, ...launch.positional].join(' ')}`, (identity, bridge) =>
            LinuxCommandExecutor.withPreamble(launch.preamble, runScript(c, launch.text, launch.positional, bridge, this.aliases, this.functions, 'interpreter', { ...identity, ...launch.identity, stdin: this.scriptInput(stdin) }, this.buildIOContext(), launch.variables)), launch.memory);
        }
        return this.runScriptProcess(cmd, (identity, bridge) =>
          LinuxCommandExecutor.withPreamble(launch.preamble, runScriptContent(
            launch.text, launch.arg0, launch.positional, bridge, launch.variables, this.buildIOContext(),
            { ...identity, ...launch.identity, daemonMode: this.daemonMode, fromStandardInput: true }, this.aliases, this.functions,
          )), launch.memory);
      }

      case 'ufw': return runUfw(this, args, stdin);

      case 'iptables-save': return runXtablesSave(this.iptables, args, this.xtablesFiles(stdin));
      case 'iptables-restore': return runXtablesRestore(this.iptables, args, this.xtablesFiles(stdin));
      case 'ip6tables-save': return runXtablesSave(this.ip6tables, args, this.xtablesFiles(stdin));
      case 'ip6tables-restore': return runXtablesRestore(this.ip6tables, args, this.xtablesFiles(stdin));

      // Logging commands
      case 'logger': {
        const result = runLogger(loggerHost(this, stdin, args), args, cmd);
        return { output: result.stdout, exitCode: result.exitCode, ...(result.stderr === '' ? {} : { stderr: result.stderr, interleaved: result.interleaved }) };
      }
      case 'rscryutil': {
        const result = runRscryutil(rscryutilHost(this), args, cmd);
        return { output: result.stdout, exitCode: result.exitCode, ...(result.stderr === '' ? {} : { stderr: result.stderr, interleaved: result.interleaved }) };
      }
      case 'journalctl': {
        const result = runJournalctl(journalctlHost(this, !c.isPiped, this.systemdPalette(outputPiped)), args, cmd);
        return { output: result.stdout, exitCode: result.exitCode, ...(result.stderr === '' ? {} : { stderr: result.stderr, interleaved: result.interleaved }) };
      }
      case 'dmesg': {
        const out = this.logMgr.executeDmesg(args, c.color === true && !['', 'dumb'].includes(this.environmentOfCommand().TERM ?? ''));
        return { output: out, exitCode: 0 };
      }
      case 'logrotate': return this.cmdLogrotate(args);

      // Hostname

      // history — command history management

      // clear - send ANSI escape to clear terminal
      case 'clear': return { output: '\x1b[2J\x1b[H', exitCode: 0 };
      case 'reset': return { output: '\x1b[2J\x1b[H', exitCode: 0 };

      case 'sleep': {
        const r = runSleep(args);
        if (r.exitCode === 0) {
          const seconds = Math.min(r.seconds, FOREVER_MS / 1000);
          if (seconds === FOREVER_MS / 1000 && this.waitScopes.length === 0) throw new InterruptSignal(128 + SIGNAL_NUMBERS.SIGINT);
          this.waitSeconds(seconds);
        }
        return { output: r.output, exitCode: r.exitCode };
      }
      // `timeout <N> <cmd ...>` — run the inner command. In real life
      // the cmd is killed with SIGTERM after N seconds; the simulator
      // is synchronous so we just delegate (the inner cmd runs to
      // completion). When the inner cmd is itself an `ssh` carrying a
      // `trap '... exit 130' INT; sleep N` body, we surface the trap
      // body's effect (exit 130 + the trap echo) so cross-equipment
      // signal-relay tests stay coherent without an event-loop.
      case 'timeout': return this.runTimeout(args, stdin, outputPiped);

      case 'nohup': return this.runNohup(args, stdin, outputPiped);

      // `truncate` lives in `commands/fs/Truncate.ts` as a `LinuxCommand`;
      // this case only routes to it, so there is one implementation.
      case 'truncate': return runTruncate(this.forCommands(), args);
      case 'dd': return runDd(this.forCommands(), args, stdin);
      case 'fallocate': return runFallocate(this.forCommands(), args);
      case 'sync': return asDispatch(runSync(c, args));
      // kill — send signal via process manager
      case 'kill': {
        this.publishSyscall('kill');
        const r = cmdKill(args, this.processCmdContext());
        return r;
      }
      case 'pkill': {
        const r = cmdPkill(args, this.processCmdContext());
        return r;
      }
      case 'killall': {
        const r = cmdKillall(args, this.processCmdContext());
        return r;
      }
      case 'pgrep': {
        const r = cmdPgrep(args, this.processCmdContext());
        return r;
      }
      case 'pstree': return runPstree(args, this.processCmdContext());
      case 'pidof': {
        const r = cmdPidof(args, this.processCmdContext());
        return r;
      }

      // Priorities / scheduling — set with one cmd, read back with another
      case 'nice':
      case 'chrt':
      case 'ionice':
      case 'taskset':
      case 'choom':
      case 'prlimit':
        return this.runProcessTool(cmd, args, stdin, outputPiped);
      case 'renice': return asDispatch(runRenice(args, this.processToolHost(() => this.toolProcess([cmd, ...args]).process)));
      case 'setsid': return this.runSetsid(args, stdin, outputPiped);
      case 'flock': return this.runFlock(args, stdin, outputPiped);

      // ps — process listing backed by ProcessManager

      // date, uptime, uname, tty, runlevel, hostnamectl — system info
      case 'wall': return asDispatch(runWall(args, this.wallHost(stdin)));
      case 'expiry': return this.runExpiryTool(args);
      case 'unix_chkpwd':
      case 'pam_extrausers_chkpwd': return this.runChkpwdHelper(cmd, args, stdin);
      case 'tty': {
        // `not a tty` (exit 1) when running without a controlling terminal —
        // e.g. ssh exec-mode without -t. The SSH client overlays SSH_NO_TTY=1.
        if (this._cmdEnv?.['SSH_NO_TTY'] === '1' || this.env.get('SSH_NO_TTY') === '1') {
          return { output: args.some((a) => /^-[a-z]*s|^--(silent|quiet)$/.test(a)) ? '' : 'not a tty', exitCode: 1 };
        }
        return { output: args.some((a) => /^-[a-z]*s|^--(silent|quiet)$/.test(a)) ? '' : cmdTty(this.ttyDevice.name), exitCode: 0 };
      }
      case 'runlevel': return { output: cmdRunlevel(this.isServer), exitCode: 0 };

      // true/false
      case 'true': return { output: '', exitCode: 0 };
      case 'false': return { output: '', exitCode: 1 };

      // ── System administration commands ──────────────────────────────
      case 'systemctl': {
        const powerVerb = parseSystemctlPowerVerb(args);
        if (powerVerb !== null) return asDispatch(runSystemctlPower(powerVerb, this.powerCommandHost()));
        const command = this.unitCommand(args);
        const editing = command.matched ? parseUnitEditArguments(command.args) : null;
        if (editing !== null) return this.runUnitEditor(editing);
        return runExpandedCommand(command, this.systemdPalette(outputPiped).normal !== '', (words) => this.withSysvScripts(words, (native) => this.asManagerClient(native, (allowed) => (allowed[0] === 'import-environment'
          ? this.importManagerEnvironment(allowed.slice(1).filter((word) => !word.startsWith('-')))
          : asDiagnostic(allowed[0], this.systemctl(allowed, !c.isPiped, this.systemdPalette(outputPiped)))))));
      }
      case 'service': {
        if (args.length === 1 && args[0] === '--status-all') {
          return asDispatch(serviceStatusAll({
            expand: (pattern) => this.vfs.globExpand(pattern, '/'),
            isExecutable: (path) => this.isExecutableFile(path),
            run: (command) => this.executeChild(command),
          }));
        }
        const invocation = serviceInvocation(args, this.serviceWrapperHost());
        if ('argv' in invocation) return this.dispatchFromInterpreter([...invocation.argv], this._cmdEnv, false, c.isPiped, undefined);
        return { output: '', stderr: invocation.stderr, exitCode: invocation.exitCode };
      }
      case 'reboot':
      case 'poweroff':
      case 'halt': return asDispatch(runHalt(cmd, args, this.powerCommandHost()));
      case 'shutdown': return asDispatch(runShutdown(args, this.powerCommandHost()));
      case 'df': return asDispatch(cmdDf({ ...c, mounts: this.mountTable.list(), storage: this.hardware.storage }, args));
      case 'du': return asDispatch(runDu(c, args, stdin));
      case 'free': return { output: cmdFree(args, this.hardware.memory), exitCode: 0 };
      case 'vmstat': return cmdVmstat(args, {
        pm: this.processMgr,
        memory: this.hardware.memory,
        formatTime: (format) => this.localTimeText(format),
      });
      case 'mpstat': return cmdMpstat(args, {
        pm: this.processMgr,
        cpu: this.hardware.cpu,
        kernel: this.identity.kernel,
        hostname: kernelHostname(this.vfs),
        now: () => this.simulatedDate(),
      });
      case 'pidstat': return cmdPidstat(args, {
        pm: this.processMgr,
        cpu: this.hardware.cpu,
        memory: this.hardware.memory,
        kernel: this.identity.kernel,
        hostname: kernelHostname(this.vfs),
        now: () => this.simulatedDate(),
      });
      case 'iostat': return cmdIostat(args, {
        pm: this.processMgr,
        cpu: this.hardware.cpu,
        storage: this.hardware.storage,
        kernel: this.identity.kernel,
        hostname: kernelHostname(this.vfs),
        now: () => this.simulatedDate(),
      });
      case 'exportfs': return this.handleExportfs(args);
      case 'showmount': return this.handleShowmount(args);
      case 'mount': return this.handleMount(args);
      case 'umount': return this.handleUmount(args);
      case 'findmnt': return this.handleFindmnt(args);
      case 'top': return runTop(args, this.processCmdContext());
      case 'htop': return { output: cmdTop(args, this.processCmdContext()), exitCode: 0 };

      // ── Network commands ────────────────────────────────────────────
      // `ifconfig` and `curl` are intentionally NOT cased here: both have
      // `needsNetworkContext: true` in the registry, so leaving them out
      // lets `default:` route through `_registryCommandHook` — the same
      // registry implementation the typed/async path already uses (audit
      // 05, constat A8). A `case` here used to shadow that hook with a
      // second, independently-drifted implementation that only a script
      // (`bash script.sh`) could reach.
      case 'dstat': {
        const parsed = parseDstatArgs(args);
        if (parsed.showHelp) return { output: DSTAT_USAGE, exitCode: 0 };
        if (parsed.showVersion) return { output: DSTAT_VERSION, exitCode: 0 };
        if (parsed.listStats) return { output: DSTAT_LISTING, exitCode: 0 };
        if (parsed.parseError) return { output: parsed.parseError, exitCode: 1 };
        return { output: '', exitCode: 0 };
      }

      // ── Miscellaneous common commands ────────────────────────────────
      case 'mkfs.ext4':
      case 'mkfs.xfs':
      case 'mkfs.btrfs':
      case 'mkfs':
        return { output: `${cmd} ${args.join(' ')}\nWriting superblocks and filesystem accounting information: done`, exitCode: 0 };
      case 'lvdisplay': case 'vgdisplay': case 'pvdisplay':
        return { output: `  No volume groups found`, exitCode: 0 };
      case 'lsof': return this.cmdLsof(args);
      case 'lslocks': return asDispatch(runLslocks(args, this.lslocksHost()));
      case 'file': return asDispatch(runFile(this.fileHost(), args, stdin));
      case 'diff': {
        const standardInput = { type: 'file' as const, mtimeMs: this.simulatedDate().getTime() };
        const compared = cmdDiff({
        readFile: (p) => (p === '-' ? stdin ?? '' : this.fileAccess().readFile(p)),
        readRefusal: (p) => (p === '-' ? null : this.fileAccess().readRefusal(p)),
        normalizePath: (p, cwd) => (p === '-' ? p : this.fileAccess().normalizePath(p, cwd)),
        stat: (p) => {
          if (p === '-') return standardInput;
          const node = this.fileAccess().resolveInode(p);
          if (!node) return null;
          return { type: node.type === 'directory' ? 'directory' : node.type === 'file' ? 'file' : 'other', mtimeMs: node.mtime };
        },
        lstat: (p) => {
          if (p === '-') return standardInput;
          const node = this.fileAccess().lstat(p);
          if (!node) return null;
          return { type: node.type === 'directory' ? 'directory' : node.type === 'file' ? 'file' : node.type === 'symlink' ? 'symlink' : 'other', mtimeMs: node.mtime };
        },
        linkTarget: (p) => { const node = this.fileAccess().lstat(p); return node && node.type === 'symlink' ? this.fileAccess().linkTarget(node) : null; },
        now: () => this.simulatedDate().getTime(),
        list: (p) => this.fileAccess().listDirectory(p)?.map((entry) => entry.name) ?? null,
        formatTime: (ms) => formatStatTime(ms, this.localZone()),
      }, this.cwd, args, { isTerminal: c.color === true, term: this.environmentOfCommand().TERM ?? '' });
        return compared.exitCode === 2 ? { output: '', stderr: compared.output, exitCode: 2 } : { ...compared, stderr: compared.warning ?? '' };
      }
      case 'tar': return cmdTar({ ...this.archiveCtx(), stdin }, args);
      case 'gzip': return cmdGzip({ ...this.archiveCtx(), stdin }, args, 'gzip');
      case 'gunzip': return cmdGzip({ ...this.archiveCtx(), stdin }, args, 'gunzip');
      case 'zcat': return cmdGzip({ ...this.archiveCtx(), stdin }, args, 'zcat');
      case 'zgrep': case 'zegrep': case 'zfgrep': return this.runZgrep(cmd, args, stdin);
      case 'zip': return cmdZip(this.archiveCtx(), args);
      case 'unzip': return cmdUnzip(this.archiveCtx(), args);
      // `scp`/`sftp` ne sont plus ici : ce sont des commandes du registre,
      // servies par le pont asynchrone, donc par une vraie session. Une
      // sonde `throw` posée dans ce `case` n'a été atteinte par AUCUN des
      // 30 642 cas de la suite — le repli était mort, et il rendait une
      // copie de VFS à VFS qui ne traversait pas le câble. Elles suivent
      // désormais la règle des autres commandes asynchrones (`ping`,
      // `curl`) : hors du pont, le registre les déclare introuvables au
      // lieu d'en servir une version infidèle.
      case 'telnet':
        return this.runTelnetClient(args);
      case 'ssh-keyscan': return this.runSshKeyscan(args, stdin);
      case 'ssh-keygen':  return this.runSshKeygen(args, stdin);
      case 'xargs': {
        const r = runXargs(args, stdin, {
          run: (argv) => {
            const refused = this.execvpErrno(argv[0]);
            if (refused !== null) return { output: '', exitCode: refused === 'ENOENT' ? 127 : 126, execErrno: refused };
            const closed = this.runClosed(argv, isSudo);
            return { output: closed.stdout, stderr: closed.stderr, exitCode: closed.exitCode };
          },
          readFile: (path) => this.readForUser(path),
          readRefusal: (path) => this.fileAccess().readRefusal(this.vfs.normalizePath(path, this.cwd)),
        });
        return { output: r.stdout, exitCode: r.exitCode, stderr: r.stderr } as { output: string; exitCode: number };
      }
      // alias / unalias / type / set / unset / declare / local / readonly
      // are shell builtins resolved inside the bash interpreter; they only
      // reach this dispatcher when the interpreter is bypassed.
      case 'tput': {
        const result = runTput(args, this.windowSize, this.commandEnvironment().TERM, stdin);
        return { output: result.stdout, exitCode: result.exitCode, stderr: result.stderr } as { output: string; exitCode: number };
      }
      case 'set':
      case 'unset':
      case 'declare':
      case 'local':
      case 'readonly':
      case 'shopt':
      case 'enable':
      case 'compopt':
      case 'complete':
        return { output: '', exitCode: 0 };
      case 'stty': {
        const result = runStty(args, this.sttyHost(stdin === undefined && this.runsOnTerminal(), outputPiped));
        return { output: result.stdout, exitCode: result.exitCode, stderr: result.stderr } as { output: string; exitCode: number };
      }
      case 'printf': return asDispatch(runPrintf(args));
      case 'seq': {
        return asDispatch(runSeq(args));
      }
      case 'od': {
        return asDispatch(runOd(args, coreutilsIO(c, stdin)));
      }
      case 'start-stop-daemon': return asDispatch(runStartStopDaemon(this, args));
      case 'update-alternatives': return asDispatch(runUpdateAlternatives(this, args, stdin));
      case 'update-rc.d': return asDispatch(runUpdateRcd(this, args));
      case 'getopt': return asDispatch(runGetopt(args, this.environmentOfCommand()));
      case 'rev': return asDispatch(runRev(args, coreutilsIO(c, stdin)));
      case 'md5sum': case 'sha1sum': case 'sha224sum': case 'sha256sum': case 'sha384sum': case 'sha512sum': case 'b2sum':
        return asDispatch(runChecksum(cmd, args, coreutilsIO(c, stdin)));
      case 'basename': return asDispatch(runBasename(args));
      case 'dirname': return asDispatch(runDirname(args));

      // Non-interactive fallbacks for commands the GUI normally routes to
      // overlays (editors) or sub-shells (Oracle CLIs). When invoked via
      // SSH there is no TTY, so these commands behave like their batch
      // counterparts: silent for editors, version banners for CLIs.
      case 'nano':
      case 'vi':
      case 'vim': {
        let target: string | undefined;
        if (cmd === 'nano') {
          const invocation = parseNanoCommandLine(args, cmd);
          if (invocation.kind === 'print') return { output: invocation.stdout, exitCode: 0 };
          if (invocation.kind === 'fail') return { output: [invocation.stderr, invocation.stdout].filter((part) => part !== '').join('\n'), exitCode: 1 };
          const host = this.editorHost();
          const rc = applyRcfiles(host, invocation);
          if (rc.failure !== null) return { output: rc.failure, exitCode: 1 };
          const operating = rc.settings.operatingdir;
          if (operating !== null && operatingDirectoryRoot(host, operating) === null) return { output: invalidOperatingDirectoryMessage(operating), exitCode: 1 };
          target = invocation.files[0]?.path;
        } else {
          target = args.find((a) => !a.startsWith('-'));
        }
        // `nano file` opens (or creates) the file in the editor. In batch
        // mode we honour the "create if missing" behaviour so that
        // subsequent SSH commands can write to it.
        if (target) {
          const abs = this.vfs.normalizePath(target, this.cwd);
          if (!this.vfs.exists(abs)) {
            this.vfs.writeFile(abs, '', this.userMgr.currentUid, this.userMgr.currentGid, this.umask);
          }
        }
        return { output: '', exitCode: 0 };
      }
      case 'sqlplus': {
        if (asksForVersion(args)) return { output: `${SQLPLUS_VERSION_BANNER.join('\n')}\n`, exitCode: 0 };
        // Oracle Server profile: actually boot the instance the first
        // time sqlplus is invoked, so ps -ef shows ora_pmon/ora_smon
        // and lsnrctl status can read the listener state.
        if (this._oracleBootstrap) {
          const run = this._oracleBootstrap(args, stdin);
          if (run !== null) return { output: run.output, exitCode: run.exitCode };
        }
        return {
          output:
            'SQL*Plus: Release 19.0.0.0.0 - Production\n\n' +
            'ERROR:\nORA-12162: TNS:net service name is incorrectly specified\n\n' +
            'SP2-0157: unable to CONNECT to ORACLE after 3 attempts, exiting SQL*Plus',
          exitCode: 1,
        };
      }
      case 'lsnrctl': {
        if (this.isServer && this._oracleListener) {
          return this._oracleListener(args, stdin);
        }
        return { output: 'LSNRCTL: command not found on this host', exitCode: 1 };
      }
      case 'rman': {
        if (this.isServer && this._oracleRman) {
          const run = this._oracleRman(args, stdin);
          if (run !== null) return run;
        }
        return {
          output: `${RMAN_RELEASE_LINE}\n`,
          exitCode: 0,
        };
      }
      case 'tnsping': {
        if (this._oracleTnsping) return this._oracleTnsping(args);
        const target = args[0] || '';
        return {
          output:
            `TNS Ping Utility for Linux: Version 19.0.0.0.0 - Production\n` +
            (target ? `TNS-03505: Failed to resolve name "${target}"` : ''),
          exitCode: target ? 1 : 0,
        };
      }
      case 'sqlldr':
      case 'expdp':
      case 'impdp':
      case 'dgmgrl':
      case 'adrci':
      case 'opatch':
      case 'datapatch':
      case 'dbv': {
        if (this.isServer && this._oracleUtil) {
          const output = this._oracleUtil(cmd, args, stdin);
          if (typeof output === 'string') return { output, exitCode: /ORA-\d|error/i.test(output) ? 1 : 0 };
          if (output !== null) return output;
        }
        return { output: `${cmd}: command not found`, exitCode: 127 };
      }
      case 'orapki': {
        return runOrapki(args, this.oracleWalletHost(), stdin);
      }
      case 'mkstore':
        return runMkstore(args, this.oracleWalletHost(), stdin);
      case 'oerr':
        return oraclePlatform().runOerr(args, (name) => this.commandEnvironment()[name]);
      case 'orapwd':
        return runOrapwd(args, this.oracleClientFiles(), stdin);
      case 'dbca':
        return {
          output: `${cmd}: interactive Oracle utility — non-interactive batch mode not supported in this simulator`,
          exitCode: 0,
        };

      case 'readlink': return asDispatch(runReadlink(c, args));
      case 'realpath': return asDispatch(runRealpath(c, args));
      case 'ps': return runPsCommand({ executor: this, outputPiped: c.isPiped }, args);
      case 'mktemp': {
        const result = runMktemp(this.forCommands(), args, (name) => this.commandEnvironment()[name]);
        return { output: result.output, exitCode: result.exitCode, ...(result.stderr === undefined ? {} : { stderr: result.stderr, interleaved: result.interleaved }) };
      }

      default: {
        // Check if it's an executable script (./script.sh or /path/to/script)
        const script = cmd.includes('/') ? cmd : this.pathScript(cmd);
        if (script !== null) {
          const absPath = this.vfs.normalizePath(script, this.cwd);
          const files = this.fileAccess();
          if (!files.exists(absPath)) {
            const absence = files.absenceOf(absPath);
            return { output: `${script}: ${absence}`, exitCode: absence === strerror('ENOENT') ? 127 : 126 };
          }
          if (this.vfs.getType(absPath) === 'directory') return { output: `${script}: Is a directory`, exitCode: 126 };
          const startup = this.directScriptStartup(absPath, script);
          const commandLine = [startup.interpreter, absPath, ...args].join(' ');
          return this.runScriptProcess(commandLine, (identity, bridge) =>
            LinuxCommandExecutor.withPreamble({ output: startup.warning, stderr: startup.warning },
              runScript(c, script, args, bridge, this.aliases, this.functions, 'direct', { ...identity, stdin: this.scriptInput(stdin) }, this.buildIOContext(), startup.variables)), undefined, basenameOf(absPath));
        }

        // `stdin` was popped off `args` above for the switch cases here that
        // consume it directly (`cat`, …). Hand it to the registry through
        // the channel `LinuxCommand` now declares, and let the hook decide
        // what to do with it: a command that says `readsStdin` gets it as a
        // parameter, one that doesn't gets it re-appended as the trailing
        // word it used to arrive as.
        const registryResult = this._registryCommandHook?.(cmd, args, stdin, c.isPiped, this.takeWordTyped(cmd));
        if (registryResult) return registryResult;

        return { output: `${cmd}: command not found`, exitCode: 127 };
      }
    }
  }

  /**
   * Le refus d'`at`, ou rien. Les trois noms — `at`, `atq`, `atrm` —
   * consultent les mêmes fichiers et nomment chacun leur propre appel.
   */
  handleCrontab(args: string[], stdin?: string): { output: string; exitCode: number; stderr?: string } {
    let targetUser = this.userMgr.currentUser;
    let explicitUser = false;
    let op: 'list' | 'remove' | 'install' | 'edit' | null = null;
    let fileArg: string | null = null;

    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '-u') { targetUser = args[++i] ?? ''; explicitUser = true; }
      else if (a === '-l') op = 'list';
      else if (a === '-r' || a === '-i') op = 'remove';
      else if (a === '-e') op = 'edit';
      else if (a === '-') { op = 'install'; fileArg = '-'; }
      else if (!a.startsWith('-')) { op = 'install'; fileArg = a; }
    }

    if (explicitUser && !this.userMgr.getUser(targetUser)) {
      return { output: `crontab: user '${targetUser}' unknown`, exitCode: 1 };
    }
    if (!cronAllowed(targetUser, this.vfs)) {
      this.logCrontab('AUTH', 'crontab command not allowed');
      return { output: cronDenialMessage(this.userMgr.currentUser), exitCode: 1 };
    }

    if (op === 'list') {
      this.logCrontab('LIST', targetUser);
      const noHeader = this._cmdEnv?.['CRONTAB_NOHEADER'] ?? this.env.get('CRONTAB_NOHEADER') ?? '';
      const content = this.crontabOf(targetUser, noHeader.toUpperCase().startsWith('N'));
      if (content === null) return { output: `no crontab for ${targetUser}`, exitCode: 1 };
      return { output: content.replace(/\n$/, ''), exitCode: 0 };
    }
    if (op === 'remove') {
      if (this.vfs.readFile(`${CRONTABS_DIRECTORY}/${targetUser}`) === null) return { output: `no crontab for ${targetUser}`, exitCode: 1 };
      this.removeCrontab(targetUser);
      return { output: '', exitCode: 0 };
    }
    if (op === 'edit') {
      // Hors terminal — un tube, un script — il n'y a pas d'éditeur à
      // ouvrir, et le vrai crontab ne se tait pas pour autant : il dit
      // que l'éditeur a échoué, en le nommant. Mesuré avec une entrée
      // standard qui n'est pas un terminal. La vraie édition, elle, se
      // fait dans `LinuxTerminalSession.tryCrontabEdit`.
      const editor = this._cmdEnv?.['VISUAL'] || this._cmdEnv?.['EDITOR']
        || this.env.get('VISUAL') || this.env.get('EDITOR') || '/usr/bin/sensible-editor';
      return { output: `crontab: "${editor}" exited with status 1`, exitCode: 1 };
    }
    if (op === 'install') {
      let content: string | null;
      if (fileArg === '-') {
        content = stdin ?? '';
      } else {
        content = this.readForUser(fileArg!);
        if (content === null) return { output: '', stderr: `${fileArg}: ${this.fileAccess().readRefusal(this.vfs.normalizePath(fileArg!, this.cwd)) ?? 'No such file or directory'}\n`, exitCode: 1 };
      }
      // Une ligne fautive fait tout refuser : le vrai crontab n'installe
      // pas la moitié d'un fichier, et laisse en place celui d'avant.
      const refus = validateCrontabContent(content, fileArg === '-' ? '-' : fileArg!);
      if (refus.length > 0) return { output: refus.join('\n'), exitCode: 1 };
      const failure = this.installCrontab(content, targetUser, fileArg!);
      return failure === null ? { output: '', exitCode: 0 } : { output: failure, exitCode: 1 };
    }
    return { output: 'usage: crontab [-u user] file\n       crontab [-u user] [-i] {-e | -l | -r}', exitCode: 1 };
  }

  /**
   * Le crontab d'un utilisateur, tel qu'il est sur le disque. C'est la
   * seule copie qui compte : `SystemCron` lit ce fichier pour décider
   * quoi exécuter, donc `crontab -l` doit le lire aussi — sans quoi un
   * `vim` sur le spool ferait tourner une tâche que `-l` ne montre pas.
   */
  crontabOf(user: string, keepHeader = false): string | null {
    const raw = this.vfs.readFile(`${CRONTABS_DIRECTORY}/${user}`);
    if (raw === null) return null;
    if (keepHeader) return raw;
    const lines = raw.split('\n');
    let skipped = 0;
    while (skipped < CRONTAB_HEADER_LINES && skipped < lines.length - 1 && lines[skipped].startsWith('#')) skipped++;
    return lines.slice(skipped).join('\n');
  }

  logCrontab(event: string, detail: string): void {
    this.logMgr.logDaemon('crontab', `(${this.userMgr.currentUser}) ${event} (${detail})`, undefined, undefined, 'info', 'cron');
  }

  installCrontab(content: string, user: string, source: string): string | null {
    const spoolGroup = this.userMgr.getGroup(CRONTAB_GROUP)?.gid ?? 0;
    this.vfs.mkdirp(CRONTABS_DIRECTORY, 0o1730, 0, spoolGroup);
    const staged = createTemporaryFile(this.vfs, `${CRONTABS_DIRECTORY}/tmp.XXXXXX`, '', '/', { uid: 0, gid: spoolGroup });
    if (staged.error !== null) return `${CRONTABS_DIRECTORY}/: mkstemp: ${staged.error}`;
    const tab = `${CRONTABS_DIRECTORY}/${user}`;
    const installedOn = formatCtime(this.simulatedDate(), this.localZone());
    const header = `# DO NOT EDIT THIS FILE - edit the master and reinstall.\n# (${source} installed on ${installedOn})\n# (Cron version -- ${CRONTAB_RCSID})\n`;
    if (!this.vfs.writeFile(staged.path, header + (content.endsWith('\n') ? content : content + '\n'), 0, spoolGroup, 0o077)) {
      this.vfs.deleteFile(staged.path);
      return `crontab: ${staged.path}: No space left on device`;
    }
    this.vfs.chown(staged.path, this.userMgr.getUser(user)?.uid ?? 0, spoolGroup);
    this.vfs.chmod(staged.path, 0o600);
    if (!this.vfs.rename(staged.path, tab)) {
      this.vfs.deleteFile(staged.path);
      return `crontab: ${tab}: rename: Operation not permitted`;
    }
    this.logCrontab('REPLACE', user);
    return null;
  }

  removeCrontab(user: string): void {
    this.logCrontab('DELETE', user);
    this.vfs.deleteFile(`${CRONTABS_DIRECTORY}/${user}`);
  }

  private handleSendmail(program: string, args: string[], stdin?: string): { output: string; stderr?: string; exitCode: number } {
    if (this.mailSubmission === null) return this.handleMail(args, stdin);
    const { currentUser: name, currentUid: uid } = this.userMgr;
    return runSendmail(program, args, stdin ?? '', { name, uid, fullName: this.fullNameOf(uid) }, this.mailSubmission);
  }

  private fullNameOf(uid: number): string {
    return (this.userMgr.getUserByUid(uid)?.gecos ?? '').split(',')[0];
  }

  handleMail(args: string[], stdin?: string): { output: string; exitCode: number } {
    const parsed = parseMailArgs(args);
    const hostname = kernelHostname(this.vfs);
    if (parsed.readMode) {
      const mailbox = this.vfs.readFile(`/var/mail/${this.userMgr.currentUser}`) ?? '';
      return { output: formatMailboxSummary(parseMailbox(mailbox)), exitCode: 0 };
    }
    const deps: MailCommandDeps = {
      vfs: this.vfs,
      hostname,
      senderUser: this.userMgr.currentUser,
      senderUid: this.userMgr.currentUid,
      senderGid: this.userMgr.currentGid,
      isLocalRecipient: (address) => {
        const at = address.indexOf('@');
        if (at === -1) return true;
        return address.slice(at + 1).toLowerCase() === hostname.toLowerCase();
      },
      resolveRecipientOwner: (localPart) => {
        const entry = this.userMgr.getUser(localPart);
        return entry ? { uid: entry.uid, gid: entry.gid } : undefined;
      },
    };
    const body = stdin !== undefined ? stdin.replace(/\r?\n$/, '') : '';
    if (this.mailSubmission?.isRunning() === true) {
      const { currentUser: sender, currentUid: uid } = this.userMgr;
      this.mailSubmission.submit(uid, {
        sender, fullName: this.fullNameOf(uid), recipients: parsed.recipients,
        lines: [`To: ${parsed.recipients.join(', ')}`, ...(parsed.subject === undefined ? [] : [`Subject: ${parsed.subject}`]), '', ...body.split('\n')],
      });
      return { output: '', exitCode: 0 };
    }
    sendMail(deps, parsed.recipients, parsed.subject, body);
    return { output: '', exitCode: 0 };
  }


  private static readonly RUN_PARTS_USAGE =
    "Usage: run-parts [OPTION...] DIRECTORY\n" +
    "Options:\n" +
    "  --test          print the names of the scripts which would be run, but don't run them\n" +
    "  --list          print the names of all valid files, don't run them\n" +
    "  --verbose       print script names before running them\n" +
    "  --report        only output the stderr of the scripts that produced output\n" +
    "  --reverse       reverse the scripts' execution order\n" +
    "  --exit-on-error exit as soon as a script returns a non-zero exit code\n" +
    "  --umask=UMASK   sets umask to UMASK before running the scripts\n" +
    "  --arg=ARGUMENT  pass ARGUMENT to the scripts (may be repeated)\n" +
    "  --regex=PATTERN validate filenames against custom PATTERN\n" +
    "  --help          display this help and exit\n" +
    "  --version       output version information and exit";

  /**
   * Faithful Debian/LSB `run-parts(8)`.
   *
   * Each valid, executable script in DIRECTORY is run in its own child
   * (distinct $$, /dev/null stdin, the run-parts umask, and the inherited
   * environment) — mirroring the real binary which `fork`+`exec`s every
   * part. The filename ruleset is the LSB one (`[a-zA-Z0-9_-]+`, no dots
   * so `*.dpkg-old`/`*.swp` are skipped) unless overridden by `--regex`.
   */
  /**
   * Shared flag-parsing/validation core of `run-parts`, factored out so the
   * synchronous {@link handleRunParts} and its async twin
   * {@link handleRunPartsAsync} can never silently diverge on option
   * handling. Returns either a terminal `result` (usage/error/`--list`/
   * `--test` output — nothing left to execute) or an `execute` plan with
   * everything the two execution loops need.
   */
  private parseRunPartsInvocation(
    args: string[],
  ):
    | { kind: 'result'; output: string; exitCode: number }
    | {
        kind: 'execute';
        entries: { name: string; inode: INode }[];
        absDir: string;
        scriptArgs: string[];
        umaskOverride: number | null;
        childEnv: Record<string, string>;
        verbose: boolean;
        report: boolean;
        exitOnError: boolean;
      } {
    const USAGE = LinuxCommandExecutor.RUN_PARTS_USAGE;
    const invalid = (msg: string) => ({ kind: 'result' as const, output: `run-parts: ${msg}`, exitCode: 1 });

    let test = false, list = false, reverse = false, verbose = false, report = false, exitOnError = false, lsbNames = false;
    const scriptArgs: string[] = [];
    let umaskOverride: number | null = null;
    let regexSrc: string | null = null;
    let dirArg: string | null = null;

    // Options must precede the single DIRECTORY operand, exactly like the
    // real getopt-based parser (no permutation: a flag after the path is
    // an error).
    const valueFor = (inline: string | null, i: { v: number }, opt: string): string | null => {
      if (inline !== null) return inline;
      if (i.v + 1 >= args.length) return null;
      return args[++i.v];
    };

    const idx = { v: 0 };
    for (; idx.v < args.length; idx.v++) {
      const tok = args[idx.v];
      if (dirArg !== null) {
        return invalid(`invalid argument '${tok}' (DIRECTORY must be the last argument)`);
      }
      if (tok === '--') { continue; }
      if (tok.startsWith('--')) {
        const eq = tok.indexOf('=');
        const key = eq === -1 ? tok : tok.slice(0, eq);
        const inline = eq === -1 ? null : tok.slice(eq + 1);
        switch (key) {
          case '--test': test = true; break;
          case '--list': list = true; break;
          case '--reverse': reverse = true; break;
          case '--lsbsysinit': lsbNames = true; break;
          case '--verbose': verbose = true; break;
          case '--report': report = true; break;
          case '--exit-on-error': exitOnError = true; break;
          case '--help': return { kind: 'result', output: USAGE, exitCode: 0 };
          case '--version': return { kind: 'result', output: 'run-parts (Ubuntu Sandbox) 5.0', exitCode: 0 };
          case '--arg': {
            const v = valueFor(inline, idx, 'arg');
            if (v === null) return invalid("option '--arg' requires an argument");
            scriptArgs.push(v);
            break;
          }
          case '--umask': {
            const v = valueFor(inline, idx, 'umask');
            if (v === null) return invalid("option '--umask' requires an argument");
            const m = parseRunPartsUmask(v);
            if (m === null) return invalid(`invalid umask value: ${v}`);
            umaskOverride = m;
            break;
          }
          case '--regex': {
            const v = valueFor(inline, idx, 'regex');
            if (v === null) return invalid("option '--regex' requires an argument");
            regexSrc = v;
            break;
          }
          default:
            return invalid(`invalid option -- '${key.replace(/^--/, '')}'`);
        }
      } else if (tok.startsWith('-') && tok !== '-') {
        // Short option cluster (-tv, -a value, …). Unknown letters abort
        // with the usage banner, like the real binary.
        const letters = tok.slice(1).split('');
        for (let li = 0; li < letters.length; li++) {
          switch (letters[li]) {
            case 't': test = true; break;
            case 'l': list = true; break;
            case 'v': verbose = true; break;
            case 'r': report = true; break;
            case 'a': {
              const v = valueFor(null, idx, 'arg');
              if (v === null) return invalid("option requires an argument -- 'a'");
              scriptArgs.push(v);
              break;
            }
            case 'h': return { kind: 'result', output: USAGE, exitCode: 0 };
            default:
              return { kind: 'result', output: `run-parts: invalid option -- '${letters[li]}'\n${USAGE}`, exitCode: 1 };
          }
        }
      } else {
        dirArg = tok;
      }
    }

    if (list && test) return invalid('invalid usage: --list and --test are mutually exclusive');

    if (dirArg === null) {
      // No operand at all → bare usage; an operand that was swallowed by a
      // preceding option leaves nothing to run.
      return { kind: 'result', output: `run-parts: error: missing operand\n${USAGE}`, exitCode: 1 };
    }

    // Resolve and validate DIRECTORY (follows symlinks like the real tool).
    // Relative paths are resolved against the interpreter's live PWD — which
    // a preceding `cd` in the same command line has already updated (the
    // executor's own this.cwd only catches up after the line completes).
    const baseCwd = this._cmdEnv?.['PWD'] ?? this.cwd;
    const absDir = this.vfs.normalizePath(dirArg, baseCwd);
    const dirInode = this.vfs.resolveInode(absDir);
    if (!dirInode) {
      return { kind: 'result', output: `run-parts: failed to open directory ${dirArg}: ${this.absenceReason(absDir)}`, exitCode: 1 };
    }
    if (dirInode.type !== 'directory') {
      return { kind: 'result', output: `run-parts: ${dirArg}: Not a directory`, exitCode: 1 };
    }
    if (!this.checkPermission(dirInode, 'r') || !this.checkPermission(dirInode, 'x')) {
      return { kind: 'result', output: `run-parts: failed to open directory ${dirArg}: Permission denied`, exitCode: 1 };
    }

    // Compile the filename filter once. A bad --regex is a hard error.
    let isValidName: (name: string) => boolean;
    try {
      const custom = regexSrc === null ? null : new RegExp(`^(?:${regexSrc})$`);
      isValidName = (name) => {
        if (custom !== null) return custom.test(name);
        if (!lsbNames) return CLASSICAL_JOB_NAME.test(name);
        return HIERARCHICAL_JOB_NAME.test(name) ? !DPKG_LEFTOVER.test(name) : TRADITIONAL_JOB_NAME.test(name);
      };
    } catch {
      return { kind: 'result', output: `run-parts: invalid regex: ${regexSrc}`, exitCode: 1 };
    }

    // Display paths keep the caller's spelling of DIRECTORY (relative or
    // absolute), exactly as `run-parts --test ./dir` does.
    const displayBase = dirArg.replace(/\/+$/, '');
    const entries = (this.vfs.listDirectory(absDir) ?? [])
      .filter((e) => e.inode.type !== 'directory' && isValidName(e.name));
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    if (reverse) entries.reverse();

    // --list: every valid filename, executable or not.
    if (list) {
      return { kind: 'result', output: entries.map((e) => `${displayBase}/${e.name}`).join('\n'), exitCode: 0 };
    }

    // --test: only the files that *would* run (valid name + executable).
    if (test) {
      const runnable = entries.filter((e) => {
        const resolved = this.vfs.resolveInode(`${absDir}/${e.name}`);
        return !!resolved && resolved.type !== 'directory'
          && (resolved.permissions & 0o111) !== 0 && this.checkPermission(resolved, 'x');
      });
      return { kind: 'result', output: runnable.map((e) => `${displayBase}/${e.name}`).join('\n'), exitCode: 0 };
    }

    // Execute. Children inherit the invoker's exported environment (the
    // interpreter snapshot carries every `export`ed var plus HOME/USER/PATH);
    // their cwd is the invoker's PWD and never leaks back to the parent.
    const childEnv = { ...(this._cmdEnv ?? this.buildEnvVars()) };
    childEnv['PWD'] = baseCwd;
    return { kind: 'execute', entries, absDir, scriptArgs, umaskOverride, childEnv, verbose, report, exitOnError };
  }

  /**
   * Run the entries from a `parseRunPartsInvocation` execute-plan through
   * the synchronous {@link runPartsRunScript}, honoring `--exit-on-error`
   * and `--verbose`/`--report` output shaping. Shared tail of
   * {@link handleRunParts}.
   */
  private runRunPartsPlan(
    plan: Extract<ReturnType<LinuxCommandExecutor['parseRunPartsInvocation']>, { kind: 'execute' }>,
  ): { output: string; exitCode: number } {
    const { entries, absDir, scriptArgs, umaskOverride, childEnv, verbose, report, exitOnError } = plan;
    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];
    let exitCode = 0;
    for (const e of entries) {
      const absPath = `${absDir}/${e.name}`;
      const resolved = this.vfs.resolveInode(absPath); // follow symlinks
      if (!resolved || resolved.type === 'directory') continue; // broken symlink / dir
      const hasExecBit = (resolved.permissions & 0o111) !== 0;
      if (!hasExecBit) continue; // not marked executable → silently skipped
      if (!this.checkPermission(resolved, 'x')) {
        // The file is a script but this user may not exec it.
        stderrChunks.push(`run-parts: failed to run ${absPath}: Permission denied\n`);
        if (exitOnError) { exitCode = 126; break; }
        continue;
      }

      if (verbose) stderrChunks.push(`${['run-parts: executing', absPath, ...scriptArgs].join(' ')}\n`);
      const r = this.runPartsRunScript(absPath, scriptArgs, umaskOverride, childEnv);
      if (r.stdout) stdoutChunks.push(r.stdout);
      if (r.stderr) stderrChunks.push(r.stderr);
      if (r.exitCode !== 0) {
        stderrChunks.push(`run-parts: ${absPath} exited with return code ${r.exitCode}\n`);
        exitCode = 1;
        if (exitOnError) break;
      }
    }

    // Return fd 1 and fd 2 as separate streams. The interpreter merges
    // them for the terminal but routes each to its own redirection — so
    // `run-parts … 2> err.log` peels off exactly the scripts' stderr, and
    // `--report` (which suppresses stdout) surfaces only that stderr.
    const stderr = stderrChunks.join('');
    const stdout = report ? '' : stdoutChunks.join('');
    return { output: stdout, exitCode, stderr } as { output: string; exitCode: number };
  }

  private xtablesFiles(stdin: string | undefined): XtablesFilePort {
    return {
      privileged: this.holdsCapability('CAP_NET_ADMIN'),
      stamp: { nowMs: simulationNowMs(), zone: this.localZone() },
      stdin: stdin ?? '',
      readFile: (name) => {
        const path = this.vfs.normalizePath(name, this.cwd);
        const refusal = this.openForReadingRefusal(path);
        return refusal === null ? { text: this.vfs.readFile(path) ?? '' } : { error: refusal };
      },
      writeFile: (name, text) => {
        const path = this.vfs.normalizePath(name, this.cwd);
        return this.vfs.writeFile(path, text, this.userMgr.currentUid, this.userMgr.currentGid, this.umask, false, undefined, false)
          ? null : 'No such file or directory';
      },
    };
  }

  private handleRunParts(args: string[]): { output: string; exitCode: number } {
    const plan = this.parseRunPartsInvocation(args);
    if (plan.kind === 'result') return { output: endedLine(plan.output), exitCode: plan.exitCode };
    return this.runRunPartsPlan(plan);
  }

  /**
   * Async twin of {@link handleRunParts} — reached via
   * {@link dispatchMaybeNetwork} on the async path, for the same reason as
   * {@link runBashOrShAsync}/{@link runDirectScriptAsync}: a network command
   * inside one of the directory's scripts must be genuinely awaited instead
   * of silently discarded. Shares {@link parseRunPartsInvocation} with the
   * sync path so flag handling can never diverge.
   */
  private async handleRunPartsAsync(args: string[]): Promise<{ output: string; exitCode: number; stderr?: string }> {
    this.asAuditedProgram(['run-parts', ...args], () => undefined);
    const plan = this.parseRunPartsInvocation(args);
    if (plan.kind === 'result') return { output: endedLine(plan.output), exitCode: plan.exitCode };
    const { entries, absDir, scriptArgs, umaskOverride, childEnv, verbose, report, exitOnError } = plan;
    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];
    let exitCode = 0;
    for (const e of entries) {
      const absPath = `${absDir}/${e.name}`;
      const resolved = this.vfs.resolveInode(absPath); // follow symlinks
      if (!resolved || resolved.type === 'directory') continue; // broken symlink / dir
      const hasExecBit = (resolved.permissions & 0o111) !== 0;
      if (!hasExecBit) continue; // not marked executable → silently skipped
      if (!this.checkPermission(resolved, 'x')) {
        stderrChunks.push(`run-parts: failed to run ${absPath}: Permission denied\n`);
        if (exitOnError) { exitCode = 126; break; }
        continue;
      }

      if (verbose) stderrChunks.push(`${['run-parts: executing', absPath, ...scriptArgs].join(' ')}\n`);
      const r = await this.runPartsRunScriptAsync(absPath, scriptArgs, umaskOverride, childEnv);
      if (r.stdout) stdoutChunks.push(r.stdout);
      if (r.stderr) stderrChunks.push(r.stderr);
      if (r.exitCode !== 0) {
        stderrChunks.push(`run-parts: ${absPath} exited with return code ${r.exitCode}\n`);
        exitCode = 1;
        if (exitOnError) break;
      }
    }

    const stderr = stderrChunks.join('');
    const stdout = report ? '' : stdoutChunks.join('');
    return { output: stdout, exitCode, stderr };
  }

  /**
   * Run one run-parts child in isolation: a fresh $$ pid, /dev/null stdin,
   * the requested umask, and a copy of the exported environment. The
   * child's cwd / env mutations never leak back to the parent shell.
   */
  private runPartsExecRefusal(absPath: string, content: string): { stdout: string; stderr: string; exitCode: number } | null {
    const verdict = execveScript(this.ctx(), content);
    if (verdict.kind === 'script') return null;
    return { stdout: '', stderr: `run-parts: failed to exec ${absPath}: ${strerror(verdict.errno)}\n`, exitCode: 1 };
  }

  runExecutable(path: string, environment: Readonly<Record<string, string>>): { stdout: string; stderr: string; exitCode: number } {
    return this.runIsolatedScript(path, [], null, { ...environment, ...this.environmentOfCommand() });
  }

  runProgramAs(account: ProcessAccount, directory: string, argv: readonly [path: string, ...args: string[]], environment: Readonly<Record<string, string>>): { readonly stdout: string; readonly stderr: string } | { readonly errno: Errno } {
    const leave = this.enterAccount(account, directory);
    try {
      const [path, ...args] = argv;
      const inode = this.vfs.resolveInode(path);
      if (inode === null) return { errno: 'ENOENT' };
      if (inode.type !== 'file' || !this.checkPermission(inode, 'x')) return { errno: 'EACCES' };
      if (shippedCommandAt(path, inode.content) === null) {
        const verdict = execveScript(this.ctx(), this.vfs.readFile(path) ?? '');
        if (verdict.kind !== 'script' && verdict.errno !== 'ENOEXEC') return { errno: verdict.errno };
      }
      this._cmdEnv = { ...environment };
      const { output, stderr } = this.runNonInteractive(() => this.dispatch(path, args, '', false, true));
      return { stdout: output, stderr: stderr ?? '' };
    } finally {
      leave();
    }
  }

  private runPartsRunScript(
    absPath: string,
    scriptArgs: string[],
    umaskOverride: number | null,
    childEnv: Record<string, string>,
  ): { stdout: string; stderr: string; exitCode: number } {
    return this.runIsolatedScript(absPath, scriptArgs, umaskOverride, childEnv);
  }

  private runIsolatedScript(
    absPath: string,
    scriptArgs: string[],
    umaskOverride: number | null,
    childEnv: Record<string, string>,
  ): { stdout: string; stderr: string; exitCode: number } {
    const content = this.vfs.readFile(absPath);
    if (content === null) return { stdout: '', stderr: '', exitCode: 127 };
    const refused = this.runPartsExecRefusal(absPath, content);
    if (refused !== null) return refused;

    const savedUmask = this.umask;
    if (umaskOverride !== null) this.umask = umaskOverride;
    try {
      let scriptResult: ScriptResult = { output: '', exitCode: 0 };
      this.runScriptProcess(`/bin/bash ${absPath}`, (identity, bridge) => {
        scriptResult = runScriptContent(
          content,
          absPath,
          scriptArgs,
          bridge,
          childEnv,
          this.buildIOContext(),
          { ...identity, initialExitCode: 0 },
          this.aliases,
          this.functions,
        );
        return scriptResult;
      });
      return {
        stdout: scriptResult.output ?? '',
        stderr: scriptResult.stderr ?? '',
        exitCode: scriptResult.exitCode ?? 0,
      };
    } finally {
      this.umask = savedUmask;
    }
  }

  /**
   * Async twin of {@link runPartsRunScript}: same isolation (fresh $$ pid,
   * per-child umask/env), but runs through {@link runScriptProcessAsync}/
   * {@link runScriptContentAsync} so a network command in the child script
   * is genuinely awaited instead of silently discarded — see Phase 2 of the
   * SSH wire-fidelity refactor.
   */
  private async runPartsRunScriptAsync(
    absPath: string,
    scriptArgs: string[],
    umaskOverride: number | null,
    childEnv: Record<string, string>,
  ): Promise<{ stdout: string; stderr: string; exitCode: number }> {
    const content = this.vfs.readFile(absPath);
    if (content === null) return { stdout: '', stderr: '', exitCode: 127 };
    const refused = this.runPartsExecRefusal(absPath, content);
    if (refused !== null) return refused;

    const savedUmask = this.umask;
    if (umaskOverride !== null) this.umask = umaskOverride;
    try {
      let scriptResult: ScriptResult = { output: '', exitCode: 0 };
      await this.runScriptProcessAsync(`/bin/bash ${absPath}`, async (identity, bridge) => {
        scriptResult = await runScriptContentAsync(
          content,
          absPath,
          scriptArgs,
          bridge,
          childEnv,
          this.buildIOContext(),
          { ...identity, initialExitCode: 0 },
          this.aliases,
          this.functions,
        );
        return scriptResult;
      });
      return {
        stdout: scriptResult.output ?? '',
        stderr: scriptResult.stderr ?? '',
        exitCode: scriptResult.exitCode ?? 0,
      };
    } finally {
      this.umask = savedUmask;
    }
  }

  // ─── Permission checking ──────────────────────────────────────────

  /** Check if current user has permission (r/w/x) on an inode */
  currentPathActor(): import('./VfsPath').PathActor {
    return this.pathActorOf(this.userMgr.currentUser)
      ?? { uid: this.userMgr.currentUid, gid: this.userMgr.currentGid };
  }

  pathActorOf(username: string): import('./VfsPath').PathActor | null {
    const current = username === this.userMgr.currentUser;
    const entry = current ? undefined : this.userMgr.getUser(username);
    if (!current && entry === undefined) return null;
    const groups = current ? this.userMgr.processGroups() : this.userMgr.getUserGroups(username);
    return {
      uid: current ? this.userMgr.currentUid : entry!.uid,
      gid: current ? this.userMgr.currentGid : entry!.gid,
      gids: groups.map((g) => g.gid),
      user: username,
      groupNames: groups.map((g) => g.name),
    };
  }

  private path(input: string): import('./VfsPath').VfsPath {
    return this.vfs.path(input, this.cwd, this.currentPathActor());
  }

  private checkPermission(inode: INode, mode: 'r' | 'w' | 'x'): boolean {
    const a = this.currentPathActor();
    return this.vfs.checkAccess(inode, mode, a.uid, a.gid, a.gids);
  }

  // ─── su handler ──────────────────────────────────────────────────

  private agentHost(typedLines: string[]): SshAgentHost {
    const cwd = this.cwd;
    const files = this.fileAccess();
    const uid = this.userMgr.currentUid;
    const absolute = (path: string) => this.vfs.normalizePath(path, cwd);
    const socket = this.commandEnvironment().SSH_AUTH_SOCK;
    return {
      agent: this.agentPort(),
      agentUnavailable: socket === undefined || socket === ''
        ? 'Could not open a connection to your authentication agent.'
        : 'Error connecting to agent: No such file or directory',
      reader: { readFile: (path: string) => files.readFile(absolute(path)), readFailure: (path: string) => files.readRefusal(absolute(path)) ?? files.absenceOf(absolute(path)) },
      homeDir: this.sshHomeDir(),
      release: OPENSSH_UBUNTU_22_04,
      privateKeyMode: (path: string) => {
        const inode = this.vfs.resolveInode(absolute(path));
        return inode && inode.uid === uid ? inode.permissions : null;
      },
      typedLine: () => typedLines.shift() ?? null,
    };
  }

  runSshAddAsync(args: string[]): Promise<{ output: string; exitCode: number }> {
    return runSshAddCommand(args.map(word => this.expandTilde(word)), this.agentHost((this._scenarioStdin ?? '').split('\n')));
  }

  sshAddOnTerminal(args: readonly string[]): TerminalProgram | null {
    const expanded = args.map((word) => this.expandTilde(word));
    const host = this.agentHost([]);
    return host.agent !== undefined && sshAddMayAsk(expanded, host)
      ? (terminal) => runSshAddOnTerminal(expanded, host, terminal)
      : null;
  }

  runSshAgentAsync(args: string[]): Promise<{ output: string; exitCode: number }> {
    return runSshAgentCommand(args, {
      release: OPENSSH_UBUNTU_22_04,
      environment: (name) => this.commandEnvironment()[name],
      start: ({ lifetime, socket }) => this.startSshAgent(lifetime, socket),
      kill: (pid) => this.stopSshAgent(pid),
      runWith: async (argv, agent) => {
        const environment = { ...this.commandEnvironment(), SSH_AUTH_SOCK: agent.socket, SSH_AGENT_PID: String(agent.pid) };
        const previous = this._cmdEnv;
        this._cmdEnv = environment;
        try {
          const result = await this.dispatchMaybeNetwork(argv, environment, false, this._scenarioStdin, false);
          return { output: result.output, exitCode: result.exitCode };
        } finally {
          this._cmdEnv = previous;
        }
      },
    });
  }

  private startSshAgent(
    lifetime: number | null, requestedSocket: string | null,
  ): { pid: number; socket: string } | null {
    const process = this.processMgr.spawn({
      command: 'ssh-agent -s', comm: 'ssh-agent', user: this.userMgr.currentUser,
      uid: this.userMgr.currentUid, gid: this.userMgr.currentGid, ppid: 1, tty: '?', cwd: '/',
    });
    const directory = `/tmp/ssh-${agentDirectorySuffix()}`;
    const socket = requestedSocket !== null ? this.vfs.normalizePath(requestedSocket, this.cwd) : `${directory}/agent.${process.pid - 1}`;
    if (requestedSocket === null) this.vfs.mkdirp(directory, 0o700, this.userMgr.currentUid, this.userMgr.currentGid);
    if (!this.vfs.createSocket(socket, 0o600, this.userMgr.currentUid, this.userMgr.currentGid)) {
      this.processMgr.exit(process.pid, 1);
      this.processMgr.reap(process.pid);
      return null;
    }
    this.agentProcesses.start(process.pid, socket, this.userMgr.currentUid, lifetime);
    return { pid: process.pid, socket };
  }

  private stopSshAgent(pid: number): boolean {
    const agent = this.agentProcesses.withPid(pid);
    if (agent === undefined) return false;
    this.agentProcesses.stop(pid);
    this.vfs.deleteFile(agent.socket);
    if (/^\/tmp\/ssh-[A-Za-z0-9]{10}\/agent\.\d+$/.test(agent.socket)) this.vfs.rmdir(agent.socket.replace(/\/agent\.\d+$/, ''));
    if (this.processMgr.get(pid)) {
      this.processMgr.exit(pid, 0);
      this.processMgr.reap(pid);
    }
    return true;
  }

  private readonly forwardedAgents = new Map<string, AgentPort>();
  private nextForwardedAgentPid = 1000;

  bindForwardedAgent(user: string, agent: AgentPort): { readonly path: string; release(): void } {
    const path = `/tmp/ssh-${user}/agent.${this.nextForwardedAgentPid++}`;
    this.forwardedAgents.set(path, agent);
    return { path, release: () => { this.forwardedAgents.delete(path); } };
  }

  agentPort(): AgentPort | undefined {
    const socket = this.commandEnvironment().SSH_AUTH_SOCK;
    if (socket === undefined || socket === '') return undefined;
    const forwarded = this.forwardedAgents.get(socket);
    if (forwarded !== undefined) return forwarded;
    const running = this.agentProcesses.atSocket(socket);
    return running === undefined ? undefined : new LocalAgentPort(running.agent);
  }

  /**
   * Authenticate and switch to the target user for `su`, mirroring real PAM
   * session open/close and the suStack bookkeeping. Shared by the
   * synchronous and the awaited `-c` path.
   */
  private beginSuSession(
    request: SuRequest, stdin?: string,
  ): { ok: true; restore: () => void; messages: string; input: string | undefined } | { ok: false; result: { output: string; exitCode: number; stderr?: string } } {
    const { program, targetUser, loginShell, shell, command } = request;
    if (targetUser === ORACLE_OS_USER) this._oracleProvision?.();
    const user = this.userMgr.getUser(targetUser);
    const refuse = (reason: string): { ok: false; result: { output: string; stderr: string; exitCode: number } } =>
      ({ ok: false, result: { output: '', stderr: `${program}: ${reason}\n`, exitCode: 1 } });
    const chosenGroups = [...(request.group === null ? [] : [request.group]), ...request.supplementaryGroups];
    const unknownGroup = chosenGroups.find((name) => this.userMgr.getGroup(name) === undefined);
    if (unknownGroup !== undefined) return refuse(`group ${unknownGroup} does not exist`);
    if (chosenGroups.length > 0 && this.userMgr.currentUid !== 0) return refuse('only root can specify alternative groups');
    if (!user) return refuse(`user ${targetUser} does not exist or the user entry does not contain all the required fields`);
    if (program === 'runuser' && this.userMgr.currentUid !== 0) return refuse('may not be used by non-root users');

    const previous = { user: this.userMgr.currentUser, uid: this.userMgr.currentUid, gid: this.userMgr.currentGid, cwd: this.cwd, umask: this.umask };
    let input = stdin;
    const typedPassword = (): string => {
      const [password, ...following] = (input ?? '').split('\n');
      input = input === undefined ? undefined : following.join('\n');
      return password;
    };
    const pid = this.logMgr.allocatePid();
    const session = new PamServiceSession(
      this.pam,
      loginShell ? `${program}-l` : program,
      { caller: { uid: previous.uid, euid: 0, loginName: this.loginName() }, identity: { tag: program, pid }, limits: this.shellRlimits() },
      { user: user.username, ruser: previous.user, tty: this.terminalPath() },
    );
    let code: number = program === 'runuser' ? PamReturn.SUCCESS : session.authenticate(typedPassword, true);
    if (program === 'su' && code === PamReturn.SUCCESS) code = session.account();
    const refusal = session.takeLoginMessages().join('');
    if (code !== PamReturn.SUCCESS) {
      session.end();
      this.logMgr.logAuth('su', `FAILED SU (to ${user.username}) ${previous.user} on ${this.terminalName(this.runsOnTerminal()) ?? 'none'}`, pid);
      return { ok: false, result: { output: `${refusal}su: ${pamStrError(code)}`, exitCode: 1 } };
    }

    if (program === 'su') this.logMgr.logAuth('su', `(to ${user.username}) ${previous.user} on ${this.terminalName(this.runsOnTerminal()) ?? 'none'}`, pid);
    session.openSession();
    const messages = session.sessionMessages.join('');

    const effectiveShell = shell ?? user.shell;
    if (shell !== null && !this.vfs.exists(shell)) {
      session.closeSession();
      session.end();
      return { ok: false, result: { output: messages, stderr: `${program}: failed to execute ${shell}: No such file or directory`, exitCode: 127 } };
    }
    const notice = this.nologinNotice(effectiveShell);
    if (notice !== null) {
      session.closeSession();
      session.end();
      return { ok: false, result: { output: `${messages}${notice}`, exitCode: 1 } };
    }

    const startup = this.enterUserShell(user, {
      loginShell, shell: effectiveShell, interactive: command === null && request.operands.length === 0,
      ownSession: command !== null && !request.sameSession && user.uid !== 0, keeps: request.preservesEnvironment ? 'all' : request.keptVariables,
      groups: chosenGroups.length === 0 ? undefined : chosenGroups.flatMap((name) => this.userMgr.getGroup(name)?.gid ?? []),
      pamEnvironment: session.transaction.handle.environmentList(),
      umask: session.sessionUmask,
      limits: session.sessionLimits,
      close: () => {
        session.closeSession();
        session.end();
      },
    });
    return { ok: true, messages: messages + startup, input, restore: () => { this.popSuFrame(); } };
  }

  private nologinNotice(shell: string): string | null {
    if (shell !== '/sbin/nologin' && shell !== '/usr/sbin/nologin') return null;
    return `${this.vfs.readFile('/etc/nologin.txt')?.replace(/\n+$/, '') ?? 'This account is currently not available.'}\n`;
  }

  private loginProgramHost(): LoginHost {
    const pid = this.logMgr.allocatePid();
    const terminal = this.terminalPath() ?? `/dev/${this.defaultTty.name}`;
    const line = terminal.slice('/dev/'.length);
    const loginDefs = this.vfs.readFile('/etc/login.defs');
    return {
      hostName: kernelHostname(this.vfs),
      terminal,
      origin: this.utmpSync?.readUtmp().find(({ tty }) => tty === line)?.fromIp || null,
      setting: (name) => loginDefsValue(loginDefs, name),
      hasAccount: (name) => this.userMgr.getUser(name) !== undefined,
      begin: (user, remoteHost) => {
        const session = new PamServiceSession(
          this.pam, 'login', { caller: { uid: 0, euid: 0, loginName: this.loginName() }, identity: { tag: 'login', pid }, limits: this.shellRlimits() },
          { user: user ?? '', tty: terminal, ...(remoteHost === null ? {} : { rhost: remoteHost }) },
        );
        session.transaction.handle.user = user;
        return session;
      },
      log: (priority, message) => this.logMgr.logAuth('login', message, pid, undefined, priority),
      recordFailure: (user, fromIp) => this.utmpSync?.appendFailure({ user, tty: line, fromIp, at: this.simulatedDate().getTime(), pid }),
    };
  }

  loginOnTerminal(args: readonly string[]): { readonly program: TerminalProgram; readonly shellLine: () => string | null } | null {
    const parsed = parseLogin(args, true);
    if (parsed.kind === 'refusal') return null;
    let entered: string | null = null;
    return {
      program: async (terminal) => {
        const verdict = await authenticateLogin(this.loginProgramHost(), parsed.request, terminal);
        if ('user' in verdict) entered = loginWords(parsed.request, verdict.user).map(quoteShellWord).join(' ');
      },
      shellLine: () => entered,
    };
  }

  private runLogin(args: readonly string[], stdin: string | undefined): { output: string; stderr: string; exitCode: number } {
    const failure = (stderr: string, output = ''): { output: string; stderr: string; exitCode: number } => ({ output, stderr, exitCode: 1 });
    const parsed = parseLogin(args, this.userMgr.currentUid === 0);
    if (parsed.kind === 'refusal') return failure(parsed.stderr);
    if (stdin !== undefined || !this.runsOnTerminal() || !parsed.request.preauthenticated) return failure('');
    return this.enterLoginShell(parsed.request, failure);
  }

  private enterLoginShell(
    request: LoginRequest, failure: (stderr: string, output?: string) => { output: string; stderr: string; exitCode: number },
  ): { output: string; stderr: string; exitCode: number } {
    const host = this.loginProgramHost();
    const session = host.begin(request.user, request.remoteHost);
    const settled = session.account();
    const notices = session.takeLoginMessages().join('');
    if (settled !== PamReturn.SUCCESS) {
      session.end();
      return failure(`${reportPamFailure(host, settled)}\n`, notices);
    }
    session.openSession();
    const user = this.userMgr.getUser(session.user);
    if (user === undefined) return failure(`Cannot find user (${session.user})\n`, notices);
    const { assignments, refused } = loginVariables(request.variables);
    const homeless = !(this.vfs.resolveInode(user.home)?.type === 'directory');
    const shell = user.shell === '' ? '/bin/sh' : user.shell;
    const output = [notices, ...refused.map((line) => `${line}\n`), ...session.sessionMessages, homeless ? 'No directory, logging in with HOME=/\n' : ''].join('');
    const leave = (): void => {
      session.closeSession();
      session.end();
    };
    if (user.uid === 0) host.log('notice', `ROOT LOGIN ${placeOf(host, request)}`);
    else if (host.setting('LOG_OK_LOGINS')?.toLowerCase() === 'yes') host.log('info', `'${user.username}' logged in ${placeOf(host, request)}`);
    const notice = this.nologinNotice(shell);
    if (notice !== null || !this.vfs.exists(shell)) {
      leave();
      return notice === null ? failure(`Cannot execute ${shell}: No such file or directory\n`, output) : failure('', `${output}${notice}`);
    }
    const line = host.terminal.slice('/dev/'.length);
    const live = this.utmpSync?.readUtmp().find(({ tty }) => tty === line);
    if (live !== undefined) this.utmpSync?.openSession({ ...live, user: user.username, loginAt: this.simulatedDate().getTime(), fromIp: request.remoteHost ?? live.fromIp });
    const hushed = this.vfs.exists(`${user.home}/${host.setting('HUSHLOGIN_FILE') ?? '.hushlogin'}`);
    const startup = this.enterUserShell({ ...user, home: homeless ? '/' : user.home }, {
      loginShell: true, shell, interactive: true, keeps: request.keepsEnvironment ? Object.keys(this.environmentOfCommand()) : [],
      pamEnvironment: [
        ...(request.remoteHost === null ? [] : [`REMOTEHOST=${request.remoteHost}`]), ...assignments,
        ...session.transaction.handle.environmentList(), `HUSHLOGIN=${hushed ? 'TRUE' : 'FALSE'}`,
      ],
      umask: session.sessionUmask, limits: session.sessionLimits, close: leave,
    });
    return { output: `${output}${startup}`.replace(/\n+$/, ''), stderr: '', exitCode: 0 };
  }

  private enterUserShell(
    user: { readonly username: string; readonly uid: number; readonly gid: number; readonly home: string },
    entry: {
      readonly loginShell: boolean; readonly shell: string; readonly interactive: boolean; readonly ownSession?: boolean; readonly shellPid?: number;
      readonly pamEnvironment: readonly string[]; readonly umask: number; readonly limits: ResourceLimits; readonly close: (exitCode?: number) => void;
      readonly environment?: Readonly<Record<string, string>>; readonly keeps?: 'all' | readonly string[]; readonly groups?: readonly number[];
      readonly argumentZero?: string;
    },
  ): string {
    const previous = { user: this.userMgr.currentUser, uid: this.userMgr.currentUid, gid: this.userMgr.currentGid, cwd: this.cwd, umask: this.umask };
    const identityVariables = ['HOME', 'USER', 'LOGNAME', 'SHELL'] as const;
    const callerEnvironment = this.environmentOfCommand();
    const callerTerminal = callerEnvironment.TERM;
    const exportedByCaller = this.exportedByCaller();
    const previousEnvironment = [...this.env];
    const ownVariables = [...this.shellOnlyVariables];
    const leaveLimits = this.forkShellLimits(entry.limits);
    const targetEnvironment: Record<(typeof identityVariables)[number], string> = { HOME: user.home, USER: user.username, LOGNAME: user.username, SHELL: entry.shell };
    this.pushSuFrame({
      ...previous,
      ownSession: entry.ownSession,
      shellPid: entry.shellPid,
      supplementaryGids: this.userMgr.supplementaryGids,
      release: (exitCode) => {
        this.env.clear();
        for (const [name, value] of previousEnvironment) this.env.set(name, value);
        leaveLimits();
        entry.close(exitCode);
      },
    }, entry.loginShell, entry.argumentZero);
    this.userMgr.currentUser = user.username;
    this.userMgr.currentUid = user.uid;
    this.userMgr.currentGid = entry.groups?.[0] ?? user.gid;
    this.userMgr.supplementaryGids = entry.groups ?? null;
    this.umask = entry.umask;
    if (!entry.loginShell && entry.environment !== undefined) {
      this.env.clear();
      this.shellOnlyVariables.clear();
      for (const [name, value] of Object.entries(entry.environment)) this.env.set(name, value);
      return entry.interactive ? this.runEntryStartupFiles(entry.shell, ['-i']) : '';
    }
    if (!entry.loginShell) {
      for (const name of ownVariables) this.env.delete(name);
      for (const [name, value] of exportedByCaller) this.env.set(name, value);
      const renamed: readonly string[] = entry.keeps === 'all' ? [] : user.uid === 0 ? ['HOME', 'SHELL'] : identityVariables;
      for (const name of identityVariables) {
        const value = renamed.includes(name) ? targetEnvironment[name] : callerEnvironment[name];
        if (value !== undefined) this.env.set(name, value);
      }
      return entry.interactive ? this.runEntryStartupFiles(entry.shell, ['-i']) : '';
    }
    const kept = (Array.isArray(entry.keeps) ? entry.keeps : []).flatMap((name: string) => { const value = callerEnvironment[name]; return value === undefined ? [] : [[name, value] as const]; });
    this.enterLoginEnvironment(user.uid, targetEnvironment, entry.pamEnvironment, callerTerminal);
    for (const [name, value] of kept) if (!this.env.has(name)) this.env.set(name, value);
    this.cwd = user.home;
    return this.runEntryStartupFiles(entry.shell, entry.interactive ? ['-l', '-i'] : ['-l', '-c', ':']);
  }

  private exportedByCaller(): Array<[string, string]> {
    if (this._cmdEnv === undefined) return [];
    const own = this.buildEnvVars(false);
    return Object.entries(this._cmdEnv).filter(([name, value]) => own[name] !== value && !SHELL_MAINTAINED_VARIABLES.has(name));
  }

  private enterLoginEnvironment(uid: number, identity: Readonly<Record<'HOME' | 'USER' | 'LOGNAME' | 'SHELL', string>>, pamEnvironment: readonly string[], terminal: string | undefined): void {
    this.env.clear();
    this.shellOnlyVariables.clear();
    if (terminal !== undefined) this.env.set('TERM', terminal);
    this.env.set('SHELL', identity.SHELL);
    const loginDefs = this.vfs.readFile('/etc/login.defs');
    const path = uid !== 0
      ? loginDefsEnvironment(loginDefs, 'PATH', 'ENV_PATH', SU_DEFAULT_PATH)
      : loginDefsEnvironment(loginDefs, 'PATH', 'ENV_SUPATH', null) ?? loginDefsEnvironment(loginDefs, 'PATH', 'ENV_ROOTPATH', SU_DEFAULT_ROOT_PATH);
    if (path !== null) this.env.set('PATH', path);
    this.env.set('HOME', identity.HOME);
    this.env.set('USER', identity.USER);
    this.env.set('LOGNAME', identity.LOGNAME);
    for (const [name, value] of environmentEntries(pamEnvironment)) this.env.set(name, value);
  }

  startLoginShell(shell: string): string {
    if (this.userMgr.currentUser === ORACLE_OS_USER) this._oracleProvision?.();
    return this.runEntryStartupFiles(shell, ['-l', '-i']);
  }

  runRemoteCommandStartupFiles(shell: string): string {
    if (!shell.endsWith('/bash')) return '';
    const inherited = this.buildEnvVars(false);
    let variables = inherited;
    let output = '';
    for (const file of ['/etc/bash.bashrc', `${inherited.HOME}/.bashrc`]) {
      const result = this.sourceStartupFile('bash', file, variables);
      if (result === null) continue;
      variables = result.variables;
      output += result.output;
      this.keepStartupVariables(inherited, result);
    }
    return output;
  }

  private runEntryStartupFiles(shell: string, options: string[]): string {
    const program = loginShellProgram(shell);
    const outcome = parseShellInvocation(program, program, options);
    if (outcome.kind === 'exit') return '';
    const login = program === 'bash' && outcome.invocation.login;
    const inherited = { SHELLOPTS: INTERACTIVE_SHELLOPTS, BASHOPTS: defaultShellOptionNames(outcome.invocation.interactive).join(':'), ...this.buildEnvVars(false) };
    const loginDirectory = this.cwd;
    const startup = this.runShellStartupFiles(program, outcome.invocation, invocationVariables(program, login ? { ...inherited, BASH: shell } : inherited, outcome.invocation), null);
    const directory = startup.variables.PWD;
    this.cwd = directory !== undefined && this.vfs.resolveInode(directory)?.type === 'directory' ? directory : loginDirectory;
    this.keepStartupVariables(inherited, startup);
    this.shellMemory.keepsHistory = program === 'bash' && outcome.invocation.interactive;
    if (this.shellMemory.keepsHistory) this.beginHistory();
    return startup.output;
  }

  private keepStartupVariables(inherited: Readonly<Record<string, string>>, startup: { readonly variables: Record<string, string>; readonly exported: readonly string[] | null }): void {
    const exported = startup.exported === null ? null : new Set(startup.exported);
    for (const name of Object.keys(inherited)) if (!(name in startup.variables)) this.env.delete(name);
    for (const [name, value] of Object.entries(startup.variables)) {
      if (/^\d+$/.test(name) || ['?', '$', '!', '@', '#', '*', '0', '-', '_', 'PWD', 'OLDPWD', 'PIPESTATUS'].includes(name)) continue;
      if (value === inherited[name]) continue;
      this.env.set(name, value);
      if (exported === null || exported.has(name)) this.shellOnlyVariables.delete(name);
      else this.shellOnlyVariables.add(name);
    }
  }

  private pushSuFrame(frame: SuFrame, login: boolean, argumentZero?: string): void {
    const callerMemory = this.shellMemory;
    this.shellMemory = new ShellMemory(login);
    if (argumentZero !== undefined) this.shellMemory.argumentZero = argumentZero;
    this.suStack.push({
      ...frame,
      release: (exitCode) => {
        this.shellMemory = callerMemory;
        frame.release?.(exitCode);
      },
    });
  }

  private popSuFrame(exitCode = 0): SuFrame | null {
    const frame = this.suStack.pop();
    if (frame === undefined) return null;
    this.userMgr.currentUser = frame.user;
    this.userMgr.currentUid = frame.uid;
    this.userMgr.currentGid = frame.gid;
    if (frame.supplementaryGids !== undefined) this.userMgr.supplementaryGids = frame.supplementaryGids;
    this.cwd = frame.cwd;
    this.umask = frame.umask;
    frame.release?.(exitCode);
    return frame;
  }

  private suScript(request: SuRequest): string | null {
    const { command, operands } = request;
    if (operands.length === 0) return command;
    const words = operands.map(quoteShellWord).join(' ');
    if (request.direct) return words;
    const shell = request.shell ?? this.userMgr.getUser(request.targetUser)?.shell ?? '/bin/sh';
    return command === null ? `${shell} ${words}` : `${shell} -c ${quoteShellWord(command)} ${words}`;
  }

  private handleSu(program: SuProgram, args: string[], stdin?: string): { output: string; exitCode: number; stderr?: string } {
    const parsed = parseSuCommandLine(program, args);
    if (parsed.kind === 'answer') return { output: parsed.output, exitCode: 0 };
    if (parsed.kind === 'refusal') return { output: '', stderr: `${parsed.message}\n`, exitCode: 1 };
    const { request } = parsed;
    const command = this.suScript(request);
    const session = this.beginSuSession(request, stdin);
    if (session.ok === false) return warnedFirst(parsed.warnings, session.result);

    // `su <user> -c "<command>"` runs a single command as the target user
    // and immediately restores the caller's identity.
    const script = command ?? (session.input?.trim() ? session.input : null);
    if (script !== null) {
      let ran: RanShell;
      try {
        ran = session.input === undefined ? this.executeCommandString(script) : this.executeChild(script, command === null ? '' : session.input);
      } finally {
        session.restore();
      }
      return warnedFirst(parsed.warnings, shellOutcome(session.messages, ran));
    }

    return warnedFirst(parsed.warnings, { output: session.messages.replace(/\n+$/, ''), exitCode: 0 });
  }

  private tryAwaitedSuCommand(
    argv: string[], stdin?: string,
  ): Promise<{ output: string; exitCode: number; stderr?: string }> | null {
    if ((argv[0] !== 'su' && argv[0] !== 'runuser') || !this.networkRunner) return null;
    const parsed = parseSuCommandLine(argv[0], argv.slice(1));
    if (parsed.kind !== 'request') return null;
    const script = this.suScript(parsed.request);
    if (script === null) return null;
    this.asAuditedProgram(argv, () => undefined);
    return this.runSuCommandAsync(parsed.request, script, stdin).then((ran) => warnedFirst(parsed.warnings, ran));
  }

  private async runSuCommandAsync(
    request: SuRequest, command: string, stdin?: string,
  ): Promise<{ output: string; exitCode: number; stderr?: string }> {
    const session = this.beginSuSession(request, stdin);
    if (session.ok === false) return session.result;
    try {
      this.lastRan = null;
      const outer = this.execInput;
      this.execInput = session.input ?? outer;
      try {
        const output = await this.inCommandStringShell(() => this.executeAsync(command));
        return shellOutcome(session.messages, this.ranShell(output));
      } finally {
        this.execInput = outer;
      }
    } finally {
      session.restore();
    }
  }

  private memoryOfTerminalShell(): ShellMemory | undefined {
    const terminalLine = this.shellReadsTerminal && !this.childShellRunning && this.nonInteractiveDepth === 0
      && this.executeDepth === 1 && this.currentBashPid() === this.typedShellPid();
    return terminalLine ? this.shellMemory : undefined;
  }

  private leaveTerminalShell(result: ScriptResult, framesBefore: number): void {
    if (result.exited !== true || this.suStack.length > framesBefore) return;
    this.saveHistory();
    if (this.popSuFrame(result.exitCode) === null) {
      this.shellExitStatus = result.exitCode;
      this.shellMemory = ShellMemory.withoutTerminal();
    }
    this.lastExitCode = result.exitCode;
  }

  private nextBackgroundOutputs: BackgroundOutputs | null = null;

  private takeBackgroundRedirections(): string {
    const outputs = this.nextBackgroundOutputs;
    this.nextBackgroundOutputs = null;
    if (outputs === null) return '';
    const stdout = outputs.stdout === null ? '' : ` >> ${quoteShellWord(outputs.stdout)}`;
    if (outputs.stderr === null) return stdout;
    return outputs.stderr === outputs.stdout ? `${stdout} 2>&1` : `${stdout} 2>> ${quoteShellWord(outputs.stderr)}`;
  }

  tellTerminal(line: string): void { this.interactiveOutput?.(line); }

  private drawingPrompt = false;

  private promptFacts(): PromptFacts {
    const ahead = this.drawingPrompt ? 1 : 0;
    return {
      user: this.userMgr.currentUser,
      root: this.userMgr.currentUid === 0,
      hostname: kernelHostname(this.vfs),
      terminal: this.ttyDevice.name,
      jobs: this.jobTable.list().filter((job) => job.state !== 'Done').length,
      commandNumber: this.shellMemory.commandNumber + ahead,
      historyNumber: Math.max(1, this.shellMemory.history.base + this.shellMemory.history.length - 1 + ahead),
    };
  }

  promptString(variable: 'PS1' | 'PS2'): string {
    const prompt = this.env.get(variable) ?? (variable === 'PS2' ? '> ' : '');
    if (prompt === '' || !/[\\$`]/.test(prompt)) return prompt;
    const program = loginShellProgram(this.userMgr.getUser(this.userMgr.currentUser)?.shell ?? '/bin/bash');
    const text = program === 'bash' ? `builtin printf %s "\${${variable}@P}"` : `printf %s "${prompt.replace(/"/g, '\\"')}"`;
    this.drawingPrompt = true;
    const lastBuiltin = this.shellMemory.lastBuiltin;
    try {
      const variables = this.buildEnvVars();
      variables.SHELLOPTS = (variables.SHELLOPTS ?? '').split(':').filter((option) => option !== 'xtrace' && option !== 'verbose').join(':');
      return this.runInsideShell(program, text, variables).output;
    } finally {
      this.shellMemory.lastBuiltin = lastBuiltin;
      this.drawingPrompt = false;
    }
  }

  runPromptCommands(): string {
    const array = this.shellMemory.variables?.variables.get('PROMPT_COMMAND');
    const commands = array?.kind === 'indexed' ? [...array.indexed].sort((a, b) => a[0] - b[0]).map(([, text]) => text)
      : array?.kind === 'associative' ? [] : [this.env.get('PROMPT_COMMAND') ?? ''];
    const status = this.lastExitCode;
    let output = '';
    for (const command of commands.filter((text) => text !== '')) {
      const variables = this.buildEnvVars();
      const text = this.applyInterpreterResult(this.runInsideShell('bash', command, variables), this.cwd, variables);
      this.lastExitCode = status;
      output += endedLine(text);
    }
    return output;
  }

  private runInsideShell(program: ShellProgram, text: string, variables: Record<string, string>, shell: { readonly interactive: boolean; readonly login: boolean; readonly completing?: TypedCompletion } = { interactive: true, login: false }): ScriptResult {
    const outerEnv = this._cmdEnv;
    try {
      return runScriptContent(
        text, program, [],
        (argv, env, background, outputPiped, stdin) => this.dispatchFromInterpreter(argv, env, background, outputPiped, stdin),
        variables, this.buildIOContext(),
        { pid: this.currentBashPid(), ppid: this.shellPpid, initialExitCode: this.lastExitCode, dashDiagnostics: program === 'dash', memory: this.shellMemory, ...shell },
        this.aliases, this.functions,
      );
    } finally {
      this._cmdEnv = outerEnv;
    }
  }

  private shellJobs(): ShellJobs {
    this.followJobProcesses();
    const jobs = this.jobTable.list();
    return {
      stopped: jobs.some((job) => job.isStopped()), running: jobs.some((job) => job.isRunning()),
      listing: () => cmdJobs([], this.jobsCmdContext()).output,
    };
  }

  /** Reset terminal session — clear su stack and restore original user/cwd */
  resetSession(): void {
    while (this.suStack.length > 0) this.popSuFrame();
  }

  /** Is the current session inside a `su` context? */
  isInSu(): boolean { return this.suStack.length > 0; }

  /** Get current username for prompt */
  getCurrentUser(): string { return this.userMgr.currentUser; }

  /** Get current UID (0 = root) */
  getCurrentUid(): number { return this.userMgr.currentUid; }

  authenticateService(
    service: string,
    user: string,
    password: string,
    subject: { rhost?: string; tty?: string; pid?: number } = {},
  ): { ok: boolean; messages: string[] } {
    const caller = { uid: 0, euid: 0, loginName: '' };
    const pid = subject.pid ?? this.logMgr.allocatePid();
    const session = new PamServiceSession(
      this.pam, service, { caller, identity: { tag: service, pid }, daemon: true },
      { user, rhost: subject.rhost, tty: subject.tty },
    );
    let code = session.authenticate(() => password, false);
    if (code === PamReturn.SUCCESS) code = session.account();
    const messages = session.takeLoginMessages();
    session.end();
    return { ok: code === PamReturn.SUCCESS, messages };
  }

  openServiceSession(
    service: string,
    user: string,
    subject: { rhost?: string; tty?: string; pid?: number },
    loginName: string,
  ): { user: string; limits: ResourceLimits; greeting: string[]; close(): void } {
    const caller = { uid: 0, euid: 0, loginName };
    const pid = subject.pid ?? this.logMgr.allocatePid();
    const session = new PamServiceSession(
      this.pam, service, { caller, identity: { tag: service, pid }, daemon: true },
      { user, rhost: subject.rhost, tty: subject.tty },
    );
    session.openSession();
    return {
      user,
      limits: session.sessionLimits,
      greeting: session.sessionMessages,
      close: () => { session.closeSession(); session.end(); },
    };
  }

  checkPassword(username: string, password: string): boolean {
    return this.authenticateService('sshd', username, password).ok;
  }

  /** Set password for a user */
  setUserPassword(username: string, password: string): void {
    this.userMgr.setPassword(username, password);
  }

  /** Check if a user exists */
  userExists(username: string): boolean {
    return !!this.userMgr.getUser(username);
  }

  /** Set GECOS fields for a user */
  setUserGecos(username: string, fullName: string, room: string, workPhone: string, homePhone: string, other: string): void {
    this.userMgr.setUserGecos(username, fullName, room, workPhone, homePhone, other);
  }

  // ─── Improved command handlers ────────────────────────────────────

  beginPasswordChange(target: string, invoker: { uid: number; name: string }): PamDialogue {
    const caller = { uid: invoker.uid, euid: 0, loginName: invoker.name };
    const pid = this.logMgr.allocatePid();
    return new PamServiceSession(this.pam, 'passwd', { caller, identity: { tag: 'passwd', pid } }, { user: target }).changeAuthtok();
  }

  private changePasswordFromInput(requested: string | undefined, input: string | undefined): { output: string; exitCode: number } {
    const target = requested ?? this.userMgr.currentUser;
    if (!this.userMgr.getUser(target)) return { output: `passwd: user '${target}' does not exist`, exitCode: 1 };
    const lines = (input ?? '').replace(/\n$/, '').split('\n');
    const answers = input === undefined || input === '' ? [] : lines;
    const dialogue = this.beginPasswordChange(target, { uid: this.userMgr.currentUid, name: this.loginName() });
    let output = '';
    const flush = (): void => { for (const notice of dialogue.takeNotices()) output += `${notice}\n`; };
    flush();
    while (!dialogue.finished) {
      output += dialogue.prompt;
      dialogue.answer(answers.shift() ?? null);
      flush();
    }
    if (dialogue.code === PamReturn.SUCCESS) return { output: `${output}passwd: password updated successfully`, exitCode: 0 };
    return { output: `${output}passwd: ${pamStrError(dialogue.code)}\npasswd: password unchanged`, exitCode: 10 };
  }

  runFaillock(args: readonly string[]): { output: string; exitCode: number } {
    return runFaillock(args, this.pam.faillockToolHost());
  }

  private chpasswdHost(): ChpasswdHost {
    return {
      callerIsRoot: this.userMgr.currentUid === 0,
      today: this.userMgr.daysSinceEpoch(),
      directoryExists: (path) => this.vfs.exists(path),
      readFile: (path) => this.vfs.readFile(path),
      writeFile: (path, content) => { this.vfs.writeFile(path, content, 0, this.userMgr.getGroup('shadow')?.gid ?? 0, 0o137); },
      userExists: (name) => this.userExists(name),
      changeThroughPam: (name, password) => this.changePasswordThroughPam('chpasswd', name, password).failure,
      storeHash: (name, hash) => { this.userMgr.storePasswordHash(name, hash); },
    };
  }

  private accountToolSession(service: string, user: string): PamServiceSession {
    const caller = { uid: this.userMgr.currentUid, euid: 0, loginName: this.loginName() };
    return new PamServiceSession(this.pam, service, { caller, identity: { tag: service, pid: this.logMgr.allocatePid() } }, { user });
  }

  private changePasswordThroughPam(service: string, name: string, password: string): PamVerdict {
    const session = this.accountToolSession(service, name);
    const code = session.changeAuthtokWith(() => password);
    const messages = session.takeLoginMessages();
    session.end();
    return { messages, failure: code === PamReturn.SUCCESS ? null : pamStrError(code) };
  }

  private editorCommand(): string {
    const chosen = (name: string): string | undefined => this._cmdEnv?.[name] || this.env.get(name);
    return chosen('VISUAL') || chosen('EDITOR') || 'sensible-editor';
  }

  runVipw(program: VipwProgram, args: readonly string[]): ShadowToolResult {
    const { result, edit } = this.openVipw(program, args);
    if (edit === null) return result;
    const editor = this.editorCommand();
    const interactive = SCREEN_EDITORS.test(editor);
    const output = interactive ? '' : this.execute(`${editor} ${edit.draft}`);
    const closed = this.closeVipw(edit, editor, interactive ? 1 : this.lastExitCode);
    return { ...closed, output: [result.output, output, closed.output].filter((text) => text !== '').join('\n') };
  }

  openVipw(program: VipwProgram, args: readonly string[]): VipwOpening {
    let opening: VipwOpening | null = null;
    this.userMgr.runShadowTool((host) => {
      opening = openVipw(program, host, args);
      return opening.result;
    }, this.accountToolCaller(this.userMgr.currentUid));
    return opening!;
  }

  closeVipw(edit: VipwEdit, editor: string, status: number): ShadowToolResult {
    return this.userMgr.runShadowTool((host) => closeVipw(host, edit, editor, status), this.accountToolCaller(this.userMgr.currentUid));
  }

  newgrpNeedsPassword(args: readonly string[]): boolean {
    const caller = { gid: this.userMgr.currentGid, groups: this.userMgr.processGroups().map(({ gid }) => gid) };
    return this.userMgr.runShadowTool(
      (host) => openGroupShell('newgrp', host, caller, args, { answers: [], terminal: true }).result, this.accountToolCaller(this.userMgr.currentUid),
    ).awaits !== undefined;
  }

  runGroupShell(program: GroupShellProgram, args: readonly string[], stdin?: string): ReturnType<typeof shellOutcome> {
    const { currentGid } = this.userMgr;
    const [answer, ...following] = (stdin ?? '').split('\n');
    const caller = { gid: currentGid, groups: this.userMgr.processGroups().map(({ gid }) => gid) };
    let opened: ReturnType<typeof openGroupShell> | null = null;
    this.userMgr.runShadowTool((host) => {
      opened = openGroupShell(program, host, caller, args, { answers: stdin === undefined ? [] : [answer], terminal: false });
      return opened.result;
    }, this.accountToolCaller(this.userMgr.currentUid));
    const { result, shell } = opened as unknown as ReturnType<typeof openGroupShell>;
    if (shell === null) return result;
    const user = this.userMgr.getUserByUid(this.userMgr.currentUid);
    if (user === undefined) return result;
    const logged = (event: string): void => {
      if (!shell.logged) return;
      this.logMgr.logAuth(program, `user '${shell.user}' (login '${this.loginName() || '???'}' on ${this.terminalName(this.runsOnTerminal()) ?? '???'}) ${event}`, this.logMgr.allocatePid());
    };
    logged(`switched to group '${shell.group}'`);
    const startup = this.enterUserShell(user, {
      loginShell: shell.login, shell: user.shell, interactive: shell.command === null, keeps: 'all',
      groups: [shell.gid, ...caller.groups.filter((gid) => gid !== shell.gid)], pamEnvironment: [], umask: this.umask, limits: this.shellRlimits(),
      close: () => logged(`returned to group '${shell.former}'`),
    });
    const before = `${result.output}${startup}`;
    const script = shell.command ?? (following.join('\n').trim() === '' ? null : following.join('\n'));
    if (script === null) return { output: before.replace(/\n+$/, ''), exitCode: 0 };
    try {
      return shellOutcome(before, this.executeCommandString(script));
    } finally {
      this.popSuFrame();
    }
  }

  private accountToolCaller(uid: number): ShadowToolCaller {
    return { uid, gid: uid === this.userMgr.currentUid ? this.userMgr.currentGid : 0, name: uid === 0 ? 'root' : this.userMgr.currentUser, tty: `/dev/${this.controllingTerminal()}` };
  }

  private shadowToolEnvironment(): ShadowToolEnvironment {
    return {
      callingPid: () => this.currentBashPid(),
      workingDirectory: () => this.cwd,
      processOf: (uid) => this.processMgr.list().filter((process) => process.uid === uid).map((process) => process.pid).sort((a, b) => a - b)[0] ?? null,
      openLog: () => {
        let pid: number | null = null;
        return (program, priority, message) => {
          pid ??= this.logMgr.allocatePid();
          this.logMgr.logAuth(program, message, pid, undefined, priority, 'authpriv');
        };
      },
      moveLastLogin: (from, to) => { this.lastlog.move(from, to); },
      resetLastLogin: (uid) => { this.lastlog.forget(uid); },
      runCommand: (path, args) => { this.execute([path, ...args].map((word) => `'${word}'`).join(' ')); },
      authenticate: (service, user, ask) => {
        const session = this.accountToolSession(service, user);
        const code = session.authenticate(ask, true);
        const settled = code === PamReturn.SUCCESS ? session.account() : code;
        const messages = session.takeLoginMessages();
        session.end();
        return { messages, failure: settled === PamReturn.SUCCESS ? null : pamStrError(settled) };
      },
      changePasswordThroughPam: (service, name, password) => this.changePasswordThroughPam(service, name, password),
    };
  }

  runShadowTool(name: ShadowToolName, args: readonly string[], input?: string): ShadowToolResult {
    const answers = input === undefined || input === '' ? [] : input.replace(/\n$/, '').split('\n');
    return this.runShadowToolAs(this.userMgr.currentUid, name, args, { answers, terminal: false }, input);
  }

  private runShadowToolAs(uid: number, name: ShadowToolName, args: readonly string[], input: ToolInput, typed?: string): ShadowToolResult {
    return this.userMgr.runShadowTool((host) => SHADOW_TOOLS[name].run(host, {
      args, input, stdin: typed ?? '', changePassword: (request) => this.changePassword(request, typed),
    }), this.accountToolCaller(uid));
  }

  updateAlternativesOnTerminal(args: readonly string[], asRoot: boolean): TerminalProgram {
    return updateAlternativesOnTerminal(this, args, asRoot);
  }

  shadowToolOnTerminal(name: ShadowToolName, args: readonly string[], asRoot: boolean): TerminalProgram {
    const uid = asRoot ? 0 : this.userMgr.currentUid;
    return async (terminal) => {
      const answers: string[] = [];
      for (;;) {
        const { output, stderr, awaits } = this.runShadowToolAs(uid, name, args, { answers, terminal: true });
        const shown = `${output}${stderr}`.replace(/\n$/, '');
        if (shown !== '') terminal.print(shown);
        if (awaits === undefined) return;
        answers.push((await terminal.ask(awaits.prompt, awaits.hidden)) ?? '');
      }
    };
  }

  private changePassword({ user, onlyIfExpired }: PasswordDialogueRequest, input: string | undefined): ShadowToolResult {
    const account = this.userMgr.getAccount(user);
    if (onlyIfExpired && account !== undefined) {
      const { lastChange, minDays: min, maxDays: max, warnDays: warn, inactiveDays: inactive, expireDate: expire } = account;
      if (isExpired('x', { lastChange, min, max, warn, inactive, expire }, this.userMgr.daysSinceEpoch()) === 0) return { output: '', stderr: '', exitCode: 0 };
    }
    return { stderr: '', ...this.changePasswordFromInput(user, input) };
  }

  dateClock(): { nowMs(): number; zone(): TimeZone | null } {
    return {
      nowMs: () => this.simulatedDate().getTime(),
      zone: () => TimeZone.parse(this.localZone()),
    };
  }

  /**
   * Debian/Ubuntu `adduser` front-end (also serves `addgroup` via the
   * `addGroupAlias` flag). Faithful to the real tool: it is overloaded over
   * three operations — create a user, add an existing user to a group, or
   * create a group — and emits the same progress banner the real command
   * prints. The interactive password / GECOS capture is layered on top by
   * `LinuxFlowBuilder` when the terminal session runs the command.
   */
  handleAdduser(args: string[], addGroupAlias = false): { output: string; exitCode: number } {
    const req = parseAdduserArgs(args, addGroupAlias);

    if (req.mode === 'create-group') {
      return this.adduserCreateGroup(req, addGroupAlias ? 'addgroup' : 'adduser');
    }
    if (!req.name) {
      return { output: 'adduser: missing user name', exitCode: 1 };
    }
    if (req.mode === 'add-to-group') {
      return this.adduserAddToGroup(req);
    }
    return this.adduserCreateUser(req);
  }

  /** `adduser <user>` / `adduser --system <user>` — create an account. */
  private adduserCreateUser(req: AdduserRequest): { output: string; exitCode: number } {
    if (req.system) return this.adduserCreateSystemUser(req);
    if (this.userMgr.getUser(req.name)) {
      return { output: `adduser: The user \`${req.name}' already exists.`, exitCode: 1 };
    }
    if (req.ingroup && !this.userMgr.getGroup(req.ingroup)) {
      return { output: `adduser: The group \`${req.ingroup}' does not exist.`, exitCode: 1 };
    }

    const createHome = !req.noCreateHome;
    const shell = req.shell ?? '/bin/bash';
    const conf = this.vfs.readFile(IAM_PATHS.adduserConf);
    const ranges = adduserRanges(conf);
    const uid = req.uid ?? this.userMgr.firstFreeUid(ranges.firstUid, ranges.lastUid);
    if (uid === null) {
      const pair = req.ingroup === undefined ? 'UID/GID pair' : 'UID';
      return {
        output: `adduser: No ${pair} is available in the range ${ranges.firstUid}-${ranges.lastUid} (FIRST_UID - LAST_UID).\nadduser: The user \`${req.name}' was not created.`,
        exitCode: 1,
      };
    }
    if (req.ingroup === undefined) {
      const gid = req.uid ?? this.userMgr.firstFreeGid(ranges.firstGid, ranges.lastGid) ?? -1;
      const refused = this.userMgr.groupadd(req.name, { g: gid });
      if (refused) return { output: `adduser: ${refused}`, exitCode: 1 };
    }
    const result = this.userMgr.useradd(req.name, {
      M: true, s: shell, d: req.home, g: req.ingroup ?? req.name, u: uid, p: req.disabledPassword ? '*' : undefined,
    });
    if (result) return { output: `adduser: ${result}`, exitCode: 1 };
    if (req.gecos !== undefined) this.adduserChangeGecos(req.name, req.gecos);

    const user = this.userMgr.getUser(req.name)!;
    if (createHome) {
      this.vfs.mkdirp(user.home, 0o755, user.uid, user.gid);
      this.createSkeletonFiles(user.home, user.uid, user.gid);
      this.vfs.chmod(user.home, adduserDirectoryMode(conf, req.ingroup === undefined));
    }

    const groupName = this.userMgr.gidToName(user.gid);
    const lines: string[] = [];
    lines.push(`Adding user \`${req.name}' ...`);
    if (!req.ingroup) {
      lines.push(`Adding new group \`${groupName}' (${user.gid}) ...`);
    }
    lines.push(`Adding new user \`${req.name}' (${user.uid}) with group \`${groupName}' ...`);
    if (createHome) {
      lines.push(`Creating home directory \`${user.home}' ...`);
      lines.push(`Copying files from \`/etc/skel' ...`);
    } else {
      lines.push(`Not creating home directory \`${user.home}'.`);
    }
    return { output: req.quiet ? '' : lines.join('\n'), exitCode: 0 };
  }

  private adduserChangeGecos(name: string, gecos: string): void {
    const [fullName, room = '', work = '', home = '', other = ''] = gecos.split(',');
    this.userMgr.setUserGecos(name, fullName, room, work, home, other);
  }

  private adduserCreateSystemUser(req: AdduserRequest): { output: string; exitCode: number } {
    const ranges = adduserSystemRanges(this.vfs.readFile(IAM_PATHS.adduserConf));
    const verbose = !req.quiet;
    const lines: string[] = [];
    const existing = this.userMgr.getUser(req.name);
    if (existing !== undefined && (req.uid === undefined || existing.uid === req.uid)) {
      if (existing.uid >= ranges.firstSystemUid && existing.uid <= ranges.lastSystemUid) {
        return { output: verbose ? `The system user \`${req.name}' already exists. Exiting.` : '', exitCode: 0 };
      }
      return { output: `adduser: The user \`${req.name}' already exists, but is not a system user. Exiting.`, exitCode: 1 };
    }
    if (existing !== undefined) {
      return { output: `adduser: The user \`${req.name}' already exists with a different UID. Exiting.`, exitCode: 1 };
    }
    if (req.ingroup !== undefined && this.userMgr.getGroup(req.ingroup) === undefined) {
      return { output: `adduser: The group \`${req.ingroup}' does not exist.`, exitCode: 1 };
    }
    let uid = req.uid;
    let groupName: string;
    let gid: number;
    if (uid === undefined) {
      const free = this.userMgr.firstFreeUid(ranges.firstSystemUid, ranges.lastSystemUid);
      if (free === null) {
        const pair = req.makeGroupAlso ? 'UID/GID pair' : 'UID';
        return {
          output: `adduser: No ${pair} is available in the range ${ranges.firstSystemUid}-${ranges.lastSystemUid} (FIRST_SYS_UID - LAST_SYS_UID).\nadduser: The user \`${req.name}' was not created.`,
          exitCode: 1,
        };
      }
      uid = free;
    }
    if (req.makeGroupAlso) {
      groupName = req.name;
      gid = req.uid === undefined ? (this.userMgr.firstFreeGid(ranges.firstSystemGid, ranges.lastSystemGid) ?? -1) : uid;
    } else if (req.gid !== undefined) {
      gid = req.gid;
      groupName = this.userMgr.gidToName(gid);
    } else if (req.ingroup !== undefined) {
      groupName = req.ingroup;
      gid = this.userMgr.getGroup(req.ingroup)!.gid;
    } else {
      groupName = 'nogroup';
      gid = this.userMgr.getGroup('nogroup')?.gid ?? 65534;
    }
    if (verbose) lines.push(`Adding system user \`${req.name}' (UID ${uid}) ...`);
    if (req.makeGroupAlso && this.userMgr.getGroup(groupName) === undefined) {
      if (verbose) lines.push(`Adding new group \`${groupName}' (GID ${gid}) ...`);
      const refused = this.userMgr.groupadd(groupName, { g: gid });
      if (refused) return { output: [...lines, `adduser: ${refused}`].join('\n'), exitCode: 1 };
    }
    if (verbose) lines.push(`Adding new user \`${req.name}' (UID ${uid}) with group \`${groupName}' ...`);
    const home = req.home ?? `/home/${req.name}`;
    const refused = this.userMgr.useradd(req.name, {
      M: true, d: home, g: groupName, s: req.shell ?? '/usr/sbin/nologin', u: uid, p: '*',
    });
    if (refused) return { output: [...lines, `adduser: ${refused}`].join('\n'), exitCode: 1 };
    if (req.gecos !== undefined) this.adduserChangeGecos(req.name, req.gecos);
    this.userMgr.chage(req.name, { M: 99999 });
    if (req.noCreateHome) {
      if (verbose) lines.push(`Not creating home directory \`${home}'.`);
    } else if (this.vfs.exists(home)) {
      if (verbose) lines.push(`The home directory \`${home}' already exists.  Not copying from \`/etc/skel'.`);
    } else {
      if (verbose) lines.push(`Creating home directory \`${home}' ...`);
      this.vfs.mkdirp(home, 0o755, uid, gid);
      this.vfs.chmod(home, adduserDirectoryMode(this.vfs.readFile(IAM_PATHS.adduserConf), req.makeGroupAlso));
    }
    return { output: lines.join('\n'), exitCode: 0 };
  }

  /** `adduser <user> <group>` — add an existing user to an existing group. */
  private adduserAddToGroup(req: AdduserRequest): { output: string; exitCode: number } {
    if (!this.userMgr.getUser(req.name)) {
      return { output: `adduser: The user \`${req.name}' does not exist.`, exitCode: 1 };
    }
    if (!this.userMgr.getGroup(req.group)) {
      return { output: `adduser: The group \`${req.group}' does not exist.`, exitCode: 1 };
    }
    if (this.userMgr.getGroup(req.group)?.members.includes(req.name)) {
      return { output: req.quiet ? '' : `The user \`${req.name}' is already a member of \`${req.group}'.`, exitCode: 0 };
    }
    const added = this.runShadowTool('gpasswd', ['-a', req.name, req.group]);
    if (added.exitCode !== 0) return added;
    return {
      output: `Adding user \`${req.name}' to group \`${req.group}' ...\nDone.`,
      exitCode: 0,
    };
  }

  /** `adduser --group <group>` / `addgroup <group>` — create a group. */
  private adduserCreateGroup(req: AdduserRequest, cmd: string): { output: string; exitCode: number } {
    if (!req.name) return { output: `${cmd}: missing group name`, exitCode: 1 };
    if (req.system) return this.adduserCreateSystemGroup(req, req.name, cmd);
    if (this.userMgr.getGroup(req.name)) {
      return { output: `${cmd}: The group \`${req.name}' already exists.`, exitCode: 1 };
    }
    const result = this.userMgr.groupadd(req.name, { g: req.gid });
    if (result) return { output: `${cmd}: ${result}`, exitCode: 1 };
    const group = this.userMgr.getGroup(req.name)!;
    return {
      output: `Adding group \`${req.name}' (GID ${group.gid}) ...\nDone.`,
      exitCode: 0,
    };
  }

  private adduserCreateSystemGroup(req: AdduserRequest, name: string, cmd: string): { output: string; exitCode: number } {
    const ranges = adduserSystemRanges(this.vfs.readFile(IAM_PATHS.adduserConf));
    const verbose = !req.quiet;
    const existing = this.userMgr.getGroup(name);
    if (existing !== undefined) {
      if (existing.gid >= ranges.firstSystemGid && existing.gid <= ranges.lastSystemGid) {
        return { output: verbose ? `${cmd}: The group \`${name}' already exists as a system group. Exiting.` : '', exitCode: 0 };
      }
      const differs = req.gid !== undefined && req.gid !== existing.gid;
      const reason = differs ? 'already exists, but has a different GID' : 'already exists and is not a system group';
      return { output: `${verbose ? `${cmd}: ` : ''}The group \`${name}' ${reason}. Exiting.`, exitCode: 1 };
    }
    if (req.gid !== undefined && this.userMgr.getGroupByGid(req.gid) !== undefined) {
      return { output: `${cmd}: The GID \`${req.gid}' is already in use.`, exitCode: 1 };
    }
    const gid = req.gid ?? this.userMgr.firstFreeGid(ranges.firstSystemGid, ranges.lastSystemGid);
    if (gid === null) {
      return {
        output: `${cmd}: No GID is available in the range ${ranges.firstSystemGid}-${ranges.lastSystemGid} (FIRST_SYS_GID - LAST_SYS_GID).\n${cmd}: The group \`${name}' was not created.`,
        exitCode: 1,
      };
    }
    const result = this.userMgr.groupadd(name, { g: gid });
    if (result) return { output: `${cmd}: ${result}`, exitCode: 1 };
    return { output: verbose ? `Adding group \`${name}' (GID ${gid}) ...\nDone.` : '', exitCode: 0 };
  }

  private handleFinger(args: string[]): { output: string; exitCode: number } {
    const username = args.find(a => !a.startsWith('-'));
    const out = this.userMgr.finger(username);
    return { output: out, exitCode: out.includes('no such user') ? 1 : 0 };
  }

  fail2banJail: (() => Fail2banAgent | null) | null = null;

  private isTerminalStream(fd: number): boolean {
    return (this.testFacts.terminalDescriptors ?? LinuxCommandExecutor.STANDARD_DESCRIPTORS).has(fd) && !(fd === 1 && this.stdoutCaptured);
  }

  private aclHost(): AclCommandHost {
    const actor = this.currentPathActor();
    return {
      vfs: this.vfs,
      names: aclAccountNames(this.userMgr),
      uid: this.userMgr.currentUid,
      stdoutIsTerminal: this.isTerminalStream(1),
      resolve: (path) => this.vfs.normalizePath(path, this.cwd),
      refusal: (absolute) => this.path(absolute).traversalRefusal(),
      listingRefusal: (absolute) => (this.path(absolute).canRead() ? null : 'Permission denied'),
      readFile: (path) => {
        const absolute = this.vfs.normalizePath(path, this.cwd);
        const refusal = this.fileAccess().readRefusal(absolute);
        return refusal === null ? { text: this.vfs.readFile(absolute) ?? '' } : { refusal };
      },
    };
  }

  handleLastlog(args: string[]): ToolResult {
    return runLastlog(lastlogHost(this), args);
  }

  /**
   * Build the filesystem facade required by `tail`. Resolves paths
   * against the executor's current cwd and forwards writes to the VFS
   * subscription registry installed in step 1.
   */
  private tailFs(): TailFs {
    return {
      readFile: (p) => this.fileAccess().readFile(p),
      readRefusal: (p) => this.fileAccess().readRefusal(p),
      exists: (p) => this.fileAccess().exists(p),
      normalizePath: (p, cwd) => this.vfs.normalizePath(p, cwd),
      isDirectory: (p) => this.vfs.getType(p) === 'directory',
      onWrite: (p, listener) => this.vfs.onWrite(p, listener),
    };
  }

  /**
   * Inspect a command line and, if it is a `tail -f` / `tail -F`
   * invocation, return a `TailRunResult.follow` descriptor the terminal
   * layer can attach a sink to. Returns `null` for non-streaming tails
   * (snapshot mode) and for any other command — the caller should then
   * fall back to {@link execute}. Inputs go through the same
   * whitespace-tolerant tokeniser as the executor's main path so quoting
   * and `--lines=+5` style work consistently.
   */
  tryStartTailFollow(commandLine: string): Extract<TailRunResult, { kind: 'follow' }> | null {
    const trimmed = commandLine.trim();
    if (!/^tail\b/.test(trimmed)) return null;
    const tokens = simpleTokenize(trimmed);
    if (tokens.length === 0 || tokens[0] !== 'tail') return null;
    const r = runTail(this.tailFs(), this.cwd, tokens.slice(1));
    return r.kind === 'follow' ? r : null;
  }

  /**
   * Convenience: open a follow stream end-to-end for the given line and
   * attach `sink`. Returns `null` if `commandLine` is not a follow tail.
   */
  startTailFollow(commandLine: string, sink: TailSink): TailFollowHandle | null {
    const follow = this.tryStartTailFollow(commandLine);
    return follow ? follow.attach(sink) : null;
  }

  /** Build the shell-state view consumed by which / type / command. */
  private presentedShell: PresentedShell | null = null;

  private completionNames(source: CompletionSource, word: string): readonly string[] {
    const entriesOf = (directory: string) => (this.vfs.listDirectory(directory) ?? []).filter(({ name }) => name !== '.' && name !== '..');
    const isDirectory = (path: string): boolean => this.vfs.getType(path) === 'directory';
    switch (source) {
      case 'command': return (this.env.get('PATH') ?? '').split(':').filter(Boolean)
        .flatMap((directory) => entriesOf(directory).filter(({ name }) => {
          const inode = this.vfs.resolveInode(`${directory}/${name}`);
          return inode?.type === 'file' && (inode.permissions & 0o111) !== 0;
        }).map(({ name }) => name));
      case 'file':
      case 'directory': {
        const base = word.slice(0, word.lastIndexOf('/') + 1);
        const directory = this.vfs.normalizePath(base === '' ? '.' : base, this.cwd);
        return entriesOf(directory).filter(({ name }) => source === 'file' || isDirectory(`${directory}/${name}`)).map(({ name }) => `${base}${name}`);
      }
      case 'user': return this.userMgr.getAllUsers().map(({ username }) => username);
      case 'group': return this.userMgr.getAllGroups().map(({ name }) => name);
      case 'service': return (this.vfs.readFile('/etc/services') ?? '').split('\n').map(parseServicesRecord).flatMap((record) => (record === null ? [] : [record.name]));
      case 'hostname': return (this.vfs.readFile('/etc/hosts') ?? '').split('\n').flatMap((line) => line.replace(/#.*/, '').trim().split(/\s+/).slice(1));
      default: return this.jobTable.list()
        .filter((job) => source === 'job' || (source === 'running' ? job.isRunning() : job.isStopped()))
        .map(({ command }) => command.split(' ')[0]);
    }
  }

  private shellIntrospection(searchPath = this.commandEnvironment().PATH ?? '', shell: PresentedShell | null = null): ShellIntrospection {
    const pathDirs = searchPath === '' ? [] : searchPath.split(':').map((directory) => directory === '' ? '.' : directory);
    const vfs = this.vfs;
    const cwd = this.cwd;
    const toLocation = (path: string): FileLocation => {
      const inode = vfs.resolveInode(vfs.normalizePath(path, cwd));
      const slash = path.lastIndexOf('/');
      return {
        path,
        directory: slash > 0 ? path.slice(0, slash) : '/',
        basename: path.slice(slash + 1),
        executable: inode ? (inode.permissions & 0o111) !== 0 : true,
      };
    };
    return {
      pathDirs,
      aliasValue: (n) => this.aliases.get(n)?.value,
      functionDefinition: (n) => {
        const body = this.functions.get(n);
        return body === undefined ? undefined : functionDefinition(n, body, { posix: this.liveShellOptions(this._cmdEnv ?? {}).includes('posix') }).slice(0, -1);
      },
      keywordDescription: (n) => SHELL_CATALOG.keyword(n)?.description,
      builtinInfo: (n) => {
        const b = shell?.isDisabled(n) === true ? undefined : SHELL_CATALOG.builtin(n);
        return b ? { description: b.description, special: b.special } : undefined;
      },
      hashedLocation: (n) => {
        const path = shell?.hashedPath(n);
        return path === undefined ? null : toLocation(path);
      },
      fileMatches: (n) => {
        const out: FileLocation[] = [];
        if (n.includes('/')) {
          const abs = vfs.normalizePath(n, cwd);
          if (vfs.exists(abs) && vfs.getType(abs) !== 'directory') out.push(toLocation(abs));
          return out;
        }
        for (const dir of pathDirs) {
          const p = `${dir}/${n}`;
          const file = vfs.normalizePath(p, cwd);
          if (vfs.exists(file) && vfs.getType(file) !== 'directory') out.push(toLocation(p));
        }
        return out;
      },
    };
  }

  private handleWhich(args: string[]): { output: string; exitCode: number; stderr?: string } {
    let all = false;
    let silent = false;
    let index = 0;
    for (; index < args.length; index++) {
      const word = args[index];
      if (word === '--') { index++; break; }
      if (!word.startsWith('-') || word === '-') break;
      for (const letter of word.slice(1)) {
        if (letter === 'a') all = true;
        else if (letter === 's') silent = true;
        else return { output: `Illegal option -${letter}\nUsage: /usr/bin/which [-as] args`, exitCode: 2 };
      }
    }
    const names = args.slice(index);
    if (names.length === 0) return { output: '', exitCode: 1 };

    const resolver = new CommandResolver(this.shellIntrospection());
    const out: string[] = [];
    let allFound = true;
    for (const name of names) {
      const files = resolver.resolveAll(name, { forcePath: true }).filter(r => r.kind === 'file');
      if (files.length === 0) { allFound = false; continue; }
      if (all) for (const f of files) out.push(f.path!);
      else out.push(files[0].path!);
    }
    return { output: silent ? '' : out.join('\n'), exitCode: allFound ? 0 : 1 };
  }

  private handleWhereis(args: string[]): { output: string; exitCode: number; stderr?: string; interleaved?: string } {
    return asDispatch(runWhereis({
      environment: (name) => this.env.get(name),
      list: (directory) => {
        const entries = this.vfs.listDirectory(this.vfs.normalizePath(directory, '/'));
        return entries ? entries.filter((entry) => entry.name !== '.' && entry.name !== '..').map((entry) => entry.name) : null;
      },
      identity: (directory) => this.vfs.resolveInode(this.vfs.normalizePath(directory, '/'))?.id ?? null,
      canonical: (directory) => this.vfs.realpath(this.vfs.normalizePath(directory, '/')),
    }, args));
  }

  private handleType(args: string[]): { output: string; exitCode: number; stderr?: string } {
    const { options, operands: names, letters } = builtinCall('type', args);
    const form = options.filter(({ letter }) => 'tpP'.includes(letter)).at(-1)?.letter;
    const typeOnly = form === 't';
    const pathOnly = form === 'p' || form === 'P';
    const all = letters.has('a');
    const forcePath = letters.has('P');
    const skipFunctions = letters.has('f');
    const resolver = new CommandResolver(this.shellIntrospection(undefined, this.presentedShell));
    const out: string[] = [];
    const errors: string[] = [];
    let exitCode = 0;
    for (const name of names) {
      const resolutions = resolver.resolveAll(name, { forcePath, skipFunctions, all });
      const found = resolutions[0].kind !== 'not-found';
      if (!found) {
        exitCode = 1;
        if (!typeOnly && !pathOnly) errors.push(`bash: type: ${name}: not found`);
        continue;
      }
      if (typeOnly) {
        const words = (all ? resolutions : [resolutions[0]]).map(r => r.typeWord).filter(Boolean);
        out.push(...words);
      } else if (pathOnly) {
        const files = resolutions.filter(r => r.kind === 'file');
        if (all) out.push(...files.map(f => f.path!));
        else if (files.length > 0 && (forcePath || resolutions[0].kind === 'file')) out.push(files[0].path!);
      } else {
        const shown = all ? resolutions : [resolutions[0]];
        out.push(...shown.map(r => r.describe()));
      }
    }
    return { output: out.join('\n'), exitCode, ...(errors.length === 0 ? {} : { stderr: `${errors.join('\n')}\n` }) };
  }

  private static readonly STANDARD_DESCRIPTORS: ReadonlySet<number> = new Set([0, 1, 2]);

  private testFacts: Partial<TestFacts> = {};

  private handleTest(cmd: string, args: string[]): { output: string; exitCode: number; stderr?: string } {
    const fs: TestFs = {
      exists: (p) => this.fileAccess().exists(p),
      resolveInode: (p) => this.fileAccess().resolveInode(p),
      getType: (p, follow) => this.fileAccess().getType(p, follow),
      normalizePath: (p, cwd) => this.vfs.normalizePath(p, cwd),
    };
    const env: TestEnv = {
      uid: this.userMgr.currentUid,
      gid: this.userMgr.currentGid,
      cwd: this.cwd,
      isSet: this.testFacts.setVariables && ((name) => this.testFacts.setVariables!.has(name)),
      isReference: this.testFacts.references && ((name) => this.testFacts.references!.has(name)),
      isEnabled: (option) => this.testFacts.enabledOptions?.has(option) === true,
      isatty: (fd) => this.isTerminalStream(fd) && this._cmdEnv?.['SSH_NO_TTY'] !== '1' && this.env.get('SSH_NO_TTY') !== '1',
    };
    const r = runTest(fs, env, args, cmd === '[');
    this.testFacts = {};
    return r.stderr === '' ? { output: '', exitCode: r.exitCode } : { output: '', stderr: `${r.stderr}\n`, exitCode: r.exitCode };
  }

  private handleExpr(args: string[]): { output: string; exitCode: number } {
    return asDispatch(runExpr(args));
  }

  private handleWatch(args: string[]): { output: string; exitCode: number } {
    const hostname = kernelHostname(this.vfs);
    const r = runWatch(args, {
      hostname,
      now: () => {
        return formatLocalTime('%a %b %e %H:%M:%S %Y', this.wallNow(), this.localZone());
      },
      run: (cmdline) => this.dispatchFromInterpreter(cmdline, this._cmdEnv),
    });
    return { output: r.output, exitCode: r.exitCode };
  }

  handleDeluser(args: string[], program: DeluserProgram = 'deluser'): { output: string; exitCode: number; stderr: string; interleaved: string } {
    const { stdout, stderr, interleaved, exitCode } = runDeluser(program, {
      accounts: this.userMgr,
      vfs: this.vfs,
      callerUid: this.userMgr.currentUid,
      mounts: () => this.mountTable.list().map(({ target, fstype }) => ({ target, fstype })),
      runProgram: (path, programArgs) => this.runChildProgram(path, programArgs),
    }, args);
    return { output: stdout, stderr, exitCode, interleaved };
  }

  private runChildProgram(path: string, args: readonly string[]): { output: string; status: number } {
    return this.executeChild([path, ...args].map(shellQuote).join(' '));
  }

  /** Check if the current user is allowed to use sudo at all (any rule,
   *  any command) — the real sudoers policy chain, not just group
   *  membership; fails closed if the chain has a syntax error anywhere. */
  canSudo(): boolean {
    const user = this.userMgr.currentUser;
    if (user === 'root' || this.userMgr.currentUid === 0) return true;
    return this.sudoPolicy().engine?.hasAnyAccess(this.sudoActor(user)) === true;
  }

  // ─── Skeleton files ───────────────────────────────────────────────

  createSkeletonFiles(home: string, uid: number, gid: number): void {
    copyTree(this.vfs, IAM_PATHS.skel, home, { uid, gid });
  }

  // ─── Environment variable expansion ───────────────────────────────

  private expandEnvVars(str: string): string {
    // Only expand variables that exist in env — leave unknown $VARS intact (for scripts)
    return str.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (match, name) => {
      return this.env.has(name) ? this.env.get(name)! : match;
    }).replace(/\$([A-Za-z_][A-Za-z0-9_]*)/g, (match, name) => {
      return this.env.has(name) ? this.env.get(name)! : match;
    });
  }

  /** Get current working directory */
  getCwd(): string { return this.cwd; }
  wallClockMs(): number { return this.wallNow(); }

  userHomeDirectory(uid: number): string | null {
    return this.userMgr.getUserByUid(uid)?.home ?? null;
  }

  readRefusal(absolutePath: string, uid: number, gid: number): string | null {
    if (uid === 0) return null;
    const user = this.userMgr.uidToName(uid);
    const groups = this.userMgr.getUserGroups(user);
    const actor = { uid, gid, gids: groups.map((group) => group.gid), user, groupNames: groups.map((group) => group.name) };
    const refusal = this.vfs.path(absolutePath, '/', actor).openRefusal();
    return refusal === 'Permission denied' ? refusal : null;
  }

  private editorHost(): OperatingDirectoryHost & RcHost {
    const absolute = (path: string): string => this.vfs.normalizePath(path, this.cwd);
    const uid = this.userMgr.currentUid;
    const gid = this.userMgr.currentGid;
    return {
      identity: () => ({ user: this.userMgr.uidToName(uid), host: kernelHostname(this.vfs), pid: 0 }),
      resolvePath: absolute,
      exists: (path) => this.vfs.exists(absolute(path)),
      kindOf: (path) => this.editorPathKind(path),
      canonicalPath: (path) => this.vfs.realpath(absolute(path), this.cwd, true),
      readFile: (path) => this.vfs.readFile(absolute(path)),
      readError: (path) => this.readRefusal(absolute(path), uid, gid),
      homeDirectory: () => this.userHomeDirectory(uid),
      environmentVariable: (name) => this.commandEnvironment()[name] ?? null,
    };
  }

  editorPathKind(path: string): 'missing' | 'file' | 'directory' | 'device' | 'fifo' {
    const type = this.vfs.getType(this.vfs.normalizePath(path, this.cwd));
    if (type === null) return 'missing';
    return type === 'chardev' || type === 'blockdev' || type === 'socket' ? 'device' : type === 'symlink' ? 'file' : type;
  }
  getUmask(): number { return this.umask; }

  /**
   * Le nom sous lequel la session s'est ouverte, celui que `logname` rend.
   * Il survit à `su` et `sudo` — c'est tout l'intérêt de la commande —
   * d'où le fond de la pile plutôt que `currentUser`, exactement la
   * dérivation que `loginUid` utilise déjà pour l'audit.
   */
  loginName(): string {
    return this.suStack.length > 0 ? this.suStack[0].user : this.userMgr.currentUser;
  }

  /** Le registre des sessions ouvertes, celui que `who`/`w`/`users` lisent. */
  getSessionTable(): SshSessionTable | null { return this.sessionTable; }

  /**
   * Les modules chargés dans le noyau — `lsmod`, `modinfo`, `/proc/modules`.
   * Construite tard, et non comme champ, parce qu'elle est **dérivée du
   * matériel** : le pilote listé doit être celui de la carte réseau de
   * cette machine, et la version celle de son noyau.
   */
  get kernelModules(): KernelModuleTable {
    if (!this._kernelModules) {
      this._kernelModules = new KernelModuleTable(
        this.hardware.adapters[0]?.driver ?? 'e1000',
        this.identity.kernel.release,
        (name) => this.mountTable.list().filter(({ fstype }) => fstype === name).length,
        (message, priority) => this.logMgr.logKernel('kernel', message, priority),
      );
    }
    return this._kernelModules;
  }

  /** Set current working directory (used when temporarily impersonating another user, e.g. cron/su) */
  setCwd(path: string): void { this.cwd = path; }

  /** Read a file from the virtual filesystem (returns null if not found) */
  readFile(path: string): string | null {
    return this.readForUser(path);
  }

  /** Tab completion: returns matching completions for a partial input */
  getCompletions(partial: string): string[] {
    const programmed = this.programmedCompletions(partial);
    return programmed ?? this.ordinaryCompletions(partial);
  }

  private completionOutput = '';

  takeCompletionOutput(): string {
    const output = this.completionOutput;
    this.completionOutput = '';
    return output;
  }

  private programmedCompletions(partial: string): string[] | null {
    const { completions } = this.shellMemory;
    if (completions.size === 0 || !isProgrammableCompletionOn(this.env.get('BASHOPTS'))) return null;
    const typed = typedCommand(partial);
    const found = specFor(typed, completions);
    if (found === null) return null;
    const request: TypedCompletion = { ...found, word: typed.word, line: typed.line, words: typed.words, index: typed.words.length - 1, matches: [] };
    const status = this.lastExitCode;
    const variables = this.buildEnvVars();
    this.completionOutput = this.applyInterpreterResult(this.runInsideShell('bash', '', variables, { interactive: true, login: false, completing: request }), this.cwd, variables);
    this.lastExitCode = status;
    const { options } = found.spec;
    if (request.matches.length === 0) return options.has('default') || options.has('bashdefault') ? null : [];
    const whole = partial.slice(partial.search(/\S*$/));
    const kept = whole.slice(0, whole.length - typed.word.length);
    const names = [...new Set(request.matches)];
    const spelled = producesFileNames(found.spec)
      ? names.map((name) => (this.vfs.getType(this.vfs.normalizePath(this.expandTilde(name), this.cwd)) === 'directory' && !name.endsWith('/') ? `${name}/` : name))
      : names;
    const ending = spelled.length === 1 && !spelled[0].endsWith('/') && !options.has('nospace') ? ' ' : '';
    return (options.has('nosort') ? spelled : [...spelled].sort()).map((name) => `${kept}${name}${ending}`);
  }

  private ordinaryCompletions(partial: string): string[] {
    const trimmed = partial.trimStart();
    if (!trimmed) return [];

    // Split into words — complete the last word
    const parts = trimmed.split(/\s+/);
    const word = parts[parts.length - 1] || '';

    // Environment variable completion: $VAR or ${VAR
    const dollarMatch = word.match(/^(\$\{?)([A-Za-z_][A-Za-z0-9_]*)?$/);
    if (dollarMatch) {
      const sigil = dollarMatch[1];
      const varPrefix = dollarMatch[2] || '';
      const closeBrace = sigil === '${' ? '}' : '';
      const names = this.getEnvVarNames(varPrefix);
      return names.map(n => sigil + n + closeBrace).sort();
    }

    const isFirstWord = parts.length <= 1;
    // After `sudo`, complete commands for the next word
    const afterSudo = parts.length === 2 && parts[0] === 'sudo';

    if (isFirstWord || afterSudo) {
      const prefix = isFirstWord ? word : parts[1];
      // For script execution ./foo, or absolute/home paths, complete as path
      if (prefix.startsWith('./') || prefix.startsWith('/') || prefix.startsWith('~')) {
        return this.getPathCompletions(prefix);
      }
      return this.getCommandCompletions(prefix);
    }

    // Complete file/directory paths
    return this.getPathCompletions(word);
  }

  cmdLogrotate(args: string[]): { output: string; exitCode: number } {
    const system = new VfsLogrotateSystem({
      vfs: this.vfs,
      cwd: () => this.cwd,
      umask: () => this.umask,
      uid: () => this.userMgr.currentUid,
      gid: () => this.userMgr.currentGid,
      pid: () => this.currentBashPid(),
      nowMs: () => this.wallNow(),
      zone: () => this.localZone(),
      lookupUser: (name) => this.userMgr.getUser(name)?.uid ?? null,
      lookupGroup: (name) => this.userMgr.getGroup(name)?.gid ?? null,
      userExists: (uid) => this.userMgr.getUserByUid(uid) !== undefined,
      groupExists: (gid) => this.userMgr.getGroupByGid(gid) !== undefined,
      homeDirectory: () => this.userMgr.getUser(this.userMgr.currentUser)?.home ?? null,
      shell: (command) => {
        const output = this.execute(command);
        return { output, exitCode: this.lastExitCode };
      },
      deviceOf: (path) => this.mountTable.deviceOf(path),
      gzip: {
        compress: (content, name, mtimeMs) => gzipText(content, name, mtimeMs),
        decompress: (content) => gunzipText(content),
      },
    });
    return runLogrotate(system, args);
  }

  private lsofRows(): LsofRow[] {
    const rows: LsofRow[] = [];
    const procs = this.processMgr.list();
    for (const p of procs) {
      const owner = { command: p.comm, pid: p.pid, uid: p.uid, user: p.user };
      rows.push({
        ...owner, fd: 'cwd', access: ' ',
        type: 'DIR', device: '8,1', sizeOff: '4096', node: '2', name: p.cwd ?? '/', links: this.vfs.resolveInode(p.cwd ?? '/')?.linkCount,
      });
      for (const { fd, file, target } of openDescriptors(this.descriptorSourcesFor(p.pid))) {
        const inode = file === undefined ? null : file.description?.inode ?? this.vfs.resolveInode(file.path);
        if (inode?.type !== 'file') continue;
        rows.push({
          ...owner, fd: String(fd), access: file?.mode === 'r' ? 'r' : file?.mode === 'rw' ? 'u' : 'w',
          type: 'REG', device: '8,1', sizeOff: String(inode.size), node: String(inode.id), name: target, links: inode.linkCount,
        });
      }
    }
    for (const row of this.kernelSocketRows()) {
      const { entry } = row;
      if (row.state === 'TIME_WAIT' || row.state === 'SYN_RECEIVED') continue;
      const local = entry.localAddress === '0.0.0.0' || entry.localAddress === '::' ? '*' : entry.localAddress;
      const ipv6 = entry.localAddress.includes(':');
      for (const owner of row.holders) if (owner.fd !== null) rows.push({
        command: owner.name, pid: owner.pid, uid: owner.uid, user: this.userMgr.uidToName(owner.uid), fd: String(owner.fd), access: 'u',
        type: ipv6 ? 'IPv6' : 'IPv4', device: String(entry.id), sizeOff: '0t0',
        node: entry.protocol.toUpperCase(),
        name: entry.remoteAddress === '*'
          ? `${local}:${entry.localPort}${entry.protocol === 'tcp' ? ' (LISTEN)' : ''}`
          : `${local}:${entry.localPort}->${entry.remoteAddress}:${entry.remotePort} (${row.state})`,
        inet: {
          protocol: entry.protocol === 'udp' ? 'udp' : 'tcp', family: ipv6 ? 6 : 4, localAddress: entry.localAddress, localPort: entry.localPort,
          remoteAddress: entry.remoteAddress, remotePort: entry.remotePort, state: entry.remoteAddress === '*' && entry.protocol === 'tcp' ? 'LISTEN' : row.state,
        },
      });
    }
    return rows.sort((a, b) => a.pid - b.pid);
  }

  private cmdLsof(args: string[]): { output: string; exitCode: number; stderr?: string; interleaved?: string } {
    const run = runLsof(args, this.lsofRows(), {
      uidOf: (name) => this.userMgr.getUser(name)?.uid ?? null,
      statFailure: (path) => (this.path(path).exists() ? null : this.path(path).absence()),
      linkAt: (path) => {
        const entry = this.path(path).lstatNode();
        return entry?.type === 'symlink' ? this.vfs.linkTarget(entry) : null;
      },
      absolute: (path) => this.vfs.normalizePath(path, this.cwd),
    });
    return run.stderr === ''
      ? { output: run.stdout, exitCode: run.exitCode }
      : { output: run.stdout, exitCode: run.exitCode, stderr: run.stderr, interleaved: run.stderr + run.stdout };
  }

  private getEnvVarNames(prefix: string): string[] {
    const all = new Set<string>(Object.keys(this.buildEnvVars()));
    const names: string[] = [];
    for (const key of all) {
      if (!prefix || key.startsWith(prefix)) names.push(key);
    }
    return names;
  }

  registeredCommandNames: () => readonly string[] = () => [];
  registeredManual: (name: string) => CommandManual | null = () => null;

  private readonly manualDatabase = new ManualDatabase({
    commandManual: (name) => {
      const documented = COREUTILS_DOCS[name as keyof typeof COREUTILS_DOCS];
      if (documented === undefined) return this.registeredManual(name);
      return { name, section: '1', synopsis: name, summary: name, body: manualBodyFromHelp(documented.help) };
    },
    commandNames: () => this.registeredCommandNames(),
    linkedManuals: (isAsked) => manualsBehindLinks(this.vfs, isAsked),
  });

  hasManualPage(page: string): boolean {
    const [, name, section] = /^(.*?)(?:\((.+)\))?$/.exec(page)!;
    return this.manualDatabase.pagesNamed(name, section ?? null).length > 0;
  }

  private manualFile(name: string): string {
    const [page] = this.manualDatabase.pagesNamed(name);
    return compressedManual(page === undefined ? '' : `${renderManual(page, this.manualDatabase.bodyOf(page), 80)}\n`);
  }

  private manualEnvironment(): ManualEnvironment {
    return { database: this.manualDatabase, columns: this.terminalColumns(), locale: this.commandEnvironment().LANG ?? 'C' };
  }

  private knownCommandSet(): ReadonlySet<string> {
    const registered = this.registeredCommandNames();
    return registered.length === 0 ? KNOWN_LINUX_COMMAND_SET : new Set([...KNOWN_LINUX_COMMANDS, ...registered]);
  }

  private getCommandCompletions(prefix: string): string[] {
    const unique = Array.from(this.knownCommandSet());
    if (!prefix) return unique.sort();
    return unique.filter(c => c.startsWith(prefix)).sort();
  }

  private runNohup(args: string[], stdin: string | undefined, outputPiped: boolean): { output: string; exitCode: number } {
    if (args.length === 0) {
      return nohupResult('', 125, "nohup: missing operand\nTry 'nohup --help' for more information.");
    }
    if (args.length === 1 && (args[0] === '--help' || args[0] === '--version')) {
      return { output: COREUTILS_DOCS.nohup[args[0] === '--help' ? 'help' : 'version'], exitCode: 0 };
    }
    const target = outputPiped ? null : this.nohupOutputFile();
    if (!outputPiped && target === null) {
      return nohupResult('', 125, `nohup: failed to open '${this.getHomeDir()}/nohup.out': Permission denied`);
    }
    const refused = this.execvpErrno(args[0]);
    if (refused !== null) {
      const ignoring = stdin === undefined ? 'ignoring input and ' : '';
      const notice = target === null ? `nohup: ${ignoring}redirecting stderr to stdout\n` : `nohup: ${ignoring}appending output to '${target.shown}'\n`;
      return this.wrapperExecFailure('nohup', args[0], refused, 'failed-to-run', notice);
    }
    return this.nohupDeliver(this.runWrapped(args, this._cmdEnv, stdin, true), stdin, target);
  }

  private nohupDeliver(
    run: { output: string; exitCode: number; stderr?: string },
    stdin: string | undefined,
    target: { path: string; shown: string } | null,
  ): { output: string; exitCode: number } {
    const ignoring = stdin === undefined ? 'ignoring input and ' : '';
    const merged = [run.output, run.stderr].filter(Boolean).join('\n');
    if (target === null) return nohupResult(merged, run.exitCode, `nohup: ${ignoring}redirecting stderr to stdout`);
    const body = merged && !merged.endsWith('\n') ? `${merged}\n` : merged;
    this.vfs.writeFile(target.path, body, this.ctx().uid, this.ctx().gid, NOHUP_OUT_UMASK, true, undefined, false);
    return nohupResult('', run.exitCode, `nohup: ${ignoring}appending output to '${target.shown}'`);
  }

  private networkCommandBehindWrapper(
    argv: string[], env: Record<string, string> | undefined, viaSudo: SudoLead | null,
    stdin: string | undefined, outputPiped: boolean | undefined,
  ): Promise<{ output: string; exitCode: number; stderr?: string }> | null {
    const run = (inner: string[], innerEnv: Record<string, string> | undefined, piped: boolean | undefined) => {
      if (inner.length === 0) return null;
      if (SHELL_INTERPRETERS.has(basenameOf(inner[0]))) return this.runBashOrShAsync(basenameOf(inner[0]), inner.slice(1), stdin);
      return this.isNetworkCommandName(inner[0])
        ? this.networkRunner?.(inner, innerEnv, viaSudo, stdin, piped) ?? null
        : this.networkCommandBehindWrapper(inner, innerEnv, viaSudo, stdin, piped);
    };
    const program = this.commandNamed(programBehindWrappers(argv)[0] ?? '');
    if (!this.isNetworkCommandName(program) && !(SHELL_INTERPRETERS.has(program) && argv.some(mentionsNetworkPath))) return null;
    const args = argv.slice(1);
    switch (argv[0]) {
      case 'timeout': {
        const parsed = parseTimeoutInvocation(args);
        if ('error' in parsed) return null;
        return this.runSupervised(parsed, () => run(parsed.command, env, outputPiped));
      }
      case 'env': {
        const plan = planEnv(args, env ?? Object.fromEntries(this.env));
        return plan.kind === 'run' ? run([...plan.command], plan.env, outputPiped) : null;
      }
      case 'nohup': {
        const target = outputPiped ? null : this.nohupOutputFile();
        if (!outputPiped && target === null) return null;
        return run(args, env, true)?.then((r) => this.nohupDeliver(r, stdin, target)) ?? null;
      }
      case 'systemd-cat': {
        const inner = wrappedArgv(argv[0], args);
        const own = this.toolProcess(argv);
        const deliver = this.journaling(planSystemdCat(args) as SystemdCatPlan, own.process.pid, inner[0]);
        return this.networkCommandInto(own, inner, (command) => run(command, env, true)?.then(deliver) ?? null);
      }
      case 'nice':
      case 'chrt':
      case 'ionice':
      case 'taskset':
      case 'choom':
      case 'prlimit':
        return this.networkProcessTool(argv[0], args, (command) => run(command, env, outputPiped));
      case 'setsid': {
        const request = planSetsid(args);
        const { exec } = request.outcome;
        if (exec === undefined || this.leavesTheSessionAtOnce(request)) return null;
        return this.networkCommandInto(this.processInNewSession(args, request.keepsTerminal), exec, (command) => run(command, env, outputPiped));
      }
      case 'flock': {
        const locked = this.lockFor(args);
        if ('answer' in locked) return Promise.resolve(locked.answer);
        const { own, command, before, release } = locked;
        const pending = this.withProcessIdentity(own.pid, () => run([...command], env, outputPiped));
        if (pending === null) {
          release(0);
          return null;
        }
        return pending.then((ran) => {
          release(ran.exitCode);
          return precededBy(before, ran);
        });
      }
      case 'stdbuf':
        return run([...wrappedArgv(argv[0], args)], env, outputPiped);
      default:
        return null;
    }
  }

  private networkProcessTool(
    name: string, args: string[], run: (command: string[]) => Promise<DispatchedCommand> | null,
  ): Promise<DispatchedCommand> | null {
    const own = this.toolProcess([name, ...args]);
    const plan = PROCESS_TOOLS[name](args, this.processToolHost(() => own.process));
    if (plan.exec === undefined) {
      this.endToolProcess(own, plan.exitCode);
      return null;
    }
    return this.networkCommandInto(own, plan.exec, run)?.then((ran) => precededBy(plan, ran)) ?? null;
  }

  private networkCommandInto(
    own: ReturnType<LinuxCommandExecutor['toolProcess']>, command: readonly string[], run: (command: string[]) => Promise<DispatchedCommand> | null,
  ): Promise<DispatchedCommand> | null {
    this.replaceImage(own.process, command);
    this.processOfNextTool = takesOverItsProcess(command) ? own.process.pid : null;
    const pending = this.withProcessIdentity(own.process.pid, () => run([...command]));
    if (pending === null) {
      this.endToolProcess(own, 0);
      return null;
    }
    return pending.then((ran) => {
      this.endToolProcess(own, ran.exitCode);
      return ran;
    });
  }

  private runTimeout(args: string[], stdin: string | undefined, outputPiped: boolean): { output: string; exitCode: number; stderr?: string } {
    const parsed = parseTimeoutInvocation(args);
    if ('error' in parsed) return { output: parsed.error, exitCode: TIMEOUT_EXIT_CANCELED };
    const refused = this.execvpErrno(parsed.command[0]);
    if (refused !== null) return this.wrapperExecFailure('timeout', parsed.command[0], refused, 'failed-to-run');
    const heldBefore = this.sessionHoldSeconds;
    this.waitScopes.push(0);
    let result: { output: string; exitCode: number; stderr?: string };
    let spent = 0;
    try {
      result = this.runWrapped(parsed.command, this._cmdEnv, stdin, outputPiped);
    } finally {
      spent = this.waitScopes.pop() ?? 0;
    }
    const held = this.sessionHoldSeconds - heldBefore;
    if (parsed.durationSeconds === 0 || held <= parsed.durationSeconds) {
      this.spendSeconds(spent);
      return result;
    }
    const notices = [timeoutNotice(parsed, parsed.signal)];
    let killedBy: Signal | null = null;
    if (TERMINATING_SIGNALS.has(parsed.signal)) {
      killedBy = parsed.signal;
      this.sessionHoldSeconds = heldBefore + parsed.durationSeconds;
      this.spendSeconds(Math.min(spent, parsed.durationSeconds));
    } else if (parsed.killAfterSeconds > 0 && held > parsed.durationSeconds + parsed.killAfterSeconds) {
      killedBy = 'SIGKILL';
      notices.push(timeoutNotice(parsed, 'SIGKILL'));
      this.sessionHoldSeconds = heldBefore + parsed.durationSeconds + parsed.killAfterSeconds;
      this.spendSeconds(Math.min(spent, parsed.durationSeconds + parsed.killAfterSeconds));
    } else {
      this.spendSeconds(spent);
    }
    const exitCode = killedBy === null
      ? (parsed.preserveStatus ? result.exitCode : TIMEOUT_EXIT_TIMEDOUT)
      : timedOutStatus(parsed, killedBy, 128 + SIGNAL_NUMBERS[killedBy]);
    return parsed.verbose
      ? { output: result.output, exitCode, stderr: notices.join('\n') }
      : { output: result.output, exitCode };
  }

  private runSupervised(
    invocation: TimeoutInvocation,
    start: () => Promise<{ output: string; exitCode: number; stderr?: string }> | null,
  ): Promise<{ output: string; exitCode: number; stderr?: string }> | null {
    const proc = this.processMgr.spawn({
      command: invocation.command.join(' '),
      comm: invocation.command[0].split('/').pop() ?? invocation.command[0],
      user: this.userMgr.currentUser,
      uid: this.userMgr.currentUid,
      gid: this.userMgr.currentGid,
      ppid: this.currentBashPid(),
      tty: this.controllingTerminal(),
      cwd: this.cwd,
    });
    this.supervisedPids.add(proc.pid);
    this.bashPids.push(proc.pid);
    let pending: Promise<{ output: string; exitCode: number; stderr?: string }> | null;
    try {
      pending = start();
    } finally {
      this.bashPids.pop();
    }
    if (pending === null) {
      this.supervisedPids.delete(proc.pid);
      this.processMgr.exit(proc.pid, 0);
      return null;
    }
    const scheduler = this.scheduler();
    const notices: string[] = [];
    let timedOut = false;
    const send = (signal: Signal): void => {
      if (!this.processMgr.get(proc.pid)) return;
      if (invocation.verbose) notices.push(timeoutNotice(invocation, signal));
      this.processMgr.kill(proc.pid, signal);
      this.processMgr.resume(proc.pid);
    };
    const timers: TimerHandle[] = [];
    if (invocation.durationSeconds > 0) {
      timers.push(scheduler.setTimeout(() => {
        timedOut = true;
        send(invocation.signal);
        if (invocation.killAfterSeconds > 0) {
          timers.push(scheduler.setTimeout(() => send('SIGKILL'), invocation.killAfterSeconds * 1000));
        }
      }, invocation.durationSeconds * 1000));
    }
    pending.catch(() => undefined);
    let stopListening = (): void => undefined;
    const preempted = new Promise<{ output: string; exitCode: number; stderr?: string }>((resolve) => {
      stopListening = this.processMgr.whenKilled(proc.pid, (signal) => {
        if (!this.signalAwarePids.has(proc.pid)) resolve({ output: '', exitCode: 128 + SIGNAL_NUMBERS[signal] });
      });
    });
    return Promise.race([pending, preempted]).then((result) => {
      stopListening();
      this.signalAwarePids.delete(proc.pid);
      for (const timer of timers) scheduler.clear(timer);
      this.supervisedPids.delete(proc.pid);
      if (this.processMgr.get(proc.pid)) this.processMgr.exit(proc.pid, result.exitCode);
      const killedBy = this.processMgr.lastKillSignal(proc.pid) ?? invocation.signal;
      const exitCode = timedOut ? timedOutStatus(invocation, killedBy, result.exitCode) : result.exitCode;
      const stderr = [result.stderr, ...notices].filter((line) => line).join('\n');
      return stderr ? { ...result, exitCode, stderr } : { ...result, exitCode };
    });
  }

  private appendToNohupOutput(cmdLine: string, text: string): void {
    if (splitRedirections(simpleTokenize(cmdLine)).stdoutPath !== undefined) return;
    const target = this.nohupOutputFile();
    if (target !== null) this.vfs.writeFile(target.path, text, this.ctx().uid, this.ctx().gid, NOHUP_OUT_UMASK, true, undefined, false);
  }

  private nohupOutputFile(): { path: string; shown: string } | null {
    const home = this.getHomeDir();
    for (const [dir, shown] of [[this.cwd, 'nohup.out'], [home, `${home}/nohup.out`]]) {
      const parent = this.vfs.resolveInode(dir);
      if (parent?.type === 'directory' && this.checkPermission(parent, 'w')) {
        return { path: this.vfs.normalizePath('nohup.out', dir), shown };
      }
    }
    return null;
  }

  private getHomeDir(): string {
    return this.userMgr.currentUid === 0 ? '/root' : `/home/${this.userMgr.currentUser}`;
  }

  private expandTilde(word: string): string {
    if (word === '~') return this.getHomeDir();
    if (word.startsWith('~/')) return this.getHomeDir() + word.slice(1);
    return word;
  }

  private getPathCompletions(word: string): string[] {
    // Determine directory to list and prefix to match
    let dir: string;
    let prefix: string;
    let displayPrefix: string;

    // Expand ~ for directory resolution but preserve display as typed
    const expanded = this.expandTilde(word);

    if (word.includes('/')) {
      const lastSlash = word.lastIndexOf('/');
      displayPrefix = word.slice(0, lastSlash + 1);
      prefix = word.slice(lastSlash + 1);
      const expandedDisplay = this.expandTilde(displayPrefix);
      dir = this.vfs.normalizePath(expandedDisplay, this.cwd);
    } else if (word === '~') {
      // Complete "~" itself to the home directory
      return [this.getHomeDir() + '/'];
    } else {
      displayPrefix = '';
      prefix = word;
      dir = this.cwd;
    }

    const entries = this.vfs.listDirectory(dir);
    if (!entries) return [];

    const matches: string[] = [];
    for (const entry of entries) {
      if (entry.name === '.' || entry.name === '..') continue;
      // Hide dotfiles unless prefix starts with a dot
      if (!prefix.startsWith('.') && entry.name.startsWith('.')) continue;
      if (!prefix || entry.name.startsWith(prefix)) {
        const suffix = entry.inode.type === 'directory' ? '/' : '';
        matches.push(displayPrefix + entry.name + suffix);
      }
    }

    return matches.sort();
  }

  /** Caller-identity seam for the archive coreutils (tar/gzip/zip…). */
  private runZgrep(variant: ZgrepVariant, args: string[], stdin: string | undefined): ForegroundResult {
    const archives = this.archiveCtx();
    const shell = this.ctx();
    return cmdZgrep(args, {
      stdin,
      gzip: (argv, input) => cmdGzip({ ...archives, stdin: input }, argv, 'gzip'),
      grep: (argv, input) => {
        const found = cmdGrep(shell, argv, input);
        const line = (text: string): string => (text === '' ? '' : `${text}\n`);
        if (found.stderr !== undefined) return { output: line(found.output), stderr: line(found.stderr), exitCode: found.exitCode };
        return found.exitCode === 2 ? { output: '', stderr: line(found.output), exitCode: 2 } : { output: line(found.output), exitCode: found.exitCode };
      },
      isRegularFile: (path) => this.vfs.resolveInode(this.vfs.normalizePath(path, archives.cwd))?.type === 'file',
      readFile: (path) => {
        const absolute = this.vfs.normalizePath(path, archives.cwd);
        const text = this.vfs.readFile(absolute);
        return text === null ? { refusal: this.vfs.readRefusal(absolute) ?? 'No such file or directory' } : { text };
      },
    }, variant);
  }

  private archiveCtx(): ArchiveCtx {
    // Mid-script `cd` lives in the interpreter's PWD until the script
    // ends; honour it so `cd /x && tar xf …` extracts where bash says.
    const envPwd = this._cmdEnv?.['PWD'];
    const cwd = envPwd &&
      this.vfs.resolveInode(envPwd)?.type === 'directory'
      ? envPwd : this.cwd;
    return {
      fs: this.vfs, cwd,
      uid: this.userMgr.currentUid, gid: this.userMgr.currentGid,
      umask: this.umask,
      userName: remembering((uid: number) => this.userMgr.uidToName(uid)),
      groupName: remembering((gid: number) => this.userMgr.gidToName(gid)),
      access: archiveAccessOf(this.vfs, this.pathActorOf(this.userMgr.currentUser) ?? { uid: this.userMgr.currentUid, gid: this.userMgr.currentGid }),
    };
  }

  /**
   * `apt install bind9` on real Debian/Ubuntu ships a default
   * /etc/bind/named.conf that just includes the options/local/default-zones
   * files — the admin is expected to edit those, not the top-level file.
   * Lay down that same skeleton (only if nothing is there yet) so a script
   * that writes named.conf.options/named.conf.local can validate/start
   * bind9 without also having to author the top-level include file itself.
   */
  /** `file` — classify from the REAL inode/content, never canned. */
  private fileHost(): FileHost {
    return {
      describe: (target, options) => this.describeFile(target, options),
      describeStream: (content, options) => this.describeFileContent(content, options),
      readRefusal: (path) => this.fileAccess().readRefusal(this.vfs.normalizePath(path, this.cwd)),
      readFile: (path) => this.readForUser(path),
      exists: (path) => this.vfs.exists(this.vfs.normalizePath(path, this.cwd)),
    };
  }

  private describeFile(target: string, options: FileDescribeOptions): string | null {
    const abs = this.vfs.normalizePath(target, this.cwd);
    const entry = this.fileAccess().resolveInode(abs, false);
    if (!entry) return null;
    if (entry.type === 'symlink') {
      const resolved = this.fileAccess().resolveInode(abs, true);
      if (options.follow) return resolved ? this.describeFile(this.vfs.realpath(abs) ?? abs, options) : null;
      return `${resolved ? '' : 'broken '}symbolic link to ${entry.target}`;
    }
    if (entry.type === 'directory') return 'directory';
    if (entry.type === 'chardev' || entry.type === 'blockdev') {
      if (options.special) return this.describeFileContent(this.vfs.readFile(abs) ?? '', options);
      const numbers = entry.rdev === undefined ? '' : ` (${entry.rdev.major}/${entry.rdev.minor})`;
      return `${entry.type === 'chardev' ? 'character' : 'block'} special${numbers}`;
    }
    if (entry.type === 'socket') return 'socket';
    if (entry.type === 'fifo') return 'fifo (named pipe)';
    const text = this.fileAccess().readFile(abs);
    return text === null ? 'regular file, no read permission' : this.describeFileContent(text, options);
  }

  private describeFileContent(whole: string, options: FileDescribeOptions): string {
    const content = options.byteLimit === null ? whole : whole.slice(0, options.byteLimit);
    if (content.length === 0) return 'empty';
    const archive = describeArchiveContent(content);
    if (archive) return archive;
    const capture = describePcapFile(fileTextToBytes(content));
    if (capture) return capture;
    const textual = !options.excluded.has('ascii') && !options.excluded.has('text');
    // eslint-disable-next-line no-control-regex
    if (/[\x00-\x08\x0e-\x1f]/.test(content)) return 'data';
    if (!textual) return 'data';
    if (content.startsWith('#!')) {
      if (options.excluded.has('soft')) return 'ASCII text';
      return scriptDescription(content.slice(2, content.indexOf('\n') > 0 ? content.indexOf('\n') : undefined));
    }
    const attributes: string[] = [];
    const longest = Math.max(...content.split('\n').map((line) => line.replace(/\r$/, '').length));
    if (longest > 299) attributes.push(`with very long lines (${longest})`);
    if (/\r\n/.test(content)) attributes.push('with CRLF line terminators');
    if (!content.includes('\n')) attributes.push('with no line terminators');
    return ['ASCII text', ...attributes].join(', ');
  }
}

// ─── small parsing helpers (kept private to this file) ────────────────

/** A backgrounded listener (`nc -l`/`ncat -l`) runs until killed, like a
 *  real daemon — there's no literal duration to parse, unlike `sleep N`. */
const FOREVER_MS = 100 * 365 * 86_400_000;

function backgroundArgv(cmdLine: string): string[] {
  const typed = simpleTokenize(cmdLine);
  return [...programBehindWrappers(typed[0] === 'sudo' ? sudoRunCommand(typed.slice(1)) : typed)];
}

function waitsForTraffic(cmdLine: string): boolean {
  const argv = backgroundArgv(cmdLine);
  return argv.length > 0 && basenameOf(argv[0]) === 'tcpdump';
}

function endsByItself(cmdLine: string): boolean {
  const words = simpleTokenize(cmdLine).map(basenameOf);
  return words.includes('timeout') || /\s-c\s*\d+/.test(cmdLine);
}

function isBackgroundListener(cmdLine: string): boolean {
  const argv = backgroundArgv(cmdLine);
  if (argv.length === 0) return false;
  const head = basenameOf(argv[0]);
  if (head === 'tail') return argv.slice(1).some((a) => /^-[A-Za-z]*[fF]/.test(a) || a.startsWith('--follow'));
  if (head !== 'nc' && head !== 'ncat') return false;
  return argv.slice(1).some((a) => a === '-l' || (/^-[a-zA-Z]+$/.test(a) && a.includes('l')));
}

function quoteShellWord(word: string): string {
  if (/^[A-Za-z0-9_@%+=:,./~-]+$/.test(word)) return word;
  return `'${word.replace(/'/g, "'\\''")}'`;
}

const CLOCK_TICK_MS = 0.001;
const MINUTE_MS = 60_000;
const RTC_RESOLUTION_MS = 1000;
const CLOCK_JUMP_CRON_ADOPTS_MS = 180 * MINUTE_MS;
const MOST_MINUTES_WATCHED = 20_000;

const scriptProcessName = (command: string): string => basenameOf(command.split(' ', 1)[0].replace(/^-/, ''));

const JOB_CONTROL_SIGNALS: ReadonlySet<Signal> = new Set(['SIGSTOP', 'SIGTSTP', 'SIGTTIN', 'SIGTTOU', 'SIGCONT']);

function isSingleSimpleCommand(input: string): boolean {
  let quote: '"' | "'" | null = null;
  let escaped = false;
  for (const c of input) {
    if (escaped) { escaped = false; continue; }
    if (c === '\\' && quote !== "'") { escaped = true; continue; }
    if (quote) {
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (';|&\n()`'.includes(c)) return false;
  }
  return true;
}

function endsWithUnquotedAmp(input: string): boolean {
  let quote: '"' | "'" | null = null;
  let escaped = false;
  let lastAmpAt = -1;
  let prevCh = '';
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (escaped) { escaped = false; prevCh = c; continue; }
    if (c === '\\' && quote !== "'") { escaped = true; prevCh = c; continue; }
    if (quote) {
      if (c === quote) quote = null;
      prevCh = c; continue;
    }
    if (c === '"' || c === "'") { quote = c; prevCh = c; continue; }
    if (c === '&' && prevCh !== '&' && input[i + 1] !== '&') {
      lastAmpAt = i;
    }
    prevCh = c;
  }
  if (lastAmpAt < 0) return false;
  // Only treat as background if nothing but whitespace follows.
  return /^\s*$/.test(input.slice(lastAmpAt + 1));
}

/** Minimal quote-aware tokenizer for the helpers above. */
function simpleTokenize(input: string): string[] {
  const out: string[] = [];
  let buf = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === quote) quote = null;
      else buf += ch;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (/\s/.test(ch)) {
      if (buf) { out.push(buf); buf = ''; }
      continue;
    }
    buf += ch;
  }
  if (buf) out.push(buf);
  return out;
}

function leadingAssignments(argv: string[]): { assigned: Record<string, string>; rest: string[] } {
  const assigned: Record<string, string> = {};
  let index = 0;
  for (; index < argv.length; index++) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(argv[index]);
    if (match === null) break;
    assigned[match[1]] = match[2];
  }
  return { assigned, rest: argv.slice(index) };
}

function basenameOf(path: string): string {
  const i = path.lastIndexOf('/');
  return i >= 0 ? path.slice(i + 1) : path;
}

export interface DispatchedCommand {
  readonly output: string;
  readonly exitCode: number;
  readonly stderr?: string;
  readonly interleaved?: string;
  readonly chunks?: ReadonlyArray<{ readonly fd: 1 | 2; readonly text: string }>;
}

type ToolStreams = Pick<ToolOutcome, 'stdout' | 'stderr' | 'interleaved'>;

const SILENT: ToolStreams = { stdout: '', stderr: '', interleaved: '' };

function precededBy(before: ToolStreams, ran: DispatchedCommand): DispatchedCommand {
  if (before.interleaved === '') return ran;
  return {
    ...ran, output: before.stdout + ran.output, stderr: before.stderr + (ran.stderr ?? ''),
    interleaved: before.interleaved + (ran.interleaved ?? ran.output + (ran.stderr ?? '')),
  };
}

const NOHUP_OUT_UMASK = 0o177;
type ShellLaunchMode = 'command' | 'script' | 'stdin' | 'none';

interface ShellLaunchRun {
  readonly kind: 'command' | 'script' | 'stdin';
  readonly text: string;
  readonly arg0: string;
  readonly positional: string[];
  readonly variables: Record<string, string>;
  readonly preamble: { readonly output: string; readonly stderr: string };
  readonly identity: { readonly shellName: string; readonly dashDiagnostics: boolean; readonly restricted: boolean; readonly interactive: boolean; readonly login: boolean };
}

type ShellLaunch = PlannedLaunch & { readonly memory: ShellMemory };

type PlannedLaunch = ShellLaunchRun | { readonly kind: 'exit'; readonly result: { output: string; exitCode: number; stderr?: string } };

const CLASSICAL_JOB_NAME = /^[a-zA-Z0-9_-]+$/;
const HIERARCHICAL_JOB_NAME = /^_?([a-z0-9_.]+-)+[a-z0-9]+$/;
const TRADITIONAL_JOB_NAME = /^[a-z0-9][a-z0-9-]*$/;
const DPKG_LEFTOVER = /^[a-z0-9-].*dpkg-(old|dist|new|tmp)$/;
const MOTD_SCRIPTS = '/etc/update-motd.d';
const MOTD_SCRIPT_PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';
const HISTORY_FILE_UMASK = 0o177;
const isProgrammableCompletionOn = (shopt: string | undefined): boolean => shopt === undefined || shopt.split(':').includes('progcomp');
const INTERACTIVE_SHELLOPTS = 'braceexpand:emacs:hashall:histexpand:history:interactive-comments:monitor';

const TIMEOUT_EXIT_TIMEDOUT = 124;
const TIMEOUT_EXIT_CANCELED = 125;
const TIMEOUT_TRY_HELP = "Try 'timeout --help' for more information.";

const TIMEOUT_LONG_OPTIONS: readonly LongOption[] = [
  { name: 'foreground', letter: 'f', takesArgument: false },
  { name: 'kill-after', letter: 'k', takesArgument: true },
  { name: 'preserve-status', letter: 'p', takesArgument: false },
  { name: 'signal', letter: 's', takesArgument: true },
  { name: 'verbose', letter: 'v', takesArgument: false },
];

const TERMINATING_SIGNALS: ReadonlySet<Signal> = new Set<Signal>([
  'SIGHUP', 'SIGINT', 'SIGQUIT', 'SIGKILL', 'SIGTERM', 'SIGUSR1', 'SIGUSR2', 'SIGPIPE', 'SIGALRM',
]);

interface TimeoutInvocation {
  readonly durationSeconds: number;
  readonly signal: Signal;
  readonly killAfterSeconds: number;
  readonly preserveStatus: boolean;
  readonly verbose: boolean;
  readonly command: string[];
}

function withBothStreams<T extends { output: string; stderr?: string; interleaved?: string }>(result: T): T {
  if (result.interleaved !== undefined || !result.stderr) return result;
  const output = result.output === '' || result.output.endsWith('\n') ? result.output : `${result.output}\n`;
  return { ...result, output: output + result.stderr };
}

function parseTimeoutInvocation(args: readonly string[]): TimeoutInvocation | { error: string } {
  const refuse = (line?: string) => ({ error: line === undefined ? TIMEOUT_TRY_HELP : `${line}\n${TIMEOUT_TRY_HELP}` });
  let signal: Signal = 'SIGTERM';
  let killAfterSeconds = 0;
  let preserveStatus = false;
  let verbose = false;
  const operands: string[] = [];
  for (const item of shortOptions(args, '+fk:ps:v', TIMEOUT_LONG_OPTIONS)) {
    if (item.kind === 'operand') {
      operands.push(item.value);
      continue;
    }
    if (item.kind !== 'option') return refuse(getoptDiagnostic('timeout', item));
    const value = item.argument ?? '';
    if (item.letter === 'k') {
      const seconds = parseDuration(value);
      if (seconds === null) return refuse(`timeout: invalid time interval ${quoteLocale(value)}`);
      killAfterSeconds = seconds;
    } else if (item.letter === 's') {
      const parsed = parseSignalArg(value);
      if (parsed === null || value.startsWith('-')) return refuse(`timeout: ${quoteLocale(value)}: invalid signal`);
      signal = parsed;
    } else if (item.letter === 'p') {
      preserveStatus = true;
    } else if (item.letter === 'v') {
      verbose = true;
    }
  }
  if (operands.length < 2) return refuse();
  const durationSeconds = parseDuration(operands[0]);
  if (durationSeconds === null) return refuse(`timeout: invalid time interval ${quoteLocale(operands[0])}`);
  return { durationSeconds, signal, killAfterSeconds, preserveStatus, verbose, command: operands.slice(1) };
}

function inputNeedsOf(argv: readonly string[]): InputNeeds {
  const name = basenameOf(argv[0] ?? '');
  if (name === 'timeout') {
    const invocation = parseTimeoutInvocation(argv.slice(1));
    if ('error' in invocation) return ANYTHING;
    const inner = inputNeedsOf(invocation.command);
    if (invocation.durationSeconds === 0) return inner;
    return { ...inner, limitMs: invocation.durationSeconds * 1000, expiredStatus: timedOutStatus(invocation, invocation.signal, 128 + SIGNAL_NUMBERS[invocation.signal]) };
  }
  if (COMMAND_WRAPPERS.has(name) && name !== 'xargs') return inputNeedsOf(wrappedArgv(name, argv.slice(1)));
  return name === 'head' ? { ...EVERYTHING, enough: headIsServed(argv.slice(1)) } : EVERYTHING;
}

function timeoutNotice(invocation: TimeoutInvocation, signal: Signal): string {
  return `timeout: sending signal ${signal.replace(/^SIG/, '')} to command ${quoteLocale(invocation.command[0])}`;
}

function timedOutStatus(invocation: TimeoutInvocation, killedBy: Signal, commandStatus: number): number {
  return invocation.preserveStatus || killedBy === 'SIGKILL' ? commandStatus : TIMEOUT_EXIT_TIMEDOUT;
}

function nohupResult(output: string, exitCode: number, stderr: string): { output: string; exitCode: number } {
  return { output, exitCode, stderr } as { output: string; exitCode: number };
}

function extractCommandHead(input: string): string | null {
  let s = input.trimStart();
  while (/^[A-Za-z_][A-Za-z_0-9]*=/.test(s)) {
    const sp = s.search(/\s/);
    if (sp === -1) return null;
    s = s.slice(sp + 1).trimStart();
  }
  const m = s.match(/^([A-Za-z_][A-Za-z_0-9.-]*)/);
  if (!m) return null;
  const head = m[1];
  if (head === 'sudo' || head === 'nohup' || head === 'time') {
    return extractCommandHead(s.slice(head.length));
  }
  return head;
}

/**
 * Parse a `run-parts --umask` value. Accepts a 3- or 4-digit octal mask
 * (optionally surrounded by whitespace) in the range 000..0777. Returns
 * the numeric mask, or null when the value is not a valid umask.
 */
function parseRunPartsUmask(raw: string): number | null {
  const v = raw.trim();
  if (!/^[0-7]{3,4}$/.test(v)) return null;
  const n = parseInt(v, 8);
  if (Number.isNaN(n) || n > 0o777) return null;
  return n;
}

function agentDirectorySuffix(): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from({ length: 10 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
}

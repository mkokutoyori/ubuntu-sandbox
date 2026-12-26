import { configDiagnostics, type ConfigDiagnostic, type ConfigGrammar, type ConfigHandler } from './ConfigFiles';
import { remembered } from '@/network/core/Remembered';
import type { UnitSuffix } from './DependencyGraph';

const words = (list: string): readonly string[] => list.trim().split(/\s+/);

const EXEC = words(`
  WorkingDirectory RootDirectory RootImage RootImageOptions RootHash RootHashSignature RootVerity ExtensionImages MountImages User Group
  SupplementaryGroups Nice OOMScoreAdjust CoredumpFilter IOSchedulingClass IOSchedulingPriority CPUSchedulingPolicy CPUSchedulingPriority
  CPUSchedulingResetOnFork CPUAffinity NUMAPolicy NUMAMask UMask Environment EnvironmentFile PassEnvironment UnsetEnvironment DynamicUser RemoveIPC
  StandardInput StandardOutput StandardError StandardInputText StandardInputData TTYPath TTYReset TTYVHangup TTYVTDisallocate SyslogIdentifier
  SyslogFacility SyslogLevel SyslogLevelPrefix LogLevelMax LogRateLimitIntervalSec LogRateLimitBurst LogExtraFields Capabilities SecureBits
  CapabilityBoundingSet AmbientCapabilities TimerSlackNSec NoNewPrivileges KeyringMode ProtectProc ProcSubset SystemCallFilter SystemCallArchitectures
  SystemCallErrorNumber SystemCallLog MemoryDenyWriteExecute RestrictNamespaces RestrictRealtime RestrictSUIDSGID RestrictAddressFamilies
  LockPersonality LimitCPU LimitFSIZE LimitDATA LimitSTACK LimitCORE LimitRSS LimitNOFILE LimitAS LimitNPROC LimitMEMLOCK LimitLOCKS LimitSIGPENDING
  LimitMSGQUEUE LimitNICE LimitRTPRIO LimitRTTIME ReadWriteDirectories ReadOnlyDirectories InaccessibleDirectories ReadWritePaths ReadOnlyPaths
  InaccessiblePaths ExecPaths NoExecPaths BindPaths BindReadOnlyPaths TemporaryFileSystem PrivateTmp PrivateDevices ProtectKernelTunables
  ProtectKernelModules ProtectKernelLogs ProtectClock ProtectControlGroups NetworkNamespacePath IPCNamespacePath LogNamespace PrivateNetwork
  PrivateUsers PrivateMounts PrivateIPC ProtectSystem ProtectHome MountFlags MountAPIVFS Personality RuntimeDirectoryPreserve RuntimeDirectoryMode
  RuntimeDirectory StateDirectoryMode StateDirectory CacheDirectoryMode CacheDirectory LogsDirectoryMode LogsDirectory ConfigurationDirectoryMode
  ConfigurationDirectory SetCredential LoadCredential TimeoutCleanSec PAMName IgnoreSIGPIPE UtmpIdentifier UtmpMode SELinuxContext AppArmorProfile
  SmackProcessLabel ProtectHostname
`);

const KILL = words(`
  SendSIGKILL SendSIGHUP KillMode KillSignal RestartKillSignal FinalKillSignal WatchdogSignal
`);

const CGROUP = words(`
  Slice AllowedCPUs AllowedMemoryNodes CPUAccounting CPUWeight StartupCPUWeight CPUShares StartupCPUShares CPUQuota CPUQuotaPeriodSec MemoryAccounting
  MemoryMin DefaultMemoryMin DefaultMemoryLow MemoryLow MemoryHigh MemoryMax MemorySwapMax MemoryLimit DeviceAllow DevicePolicy IOAccounting IOWeight
  StartupIOWeight IODeviceWeight IOReadBandwidthMax IOWriteBandwidthMax IOReadIOPSMax IOWriteIOPSMax IODeviceLatencyTargetSec BlockIOAccounting
  BlockIOWeight StartupBlockIOWeight BlockIODeviceWeight BlockIOReadBandwidth BlockIOWriteBandwidth TasksAccounting TasksMax Delegate
  DisableControllers IPAccounting IPAddressAllow IPAddressDeny IPIngressFilterPath IPEgressFilterPath ManagedOOMSwap ManagedOOMMemoryPressure
  ManagedOOMMemoryPressureLimit ManagedOOMPreference NetClass BPFProgram SocketBindAllow SocketBindDeny
`);

const SECTION_KEYS: Readonly<Record<string, readonly string[]>> = {
  Unit: words(`
  Description Documentation SourcePath Requires Requisite Wants BindsTo BindTo Upholds Conflicts Before After OnSuccess OnFailure PropagatesReloadTo
  PropagateReloadTo ReloadPropagatedFrom PropagateReloadFrom PropagatesStopTo StopPropagatedFrom PartOf JoinsNamespaceOf RequiresOverridable
  RequisiteOverridable RequiresMountsFor StopWhenUnneeded RefuseManualStart RefuseManualStop AllowIsolate DefaultDependencies OnSuccessJobMode
  OnFailureJobMode OnFailureIsolate IgnoreOnIsolate IgnoreOnSnapshot JobTimeoutSec JobRunningTimeoutSec JobTimeoutAction JobTimeoutRebootArgument
  StartLimitIntervalSec StartLimitInterval StartLimitBurst StartLimitAction FailureAction SuccessAction FailureActionExitStatus SuccessActionExitStatus
  RebootArgument ConditionPathExists ConditionPathExistsGlob ConditionPathIsDirectory ConditionPathIsSymbolicLink ConditionPathIsMountPoint
  ConditionPathIsReadWrite ConditionPathIsEncrypted ConditionDirectoryNotEmpty ConditionFileNotEmpty ConditionFileIsExecutable ConditionNeedsUpdate
  ConditionFirstBoot ConditionArchitecture ConditionFirmware ConditionVirtualization ConditionHost ConditionKernelCommandLine ConditionKernelVersion
  ConditionSecurity ConditionCapability ConditionACPower ConditionMemory ConditionCPUs ConditionEnvironment ConditionUser ConditionGroup
  ConditionControlGroupController ConditionOSRelease AssertPathExists AssertPathExistsGlob AssertPathIsDirectory AssertPathIsSymbolicLink
  AssertPathIsMountPoint AssertPathIsReadWrite AssertPathIsEncrypted AssertDirectoryNotEmpty AssertFileNotEmpty AssertFileIsExecutable
  AssertNeedsUpdate AssertFirstBoot AssertArchitecture AssertVirtualization AssertHost AssertKernelCommandLine AssertKernelVersion AssertSecurity
  AssertCapability AssertACPower AssertMemory AssertCPUs AssertEnvironment AssertUser AssertGroup AssertControlGroupController AssertOSRelease
  CollectMode
  `),
  Service: [...EXEC, ...CGROUP, ...KILL, ...words(`
  PIDFile ExecCondition ExecStartPre ExecStart ExecStartPost ExecReload ExecStop ExecStopPost RestartSec TimeoutSec TimeoutStartSec TimeoutStopSec
  TimeoutAbortSec TimeoutStartFailureMode TimeoutStopFailureMode RuntimeMaxSec WatchdogSec StartLimitInterval StartLimitBurst StartLimitAction
  FailureAction RebootArgument Type Restart PermissionsStartOnly RootDirectoryStartOnly RemainAfterExit GuessMainPID RestartPreventExitStatus
  RestartForceExitStatus SuccessExitStatus SysVStartPriority NonBlocking BusName FileDescriptorStoreMax NotifyAccess Sockets BusPolicy
  USBFunctionDescriptors USBFunctionStrings OOMPolicy
  `)],
  Socket: [...EXEC, ...CGROUP, ...KILL, ...words(`
  ListenStream ListenDatagram ListenSequentialPacket ListenFIFO ListenNetlink ListenSpecial ListenMessageQueue ListenUSBFunction SocketProtocol
  BindIPv6Only Backlog BindToDevice ExecStartPre ExecStartPost ExecStopPre ExecStopPost TimeoutSec SocketUser SocketGroup SocketMode DirectoryMode
  Accept FlushPending Writable MaxConnections MaxConnectionsPerSource KeepAlive KeepAliveTimeSec KeepAliveIntervalSec KeepAliveProbes DeferAcceptSec
  NoDelay Priority ReceiveBuffer SendBuffer IPTOS IPTTL Mark PipeSize FreeBind Transparent Broadcast PassCredentials PassSecurity PassPacketInfo
  Timestamping TCPCongestion ReusePort MessageQueueMaxMessages MessageQueueMessageSize RemoveOnStop Symlinks FileDescriptorName Service
  TriggerLimitIntervalSec TriggerLimitBurst SmackLabel SmackLabelIPIn SmackLabelIPOut SELinuxContextFromNet
  `)],
  Slice: CGROUP,
  Scope: [...CGROUP, ...KILL, ...words('RuntimeMaxSec TimeoutStopSec')],
  Timer: words(`
  OnCalendar OnActiveSec OnBootSec OnStartupSec OnUnitActiveSec OnUnitInactiveSec OnClockChange OnTimezoneChange Persistent WakeSystem
  RemainAfterElapse FixedRandomDelay AccuracySec RandomizedDelaySec Unit
  `),
  Path: words(`
  PathExists PathExistsGlob PathChanged PathModified DirectoryNotEmpty Unit MakeDirectory DirectoryMode
  `),
  Scope: [...CGROUP, ...KILL, ...words(`
  RuntimeMaxSec TimeoutStopSec
  `)],
  Install: words(`
  Alias WantedBy RequiredBy Also DefaultInstance
  `),
};

const REMOVED_KEYS: ReadonlySet<string> = new Set(['BusPolicy', 'Capabilities', 'IgnoreOnSnapshot', 'NetClass', 'SysVStartPriority']);

const SECTION_OF_TYPE: Readonly<Record<UnitSuffix, readonly string[]>> = {
  service: ['Unit', 'Service', 'Install'], socket: ['Unit', 'Socket', 'Install'], timer: ['Unit', 'Timer', 'Install'], path: ['Unit', 'Path', 'Install'], target: ['Unit', 'Install'],
  slice: ['Unit', 'Slice', 'Install'], scope: ['Unit', 'Scope', 'Install'],
};

const LOG_INFO = 6;
const noHandling = (): void => undefined;

function handlersOf(section: string): Array<readonly [string, ConfigHandler]> {
  return SECTION_KEYS[section].map((key) => [`${section}.${key}`, REMOVED_KEYS.has(key)
    ? (_value, at, warn) => warn(`Support for option ${at.key}= has been removed and it is ignored`, LOG_INFO)
    : noHandling]);
}

const GRAMMARS = new Map<UnitSuffix, ConfigGrammar>();

function grammarOf(type: UnitSuffix): ConfigGrammar {
  const known = GRAMMARS.get(type);
  if (known !== undefined) return known;
  const sections = SECTION_OF_TYPE[type];
  const grammar = { sections, handlers: new Map(sections.flatMap(handlersOf)) };
  GRAMMARS.set(type, grammar);
  return grammar;
}

interface UnitFragment {
  readonly path: string;
  readonly content: string;
}

interface KnownProblems {
  readonly content: string;
  readonly problems: readonly ConfigDiagnostic[];
}

const PROBLEMS = new Map<UnitSuffix, Map<string, KnownProblems>>();

export function unitFileProblems(type: UnitSuffix, fragments: readonly UnitFragment[]): ConfigDiagnostic[] {
  return fragments.flatMap(({ path, content }) => {
    const known = PROBLEMS.get(type)?.get(path);
    if (known?.content === content) return known.problems;
    const problems = Object.freeze(configDiagnostics(path, content, grammarOf(type)));
    const ofType = PROBLEMS.get(type) ?? new Map<string, KnownProblems>();
    PROBLEMS.set(type, ofType);
    return remembered(ofType, path, { content, problems }).problems;
  });
}

export function inFileOrder(problems: readonly ConfigDiagnostic[], fragments: readonly UnitFragment[]): ConfigDiagnostic[] {
  const place = ({ file }: ConfigDiagnostic): number => fragments.findIndex(({ path }) => path === file);
  return [...problems].sort((a, b) => place(a) - place(b) || a.line - b.line);
}

const names = (list: string): readonly string[] => list.trim().split(/\s+/);

const CONTROL_GROUP = names(`
  DevicePolicy Slice ManagedOOMSwap ManagedOOMMemoryPressure ManagedOOMPreference ManagedOOMMemoryPressureLimit CPUAccounting MemoryAccounting
  IOAccounting BlockIOAccounting TasksAccounting IPAccounting CPUWeight StartupCPUWeight IOWeight StartupIOWeight CPUShares StartupCPUShares
  AllowedCPUs AllowedMemoryNodes BlockIOWeight StartupBlockIOWeight DisableControllers Delegate MemoryMin DefaultMemoryLow DefaultMemoryMin MemoryLow
  MemoryHigh MemoryMax MemorySwapMax MemoryLimit TasksMax CPUQuota CPUQuotaPeriodSec DeviceAllow BlockIOReadBandwidth BlockIOWriteBandwidth
  IODeviceWeight BlockIODeviceWeight IODeviceLatencyTargetSec IPAddressAllow IPAddressDeny IPIngressFilterPath IPEgressFilterPath BPFProgram
  SocketBindAllow SocketBindDeny IOReadBandwidthMax IOWriteBandwidthMax IOReadIOPSMax IOWriteIOPSMax
`);

const EXECUTION = names(`
  User Group UtmpIdentifier UtmpMode PAMName TTYPath WorkingDirectory RootDirectory SyslogIdentifier ProtectSystem ProtectHome SELinuxContext
  RootImage RootVerity RuntimeDirectoryPreserve Personality KeyringMode ProtectProc ProcSubset NetworkNamespacePath IPCNamespacePath LogNamespace
  IgnoreSIGPIPE TTYVHangup TTYReset TTYVTDisallocate PrivateTmp PrivateDevices PrivateNetwork PrivateUsers PrivateMounts PrivateIPC NoNewPrivileges
  SyslogLevelPrefix MemoryDenyWriteExecute RestrictRealtime DynamicUser RemoveIPC ProtectKernelTunables ProtectKernelModules ProtectKernelLogs
  ProtectClock ProtectControlGroups MountAPIVFS CPUSchedulingResetOnFork LockPersonality ProtectHostname RestrictSUIDSGID ReadWriteDirectories
  ReadOnlyDirectories InaccessibleDirectories ReadWritePaths ReadOnlyPaths InaccessiblePaths ExecPaths NoExecPaths RuntimeDirectory StateDirectory
  CacheDirectory LogsDirectory ConfigurationDirectory SupplementaryGroups SystemCallArchitectures SyslogLevel LogLevelMax SyslogFacility SecureBits
  CPUSchedulingPolicy CPUSchedulingPriority OOMScoreAdjust CoredumpFilter Nice SystemCallErrorNumber IOSchedulingClass IOSchedulingPriority
  RuntimeDirectoryMode StateDirectoryMode CacheDirectoryMode LogsDirectoryMode ConfigurationDirectoryMode UMask TimerSlackNSec LogRateLimitIntervalSec
  LogRateLimitBurst MountFlags Environment UnsetEnvironment PassEnvironment EnvironmentFile SetCredential LoadCredential LogExtraFields StandardInput
  StandardOutput StandardError StandardInputText StandardInputData AppArmorProfile SmackProcessLabel CapabilityBoundingSet AmbientCapabilities
  CPUAffinity NUMAPolicy NUMAMask RestrictAddressFamilies SystemCallFilter SystemCallLog RestrictNamespaces BindPaths BindReadOnlyPaths
  TemporaryFileSystem RootHash RootHashSignature RootImageOptions MountImages ExtensionImages LimitCPU LimitFSIZE LimitDATA LimitSTACK LimitCORE
  LimitRSS LimitNOFILE LimitAS LimitNPROC LimitMEMLOCK LimitLOCKS LimitSIGPENDING LimitMSGQUEUE LimitNICE LimitRTPRIO LimitRTTIME LimitCPUSoft
  LimitFSIZESoft LimitDATASoft LimitSTACKSoft LimitCORESoft LimitRSSSoft LimitNOFILESoft LimitASSoft LimitNPROCSoft LimitMEMLOCKSoft LimitLOCKSSoft
  LimitSIGPENDINGSoft LimitMSGQUEUESoft LimitNICESoft LimitRTPRIOSoft LimitRTTIMESoft
`);

const KILLING = names(`
  KillMode SendSIGHUP SendSIGKILL KillSignal RestartKillSignal FinalKillSignal WatchdogSignal
`);

const SERVICE = names(`
  PIDFile Type Restart BusName NotifyAccess USBFunctionDescriptors USBFunctionStrings OOMPolicy TimeoutStartFailureMode TimeoutStopFailureMode
  PermissionsStartOnly RootDirectoryStartOnly RemainAfterExit GuessMainPID RestartSec TimeoutStartSec TimeoutStopSec TimeoutAbortSec RuntimeMaxSec
  WatchdogSec TimeoutSec FileDescriptorStoreMax ExecCondition ExecStartPre ExecStart ExecStartPost ExecConditionEx ExecStartPreEx ExecStartEx
  ExecStartPostEx ExecReload ExecStop ExecStopPost ExecReloadEx ExecStopEx ExecStopPostEx RestartPreventExitStatus RestartForceExitStatus
  SuccessExitStatus
`);

const SOCKET = names(`
  Accept FlushPending Writable KeepAlive NoDelay FreeBind Transparent Broadcast PassCredentials PassSecurity PassPacketInfo ReusePort RemoveOnStop
  SELinuxContextFromNet Priority IPTTL Mark IPTOS Backlog MaxConnections MaxConnectionsPerSource KeepAliveProbes TriggerLimitBurst SocketMode
  DirectoryMode MessageQueueMaxMessages MessageQueueMessageSize TimeoutSec KeepAliveTimeSec KeepAliveIntervalSec DeferAcceptSec
  TriggerLimitIntervalSec ReceiveBuffer SendBuffer PipeSize ExecStartPre ExecStartPost ExecReload ExecStopPost SmackLabel SmackLabelIPIn
  SmackLabelIPOut TCPCongestion BindToDevice BindIPv6Only FileDescriptorName SocketUser SocketGroup Timestamping Symlinks SocketProtocol ListenStream
  ListenDatagram ListenSequentialPacket ListenNetlink ListenSpecial ListenMessageQueue ListenFIFO ListenUSBFunction
`);

const TIMER = names(`
  WakeSystem RemainAfterElapse Persistent OnTimezoneChange OnClockChange FixedRandomDelay AccuracySec RandomizedDelaySec OnActiveSec OnBootSec
  OnStartupSec OnUnitActiveSec OnUnitInactiveSec OnCalendar
`);

const PATH = names(`
  MakeDirectory DirectoryMode PathExists PathExistsGlob PathChanged PathModified DirectoryNotEmpty
`);

const UNIT = names(`
  Description SourcePath OnFailureJobMode JobTimeoutAction JobTimeoutRebootArgument StartLimitAction FailureAction SuccessAction RebootArgument
  CollectMode StopWhenUnneeded RefuseManualStart RefuseManualStop AllowIsolate IgnoreOnIsolate DefaultDependencies JobTimeoutSec JobRunningTimeoutSec
  StartLimitIntervalSec StartLimitBurst SuccessActionExitStatus FailureActionExitStatus Documentation RequiresMountsFor Markers Requires Requisite
  Wants BindsTo PartOf Upholds RequiredBy RequisiteOf WantedBy BoundBy UpheldBy ConsistsOf Conflicts ConflictedBy Before After OnSuccess OnSuccessOf OnFailure
  OnFailureOf Triggers TriggeredBy PropagatesReloadTo ReloadPropagatedFrom PropagatesStopTo StopPropagatedFrom JoinsNamespaceOf References
  ReferencedBy InSlice SliceOf
`);

export const UNIT_SECTION_NAMES: ReadonlySet<string> = new Set(UNIT);

export const BOOLEAN_NAMES: ReadonlySet<string> = new Set(names(`
  CPUAccounting MemoryAccounting IOAccounting BlockIOAccounting TasksAccounting IPAccounting IgnoreSIGPIPE TTYVHangup TTYReset TTYVTDisallocate
  PrivateTmp PrivateDevices PrivateNetwork PrivateUsers PrivateMounts PrivateIPC NoNewPrivileges SyslogLevelPrefix MemoryDenyWriteExecute
  RestrictRealtime DynamicUser RemoveIPC ProtectKernelTunables ProtectKernelModules ProtectKernelLogs ProtectClock ProtectControlGroups MountAPIVFS
  CPUSchedulingResetOnFork LockPersonality ProtectHostname RestrictSUIDSGID SendSIGHUP SendSIGKILL SloppyOptions LazyUnmount ForceUnmount
  ReadwriteOnly MakeDirectory PermissionsStartOnly RootDirectoryStartOnly RemainAfterExit GuessMainPID Accept FlushPending Writable KeepAlive NoDelay
  FreeBind Transparent Broadcast PassCredentials PassSecurity PassPacketInfo ReusePort RemoveOnStop SELinuxContextFromNet WakeSystem RemainAfterElapse
  Persistent OnTimezoneChange OnClockChange FixedRandomDelay StopWhenUnneeded RefuseManualStart RefuseManualStop AllowIsolate IgnoreOnIsolate
  DefaultDependencies
`));

export const TIMESPAN_NAMES: ReadonlySet<string> = new Set(names(`
  TimeoutIdleSec LogRateLimitIntervalSec TimeoutSec RuntimeMaxSec TimeoutStopSec RestartSec TimeoutStartSec TimeoutAbortSec WatchdogSec
  KeepAliveTimeSec KeepAliveIntervalSec DeferAcceptSec TriggerLimitIntervalSec AccuracySec RandomizedDelaySec JobTimeoutSec JobRunningTimeoutSec
  StartLimitIntervalSec
`));

export const TIMER_ELAPSE_NAMES: ReadonlySet<string> = new Set(['OnActiveSec', 'OnBootSec', 'OnStartupSec', 'OnUnitActiveSec', 'OnUnitInactiveSec']);

export const ASSIGNABLE_NAMES: Readonly<Record<'service' | 'socket' | 'timer' | 'path' | 'scope' | 'slice', ReadonlySet<string>>> = {
  service: new Set([...CONTROL_GROUP, ...EXECUTION, ...KILLING, ...SERVICE, ...UNIT]),
  socket: new Set([...CONTROL_GROUP, ...EXECUTION, ...KILLING, ...SOCKET, ...UNIT]),
  timer: new Set([...TIMER, ...UNIT]),
  path: new Set([...PATH, ...UNIT]),
  scope: new Set([...CONTROL_GROUP, ...KILLING, 'RuntimeMaxSec', 'TimeoutStopSec', ...UNIT]),
  slice: new Set([...CONTROL_GROUP, ...UNIT]),
};

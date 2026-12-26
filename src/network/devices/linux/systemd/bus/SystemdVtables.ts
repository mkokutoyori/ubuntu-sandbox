import { vtableOf } from './BusVtable';

const DBUS_MANAGER_BUS_MANAGER = `
  p|Version|s||c p|Features|s||c p|Virtualization|s||c p|Architecture|s||c p|Tainted|s||c p|FirmwareTimestamp|t||c p|FirmwareTimestampMonotonic|t||c
  p|LoaderTimestamp|t||c p|LoaderTimestampMonotonic|t||c p|KernelTimestamp|t||c p|KernelTimestampMonotonic|t||c p|InitRDTimestamp|t||c
  p|InitRDTimestampMonotonic|t||c p|UserspaceTimestamp|t||c p|UserspaceTimestampMonotonic|t||c p|FinishTimestamp|t||c p|FinishTimestampMonotonic|t||c
  p|SecurityStartTimestamp|t||c p|SecurityStartTimestampMonotonic|t||c p|SecurityFinishTimestamp|t||c p|SecurityFinishTimestampMonotonic|t||c
  p|GeneratorsStartTimestamp|t||c p|GeneratorsStartTimestampMonotonic|t||c p|GeneratorsFinishTimestamp|t||c p|GeneratorsFinishTimestampMonotonic|t||c
  p|UnitsLoadStartTimestamp|t||c p|UnitsLoadStartTimestampMonotonic|t||c p|UnitsLoadFinishTimestamp|t||c p|UnitsLoadFinishTimestampMonotonic|t||c
  p|InitRDSecurityStartTimestamp|t||c p|InitRDSecurityStartTimestampMonotonic|t||c p|InitRDSecurityFinishTimestamp|t||c
  p|InitRDSecurityFinishTimestampMonotonic|t||c p|InitRDGeneratorsStartTimestamp|t||c p|InitRDGeneratorsStartTimestampMonotonic|t||c
  p|InitRDGeneratorsFinishTimestamp|t||c p|InitRDGeneratorsFinishTimestampMonotonic|t||c p|InitRDUnitsLoadStartTimestamp|t||c
  p|InitRDUnitsLoadStartTimestampMonotonic|t||c p|InitRDUnitsLoadFinishTimestamp|t||c p|InitRDUnitsLoadFinishTimestampMonotonic|t||c w|LogLevel|s
  w|LogTarget|s p|NNames|u p|NFailedUnits|u||e p|NJobs|u p|NInstalledJobs|u p|NFailedJobs|u p|Progress|d p|Environment|as p|ConfirmSpawn|b||c
  p|ShowStatus|b p|UnitPath|as||c p|DefaultStandardOutput|s||c p|DefaultStandardError|s||c w|RuntimeWatchdogUSec|t w|RebootWatchdogUSec|t
  w|ShutdownWatchdogUSec|t||h w|KExecWatchdogUSec|t w|ServiceWatchdogs|b p|ControlGroup|s p|SystemState|s p|ExitCode|y p|DefaultTimerAccuracyUSec|t||c
  p|DefaultTimeoutStartUSec|t||c p|DefaultTimeoutStopUSec|t||c p|DefaultTimeoutAbortUSec|t p|DefaultRestartUSec|t||c
  p|DefaultStartLimitIntervalUSec|t||c p|DefaultStartLimitIntervalSec|t||ch p|DefaultStartLimitInterval|t||ch p|DefaultStartLimitBurst|u||c
  p|DefaultCPUAccounting|b||c p|DefaultBlockIOAccounting|b||c p|DefaultMemoryAccounting|b||c p|DefaultTasksAccounting|b||c p|DefaultLimitCPU|t||c
  p|DefaultLimitCPUSoft|t||c p|DefaultLimitFSIZE|t||c p|DefaultLimitFSIZESoft|t||c p|DefaultLimitDATA|t||c p|DefaultLimitDATASoft|t||c
  p|DefaultLimitSTACK|t||c p|DefaultLimitSTACKSoft|t||c p|DefaultLimitCORE|t||c p|DefaultLimitCORESoft|t||c p|DefaultLimitRSS|t||c
  p|DefaultLimitRSSSoft|t||c p|DefaultLimitNOFILE|t||c p|DefaultLimitNOFILESoft|t||c p|DefaultLimitAS|t||c p|DefaultLimitASSoft|t||c
  p|DefaultLimitNPROC|t||c p|DefaultLimitNPROCSoft|t||c p|DefaultLimitMEMLOCK|t||c p|DefaultLimitMEMLOCKSoft|t||c p|DefaultLimitLOCKS|t||c
  p|DefaultLimitLOCKSSoft|t||c p|DefaultLimitSIGPENDING|t||c p|DefaultLimitSIGPENDINGSoft|t||c p|DefaultLimitMSGQUEUE|t||c
  p|DefaultLimitMSGQUEUESoft|t||c p|DefaultLimitNICE|t||c p|DefaultLimitNICESoft|t||c p|DefaultLimitRTPRIO|t||c p|DefaultLimitRTPRIOSoft|t||c
  p|DefaultLimitRTTIME|t||c p|DefaultLimitRTTIMESoft|t||c p|DefaultTasksMax|t p|TimerSlackNSec|t||c p|DefaultOOMPolicy|s||c p|CtrlAltDelBurstAction|s||c
  m|GetUnit|s|o|u|name,unit m|GetUnitByPID|u|o|u|pid,unit m|GetUnitByInvocationID|ay|o|u|invocation_id,unit m|GetUnitByControlGroup|s|o|u|cgroup,unit
  m|LoadUnit|s|o|u|name,unit m|StartUnit|ss|o|u|name,mode,job m|StartUnitReplace|sss|o|u|old_unit,new_unit,mode,job m|StopUnit|ss|o|u|name,mode,job
  m|ReloadUnit|ss|o|u|name,mode,job m|RestartUnit|ss|o|u|name,mode,job m|TryRestartUnit|ss|o|u|name,mode,job m|ReloadOrRestartUnit|ss|o|u|name,mode,job
  m|ReloadOrTryRestartUnit|ss|o|u|name,mode,job
  m|EnqueueUnitJob|sss|uososa(uosos)|u|name,job_type,job_mode,job_id,job_path,unit_id,unit_path,job_type,affected_jobs
  m|KillUnit|ssi||u|name,whom,signal m|CleanUnit|sas||u|name,mask m|FreezeUnit|s||u|name m|ThawUnit|s||u|name m|ResetFailedUnit|s||u|name
  m|SetUnitProperties|sba(sv)||u|name,runtime,properties m|BindMountUnit|sssbb||u|name,source,destination,read_only,mkdir
  m|MountImageUnit|sssbba(ss)||u|name,source,destination,read_only,mkdir,options m|RefUnit|s||u|name m|UnrefUnit|s||u|name
  m|StartTransientUnit|ssa(sv)a(sa(sv))|o|u|name,mode,properties,aux,job m|GetUnitProcesses|s|a(sus)|u|name,processes
  m|AttachProcessesToUnit|ssau||u|unit_name,subcgroup,pids m|AbandonScope|s||u|name m|GetJob|u|o|u|id,job m|GetJobAfter|u|a(usssoo)|u|id,jobs
  m|GetJobBefore|u|a(usssoo)|u|id,jobs m|CancelJob|u||u|id m|ClearJobs|||u m|ResetFailed|||u m|SetShowStatus|s|||mode m|ListUnits||a(ssssssouso)|u|units
  m|ListUnitsFiltered|as|a(ssssssouso)|u|states,units m|ListUnitsByPatterns|asas|a(ssssssouso)|u|states,patterns,units
  m|ListUnitsByNames|as|a(ssssssouso)|u|names,units m|ListJobs||a(usssoo)|u|jobs m|Subscribe|||u m|Unsubscribe|||u m|Dump||s|u|output
  m|DumpByFileDescriptor||h|u|fd m|CreateSnapshot|sb|o|hu|name,cleanup,unit m|RemoveSnapshot|s||hu|name m|Reload|||u m|Reexecute|||u m|Exit m|Reboot
  m|PowerOff m|Halt m|KExec m|SwitchRoot|ss|||new_root,init m|SetEnvironment|as||u|assignments m|UnsetEnvironment|as||u|names
  m|UnsetAndSetEnvironment|asas||u|names,assignments m|EnqueueMarkedJobs||ao|u|jobs m|ListUnitFiles||a(ss)|u|unit_files
  m|ListUnitFilesByPatterns|asas|a(ss)|u|states,patterns,unit_files m|GetUnitFileState|s|s|u|file,state
  m|EnableUnitFiles|asbb|ba(sss)|u|files,runtime,force,carries_install_info,changes m|DisableUnitFiles|asb|a(sss)|u|files,runtime,changes
  m|EnableUnitFilesWithFlags|ast|ba(sss)|u|files,flags,carries_install_info,changes m|DisableUnitFilesWithFlags|ast|a(sss)|u|files,flags,changes
  m|ReenableUnitFiles|asbb|ba(sss)|u|files,runtime,force,carries_install_info,changes m|LinkUnitFiles|asbb|a(sss)|u|files,runtime,force,changes
  m|PresetUnitFiles|asbb|ba(sss)|u|files,runtime,force,carries_install_info,changes
  m|PresetUnitFilesWithMode|assbb|ba(sss)|u|files,mode,runtime,force,carries_install_info,changes
  m|MaskUnitFiles|asbb|a(sss)|u|files,runtime,force,changes m|UnmaskUnitFiles|asb|a(sss)|u|files,runtime,changes
  m|RevertUnitFiles|as|a(sss)|u|files,changes m|SetDefaultTarget|sb|a(sss)|u|name,force,changes m|GetDefaultTarget||s|u|name
  m|PresetAllUnitFiles|sbb|a(sss)|u|mode,runtime,force,changes m|AddDependencyUnitFiles|asssbb|a(sss)|u|files,target,type,runtime,force,changes
  m|GetUnitFileLinks|sb|as|u|name,runtime,links m|SetExitCode|y||u|number m|LookupDynamicUserByName|s|u|u|name,uid
  m|LookupDynamicUserByUID|u|s|u|uid,name m|GetDynamicUsers||a(us)|u|users s|UnitNew|so|||id,unit s|UnitRemoved|so|||id,unit s|JobNew|uos|||id,job,unit
  s|JobRemoved|uoss|||id,job,unit,result s|StartupFinished|tttttt|||firmware,loader,kernel,initrd,userspace,total s|UnitFilesChanged
  s|Reloading|b|||active
`;

const DBUS_UNIT_BUS_UNIT = `
  p|Id|s||c p|Names|as||c p|Following|s p|Requires|as||c p|Requisite|as||c p|Wants|as||c p|BindsTo|as||c p|PartOf|as||c p|RequiredBy|as||c
  p|RequisiteOf|as||c p|WantedBy|as||c p|BoundBy|as||c p|ConsistsOf|as||c p|Conflicts|as||c p|ConflictedBy|as||c p|Before|as||c p|After|as||c
  p|OnFailure|as||c p|OnFailureOf|as||c p|OnSuccess|as||c p|OnSuccessOf|as||c p|Triggers|as||c p|TriggeredBy|as||c p|PropagatesReloadTo|as||c
  p|ReloadPropagatedFrom|as||c p|PropagatesStopTo|as||c p|StopPropagatedFrom|as||c p|JoinsNamespaceOf|as||c p|SliceOf|as||c p|RequiresMountsFor|as||c
  p|Documentation|as||c p|Description|s||c p|LoadState|s||c p|ActiveState|s||e p|FreezerState|s||e p|SubState|s||e p|FragmentPath|s||c p|SourcePath|s||c
  p|DropInPaths|as||c p|UnitFileState|s p|UnitFilePreset|s p|StateChangeTimestamp|t||e p|StateChangeTimestampMonotonic|t||e p|InactiveExitTimestamp|t||e
  p|InactiveExitTimestampMonotonic|t||e p|ActiveEnterTimestamp|t||e p|ActiveEnterTimestampMonotonic|t||e p|ActiveExitTimestamp|t||e
  p|ActiveExitTimestampMonotonic|t||e p|InactiveEnterTimestamp|t||e p|InactiveEnterTimestampMonotonic|t||e p|CanStart|b||c p|CanStop|b||c
  p|CanReload|b||c p|CanIsolate|b||c p|CanClean|as||c p|CanFreeze|b||c p|Job|(uo)||e p|StopWhenUnneeded|b||c p|RefuseManualStart|b||c
  p|RefuseManualStop|b||c p|AllowIsolate|b||c p|DefaultDependencies|b||c p|OnSuccesJobMode|s||c p|OnFailureJobMode|s||c p|IgnoreOnIsolate|b||c
  p|NeedDaemonReload|b||c p|Markers|as p|JobTimeoutUSec|t||c p|JobRunningTimeoutUSec|t||c p|JobTimeoutAction|s||c p|JobTimeoutRebootArgument|s||c
  p|ConditionResult|b||e p|AssertResult|b||e p|ConditionTimestamp|t||e p|ConditionTimestampMonotonic|t||e p|AssertTimestamp|t||e
  p|AssertTimestampMonotonic|t||e p|Conditions|a(sbbsi)||i p|Asserts|a(sbbsi)||i p|LoadError|(ss)||c p|Transient|b||c p|Perpetual|b||c
  p|StartLimitIntervalUSec|t||c p|StartLimitBurst|u||c p|StartLimitAction|s||c p|FailureAction|s||c p|FailureActionExitStatus|i||c p|SuccessAction|s||c
  p|SuccessActionExitStatus|i||c p|RebootArgument|s||c p|InvocationID|ay||e p|CollectMode|s||c p|Refs|as m|Start|s|o|u|mode,job m|Stop|s|o|u|mode,job
  m|Reload|s|o|u|mode,job m|Restart|s|o|u|mode,job m|TryRestart|s|o|u|mode,job m|ReloadOrRestart|s|o|u|mode,job m|ReloadOrTryRestart|s|o|u|mode,job
  m|EnqueueJob|ss|uososa(uosos)|u|job_type,job_mode,job_id,job_path,unit_id,unit_path,job_type,affected_jobs m|Kill|si||u|whom,signal m|ResetFailed|||u
  m|SetProperties|ba(sv)||u|runtime,properties m|Ref|||u m|Unref|||u m|Clean|as||u|mask m|Freeze|||u m|Thaw|||u p|RequiresOverridable|as||h
  p|RequisiteOverridable|as||h p|RequiredByOverridable|as||h p|RequisiteOfOverridable|as||h p|StartLimitInterval|t||ch p|StartLimitIntervalSec|t||ch
`;

const DBUS_SERVICE_BUS_SERVICE = `
  p|Type|s||c p|Restart|s||c p|PIDFile|s||c p|NotifyAccess|s||c p|RestartUSec|t||c p|TimeoutStartUSec|t||c p|TimeoutStopUSec|t||c p|TimeoutAbortUSec|t
  p|TimeoutStartFailureMode|s||c p|TimeoutStopFailureMode|s||c p|RuntimeMaxUSec|t||c p|WatchdogUSec|t p|WatchdogTimestamp|t
  p|WatchdogTimestampMonotonic|t p|PermissionsStartOnly|b||ch p|RootDirectoryStartOnly|b||c p|RemainAfterExit|b||c p|GuessMainPID|b||c
  p|RestartPreventExitStatus|(aiai)||c p|RestartForceExitStatus|(aiai)||c p|SuccessExitStatus|(aiai)||c p|MainPID|u||e p|ControlPID|u||e p|BusName|s||c
  p|FileDescriptorStoreMax|u||c p|NFileDescriptorStore|u p|StatusText|s||e p|StatusErrno|i||e p|Result|s||e p|ReloadResult|s||e p|CleanResult|s||e
  p|USBFunctionDescriptors|s||c p|USBFunctionStrings|s||c p|UID|u||e p|GID|u||e p|NRestarts|u||e p|OOMPolicy|s||c p|ExecMainStartTimestamp|t||e
  p|ExecMainStartTimestampMonotonic|t||e p|ExecMainExitTimestamp|t||e p|ExecMainExitTimestampMonotonic|t||e p|ExecMainPID|u||e p|ExecMainCode|i||e
  p|ExecMainStatus|i||e p|ExecCondition|a(sasbttttuii)||i p|ExecConditionEx|a(sasasttttuii)||i p|ExecStartPre|a(sasbttttuii)||i
  p|ExecStartPreEx|a(sasasttttuii)||i p|ExecStart|a(sasbttttuii)||i p|ExecStartEx|a(sasasttttuii)||i p|ExecStartPost|a(sasbttttuii)||i
  p|ExecStartPostEx|a(sasasttttuii)||i p|ExecReload|a(sasbttttuii)||i p|ExecReloadEx|a(sasasttttuii)||i p|ExecStop|a(sasbttttuii)||i
  p|ExecStopEx|a(sasasttttuii)||i p|ExecStopPost|a(sasbttttuii)||i p|ExecStopPostEx|a(sasasttttuii)||i
  m|BindMount|ssbb||u|source,destination,read_only,mkdir m|MountImage|ssbba(ss)||u|source,destination,read_only,mkdir,options p|StartLimitInterval|t||ch
  p|StartLimitBurst|u||ch p|StartLimitAction|s||ch p|FailureAction|s||ch p|RebootArgument|s||ch
`;

const DBUS_UNIT_BUS_UNIT_CGROUP = `
  p|Slice|s p|ControlGroup|s p|MemoryCurrent|t p|MemoryAvailable|t p|CPUUsageNSec|t p|EffectiveCPUs|ay p|EffectiveMemoryNodes|ay p|TasksCurrent|t
  p|IPIngressBytes|t p|IPIngressPackets|t p|IPEgressBytes|t p|IPEgressPackets|t p|IOReadBytes|t p|IOReadOperations|t p|IOWriteBytes|t
  p|IOWriteOperations|t m|GetProcesses||a(sus)|u|processes m|AttachProcesses|sau||u|subcgroup,pids
`;

const DBUS_CGROUP_BUS_CGROUP = `
  p|Delegate|b p|DelegateControllers|as p|CPUAccounting|b p|CPUWeight|t p|StartupCPUWeight|t p|CPUShares|t p|StartupCPUShares|t p|CPUQuotaPerSecUSec|t
  p|CPUQuotaPeriodUSec|t p|AllowedCPUs|ay p|AllowedMemoryNodes|ay p|IOAccounting|b p|IOWeight|t p|StartupIOWeight|t p|IODeviceWeight|a(st)
  p|IOReadBandwidthMax|a(st) p|IOWriteBandwidthMax|a(st) p|IOReadIOPSMax|a(st) p|IOWriteIOPSMax|a(st) p|IODeviceLatencyTargetUSec|a(st)
  p|BlockIOAccounting|b p|BlockIOWeight|t p|StartupBlockIOWeight|t p|BlockIODeviceWeight|a(st) p|BlockIOReadBandwidth|a(st)
  p|BlockIOWriteBandwidth|a(st) p|MemoryAccounting|b p|DefaultMemoryLow|t p|DefaultMemoryMin|t p|MemoryMin|t p|MemoryLow|t p|MemoryHigh|t p|MemoryMax|t
  p|MemorySwapMax|t p|MemoryLimit|t p|DevicePolicy|s p|DeviceAllow|a(ss) p|TasksAccounting|b p|TasksMax|t p|IPAccounting|b p|IPAddressAllow|a(iayu)
  p|IPAddressDeny|a(iayu) p|IPIngressFilterPath|as p|IPEgressFilterPath|as p|DisableControllers|as p|ManagedOOMSwap|s p|ManagedOOMMemoryPressure|s
  p|ManagedOOMMemoryPressureLimit|u p|ManagedOOMPreference|s p|BPFProgram|a(ss) p|SocketBindAllow|a(iiqq) p|SocketBindDeny|a(iiqq)
`;

const DBUS_EXECUTE_BUS_EXEC = `
  p|Environment|as||c p|EnvironmentFiles|a(sb)||c p|PassEnvironment|as||c p|UnsetEnvironment|as||c p|UMask|u||c p|LimitCPU|t||c p|LimitCPUSoft|t||c
  p|LimitFSIZE|t||c p|LimitFSIZESoft|t||c p|LimitDATA|t||c p|LimitDATASoft|t||c p|LimitSTACK|t||c p|LimitSTACKSoft|t||c p|LimitCORE|t||c
  p|LimitCORESoft|t||c p|LimitRSS|t||c p|LimitRSSSoft|t||c p|LimitNOFILE|t||c p|LimitNOFILESoft|t||c p|LimitAS|t||c p|LimitASSoft|t||c p|LimitNPROC|t||c
  p|LimitNPROCSoft|t||c p|LimitMEMLOCK|t||c p|LimitMEMLOCKSoft|t||c p|LimitLOCKS|t||c p|LimitLOCKSSoft|t||c p|LimitSIGPENDING|t||c
  p|LimitSIGPENDINGSoft|t||c p|LimitMSGQUEUE|t||c p|LimitMSGQUEUESoft|t||c p|LimitNICE|t||c p|LimitNICESoft|t||c p|LimitRTPRIO|t||c
  p|LimitRTPRIOSoft|t||c p|LimitRTTIME|t||c p|LimitRTTIMESoft|t||c p|WorkingDirectory|s||c p|RootDirectory|s||c p|RootImage|s||c
  p|RootImageOptions|a(ss)||c p|RootHash|ay||c p|RootHashPath|s||c p|RootHashSignature|ay||c p|RootHashSignaturePath|s||c p|RootVerity|s||c
  p|ExtensionImages|a(sba(ss))||c p|MountImages|a(ssba(ss))||c p|OOMScoreAdjust|i||c p|CoredumpFilter|t||c p|Nice|i||c p|IOSchedulingClass|i||c
  p|IOSchedulingPriority|i||c p|CPUSchedulingPolicy|i||c p|CPUSchedulingPriority|i||c p|CPUAffinity|ay||c p|CPUAffinityFromNUMA|b||c p|NUMAPolicy|i||c
  p|NUMAMask|ay||c p|TimerSlackNSec|t||c p|CPUSchedulingResetOnFork|b||c p|NonBlocking|b||c p|StandardInput|s||c p|StandardInputFileDescriptorName|s||c
  p|StandardInputData|ay||c p|StandardOutput|s||c p|StandardOutputFileDescriptorName|s||c p|StandardError|s||c p|StandardErrorFileDescriptorName|s||c
  p|TTYPath|s||c p|TTYReset|b||c p|TTYVHangup|b||c p|TTYVTDisallocate|b||c p|SyslogPriority|i||c p|SyslogIdentifier|s||c p|SyslogLevelPrefix|b||c
  p|SyslogLevel|i||c p|SyslogFacility|i||c p|LogLevelMax|i||c p|LogRateLimitIntervalUSec|t||c p|LogRateLimitBurst|u||c p|LogExtraFields|aay||c
  p|LogNamespace|s||c p|SecureBits|i||c p|CapabilityBoundingSet|t||c p|AmbientCapabilities|t||c p|User|s||c p|Group|s||c p|DynamicUser|b||c
  p|RemoveIPC|b||c p|SetCredential|a(say)||c p|LoadCredential|a(ss)||c p|SupplementaryGroups|as||c p|PAMName|s||c p|ReadWritePaths|as||c
  p|ReadOnlyPaths|as||c p|InaccessiblePaths|as||c p|ExecPaths|as||c p|NoExecPaths|as||c p|MountFlags|t||c p|PrivateTmp|b||c p|PrivateDevices|b||c
  p|ProtectClock|b||c p|ProtectKernelTunables|b||c p|ProtectKernelModules|b||c p|ProtectKernelLogs|b||c p|ProtectControlGroups|b||c
  p|PrivateNetwork|b||c p|PrivateUsers|b||c p|PrivateMounts|b||c p|PrivateIPC|b||c p|ProtectHome|s||c p|ProtectSystem|s||c p|SameProcessGroup|b||c
  p|UtmpIdentifier|s||c p|UtmpMode|s||c p|SELinuxContext|(bs)||c p|AppArmorProfile|(bs)||c p|SmackProcessLabel|(bs)||c p|IgnoreSIGPIPE|b||c
  p|NoNewPrivileges|b||c p|SystemCallFilter|(bas)||c p|SystemCallArchitectures|as||c p|SystemCallErrorNumber|i||c p|SystemCallLog|(bas)||c
  p|Personality|s||c p|LockPersonality|b||c p|RestrictAddressFamilies|(bas)||c p|RuntimeDirectoryPreserve|s||c p|RuntimeDirectoryMode|u||c
  p|RuntimeDirectory|as||c p|StateDirectoryMode|u||c p|StateDirectory|as||c p|CacheDirectoryMode|u||c p|CacheDirectory|as||c p|LogsDirectoryMode|u||c
  p|LogsDirectory|as||c p|ConfigurationDirectoryMode|u||c p|ConfigurationDirectory|as||c p|TimeoutCleanUSec|t||c p|MemoryDenyWriteExecute|b||c
  p|RestrictRealtime|b||c p|RestrictSUIDSGID|b||c p|RestrictNamespaces|t||c p|BindPaths|a(ssbt)||c p|BindReadOnlyPaths|a(ssbt)||c
  p|TemporaryFileSystem|a(ss)||c p|MountAPIVFS|b||c p|KeyringMode|s||c p|ProtectProc|s||c p|ProcSubset|s||c p|ProtectHostname|b||c
  p|NetworkNamespacePath|s||c p|IPCNamespacePath|s||c p|Capabilities|s||ch p|ReadWriteDirectories|as||ch p|ReadOnlyDirectories|as||ch
  p|InaccessibleDirectories|as||ch p|IOScheduling|i||ch
`;

const DBUS_KILL_BUS_KILL = `
  p|KillMode|s||c p|KillSignal|i||c p|RestartKillSignal|i||c p|FinalKillSignal|i||c p|SendSIGKILL|b||c p|SendSIGHUP|b||c p|WatchdogSignal|i||c
`;

const DBUS_SOCKET_BUS_SOCKET = `
  p|BindIPv6Only|s||c p|Backlog|u||c p|TimeoutUSec|t||c p|BindToDevice|s||c p|SocketUser|s||c p|SocketGroup|s||c p|SocketMode|u||c p|DirectoryMode|u||c
  p|Accept|b||c p|FlushPending|b||c p|Writable|b||c p|KeepAlive|b||c p|KeepAliveTimeUSec|t||c p|KeepAliveIntervalUSec|t||c p|KeepAliveProbes|u||c
  p|DeferAcceptUSec|t||c p|NoDelay|b||c p|Priority|i||c p|ReceiveBuffer|t||c p|SendBuffer|t||c p|IPTOS|i||c p|IPTTL|i||c p|PipeSize|t||c p|FreeBind|b||c
  p|Transparent|b||c p|Broadcast|b||c p|PassCredentials|b||c p|PassSecurity|b||c p|PassPacketInfo|b||c p|Timestamping|s||c p|RemoveOnStop|b||c
  p|Listen|a(ss)||c p|Symlinks|as||c p|Mark|i||c p|MaxConnections|u||c p|MaxConnectionsPerSource|u||c p|MessageQueueMaxMessages|x||c
  p|MessageQueueMessageSize|x||c p|TCPCongestion|s||c p|ReusePort|b||c p|SmackLabel|s||c p|SmackLabelIPIn|s||c p|SmackLabelIPOut|s||c p|ControlPID|u||e
  p|Result|s||e p|NConnections|u p|NAccepted|u p|NRefused|u p|FileDescriptorName|s p|SocketProtocol|i||c p|TriggerLimitIntervalUSec|t||c
  p|TriggerLimitBurst|u||c p|UID|u||e p|GID|u||e p|ExecStartPre|a(sasbttttuii)||i p|ExecStartPost|a(sasbttttuii)||i p|ExecStopPre|a(sasbttttuii)||i
  p|ExecStopPost|a(sasbttttuii)||i
`;

const DBUS_TIMER_BUS_TIMER = `
  p|Unit|s||c p|TimersMonotonic|a(stt)||i p|TimersCalendar|a(sst)||i p|OnClockChange|b||c p|OnTimezoneChange|b||c p|NextElapseUSecRealtime|t||e
  p|NextElapseUSecMonotonic|t||e p|LastTriggerUSec|t||e p|LastTriggerUSecMonotonic|t||e p|Result|s||e p|AccuracyUSec|t||c p|RandomizedDelayUSec|t||c
  p|FixedRandomDelay|b||c p|Persistent|b||c p|WakeSystem|b||c p|RemainAfterElapse|b||c
`;

const LOGIND_DBUS_MANAGER = `
  w|EnableWallMessages|b w|WallMessage|s p|NAutoVTs|u||c p|KillOnlyUsers|as||c p|KillExcludeUsers|as||c p|KillUserProcesses|b||c p|RebootParameter|s
  p|RebootToFirmwareSetup|b p|RebootToBootLoaderMenu|t p|RebootToBootLoaderEntry|s p|BootLoaderEntries|as||c p|IdleHint|b||e p|IdleSinceHint|t||e
  p|IdleSinceHintMonotonic|t||e p|BlockInhibited|s||e p|DelayInhibited|s||e p|InhibitDelayMaxUSec|t||c p|UserStopDelayUSec|t||c p|HandlePowerKey|s||c
  p|HandleSuspendKey|s||c p|HandleHibernateKey|s||c p|HandleLidSwitch|s||c p|HandleLidSwitchExternalPower|s||c p|HandleLidSwitchDocked|s||c
  p|HoldoffTimeoutUSec|t||c p|IdleAction|s||c p|IdleActionUSec|t||c p|PreparingForShutdown|b p|PreparingForSleep|b p|ScheduledShutdown|(st) p|Docked|b
  p|LidClosed|b p|OnExternalPower|b p|RemoveIPC|b||c p|RuntimeDirectorySize|t||c p|RuntimeDirectoryInodesMax|t||c p|InhibitorsMax|t||c
  p|NCurrentInhibitors|t p|SessionsMax|t||c p|NCurrentSessions|t p|UserTasksMax|t||ch m|GetSession|s|o|u|session_id,object_path
  m|GetSessionByPID|u|o|u|pid,object_path m|GetUser|u|o|u|uid,object_path m|GetUserByPID|u|o|u|pid,object_path m|GetSeat|s|o|u|seat_id,object_path
  m|ListSessions||a(susso)|u|sessions m|ListUsers||a(uso)|u|users m|ListSeats||a(so)|u|seats m|ListInhibitors||a(ssssuu)|u|inhibitors
  m|CreateSession|uusssssussbssa(sv)|soshusub||uid,pid,service,type,class,desktop,seat_id,vtnr,tty,display,remote,remote_user,remote_host,properties,session_id,object_path,runtime_path,fifo_fd,uid,seat_id,vtnr,existing
  m|ReleaseSession|s|||session_id m|ActivateSession|s||u|session_id m|ActivateSessionOnSeat|ss||u|session_id,seat_id m|LockSession|s||u|session_id
  m|UnlockSession|s||u|session_id m|LockSessions|||u m|UnlockSessions|||u m|KillSession|ssi||u|session_id,who,signal_number
  m|KillUser|ui||u|uid,signal_number m|TerminateSession|s||u|session_id m|TerminateUser|u||u|uid m|TerminateSeat|s||u|seat_id
  m|SetUserLinger|ubb||u|uid,enable,interactive m|AttachDevice|ssb||u|seat_id,sysfs_path,interactive m|FlushDevices|b||u|interactive
  m|PowerOff|b||u|interactive m|PowerOffWithFlags|t||u|flags m|Reboot|b||u|interactive m|RebootWithFlags|t||u|flags m|Halt|b||u|interactive
  m|HaltWithFlags|t||u|flags m|Suspend|b||u|interactive m|SuspendWithFlags|t||u|flags m|Hibernate|b||u|interactive m|HibernateWithFlags|t||u|flags
  m|HybridSleep|b||u|interactive m|HybridSleepWithFlags|t||u|flags m|SuspendThenHibernate|b||u|interactive m|SuspendThenHibernateWithFlags|t||u|flags
  m|CanPowerOff||s|u|result m|CanReboot||s|u|result m|CanHalt||s|u|result m|CanSuspend||s|u|result m|CanHibernate||s|u|result
  m|CanHybridSleep||s|u|result m|CanSuspendThenHibernate||s|u|result m|ScheduleShutdown|st||u|type,usec m|CancelScheduledShutdown||b|u|cancelled
  m|Inhibit|ssss|h|u|what,who,why,mode,pipe_fd m|CanRebootParameter||s|u|result m|SetRebootParameter|s||u|parameter
  m|CanRebootToFirmwareSetup||s|u|result m|SetRebootToFirmwareSetup|b||u|enable m|CanRebootToBootLoaderMenu||s|u|result
  m|SetRebootToBootLoaderMenu|t||u|timeout m|CanRebootToBootLoaderEntry||s|u|result m|SetRebootToBootLoaderEntry|s||u|boot_loader_entry
  m|SetWallMessage|sb||u|wall_message,enable s|SessionNew|so|||session_id,object_path s|SessionRemoved|so|||session_id,object_path
  s|UserNew|uo|||uid,object_path s|UserRemoved|uo|||uid,object_path s|SeatNew|so|||seat_id,object_path s|SeatRemoved|so|||seat_id,object_path
  s|PrepareForShutdown|b|||start s|PrepareForSleep|b|||start
`;

const LOGIND_SESSION_DBUS_SESSION = `
  p|Id|s||c p|User|(uo)||c p|Name|s||c p|Timestamp|t||c p|TimestampMonotonic|t||c p|VTNr|u||c p|Seat|(so)||c p|TTY|s||c p|Display|s||c p|Remote|b||c
  p|RemoteHost|s||c p|RemoteUser|s||c p|Service|s||c p|Desktop|s||c p|Scope|s||c p|Leader|u||c p|Audit|u||c p|Type|s||e p|Class|s||c p|Active|b||e
  p|State|s||e p|IdleHint|b||e p|IdleSinceHint|t||e p|IdleSinceHintMonotonic|t||e p|LockedHint|b||e m|Terminate|||u m|Activate|||u m|Lock|||u
  m|Unlock|||u m|SetIdleHint|b||u|idle m|SetLockedHint|b||u|locked m|Kill|si||u|who,signal_number m|TakeControl|b||u|force m|ReleaseControl|||u
  m|SetType|s||u|type m|TakeDevice|uu|hb|u|major,minor,fd,inactive m|ReleaseDevice|uu||u|major,minor m|PauseDeviceComplete|uu||u|major,minor
  m|SetBrightness|ssu||u|subsystem,name,brightness s|PauseDevice|uus|||major,minor,type s|ResumeDevice|uuh|||major,minor,fd s|Lock s|Unlock
`;

const LOGIND_USER_DBUS_USER = `
  p|UID|u||c p|GID|u||c p|Name|s||c p|Timestamp|t||c p|TimestampMonotonic|t||c p|RuntimePath|s||c p|Service|s||c p|Slice|s||c p|Display|(so)||e
  p|State|s p|Sessions|a(so) p|IdleHint|b||e p|IdleSinceHint|t||e p|IdleSinceHintMonotonic|t||e p|Linger|b m|Terminate|||u m|Kill|i||u|signal_number
`;

const LOGIND_SEAT_DBUS_SEAT = `
  p|Id|s||c p|ActiveSession|(so)||e p|CanMultiSession|b||ch p|CanTTY|b||c p|CanGraphical|b||e p|Sessions|a(so) p|IdleHint|b||e p|IdleSinceHint|t||e
  p|IdleSinceHintMonotonic|t||e m|Terminate|||u m|ActivateSession|s||u|session_id m|SwitchTo|u||u|vtnr m|SwitchToNext|||u m|SwitchToPrevious|||u
`;

const HOSTNAMED_HOSTNAME = `
  p|Hostname|s||e p|StaticHostname|s||e p|PrettyHostname|s||e p|DefaultHostname|s||c p|HostnameSource|s||e p|IconName|s||e p|Chassis|s||e
  p|Deployment|s||e p|Location|s||e p|KernelName|s||c p|KernelRelease|s||c p|KernelVersion|s||c p|OperatingSystemPrettyName|s||c
  p|OperatingSystemCPEName|s||c p|HomeURL|s||c p|HardwareVendor|s||c p|HardwareModel|s||c m|SetHostname|sb||u|hostname,interactive
  m|SetStaticHostname|sb||u|hostname,interactive m|SetPrettyHostname|sb||u|hostname,interactive m|SetIconName|sb||u|icon,interactive
  m|SetChassis|sb||u|chassis,interactive m|SetDeployment|sb||u|deployment,interactive m|SetLocation|sb||u|location,interactive
  m|GetProductUUID|b|ay|u|interactive,uuid m|Describe||s|u|json
`;

const TIMEDATED_TIMEDATE = `
  p|Timezone|s||e p|LocalRTC|b||e p|CanNTP|b p|NTP|b||e p|NTPSynchronized|b p|TimeUSec|t p|RTCTimeUSec|t m|SetTime|xbb||u|usec_utc,relative,interactive
  m|SetTimezone|sb||u|timezone,interactive m|SetLocalRTC|bbb||u|local_rtc,fix_system,interactive m|SetNTP|bb||u|use_ntp,interactive
  m|ListTimezones||as|u|timezones
`;

const LOCALED_LOCALE = `
  p|Locale|as||e p|X11Layout|s||e p|X11Model|s||e p|X11Variant|s||e p|X11Options|s||e p|VConsoleKeymap|s||e p|VConsoleKeymapToggle|s||e
  m|SetLocale|asb||u|locale,interactive m|SetVConsoleKeyboard|ssbb||u|keymap,keymap_toggle,convert,interactive
  m|SetX11Keyboard|ssssbb||u|layout,model,variant,options,convert,interactive
`;

const NETWORKD_MANAGER_BUS_MANAGER = `
  p|OperationalState|s||e p|CarrierState|s||e p|AddressState|s||e p|IPv4AddressState|s||e p|IPv6AddressState|s||e p|OnlineState|s||e p|NamespaceId|t||c
  m|ListLinks||a(iso)|u|links m|GetLinkByName|s|io|u|name,ifindex,path m|GetLinkByIndex|i|so|u|ifindex,name,path m|SetLinkNTP|ias||u|ifindex,servers
  m|SetLinkDNS|ia(iay)||u|ifindex,addresses m|SetLinkDNSEx|ia(iayqs)||u|ifindex,addresses m|SetLinkDomains|ia(sb)||u|ifindex,domains
  m|SetLinkDefaultRoute|ib||u|ifindex,enable m|SetLinkLLMNR|is||u|ifindex,mode m|SetLinkMulticastDNS|is||u|ifindex,mode
  m|SetLinkDNSOverTLS|is||u|ifindex,mode m|SetLinkDNSSEC|is||u|ifindex,mode m|SetLinkDNSSECNegativeTrustAnchors|ias||u|ifindex,names
  m|RevertLinkNTP|i||u|ifindex m|RevertLinkDNS|i||u|ifindex m|RenewLink|i||u|ifindex m|ForceRenewLink|i||u|ifindex m|ReconfigureLink|i||u|ifindex
  m|Reload|||u m|DescribeLink|i|s|u|ifindex,json m|Describe||s|u|json
`;

const NETWORKD_LINK_BUS_LINK = `
  p|OperationalState|s||e p|CarrierState|s||e p|AddressState|s||e p|IPv4AddressState|s||e p|IPv6AddressState|s||e p|OnlineState|s||e
  p|AdministrativeState|s||e p|BitRates|(tt) m|SetNTP|as||u|servers m|SetDNS|a(iay)||u|addresses m|SetDNSEx|a(iayqs)||u|addresses
  m|SetDomains|a(sb)||u|domains m|SetDefaultRoute|b||u|enable m|SetLLMNR|s||u|mode m|SetMulticastDNS|s||u|mode m|SetDNSOverTLS|s||u|mode
  m|SetDNSSEC|s||u|mode m|SetDNSSECNegativeTrustAnchors|as||u|names m|RevertNTP|||u m|RevertDNS|||u m|Renew|||u m|ForceRenew|||u m|Reconfigure|||u
  m|Describe||s|u|json
`;

const RESOLVED_BUS_RESOLVE = `
  p|LLMNRHostname|s||e p|LLMNR|s p|MulticastDNS|s p|DNSOverTLS|s p|DNS|a(iiay)||e p|DNSEx|a(iiayqs)||e p|FallbackDNS|a(iiay)||c
  p|FallbackDNSEx|a(iiayqs)||c p|CurrentDNSServer|(iiay)||e p|CurrentDNSServerEx|(iiayqs)||e p|Domains|a(isb) p|TransactionStatistics|(tt)
  p|CacheStatistics|(ttt) p|DNSSEC|s p|DNSSECStatistics|(tttt) p|DNSSECSupported|b p|DNSSECNegativeTrustAnchors|as p|DNSStubListener|s
  p|ResolvConfMode|s m|ResolveHostname|isit|a(iiay)st|u|ifindex,name,family,flags,addresses,canonical,flags
  m|ResolveAddress|iiayt|a(is)t|u|ifindex,family,address,flags,names,flags m|ResolveRecord|isqqt|a(iqqay)t|u|ifindex,name,class,type,flags,records,flags
  m|ResolveService|isssit|a(qqqsa(iiay)s)aayssst|u|ifindex,name,type,domain,family,flags,srv_data,txt_data,canonical_name,canonical_type,canonical_domain,flags
  m|GetLink|i|o|u|ifindex,path m|SetLinkDNS|ia(iay)||u|ifindex,addresses m|SetLinkDNSEx|ia(iayqs)||u|ifindex,addresses
  m|SetLinkDomains|ia(sb)||u|ifindex,domains m|SetLinkDefaultRoute|ib||u|ifindex,enable m|SetLinkLLMNR|is||u|ifindex,mode
  m|SetLinkMulticastDNS|is||u|ifindex,mode m|SetLinkDNSOverTLS|is||u|ifindex,mode m|SetLinkDNSSEC|is||u|ifindex,mode
  m|SetLinkDNSSECNegativeTrustAnchors|ias||u|ifindex,names m|RevertLink|i||u|ifindex
  m|RegisterService|sssqqqaa{say}|o|u|name,name_template,type,service_port,service_priority,service_weight,txt_datas,service_path
  m|UnregisterService|o||u|service_path m|ResetStatistics|||u m|FlushCaches|||u m|ResetServerFeatures|||u
`;

export const SYSTEMD1_MANAGER = vtableOf(DBUS_MANAGER_BUS_MANAGER);
export const SYSTEMD1_UNIT = vtableOf(DBUS_UNIT_BUS_UNIT);
export const SYSTEMD1_SERVICE = vtableOf(DBUS_SERVICE_BUS_SERVICE, DBUS_UNIT_BUS_UNIT_CGROUP, DBUS_CGROUP_BUS_CGROUP, DBUS_EXECUTE_BUS_EXEC, DBUS_KILL_BUS_KILL);
export const SYSTEMD1_SOCKET = vtableOf(DBUS_SOCKET_BUS_SOCKET, DBUS_UNIT_BUS_UNIT_CGROUP, DBUS_CGROUP_BUS_CGROUP, DBUS_EXECUTE_BUS_EXEC, DBUS_KILL_BUS_KILL);
export const SYSTEMD1_TIMER = vtableOf(DBUS_TIMER_BUS_TIMER);
export const LOGIN1_MANAGER = vtableOf(LOGIND_DBUS_MANAGER);
export const LOGIN1_SESSION = vtableOf(LOGIND_SESSION_DBUS_SESSION);
export const LOGIN1_USER = vtableOf(LOGIND_USER_DBUS_USER);
export const LOGIN1_SEAT = vtableOf(LOGIND_SEAT_DBUS_SEAT);
export const HOSTNAME1 = vtableOf(HOSTNAMED_HOSTNAME);
export const TIMEDATE1 = vtableOf(TIMEDATED_TIMEDATE);
export const LOCALE1 = vtableOf(LOCALED_LOCALE);
export const NETWORK1_MANAGER = vtableOf(NETWORKD_MANAGER_BUS_MANAGER);
export const NETWORK1_LINK = vtableOf(NETWORKD_LINK_BUS_LINK);
export const RESOLVE1_MANAGER = vtableOf(RESOLVED_BUS_RESOLVE);

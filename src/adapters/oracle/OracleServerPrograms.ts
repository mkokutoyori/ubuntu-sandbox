import { withTrailingNewline } from '@/bash/runtime/OutputLog';
import { parseTcpsEndpoint } from '@/database/oracle/listener/TcpsEndpoint';
import { clientNlsOf, type EnvironmentLookup } from '@/database/oracle/nls/ClientNls';
import { ORACLE_CONFIG, ORACLE_ERRORS, ORACLE_OS_GID, ORACLE_OS_UID } from '@/database/oracle/OracleConfig';
import { runDatapatchOn } from '@/database/oracle/patching/datapatch';
import { SQLPATCH_LOGS, type PatchingHost } from '@/database/oracle/patching/HomeInventory';
import { runOpatch } from '@/database/oracle/patching/opatch';
import type { OsSecurityContext } from '@/database/oracle/security/types';
import { DEFAULT_HOST_CLOCK, hostWallDate } from '@/database/oracle/time/OracleHostClock';
import { yieldWhenSliceIsSpent } from '@/events/CooperativeYield';
import type { HostCapableDevice } from '@/network';
import type { ForegroundResult, LinuxCommandExecutor, RmanRun } from '@/network/devices/linux/LinuxCommandExecutor';
import type { LinuxServer } from '@/network/devices/LinuxServer';
import { secureOracleNetSocket } from '@/network/oracle-net/OracleNetTls';
import { AUTO_LOGIN_FILE, parseWallet } from '@/network/oracle-net/OracleWallet';
import { runAdrci } from '@/terminal/commands/adrci';
import { createSQLPlusSession, getOracleDatabase, hostClockOf, initOracleFilesystem, serveOracleNetConnection } from '@/terminal/commands/database';
import { runDataPump } from '@/terminal/commands/dataPump';
import { runDbv } from '@/terminal/commands/dbVerify';
import { runDgmgrl } from '@/terminal/commands/DgmgrlCommands';
import { runListenerControl, type NetUtilityRun } from '@/terminal/commands/ListenerControlUtility';
import { runSqlLoader } from '@/terminal/commands/sqlLoader';
import { isSilentSqlPlus, sqlPlusBatchInput, type SqlPlusRun } from '@/terminal/commands/sqlPlusInvocation';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman';
import { commandFileTranscript } from '@/terminal/subshells/rman/core/commandFileTranscript';
import { fileLines, scriptTranscript } from '@/terminal/subshells/rman/core/scriptTranscript';
import { rmanStartupFailure } from '@/terminal/subshells/rman/RmanClientNls';
import { rmanChecksSyntaxOnly, rmanCommandLineFailure, rmanMissingCmdfileFailure } from '@/terminal/subshells/rman/RmanCommandLine';
import { parseRmanInvocation } from '@/terminal/subshells/rman/RmanInvocation';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

const RMAN_ECHO_PROMPT = /^((?:RMAN|\d+)>)(?: |$)/;

export class OracleServerPrograms {
  private readonly host: HostCapableDevice;

  constructor(private readonly server: LinuxServer, private readonly executor: LinuxCommandExecutor) {
    this.host = server as unknown as HostCapableDevice;
  }

  provision(): void {
    initOracleFilesystem(this.host);
  }

  private readonly environment: EnvironmentLookup = (name) => this.executor.commandEnvironment()[name];

  sqlplus(args: string[], stdin?: string): SqlPlusRun {
    return SqlPlusSubShell.runBatch(this.server, args, sqlPlusBatchInput(args, stdin), this.localOracleCaller('sqlplus'), {
      silent: isSilentSqlPlus(args), environment: this.environment,
    });
  }

  lsnrctl(args: string[], stdin?: string): NetUtilityRun {
    const run = runListenerControl(this.host, args, stdin);
    this.syncTcpsListener();
    return run;
  }

  utility(program: string, args: string[], stdin?: string): string | ForegroundResult | null {
    switch (program) {
      case 'adrci': {
        const run = runAdrci(this.host, args, stdin ?? '');
        return { output: run.lines.join('\n'), exitCode: run.exitCode };
      }
      case 'dgmgrl':
        return runDgmgrl(this.host, args, stdin, this.localOracleCaller('dgmgrl'), {
          files: this.executor.oracleClientFiles(), host: (command) => this.executor.execute(command),
        });
      case 'sqlldr': return runSqlLoader(this.host, args, stdin ?? '');
      case 'opatch': return runOpatch(args, this.patchingHost());
      case 'datapatch':
        return runDatapatchOn(this.patchingHost(), args, getOracleDatabase(this.server.id), this.localOracleCaller('datapatch'), this.environment);
      case 'dbv':
        return runDbv(this.host, args, this.executor.oracleDatafileFiles(), this.environment, this.localOracleCaller('dbv'));
      case 'expdp':
      case 'impdp':
        return runDataPump(program, this.host, args, stdin ?? '');
      default: return null;
    }
  }

  rman(args: string[], stdin?: string): RmanRun {
    const steps = this.rmanScriptSteps(args, stdin);
    let step = steps.next();
    while (!step.done) step = steps.next();
    return step.value;
  }

  async rmanPatiently(args: string[], stdin?: string): Promise<RmanRun> {
    const steps = this.rmanScriptSteps(args, stdin);
    let step = steps.next();
    while (!step.done) {
      await yieldWhenSliceIsSpent();
      step = steps.next();
    }
    return step.value;
  }

  private patchingHost(): PatchingHost {
    const clock = hostClockOf(this.host) ?? DEFAULT_HOST_CLOCK;
    return {
      hostname: this.server.getHostname(), now: () => hostWallDate(clock),
      append: (path, text) => {
        const { vfs } = this.executor;
        vfs.writeFile(path, `${vfs.readFile(path) ?? ''}${text}`, ORACLE_OS_UID, ORACLE_OS_GID, path.startsWith(SQLPATCH_LOGS) ? 0o022 : 0o027);
      },
    };
  }

  private tcpsPort: number | null = null;

  syncTcpsListener(): void {
    const stack = this.server.getTcpStack();
    if (this.tcpsPort !== null) {
      for (const address of ['0.0.0.0', '::']) { try { stack.closeListener(this.tcpsPort, address); } catch { /* idempotent */ } }
      this.tcpsPort = null;
    }
    const text = this.executor.vfs.readFile(`${ORACLE_CONFIG.HOME}/network/admin/listener.ora`);
    const endpoint = text === null ? null : parseTcpsEndpoint(text);
    if (endpoint === null) return;
    const wallet = parseWallet(this.executor.vfs.readFile(`${endpoint.walletDirectory}/${AUTO_LOGIN_FILE}`));
    const credential = wallet?.userCertificates[0];
    if (credential === undefined) return;
    const sqlnet = this.executor.vfs.readFile(`${ORACLE_CONFIG.HOME}/network/admin/sqlnet.ora`) ?? '';
    const clientAuthentication = /SSL_CLIENT_AUTHENTICATION\s*=\s*TRUE/i.test(sqlnet)
      ? { trustAnchors: wallet?.trustedCertificates ?? [] } : undefined;
    for (const address of ['0.0.0.0', '::']) {
      stack.listen(endpoint.port, {
        onAccept: (socket) => {
          const secured = secureOracleNetSocket(socket, { certificate: credential.certificate, privateKey: credential.privateKey }, clientAuthentication);
          if (!serveOracleNetConnection(this.server.id, secured)) secured.close();
        },
        identity: { pid: this.server.tnslsnrPid(), processName: 'tnslsnr' },
      }, address);
    }
    this.tcpsPort = endpoint.port;
    getOracleDatabase(this.server.id).instance.listener.tcpsPort = endpoint.port;
  }

  private localOracleCaller(program: string, user?: string): OsSecurityContext {
    this.provision();
    return this.executor.oracleCaller(program, user);
  }

  rmanBequeathLogonError(user?: string): string | undefined {
    const caller = this.localOracleCaller('rman', user);
    if (caller.isDbaGroup) return undefined;
    const probe = createSQLPlusSession(this.server.id, ['/', 'as', 'sysdba'], caller);
    if (probe.loginOutput.some((line) => line.includes(ORACLE_ERRORS.ORA_01017))) return ORACLE_ERRORS.ORA_01017;
    probe.session.disconnect();
    return undefined;
  }

  private *rmanScriptSteps(args: string[], stdin?: string): Generator<void, RmanRun> {
    const run = yield* this.rmanScriptRun(args, stdin);
    return run.logged ? run : { ...run, output: withTrailingNewline(run.output) };
  }

  private *rmanScriptRun(args: string[], stdin?: string): Generator<void, RmanRun & { logged?: boolean }> {
    const invocation = parseRmanInvocation(args);
    const commandLineFailure = rmanCommandLineFailure(args);
    if (commandLineFailure !== null) return { output: commandLineFailure, exitCode: 1 };
    const { environment } = this;
    const clientNls = clientNlsOf(environment);
    const startupFailure = rmanStartupFailure(clientNls);
    if (startupFailure !== null) return { output: startupFailure.join('\n'), exitCode: 1 };
    const vfs = this.executor.vfs;
    const cwd = this.executor.getCwd();
    let source = stdin ?? '';
    if (invocation.commandFile !== null) {
      const content = vfs.readFile(vfs.normalizePath(invocation.commandFile, cwd));
      if (content === null) {
        return { output: rmanMissingCmdfileFailure(invocation.commandFile), exitCode: 1 };
      }
      source = content;
    }
    const { subShell, banner, exited } = ReactiveRmanSubShell.create(this.server, args, { environment, bequeathLogonError: () => this.rmanBequeathLogonError() });
    if (exited) {
      subShell.dispose();
      return { output: banner.join('\n'), exitCode: 1 };
    }
    const out = [...banner];
    if (invocation.catalogScript !== undefined) {
      out.push(...subShell.processLine(`run { execute script '${invocation.catalogScript}'; }`).output, ...(out.at(-1) === '' ? [] : ['']), 'Recovery Manager complete.');
    } else {
      const readScript = (path: string): string | null => vfs.readFile(vfs.normalizePath(path, cwd));
      if (invocation.commandFile === null) yield* scriptTranscript(subShell, fileLines(source), out, { asInclude: false, closing: true, readScript });
      else yield* commandFileTranscript(subShell, fileLines(source), out, { fileName: invocation.commandFile, checkSyntaxOnly: rmanChecksSyntaxOnly(args), readScript });
    }
    subShell.dispose();
    const output = out.join('\n');
    const exitCode = /RMAN-00571|ORA-\d/.test(output) ? 1 : 0;
    if (invocation.logFile === null) return { output, exitCode };
    const user = this.executor.ctx();
    vfs.writeFile(vfs.normalizePath(invocation.logFile, cwd), `${output}\n`, user.uid, user.gid, user.umask, invocation.appendToLog);
    return { output: out.flatMap(line => RMAN_ECHO_PROMPT.exec(line)?.[1] ?? []).map(prompt => `${prompt} `).join(''), exitCode, logged: true };
  }
}

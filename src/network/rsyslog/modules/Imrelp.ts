import type { NvList } from '../config/Ast';
import { getParams, numberParam, reportUnused, stringParam, type ParamDescriptor } from '../config/Params';
import type { KeepAliveOptions, Listener, StreamConnection } from '../engine/Host';
import { ANONYMOUS_TLS_FAQ, PLAIN_TRANSPORT_FAQ, warnInsecureDefault } from '../engine/InsecureDefault';
import { RS_RET } from '../engine/Log';
import type { DirectiveRegistration, InputContext, InputInstance, InputModule, ModuleContext, ModuleRateLimiter } from '../engine/Modules';
import { peerNameOf } from '../engine/PeerName';
import type { StatsObject } from '../engine/Statistics';
import { RELP_RET, type RelpCode } from '../relp/RelpCode';
import { RELP_MAX_DATA_SIZE, type OversizeMode } from '../relp/RelpFrame';
import { RelpServerSession } from '../relp/RelpServerSession';
import { checkTlsLibrary, NO_RELP_TLS, parseRelpAuthMode, readRelpTls, RELP_TLS_PARAMS, relpTlsOptions, type RelpTlsSettings } from '../relp/RelpTls';

const LISTEN_BACKLOG = 5;
const DEFAULT_RATE_BURST = 10_000;
const STATISTICS_NAME_LIMIT = 63;
const FLOW_CONTROLS = ['none', 'light', 'full'] as const;
const OVERSIZE_MODES = ['abort', 'truncate', 'accept'] as const;

const INPUT_PARAMS: readonly ParamDescriptor[] = [
  { name: 'port', type: 'string', required: true }, { name: 'address', type: 'string' }, { name: 'name', type: 'string' }, { name: 'ruleset', type: 'string' },
  { name: 'keepalive', type: 'binary' }, { name: 'keepalive.probes', type: 'int' }, { name: 'keepalive.time', type: 'int' },
  { name: 'keepalive.interval', type: 'int' }, { name: 'maxdatasize', type: 'size' }, { name: 'oversizemode', type: 'string' },
  { name: 'flowcontrol', type: 'word' }, { name: 'ratelimit.interval', type: 'int' }, { name: 'ratelimit.burst', type: 'int' },
  { name: 'ratelimit.name', type: 'string' }, { name: 'tls.dhbits', type: 'int' }, ...RELP_TLS_PARAMS,
];

const MODULE_PARAMS: readonly ParamDescriptor[] = [{ name: 'load', type: 'string' }, { name: 'ruleset', type: 'word' }, { name: 'tls.tlslib', type: 'string' }];

interface RelpModuleState {
  ruleset: string | null;
  legacyRuleset: string | null;
  tlsLibrary: string | null;
}

interface RelpInputSettings {
  readonly port: string | null;
  readonly address: string | null;
  readonly inputName: string;
  readonly ruleset: string | null;
  readonly keepAlive: KeepAliveOptions | null;
  readonly maxDataSize: number;
  readonly oversize: OversizeMode;
  readonly flowControl: typeof FLOW_CONTROLS[number];
  readonly rateInterval: number;
  readonly rateBurst: number;
  readonly rateName: string | null;
  readonly tls: RelpTlsSettings;
}

function stateOf(context: ModuleContext): RelpModuleState {
  return context.moduleState('imrelp', () => ({ ruleset: null, legacyRuleset: null, tlsLibrary: null }));
}

function reportGeneric(context: ModuleContext, message: string): void {
  context.runtime.error(`imrelp: librelp error '${message}', object  'librelp' - input may not work as intended`, RS_RET.RELP_ERR);
}

class RelpListener implements InputInstance {
  readonly bindsBeforePrivilegeDrop = true;
  readonly description: string;
  private listeners: Listener[] = [];
  private readonly sessions = new Set<RelpServerSession>();
  private statistics: StatsObject | null = null;
  private limiter: ModuleRateLimiter | null = null;
  private submitted = 0;
  private maxDataSize: number;

  constructor(private readonly settings: RelpInputSettings, private readonly context: InputContext) {
    this.description = `imrelp(${settings.address ?? '*'}/${settings.port ?? ''})`;
    this.maxDataSize = settings.maxDataSize;
  }

  private wantedRuleset(): string | null {
    return this.settings.ruleset ?? stateOf(this.context).ruleset;
  }

  check(): void {
    const wanted = this.wantedRuleset();
    if (wanted !== null && !this.context.rulesetExists(wanted)) {
      this.context.runtime.error(`imrelp[${this.settings.port}]: ruleset '${wanted}' not found - using default ruleset instead`, RS_RET.NO_ERRCODE);
    }
    const maxLine = this.context.settings.parser.maxLine;
    if (this.maxDataSize === 0) this.maxDataSize = maxLine;
    if (this.maxDataSize < maxLine) {
      this.context.runtime.error(
        `error: maxDataSize (${this.maxDataSize}) is smaller than global parameter maxMessageSize (${maxLine}) - global parameter will be used.`, RS_RET.INVALID_PARAMS,
      );
      this.maxDataSize = maxLine;
    }
  }

  start(): boolean {
    return this.activate() || !this.context.settings.requireAllInputs;
  }

  private activate(): boolean {
    const { settings, context } = this;
    if (settings.rateName !== null || settings.rateInterval > 0) {
      const created = context.rateLimiter({
        module: 'imrelp', interval: settings.rateInterval, burst: settings.rateBurst, configName: settings.rateName, forInput: true, dynamicName: settings.port ?? undefined,
      });
      if (created === null) return false;
      this.limiter = created.limiter;
    }
    const authMode = parseRelpAuthMode(settings.tls.authMode);
    if (settings.tls.enabled && authMode === null) {
      context.runtime.error(`imrelp: invalid auth mode '${settings.tls.authMode}'`, RS_RET.RELP_ERR);
      return false;
    }
    const failure = this.listen(authMode ?? 'none');
    if (failure !== RELP_RET.OK) {
      context.runtime.error(`imrelp: could not activate relp listener, code ${failure}`, RS_RET.RELP_ERR);
      return false;
    }
    this.statistics = context.statistics.create(`${settings.inputName}(${settings.port ?? ''})`.slice(0, STATISTICS_NAME_LIMIT), { origin: 'imrelp' });
    this.statistics.addCounter({ name: 'submitted', read: () => this.submitted, reset: () => { this.submitted = 0; } });
    return true;
  }

  private listen(authMode: Parameters<typeof relpTlsOptions>[1]): RelpCode {
    const { settings, context } = this;
    const network = context.host.network;
    const text = settings.port ?? '';
    const port = /^\d+$/.test(text) ? Number(text) : network.service(text, 'tcp');
    const address = settings.address === null ? null : network.resolve(settings.address);
    if (port === null || port > 65535) return RELP_RET.INVALID_PORT;
    if (address !== null && 'error' in address) return RELP_RET.INVALID_PORT;
    const tls = relpTlsOptions(settings.tls, authMode, 'server', context, {
      onError: (message) => this.reportError(`lstn ${text}`, message),
      onAuthError: (peer, message) => context.runtime.error(`imrelp[${text}]: authentication error '${message}', peer is '${peer}'`, RS_RET.RELP_AUTH_FAIL),
    });
    const locals = address !== null && 'addresses' in address ? address.addresses : [null];
    let failed: RelpCode = RELP_RET.COULD_NOT_BIND;
    for (const local of locals) {
      const outcome = network.listenStream(
        port, local,
        { family: context.settings.ipProtocol, freeBind: 0, backlog: LISTEN_BACKLOG, ...(tls === undefined ? {} : { tls }), ...(settings.keepAlive === null ? {} : { keepAlive: settings.keepAlive }) },
        (connection) => this.accept(connection),
      );
      for (const { errno } of outcome.failures) {
        if (errno === 'EPROTO') failed = RELP_RET.ERR_TLS_SETUP;
        else this.reportError(`lstn ${text}`, `error while binding relp tcp socket on port '${text}'`);
      }
      this.listeners.push(...outcome.listeners);
    }
    return this.listeners.length > 0 ? RELP_RET.OK : failed;
  }

  stop(): void {
    for (const session of [...this.sessions]) session.end();
    for (const listener of this.listeners) listener.close();
    this.listeners = [];
    this.limiter?.close();
    if (this.statistics !== null) this.context.statistics.remove(this.statistics);
    this.statistics = null;
  }

  private reportError(object: string, message: string): void {
    this.context.runtime.error(`imrelp[${this.settings.port}]: error '${message}', object  '${object}' - input may not work as intended`, RS_RET.RELP_AUTH_FAIL);
  }

  private accept(connection: StreamConnection): void {
    const ip = connection.remoteIp;
    const peer = peerNameOf(this.context, ip);
    if (peer.malicious) {
      connection.close();
      return;
    }
    const session = new RelpServerSession(
      connection, { maxDataSize: this.maxDataSize, oversize: this.settings.oversize, object: `lstn ${this.settings.port}: conn to clt ${ip}/${peer.host}` },
      {
        onSyslog: (message) => this.submit(message, peer.host, connection),
        onError: (object, message) => this.reportError(object, message),
        onGenericError: (message) => reportGeneric(this.context, message),
        onEnd: (ended) => { this.sessions.delete(ended); },
      },
    );
    this.sessions.add(session);
    session.attach();
  }

  private submit(bytes: Uint8Array, host: string, connection: StreamConnection): void {
    const wanted = this.wantedRuleset();
    const accepted = this.context.submitter.submit({
      raw: '', bytes, inputName: this.settings.inputName, fromHost: host, fromHostIp: connection.remoteIp, fromHostPort: null,
      ruleset: wanted !== null && this.context.rulesetExists(wanted) ? wanted : null, parseHostname: true, flowControl: this.settings.flowControl,
      ...(this.limiter === null ? {} : { limiter: this.limiter }),
    });
    if (accepted) this.submitted++;
  }
}

function newInstances(params: NvList, context: InputContext): InputInstance[] | null {
  const report = (message: string): void => context.runtime.error(message, RS_RET.CONF_PARSE_ERROR);
  const values = getParams(params, INPUT_PARAMS, { report, uidOf: () => null, gidOf: () => null });
  if (values === null) return null;
  reportUnused(params, report);
  const maxDataSize = numberParam(values, 'maxdatasize') ?? 0;
  if (maxDataSize > RELP_MAX_DATA_SIZE) {
    context.runtime.error(`imrelp: maxDataSize (${maxDataSize}) exceeds the largest value supported by librelp framing (${RELP_MAX_DATA_SIZE})`, RS_RET.INVALID_PARAMS);
    return null;
  }
  const flow = stringParam(values, 'flowcontrol') ?? 'light';
  const flowControl = FLOW_CONTROLS.find((known) => known === flow);
  if (flowControl === undefined) report(`imrelp: wrong flowcontrol parameter value '${flow}', using default: 'light'; possible values: 'no', 'light', 'full'\n`);
  const mode = stringParam(values, 'oversizemode') ?? 'truncate';
  const oversize = OVERSIZE_MODES.find((known) => known === mode);
  if (oversize === undefined) report(`imrelp: wrong oversizeMode parameter value ${mode}, using default: truncate\n`);
  const tls = readRelpTls(values, context);
  if (tls.certFile !== null && tls.keyFile === null) {
    context.runtime.error('imrelp: certificate file given but no corresponding private key file - this is invalid, listener cannot be started', RS_RET.ERR);
    return null;
  }
  if (tls.certFile === null && tls.keyFile !== null) {
    context.runtime.error('imrelp: private key file given but no corresponding certificate file - this is invalid, listener cannot be started', RS_RET.ERR);
    return null;
  }
  const rateName = stringParam(values, 'ratelimit.name') ?? null;
  const rateInterval = numberParam(values, 'ratelimit.interval') ?? -1;
  const rateBurst = numberParam(values, 'ratelimit.burst') ?? -1;
  if (rateName !== null && (rateInterval !== -1 || rateBurst !== -1)) {
    context.runtime.error('imrelp: ratelimit.name is mutually exclusive with ratelimit.interval and ratelimit.burst - using ratelimit.name', RS_RET.INVALID_PARAMS);
  }
  if (!tls.enabled) warnInsecureDefault(context, `imrelp input uses tls="off" (plain RELP without TLS); see ${PLAIN_TRANSPORT_FAQ}`);
  else if (tls.authMode?.toLowerCase() === 'anon') {
    warnInsecureDefault(context, `imrelp uses tls.authmode="anon"; peer identity is not authenticated, so MITM is possible (see ${ANONYMOUS_TLS_FAQ})`);
  }
  return [new RelpListener({
    port: stringParam(values, 'port') ?? null, address: stringParam(values, 'address') ?? null, inputName: stringParam(values, 'name') ?? 'imrelp',
    ruleset: stringParam(values, 'ruleset') ?? null,
    keepAlive: (numberParam(values, 'keepalive') ?? 0) === 0 ? null : {
      probes: numberParam(values, 'keepalive.probes') ?? 0, timeSeconds: numberParam(values, 'keepalive.time') ?? 0, intervalSeconds: numberParam(values, 'keepalive.interval') ?? 0,
    },
    maxDataSize, oversize: oversize ?? 'truncate', flowControl: flowControl ?? 'light',
    rateInterval: rateName !== null || rateInterval === -1 ? 0 : rateInterval, rateBurst: rateName !== null ? 0 : rateBurst === -1 ? DEFAULT_RATE_BURST : rateBurst,
    rateName, tls,
  }, context)];
}

function directives(): DirectiveRegistration[] {
  return [
    {
      name: 'inputrelpserverbindruleset', type: 'word',
      apply: (value, context) => { stateOf(context).legacyRuleset = String(value); },
    },
    {
      name: 'inputrelpserverrun', type: 'word',
      apply: (value, context) => {
        context.registerInput('imrelp', new RelpListener({
          port: String(value), address: null, inputName: 'imrelp', ruleset: stateOf(context).legacyRuleset, keepAlive: null, maxDataSize: 0, oversize: 'truncate',
          flowControl: 'light', rateInterval: 0, rateBurst: 0, rateName: null, tls: NO_RELP_TLS,
        }, context));
      },
    },
  ];
}

export const imrelp: InputModule = {
  kind: 'input',
  name: 'imrelp',
  builtin: false,
  newInstances,
  directives,
  setModuleConfig(params, context) {
    const report = (message: string): void => context.runtime.error(message, RS_RET.CONF_PARSE_ERROR);
    const values = getParams(params, MODULE_PARAMS, { report, uidOf: () => null, gidOf: () => null });
    if (values === null) {
      context.runtime.error('error processing module config parameters [module(...)]', RS_RET.MISSING_CNFPARAMS);
      return false;
    }
    const state = stateOf(context);
    state.ruleset = stringParam(values, 'ruleset') ?? null;
    state.tlsLibrary = stringParam(values, 'tls.tlslib') ?? null;
    return true;
  },
  check(instanceCount, context) {
    const state = stateOf(context);
    if (state.legacyRuleset !== null) {
      if (state.ruleset === null) state.ruleset = state.legacyRuleset;
      else context.runtime.error('imrelp: ruleset set via legacy directive ignored', RS_RET.DUP_PARAM);
    }
    checkTlsLibrary(
      state.tlsLibrary, (message) => reportGeneric(context, message), (message) => context.runtime.warning(`imrelp: ${message}`, RS_RET.CONF_PARAM_INVLD),
    );
    if (instanceCount === 0) {
      context.runtime.error('imrelp: no RELP listener defined, module can not run.', RS_RET.NO_LSTN_DEFINED);
      context.runtime.log(3, RS_RET.NO_RUN, 'activation of module imrelp failed');
    }
  },
  reset(context) {
    Object.assign(stateOf(context), { ruleset: null, legacyRuleset: null, tlsLibrary: null });
  },
};

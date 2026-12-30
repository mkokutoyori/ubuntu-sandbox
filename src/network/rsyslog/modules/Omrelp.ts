import { strerror } from '@/network/core/Errno';
import type { NvList } from '../config/Ast';
import { getParams, numberParam, reportUnused, stringParam, type ParamDescriptor } from '../config/Params';
import type { KeepAliveOptions, PendingStream, StreamAttempt, StreamConnection } from '../engine/Host';
import { ANONYMOUS_TLS_FAQ, PLAIN_TRANSPORT_FAQ, warnInsecureDefault } from '../engine/InsecureDefault';
import { RS_RET } from '../engine/Log';
import type {
  ActionArguments, ActionModuleInstance, ActionProgress, ActionWorker, MessageByMessageActionWorker, ModuleContext, OutputModule, SelectorParse, TemplateRequest,
} from '../engine/Modules';
import { StreamOpening } from '../engine/StreamOpening';
import { RELP_DEFAULT_WINDOW, RelpClientSession } from '../relp/RelpClientSession';
import { RELP_RET, type RelpCode } from '../relp/RelpCode';
import { checkTlsLibrary, NO_RELP_TLS, parseRelpAuthMode, readRelpTls, RELP_TLS_PARAMS, relpTlsOptions, type RelpTlsSettings } from '../relp/RelpTls';
import { parseSelectorTemplate } from './SelectorTemplate';

const DEFAULT_PORT = '514';
const DEFAULT_TEMPLATE = 'RSYSLOG_ForwardFormat';
const DEFAULT_TIMEOUT_SECONDS = 90;
const DEFAULT_CONNECT_TIMEOUT_SECONDS = 10;
const SELECTOR_PREFIX = ':omrelp:';

const ACTION_PARAMS: readonly ParamDescriptor[] = [
  { name: 'target', type: 'word', required: true }, { name: 'port', type: 'word' }, { name: 'rebindinterval', type: 'int' }, { name: 'windowsize', type: 'int' },
  { name: 'timeout', type: 'int' }, { name: 'conn.timeout', type: 'int' }, { name: 'keepalive', type: 'binary' }, { name: 'keepalive.probes', type: 'int' },
  { name: 'keepalive.time', type: 'int' }, { name: 'keepalive.interval', type: 'int' }, { name: 'localclientip', type: 'word' }, { name: 'template', type: 'word' },
  { name: 'tls.permanentfailuredisablesaction', type: 'binary' }, ...RELP_TLS_PARAMS,
];

const MODULE_PARAMS: readonly ParamDescriptor[] = [{ name: 'load', type: 'string' }, { name: 'tls.tlslib', type: 'string' }];

interface RelpActionSettings {
  readonly target: string;
  readonly port: string;
  readonly rebindInterval: number;
  readonly windowSize: number;
  readonly timeoutSeconds: number;
  readonly connectTimeoutSeconds: number;
  readonly keepAlive: KeepAliveOptions | null;
  readonly localClientIp: string | null;
  readonly template: string;
  readonly permanentFailureDisables: boolean;
  readonly tls: RelpTlsSettings;
}

interface AuthState {
  failed: boolean;
}

function reportGeneric(context: ModuleContext, message: string): void {
  context.runtime.error(`omrelp: librelp error '${message}', object 'librelp' - action may not work as intended`, RS_RET.RELP_ERR);
}

class RelpActionWorker implements MessageByMessageActionWorker {
  private readonly dial: StreamOpening;
  private client: RelpClientSession;
  private connected = false;
  private suspended = false;
  private sentSinceBind = 0;

  constructor(private readonly settings: RelpActionSettings, private readonly context: ModuleContext, private readonly auth: AuthState) {
    this.dial = new StreamOpening(() => context.host.clock.monotonicMs(), settings.connectTimeoutSeconds * 1000);
    this.client = this.createClient();
  }

  private get label(): string {
    return `omrelp[${this.settings.target}:${this.settings.port}]`;
  }

  private createClient(): RelpClientSession {
    return new RelpClientSession({
      windowSize: this.settings.windowSize > 1 ? this.settings.windowSize : RELP_DEFAULT_WINDOW,
      timeoutSeconds: this.settings.timeoutSeconds,
      connect: () => this.openConnection(),
      nowSeconds: () => Math.floor(this.context.host.clock.monotonicMs() / 1000),
      onError: (object, message) => this.reportError(object ?? this.peerObject(), message),
      onGenericError: (message) => reportGeneric(this.context, message),
    });
  }

  private peerObject(): string {
    return `conn to srvr ${this.settings.target}:${this.settings.port}`;
  }

  private reportError(object: string, message: string): void {
    this.context.runtime.error(`${this.label}: error '${message}', object  '${object}' - action may not work as intended`, RS_RET.RELP_ERR);
  }

  private startDial(): StreamAttempt | PendingStream {
    const { settings, context } = this;
    const network = context.host.network;
    const resolution = network.resolve(settings.target);
    const port = /^\d+$/.test(settings.port) ? Number(settings.port) : network.service(settings.port, 'tcp');
    if ('error' in resolution || port === null || port > 65535) return { errno: 'EINVAL' };
    const family = context.settings.ipProtocol;
    const address = resolution.addresses.find((candidate) => family === 'unspecified' || candidate.includes(':') === (family === 'ipv6-only'));
    if (address === undefined) return { errno: 'EINVAL' };
    const tls = relpTlsOptions(settings.tls, parseRelpAuthMode(settings.tls.authMode) ?? 'none', 'client', context, {
      onError: (message) => this.reportError(this.peerObject(), message),
      onAuthError: (peer, message) => {
        context.runtime.error(`${this.label}: authentication error '${message}', peer is '${peer}' - ${this.authFailureText()}`, RS_RET.RELP_AUTH_FAIL);
        this.auth.failed = true;
      },
    });
    return network.connectStream(address, port, {
      readsReplies: true,
      ...(tls === undefined ? {} : { tls }),
      ...(settings.localClientIp === null ? {} : { sourceAddress: settings.localClientIp }),
      ...(settings.keepAlive === null ? {} : { keepAlive: settings.keepAlive }),
    });
  }

  private openConnection(): StreamConnection | { readonly code: RelpCode } | 'wait' {
    const attempt = this.dial.advance(() => this.startDial());
    if (attempt === 'wait' || !('errno' in attempt)) return attempt;
    switch (attempt.errno) {
      case 'EPROTO': return { code: RELP_RET.ERR_TLS_SETUP };
      case 'ETIMEDOUT': return { code: RELP_RET.TIMED_OUT };
      case 'ENETUNREACH':
        this.reportError(this.peerObject(), `error connecting: '${strerror(attempt.errno)}'`);
        return { code: RELP_RET.IO_ERR };
      default: return { code: RELP_RET.IO_ERR };
    }
  }

  private authFailureText(): string {
    return this.settings.permanentFailureDisables ? 'DISABLING action' : 'suspending action';
  }

  private connect(): ActionProgress {
    const code = this.client.connect();
    if (code === 'wait') return 'wait';
    if (code === RELP_RET.OK) {
      this.connected = true;
      this.suspended = false;
      this.auth.failed = false;
      return 'ok';
    }
    if (!this.suspended) this.context.runtime.error(`omrelp: could not connect to remote server, librelp error ${code}`, RS_RET.RELP_ERR);
    this.connected = false;
    this.suspended = true;
    return 'suspended';
  }

  tryResume(): ActionProgress {
    if (this.auth.failed && this.settings.permanentFailureDisables) return 'disable';
    return this.connect();
  }

  beginTransaction(): ActionProgress {
    return this.connected ? 'ok' : this.connect();
  }

  sendInTransaction(args: ActionArguments): ActionProgress {
    const { settings, context } = this;
    if (!this.connected) {
      const connected = this.connect();
      if (connected !== 'ok') return connected;
    }
    const message = new TextEncoder().encode(args.strings[0] ?? '');
    const code = this.client.sendSyslog(message.subarray(0, context.settings.parser.maxLine));
    if (code === 'wait') return 'wait';
    if (code !== RELP_RET.OK) {
      context.runtime.error(
        `librelp error ${code}${code === RELP_RET.SESSION_BROKEN ? '[connection broken]' : ''} forwarding to server ${settings.target}:${settings.port} - suspending\n`,
        RS_RET.RELP_ERR,
      );
      this.suspended = true;
      return 'suspended';
    }
    if (settings.rebindInterval !== 0 && ++this.sentSinceBind >= settings.rebindInterval) this.rebind();
    return 'ok';
  }

  private rebind(): void {
    this.close();
    this.client = this.createClient();
    this.connected = false;
    this.sentSinceBind = 0;
  }

  close(): void {
    this.dial.abandon();
    this.client.close();
  }
}

class RelpActionInstance implements ActionModuleInstance {
  readonly moduleName = 'omrelp';
  readonly templates: TemplateRequest[];
  readonly description: string;
  private readonly auth: AuthState = { failed: false };

  constructor(private readonly settings: RelpActionSettings, private readonly context: ModuleContext) {
    this.templates = [{ name: settings.template }];
    this.description = `RELP/${settings.target}`;
  }

  createWorker(): ActionWorker {
    return new RelpActionWorker(this.settings, this.context, this.auth);
  }
}

function newActionInstance(params: NvList, context: ModuleContext): ActionModuleInstance | null {
  const report = (message: string): void => context.runtime.error(message, RS_RET.CONF_PARSE_ERROR);
  const values = getParams(params, ACTION_PARAMS, { report, uidOf: () => null, gidOf: () => null });
  if (values === null) return null;
  reportUnused(params, report);
  const tls = readRelpTls(values, context);
  if (!tls.enabled) warnInsecureDefault(context, `omrelp action uses tls="off" (plain RELP without TLS); see ${PLAIN_TRANSPORT_FAQ}`);
  else if (tls.authMode?.toLowerCase() === 'anon') {
    warnInsecureDefault(context, `omrelp uses tls.authmode="anon"; peer identity is not authenticated, so MITM is possible (see ${ANONYMOUS_TLS_FAQ})`);
  }
  if (tls.enabled && parseRelpAuthMode(tls.authMode) === null) {
    context.runtime.error(`omrelp: invalid auth mode '${tls.authMode}'\n`, RS_RET.RELP_ERR);
    return null;
  }
  if ((numberParam(values, 'conn.timeout') ?? 0) < 0) return null;
  return new RelpActionInstance({
    target: stringParam(values, 'target') ?? '', port: stringParam(values, 'port') ?? DEFAULT_PORT, rebindInterval: numberParam(values, 'rebindinterval') ?? 0,
    windowSize: numberParam(values, 'windowsize') ?? 0, timeoutSeconds: numberParam(values, 'timeout') ?? DEFAULT_TIMEOUT_SECONDS,
    connectTimeoutSeconds: numberParam(values, 'conn.timeout') || DEFAULT_CONNECT_TIMEOUT_SECONDS,
    keepAlive: (numberParam(values, 'keepalive') ?? 0) === 0 ? null : {
      probes: numberParam(values, 'keepalive.probes') ?? 0, timeSeconds: numberParam(values, 'keepalive.time') ?? 0, intervalSeconds: numberParam(values, 'keepalive.interval') ?? 0,
    },
    localClientIp: stringParam(values, 'localclientip') ?? null, template: stringParam(values, 'template') ?? DEFAULT_TEMPLATE,
    permanentFailureDisables: (numberParam(values, 'tls.permanentfailuredisablesaction') ?? 1) !== 0, tls,
  }, context);
}

function parseSelector(line: string, context: ModuleContext): SelectorParse {
  if (!line.startsWith(SELECTOR_PREFIX)) return { status: 'unprocessed' };
  const [, bracketed, plain, tail] = /^(?:\[([^\]]*)\]?|([^;:#]*))([^]*)$/.exec(line.slice(SELECTOR_PREFIX.length)) ?? [];
  const [, port, remainder] = /^(?::(\d*))?([^]*)$/.exec(tail ?? '') ?? [];
  const end = remainder.indexOf(';');
  const garbage = end < 0 ? remainder : remainder.slice(0, end);
  if (garbage.trim() !== '') context.runtime.error('invalid selector line (port), probably not doing what was intended', RS_RET.NO_ERRCODE);
  const template = parseSelectorTemplate(end < 0 ? '' : remainder.slice(end), DEFAULT_TEMPLATE, context.runtime);
  if (template === null) return { status: 'error' };
  const instance = new RelpActionInstance({
    target: bracketed ?? plain ?? '', port: port ?? DEFAULT_PORT, rebindInterval: 0, windowSize: 0, timeoutSeconds: DEFAULT_TIMEOUT_SECONDS,
    connectTimeoutSeconds: DEFAULT_CONNECT_TIMEOUT_SECONDS, keepAlive: null,
    localClientIp: null, template, permanentFailureDisables: true, tls: NO_RELP_TLS,
  }, context);
  return { status: 'ok', instance, rest: '' };
}

export const omrelp: OutputModule = {
  kind: 'output',
  name: 'omrelp',
  builtin: false,
  newActionInstance,
  parseSelector,
  moduleParams: MODULE_PARAMS,
  setModuleConfig(params, context) {
    const report = (message: string): void => context.runtime.error(message, RS_RET.CONF_PARSE_ERROR);
    const values = getParams(params, MODULE_PARAMS, { report, uidOf: () => null, gidOf: () => null });
    if (values === null) {
      report('imrelp: error processing module config parameters [module(...)]');
      return false;
    }
    checkTlsLibrary(
      stringParam(values, 'tls.tlslib') ?? null, (message) => reportGeneric(context, message),
      (message) => context.runtime.warning(`omrelp: ${message}`, RS_RET.CONF_PARAM_INVLD),
    );
    return true;
  },
};

import { strerror } from '@/network/core/Errno';
import { decodeReplies } from '@/network/smtp/replies';
import type { SmtpReply } from '@/network/smtp/types';
import type { NvList } from '../config/Ast';
import { arrayParam, getParams, numberParam, reportUnused, stringParam, type ParamDescriptor } from '../config/Params';
import type { ChildExit, StreamConnection } from '../engine/Host';
import { RS_RET } from '../engine/Log';
import { StreamOpening } from '../engine/StreamOpening';
import type {
  ActionArguments, ActionModuleInstance, ActionProgress, ActionWorker, DirectiveRegistration, ImmediateActionWorker, ModuleContext, OutputModule, SelectorParse,
  TemplateRequest,
} from '../engine/Modules';
import { renderMail } from './OmmailMessage';
import { parseSelectorTemplate } from './SelectorTemplate';

const SELECTOR_PREFIX = ':ommail:';
const DEFAULT_SERVER = '127.0.0.1';
const DEFAULT_PORT = '25';
const DEFAULT_TEMPLATE = 'RSYSLOG_FileFormat';
const DEFAULT_SUBJECT = 'message from rsyslog';
const DEFAULT_SENDMAIL_BINARY = '/usr/sbin/sendmail';
const LEGACY_STATE = 'ommail.legacy';

const ACTION_PARAMS: readonly ParamDescriptor[] = [
  { name: 'server', type: 'word' }, { name: 'port', type: 'word' }, { name: 'mailfrom', type: 'word', required: true },
  { name: 'mailto', type: 'array', required: true }, { name: 'subject.template', type: 'word' }, { name: 'subject.text', type: 'string' },
  { name: 'body.enable', type: 'binary' }, { name: 'template', type: 'word' }, { name: 'mode', type: 'word' }, { name: 'sendmail.binary', type: 'string' },
];

type Transport =
  | { readonly mode: 'smtp'; readonly server: string; readonly port: string }
  | { readonly mode: 'sendmail'; readonly binary: string };

interface MailActionSettings {
  readonly transport: Transport;
  readonly from: string;
  readonly recipients: readonly string[];
  readonly constantSubject: string | null;
  readonly subjectTemplate: string | null;
  readonly bodyEnabled: boolean;
  readonly template: string;
}

interface LegacyState {
  server: string | null;
  port: string | null;
  from: string | null;
  recipients: string[];
  subjectTemplate: string | null;
  bodyEnabled: boolean;
}

interface DialogueStep {
  readonly expects: number;
  readonly thenSend: string | null;
}

function pristineLegacyState(): LegacyState {
  return { server: null, port: null, from: null, recipients: [], subjectTemplate: null, bodyEnabled: true };
}

function legacyState(context: ModuleContext): LegacyState {
  return context.moduleState(LEGACY_STATE, pristineLegacyState);
}

function latestFirst(recipients: readonly string[]): string[] {
  return [...recipients].reverse();
}

class SmtpDialogue {
  private received = '';
  private readonly replies: SmtpReply[] = [];
  private step = 0;

  constructor(private readonly connection: StreamConnection, private readonly steps: readonly DialogueStep[]) {
    const decoder = new TextDecoder();
    connection.onData((bytes) => {
      this.received += decoder.decode(bytes, { stream: true });
      const { replies, consumed } = decodeReplies(this.received);
      this.received = this.received.slice(consumed);
      this.replies.push(...replies);
    });
  }

  advance(): 'wait' | 'done' | 'failed' {
    while (this.step < this.steps.length) {
      const reply = this.replies.shift();
      if (reply === undefined) return this.connection.closedByPeer ? 'failed' : 'wait';
      const { expects, thenSend } = this.steps[this.step];
      if (reply.code !== expects) return 'failed';
      this.step++;
      if (thenSend !== null && this.connection.write(new TextEncoder().encode(thenSend)) !== null) return 'failed';
    }
    return 'done';
  }
}

class MailActionWorker implements ImmediateActionWorker {
  private dialogue: SmtpDialogue | null = null;
  private connection: StreamConnection | null = null;
  private readonly abandoned: StreamConnection[] = [];
  private readonly dial: StreamOpening;

  constructor(private readonly settings: MailActionSettings, private readonly context: ModuleContext) {
    this.dial = new StreamOpening(() => context.host.clock.monotonicMs());
  }

  tryResume(): ActionProgress {
    const { transport } = this.settings;
    if (transport.mode === 'sendmail') return sendmailUsable(transport.binary, this.context) ? 'ok' : 'suspended';
    const probe = this.connect(transport);
    if (probe === 'wait') return 'wait';
    if (probe === null) return 'suspended';
    probe.close();
    return 'ok';
  }

  doAction(args: ActionArguments): ActionProgress {
    const { transport } = this.settings;
    return transport.mode === 'smtp' ? this.sendSmtp(transport, args) : this.sendThroughBinary(transport.binary, args);
  }

  private connect(transport: { readonly server: string; readonly port: string }): StreamConnection | null | 'wait' {
    const { network } = this.context.host;
    const resolution = network.resolve(transport.server);
    const port = /^\d+$/.test(transport.port) ? Number(transport.port) : network.service(transport.port, 'tcp');
    if ('error' in resolution || resolution.addresses.length === 0 || port === null || port > 65535) return null;
    const [address] = resolution.addresses;
    const attempt = this.dial.advance(() => network.connectStream(address, port, { readsReplies: true }));
    return attempt !== 'wait' && 'errno' in attempt ? null : attempt;
  }

  private rendered(args: ActionArguments, escapeDots: boolean): string {
    const { settings, context } = this;
    return renderMail({
      from: settings.from, recipients: settings.recipients, atMs: context.host.clock.wallMs(),
      subject: settings.constantSubject ?? (settings.subjectTemplate === null ? DEFAULT_SUBJECT : args.strings[1] ?? ''),
      body: settings.bodyEnabled ? args.strings[0] ?? '' : null,
    }, escapeDots);
  }

  private sendSmtp(transport: { readonly server: string; readonly port: string }, args: ActionArguments): ActionProgress {
    if (this.dialogue === null) {
      const connection = this.connect(transport);
      if (connection === 'wait') return 'wait';
      this.connection = connection;
      if (connection === null) return 'suspended';
      this.dialogue = new SmtpDialogue(connection, this.steps(args));
    }
    const progress = this.dialogue.advance();
    if (progress === 'wait') return 'wait';
    this.dialogue = null;
    const { connection } = this;
    this.connection = null;
    if (progress === 'done') {
      connection?.close();
      return 'ok';
    }
    if (connection !== null) this.abandoned.push(connection);
    return 'suspended';
  }

  private steps(args: ActionArguments): DialogueStep[] {
    const { settings, context } = this;
    const recipients = settings.recipients.map((recipient) => ({ expects: 250, thenSend: `RCPT TO:<${recipient}>\r\n` }));
    return [
      { expects: 220, thenSend: `HELO ${context.localHostName()}\r\n` },
      { expects: 250, thenSend: `MAIL FROM:<${settings.from}>\r\n` },
      ...recipients,
      { expects: 250, thenSend: 'DATA\r\n' },
      { expects: 354, thenSend: `${this.rendered(args, true)}\r\n.\r\n` },
      { expects: 250, thenSend: 'QUIT\r\n' },
      { expects: 221, thenSend: null },
    ];
  }

  private sendThroughBinary(binary: string, args: ActionArguments): ActionProgress {
    if (!sendmailUsable(binary, this.context)) return 'suspended';
    const { from, recipients } = this.settings;
    const child = this.context.host.process?.run?.([binary, '-i', '-f', from, '--', ...recipients], this.rendered(args, false));
    const failure = child === undefined ? `could not obtain status from sendmail binary '${binary}'` : childFailure(binary, child);
    if (failure === null) return 'ok';
    this.context.runtime.log(4, RS_RET.NO_ERRCODE, `ommail: ${failure}`);
    return 'suspended';
  }

  close(): void {
    this.dial.abandon();
    this.connection?.close();
    for (const connection of this.abandoned) connection.close();
  }
}

function childFailure(binary: string, child: ChildExit): string | null {
  if (child.execErrno !== undefined) return `failed to execute sendmail binary '${binary}': ${strerror(child.execErrno)}`;
  if (child.signal !== undefined) return `sendmail binary '${binary}' terminated by signal ${child.signal}`;
  return child.exitCode === 0 ? null : `sendmail binary '${binary}' exited with status ${child.exitCode}`;
}

function sendmailUsable(binary: string, context: ModuleContext): boolean {
  const errno = context.host.process?.executableError?.(binary) ?? null;
  if (errno === null) return true;
  context.runtime.error(`ommail: sendmail.binary '${binary}' is not executable`, RS_RET.NO_FILE_ACCESS, errno);
  return false;
}

class MailActionInstance implements ActionModuleInstance {
  readonly moduleName = 'ommail';
  readonly description = 'mail';
  readonly templates: TemplateRequest[];

  constructor(private readonly settings: MailActionSettings, private readonly context: ModuleContext) {
    this.templates = [settings.template, settings.subjectTemplate].flatMap((name) => (name === null ? [] : [{ name }]));
  }

  createWorker(): ActionWorker {
    return new MailActionWorker(this.settings, this.context);
  }
}

function newActionInstance(params: NvList, context: ModuleContext): ActionModuleInstance | null {
  const report = (message: string): void => context.runtime.error(message, RS_RET.CONF_PARSE_ERROR);
  const values = getParams(params, ACTION_PARAMS, { report, uidOf: () => null, gidOf: () => null });
  if (values === null) return null;
  reportUnused(params, report);
  const constantSubject = stringParam(values, 'subject.text') ?? null;
  const subjectTemplate = stringParam(values, 'subject.template') ?? null;
  if (constantSubject !== null && subjectTemplate !== null) {
    report('ommail: only one of subject.template, subject.text can be set');
    return null;
  }
  const mode = stringParam(values, 'mode') ?? 'smtp';
  if (mode !== 'smtp' && mode !== 'sendmail') {
    report(`ommail: invalid mode '${mode}'; expected 'smtp' or 'sendmail'`);
    return null;
  }
  const transport = mode === 'smtp' ? smtpTransport(stringParam(values, 'server'), stringParam(values, 'port'), report)
    : { mode, binary: stringParam(values, 'sendmail.binary') ?? DEFAULT_SENDMAIL_BINARY } as const;
  if (transport === null || (transport.mode === 'sendmail' && !sendmailUsable(transport.binary, context))) return null;
  return new MailActionInstance({
    transport, from: stringParam(values, 'mailfrom') ?? '', recipients: latestFirst(arrayParam(values, 'mailto') ?? []), constantSubject, subjectTemplate,
    bodyEnabled: (numberParam(values, 'body.enable') ?? 1) !== 0, template: stringParam(values, 'template') ?? DEFAULT_TEMPLATE,
  }, context);
}

function smtpTransport(server: string | undefined, port: string | undefined, report: (message: string) => void): Transport | null {
  if (server !== undefined && port !== undefined) return { mode: 'smtp', server, port };
  report(`ommail: parameter '${server === undefined ? 'server' : 'port'}' required for mode='smtp'`);
  return null;
}

function parseSelector(line: string, context: ModuleContext): SelectorParse {
  if (!line.startsWith(SELECTOR_PREFIX)) return { status: 'unprocessed' };
  const legacy = legacyState(context);
  if (legacy.from === null) {
    context.runtime.error('no sender address given - specify $ActionMailFrom', RS_RET.MAIL_NO_FROM);
    return { status: 'error' };
  }
  if (legacy.recipients.length === 0) {
    context.runtime.error('no recipient address given - specify $ActionMailTo', RS_RET.MAIL_NO_TO);
    return { status: 'error' };
  }
  const recipients = latestFirst(legacy.recipients);
  legacy.recipients = [];
  const template = parseSelectorTemplate(line.slice(SELECTOR_PREFIX.length), DEFAULT_TEMPLATE, context.runtime);
  if (template === null) return { status: 'error' };
  const instance = new MailActionInstance({
    transport: { mode: 'smtp', server: legacy.server ?? DEFAULT_SERVER, port: legacy.port ?? DEFAULT_PORT }, from: legacy.from, recipients,
    constantSubject: null, subjectTemplate: legacy.subjectTemplate, bodyEnabled: legacy.bodyEnabled, template,
  }, context);
  return { status: 'ok', instance, rest: '' };
}

function directives(): DirectiveRegistration[] {
  const set = (apply: (state: LegacyState, value: number | string) => void) =>
    (value: number | string, context: ModuleContext): void => apply(legacyState(context), value);
  return [
    { name: 'actionmailsmtpserver', type: 'word', apply: set((state, value) => { state.server = String(value); }) },
    { name: 'actionmailsmtpport', type: 'word', apply: set((state, value) => { state.port = String(value); }) },
    { name: 'actionmailfrom', type: 'word', apply: set((state, value) => { state.from = String(value); }) },
    { name: 'actionmailto', type: 'word', apply: set((state, value) => { state.recipients.push(String(value)); }) },
    { name: 'actionmailsubject', type: 'word', apply: set((state, value) => { state.subjectTemplate = String(value); }) },
    { name: 'actionmailenablebody', type: 'binary', apply: set((state, value) => { state.bodyEnabled = value === 1; }) },
  ];
}

export const ommail: OutputModule = {
  kind: 'output',
  name: 'ommail',
  builtin: false,
  newActionInstance,
  parseSelector,
  directives,
  reset(context) {
    const { subjectTemplate } = legacyState(context);
    Object.assign(legacyState(context), pristineLegacyState(), { subjectTemplate });
  },
};

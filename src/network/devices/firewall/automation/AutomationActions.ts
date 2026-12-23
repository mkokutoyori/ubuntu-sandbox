import type { TcpStack } from '../../../tcp/TcpStack';
import { Http1ClientSession } from '../../../http/http1/Http1ClientSession';
import { HttpsClientSession } from '../../../http/https/HttpsClientSession';
import { createRequest, type HttpMethod } from '../../../http/semantics/types';
import type { TlsClientConfig } from '../../../tls/TlsClientSession';
import type { FirewallLogRecord } from '../logging/FirewallLogStore';
import type { EmailService } from '../mgmt/EmailService';
import type { BannedSources } from '../policy/BannedSources';
import type { ActionInput, ActionOutcome, AutomationAction } from './AutomationTypes';
import { expandVariables } from './AutomationVariables';

export interface AutomationActionDeps {
  readonly tcp: () => TcpStack;
  readonly email: EmailService;
  readonly bans: BannedSources;
  readonly logText: (record: FirewallLogRecord) => string;
  readonly runScript: (accessProfile: string, lines: readonly string[]) => string | null;
  readonly addressOf: (host: string) => Promise<string | null>;
  readonly tls: (server: string, validate: boolean) => TlsClientConfig;
  readonly system: Readonly<Record<string, () => void>>;
}

const FAILED: ActionOutcome = Object.freeze({ ok: false });
const DONE: ActionOutcome = Object.freeze({ ok: true });

export class AutomationActions {
  constructor(private readonly deps: AutomationActionDeps) {}

  async perform(action: AutomationAction, input: ActionInput): Promise<ActionOutcome> {
    const expand = (text: string): string => expandVariables(text, { record: input.record, logText: this.deps.logText, results: input.results });
    switch (action.type) {
      case 'email': return this.sendEmail(action, expand);
      case 'cli-script': return this.runScript(action, expand);
      case 'webhook': return this.callWebhook(action, expand);
      case 'ban-ip': return this.banSource(input);
      case 'system-actions': return this.runSystemAction(action.systemAction);
      case 'alert': return DONE;
      default: return FAILED;
    }
  }

  private async sendEmail(action: AutomationAction, expand: (text: string) => string): Promise<ActionOutcome> {
    if (action.email === undefined) return FAILED;
    const ok = await this.deps.email.send({
      recipients: action.email.to, sender: action.email.from || undefined,
      subject: expand(action.email.subject), body: expand(action.email.message),
    });
    return { ok };
  }

  private runScript(action: AutomationAction, expand: (text: string) => string): ActionOutcome {
    if (action.script === undefined) return FAILED;
    const lines = expand(action.script.text).split(/\r?\n/).map(line => line.trim()).filter(line => line !== '');
    const output = this.deps.runScript(action.script.accessProfile, lines);
    return output === null ? FAILED : { ok: true, results: output.slice(0, action.script.outputLimitBytes) };
  }

  private async callWebhook(action: AutomationAction, expand: (text: string) => string): Promise<ActionOutcome> {
    const hook = action.webhook;
    if (hook === undefined) return FAILED;
    const [host, ...path] = expand(hook.uri).replace(/^https?:\/\//, '').split('/');
    const address = await this.deps.addressOf(host);
    if (address === null) return FAILED;
    const body = new TextEncoder().encode(expand(hook.body));
    const request = createRequest(hook.method.toUpperCase() as HttpMethod, `/${path.join('/')}`);
    request.headers.append('Host', host);
    for (const header of hook.headers) request.headers.append(header.key, expand(header.value));
    request.headers.append('Content-Length', String(body.length));
    request.body = body;
    const session = hook.protocol === 'https'
      ? new HttpsClientSession(this.deps.tcp(), address, hook.port, this.deps.tls(host, hook.verifyHost))
      : new Http1ClientSession(this.deps.tcp(), address, hook.port);
    const answer = await session.sendAsync(request);
    session.close();
    if (!answer.ok || answer.response === undefined) return FAILED;
    const results = new TextDecoder().decode(answer.response.body ?? new Uint8Array(0));
    return { ok: (answer.response.statusCode ?? 0) < 400, results };
  }

  private banSource(input: ActionInput): ActionOutcome {
    const source = input.record?.fields.get('srcip');
    if (source === undefined) return FAILED;
    this.deps.bans.ban(source, { cause: 'Administrative', seconds: 0 });
    return DONE;
  }

  private runSystemAction(name: string | undefined): ActionOutcome {
    const run = name === undefined ? undefined : this.deps.system[name];
    if (run === undefined) return FAILED;
    run();
    return DONE;
  }
}

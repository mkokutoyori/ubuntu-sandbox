import { OPENSSH_USERAUTH_METHODS, type SshClientAuthentication } from '../SshConnectOptions';
import type { AuthMethodType } from './ISshAuthMethod';

export const OPENSSH_PASSWORD_RETRY_NOTICE = 'Permission denied, please try again.';

export interface UserauthPrompt {
  readonly prompt: string;
  readonly echo: boolean;
}

export interface UserauthInfoRequest {
  readonly name: string;
  readonly instruction: string;
  readonly prompts: readonly UserauthPrompt[];
}

export type UserauthReply =
  | { readonly kind: 'success' }
  | { readonly kind: 'pk_ok' }
  | { readonly kind: 'failure'; readonly methods: string; readonly partial?: boolean }
  | { readonly kind: 'disconnect'; readonly reason: string }
  | { readonly kind: 'closed' };

export type UserauthOutcome =
  | { readonly kind: 'success'; readonly method?: AuthMethodType }
  | { readonly kind: 'denied'; readonly methods: string }
  | { readonly kind: 'disconnect'; readonly reason: string }
  | { readonly kind: 'closed' };

export interface UserauthTransport {
  request(
    method: 'none' | AuthMethodType,
    fields: Readonly<Record<string, unknown>>,
    onInfoRequest?: (request: UserauthInfoRequest) => Promise<readonly string[] | null>,
  ): Promise<UserauthReply>;
}

export interface UserauthPrompter {
  canAnswer(): boolean;
  password(): Promise<string>;
  keyboardInteractive(prompt: UserauthPrompt): Promise<string>;
  retry(): void;
  inform(text: string): void;
}

export interface UserauthIdentity {
  readonly label: string;
  readonly algorithm: string;
  readonly publicKey: string;
  sign(): string | null | Promise<string | null>;
}

export interface UserauthPlan {
  readonly authentication: SshClientAuthentication;
  readonly identities: readonly UserauthIdentity[];
  readonly interactive: boolean;
  readonly trace?: (line: string) => void;
}

const isUserauthMethod = (name: string): name is AuthMethodType =>
  (OPENSSH_USERAUTH_METHODS as readonly string[]).includes(name);

export async function runUserauth(
  transport: UserauthTransport,
  plan: UserauthPlan,
  prompter: UserauthPrompter,
): Promise<UserauthOutcome> {
  const auth = plan.authentication;
  const trace = plan.trace ?? ((): void => undefined);
  let announcedKeys = false;
  const disabled = new Set<AuthMethodType>();
  const configured = (method: AuthMethodType): boolean => {
    if (method === 'publickey') return auth.publickey;
    if (auth.batchMode || !plan.interactive) return false;
    return method === 'password' ? auth.password : auth.keyboardInteractive;
  };
  const enabled = (method: AuthMethodType): boolean => configured(method) && !disabled.has(method);
  const preferred = auth.preferred ?? OPENSSH_USERAUTH_METHODS.filter(configured);

  let supported: string | null = null;
  let remaining: readonly string[] = preferred;
  let current: AuthMethodType | null = null;
  const nextMethod = (list: string): AuthMethodType | null => {
    if (supported !== list) {
      supported = list;
      remaining = preferred;
      current = null;
    } else if (current !== null && enabled(current)) {
      return current;
    }
    const offered = new Set(list.split(',').filter(Boolean));
    for (;;) {
      const index = remaining.findIndex((name) => offered.has(name));
      if (index < 0) {
        current = null;
        return null;
      }
      const name = remaining[index];
      remaining = remaining.slice(index + 1);
      if (isUserauthMethod(name) && enabled(name)) {
        current = name;
        trace(`Next authentication method: ${name}`);
        if (name === 'publickey' && !announcedKeys) {
          announcedKeys = true;
          for (const identity of plan.identities) trace(`Will attempt key: ${identity.label}`);
        }
        return name;
      }
    }
  };

  let identitiesOffered = 0;
  let keyboardInteractiveAttempts = 0;
  let infoRequestSeen = false;
  let passwordAttempts = 0;
  const offerPublicKey = async (): Promise<UserauthReply | null> => {
    for (;;) {
      const identity = plan.identities[identitiesOffered++];
      if (identity === undefined) return null;
      const offered = { algorithm: identity.algorithm, publicKey: identity.publicKey };
      trace(`Offering public key: ${identity.label}`);
      const query = await transport.request('publickey', offered);
      if (query.kind !== 'pk_ok') return query;
      trace(`Server accepts key: ${identity.label}`);
      const signature = await identity.sign();
      if (signature === null) continue;
      const signed = await transport.request('publickey', { ...offered, signature });
      if (signed.kind !== 'pk_ok') return signed;
    }
  };
  const attempt = async (method: AuthMethodType): Promise<UserauthReply | null> => {
    if (method === 'publickey') return offerPublicKey();
    if (method === 'keyboard-interactive') {
      if (keyboardInteractiveAttempts++ >= auth.passwordPrompts) return null;
      if (keyboardInteractiveAttempts > 1 && !infoRequestSeen) return null;
      if (!prompter.canAnswer()) return null;
      return transport.request('keyboard-interactive', { devices: '' }, async (request) => {
        infoRequestSeen = true;
        if (request.name) prompter.inform(request.name);
        if (request.instruction) prompter.inform(request.instruction);
        const responses: string[] = [];
        for (const prompt of request.prompts) responses.push(await prompter.keyboardInteractive(prompt));
        return responses;
      });
    }
    if (passwordAttempts++ >= auth.passwordPrompts) return null;
    if (!prompter.canAnswer()) return null;
    if (passwordAttempts !== 1) prompter.retry();
    return transport.request('password', { password: await prompter.password() });
  };

  let reply = await transport.request('none', {});
  let lastMethod: AuthMethodType | undefined;
  for (;;) {
    if (reply.kind === 'pk_ok') return { kind: 'closed' };
    if (reply.kind === 'success') return lastMethod === undefined ? reply : { kind: 'success', method: lastMethod };
    if (reply.kind !== 'failure') return reply;
    if (reply.partial === true) identitiesOffered = 0;
    trace(`Authentications that can continue: ${reply.methods}`);
    let sent: UserauthReply | null = null;
    while (sent === null) {
      const method = nextMethod(reply.methods);
      if (method === null) return { kind: 'denied', methods: reply.methods };
      sent = await attempt(method);
      if (sent === null) disabled.add(method);
      else lastMethod = method;
    }
    reply = sent;
  }
}

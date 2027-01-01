export const ANYCONNECT_COOKIE = 'webvpn';
export const ANYCONNECT_TUNNEL_PATH = '/CSCOSSLC/tunnel';

const ENTITIES: readonly (readonly [string, string])[] = [['&', '&amp;'], ['<', '&lt;'], ['>', '&gt;'], ['"', '&quot;'], ["'", '&apos;']];

export const xmlEscaped = (text: string): string => ENTITIES.reduce((escaped, [raw, entity]) => escaped.replaceAll(raw, entity), text);
export const xmlUnescaped = (text: string): string => [...ENTITIES].reverse().reduce((plain, [raw, entity]) => plain.replaceAll(entity, raw), text);

export function elementOf(document: string, name: string): { readonly attributes: string; readonly content: string } | undefined {
  const found = new RegExp(`<${name}(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</${name}>)`).exec(document);
  return found === null ? undefined : { attributes: found[1] ?? '', content: found[2] ?? '' };
}

export const textOf = (document: string, name: string): string | undefined => {
  const content = elementOf(document, name)?.content;
  return content === undefined || content === '' ? undefined : xmlUnescaped(content);
};

export const attributeIn = (attributes: string, name: string): string | undefined => {
  const value = new RegExp(`\\s${name}=(?:"([^"]*)"|'([^']*)')`).exec(attributes);
  return value === null ? undefined : xmlUnescaped(value[1] ?? value[2] ?? '');
};

export interface AuthFormField { readonly type: string; readonly name: string; readonly label: string; readonly value?: string }

export interface AuthFormChoice { readonly value: string; readonly label: string; readonly selected: boolean }

export interface AuthFormSelect { readonly name: string; readonly label: string; readonly choices: readonly AuthFormChoice[] }

export interface AnyConnectAnswer {
  readonly authId?: string;
  readonly banner?: string;
  readonly message?: string;
  readonly error?: string;
  readonly opaque?: string;
  readonly sessionToken?: string;
  readonly wantsCertificate: boolean;
  readonly form?: { readonly method: string; readonly action: string; readonly fields: readonly AuthFormField[]; readonly select?: AuthFormSelect };
}

export function readAnyConnectAnswer(document: string): AnyConnectAnswer {
  const auth = elementOf(document, 'auth');
  const body = auth?.content ?? '';
  const form = elementOf(body, 'form');
  const fields = [...(form?.content ?? '').matchAll(/<input(\s[^>]*?)\/?>/g)].map(([, attributes]): AuthFormField => ({
    type: attributeIn(attributes, 'type') ?? '', name: attributeIn(attributes, 'name') ?? '', label: attributeIn(attributes, 'label') ?? '', value: attributeIn(attributes, 'value'),
  }));
  const select = elementOf(form?.content ?? '', 'select');
  const opaque = /<opaque[\s\S]*?<\/opaque>/.exec(document)?.[0];
  return {
    authId: auth === undefined ? undefined : attributeIn(auth.attributes, 'id'), banner: textOf(body, 'banner'), message: textOf(body, 'message'),
    error: textOf(body, 'error'), opaque, sessionToken: textOf(document, 'session-token'),
    wantsCertificate: elementOf(document, 'client-cert-request') !== undefined,
    ...(form === undefined ? {} : {
      form: {
        method: attributeIn(form.attributes, 'method') ?? 'POST', action: attributeIn(form.attributes, 'action') ?? '/', fields,
        ...(select === undefined ? {} : {
          select: {
            name: attributeIn(select.attributes, 'name') ?? '', label: attributeIn(select.attributes, 'label') ?? '',
            choices: [...select.content.matchAll(/<option(\s[^>]*)?>([^<]*)<\/option>/g)].map(([, attributes = '', label]) => ({
              label: xmlUnescaped(label), value: attributeIn(attributes, 'value') ?? xmlUnescaped(label), selected: attributeIn(attributes, 'selected') === 'true',
            })),
          },
        }),
      },
    }),
  };
}

export interface AnyConnectRequest {
  readonly type: string;
  readonly groupAccess?: string;
  readonly groupSelect?: string;
  readonly certificateFailed: boolean;
  readonly credentials: ReadonlyMap<string, string>;
}

export function readAnyConnectRequest(document: string): AnyConnectRequest | undefined {
  const root = elementOf(document, 'config-auth');
  if (root === undefined) return undefined;
  const typed = [...(elementOf(root.content, 'auth')?.content ?? '').matchAll(/<([\w-]+)>([^<]*)<\/\1>/g)].map(([, name, value]) => [name, xmlUnescaped(value)] as const);
  return {
    type: attributeIn(root.attributes, 'type') ?? '', groupAccess: textOf(root.content, 'group-access'), groupSelect: textOf(root.content, 'group-select'),
    certificateFailed: elementOf(root.content, 'client-cert-fail') !== undefined, credentials: new Map(typed),
  };
}

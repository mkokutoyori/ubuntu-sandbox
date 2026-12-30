import type {
  CommandInteractionPlan, InteractionRuntime, InteractionStep, InteractionValidation,
} from '@/shell/interaction/CommandInteraction';
import { tokenize } from '../LinuxShellParser';
import { BashLexer } from '@/bash/lexer/BashLexer';
import { TokenType } from '@/bash/lexer/Token';
import { shellQuote } from './ShellWords';
import { OPENSSL_DEFAULT_CONFIG } from '@/network/crypto/openssl/OpenSslConfigFile';
import {
  answerRefusal, ATTRIBUTES_INTRODUCTION, REQUEST_INTRODUCTION, requestQuestions, type RequestPrompt, type RequestQuestions,
} from '@/network/crypto/openssl/OpenSslReq';
import { configString, parseOpensslConfig } from '@/network/crypto/openssl/OpenSslConfig';
import { opensslCipherNamed } from '@/network/crypto/openssl/OpenSslCiphers';
import { outputPrompt, PEM_PROMPT } from '@/network/crypto/openssl/MissingPassPhrase';
import { VAULT_PROMPT } from '@/network/crypto/openssl/MicrosoftKeyOutput';
import { fileTextToBytes } from '@/crypto/encoding';
import { keyVaultOf } from '@/network/pki/MicrosoftKey';
import { isEncryptedPrivateKeyPem } from '@/network/pki/pem';

export interface OpensslPlannerDevice {
  readTextFile?(path: string): string | null;
}

const MINIMUM_PASS_PHRASE_LENGTH = 4;
const PASS_PHRASE_ATTEMPTS = 3;

function secretSteps(prompt: string, storeAs: string, minimum: number, verify: boolean, mismatch = 'bad password read'): InteractionStep[] {
  const steps: InteractionStep[] = [{
    kind: 'password',
    prompt,
    storeAs,
    validate: (value): InteractionValidation => (value.length >= minimum
      ? { valid: true }
      : {
        valid: false,
        errorMessage: `phrase is too short, needs to be at least ${minimum} chars`,
        maxRetries: PASS_PHRASE_ATTEMPTS - 1,
      }),
  }];
  if (verify) {
    steps.push({
      kind: 'password',
      prompt: `Verifying - ${prompt}`,
      validate: (value, values): InteractionValidation => (value === values.get(storeAs)
        ? { valid: true }
        : { valid: false, errorMessage: `Verify failure\n${mismatch}`, maxRetries: 0 }),
    });
  }
  return steps;
}

function withoutPreface(result: string, preface: readonly string[]): string {
  const rows = result.split('\n');
  return preface.every((row, index) => rows[index] === row) ? rows.slice(preface.length).join('\n') : result;
}

function rewriteAndRun(
  tokens: readonly string[], extra: (values: ReadonlyMap<string, string>) => string[], preface: readonly string[] = [],
): InteractionStep {
  return {
    kind: 'run',
    run: async (rt: InteractionRuntime) => {
      const added = extra(rt.values);
      const words = added[0]?.startsWith('-') ? [...tokens.slice(0, 2), ...added, ...tokens.slice(2)] : [...tokens, ...added];
      const result = withoutPreface(await rt.exec(words.map(shellQuote).join(' ')), preface);
      if (result) rt.output(result);
    },
  };
}

function passPhraseSteps(): InteractionStep[] {
  return secretSteps('Enter PEM pass phrase:', 'pem_pass_phrase', MINIMUM_PASS_PHRASE_LENGTH, true);
}

function questionStep(question: RequestPrompt, storeAs: string): InteractionStep {
  return {
    kind: 'text',
    prompt: `${question.text} [${question.defaultValue}]:`,
    allowEmpty: true,
    storeAs,
    validate: (value): InteractionValidation => {
      const refusal = value === '' || value === '.' ? null : answerRefusal(question, value);
      return refusal === null ? { valid: true } : { valid: false, errorMessage: refusal };
    },
  };
}

function requestPlan(tokens: readonly string[], device: OpensslPlannerDevice): CommandInteractionPlan | null {
  const flags = new Set(tokens);
  if (flags.has('-help')) return null;
  const valueOf = (name: string): string | undefined => (flags.has(name) ? tokens[tokens.indexOf(name) + 1] : undefined);
  const isCertificate = flags.has('-x509') || flags.has('-CA');
  const makesNewRequest = flags.has('-new') || flags.has('-newkey') || (isCertificate && !flags.has('-in'));
  if (!makesNewRequest) return null;
  const configuration = device.readTextFile?.(valueOf('-config') ?? OPENSSL_DEFAULT_CONFIG) ?? null;
  const questions = flags.has('-subj') || flags.has('-batch') || configuration === null ? null : requestQuestions(parseOpensslConfig(configuration));
  const keyPath = valueOf('-key');
  const asksPassPhrase = keyPath === undefined && !flags.has('-nodes') && !flags.has('-noenc') && !flags.has('-passout')
    && configuration !== null && configString(parseOpensslConfig(configuration), 'req', 'encrypt_key') !== 'no';
  const keyText = keyPath === undefined || flags.has('-passin') ? null : device.readTextFile?.(keyPath) ?? null;
  const asksKeyPassPhrase = keyText !== null && isEncryptedPrivateKeyPem(keyText);
  if (questions === null && !asksPassPhrase && !asksKeyPassPhrase) return null;

  const steps: InteractionStep[] = [];
  if (asksKeyPassPhrase) steps.push(...secretSteps(`Enter pass phrase for ${keyPath}:`, 'key_pass_phrase', 0, false));
  if (asksPassPhrase) steps.push(...passPhraseSteps());
  const asked: string[] = [];
  const ask = (prompts: readonly RequestPrompt[]): void => {
    for (const question of prompts) {
      asked.push(`answer_${asked.length}`);
      steps.push(questionStep(question, asked[asked.length - 1]));
    }
  };
  if (questions !== null) {
    steps.push({ kind: 'output', lines: [...(asksPassPhrase ? ['-----'] : []), ...REQUEST_INTRODUCTION] });
    ask(questions.names);
    if (!isCertificate && questions.attributes.length > 0) {
      steps.push({ kind: 'output', lines: [...ATTRIBUTES_INTRODUCTION] });
      ask(questions.attributes);
    }
  }
  steps.push({
    kind: 'run',
    run: async (rt: InteractionRuntime) => {
      const extra: string[] = [];
      if (asksPassPhrase) extra.push('-passout', `pass:${rt.values.get('pem_pass_phrase') ?? ''}`);
      if (asksKeyPassPhrase) extra.push('-passin', `pass:${rt.values.get('key_pass_phrase') ?? ''}`);
      const command = [...tokens, ...extra].map(shellQuote).join(' ');
      if (questions === null) {
        const result = await rt.exec(command);
        if (result) rt.output(result);
        return;
      }
      const answers = asked.map((name) => `${rt.values.get(name) ?? ''}\n`).join('');
      const result = await rt.exec(`printf '%s' ${shellQuote(answers)} | ${command}`);
      const shown = result.slice(transcriptLength(result, questions, isCertificate));
      if (shown) rt.output(shown);
    },
  });
  return { steps };
}

function transcriptLength(result: string, questions: RequestQuestions, isCertificate: boolean): number {
  const last = isCertificate || questions.attributes.length === 0 ? questions.names.at(-1) : questions.attributes.at(-1);
  if (last === undefined) return 0;
  const prompt = `${last.text} [${last.defaultValue}]:`;
  const at = result.lastIndexOf(prompt);
  return at < 0 ? 0 : at + prompt.length;
}

const CIPHER_FLAGS: readonly string[] = [
  '-aes128', '-aes192', '-aes256', '-des3', '-aes-128-cbc', '-aes-192-cbc', '-aes-256-cbc', '-des-ede3-cbc', '-camellia128', '-camellia192', '-camellia256',
  '-aria128', '-aria192', '-aria256',
];

function operandsOf(tokens: readonly string[], valued: ReadonlySet<string>): string[] {
  const operands: string[] = [];
  for (let i = 2; i < tokens.length; i++) {
    if (valued.has(tokens[i])) i++;
    else if (!tokens[i].startsWith('-')) operands.push(tokens[i]);
  }
  return operands;
}

function encryptionPlan(tokens: readonly string[], forced?: string): CommandInteractionPlan | null {
  const flags = new Set(tokens);
  if (['-k', '-kfile', '-pass', '-K', '-help'].some((flag) => flags.has(flag))) return null;
  const cipher = [forced ?? '', ...tokens.filter((token) => token.startsWith('-')).map((token) => token.replace(/^--?/, ''))].map(opensslCipherNamed).find((found) => found !== undefined);
  if (cipher === undefined) return null;
  const encrypting = !flags.has('-d');
  const prompt = `enter ${cipher.label} ${encrypting ? 'encryption' : 'decryption'} password:`;
  return {
    steps: [
      ...secretSteps(prompt, 'enc_password', 0, encrypting),
      rewriteAndRun(tokens, (values) => ['-pass', `pass:${values.get('enc_password') ?? ''}`]),
    ],
  };
}

function passwdPlan(tokens: readonly string[]): CommandInteractionPlan | null {
  const flags = new Set(tokens);
  if (flags.has('-in') || flags.has('-stdin') || flags.has('-help')) return null;
  if (operandsOf(tokens, new Set(['-salt', '-in', '-rand', '-writerand', '-provider', '-provider-path', '-propquery'])).length > 0) return null;
  const verify = !(flags.has('-salt') || flags.has('-noverify'));
  return {
    steps: [
      ...secretSteps('Password: ', 'passwd_secret', 0, verify),
      rewriteAndRun(tokens, (values) => [values.get('passwd_secret') ?? '']),
    ],
  };
}

const PREFACES: Readonly<Record<string, readonly string[]>> = {
  rsa: ['writing RSA key'], ec: ['read EC key', 'writing EC key'], dsa: ['read DSA key', 'writing DSA key'],
};

function keyWritingPlan(tokens: readonly string[], option: string): CommandInteractionPlan | null {
  const flags = new Set(tokens);
  if (flags.has(option) || flags.has('-help') || flags.has('-noout')) return null;
  const form = flags.has('-outform') ? tokens[tokens.indexOf('-outform') + 1] ?? '' : '';
  const seals = /^pvk$/i.test(form) && !flags.has('-pvk-none');
  if (!seals && !CIPHER_FLAGS.some((flag) => flags.has(flag))) return null;
  const prompt = seals ? VAULT_PROMPT : outputPrompt(tokens[1], flags.has('-traditional'));
  const preface = PREFACES[tokens[1]] ?? [];
  return {
    steps: [
      ...(preface.length === 0 ? [] : [{ kind: 'output' as const, lines: [...preface] }]),
      ...secretSteps(prompt, 'pem_pass_phrase', prompt === PEM_PROMPT ? MINIMUM_PASS_PHRASE_LENGTH : 0, true),
      rewriteAndRun(tokens, (values) => [option, `pass:${values.get('pem_pass_phrase') ?? ''}`], preface),
    ],
  };
}

function pkcs8Plan(tokens: readonly string[]): CommandInteractionPlan | null {
  const flags = new Set(tokens);
  if (!flags.has('-topk8') || flags.has('-nocrypt') || flags.has('-passout') || flags.has('-help')) return null;
  return {
    steps: [
      ...secretSteps('Enter Encryption Password:', 'pkcs8_password', 0, true),
      rewriteAndRun(tokens, (values) => ['-passout', `pass:${values.get('pkcs8_password') ?? ''}`]),
    ],
  };
}

const PKCS12_UNREADABLE = "Can't read Password";

function pkcs12Plan(tokens: readonly string[], device: OpensslPlannerDevice): CommandInteractionPlan | null {
  const flags = new Set(tokens);
  if (flags.has('-help') || flags.has('-password') || flags.has('-twopass')) return null;
  return flags.has('-export') ? pkcs12ExportPlan(tokens, device) : pkcs12ImportPlan(tokens);
}

function pkcs12ExportPlan(tokens: readonly string[], device: OpensslPlannerDevice): CommandInteractionPlan | null {
  const flags = new Set(tokens);
  const keyPath = tokens[tokens.indexOf(flags.has('-inkey') ? '-inkey' : '-in') + 1];
  const keyText = flags.has('-passin') || flags.has('-nokeys') ? null : device.readTextFile?.(keyPath) ?? null;
  const asksKeyPassPhrase = keyText !== null && isEncryptedPrivateKeyPem(keyText);
  const asksExportPassword = !flags.has('-passout');
  if (!asksKeyPassPhrase && !asksExportPassword) return null;
  return {
    steps: [
      ...(asksKeyPassPhrase ? secretSteps(`Enter pass phrase for ${keyPath}:`, 'key_pass_phrase', 0, false) : []),
      ...(asksExportPassword ? secretSteps('Enter Export Password:', 'export_password', 0, true, PKCS12_UNREADABLE) : []),
      rewriteAndRun(tokens, (values) => [
        ...(asksKeyPassPhrase ? ['-passin', `pass:${values.get('key_pass_phrase') ?? ''}`] : []),
        ...(asksExportPassword ? ['-passout', `pass:${values.get('export_password') ?? ''}`] : []),
      ]),
    ],
  };
}

function pkcs12ImportPlan(tokens: readonly string[]): CommandInteractionPlan | null {
  const flags = new Set(tokens);
  const asksImportPassword = !flags.has('-passin');
  const asksPassPhrase = !['-nodes', '-noenc', '-nokeys', '-noout', '-passout'].some((flag) => flags.has(flag));
  if (!asksImportPassword && !asksPassPhrase) return null;
  const importing = (values: ReadonlyMap<string, string>): string[] => (asksImportPassword ? ['-passin', `pass:${values.get('import_password') ?? ''}`] : []);
  return {
    steps: [
      ...(asksImportPassword ? secretSteps('Enter Import Password:', 'import_password', 0, false) : []),
      ...(!asksPassPhrase ? [] : [{
        kind: 'run' as const,
        run: async (rt: InteractionRuntime) => {
          const checked = await rt.exec([...tokens, ...importing(rt.values), '-noout'].map(shellQuote).join(' '));
          if (checked === '') return;
          rt.values.set('pkcs12_failed', '1');
          rt.output(checked);
        },
      }, { kind: 'branch' as const, to: (values: ReadonlyMap<string, string>) => (values.get('pkcs12_failed') === '1' ? 'pkcs12_end' : null) }, ...passPhraseSteps()]),
      rewriteAndRun(tokens, (values) => [...importing(values), ...(asksPassPhrase ? ['-passout', `pass:${values.get('pem_pass_phrase') ?? ''}`] : [])]),
      { kind: 'label', name: 'pkcs12_end' },
    ],
  };
}

const SIGN_PROMPT = 'Sign the certificate? [y/n]:';
const COMMIT_PROMPT = '1 out of 1 certificate requests certified, commit? [y/n]';
const NOT_SIGNED = 'CERTIFICATE WILL NOT BE CERTIFIED';
const NOT_COMMITTED = 'CERTIFICATION CANCELED';

function isYes(values: ReadonlyMap<string, string>, name: string): boolean {
  return /^\s*[yY]/.test(values.get(name) ?? '');
}

interface AuthorityKey { readonly path: string; readonly encrypted: boolean; readonly announcement: string }

function authorityKey(tokens: readonly string[], device: OpensslPlannerDevice): AuthorityKey | null {
  const valueOf = (name: string): string | undefined => (tokens.includes(name) ? tokens[tokens.indexOf(name) + 1] : undefined);
  if (tokens.includes('-passin') || tokens.includes('-help')) return null;
  const configuration = valueOf('-config') ?? OPENSSL_DEFAULT_CONFIG;
  const text = device.readTextFile?.(configuration) ?? null;
  if (text === null) return null;
  let path = valueOf('-keyfile');
  try {
    const parsed = parseOpensslConfig(text);
    const section = valueOf('-name') ?? configString(parsed, 'ca', 'default_ca');
    if (section !== undefined) path ??= configString(parsed, section, 'private_key');
  } catch { return null; }
  const key = path === undefined ? null : device.readTextFile?.(path) ?? null;
  return path === undefined || key === null ? null : { path, encrypted: isEncryptedPrivateKeyPem(key), announcement: `Using configuration from ${configuration}` };
}

const KEYLESS_AUTHORITY_ACTIONS = ['-status', '-updatedb'];

function authorityKeyPlan(tokens: readonly string[], device: OpensslPlannerDevice): CommandInteractionPlan | null {
  const key = KEYLESS_AUTHORITY_ACTIONS.some((flag) => tokens.includes(flag)) ? null : authorityKey(tokens, device);
  if (key === null || !key.encrypted) return null;
  return {
    steps: [
      { kind: 'output', lines: [key.announcement] },
      ...secretSteps(`Enter pass phrase for ${key.path}:`, 'key_pass_phrase', 0, false),
      {
        kind: 'run',
        run: async (rt: InteractionRuntime) => {
          const result = await rt.exec([...tokens.slice(0, 2), '-passin', `pass:${rt.values.get('key_pass_phrase') ?? ''}`, ...tokens.slice(2)].map(shellQuote).join(' '));
          const shown = withoutAnnouncement(result, key);
          if (shown) rt.output(shown);
        },
      },
    ],
  };
}

const withoutAnnouncement = (result: string, key: AuthorityKey | null): string =>
  (key?.encrypted === true && result.startsWith(key.announcement) ? result.slice(key.announcement.length).replace(/^\n/, '') : result);

function caSigningPlan(tokens: readonly string[], device: OpensslPlannerDevice): CommandInteractionPlan | null {
  const flags = new Set(tokens);
  const standalone = ['-batch', '-revoke', '-gencrl', '-updatedb', '-status', '-help', '-spkac', '-ss_cert'];
  if (standalone.some((flag) => flags.has(flag)) || !(flags.has('-in') || flags.has('-infiles'))) return null;
  const key = authorityKey(tokens, device);
  const asksKeyPassPhrase = key?.encrypted === true;
  let passin: string[] = [];
  const pipeline = (answers: string, extra: readonly string[]): string =>
    `printf '%s' ${shellQuote(answers)} | ${[...tokens, ...passin, ...extra].map(shellQuote).join(' ')}`;
  return {
    steps: [
      ...(asksKeyPassPhrase
        ? [{ kind: 'output' as const, lines: [key.announcement] }, ...secretSteps(`Enter pass phrase for ${key.path}:`, 'key_pass_phrase', 0, false)] : []),
      {
        kind: 'run',
        run: async (rt: InteractionRuntime) => {
          if (asksKeyPassPhrase) passin = ['-passin', `pass:${rt.values.get('key_pass_phrase') ?? ''}`];
          const preview = withoutAnnouncement(await rt.exec(pipeline('n\n', [])), key);
          const at = preview.indexOf(SIGN_PROMPT);
          if (at < 0) { rt.values.set('ca_failed', '1'); if (preview) rt.output(preview); return; }
          rt.output(preview.slice(0, at).replace(/\n$/, ''));
        },
      },
      { kind: 'branch', to: (values) => (values.get('ca_failed') === '1' ? 'ca_end' : null) },
      { kind: 'text', prompt: SIGN_PROMPT, allowEmpty: true, storeAs: 'ca_sign' },
      { kind: 'branch', to: (values) => (isYes(values, 'ca_sign') ? null : 'ca_refused') },
      { kind: 'output', lines: [''] },
      { kind: 'text', prompt: COMMIT_PROMPT, allowEmpty: true, storeAs: 'ca_commit' },
      {
        kind: 'run',
        run: async (rt: InteractionRuntime) => {
          if (!isYes(rt.values, 'ca_commit')) { rt.output(NOT_COMMITTED); return; }
          const done = await rt.exec(pipeline('', ['-batch']));
          const at = done.indexOf('Write out database');
          rt.output(at < 0 ? done : done.slice(at));
        },
      },
      { kind: 'branch', to: () => 'ca_end' },
      { kind: 'label', name: 'ca_refused' },
      { kind: 'output', lines: [NOT_SIGNED] },
      { kind: 'label', name: 'ca_end' },
    ],
  };
}

const KEY_FILE_OPTIONS: Readonly<Record<string, readonly string[]>> = {
  rsa: ['-in'], pkey: ['-in'], ec: ['-in'], dsa: ['-in'], pkcs8: ['-in'], dgst: ['-sign'], spkac: ['-key'],
  smime: ['-inkey', '-recip', '-signer'], cms: ['-inkey', '-recip', '-signer'], ts: ['-inkey'],
  req: ['-key'], x509: ['-signkey', '-CAkey'],
  pkeyutl: ['-inkey'], rsautl: ['-inkey'], ocsp: ['-rkey'],
};

function sealedKeyPrompt(path: string, text: string): string | null {
  if (isEncryptedPrivateKeyPem(text)) return `Enter pass phrase for ${path}:`;
  const vault = keyVaultOf(fileTextToBytes(text));
  return vault !== null && vault.salt.length > 0 ? VAULT_PROMPT : null;
}

function encryptedKeyPlan(
  tokens: readonly string[], device: OpensslPlannerDevice,
): CommandInteractionPlan | null {
  const flags = new Set(tokens);
  if (flags.has('-passin') || flags.has('-help') || device.readTextFile === undefined) return null;
  const options = KEY_FILE_OPTIONS[tokens[1]] ?? [];
  for (const option of options) {
    const at = tokens.indexOf(option);
    const path = at >= 0 ? tokens[at + 1] : undefined;
    if (path === undefined) continue;
    const text = device.readTextFile(path);
    const prompt = text === null ? null : sealedKeyPrompt(path, text);
    if (prompt === null) continue;
    return {
      steps: [
        ...secretSteps(prompt, 'key_pass_phrase', 0, false),
        rewriteAndRun(tokens, (values) => ['-passin', `pass:${values.get('key_pass_phrase') ?? ''}`]),
      ],
    };
  }
  return null;
}

function secretOptionPlan(tokens: readonly string[]): CommandInteractionPlan | null {
  const at = tokens.findIndex((token, index) => tokens[index - 1] === '-pkeyopt_passin' && !token.includes(':'));
  if (at < 0) return null;
  const name = tokens[at];
  return {
    steps: [
      { kind: 'password', prompt: `Enter ${name}: `, storeAs: 'secret_option' },
      {
        kind: 'run',
        run: async (rt: InteractionRuntime) => {
          const words = tokens.map((token, index) => (index === at ? `${name}:pass:${rt.values.get('secret_option') ?? ''}` : token));
          const result = await rt.exec(words.map(shellQuote).join(' '));
          if (result) rt.output(result);
        },
      },
    ],
  };
}

const COMMAND_ENDS: ReadonlySet<TokenType> = new Set([
  TokenType.PIPE, TokenType.AND_IF, TokenType.OR_IF, TokenType.SEMI, TokenType.AMP, TokenType.NEWLINE,
  TokenType.LESS, TokenType.GREAT, TokenType.DGREAT, TokenType.LESSAND, TokenType.GREATAND, TokenType.FD_GREAT, TokenType.FD_DGREAT, TokenType.REDIR_OP,
]);
const ERROR_OUTPUT_LEAVES_THE_TERMINAL = /^(?:[^|;&]*[^|;&\d])?(?:2>|&>)/;

function firstCommand(line: string): { readonly command: string; readonly rest: string } {
  try {
    const end = new BashLexer().tokenize(line).find((token) => COMMAND_ENDS.has(token.type))?.position.offset;
    return end === undefined ? { command: line, rest: '' } : { command: line.slice(0, end), rest: line.slice(end) };
  } catch {
    return { command: line, rest: '' };
  }
}

function followedBy(plan: CommandInteractionPlan, rest: string): CommandInteractionPlan {
  const silent = ERROR_OUTPUT_LEAVES_THE_TERMINAL.test(rest);
  return {
    ...plan,
    steps: plan.steps.filter((step) => !(silent && step.kind === 'output')).map((step) => (step.kind !== 'run' ? step : {
      ...step,
      run: (rt: InteractionRuntime) => step.run(Object.create(rt, { exec: { value: (command: string) => rt.exec(`${command} ${rest}`) } }) as InteractionRuntime),
    })),
  };
}

export function buildOpensslInteractionPlan(
  line: string, device: OpensslPlannerDevice = {},
): CommandInteractionPlan | null {
  const { command, rest } = firstCommand(line.trim());
  const plan = opensslPlan(command, device);
  return plan === null || rest === '' ? plan : followedBy(plan, rest);
}

function opensslPlan(command: string, device: OpensslPlannerDevice): CommandInteractionPlan | null {
  const tokens = tokenize(command.trim());
  if (tokens[0] !== 'openssl') return null;
  const sub = tokens[1];
  if (sub === 'req') return requestPlan(tokens, device) ?? encryptedKeyPlan(tokens, device);
  if (sub === 'enc') return encryptionPlan(tokens);
  if (sub !== undefined && opensslCipherNamed(sub) !== undefined) return encryptionPlan(tokens, sub);
  if (sub === 'passwd') return passwdPlan(tokens);
  if (sub === 'ca') return caSigningPlan(tokens, device) ?? authorityKeyPlan(tokens, device);
  if (sub === 'genrsa') return keyWritingPlan(tokens, '-passout');
  if (sub === 'genpkey') return keyWritingPlan(tokens, '-pass');
  if (sub === 'pkeyutl') return secretOptionPlan(tokens) ?? encryptedKeyPlan(tokens, device);
  if (sub === 'gendsa') return keyWritingPlan(tokens, '-passout');
  if (sub === 'rsa' || sub === 'pkey' || sub === 'ec' || sub === 'dsa') return encryptedKeyPlan(tokens, device) ?? keyWritingPlan(tokens, '-passout');
  if (sub === 'pkcs12') return pkcs12Plan(tokens, device);
  if (sub === 'pkcs8') return pkcs8Plan(tokens) ?? encryptedKeyPlan(tokens, device);
  return encryptedKeyPlan(tokens, device);
}

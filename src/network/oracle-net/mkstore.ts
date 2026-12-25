import { secretOf, withSecret, withoutSecrets, type Wallet } from './OracleWallet';
import { WALLET_PROMPTS, WRONG_PASSWORD, WalletConsole, WalletDirectory, flag, option, type WalletHost, type WalletToolResult } from './WalletTool';

export const MKSTORE_TOOL = 'Oracle Secret Store Tool';
const FAILED = 255;
const CREDENTIAL = 'oracle.security.client.';
const USAGE = 'mkstore [-wrl wrl] [-create] [-createSSO] [-createLSSO] [-createALO] [-delete] [-deleteSSO] [-list] [-createEntry alias secret] [-viewEntry alias] [-modifyEntry alias secret] [-deleteEntry alias] [-createCredential connect_string username password] [-listCredential] [-modifyCredential connect_string username password] [-deleteCredential connect_string]  [-createUserCredential map key  <username> password]  [-modifyUserCredential map key username password]  [-deleteUserCredential map key] [-help] [-nologo]';
const storeError = (detail: string): string => `Secret Store error occurred: oracle.security.pki.OracleSecretStoreException: ${detail}`;

export interface WalletCredential {
  readonly index: number;
  readonly connectString: string;
  readonly username: string;
  readonly password: string;
}

const parts = (index: number) => ({
  connectString: `${CREDENTIAL}connect_string${index}`, username: `${CREDENTIAL}username${index}`, password: `${CREDENTIAL}password${index}`,
});

export function credentialsOf(wallet: Wallet): WalletCredential[] {
  return wallet.secrets.flatMap(({ alias, value }) => {
    const index = Number(alias.startsWith(`${CREDENTIAL}connect_string`) ? alias.slice(`${CREDENTIAL}connect_string`.length) : Number.NaN);
    if (!Number.isInteger(index)) return [];
    return [{ index, connectString: value, username: secretOf(wallet, parts(index).username) ?? '', password: secretOf(wallet, parts(index).password) ?? '' }];
  }).sort((a, b) => b.index - a.index);
}

export function credentialFor(wallet: Wallet, connectString: string): WalletCredential | undefined {
  return credentialsOf(wallet).find((credential) => credential.connectString.toLowerCase() === connectString.toLowerCase());
}

function withCredential(wallet: Wallet, { index, connectString, username, password }: WalletCredential): Wallet {
  const names = parts(index);
  return withSecret(withSecret(withSecret(wallet, names.connectString, connectString), names.username, username), names.password, password);
}

function firstFreeIndex(wallet: Wallet): number {
  const taken = new Set(credentialsOf(wallet).map(({ index }) => index));
  let index = 1;
  while (taken.has(index)) index++;
  return index;
}

type Change = { readonly wallet: Wallet } | { readonly lines: readonly string[] } | { readonly error: string };

type SecretVerb = (wallet: Wallet, words: readonly string[]) => Change;

const createEntry: SecretVerb = (wallet, [alias, secret]) => (secretOf(wallet, alias) !== undefined
  ? { error: storeError(`PKI-03001: The entry already exists: ${alias}`) } : { wallet: withSecret(wallet, alias, secret) });
const modifyEntry: SecretVerb = (wallet, [alias, secret]) => (secretOf(wallet, alias) === undefined
  ? { error: storeError(`PKI-03002: No entry found for the alias: ${alias}`) } : { wallet: withSecret(wallet, alias, secret) });
const viewEntry: SecretVerb = (wallet, [alias]) => {
  const value = secretOf(wallet, alias);
  return value === undefined ? { error: storeError(`PKI-03002: No entry found for the alias: ${alias}`) } : { lines: [`${alias} = ${value}`] };
};
const deleteEntry: SecretVerb = (wallet, [alias]) => (secretOf(wallet, alias) === undefined
  ? { error: storeError('No such alias in secret store') } : { wallet: withoutSecrets(wallet, [alias]) });
const createCredential: SecretVerb = (wallet, [connectString, username, password]) => (credentialFor(wallet, connectString) !== undefined
  ? { error: storeError('Credential already exists') } : { wallet: withCredential(wallet, { index: firstFreeIndex(wallet), connectString, username, password }) });
const modifyCredential: SecretVerb = (wallet, [connectString, username, password]) => {
  const known = credentialFor(wallet, connectString);
  return known === undefined ? { error: storeError('Credential does not exists') } : { wallet: withCredential(wallet, { ...known, username, password }) };
};
const deleteCredential: SecretVerb = (wallet, [connectString]) => {
  const known = credentialFor(wallet, connectString);
  return known === undefined ? { error: storeError('Credential does not exists') } : { wallet: withoutSecrets(wallet, Object.values(parts(known.index))) };
};
const list: SecretVerb = (wallet) => ({ lines: ['Oracle Secret Store entries: ', ...wallet.secrets.map(({ alias }) => alias).sort()] });
const listCredential: SecretVerb = (wallet) => ({
  lines: ['List credential (index: connect_string username)', ...credentialsOf(wallet).map(({ index, connectString, username }) => `${index}: ${connectString} ${username}`)],
});

interface VerbShape { readonly run: SecretVerb; readonly words: number; readonly secretLast: boolean }

const VERBS: ReadonlyMap<string, VerbShape> = new Map(Object.entries({
  '-list': { run: list, words: 0, secretLast: false },
  '-listCredential': { run: listCredential, words: 0, secretLast: false },
  '-createEntry': { run: createEntry, words: 2, secretLast: true },
  '-modifyEntry': { run: modifyEntry, words: 2, secretLast: true },
  '-viewEntry': { run: viewEntry, words: 1, secretLast: false },
  '-deleteEntry': { run: deleteEntry, words: 1, secretLast: false },
  '-createCredential': { run: createCredential, words: 3, secretLast: true },
  '-modifyCredential': { run: modifyCredential, words: 3, secretLast: true },
  '-deleteCredential': { run: deleteCredential, words: 1, secretLast: false },
}));

const DIRECTORY_VERBS = ['-create', '-createSSO', '-delete', '-deleteSSO'] as const;

function verbOf(args: readonly string[]): string | undefined {
  const wallet = args.findIndex((argument) => argument.toLowerCase() === '-wrl');
  const consumed = wallet < 0 ? [] : [wallet, wallet + 1];
  return args.find((argument, index) => argument.startsWith('-') && !consumed.includes(index) && argument.toLowerCase() !== '-nologo');
}

function operandsOf(args: readonly string[], verb: string): string[] {
  const words: string[] = [];
  for (const word of args.slice(args.indexOf(verb) + 1)) {
    if (word.startsWith('-')) break;
    words.push(word);
  }
  return words;
}

export function mkstorePrompts(args: readonly string[]): string[] {
  const verb = verbOf(args);
  if (verb === undefined || option(args, '-wrl') === undefined) return [];
  if (verb === '-create') return [WALLET_PROMPTS.chosen, WALLET_PROMPTS.repeated];
  const shape = VERBS.get(verb);
  if (shape === undefined) return (DIRECTORY_VERBS as readonly string[]).includes(verb) ? [WALLET_PROMPTS.existing] : [];
  const secretMissing = shape.secretLast && operandsOf(args, verb).length === shape.words - 1;
  return [...(secretMissing ? [WALLET_PROMPTS.secret, WALLET_PROMPTS.secretAgain] : []), WALLET_PROMPTS.existing];
}

export function runMkstore(args: readonly string[], host: WalletHost, stdin?: string): WalletToolResult {
  const console = new WalletConsole(stdin);
  const finish = (exitCode: number, ...lines: readonly string[]): WalletToolResult => {
    console.say(...lines);
    return console.finish(MKSTORE_TOOL, exitCode, flag(args, '-nologo'));
  };
  const verb = verbOf(args);
  if (verb?.toLowerCase() === '-help') return finish(0, USAGE);
  const location = option(args, '-wrl');
  if (location === undefined) return finish(FAILED, 'No wallet location specified. ', USAGE);
  if (verb === undefined) return finish(0);
  const directory = new WalletDirectory(host, location);
  if (verb === '-create') {
    const chosen = console.choosePassword();
    if (chosen === null) return finish(1);
    if (directory.exists) return finish(0, `PKI-02001: A wallet already exists at: ${location}`);
    return directory.create(chosen, true) ? finish(0) : finish(FAILED, `Unable to save wallet at ${location}`);
  }
  const shape = VERBS.get(verb);
  if (shape === undefined && !(DIRECTORY_VERBS as readonly string[]).includes(verb)) return finish(FAILED, 'test invalid', `Invalid command: ${verb}`);
  const words = operandsOf(args, verb);
  if (shape !== undefined && shape.secretLast && words.length === shape.words - 1) {
    console.say('Your secret/Password is missing in the command line ');
    const secret = console.chooseSecret();
    if (secret === null) return finish(1);
    words.push(secret);
  }
  if (shape !== undefined && words.length < shape.words) return finish(FAILED, USAGE);
  const password = console.ask(WALLET_PROMPTS.existing);
  if (!directory.exists) return finish(FAILED, 'Unknown error occurred: java.io.IOException');
  const wallet = directory.open(password);
  if (wallet === null) return finish(FAILED, WRONG_PASSWORD);
  if (shape === undefined) {
    if (verb === '-createSSO') directory.save(wallet, password, true);
    else directory.closeAutoLogin();
    if (verb === '-delete') directory.erasePassword();
    return finish(0);
  }
  const change = shape.run(wallet, words);
  if ('error' in change) return finish(FAILED, change.error);
  if ('lines' in change) return finish(0, ...change.lines);
  directory.save(change.wallet, password);
  return finish(0);
}

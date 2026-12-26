import { base64ToBytes, bytesToBase64, bytesToHex, hexToBytes } from '@/crypto/encoding';
import { systemRandom } from '@/crypto/random';
import {
  AUTO_LOGIN_FILE, WALLET_FILE, emptyWallet, parseWallet, sealWallet, secretOf, withSecret, type Wallet,
} from '@/network/oracle-net/OracleWallet';
import { ORACLE_ERRORS } from '../OracleConfig';
import { oracleFailure, oracleFailureAt } from '../OracleFailure';
import type { MasterKeyRing } from './TdeCipher';

const KEY_ALIAS = 'ORACLE.SECURITY.DB.ENCRYPTION.';
const KEY_RECORD_ALIAS = 'ORACLE.SECURITY.KB.ENCRYPTION.';
const ACTIVE_KEY_ALIAS = 'ORACLE.SECURITY.DB.ENCRYPTION.MASTERKEY';
const EMPTY_KEYSTORE_BYTES = 2555;
const BYTES_PER_KEY = 1440;
const AUTO_LOGIN_OVERHEAD_BYTES = 45;
const KEYSTORE_FILE_MODE = 0o600;
const MASTER_KEY_BYTES = 32;
const KEY_ID_BYTES = 39;
const KEY_IDENTIFIER_BYTES = 16;

export interface KeystoreHost {
  read(path: string): string | null;
  write(path: string, content: string, mode: number): boolean;
  makeDirectory(path: string): boolean;
  now(): Date;
  configuration(): KeystoreConfiguration;
}

export interface KeystoreConfiguration {
  readonly directory: string;
  readonly displayed: string;
  readonly managed: boolean;
}

export interface MasterKeyRecord {
  readonly keyId: string;
  readonly tag: string | null;
  readonly creator: string;
  readonly createdAt: number;
  readonly activatedAt: number;
  readonly backedUp: boolean;
}

export interface KeystoreStatus {
  readonly location: string;
  readonly status: 'OPEN' | 'CLOSED' | 'OPEN_NO_MASTER_KEY' | 'NOT_AVAILABLE';
  readonly walletType: 'PASSWORD' | 'AUTOLOGIN' | 'UNKNOWN';
  readonly fullyBackedUp: 'YES' | 'NO' | 'UNDEFINED';
}

export interface KeystoreCredentials {
  readonly password: string | null;
  readonly force: boolean;
}

export interface KeystoreBackup {
  readonly requested: boolean;
  readonly identifier?: string;
}

interface OpenKeystore {
  readonly type: 'PASSWORD' | 'AUTOLOGIN';
  readonly wallet: Wallet;
}

export function masterKeyIdentifier(keyId: string): string {
  return bytesToHex(base64ToBytes(keyId).slice(1, 1 + KEY_IDENTIFIER_BYTES)).toUpperCase();
}

function newKeyId(): string {
  const bytes = new Uint8Array(KEY_ID_BYTES);
  bytes[0] = 1;
  bytes.set(systemRandom(KEY_IDENTIFIER_BYTES), 1);
  return bytesToBase64(bytes);
}

function keyRecords(wallet: Wallet): MasterKeyRecord[] {
  return wallet.secrets.filter((secret) => secret.alias.startsWith(KEY_RECORD_ALIAS)).map((secret) => JSON.parse(secret.value) as MasterKeyRecord);
}

function withAllBackedUp(wallet: Wallet): Wallet {
  return keyRecords(wallet).reduce((held, record) => withSecret(held, KEY_RECORD_ALIAS + record.keyId, JSON.stringify({ ...record, backedUp: true })), wallet);
}

function stamp(at: Date): string {
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${at.getUTCFullYear()}${two(at.getUTCMonth() + 1)}${two(at.getUTCDate())}${two(at.getUTCHours())}${two(at.getUTCMinutes())}${two(at.getUTCSeconds())}${two(Math.floor(at.getUTCMilliseconds() / 10))}`;
}

export class TdeKeystore implements MasterKeyRing {
  private databaseKeyId: string | null = null;
  private held: OpenKeystore | null = null;
  private readAutoLogin: { readonly text: string; readonly wallet: Wallet | null } | null = null;

  constructor(private readonly host: KeystoreHost) {}

  forgetKeys(): void {
    this.held = null;
    this.readAutoLogin = null;
  }

  status(): KeystoreStatus {
    const { directory, displayed: location } = this.host.configuration();
    const open = this.current();
    if (open === null) {
      return { location, status: this.host.read(`${directory}/${WALLET_FILE}`) === null ? 'NOT_AVAILABLE' : 'CLOSED', walletType: 'UNKNOWN', fullyBackedUp: 'UNDEFINED' };
    }
    if (this.activeKeyId() === null) return { location, status: 'OPEN_NO_MASTER_KEY', walletType: open.type, fullyBackedUp: 'UNDEFINED' };
    return { location, status: 'OPEN', walletType: open.type, fullyBackedUp: keyRecords(open.wallet).every((record) => record.backedUp) ? 'YES' : 'NO' };
  }

  keyEverSet(): boolean { return this.databaseKeyId !== null; }

  requireMasterKey(offset?: number): string {
    if (!this.isOpen()) throw oracleFailureAt(offset, ORACLE_ERRORS.ORA_28365);
    const keyId = this.activeKeyId();
    if (keyId === null || (this.databaseKeyId !== null && this.masterKey(this.databaseKeyId) === null)) {
      throw oracleFailureAt(offset, this.databaseKeyId === null ? ORACLE_ERRORS.ORA_28361 : ORACLE_ERRORS.ORA_28374);
    }
    return keyId;
  }

  requireKeyOf(masterKeyId: string, offset?: number): void {
    if (!this.isOpen()) throw oracleFailureAt(offset, ORACLE_ERRORS.ORA_28365);
    if (this.masterKey(masterKeyId) === null) throw oracleFailureAt(offset, ORACLE_ERRORS.ORA_28374);
  }

  isOpen(): boolean { return this.current() !== null; }

  masterKeys(): MasterKeyRecord[] {
    const open = this.current();
    return open === null ? [] : keyRecords(open.wallet);
  }

  activeKeyId(): string | null {
    const open = this.current();
    return open === null ? null : secretOf(open.wallet, ACTIVE_KEY_ALIAS) ?? null;
  }

  masterKey(id: string): Uint8Array | null {
    const open = this.current();
    const value = open === null ? undefined : secretOf(open.wallet, KEY_ALIAS + id);
    return value === undefined ? null : hexToBytes(value);
  }

  create(location: string | undefined, password: string): void {
    const configured = this.host.configuration();
    if (location === undefined && !configured.managed) throw oracleFailure(ORACLE_ERRORS.ORA_46604);
    const directory = (location ?? configured.directory).replace(/\/+$/, '');
    if (location === undefined) this.host.makeDirectory(directory);
    if (this.host.read(`${directory}/${WALLET_FILE}`) !== null) throw oracleFailure(ORACLE_ERRORS.ORA_46630);
    if (!this.store(directory, WALLET_FILE, emptyWallet(password), password)) throw oracleFailure(ORACLE_ERRORS.ORA_46633);
  }

  createAutoLogin(from: string | undefined, password: string): void {
    const directory = (from ?? this.host.configuration().directory).replace(/\/+$/, '');
    this.store(directory, AUTO_LOGIN_FILE, this.unlocked(directory, password), null);
  }

  open(password: string): void {
    if (this.current() !== null) throw oracleFailure(ORACLE_ERRORS.ORA_28354);
    this.held = { type: 'PASSWORD', wallet: this.unlocked(this.host.configuration().directory, password) };
  }

  close(password: string | null): void {
    const open = this.current();
    if (open === null) throw oracleFailure(ORACLE_ERRORS.ORA_28365);
    if (open.type === 'PASSWORD') {
      if (password === null) throw oracleFailure(ORACLE_ERRORS.ORA_28356);
      this.unlocked(this.host.configuration().directory, password);
    }
    this.forgetKeys();
  }

  setKey(tag: string | null, creator: string, credentials: KeystoreCredentials, backup: KeystoreBackup): string {
    const { directory, wallet, password } = this.writable(credentials);
    this.requireBackup(backup);
    if (this.databaseKeyId !== null && this.masterKey(this.databaseKeyId) === null) throw oracleFailure(this.host.configuration().managed ? ORACLE_ERRORS.ORA_28374 : ORACLE_ERRORS.ORA_28362);
    const keyId = newKeyId();
    const at = this.host.now().getTime();
    const record: MasterKeyRecord = { keyId, tag, creator, createdAt: at, activatedAt: at, backedUp: false };
    this.backUpInPlace(directory, backup);
    const additions: readonly (readonly [string, string])[] = [
      [KEY_ALIAS + keyId, bytesToHex(systemRandom(MASTER_KEY_BYTES))],
      [KEY_RECORD_ALIAS + keyId, JSON.stringify(record)],
      [ACTIVE_KEY_ALIAS, keyId],
    ];
    this.rewrite(directory, additions.reduce((held, [alias, value]) => withSecret(held, alias, value), withAllBackedUp(wallet)), password);
    this.databaseKeyId = keyId;
    return keyId;
  }

  changePassword(credentials: KeystoreCredentials, renewed: string, backup: KeystoreBackup): void {
    const { directory, wallet } = this.writable(credentials);
    this.requireBackup(backup);
    this.backUpInPlace(directory, backup);
    this.rewrite(directory, { ...withAllBackedUp(wallet), passwordDigest: emptyWallet(renewed).passwordDigest }, renewed);
  }

  backUp(credentials: KeystoreCredentials, identifier: string | undefined, to: string | undefined): void {
    const { directory, wallet, password } = this.writable(credentials);
    const copy = this.host.read(`${directory}/${WALLET_FILE}`)!;
    if (!this.host.write(`${(to ?? directory).replace(/\/+$/, '')}/${this.backupName(identifier)}`, copy, KEYSTORE_FILE_MODE)) throw oracleFailure(ORACLE_ERRORS.ORA_46633);
    this.rewrite(directory, withAllBackedUp(wallet), password);
  }

  private current(): OpenKeystore | null {
    if (this.held !== null) return this.held;
    const text = this.host.read(`${this.host.configuration().directory}/${AUTO_LOGIN_FILE}`);
    if (text === null) return null;
    if (this.readAutoLogin?.text !== text) this.readAutoLogin = { text, wallet: parseWallet(text) };
    const { wallet } = this.readAutoLogin;
    if (wallet === null) return null;
    this.held = { type: 'AUTOLOGIN', wallet };
    return this.held;
  }

  private unlocked(directory: string, password: string): Wallet {
    const text = this.host.read(`${directory}/${WALLET_FILE}`);
    if (text === null) throw oracleFailure(ORACLE_ERRORS.ORA_28367);
    const wallet = parseWallet(text, password);
    if (wallet === null) throw oracleFailure(ORACLE_ERRORS.ORA_28353);
    return wallet;
  }

  private writable({ password, force }: KeystoreCredentials): { readonly directory: string; readonly wallet: Wallet; readonly password: string } {
    if (this.current()?.type !== 'PASSWORD' && !force) throw oracleFailure(ORACLE_ERRORS.ORA_28417);
    if (password === null) throw oracleFailure(ORACLE_ERRORS.ORA_28356);
    const { directory } = this.host.configuration();
    return { directory, wallet: this.unlocked(directory, password), password };
  }

  private requireBackup(backup: KeystoreBackup): void {
    if (!backup.requested) throw oracleFailure(ORACLE_ERRORS.ORA_46631);
  }

  private backUpInPlace(directory: string, backup: KeystoreBackup): void {
    this.host.write(`${directory}/${this.backupName(backup.identifier)}`, this.host.read(`${directory}/${WALLET_FILE}`)!, KEYSTORE_FILE_MODE);
  }

  private backupName(identifier: string | undefined): string {
    return `ewallet_${stamp(this.host.now())}${identifier === undefined ? '' : `_${identifier}`}.p12`;
  }

  private rewrite(directory: string, wallet: Wallet, password: string): void {
    this.store(directory, WALLET_FILE, wallet, password);
    if (this.host.read(`${directory}/${AUTO_LOGIN_FILE}`) !== null) this.store(directory, AUTO_LOGIN_FILE, wallet, null);
    this.held = { type: this.current()?.type ?? 'PASSWORD', wallet };
  }

  private store(directory: string, file: string, wallet: Wallet, password: string | null): boolean {
    const bytes = EMPTY_KEYSTORE_BYTES + keyRecords(wallet).length * BYTES_PER_KEY + (password === null ? AUTO_LOGIN_OVERHEAD_BYTES : 0);
    return this.host.write(`${directory}/${file}`, sealWallet(wallet, password, bytes), KEYSTORE_FILE_MODE);
  }
}

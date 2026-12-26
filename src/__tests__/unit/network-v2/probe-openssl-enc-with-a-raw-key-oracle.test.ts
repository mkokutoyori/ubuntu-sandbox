/*
 * `openssl enc -K cle -iv vecteur` : la cle donnee en hexadecimal, sans mot de passe. Porte de apps/enc.c d'openssl-3.0.2
 * (set_hex, l'ordre des avertissements, « iv undefined ») et compare octet pour octet au binaire openssl 3.0 de la machine de test.
 *
 * MESURE avant correctif : -K et -iv etaient lus par l'analyseur puis ignores (« a password is required »), -nopad etait avale,
 * et -nosalt derivait la cle d'un sel tire au hasard puis jete : le fichier produit etait indechiffrable.
 * Avant correctif (git stash), 16 des 17 cas tombent ; passe dans les deux etats : le TEMOIN par mot de passe.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { LinuxServer } from '@/network/devices/LinuxServer';

const directory = mkdtempSync(join(tmpdir(), 'enc-raw-'));
const PLAIN = 'Froment tendre de Kermaric : 70 %\nSeigle de Brezac, torrefie : 8 %\n';
const BLOCKS = 'ble ble ble ble '.repeat(3);
const KEY = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f';
const IV = 'a0a1a2a3a4a5a6a7a8a9aaabacadaeaf';

let server: LinuxServer;

beforeEach(() => {
  server = new LinuxServer('linux-server', 'SRV-ENC');
  server.powerOn();
  for (const [name, content] of [['plain', PLAIN], ['blocks', BLOCKS]] as const) {
    server.writeTextFile(`/tmp/${name}`, content);
    writeFileSync(join(directory, name), content);
  }
});

const real = (args: string): { stdout: Buffer; stderr: string } => {
  const run = spawnSync('openssl', args.split(' '), { cwd: directory });
  return { stdout: run.stdout, stderr: run.stderr.toString() };
};

const withoutPosition = (text: string): string =>
  text.trim().split('\n').map((line) => line.replace(/^[0-9A-F]+:error/, 'error').replace(/\.c:\d+:/, '.c:')).join('\n');

const produced = async (args: string): Promise<Buffer> => {
  await server.executeCommand(`openssl ${args} -out /tmp/out`);
  return Buffer.from(fileTextToBytes(server.readTextFile('/tmp/out') ?? ''));
};

describe('openssl enc with a raw key', () => {
  it.each([
    `enc -aes-256-cbc -K ${KEY} -iv ${IV}`, `enc -aes-128-cbc -K ${KEY.slice(0, 32)} -iv ${IV}`,
    `enc -aes-256-ctr -K ${KEY} -iv ${IV}`, `enc -aes-128-ecb -K ${KEY.slice(0, 32)}`, `enc -aes-256-cbc -K 0102 -iv 03`,
  ])('%s: the same bytes as openssl, both ways', async (args) => {
    const expected = real(`${args} -in plain`).stdout;
    expect(expected.length).toBeGreaterThan(0);
    expect((await produced(`${args} -in /tmp/plain`)).equals(expected)).toBe(true);
    server.writeTextFile('/tmp/sealed', bytesToFileText(expected));
    expect((await produced(`${args} -d -in /tmp/sealed`)).toString()).toBe(PLAIN);
  });

  it('-nopad adds no block to a message that already fills its blocks', async () => {
    const args = `enc -aes-128-cbc -K ${KEY.slice(0, 32)} -iv ${IV} -nopad`;
    const expected = real(`${args} -in blocks`).stdout;
    expect(expected).toHaveLength(BLOCKS.length);
    expect((await produced(`${args} -in /tmp/blocks`)).equals(expected)).toBe(true);
  });

  it.each([
    `enc -aes-256-cbc -K ${KEY}`, 'enc -aes-128-cbc -K zz -iv 00', 'enc -aes-128-cbc -K 00 -iv xy',
    `enc -aes-128-cbc -K ${KEY} -iv ${IV} -P`, `enc -aes-128-ecb -K ${KEY} -iv ${IV} -P`,
    `enc -aes-128-cbc -K ${KEY.slice(0, 32)} -iv ${IV} -nopad`, `enc -d -aes-128-cbc -K ${KEY.slice(0, 32)} -iv ${IV}`,
  ])('%s: the same words as openssl on the error stream', async (args) => {
    const expected = real(`${args} -in plain`).stderr;
    await server.executeCommand(`openssl ${args} -in /tmp/plain > /tmp/ignored 2> /tmp/said`);
    expect(withoutPosition(server.readTextFile('/tmp/said') ?? '')).toBe(withoutPosition(expected).replace(/^bad encrypt$/m, 'bad decrypt'));
  });

  it('-p prints the key and the vector that were given', async () => {
    const shown = await server.executeCommand(`openssl enc -aes-256-cbc -nosalt -K ${KEY} -iv ${IV} -p -in /tmp/plain -out /tmp/out`);
    expect(shown.trim()).toBe(real(`enc -aes-256-cbc -nosalt -K ${KEY} -iv ${IV} -P`).stdout.toString().trim());
  });

  it('-iv replaces the vector derived from the password', async () => {
    const args = `enc -aes-256-cbc -pbkdf2 -S 0011223344556677 -k moulin -iv ${IV}`;
    expect((await produced(`${args} -in /tmp/plain`)).equals(real(`${args} -in plain`).stdout)).toBe(true);
  });

  it('-nosalt derives the key without any salt', async () => {
    const args = 'enc -aes-256-cbc -pbkdf2 -nosalt -k moulin';
    expect((await produced(`${args} -in /tmp/plain`)).equals(real(`${args} -in plain`).stdout)).toBe(true);
  });

  it('WITNESS: a password still encrypts as openssl does', async () => {
    const args = 'enc -aes-256-cbc -pbkdf2 -S 0011223344556677 -k moulin';
    expect((await produced(`${args} -in /tmp/plain`)).equals(real(`${args} -in plain`).stdout)).toBe(true);
  });
});

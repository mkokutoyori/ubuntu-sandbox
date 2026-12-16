/**
 * `config vpn ipsec phase1-interface` n'offre `mode`, `xauthtype`, `authusrgrp` et `usrgrp` que la ou FortiOS 7.6.2 les offre.
 *
 * Mesure sur le boitier de reference (fg2, FortiOS 7.6.2 build3462), en tapant les memes lignes :
 * - `ike-version 2` : `set mode`, `set xauthtype` et `set authusrgrp` -> `command parse error before '<attribut>'`,
 *   `Command fail. Return code -61` (`authusrgrp` n'y revient qu'avec `set eap enable`, que le simulateur ne porte pas encore) ;
 * - `ike-version 1`, `type dynamic` : `set authusrgrp` avant tout `xauthtype` serveur -> parse error ; `set xauthtype client`
 *   -> `command parse error before 'client'` ; `set xauthtype chap` accepte ; apres `set xauthtype auto`, `set authusrgrp` accepte.
 * La reference CLI FortiOS 7.6.7 (official_docs) nomme `usrgrp` « User group name for dialup peers » : c'est le groupe de
 * `peertype dialup`, distinct de `authusrgrp`, groupe d'authentification.
 *
 * Le simulateur offrait `mode` et `xauthtype` quelle que soit la version, `authusrgrp` sur tout tunnel dynamique, `xauthtype
 * client` sur une passerelle dynamique, n'avait ni `chap` ni `usrgrp`, et lisait les pairs dial-up dans `authusrgrp`.
 *
 * Discrimine par `git stash` : 6 des 7 cas tombent. Le TEMOIN — `xauthtype auto` puis `authusrgrp` sur une passerelle IKEv1
 * dynamique — passe des deux cotes : c'est la forme correcte, que l'ancien schema acceptait deja.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

const PARSE_ERROR = (word: string) => new RegExp(`^command parse error before '${word}'\\nCommand fail\\. Return code -61`);

async function gateway(version: '1' | '2'): Promise<FortiGate> {
  const fgt = new FortiGate('firewall-fortinet', 'FGT-01', 0, 0);
  for (const line of ['config user group', 'edit "G"', 'next', 'end', 'config vpn ipsec phase1-interface', 'edit "T"',
    'set type dynamic', 'set interface "port1"', `set ike-version ${version}`, 'set psksecret "CleDeLaPasserelle2026!"']) {
    await fgt.executeCommand(line);
  }
  return fgt;
}

describe('phase1-interface offre ce que FortiOS 7.6.2 offre', () => {
  it('TEMOIN — IKEv1 dynamique : xauthtype auto puis authusrgrp sont acceptes', async () => {
    const fgt = await gateway('1');
    expect(await fgt.executeCommand('set xauthtype auto')).toBe('');
    expect(await fgt.executeCommand('set authusrgrp "G"')).toBe('');
  });

  it('IKEv2 : mode n existe pas', async () => {
    const fgt = await gateway('2');
    expect(await fgt.executeCommand('set mode aggressive')).toMatch(PARSE_ERROR('mode'));
  });

  it('IKEv2 : xauthtype n existe pas', async () => {
    const fgt = await gateway('2');
    expect(await fgt.executeCommand('set xauthtype auto')).toMatch(PARSE_ERROR('auto'));
  });

  it('IKEv2 : authusrgrp n existe pas sans EAP', async () => {
    const fgt = await gateway('2');
    expect(await fgt.executeCommand('set authusrgrp "G"')).toMatch(PARSE_ERROR('authusrgrp'));
  });

  it('IKEv1 dynamique : authusrgrp attend un xauthtype serveur', async () => {
    const fgt = await gateway('1');
    expect(await fgt.executeCommand('set authusrgrp "G"')).toMatch(PARSE_ERROR('authusrgrp'));
  });

  it('IKEv1 dynamique : xauthtype client est refuse, chap est accepte', async () => {
    const fgt = await gateway('1');
    expect(await fgt.executeCommand('set xauthtype client')).toBe("command parse error before 'client'\nCommand fail. Return code -61");
    expect(await fgt.executeCommand('set xauthtype chap')).toBe('');
  });

  it('peertype dialup nomme son groupe par usrgrp', async () => {
    const fgt = await gateway('1');
    await fgt.executeCommand('set peertype dialup');
    expect(await fgt.executeCommand('set usrgrp "G"')).toBe('');
  });
});

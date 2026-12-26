/**
 * Un FortiGate dial-up evalue `ike-version`, `mode` et `xauthtype` : ce qui ne correspond pas n'entre pas.
 *
 * Mesure de depart : les trois reglages etaient ranges et rendus par `show`, puis ignores. `mode` n'arrivait meme pas au moteur
 * (le patch de commit le recopiait champ par champ et l'oubliait) ; un tunnel `ike-version 2` negociait de l'IKEv1 sur le fil,
 * le FortiGate ne programmant que des politiques ISAKMP ; et un client qui ne demandait aucune configuration traversait un
 * `xauthtype auto` sans jamais presenter d'identifiant, la verification XAuth n'etant faite que pour une demande d'adresse.
 * Un client strongSwan en mode principal, ou en IKEv2, ou sans XAuth, entrait donc par une passerelle qui ne l'admet pas.
 *
 * Ce qui est ferme (regle 6, un critere de securite echoue ferme) : l'entree du moteur porte la version, le mode d'echange
 * et l'exigence XAuth ; le repondeur choisit l'entree compatible avec l'offre et se TAIT s'il n'y en a aucune (le client
 * reessaie puis abandonne : « peer not responding ») ; une offre sans identifiant XAuth vers une passerelle `xauthtype auto`
 * est refusee ; `ike-version 2` programme l'IKEv2 du moteur (proposition, trousseau, profil, DPD), si bien que le datagramme
 * IKE sur le fil est de version 2.
 *
 * Discrimine par `git stash push -- src/network/ipsec src/network/devices/firewall` : 4 des 5 cas tombent. Le TEMOIN — le client
 * conforme etablit le tunnel — passe des deux cotes : c'est lui qui prouve que le laboratoire est sain et que les refus sont
 * ceux de la passerelle.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress, IP_PROTO_UDP, type UDPPacket } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { STRONGSWAN_DIALUP_CONN, strongswanDialupLab, type, wanPackets } from '../../../support/strongswanDialupLab';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

function connWith(replacements: Record<string, string | null>): string[] {
  return STRONGSWAN_DIALUP_CONN.flatMap((line) => {
    const key = line.trim().split('=')[0];
    if (!(key in replacements)) return [line];
    const value = replacements[key];
    return value === null ? [] : [`    ${key}=${value}`];
  });
}

describe('le FortiGate dial-up n admet que l echange qu il declare', () => {
  it('TEMOIN — le client conforme (IKEv1 agressif, XAuth) etablit le tunnel', async () => {
    const { laptop } = await strongswanDialupLab();
    expect(await laptop.executeCommand('sudo ipsec up siege')).toContain("connection 'siege' established successfully");
  });

  it('un client en mode principal n obtient aucune reponse d une passerelle en mode agressif', async () => {
    const { fgt, laptop } = await strongswanDialupLab({ conn: connWith({ aggressive: 'no' }) });
    const out = await laptop.executeCommand('sudo ipsec up siege');
    expect(out).toContain('initiating Main Mode IKE_SA siege[1] to 203.0.113.1');
    expect(out).toContain('establishing IKE_SA failed, peer not responding');
    expect(fgt.getIpsecEngine().hasIkeSA('203.0.113.50')).toBe(false);
  });

  it('un client IKEv2 n obtient aucune reponse d une passerelle ike-version 1', async () => {
    const { laptop } = await strongswanDialupLab({ conn: connWith({ keyexchange: 'ikev2', aggressive: null, leftauth2: null }) });
    const out = await laptop.executeCommand('sudo ipsec up siege');
    expect(out).toContain('initiating IKE_SA siege[1] to 203.0.113.1');
    expect(out).toContain('establishing IKE_SA failed, peer not responding');
  });

  it('un client sans XAuth est refuse par une passerelle `xauthtype auto`', async () => {
    const { fgt, laptop } = await strongswanDialupLab({
      conn: connWith({ leftauth2: null, xauth_identity: null, leftsourceip: null }),
    });
    const out = await laptop.executeCommand('sudo ipsec up siege');
    expect(out).toContain('received AUTHENTICATION_FAILED error notify');
    expect(out).toContain("establishing connection 'siege' failed");
    expect(fgt.getIpsecEngine().getIPSecSAs('203.0.113.50')).toHaveLength(0);
  });

  it('`ike-version 2` met un datagramme IKE de version 2 sur le fil', async () => {
    const server = new FortiGate('firewall-fortinet', 'FGT-01', 0, 0);
    const client = new FortiGate('firewall-fortinet', 'FGT-02', 200, 0);
    new Cable('wan').connect(server.getPort('port1')!, client.getPort('port1')!);
    const phase = (remote: string) => [
      'config vpn ipsec phase1-interface', 'edit "T"', 'set interface "port1"', 'set ike-version 2', remote,
      'set proposal aes256-sha256', 'set dhgrp 14', 'set psksecret "CleDeuxVersions2026!"', 'next', 'end',
      'config vpn ipsec phase2-interface', 'edit "T-P2"', 'set phase1name "T"', 'set proposal aes256-sha256', 'next', 'end',
    ];
    await type(server, ['config system interface', 'edit port1', 'set mode static', 'set ip 203.0.113.1 255.255.255.0', 'next', 'end',
      ...phase('set type dynamic')]);
    await type(client, ['config system interface', 'edit port1', 'set mode static', 'set ip 203.0.113.2 255.255.255.0', 'next', 'end',
      ...phase('set remote-gw 203.0.113.1'), 'diagnose vpn tunnel up T']);
    const ike = wanPackets(server)
      .filter(packet => packet.protocol === IP_PROTO_UDP && (packet.payload as UDPPacket).destinationPort === 500)
      .map(packet => (packet.payload as UDPPacket).payload as { header?: { version: number } });
    expect(ike.length).toBeGreaterThan(0);
    expect(ike.every(message => message.header?.version === 2)).toBe(true);
    expect(server.getIpsecEngine().ikev2SAFor('203.0.113.2')).toBeDefined();
  });
});

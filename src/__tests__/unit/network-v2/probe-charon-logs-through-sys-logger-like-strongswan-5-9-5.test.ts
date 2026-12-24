/*
 * Ce que charon (strongSwan 5.9.5, Ubuntu 22.04) ecrit dans syslog quand un poste Linux monte, refuse et
 * defait un tunnel.
 *
 * Mesure de depart : `ipsec up` affichait ses lignes, et aucune n'arrivait au journal. Le journal recevait
 * a la place trois lignes inventees par une projection d'evenements du moteur : « IKE_SA established with
 * 203.0.113.1 », « IKE_SA with X deleted (manual) », « DPD: peer X not responding, deleting SA », sous
 * `charon[pid]`, en facilite daemon pour toutes.
 *
 * L'AUTORITE : le source de strongSwan 5.9.5 (strongswan_5.9.5.orig.tar.bz2 d'archive.ubuntu.com) :
 *  - src/libcharon/bus/listeners/sys_logger.c : `syslog(facility | LOG_INFO, "%.2d[%s]%s %s\n", thread,
 *    group, namestr, msg)`, une ligne par ligne du message, le groupe pris de debug_names ;
 *  - src/libcharon/daemon.c (load_loggers) : la section `charon.syslog` de charon-logging.conf est en
 *    commentaire dans le paquet, donc les journaliseurs « legacy » : `daemon` a LEVEL_CTRL (1) pour tous
 *    les groupes, `auth` (LOG_AUTHPRIV) a LEVEL_AUDIT (0) ; aucun openlog sans `charon.syslog.identifier`,
 *    donc ni `[pid]` dans la ligne ni SYSLOG_PID, mais `_PID` releve par journald ;
 *  - le groupe et le niveau de chaque message, lus a son DBGn : ike_init.c, main_mode.c, aggressive_mode.c
 *    (initiating, DBG0 IKE), proposal.c (selected proposal, DBG1 CFG), ike_auth.c / main_mode.c (IKE_SA
 *    established, DBG0 IKE), child_create.c / quick_mode.c (CHILD_SA established, DBG0 IKE), quick_delete.c
 *    et isakmp_delete.c (IKEv1 : closing CHILD_SA DBG0, DELETE pour chaque CHILD_SA puis pour l'IKE_SA),
 *    ike_delete.c (IKEv2 : deleting / sending DELETE a l'initiateur, received DELETE / deleting / IKE_SA
 *    deleted au repondeur), ike_init.c et ike_auth.c (« received %N notify error », forme IKEv2 ; la forme
 *    « received %N error notify » est celle d'IKEv1), psk_authenticator.c (« no shared key found for '%Y' -
 *    '%Y' » en IKEv2, phase1.c donne les deux lignes d'IKEv1), stroke_socket.c (« received stroke: initiate
 *    '%s' », ecrit avant que l'ecouteur de `ipsec up` ne soit pose : syslog seulement), stroke_control.c
 *    (« connection '%s' established successfully », « IKE_SA [%d] closed successfully » sont des fprintf vers
 *    le terminal, jamais journalises ; « no %s_SA named '%s' found » est un DBG1 sans fprintf).
 *  - Le numero de fil est celui du travailleur qui execute la tache ; le vrai depend de l'ordonnanceur. Le
 *    simulateur prend les seize travailleurs de DEFAULT_THREADS (daemon.h) a tour de role, une tache par
 *    commande stroke ou par evenement : les cas ne fixent que sa forme, deux chiffres.
 *
 * Discrimination (git stash push -- src/network) : 11 des 12 cas tombent avant. Le TEMOIN — le tunnel
 * IKEv1 s'etablit — passe des deux cotes : il prouve que le laboratoire est sain.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { certToPem } from '@/network/pki/pem';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { STRONGSWAN_DIALUP_CONN, strongswanDialupLab, type } from '@/__tests__/support/strongswanDialupLab';
import { fortigateEapDialupGateway, EAP_PASSWORD } from '@/__tests__/support/fortigateEapDialupLab';

beforeEach(() => restoreProductionDefaults());

function connWith(replacements: Record<string, string | null>): string[] {
  return STRONGSWAN_DIALUP_CONN.flatMap((line) => {
    const key = line.trim().split('=')[0];
    if (!(key in replacements)) return [line];
    const value = replacements[key];
    return value === null ? [] : [`    ${key}=${value}`];
  });
}

const IKEV2_PSK = { keyexchange: 'ikev2', aggressive: null, leftauth2: null, xauth_identity: null };

async function ikev2Laptop(): Promise<{ fgt: FortiGate; laptop: LinuxPC }> {
  const { fgt, ca } = await fortigateEapDialupGateway();
  const laptop = new LinuxPC('linux-pc', 'PORTABLE', 200, 0);
  new Cable('wan').connect(fgt.getPort('port1')!, laptop.getPort('eth0')!);
  const conn = [
    'conn siege', '    keyexchange=ikev2', '    left=%defaultroute', '    leftsourceip=%config', '    leftauth=eap-mschapv2',
    '    eap_identity=marie.durand', '    right=203.0.113.1', '    rightid="CN=203.0.113.1"', '    rightauth=pubkey',
    '    rightsubnet=192.168.10.0/24', '    ike=aes128-sha256-modp2048!', '    esp=aes128-sha256-modp2048!', '    auto=add',
  ].join('\n');
  const pem = certToPem(ca.rootCertificate).trim().split('\n').map(line => `'${line}'`).join(' ');
  await type(laptop, [
    'sudo ip addr add 203.0.113.50/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 203.0.113.1',
    'sudo apt install -y strongswan',
    `printf '${conn.replace(/%/g, '%%')}\\n' | sudo tee -a /etc/ipsec.conf`,
    `printf 'marie.durand : EAP "${EAP_PASSWORD}"\\n' | sudo tee -a /etc/ipsec.secrets`,
    'sudo ipsec reload',
    `printf '%s\\n' ${pem} | sudo tee /etc/ipsec.d/cacerts/siege-ca.pem`,
    'sudo ipsec rereadcacerts',
  ]);
  return { fgt, laptop };
}

async function charonLines(laptop: LinuxPC, file: '/var/log/syslog' | '/var/log/auth.log'): Promise<string[]> {
  const text = await laptop.executeCommand(`sudo cat ${file}`);
  return text.split('\n').flatMap(line => /^\S+\s+\d+ [\d:]+ \S+ charon: (.*)$/.exec(line)?.slice(1) ?? []);
}

const logged = (group: string, text: string): RegExp =>
  new RegExp(`^\\d{2}\\[${group}\\] ${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);

describe('ipsec up: every log line of the exchange reaches syslog through the legacy sys loggers', () => {
  it('each line ipsec up shows, but the stroke reply, is in /var/log/syslog under its debug group', async () => {
    const { laptop } = await strongswanDialupLab();
    const shown = (await laptop.executeCommand('sudo ipsec up siege')).split('\n');
    const syslog = await charonLines(laptop, '/var/log/syslog');

    const groupOf = (line: string): string => (line.startsWith('selected proposal') ? 'CFG' : 'IKE');
    for (const line of shown.filter(text => text !== "connection 'siege' established successfully")) {
      expect(syslog).toContainEqual(expect.stringMatching(logged(groupOf(line), line)));
    }
    expect(syslog.join('\n')).not.toContain('established successfully');
    expect(syslog).toContainEqual(expect.stringMatching(logged('IKE', 'initiating Aggressive Mode IKE_SA siege[1] to 203.0.113.1')));
  });

  it('the stroke command is logged before ipsec up listens, so it is in syslog and not on the terminal', async () => {
    const { laptop } = await strongswanDialupLab();
    const shown = await laptop.executeCommand('sudo ipsec up siege');

    expect(await charonLines(laptop, '/var/log/syslog')).toContainEqual(expect.stringMatching(logged('CFG', "received stroke: initiate 'siege'")));
    expect(shown).not.toContain('received stroke');
  });

  it('auth.log receives the LEVEL_AUDIT lines only', async () => {
    const { laptop } = await strongswanDialupLab();
    await laptop.executeCommand('sudo ipsec up siege');
    const auth = await charonLines(laptop, '/var/log/auth.log');

    expect(auth).toEqual([
      expect.stringMatching(logged('IKE', 'initiating Aggressive Mode IKE_SA siege[1] to 203.0.113.1')),
      expect.stringMatching(/^\d{2}\[IKE\] IKE_SA siege\[1\] established between 203\.0\.113\.50\[203\.0\.113\.50\]\.\.\.203\.0\.113\.1\[203\.0\.113\.1\]$/),
      expect.stringMatching(/^\d{2}\[IKE\] CHILD_SA siege\{1\} established with SPIs [0-9a-f]{8}_i [0-9a-f]{8}_o and TS 192\.168\.200\.10\/32 === 192\.168\.10\.0\/24$/),
    ]);
  });

  it('syslog(3) without openlog: no [pid] in the file, _PID of charon in the journal, no SYSLOG_PID', async () => {
    const { laptop } = await strongswanDialupLab();
    await laptop.executeCommand('sudo ipsec up siege');
    const pid = (await laptop.executeCommand('pgrep -x charon')).trim();
    const verbose = await laptop.executeCommand('sudo journalctl --no-pager -t charon -o verbose');

    expect(await laptop.executeCommand('sudo grep -c "charon\\[" /var/log/syslog')).toBe('0');
    expect(verbose).toContain(`_PID=${pid}\n`);
    expect(verbose).not.toContain('SYSLOG_PID=');
    expect(verbose).toMatch(/SYSLOG_FACILITY=3\n/);
    expect(verbose).toMatch(/SYSLOG_FACILITY=10\n/);
  });

  it('the invented projection lines are gone', async () => {
    const { laptop } = await strongswanDialupLab();
    await laptop.executeCommand('sudo ipsec up siege');
    await laptop.executeCommand('sudo ipsec down siege');
    const journal = await laptop.executeCommand('sudo journalctl --no-pager -t charon -o cat');

    expect(journal).toContain('initiating Aggressive Mode IKE_SA');
    expect(journal).not.toMatch(/IKE_SA established with|deleted \(manual\)|DPD: peer/);
  });

  it('TEMOIN: the IKEv1 dial-up tunnel is established', async () => {
    const { laptop } = await strongswanDialupLab();
    expect(await laptop.executeCommand('sudo ipsec up siege')).toContain("connection 'siege' established successfully");
  });
});

describe('ipsec down and a DELETE from the peer', () => {
  it('IKEv1 deletes each CHILD_SA then the IKE_SA; the closing reply stays on the terminal', async () => {
    const { laptop } = await strongswanDialupLab();
    await laptop.executeCommand('sudo ipsec up siege');
    const shown = await laptop.executeCommand('sudo ipsec down siege');
    const syslog = await charonLines(laptop, '/var/log/syslog');

    expect(shown.split('\n').at(-1)).toBe('IKE_SA [1] closed successfully');
    const down = syslog.slice(syslog.findIndex(line => line.includes("received stroke: terminate 'siege'")));
    expect(down).toEqual([
      expect.stringMatching(logged('CFG', "received stroke: terminate 'siege'")),
      expect.stringMatching(/^\d{2}\[IKE\] closing CHILD_SA siege\{1\} with SPIs [0-9a-f]{8}_i \(\d+ bytes\) [0-9a-f]{8}_o \(\d+ bytes\) and TS /),
      expect.stringMatching(/^\d{2}\[IKE\] sending DELETE for ESP CHILD_SA with SPI [0-9a-f]{8}$/),
      expect.stringMatching(logged('IKE', 'deleting IKE_SA siege[1] between 203.0.113.50[203.0.113.50]...203.0.113.1[203.0.113.1]')),
      expect.stringMatching(logged('IKE', 'sending DELETE for IKE_SA siege[1]')),
    ]);
  });

  it('a name with no IKE_SA answers nothing on the terminal and logs it', async () => {
    const { laptop } = await strongswanDialupLab();

    expect(await laptop.executeCommand('sudo ipsec down nosuch')).toBe('');
    expect(await charonLines(laptop, '/var/log/syslog')).toContainEqual(expect.stringMatching(logged('CFG', "no IKE_SA named 'nosuch' found")));
  });

  it('IKEv2 deletes the IKE_SA alone, ike_delete.c writes no CHILD_SA line', async () => {
    const { laptop } = await ikev2Laptop();
    expect(await laptop.executeCommand('sudo ipsec up siege')).toContain("connection 'siege' established successfully");

    expect((await laptop.executeCommand('sudo ipsec down siege')).split('\n')).toEqual([
      'deleting IKE_SA siege[1] between 203.0.113.50[203.0.113.50]...203.0.113.1[CN=203.0.113.1]',
      'sending DELETE for IKE_SA siege[1]',
      'IKE_SA deleted',
      'IKE_SA [1] closed successfully',
    ]);
  });

  it('a DELETE received from the peer is logged by the responder side of ike_delete', async () => {
    const v1 = await strongswanDialupLab();
    await v1.laptop.executeCommand('sudo ipsec up siege');
    v1.fgt.getIpsecEngine().clearSAsForPeer('203.0.113.50');
    const v2 = await ikev2Laptop();
    await v2.laptop.executeCommand('sudo ipsec up siege');
    v2.fgt.getIpsecEngine().clearSAsForPeer('203.0.113.50');

    const tail = async (laptop: LinuxPC, count: number) => (await charonLines(laptop, '/var/log/syslog')).slice(-count);
    expect(await tail(v1.laptop, 5)).toEqual([
      expect.stringMatching(/\[IKE\] CHILD_SA siege\{1\} established/),
      expect.stringMatching(/\[IKE\] received DELETE for ESP CHILD_SA with SPI [0-9a-f]{8}$/),
      expect.stringMatching(/\[IKE\] closing CHILD_SA siege\{1\} with SPIs [0-9a-f]{8}_i \(0 bytes\) [0-9a-f]{8}_o \(0 bytes\) and TS /),
      expect.stringMatching(logged('IKE', 'received DELETE for IKE_SA siege[1]')),
      expect.stringMatching(logged('IKE', 'deleting IKE_SA siege[1] between 203.0.113.50[203.0.113.50]...203.0.113.1[203.0.113.1]')),
    ]);
    expect(await tail(v2.laptop, 3)).toEqual([
      expect.stringMatching(logged('IKE', 'received DELETE for IKE_SA siege[1]')),
      expect.stringMatching(logged('IKE', 'deleting IKE_SA siege[1] between 203.0.113.50[203.0.113.50]...203.0.113.1[CN=203.0.113.1]')),
      expect.stringMatching(logged('IKE', 'IKE_SA deleted')),
    ]);
  });
});

describe('IKEv2 refusals in the IKEv2 wording', () => {
  it('a notify from the responder is « received %N notify error »', async () => {
    const { laptop } = await strongswanDialupLab({ conn: connWith(IKEV2_PSK), gateway: ['set ike-version 2'] });
    const shown = await laptop.executeCommand('sudo ipsec up siege');

    expect(shown).toContain('received AUTHENTICATION_FAILED notify error');
    expect(shown).not.toContain('error notify');
    expect(await charonLines(laptop, '/var/log/syslog')).toContainEqual(expect.stringMatching(logged('IKE', 'received AUTHENTICATION_FAILED notify error')));
  });

  it('a missing pre-shared key ends on the psk_authenticator.c refusal', async () => {
    const { laptop } = await strongswanDialupLab({ conn: connWith(IKEV2_PSK), gateway: ['set ike-version 2'] });
    await laptop.executeCommand("printf '' | sudo tee /etc/ipsec.secrets");
    await laptop.executeCommand('sudo ipsec rereadsecrets');

    expect((await laptop.executeCommand('sudo ipsec up siege')).split('\n')).toEqual([
      'initiating IKE_SA siege[1] to 203.0.113.1',
      'selected proposal: IKE:AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_2048',
      "authentication of '203.0.113.50' (myself) with pre-shared key",
      "no shared key found for '203.0.113.50' - '203.0.113.1'",
      "establishing connection 'siege' failed",
    ]);
  });
});

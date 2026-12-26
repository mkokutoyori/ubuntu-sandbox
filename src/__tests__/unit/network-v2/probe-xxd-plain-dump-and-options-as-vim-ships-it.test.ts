/*
 * `xxd` porte src/xxd/xxd.c de vim v8.2.3995 (le paquet que la machine annonce). Les sorties attendues ont ete capturees du
 * binaire compile depuis cette source, sur les deux memes fichiers.
 *
 * MESURE avant correctif : toute option autre que -l, -s et -r etait avalee sans effet (`xxd -p` rendait le vidage ordinaire,
 * `xxd -r -p` ne rendait rien, `-c 300` et une option inconnue etaient acceptees), et les adresses repartaient de zero apres -s.
 * Avant correctif (git stash), 18 des 22 cas tombent. Passent dans les deux etats : le vidage sans option
 * (TEMOIN que le fichier et le vidage sont sains), le fichier absent, le vidage ordinaire defait par `xxd -r` (non-regression)
 * et l'aller-retour `-p` / `-r -p`, parce que l'option etait ignoree dans les deux sens.
 * Le quatrieme lot (-E, `xxd -r` qui complete un fichier, le refus de reculer, les codes de retour) tombe sur le commit qui precede.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;

const CAPTURED: ReadonlyArray<readonly [string, string]> = [
  ["/tmp/a", "00000000: 4672 6f6d 656e 742c 2065 7065 6175 7472  Froment, epeautr\n00000010: 652c 2073 6569 676c 6520 3a20 6c61 2066  e, seigle : la f\n00000020: 6172 696e 6520 6465 2054 7265 7661 6c0a  arine de Treval."],
  ["-p /tmp/a", "46726f6d656e742c2065706561757472652c20736569676c65203a206c61\n20666172696e652064652054726576616c0a"],
  ["-ps -c 16 /tmp/a", "46726f6d656e742c2065706561757472\n652c20736569676c65203a206c612066\n6172696e652064652054726576616c0a"],
  ["-c 8 -g 1 /tmp/a", "00000000: 46 72 6f 6d 65 6e 74 2c  Froment,\n00000008: 20 65 70 65 61 75 74 72   epeautr\n00000010: 65 2c 20 73 65 69 67 6c  e, seigl\n00000018: 65 20 3a 20 6c 61 20 66  e : la f\n00000020: 61 72 69 6e 65 20 64 65  arine de\n00000028: 20 54 72 65 76 61 6c 0a   Treval."],
  ["-u -g 4 /tmp/a", "00000000: 46726F6D 656E742C 20657065 61757472  Froment, epeautr\n00000010: 652C2073 6569676C 65203A20 6C612066  e, seigle : la f\n00000020: 6172696E 65206465 20547265 76616C0A  arine de Treval."],
  ["-b -l 8 /tmp/a", "00000000: 01000110 01110010 01101111 01101101 01100101 01101110  Fromen\n00000006: 01110100 00101100                                      t,"],
  ["-e /tmp/a", "00000000: 6d6f7246 2c746e65 65706520 72747561  Froment, epeautr\n00000010: 73202c65 6c676965 203a2065 6620616c  e, seigle : la f\n00000020: 6e697261 65642065 65725420 0a6c6176  arine de Treval."],
  ["-s 16 -l 10 /tmp/a", "00000010: 652c 2073 6569 676c 6520                 e, seigle "],
  ["-s -5 /tmp/a", "0000002b: 6576 616c 0a                             eval."],
  ["-l 0x10 /tmp/a", "00000000: 4672 6f6d 656e 742c 2065 7065 6175 7472  Froment, epeautr"],
  ["-d -o 100 -l 20 /tmp/a", "00000100: 4672 6f6d 656e 742c 2065 7065 6175 7472  Froment, epeautr\n00000116: 652c 2073                                e, s"],
  ["-i -l 6 /tmp/a", "unsigned char _tmp_a[] = {\n  0x46, 0x72, 0x6f, 0x6d, 0x65, 0x6e\n};\nunsigned int _tmp_a_len = 6;"],
  ["-i -C -l 6 /tmp/a", "unsigned char _TMP_A[] = {\n  0x46, 0x72, 0x6f, 0x6d, 0x65, 0x6e\n};\nunsigned int _TMP_A_LEN = 6;"],
  ["-a /tmp/z", "00000000: 0000 0000 0000 0000 0000 0000 0000 0000  ................\n*\n00000050: 4672 6f6d 656e 742c 2065 7065 6175 7472  Froment, epeautr\n00000060: 652c 2073 6569 676c 6520 3a20 6c61 2066  e, seigle : la f\n00000070: 6172 696e 6520 6465 2054 7265 7661 6c0a  arine de Treval."],
  ["-c 300 /tmp/a", "xxd: invalid number of columns (max. 256)."],
  ["-g 3 -e /tmp/a", "xxd: number of octets per group must be a power of 2 with -e."],
  ["-v", "xxd 2021-10-22 by Juergen Weigert et al."],
];

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'SRV-HEX');
  server.powerOn();
  await server.executeCommand("printf 'Froment, epeautre, seigle : la farine de Treval\\n' > /tmp/a");
  await server.executeCommand('head -c 80 /dev/zero > /tmp/z; cat /tmp/a >> /tmp/z');
});

describe('xxd as vim 8.2.3995 ships it', () => {
  it.each(CAPTURED)('xxd %s', async (args, expected) => {
    expect(await server.executeCommand(`xxd ${args}`)).toBe(expected);
  });

  it('refuses an unknown option with the usage', async () => {
    expect(await server.executeCommand('xxd -z /tmp/a')).toMatch(/^Usage:\n {7}xxd \[options\] \[infile \[outfile\]\]\n/);
  });

  it('says which file it cannot read', async () => {
    expect(await server.executeCommand('xxd absent')).toBe('xxd: absent: No such file or directory');
  });

  it('turns a plain dump back into the bytes it came from', async () => {
    await server.executeCommand('xxd -p /tmp/a > /tmp/a.hex; xxd -r -p /tmp/a.hex > /tmp/b');
    expect(await server.executeCommand('cmp /tmp/a /tmp/b && stat -c %s /tmp/b')).toBe('48');
  });

  it('writes into the outfile it is given', async () => {
    await server.executeCommand('xxd -p -l 7 /tmp/a /tmp/a.hex');
    expect(await server.executeCommand('cat /tmp/a.hex')).toBe('46726f6d656e74');
  });

  it('turns an ordinary dump back into the bytes it came from', async () => {
    await server.executeCommand('xxd /tmp/a > /tmp/a.txt; xxd -r /tmp/a.txt > /tmp/b');
    expect(await server.executeCommand('cmp /tmp/a /tmp/b && stat -c %s /tmp/b')).toBe('48');
  });

  it('reads EBCDIC, patches a file at the offset of the dump, and refuses to go backwards', async () => {
    expect(await server.executeCommand("printf '\\301\\302\\303\\201' | xxd -E")).toBe('00000000: c1c2 c381                                ABCa');
    expect(await server.executeCommand("printf 'hello' > /tmp/h; echo '0003: 5a' | xxd -r - /tmp/h; cat /tmp/h")).toBe('helZo');
    expect(await server.executeCommand("echo '0000: 41 42 zz' | xxd -r -s 2 | xxd -p")).toBe('00004142');
    expect(await server.executeCommand("printf '4: 41\\n0: 42\\n' | xxd -r 2>&1 >/dev/null; xxd /nope 2>/dev/null; echo $?; xxd -s -300 /tmp/h; echo $?")).toBe('xxd: Sorry, cannot seek backwards.\n2\nxxd: Sorry, cannot seek.\n4');
  });
});

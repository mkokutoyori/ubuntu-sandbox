/**
 * MEASURED: common-password said `pam_unix.so obscure yescrypt` and /etc/shadow received
 * a SHA-512 hash whatever the method written on that line; `chpasswd` ignored every one
 * of its options (`chpasswd -e` hashed the hash); remember= stored SHA-512 in opasswd;
 * a $1$ or DES hash logged in without a word.
 * AUTHORITY: libxcrypt v4.4.27 (lib/alg-yescrypt-*.c, crypt-gost-yescrypt.c, crypt-des.c,
 * crypt.c crypt_checksalt, hashes.conf; vectors of test/ka-table.inc), Linux-PAM v1.4.0
 * modules/pam_unix (support.c _set_ctrl, passverify.c create_password_hash,
 * save_old_password, check_shadow_expiry), shadow 4.8.1 src/chpasswd.c. The two $j9T$
 * vectors were computed by the libcrypt 4.4.36 of an Ubuntu machine (perl crypt()).
 * DISCRIMINATION: 10 of the 11 cases fall before; `the password still opens a session`
 * is the witness and passes in both states.
 */
import { describe, it, expect } from 'vitest';
import { cryptWith, verifyCrypt } from '@/crypto/passwords';
import { LinuxServer } from '@/network/devices/LinuxServer';

const LONG = 'THE YEAR 1866 was marked by a bizarre development, an unexplained and downright inexplicable phenomenon that surely no one has forgotten.';
const COMMON_PASSWORD = '/etc/pam.d/common-password';

function machine(): (command: string) => Promise<string> {
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  return async (command) => (await server.executeCommand(command)).trimEnd();
}

const secretOf = 'grep ^zoe: /etc/shadow | cut -d: -f2';

describe('crypt(3) as libxcrypt computes it', () => {
  it.each([
    ['yescrypt', '$y$j75$LdJMENpBABJJ3hIHjB1Bi.', 'abc', '$aN8IREm4mVoXwP2ZkEbfFinwVjML6Krr5zkB50rSJX3'],
    ['yescrypt, r=32', '$y$j85$LdJMENpBABJJ3hIHjB1Bi.', LONG, '$hMM1/N5eNTtPpY3oX/KRhSzvP/3NKATqL0yiHqyZBJ3'],
    ['yescrypt at the default cost', '$y$j9T$LdJMENpBABJJ3hIHjB1Bi.', 'chaton', '$IInM8Y8kUkN9OJRvOR6C3HUg0LPsFW1RRA/UNLpTXF6'],
    ['gost-yescrypt', '$gy$j9T$LdJMENpBABJJ3hIHjB1Bi.', 'chaton', '$yRiPDL9DuGpl6mgDnah/915ECRCuQAoM8vnLoBsKT89'],
  ])('%s', (_name, setting, phrase, hash) => {
    expect(cryptWith(phrase, setting)).toBe(setting + hash);
    expect(verifyCrypt(setting + hash, phrase)).toBe(true);
    expect(verifyCrypt(setting + hash, `${phrase}x`)).toBe(false);
  });

  it('bcrypt, DES and bigcrypt', () => {
    expect(cryptWith('abc', '$2b$05$CCCCCCCCCCCCCCCCCCCCC.')).toBe('$2b$05$CCCCCCCCCCCCCCCCCCCCC.gNn9EDJdrUJF53AHnb.4T9BCvqhUYdW');
    expect(cryptWith(LONG, '$2y$05$abcdefghijklmnopqrstuu')).toBe('$2y$05$abcdefghijklmnopqrstuu6v4sW.Jh71LP6RHjCG1iTdKjHpi8Az2');
    expect(cryptWith('abc', 'ab')).toBe('abFZSxKKdq5s6');
    expect(cryptWith(LONG, 'CC..............')?.slice(0, 24)).toBe('CC2RU2fzIuOsc7SvrIjqm2ew');
  });
});

describe('the method written on the pam_unix line', () => {
  it('is yescrypt on the image, and each other keyword gives its own hash', async () => {
    const run = machine();
    await run('useradd -m zoe; echo zoe:Moka-2015 | chpasswd');
    expect(await run(secretOf)).toMatch(/^\$y\$j9T\$[./0-9A-Za-z]{22}\$[./0-9A-Za-z]{43}$/);
    const forms: [string, RegExp][] = [
      ['sha512 rounds=8000', /^\$6\$rounds=8000\$/], ['blowfish rounds=4', /^\$2b\$04\$/], ['md5', /^\$1\$.{8}\$/], ['yescrypt rounds=3', /^\$y\$j7T\$/], ['des', /^[./0-9A-Za-z]{13}$/],
    ];
    let current = 'yescrypt';
    for (const [option, shape] of forms) {
      await run(`sed -i 's/pam_unix.so obscure ${current}/pam_unix.so obscure ${option}/' ${COMMON_PASSWORD}; echo zoe:Moka-2015 | chpasswd`);
      expect(await run(secretOf)).toMatch(shape);
      current = option;
    }
  });

  it('comes from ENCRYPT_METHOD when the line names none', async () => {
    const run = machine();
    await run(`useradd -m zoe; sed -i 's/obscure yescrypt/obscure/' ${COMMON_PASSWORD}; sed -i 's/^ENCRYPT_METHOD .*/ENCRYPT_METHOD SHA256/' /etc/login.defs`);
    await run('echo zoe:Moka-2015 | chpasswd');
    expect(await run(secretOf)).toMatch(/^\$5\$/);
  });

  it('a hash of a legacy method asks for a new password at the login', async () => {
    const run = machine();
    await run('useradd -m zoe; echo zoe:Moka-2015 | chpasswd -m');
    expect(await run('su -s /bin/bash nobody -c "echo Moka-2015 | su zoe -c id" 2>&1')).toContain('You are required to change your password immediately');
  });

  it('the password still opens a session', async () => {
    const run = machine();
    await run('useradd -m zoe; echo zoe:Moka-2015 | chpasswd');
    expect(await run('su -s /bin/bash nobody -c "echo Moka-2015 | su zoe -c whoami"')).toContain('zoe');
  });
});

describe('chpasswd', () => {
  it('takes -c, -s, -m and -e, and -e stores the hash as given', async () => {
    const run = machine();
    await run('useradd -m zoe; echo zoe:Moka-2015 | chpasswd -c SHA256 -s 2000');
    expect(await run(secretOf)).toMatch(/^\$5\$rounds=2000\$/);
    await run('echo zoe:Moka-2015 | chpasswd -m');
    expect(await run(secretOf)).toMatch(/^\$1\$/);
    await run("echo 'zoe:$1$ab$HajOGdztO9kQQAKyXRkwA1' | chpasswd -e");
    expect(await run(secretOf)).toBe('$1$ab$HajOGdztO9kQQAKyXRkwA1');
  });

  it('without PAM changes nothing when one line is wrong, and says so on the error output', async () => {
    const run = machine();
    await run('useradd -m zoe');
    expect(await run("printf 'zoe:a\\nghost:b\\n' | chpasswd -c SHA512 2>/dev/null; echo $?")).toBe('1');
    expect(await run("printf 'zoe:a\\nghost:b\\n' | chpasswd -c SHA512 2>&1")).toBe("chpasswd: line 2: user 'ghost' does not exist\nchpasswd: error detected, changes ignored");
    expect(await run('passwd -S zoe')).toMatch(/^zoe L /);
    expect(await run('chpasswd -e -m 2>&1 </dev/null | head -n 1')).toBe('chpasswd: the -c, -e, and -m flags are exclusive');
  });
});

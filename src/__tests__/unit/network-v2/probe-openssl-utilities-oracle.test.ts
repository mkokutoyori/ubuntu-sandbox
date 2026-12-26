/**
 * Les petites commandes (`version`, `info`, `errstr`, `prime`, `passwd`, `list`, `base64`, `mac`, `kdf`,
 * `pkeyparam`, `engine`, `ciphers`, `enc`…) face à l'outil réel.
 * Chaque cas tape la même commande dans le simulateur et dans l'openssl réel de la machine (3.0.13), sur les
 * mêmes fichiers, et compare sortie, erreurs et code de retour. Le simulateur annonce 3.0.2 : là où un texte
 * a changé entre les deux versions, celui du source openssl-3.0.2 est gardé et `wording` ou la sonde le dit.
 *
 * MESURÉ : avant correctif (d47860df0), 433 des 499 cas joués tombent. Le groupe `prime` n'a pas pu y être joué :
 * l'ancien générateur boucle sans fin sur `prime -generate -bits 1`. Les 66 qui passent des deux côtés sont des
 * TÉMOINS : `base64` sur l'entrée standard, huit condensats `passwd` salés, `info -configdir`, les chiffrements
 * de `enc` qui existaient déjà et ses refus, `ciphers` d'une suite, les lectures simples de `dhparam`.
 */
import { spawnSync } from 'node:child_process';
import { beforeAll, describe, expect, it } from 'vitest';
import { OpenSslOracle } from './_opensslOracle';

const wording = (text: string): string => text
  .replace(/07880025(.*provider_init:)reason\(524325\)/g, '078C0105$1init fail').replace(/^bad encrypt$/m, 'bad decrypt')
  .replace(/force the use of PBKDF2\n +Default: 10000\n/, 'force use of PBKDF2\n')
  .replace(/function 2 \(PBKDF2\)\n +Use -iter to change the iteration count from 10000\n/, 'function 2\n')
  .replace('List of symmetric cipher algorithms', 'List of cipher algorithms').replace('  { 1.3.36.3.2.1, RIPEMD, RIPEMD-160, RIPEMD160, RMD160 } @ default\n', '')
  .replace(/version: 3\.0\.13/g, 'version: 3.0.2');

const SESSION_TLS12 = `-----BEGIN SSL SESSION PARAMETERS-----
MIIEQQIBAQICAwMEAsAwBCDO8ouJ0IWt2WSLk1mA+YaYRp1r9bJlWaGnx/guimp4
fAQwkyM4xwcvV5vUbcSZo7pE06fLRYxx8yxSQ8OmBYRBBwI0g6CAsdja3iZY7syc
hHQIoQYCBGsvhDqiBAICHCCjggMBMIIC/TCCAeWgAwIBAgIUHC4vcxxiB4koHCaD
clNmEwt+P44wDQYJKoZIhvcNAQELBQAwDjEMMAoGA1UEAwwDbGFiMB4XDTI2MTIy
NjA5MDkxM1oXDTM1MDMxNDA5MDkxM1owDjEMMAoGA1UEAwwDbGFiMIIBIjANBgkq
hkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAnis5joES0GtBBe75ZE3rAnKOx36hA1XC
0hVAHCqpkTJe8MvdC1ptvnabRWhZUYNNLwUl/NBpLQ0GzTBchZTnFFcbGaaMLR9t
Fql4rMrZ1CriFy8RPQNK7UMCOz12hkGePWWJrX/HgudIvXSCK2oiu6NA+knzHzTH
mrSPvmjaIEjrXOmqvw79EVUe03ThgqYLQ8tlJOmgTnNnrCVQhdp2RhEj2APE/BRL
ogZyVOh3qvGKC54NlrKuzK/vZnUEzQdAUAKCzfMIkIw8kEgTBi/1l59HAwMXfM5+
+ojYilypPJ/o9YKXWv7XHiySupRnipQycAhnbqnYv7qh5BhF5GMTMwIDAQABo1Mw
UTAdBgNVHQ4EFgQUCfvpfaspHRkfvkYvVpmTi5+sUikwHwYDVR0jBBgwFoAUCfvp
faspHRkfvkYvVpmTi5+sUikwDwYDVR0TAQH/BAUwAwEB/zANBgkqhkiG9w0BAQsF
AAOCAQEAfWIUFNnY9CmqdRiOX6ivChHqkuHO6KzsaVmE5FG3QBhVljwKzMOeSZyW
X91b7bQRKSlO+eHDJRbacIvf1hdWrT2kjbKQHPLTHvh2wl+YIXapR6+LYtRfc5YV
DnivRS2UUl1vkOKTio7qB4IrDD6dVm/Fj9mYO0YN0OSn407sZHveJnm9vBGxtx3M
tW/RM4IvUIXe1YchpMd/jeYW2YmuZbE9nftdqv6qAgsUeiKPtuDTuOVZFvQM7zJ5
sjZIhD1LoRqLI46jrS8+eTSG8EjvxcWhEYprTxT243Xq6pWA2sxW5R8eT2a4OlxP
Ou91hMyEv2SAVqpb8pVnefHboOdqdaQCBAClAwIBEqkEAgIcIKqBswSBsEZ0KqLL
EoqHfR39q2bIgR5FLx9YWXMQd0LXYYwOgo0MHRjuat5aH8IuzjnOG68WD4ds9shq
8ZWNNTaxJztDmZ0e/Sn7mr69A+IUWnaD8IvUAehjOn4diT0+Zl5RJC9KWiKj98T6
36MtWi2tQIRNMhxjiR+U2bzqeo29v8fXrdty7kbolLY+2G62TKXKxOsQ1rUSXWTD
pu79+VIF069XE6zj/ArrCbvXomp3GrPZjCegrQMCAQGzAwIBHQ==
-----END SSL SESSION PARAMETERS-----
`;

const SESSION_TLS13 = `-----BEGIN SSL SESSION PARAMETERS-----
MIIEZQIBAQICAwQEAhMCBCAPe3CNEejvlKMDJjrt9EE7dD0E3VuIi55uipICvkzy
xQQwLC4qW45Re6KMjozRPo6O5sWT3MHGpKiF3XHhwwmVCRBjYca8967eBi8vS3Av
oWJboQYCBGsvhDuiBAICHCCjggMBMIIC/TCCAeWgAwIBAgIUHC4vcxxiB4koHCaD
clNmEwt+P44wDQYJKoZIhvcNAQELBQAwDjEMMAoGA1UEAwwDbGFiMB4XDTI2MTIy
NjA5MDkxM1oXDTM1MDMxNDA5MDkxM1owDjEMMAoGA1UEAwwDbGFiMIIBIjANBgkq
hkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAnis5joES0GtBBe75ZE3rAnKOx36hA1XC
0hVAHCqpkTJe8MvdC1ptvnabRWhZUYNNLwUl/NBpLQ0GzTBchZTnFFcbGaaMLR9t
Fql4rMrZ1CriFy8RPQNK7UMCOz12hkGePWWJrX/HgudIvXSCK2oiu6NA+knzHzTH
mrSPvmjaIEjrXOmqvw79EVUe03ThgqYLQ8tlJOmgTnNnrCVQhdp2RhEj2APE/BRL
ogZyVOh3qvGKC54NlrKuzK/vZnUEzQdAUAKCzfMIkIw8kEgTBi/1l59HAwMXfM5+
+ojYilypPJ/o9YKXWv7XHiySupRnipQycAhnbqnYv7qh5BhF5GMTMwIDAQABo1Mw
UTAdBgNVHQ4EFgQUCfvpfaspHRkfvkYvVpmTi5+sUikwHwYDVR0jBBgwFoAUCfvp
faspHRkfvkYvVpmTi5+sUikwDwYDVR0TAQH/BAUwAwEB/zANBgkqhkiG9w0BAQsF
AAOCAQEAfWIUFNnY9CmqdRiOX6ivChHqkuHO6KzsaVmE5FG3QBhVljwKzMOeSZyW
X91b7bQRKSlO+eHDJRbacIvf1hdWrT2kjbKQHPLTHvh2wl+YIXapR6+LYtRfc5YV
DnivRS2UUl1vkOKTio7qB4IrDD6dVm/Fj9mYO0YN0OSn407sZHveJnm9vBGxtx3M
tW/RM4IvUIXe1YchpMd/jeYW2YmuZbE9nftdqv6qAgsUeiKPtuDTuOVZFvQM7zJ5
sjZIhD1LoRqLI46jrS8+eTSG8EjvxcWhEYprTxT243Xq6pWA2sxW5R8eT2a4OlxP
Ou91hMyEv2SAVqpb8pVnefHboOdqdaQCBAClAwIBEqkEAgIcIKqB0wSB0EZ0KqLL
EoqHfR39q2bIgR4A40IJJqygJkw5oHJLrL5RF9yA8KgbzJUpF7y2cLT/WYMVLLrJ
FTyWo1EyGxw6DMvt2pDGgHUDJ+WjvqjVmnYp295mVENed6pVzdRwFJ57zr4ecL3j
Xm4i1PZkDcCVb1W+1tdTZi2PUPo6GWYZzssxV6jgjASkrUjw4kK5zoDpopSrCIuz
phtNGAisdgLJAJJ9rCC+YS+K+Beb8L7bvGtuMpQb6VqvP4RmIVsjoYId+5EcO12N
j/7armbdXIkGG3euBwIFAOld3UKzAwIBHQ==
-----END SSL SESSION PARAMETERS-----
`;

const hasOpenssl = spawnSync('openssl', ['version']).status === 0;

describe.skipIf(!hasOpenssl)('openssl utilities, against the real tool', () => {
  let oracle: OpenSslOracle;

  beforeAll(() => {
    oracle = new OpenSslOracle();
    oracle.write('pl', 'one\ntwo\n\nthree');
    oracle.write('hi', 'hello');
    oracle.write('k16', Uint8Array.from({ length: 16 }, (_, i) => (i * 37) & 0xff));
    oracle.write('k80', Uint8Array.from({ length: 80 }, (_, i) => (i * 91 + 7) & 0xff));
    oracle.write('k83', Uint8Array.from({ length: 83 }, (_, i) => (i * 91 + 7) & 0xff));
    oracle.write('e8', '12345678');
    oracle.write('s12', SESSION_TLS12);
    oracle.write('s13', SESSION_TLS13);
    oracle.write('spj.txt', 'SPKAC=AAAA\n');
    oracle.prepare([
      'enc -aes-128-cbc -k x -S 0102030405060708 -pbkdf2 -in pl -out salted.none', 'enc -aes-128-cbc -k x -in pl -out salted',
      'enc -aes-128-cbc -k x -in pl -a -out salted.b64', 'enc -aes-128-wrap -K 00112233445566778899aabbccddeeff -iv a6a6a6a6a6a6a6a6 -in k16 -out wrapped',
      'enc -des3-wrap -K 00112233445566778899aabbccddeeff0011223344556677 -in e8 -out wrapped3', 'ecparam -name prime256v1 -out ec.par',
      'ecparam -name secp384r1 -outform DER -out ec.der', 'dhparam -out dh.par 512', 'dhparam -in dh.par -outform DER -out dh.der',
      'genrsa -out b.key 1024', 'ecparam -name prime256v1 -genkey -noout -out ec.key', 'spkac -key b.key -challenge hello -out sp.txt',
      'spkac -key b.key -challenge hello -digest sha256 -out sp2.txt', 'spkac -key ec.key -digest sha256 -out sp3.txt',
    ]);
  });

  it.each([
    'version zz',
    'version -zz',
    'version -help',
    'info',
    'info -help',
    'info -configdir -seeds',
    'info -configdir',
    'info -enginesdir',
    'info -modulesdir',
    'info -dsoext',
    'info -dirnamesep',
    'info -listsep',
    'info -seeds',
    'info -configdir foo',
    'errstr',
    'errstr -help',
    'errstr 2006D080',
    'errstr 0480006C 10000080 80000002 zz',
    'errstr 06800067 1 0 ffffffff 0x0480006C 12345678901',
    'errstr 100000000 8000000d 80000fff 05800074 03000065 14094410 0A000410 0a000086 -- -5',
    'errstr 0608010C 078C0105 068C0100 0B80007D 11800074 1C80007D 4000006D 2e000064 0308010C 02000068',
  ])('version, info, errstr: openssl %s', async (command) => { await oracle.sameAnswer(command, undefined, wording); });

  it.each([
    'prime',
    'prime -help',
    'prime 17',
    'prime -hex 11 FF',
    'prime 17 abc 19',
    'prime 12abc',
    'prime 0 1 2 3 4 9 561 1105 65537',
    'prime -5',
    'prime -- -5',
    'prime -generate',
    'prime -generate -bits 1',
    'prime -generate -bits 2 -safe',
    'prime -generate -bits 3',
    'prime -generate -bits 3 -hex',
    'prime -generate -bits 4 -safe',
    'prime -generate -bits 0',
    'prime -bits abc 5',
    'prime -checks 3 7',
    'prime -hex zz',
    'prime 340282366920938463463374607431768211507',
    'prime -generate 5',
    'prime -provider foo 5',
    'prime -provider legacy 5',
    'prime -provider base -provider default 5',
    'prime -provider-path /nope 5',
    'prime -provider-path /nope -provider bar 5',
    'prime -propquery foo=bar 5',
  ])('prime: openssl %s', async (command) => { await oracle.sameAnswer(command, undefined, wording); });

  it.each([
    'passwd -help',
    'passwd -salt abcdefgh one two',
    'passwd -1 -salt abcdefghij one',
    'passwd -apr1 -salt abc one',
    'passwd -aixmd5 -salt abcdefgh one',
    'passwd -5 -salt abcdefgh one',
    'passwd -6 -salt abcdefghijklmnopqrst one',
    'passwd -6 -salt \'rounds=1200$abc\' one',
    'passwd -5 -salt \'rounds=10$abc\' one',
    'passwd -6 -salt \'rounds=1200abc\' one',
    'passwd -6 -salt \'\' one',
    'passwd -1 -salt \'\' one',
    'passwd -1 -salt \'a$b\' one',
    'passwd -6 -salt \'a$b\' one',
    'passwd -table -salt ab one two',
    'passwd -table -reverse -salt ab one',
    'passwd -in pl -salt abcd -table',
    'passwd -in nofile',
    'passwd -stdin -in pl',
    'passwd -1 -5 x',
    'passwd -in pl foo',
    'passwd -salt abcdefgh aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    'passwd -quiet -salt abcdefgh aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    'passwd -stdin',
    'passwd -crypt foo',
    'passwd -1 -salt ab \'\'',
    'passwd -rand nofile x',
    'passwd -rand nofile:pl:gone x',
    'passwd -salt ab -rand pl x',
    'passwd -salt ab -writerand /nope/x x',
    'passwd',
  ])('passwd: openssl %s', async (command) => { await oracle.sameAnswer(command, undefined, wording); });

  it.each([
    'enc -help',
    'enc -aes-128-cbc -K 00 -iv 00 -in pl',
    'enc -aes-128-cbc -K 00 -in pl',
    'enc -aes-128-ecb -K 00 -in pl -a',
    'enc -aes-128-cbc -k x -S 0102 -in pl -a',
    'enc -aes-128-cbc -k x -S 0102 -in pl -a -pbkdf2',
    'enc -aes-128-cbc -k x -nosalt -in pl -a -pbkdf2 -iter 5',
    'enc -aes-128-cbc -k x -S 01 -in pl -a -iter 5 -md sha512 -p',
    'enc -aes-128-cbc -k x -S 01 -in pl -a -md md5 -p',
    'enc -aes-128-cbc -k x -S 01 -P -iter 5 -iter 0',
    'enc -aes-128-cbc -k x -md foo -in pl',
    'enc -foo -k x -in pl',
    'enc -k x -in pl',
    'enc -aes-128-gcm -k x -in pl',
    'enc -chacha20-poly1305 -k x -in pl',
    'enc -aes-128-xts -k x -in pl',
    'enc -aes-128-cbc -k x -in nofile',
    'enc -aes-128-cbc -kfile nofile -in pl',
    'enc -aes-128-cbc -kfile /dev/null -in pl',
    'enc -aes-128-cbc -kfile pl -in pl -S 00 -iter 1 -a',
    'enc -aes-128-cbc -pass foo:x -in pl',
    'enc -d -aes-128-cbc -pass pass:x -in salted',
    'enc -d -aes-128-cbc -pass pass:x -in salted.b64 -a',
    'enc -d -aes-128-cbc -pass pass:x -in salted.b64 -base64 -v',
    'enc -d -aes-128-cbc -pass pass:y -in salted',
    'enc -d -aes-128-cbc -pass pass:y -in pl',
    'enc -d -aes-128-cbc -pass pass:y -in /dev/null',
    'enc -d -aes-128-cbc -pass pass:y -in e8',
    'enc -d -aes-128-cbc -k y -S 01 -pbkdf2 -in k80',
    'enc -d -aes-128-cbc -k y -S 01 -pbkdf2 -in k83',
    'enc -d -aes-128-cbc -k y -S 01 -pbkdf2 -in e8',
    'enc -d -aes-128-cbc -k y -S 01 -pbkdf2 -in /dev/null',
    'enc -d -aes-128-cbc -k y -S 01 -pbkdf2 -in k80 -nopad',
    'enc -aes-128-cbc -nopad -k y -S 01 -pbkdf2 -in k83',
    'enc -aes-128-cbc -k x -iv 1234 -in pl -a -pbkdf2 -S 00 -P',
    'enc -aes-128-cbc -k x -iv 1234 -in pl -a -pbkdf2 -S 000102030405060708',
    'enc -aes-128-cbc -K zz -iv 1234 -in pl',
    'enc -aes-128-cbc -K 11 -iv zz -in pl',
    'enc -aes-128-cbc -k x -S zz -in pl',
    'enc -none -in pl',
    'enc -none -k foo -in pl -base64',
    'enc -none -in pl -a -A',
    'enc -aes-128-ecb -nopad -K 00 -in pl',
    'enc -bufsize x -none -in pl',
    'enc -bufsize -1 -none -in pl',
    'enc -bufsize 2k -none -in pl -out copy',
    'enc -rc4 -k x -in pl -nosalt',
    'enc -des -k x -in pl -S 01',
    'enc -rc4 -k x -in pl -provider legacy -provider default -a -nosalt',
    'enc -desx -k x -in pl -provider legacy -provider default -a -S 01',
    'enc -des-cfb1 -k x -in pl -provider legacy -provider default -a -S 01',
    'enc -des-cfb8 -k x -in pl -provider legacy -provider default -a -S 01',
    'enc -bf -k x -in pl -provider legacy -provider default -a -S 01',
    'enc -cast -k x -in pl -provider legacy -provider default -a -S 01',
    'enc -seed -k x -in pl -provider legacy -provider default -a -S 01',
    'enc -rc2-40 -k x -in pl -provider legacy -provider default -a -S 01',
    'enc -rc2-64 -k x -in pl -provider legacy -provider default -a -S 01',
    'enc -idea-cbc -k x -in pl',
    'enc -aes-128-wrap -K 00112233445566778899aabbccddeeff -in k16 -a -iv 0102030405060708',
    'enc -aes-128-wrap -K 00112233445566778899aabbccddeeff -iv a6a6a6a6a6a6a6a6 -d -in wrapped',
    'enc -aes-128-wrap -K 00112233445566778899aabbccddeeff -iv a6a6a6a6a6a6a6a7 -d -in wrapped',
    'enc -aes-128-wrap -K 00112233445566778899aabbccddeeff -iv a6a6a6a6a6a6a6a7 -d -in pl',
    'enc -aes-128-wrap -K 00112233445566778899aabbccddeeff -iv a6a6a6a6a6a6a6a7 -in pl',
    'enc -aes-128-wrap -K 00112233445566778899aabbccddeeff -iv a6a6a6a6a6a6a6a7 -in e8',
    'enc -aes-128-wrap -K 00112233445566778899aabbccddeeff -iv a6a6a6a6a6a6a6a7 -in /dev/null',
    'enc -id-aes128-wrap-pad -K 00112233445566778899aabbccddeeff -iv a65959a6 -in e8 -a',
    'enc -id-aes256-wrap-pad -k x -nosalt -pbkdf2 -in pl -a',
    'enc -des3-wrap -K 00112233445566778899aabbccddeeff0011223344556677 -d -in wrapped3',
    'enc -des3-wrap -K 00112233445566778899aabbccddeeff0011223344556678 -d -in wrapped3',
    'enc -des3-wrap -K 00112233445566778899aabbccddeeff0011223344556678 -in pl',
    'enc -aes-128-cbc -in pl foo',
    'enc -aes-128-cbc -in pl',
    'enc -d -aes-128-cbc -in salted',
    'aes-128-cbc -k x -S 01 -in pl -a',
    'base64 -in pl',
    'base64 -in k83',
    'base64 -d -in pl',
    'base64 -e -in pl -A',
    'base64 -aes-128-ecb -K 00 -in pl',
    'aes-128-cbc -zz',
    'aes-256-ctr -k x -S 01 -pbkdf2 -in pl -a',
    'enc -aes-128-cbc -k x -S 00 -out /nope/x -in pl',
    'enc -chacha20 -k x -S 0011 -in pl -a -pbkdf2',
    'enc -aes-128-ecb -iv 00 -k x -S 00 -in pl -a',
    'enc -engine auto -none -in pl',
    'enc -engine padlock -none -in pl',
    'enc -engine foo -none -in pl',
    'enc -list',
    'enc -ciphers',
    'enc -aes-192-cbc -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
    'enc -aes-256-cfb -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
    'enc -aes-128-cfb1 -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
    'enc -aes-256-cfb8 -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
    'enc -aes-192-ofb -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
    'enc -aes256 -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
    'enc -des3 -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
    'enc -des-ede -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
    'enc -des-ede3 -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
    'enc -des-ede3-cfb1 -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
    'enc -des-ede3-cfb8 -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
    'enc -des-ede-ofb -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
    'enc -aria-128-cbc -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
    'enc -aria-256-cfb1 -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
    'enc -aria-192-cfb8 -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
    'enc -aria192 -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
    'enc -camellia-128-cbc -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
    'enc -camellia-256-cfb1 -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
    'enc -camellia-192-cfb8 -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
    'enc -camellia256 -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
    'enc -sm4 -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
    'enc -sm4-ctr -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
    'enc -sm4-ofb -k x -S 0102030405060708 -pbkdf2 -in pl -a -p',
  ])('enc: openssl %s', async (command) => { await oracle.sameAnswer(command, undefined, wording); });

  it.each([
    'mac',
    'mac -help',
    'mac foo',
    'mac HMAC',
    'mac -digest sha256 HMAC',
    'mac -digest sha256 -macopt hexkey:00 -in hi HMAC',
    'mac -digest foo -macopt hexkey:00 -in hi HMAC',
    'mac -macopt digest:SHA1 -macopt key:abc -in hi hmac',
    'mac -macopt foo:SHA1 -macopt key:abc -in hi hmac',
    'mac -macopt foo -macopt key:abc -in hi hmac',
    'mac -macopt hexkey:zz -in hi hmac',
    'mac -macopt hexdigest:00 -in hi hmac',
    'mac -digest sha256 -macopt key: -in hi hmac',
    'mac -digest sha256 -macopt hexkey:00:11:22 -in hi hmac',
    'mac -digest sha256 -macopt key:abc -macopt size:10 -in hi hmac',
    'mac -cipher aes-128-cbc -macopt hexkey:00112233445566778899aabbccddeeff -in hi cmac',
    'mac -cipher aes-128-cbc -macopt hexkey:00112233445566778899aabbccddeeff -in k16 cmac',
    'mac -cipher aes-128-cbc -macopt hexkey:00112233445566778899aabbccddeeff -in k83 cmac',
    'mac -cipher aes-128-cbc -macopt hexkey:00112233445566778899aabbccddeeff -in /dev/null cmac',
    'mac -cipher aes-128-cbc -macopt hexkey:0011 -in hi cmac',
    'mac -macopt hexkey:0011 -in hi cmac',
    'mac -cipher foo -macopt hexkey:0011 -in hi cmac',
    'mac -cipher des-ede3-cbc -macopt hexkey:00112233445566778899aabbccddeeff0011223344556677 -in hi cmac',
    'mac -cipher camellia-256-cbc -macopt hexkey:00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff -in k83 cmac',
    'mac -cipher aes-128-gcm -macopt hexkey:00112233445566778899aabbccddeeff -macopt hexiv:000000000000000000000000 -in hi gmac',
    'mac -cipher aes-128-gcm -macopt hexkey:00112233445566778899aabbccddeeff -macopt hexiv:0000000000 -in hi gmac',
    'mac -cipher aria-256-gcm -macopt hexkey:00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff -macopt hexiv:000000000000000000000001 -in k83 gmac',
    'mac -cipher aes-128-cbc -macopt hexkey:00112233445566778899aabbccddeeff -in hi gmac',
    'mac -macopt key:0123456789abcdef -in hi kmac128',
    'mac -macopt key:0123456789abcdef -macopt custom:abc -macopt size:20 -in hi kmac-256',
    'mac -macopt key:0123456789abcdef -macopt xof:1 -in k83 KMAC256',
    'mac -macopt key:012 -in hi KMAC256',
    'mac -macopt key:0123456789abcdef -in hi siphash',
    'mac -macopt key:0123456789abcdef -in k83 siphash',
    'mac -macopt key:0123456789abcdef -macopt size:8 -in hi siphash',
    'mac -macopt key:0123456789abcdef -macopt size:7 -in hi siphash',
    'mac -macopt key:0123456789abcdef -macopt c-rounds:1 -macopt d-rounds:3 -in hi siphash',
    'mac -macopt key:0123 -in hi siphash',
    'mac -macopt key:0123456789abcdef0123456789abcdef -in hi poly1305',
    'mac -macopt key:01 -in hi poly1305',
    'mac -macopt key:0123 -in hi blake2bmac',
    'mac -macopt key:0123 -macopt size:20 -macopt custom:me -macopt salt:sel -in hi blake2bmac',
    'mac -macopt key:0123 -macopt salt:0123456789012345678901 -in hi blake2bmac',
    'mac -macopt key:0123 -macopt custom:0123456789012345678901 -in hi blake2bmac',
    'mac -macopt key:0123 -macopt size:80 -in hi blake2bmac',
    'mac -macopt key:0123 -macopt size:0 -in hi blake2smac',
    'mac -macopt key:0123 -macopt size:-3 -in hi blake2smac',
    'mac -macopt key:0123 -macopt size:20 -macopt custom:me -macopt salt:sel -in k83 blake2smac',
    'mac -in hi blake2smac',
    'mac -in hi kmac128',
    'mac -in hi siphash',
    'mac -digest sha256 -macopt key:a -in nofile hmac',
    'mac -digest sha256 -macopt key:a -in hi -out /nope/x hmac',
    'mac -digest sha256 -macopt key:a -macopt key:b -in hi hmac',
    'mac -digest sha256 -macopt key:a -binary -in hi hmac',
    'mac -digest shake128 -macopt key:a -in hi hmac',
    'mac -digest md4 -macopt key:a -in hi hmac',
    'mac -digest sha256 -macopt key:a -in hi hmac foo',
  ])('mac: openssl %s', async (command) => { await oracle.sameAnswer(command, undefined, wording); });

  it.each([
    'kdf',
    'kdf -help',
    'kdf foo',
    'kdf HKDF',
    'kdf -keylen 10 HKDF',
    'kdf -keylen 10 -digest SHA256 HKDF',
    'kdf -keylen 10 -digest SHA256 -kdfopt key:secret -kdfopt salt:salt -kdfopt info:label HKDF',
    'kdf -keylen 80 -digest SHA512 -kdfopt key:secret -kdfopt salt:salt -kdfopt info:a -kdfopt info:b -kdfopt mode:EXPAND_ONLY HKDF',
    'kdf -keylen 32 -digest SHA256 -kdfopt key:secret -kdfopt salt:salt -kdfopt mode:extract_only HKDF',
    'kdf -keylen 10 -digest SHA256 -kdfopt key:secret -kdfopt mode:extract_only HKDF',
    'kdf -keylen 10 -digest SHA256 -kdfopt key:secret -kdfopt mode:foo HKDF',
    'kdf -keylen 10 -digest SHA256 -kdfopt key:secret -kdfopt mode:1 HKDF',
    'kdf -keylen 0 -digest SHA256 -kdfopt key:secret HKDF',
    'kdf -keylen 9000 -digest SHA256 -kdfopt key:secret HKDF',
    'kdf -keylen 32 -digest SHA256 -kdfopt mode:EXTRACT_ONLY -kdfopt prefix:tls13 -kdfopt label:derived TLS13-KDF',
    'kdf -keylen 32 -digest SHA256 -kdfopt mode:EXTRACT_ONLY -kdfopt prefix:tls13 -kdfopt label:derived -kdfopt hexsalt:00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff -kdfopt hexkey:00112233445566778899aabbccddeeff TLS13-KDF',
    'kdf -keylen 16 -digest SHA256 -kdfopt mode:EXPAND_ONLY -kdfopt prefix:tls13 -kdfopt label:key -kdfopt hexkey:00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff -kdfopt data:abc TLS13-KDF',
    'kdf -keylen 16 -digest SHA256 -kdfopt key:abc TLS13-KDF',
    'kdf -keylen 32 -kdfopt digest:SHA256 -kdfopt pass:password -kdfopt salt:saltsaltsaltsalt -kdfopt iter:1000 PBKDF2',
    'kdf -keylen 32 -kdfopt digest:SHA256 -kdfopt pass:password -kdfopt salt:salt -kdfopt iter:2 PBKDF2',
    'kdf -keylen 32 -kdfopt digest:SHA256 -kdfopt pass:password -kdfopt salt:salt -kdfopt iter:2 -kdfopt pkcs5:0 PBKDF2',
    'kdf -keylen 32 -kdfopt salt:salt PBKDF2',
    'kdf -keylen 32 -kdfopt pass:salt PBKDF2',
    'kdf -keylen 16 -kdfopt pass:p -kdfopt salt:salt PBKDF2',
    'kdf -keylen 32 -kdfopt iter:0 -kdfopt pass:salt PBKDF2',
    'kdf -keylen 64 -kdfopt pass:password -kdfopt salt:NaCl -kdfopt n:1024 -kdfopt r:8 -kdfopt p:2 SCRYPT',
    'kdf -keylen 64 -kdfopt pass:password -kdfopt salt:NaCl -kdfopt n:1023 -kdfopt r:8 -kdfopt p:16 id-scrypt',
    'kdf -keylen 64 -kdfopt pass:password -kdfopt salt:NaCl -kdfopt n:1048576 -kdfopt r:8 -kdfopt p:16 -kdfopt maxmem_bytes:100 id-scrypt',
    'kdf -keylen 64 -kdfopt salt:NaCl id-scrypt',
    'kdf -keylen 64 -kdfopt pass:NaCl id-scrypt',
    'kdf -keylen 16 -digest SHA2-256 -kdfopt key:secret -kdfopt seed:seed TLS1-PRF',
    'kdf -keylen 70 -digest SHA256 -kdfopt secret:secret -kdfopt seed:seed TLS1-PRF',
    'kdf -keylen 50 -digest MD5-SHA1 -kdfopt secret:secret -kdfopt seed:se -kdfopt seed:ed TLS1-PRF',
    'kdf -keylen 16 -digest SHA256 -kdfopt secret:secret TLS1-PRF',
    'kdf -keylen 16 -digest SHA256 -kdfopt seed:s TLS1-PRF',
    'kdf -keylen 16 -kdfopt seed:s TLS1-PRF',
    'kdf -keylen 64 -digest SHA224 -kdfopt hexkey:00112233445566778899aabbccddeeff -kdfopt hexinfo:00112233445566778899aabbccddeeff SSKDF',
    'kdf -keylen 60 -mac HMAC -digest SHA256 -kdfopt hexsecret:b74a149a -kdfopt hexinfo:348a37a2 -kdfopt hexsalt:3638271c SSKDF',
    'kdf -keylen 60 -mac HMAC -digest SHA256 -kdfopt hexsecret:b74a149a -kdfopt hexinfo:348a37a2 SSKDF',
    'kdf -keylen 64 -mac KMAC128 -kdfopt maclen:20 -kdfopt hexkey:b74a149a -kdfopt hexinfo:348a37a2 -kdfopt hexsalt:3638271c SSKDF',
    'kdf -keylen 64 -mac KMAC256 -kdfopt hexkey:b74a149a -kdfopt hexinfo:348a37a2 SSKDF',
    'kdf -keylen 64 -mac CMAC -cipher aes-128-cbc -kdfopt hexkey:b74a149a -kdfopt hexinfo:348a37a2 SSKDF',
    'kdf -keylen 64 -mac CMAC -kdfopt hexkey:b74a149a -kdfopt hexinfo:348a37a2 SSKDF',
    'kdf -keylen 64 -mac foo -kdfopt hexkey:b74a149a SSKDF',
    'kdf -keylen 64 SSKDF',
    'kdf -keylen 64 -kdfopt key:a SSKDF',
    'kdf -keylen 64 -digest SHA256 -kdfopt key:abc -kdfopt info:x X963KDF',
    'kdf -keylen 64 -digest SHA256 -mac HMAC -kdfopt key:abc -kdfopt info:x X963KDF',
    'kdf -keylen 60 -digest SHA1 -kdfopt hexkey:00112233445566778899aabbccddeeff -kdfopt hexxcghash:00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff -kdfopt hexsession_id:00112233445566778899aabbccddeeff -kdfopt type:A SSHKDF',
    'kdf -keylen 16 -digest SHA1 -kdfopt key:a -kdfopt xcghash:b -kdfopt session_id:c -kdfopt type:Z SSHKDF',
    'kdf -keylen 16 -digest SHA1 -kdfopt key:a -kdfopt xcghash:b -kdfopt session_id:c SSHKDF',
    'kdf -keylen 16 -digest SHA1 -kdfopt key:a -kdfopt session_id:c SSHKDF',
    'kdf -keylen 16 -digest SHA1 -kdfopt key:a -kdfopt xcghash:c SSHKDF',
    'kdf -keylen 16 -digest SHA1 SSHKDF',
    'kdf -keylen 80 -mac HMAC -digest SHA256 -kdfopt key:abcdef -kdfopt salt:label -kdfopt info:ctx KBKDF',
    'kdf -keylen 80 -mac HMAC -digest SHA256 -kdfopt mode:feedback -kdfopt key:abcdef -kdfopt salt:label -kdfopt info:ctx -kdfopt use-l:0 -kdfopt use-separator:0 KBKDF',
    'kdf -keylen 80 -mac HMAC -digest SHA256 -kdfopt mode:feedback -kdfopt key:abcdef -kdfopt hexseed:00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff KBKDF',
    'kdf -keylen 32 -mac HMAC -digest SHA256 -kdfopt mode:feedback -kdfopt key:abcdef -kdfopt seed:abc KBKDF',
    'kdf -keylen 32 -mac CMAC -cipher AES-128-CBC -kdfopt key:0123456789abcdef -kdfopt salt:label -kdfopt info:ctx KBKDF',
    'kdf -keylen 32 -mac KMAC128 -kdfopt key:0123456789abcdef KBKDF',
    'kdf -keylen 32 -mac HMAC -digest SHA256 KBKDF',
    'kdf -keylen 32 -digest SHA256 KBKDF',
    'kdf -keylen 32 -kdfopt key:a KBKDF',
    'kdf -keylen 32 -mac HMAC -digest SHA256 -kdfopt mode:zz -kdfopt key:a KBKDF',
    'kdf -keylen 24 -digest SHA256 -kdfopt pass:abc -kdfopt salt:01234567 -kdfopt iter:2 -kdfopt id:1 PKCS12KDF',
    'kdf -keylen 24 -digest SHA256 -kdfopt pass:abc PKCS12KDF',
    'kdf -keylen 24 -digest SHA256 -kdfopt salt:abc PKCS12KDF',
    'kdf -keylen 16 -cipher AES-128-CBC -kdfopt key:0123456789abcdef -kdfopt constant:abcdefgh KRB5KDF',
    'kdf -keylen 32 -cipher AES-256-CBC -kdfopt hexkey:00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff -kdfopt constant:abc KRB5KDF',
    'kdf -keylen 24 -cipher DES3 -kdfopt key:0123456789abcdef01234567 -kdfopt constant:abcdefgh KRB5KDF',
    'kdf -keylen 21 -cipher DES3 -kdfopt key:0123456789abcdef01234567 -kdfopt constant:abcdefgh KRB5KDF',
    'kdf -keylen 20 -cipher DES3 -kdfopt key:0123456789abcdef01234567 -kdfopt constant:abcdefgh KRB5KDF',
    'kdf -keylen 16 -cipher AES-128-CBC -kdfopt key:0123456789abcdef KRB5KDF',
    'kdf -keylen 16 KRB5KDF',
    'kdf -keylen 24 -digest SHA1 -kdfopt key:0123456789abcdef -kdfopt cekalg:DES3-WRAP X942KDF',
    'kdf -keylen 24 -digest SHA256 -kdfopt key:0123456789abcdef -kdfopt cekalg:AES-256-WRAP -kdfopt ukm:abc -kdfopt partyv-info:d -kdfopt supp-privinfo:zz X942KDF',
    'kdf -keylen 24 -digest SHA1 -kdfopt key:0123456789abcdef -kdfopt cekalg:foo X942KDF',
    'kdf -keylen 24 -digest SHA1 -kdfopt cekalg:AES-128-WRAP X942KDF',
    'kdf -keylen 24 -digest SHA1 -kdfopt key:a X942KDF',
    'kdf -keylen 24 -digest foo -kdfopt key:0123456789abcdef HKDF',
    'kdf -keylen 10 -digest SHA256 -kdfopt key:secret -binary HKDF',
    'kdf -keylen abc -digest SHA256 -kdfopt key:secret HKDF',
  ])('kdf: openssl %s', async (command) => { await oracle.sameAnswer(command, undefined, wording); });

  it.each([
    'pkeyparam -help',
    'pkeyparam -in ec.par',
    'pkeyparam -in ec.par -text -noout',
    'pkeyparam -in dh.par -text',
    'pkeyparam -in dh.par -check -noout',
    'pkeyparam -in ec.par -check',
    'pkeyparam -in pl',
    'pkeyparam -in nofile',
    'pkeyparam foo',
    'ecparam -in ec.par',
    'ecparam -in ec.par -text -noout -check',
    'ecparam -inform DER -in ec.der -text',
    'ecparam -in pl',
    'ecparam -in nofile',
    'ecparam -in dh.par',
    'ecparam',
    'ecparam -in ec.par -check_named',
    'dhparam -help',
    'dhparam foo',
    'dhparam 0',
    'dhparam 100',
    'dhparam 511',
    'dhparam 20000',
    'dhparam -dsaparam -2 512',
    'dhparam -in nofile',
    'dhparam -in pl',
    'dhparam -in ec.par',
    'dhparam 512 511',
    'dhparam -5 512 -check',
    'dhparam -in dh.par',
    'dhparam -in dh.par -text -noout',
    'dhparam -in dh.par -check',
    'dhparam -in dh.der -inform DER -text',
    'dhparam -in dh.par -outform DER',
  ])('parameters: openssl %s', async (command) => { await oracle.sameAnswer(command, undefined, wording); });

  it.each([
    'engine',
    'engine -help',
    'engine -t',
    'engine -v dynamic',
    'engine -vv dynamic',
    'engine -vvv dynamic',
    'engine -vvvv dynamic',
    'engine -c dynamic',
    'engine -c -t loader_attic',
    'engine -t -post foo loader_attic',
    'engine foo',
    'engine -tt foo',
    'engine padlock',
    'engine -t padlock loader_attic',
    'engine loader_attic -vvvv',
    'engine -pre SO_PATH:foo dynamic',
    'engine -pre foo dynamic',
    'engine -post foo:3 dynamic',
    'engine dynamic -t -x',
  ])('engine: openssl %s', async (command) => { await oracle.sameAnswer(command, undefined, wording); });

  it.each([
    'ciphers -help',
    'ciphers -convert TLS_AES_128_GCM_SHA256',
    'ciphers -convert TLS_RSA_WITH_AES_128_CBC_SHA',
    'ciphers -convert foo',
    'ciphers ALL foo',
    'ciphers foo',
    'ciphers -s -tls1_3',
    'ciphers -s -tls1_3 -tls1_2 AES128-SHA',
    'ciphers -v AES128-SHA',
    'ciphers -V AES128-SHA',
    'ciphers -stdname AES128-SHA',
    'ciphers -v -s -tls1_2 AES128-SHA',
    'ciphers -s AES128-SHA',
    'ciphers -ciphersuites foo',
    'ciphers -ciphersuites \'\' AES128-SHA',
    'ciphers -ssl3',
  ])('ciphers: openssl %s', async (command) => { await oracle.sameAnswer(command, undefined, wording); });

  it.each([
    'help -help',
    'help -zz',
    'help a b',
    'help prime',
    'help foo',
    'help aes-128-cbc',
    'foo',
    '-v',
    'no-rsa',
    'no-foo',
    'no-sha256',
  ])('help: openssl %s', async (command) => { await oracle.sameAnswer(command, undefined, wording); });

  it.each([
    'list -help',
    'list',
    'list -commands',
    'list -1 -commands',
    'list -digest-algorithms',
    'list -kdf-algorithms',
    'list -random-instances',
    'list -random-generators',
    'list -mac-algorithms',
    'list -cipher-commands',
    'list -cipher-algorithms',
    'list -encoders',
    'list -decoders',
    'list -key-managers',
    'list -key-exchange-algorithms',
    'list -kem-algorithms',
    'list -signature-algorithms',
    'list -asymcipher-algorithms',
    'list -public-key-algorithms',
    'list -public-key-methods',
    'list -store-loaders',
    'list -providers',
    'list -engines',
    'list -disabled',
    'list -objects',
    'list -select HMAC -mac-algorithms',
    'list -select foo -kdf-algorithms',
    'list -select aes-128-cbc -cipher-algorithms',
    'list -provider legacy -kdf-algorithms',
    'list -provider legacy -cipher-algorithms',
    'list -provider legacy -providers',
    'list -provider legacy -provider default -providers',
    'list -provider base -encoders',
    'list -options prime',
    'list -options foo',
    'list -options x509',
    'list -digest-algorithms zz',
  ])('list: openssl %s', async (command) => { await oracle.sameAnswer(command, undefined, wording); });

  it.each([
    'spkac -help',
    'spkac -in sp.txt',
    'spkac -in sp2.txt -verify -noout',
    'spkac -in sp3.txt -verify',
    'spkac -in sp.txt -verify -noout -pubkey',
    'spkac -in pl',
    'spkac -in nofile',
    'spkac -in sp.txt -spkac foo',
    'spkac -in sp.txt -spksect foo',
    'spkac -in spj.txt',
    'spkac -key nofile',
    'spkac -key pl',
    'spkac -key b.key',
    'spkac -key b.key -digest sha512 -challenge x',
    'spkac -key b.key -digest foo',
    'spkac -key ec.key',
    'spkac -passin foo:x -key b.key',
    'spkac foo',
  ])('spkac: openssl %s', async (command) => { await oracle.sameAnswer(command, undefined, wording); });

  it.each([
    'sess_id -help',
    'sess_id -in s12',
    'sess_id -in s13',
    'sess_id -in s12 -text -noout',
    'sess_id -in s13 -text -cert -noout',
    'sess_id -in s12 -cert',
    'sess_id -in s12 -outform NSS',
    'sess_id -in s13 -outform DER',
    'sess_id -in s12 -outform DER -cert',
    'sess_id -in s12 -outform NSS -cert',
    'sess_id -in s12 -outform foo',
    'sess_id -in s12 -outform TEXT',
    'sess_id -in pl',
    'sess_id -in nofile',
    'sess_id -in s12 -context abc -text',
    'sess_id -in s12 -context 012345678901234567890123456789012',
    'sess_id foo',
  ])('sess_id: openssl %s', async (command) => { await oracle.sameAnswer(command, undefined, wording); });

  it.each([
    ['base64 -d', ''], ['base64 -d', 'aGVsbG8='], ['base64 -d', 'aGVsbG8=\n'], ['base64 -d', 'hello world!\n'], ['base64 -d', '***\naGVsbG8=\n'],
    ['base64 -d', 'a b c\n'], ['base64 -d', 'aGVs\nbG8=\n'], ['base64 -d', 'aGVs\nbG8=\naGVs\n'], ['base64 -d', 'aGVs\n*bG8=\n'], ['base64 -d', 'aGVsb\n'],
    ['base64 -d', 'aGVs\nbG8'], ['base64 -d', 'aGVsbG8\n'], ['base64 -d', 'aGVs bG8=\n'], ['base64 -d', 'aGVs\n-----END\n'], ['base64 -d', 'aGVsaGVs\n\naGVs\n'],
    ['base64 -d', '=aaa\n'], ['base64 -d', `${'aGVs'.repeat(25)}\n`], ['base64 -d', `${'aGVs'.repeat(300)}\n`], ['base64 -d', 'aGVs'.repeat(300)],
    ['base64 -d', '-----BEGIN X-----\naGVs\nbG8=\n-----END X-----\n'], ['base64 -d', 'aG\nVs\n'], ['base64 -d -A', 'aGVsbG8='], ['base64 -d -A', 'aGVsbG8=\n'],
    ['base64 -d -A', 'aGVsb\n'], ['base64 -d -A', 'aGVs\nbG8=\n'], ['base64 -d -A', '=aaa\n'], ['base64 -d -A', 'aGVs'.repeat(300)], ['base64', ''], ['base64 -A', 'hello'],
    ['passwd', 'x\ny\n'], ['passwd', 'x'], ['passwd -stdin -salt ab', 'x\ny'], ['passwd -salt ab', 'x\n'], ['passwd -salt ab -noverify', 'x\n'],
    ['enc -aes-128-cbc -pbkdf2 -nosalt', 'x\nx\ndata\n'], ['enc -aes-128-cbc -pbkdf2 -nosalt -in pl', 'x\ny\n'], ['enc -aes-128-cbc -pbkdf2 -nosalt -in pl', '\n\n'],
    ['enc -d -aes-128-cbc -pbkdf2 -nosalt -in pl', 'x'], ['enc -des3 -pbkdf2 -nosalt -a -in pl', 'x\nx\n'], ['mac -digest sha256 -macopt key:a hmac', 'text\n'],
    ['dhparam -noout -text', ''], ['pkeyparam', ''], ['ecparam', ''],
  ])('%s reads its standard input %j', async (command, input) => { await oracle.sameAnswer(command, input, wording); });
});

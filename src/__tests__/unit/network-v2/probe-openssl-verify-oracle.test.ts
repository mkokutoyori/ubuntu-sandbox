/**
 * `openssl verify` (chaîne, usages, noms, révocation, listes delta, politiques, contraintes de noms, niveaux
 * de sécurité, Suite B) face à l'outil réel ; le vérificateur est un portage de x509_vfy.c.
 * Chaque cas tape la même commande dans le simulateur et dans l'openssl réel de la machine (3.0.13), sur les
 * mêmes fichiers, et compare sortie, erreurs et code de retour. Le simulateur annonce 3.0.2 : là où un texte
 * a changé entre les deux versions, celui du source openssl-3.0.2 est gardé et `wording` ou la sonde le dit.
 *
 * MESURÉ : avant correctif (d47860df0), 307 des 408 cas tombent. Les 101 qui passent des deux côtés sont des TÉMOINS :
 * 27 chaînes simples (`-CAfile racine.pem directe.pem`, `-untrusted inter.pem feuille.pem`…), 24 usages,
 * 17 révocations, 12 niveaux, 11 noms, 5 listes delta, 4 contraintes de noms, 1 politique.
 */
import { beforeAll, describe, it } from 'vitest';
import { OpenSslOracle } from './_opensslOracle';

/**
 * Oracle: `openssl verify` and `crl -gendelta` compared with a transcript captured from a real OpenSSL, on a PKI made by that same openssl
 * (chains, names, usages, name constraints, revocation lists and their scope, delta lists, policies, security levels, Suite B, strict mode).
 * Source ported: crypto/x509/x509_vfy.c, v3_purp.c, v3_ncons.c, x509_trust.c, pcy_*.c and apps/verify.c of tag openssl-3.0.2; the one text that
 * differs from the captured 3.0.13 ("unsuitable"/"unsupported certificate purpose") keeps the wording of 3.0.2.
 *
 * Discriminated on d47860df0: 307 of 408 cases fall. The 101 that pass either way are witnesses of three kinds: chains accepted or refused for
 * a reason the former verifier already knew (missing issuer, self-signed, hostname, address, security level), purposes decided by the extended
 * usage of the leaf alone, and lists that name or do not name a serial. Before the port, a name outside its constraints, an unknown critical
 * extension or a list of another scope was answered "OK".
 */
const oracle = new OpenSslOracle();

const PROFILES: Readonly<Record<string, readonly string[]>> = {
  ac: ['basicConstraints=critical,CA:TRUE', 'keyUsage=critical,keyCertSign,cRLSign', 'subjectKeyIdentifier=hash', 'authorityKeyIdentifier=keyid'],
  acsans: ['basicConstraints=CA:TRUE'], acchemin: ['basicConstraints=critical,CA:TRUE,pathlen:0', 'subjectKeyIdentifier=hash', 'authorityKeyIdentifier=keyid'],
  pasac: ['basicConstraints=CA:FALSE'], acsanssigne: ['basicConstraints=CA:TRUE', 'keyUsage=cRLSign'],
  accontrainte: ['basicConstraints=critical,CA:TRUE', 'nameConstraints=critical,permitted;DNS:.banque.cm,permitted;DNS:banque.cm,permitted;email:banque.cm,permitted;IP:10.0.0.0/255.0.0.0,permitted;URI:.banque.cm,excluded;DNS:.secret.banque.cm'],
  acdossier: ['basicConstraints=critical,CA:TRUE', 'nameConstraints=permitted;dirName:dossier'],
  site: ['basicConstraints=CA:FALSE', 'subjectAltName=DNS:www.banque.cm,DNS:*.appli.banque.cm,DNS:f*.partiel.banque.cm,IP:10.1.2.3,email:a@banque.cm', 'authorityKeyIdentifier=keyid', 'subjectKeyIdentifier=hash'],
  dehors: ['subjectAltName=DNS:www.voleur.cm'], secret: ['subjectAltName=DNS:x.secret.banque.cm'], courriel: ['subjectAltName=email:x@voleur.cm'],
  adresse: ['subjectAltName=IP:192.0.2.1'], lien: ['subjectAltName=URI:http://www.voleur.cm/'], lienbon: ['subjectAltName=URI:http://www.banque.cm:80/'], lienfaux: ['subjectAltName=URI:mailto'],
  critique: ['1.2.3.4=critical,DER:0500'], client: ['extendedKeyUsage=clientAuth'], serveur: ['extendedKeyUsage=serverAuth', 'keyUsage=digitalSignature'],
  signature: ['keyUsage=keyCertSign'], horodatage: ['extendedKeyUsage=critical,timeStamping'], courrier: ['extendedKeyUsage=emailProtection'], tout: ['extendedKeyUsage=anyExtendedKeyUsage'],
  netscape: ['nsCertType=client,email'], aki: ['authorityKeyIdentifier=keyid,issuer:always'], fauxaki: ['2.5.29.35=DER:30:06:80:04:01:02:03:04'],
  politiqueac: ['basicConstraints=critical,CA:TRUE', 'certificatePolicies=1.2.3.4,1.2.3.5', 'policyConstraints=critical,requireExplicitPolicy:0'],
  politiquetoute: ['basicConstraints=critical,CA:TRUE', 'certificatePolicies=2.5.29.32.0', 'inhibitAnyPolicy=0'],
  politiquecarte: ['basicConstraints=critical,CA:TRUE', 'certificatePolicies=1.2.3.4', 'policyMappings=1.2.3.4:1.2.3.9'],
  politique4: ['certificatePolicies=critical,1.2.3.4,@pol'], politique9: ['certificatePolicies=1.2.3.9'], politique7: ['certificatePolicies=1.2.3.7'],
  politiquevide: ['certificatePolicies=DER:3000'],
  mandataire: ['proxyCertInfo=critical,language:id-ppl-anyLanguage,pathlen:0'], delta: ['freshestCRL=URI:http://127.0.0.1/d.crl'],
  point: ['crlDistributionPoints=URI:http://crl/1.crl'],
};

interface Issued { readonly name: string; readonly subject: string; readonly issuer?: string; readonly profile?: string; readonly key?: string; readonly digest?: string }

const CERTIFICATES: readonly Issued[] = [
  { name: 'racine', subject: '/O=Banque/CN=Racine', profile: 'ac', key: 'k0.pem' },
  { name: 'inter', subject: '/O=Banque/CN=Inter', issuer: 'racine:k0', profile: 'ac', key: 'k1.pem' },
  { name: 'feuille', subject: '/O=Banque/CN=www.banque.cm/emailAddress=chef@banque.cm', issuer: 'inter:k1', profile: 'site' },
  { name: 'directe', subject: '/CN=direct', issuer: 'racine:k0' },
  { name: 'seule', subject: '/CN=seule', key: 'k2.pem' },
  { name: 'sansac', subject: '/CN=Sans CA', issuer: 'racine:k0', profile: 'pasac', key: 'k1.pem' }, { name: 'fsansac', subject: '/CN=f', issuer: 'sansac:k1' },
  { name: 'nue', subject: '/CN=Nue', issuer: 'racine:k0', key: 'k1.pem' }, { name: 'fnue', subject: '/CN=f', issuer: 'nue:k1' },
  { name: 'nosign', subject: '/CN=Nosign', issuer: 'racine:k0', profile: 'acsanssigne', key: 'k1.pem' }, { name: 'fnosign', subject: '/CN=f', issuer: 'nosign:k1' },
  { name: 'zero', subject: '/CN=Zero', issuer: 'racine:k0', profile: 'acchemin', key: 'k1.pem' }, { name: 'sous', subject: '/CN=Sous', issuer: 'zero:k1', profile: 'ac', key: 'k3.pem' },
  { name: 'fsous', subject: '/CN=f', issuer: 'sous:k3' },
  { name: 'acnc', subject: '/CN=Contrainte', issuer: 'racine:k0', profile: 'accontrainte', key: 'k1.pem' },
  ...['site', 'dehors', 'secret', 'courriel', 'adresse', 'lien', 'lienbon', 'lienfaux'].map((profile) => ({ name: `nc-${profile}`, subject: '/O=X', issuer: 'acnc:k1', profile })),
  { name: 'nc-cn', subject: '/CN=www.voleur.cm', issuer: 'acnc:k1' }, { name: 'nc-cnlibre', subject: '/CN=Pas un nom', issuer: 'acnc:k1' },
  { name: 'nc-mel', subject: '/CN=a/emailAddress=x@voleur.cm', issuer: 'acnc:k1' },
  { name: 'acdn', subject: '/CN=Dossier', issuer: 'racine:k0', profile: 'acdossier', key: 'k1.pem' }, { name: 'dn-bon', subject: '/C=CM/O=banque  du nord/CN=x', issuer: 'acdn:k1' },
  { name: 'dn-faux', subject: '/C=CM/O=Autre/CN=x', issuer: 'acdn:k1' },
  ...['critique', 'client', 'serveur', 'signature', 'horodatage', 'courrier', 'tout', 'netscape', 'aki', 'fauxaki', 'mandataire', 'delta', 'point']
    .map((profile) => ({ name: profile, subject: `/CN=${profile}`, issuer: 'racine:k0', profile })),
  { name: 'pac', subject: '/CN=PAC', issuer: 'racine:k0', profile: 'politiqueac', key: 'k1.pem' }, { name: 'ptoute', subject: '/CN=PTOUTE', issuer: 'racine:k0', profile: 'politiquetoute', key: 'k1.pem' },
  { name: 'pcarte', subject: '/CN=PCARTE', issuer: 'racine:k0', profile: 'politiquecarte', key: 'k1.pem' },
  ...['pac', 'ptoute', 'pcarte'].flatMap((issuer) => ['politique4', 'politique9', 'politique7', 'pasac', 'politiquevide'].map((profile) => ({ name: `${issuer}-${profile}`, subject: `/CN=${profile}`, issuer: `${issuer}:k1`, profile }))),
  { name: 'faible', subject: '/CN=faible', issuer: 'racine:k0', digest: 'sha1' }, { name: 'petite', subject: '/CN=petite', issuer: 'racine:k0', key: 'k512.pem' },
  { name: 'b256', subject: '/CN=B256', profile: 'ac', key: 'p256.pem' }, { name: 'b384', subject: '/CN=B384', profile: 'ac', key: 'p384.pem', digest: 'sha384' },
  { name: 'bf256', subject: '/CN=f', issuer: 'b256:p256', profile: 'pasac', key: 'p256.pem' }, { name: 'bf384', subject: '/CN=f', issuer: 'b384:p384', profile: 'pasac', key: 'p384.pem', digest: 'sha384' },
  { name: 'bm384', subject: '/CN=f', issuer: 'b256:p256', profile: 'pasac', key: 'p384.pem' }, { name: 'bx384', subject: '/CN=f', issuer: 'b384:p384', profile: 'pasac', key: 'p256.pem', digest: 'sha384' },
  { name: 'bd384', subject: '/CN=f', issuer: 'b384:p384', profile: 'pasac', key: 'p384.pem', digest: 'sha256' }, { name: 'bv1', subject: '/CN=f', issuer: 'b256:p256', key: 'p256.pem' },
];

const issuance = ({ name, subject, issuer, profile, key = 'kf.pem', digest = 'sha256' }: Issued): string[] => {
  const extensions = profile === undefined ? '' : ` -extfile ext.cnf -extensions ${profile}`;
  if (issuer === undefined) return [`req -new -key ${key} -subj '${subject}' -out r.csr`, `x509 -req -in r.csr -key ${key} -${digest} -days 60${extensions} -out ${name}.pem`];
  const [authority, authorityKey] = issuer.split(':');
  return [`req -new -key ${key} -subj '${subject}' -out r.csr`,
    `x509 -req -in r.csr -CA ${authority}.pem -CAkey ${authorityKey}.pem -set_serial 0x${(CERTIFICATES.findIndex((issued) => issued.name === name) + 16).toString(16)} -${digest} -days 60${extensions} -out ${name}.pem`];
};

const listConfiguration = (authority: string, key: string, extensions: readonly string[]): string => [
  '[ca]', 'default_ca=d', '[d]', `database=idx-${authority}`, `certificate=${authority}.pem`, `private_key=${key}.pem`, 'default_md=sha256', 'default_crl_days=20',
  'crlnumber=num', 'crl_extensions=e', '[e]', ...extensions, '[idp]', 'fullname=URI:http://crl/1.crl', '[idpac]', 'onlyCA=TRUE', '[idpautre]', 'fullname=URI:http://crl/2.crl',
  '[idpraisons]', 'onlysomereasons=keyCompromise', '[idpindirecte]', 'indirectCRL=TRUE', '',
].join('\n');

const LISTS: Readonly<Record<string, readonly [string, string, readonly string[]]>> = {
  'l-racine': ['racine', 'k0', ['authorityKeyIdentifier=keyid']], 'l-inter': ['inter', 'k1', ['authorityKeyIdentifier=keyid']],
  'l-idp': ['racine', 'k0', ['issuingDistributionPoint=critical,@idp']], 'l-idpac': ['racine', 'k0', ['issuingDistributionPoint=critical,@idpac']],
  'l-idpautre': ['racine', 'k0', ['issuingDistributionPoint=critical,@idpautre']], 'l-raisons': ['racine', 'k0', ['issuingDistributionPoint=critical,@idpraisons']],
  'l-indirecte': ['racine', 'k0', ['issuingDistributionPoint=critical,@idpindirecte']], 'l-critique': ['racine', 'k0', ['1.2.3.4=critical,DER:0500']],
  'l-fausse': ['racine', 'k3', []], 'l-nosign': ['zero', 'k1', []],
};

beforeAll(() => {
  oracle.write('ext.cnf', `${Object.entries(PROFILES).map(([name, lines]) => `[${name}]\n${lines.join('\n')}\n`).join('')}[dossier]\nC=CM\nO=Banque du Nord\n[pol]\npolicyIdentifier=1.2.3.6\nCPS.1=http://cps/\nuserNotice.1=@note\n[note]\nexplicitText=Avis\n`);
  oracle.prepare([
    ...['k0', 'k1', 'k2', 'k3', 'kf'].map((name) => `genrsa -out ${name}.pem 1024`), 'genrsa -out k512.pem 512',
    'ecparam -name prime256v1 -genkey -noout -out p256.pem', 'ecparam -name secp384r1 -genkey -noout -out p384.pem', ...CERTIFICATES.flatMap(issuance),
    'x509 -in racine.pem -addtrust serverAuth -out rserveur.pem', 'x509 -in racine.pem -addreject serverAuth -out rrejet.pem', 'x509 -in racine.pem -addtrust anyExtendedKeyUsage -out rtout.pem',
    'x509 -in feuille.pem -addtrust serverAuth -out ftrust.pem',
  ]);
  oracle.write('chaine.pem', oracle.text('inter.pem') + oracle.text('racine.pem'));
  for (const name of ['racine', 'inter', 'zero']) oracle.write(`idx-${name}`, '');
  oracle.write('num', '05\n');
  const directe = (CERTIFICATES.findIndex(({ name }) => name === 'directe') + 16).toString(16).toUpperCase();
  oracle.write('idx-racine', `R\t301231000000Z\t260101000000Z,keyCompromise\t${directe}\tunknown\t/CN=direct\n`);
  for (const [name, [authority, key, extensions]] of Object.entries(LISTS)) {
    oracle.write(`${name}.cnf`, listConfiguration(authority, key, extensions));
    if (name === 'l-fausse') oracle.write('l-fausse.cnf', listConfiguration(authority, 'k0', extensions));
  }
  oracle.prepare(Object.keys(LISTS).map((name) => `ca -config ${name}.cnf -gencrl -out ${name}.crl`));
  for (const [name, number, extensions] of [['d-1', '05', []], ['d-2', '06', []], ['d-idp', '07', ['issuingDistributionPoint=critical,@idp']], ['d-akid', '08', ['authorityKeyIdentifier=keyid']]] as const) {
    oracle.write('num', `${number}\n`);
    if (name !== 'd-1') oracle.write('idx-racine', oracle.text('idx-racine') + `R\t301231000000Z\t260201000000Z,superseded\t2${number}0\tunknown\t/CN=delta\n`);
    oracle.write(`${name}.cnf`, listConfiguration('racine', 'k0', extensions));
    oracle.prepare([`ca -config ${name}.cnf -gencrl -out ${name}.crl`]);
  }
  const deltaSerial = (CERTIFICATES.findIndex(({ name }) => name === 'delta') + 16).toString(16).toUpperCase();
  oracle.write('idx-racine', oracle.text('idx-racine') + `R\t301231000000Z\t260301000000Z,keyCompromise\t${deltaSerial}\tunknown\t/CN=delta\n`);
  oracle.write('num', '09\n');
  oracle.prepare(['ca -config d-1.cnf -gencrl -out d-3.crl', 'crl -in d-1.crl -gendelta d-3.crl -key k0.pem -sha256 -out d-delta.crl']);
  oracle.write('l-inter-tout.crl', oracle.text('l-inter.crl') + oracle.text('l-racine.crl'));
  oracle.write('l-abimee.crl', oracle.text('l-racine.crl').replace(/(\n[^\n]{63})[^\n](\n-----END)/, '$1A$2').replace(/.{4}(=*\n-----END)/, 'AAAA$1'));
  oracle.write('melange.pem', oracle.text('racine.pem') + oracle.text('l-racine.crl'));
  oracle.write('faux.pem', oracle.text('directe.pem').replace(/.{8}(=*\n-----END)/, 'AAAAAAAA$1'));
  oracle.publish();
}, 120_000);

const WORDING = (text: string): string => text.replace('unsuitable certificate purpose', 'unsupported certificate purpose');

const NOW = Math.floor(Date.now() / 1000);
const DAY = 86_400;
const V = 'verify -CAfile racine.pem';
const purposes = ['sslclient', 'sslserver', 'nssslserver', 'smimesign', 'smimeencrypt', 'crlsign', 'any', 'ocsphelper', 'timestampsign'];

const SAME: Readonly<Record<string, readonly string[]>> = {
  'la chaine': [
    `${V} directe.pem`, `${V} feuille.pem`, `${V} -untrusted inter.pem feuille.pem`, `${V} -untrusted inter.pem -show_chain feuille.pem`, 'verify -CAfile chaine.pem -show_chain feuille.pem directe.pem',
    'verify -CAfile inter.pem feuille.pem', 'verify -CAfile inter.pem -partial_chain -show_chain feuille.pem', 'verify -trusted inter.pem -partial_chain feuille.pem',
    'verify -trusted inter.pem -untrusted racine.pem feuille.pem', 'verify -trusted racine.pem -untrusted inter.pem -show_chain feuille.pem', 'verify -CAfile feuille.pem -partial_chain -show_chain feuille.pem',
    'verify seule.pem', 'verify -CAfile seule.pem -show_chain seule.pem', 'verify -untrusted racine.pem directe.pem', `${V} absent.pem`, `${V} directe.pem absent.pem feuille.pem`, `${V} faux.pem`,
    `${V} -untrusted sansac.pem fsansac.pem`, `${V} -untrusted nue.pem fnue.pem`, `${V} -untrusted nosign.pem fnosign.pem`, `${V} -untrusted zero.pem -untrusted sous.pem fsous.pem`,
    `${V} aki.pem`, `${V} -untrusted inter.pem -verify_depth 0 feuille.pem`, `${V} -untrusted inter.pem -verify_depth 1 feuille.pem`, `${V} -untrusted inter.pem -verify_depth -1 feuille.pem`,
    `${V} critique.pem`, `${V} -ignore_critical critique.pem`, `${V} -attime ${NOW + 90 * DAY} directe.pem`, `${V} -attime ${NOW - 90 * DAY} directe.pem`, `${V} -no_check_time directe.pem`,
    `${V} -attime ${NOW + 90 * DAY} -no_check_time directe.pem`, `${V} -check_ss_sig directe.pem`, `${V} -no_alt_chains -trusted_first -issuer_checks directe.pem`,
    `${V} -trusted racine.pem directe.pem`, 'verify -CAfile absent.pem directe.pem', 'verify -CAfile kf.pem directe.pem', `${V} -nameopt RFC2253 -show_chain directe.pem`, `${V} -nameopt multiline mandataire.pem`, `${V} -nameopt zz directe.pem`,
    'verify -CAstore racine.pem directe.pem', `${V} mandataire.pem`, `${V} -allow_proxy_certs mandataire.pem`, `${V} -vfyopt distid:a directe.pem`, `${V} -vfyopt zz:a directe.pem`, `${V} kf.pem`,
  ],
  'le nom, le courriel, l adresse': [
    ...['www.banque.cm', 'WWW.Banque.CM', 'x.appli.banque.cm', 'x.y.appli.banque.cm', 'fa.partiel.banque.cm', 'ga.partiel.banque.cm', '.banque.cm', '.cm', '10.1.2.3', 'banque.cm']
      .map((name) => `${V} -untrusted inter.pem -verify_hostname ${name} feuille.pem`),
    `${V} -verify_hostname direct directe.pem`, `${V} -verify_hostname autre directe.pem`, `${V} -untrusted inter.pem -verify_hostname zz -verify_ip 10.9.9.9 -verify_email q@q feuille.pem`,
    ...['a@banque.cm', 'a@BANQUE.cm', 'A@banque.cm', 'chef@banque.cm'].map((mail) => `${V} -untrusted inter.pem -verify_email ${mail} feuille.pem`),
    ...['10.1.2.3', '10.1.2.4', '::1', 'zz'].map((address) => `${V} -untrusted inter.pem -verify_ip ${address} feuille.pem`),
  ],
  'les usages': [
    ...purposes.flatMap((purpose) => ['client', 'serveur', 'signature', 'horodatage', 'courrier', 'tout', 'netscape', 'directe'].map((name) => `${V} -purpose ${purpose} ${name}.pem`)),
    ...['rserveur', 'rrejet', 'rtout'].flatMap((anchor) => ['', '-purpose sslserver', '-purpose sslclient', '-partial_chain'].map((option) => `verify -CAfile ${anchor}.pem ${option} directe.pem`)),
    'verify -CAfile ftrust.pem -partial_chain -purpose sslserver feuille.pem', `${V} -purpose zz directe.pem`, `${V} -verify_name zz directe.pem`,
    ...['default', 'pkcs7', 'smime_sign', 'ssl_client', 'ssl_server'].map((name) => `${V} -verify_name ${name} client.pem`), `${V} -untrusted sansac.pem -purpose sslserver fsansac.pem`,
  ],
  'les contraintes de noms': [
    ...['site', 'dehors', 'secret', 'courriel', 'adresse', 'lien', 'lienbon', 'lienfaux', 'cn', 'cnlibre', 'mel'].map((name) => `${V} -untrusted acnc.pem nc-${name}.pem`),
    `${V} -untrusted acdn.pem dn-bon.pem`, `${V} -untrusted acdn.pem dn-faux.pem`,
  ],
  'la revocation': [
    `${V} -crl_check directe.pem`, `${V} -crl_check -CRLfile l-racine.crl directe.pem`, `${V} -crl_check -CRLfile l-racine.crl serveur.pem`, `${V} -crl_check -CRLfile l-inter.crl serveur.pem`,
    'verify -CAfile melange.pem -crl_check serveur.pem', 'verify -CAfile melange.pem -crl_check directe.pem', `${V} -untrusted inter.pem -crl_check -CRLfile l-inter.crl feuille.pem`,
    `${V} -untrusted inter.pem -crl_check_all -CRLfile l-inter.crl feuille.pem`, `${V} -untrusted inter.pem -crl_check_all -CRLfile l-inter.crl -CRLfile l-racine.crl feuille.pem`,
    `${V} -untrusted inter.pem -crl_check_all -CRLfile l-inter-tout.crl feuille.pem`, `${V} -crl_check -CRLfile l-racine.crl -attime ${NOW + 30 * DAY} serveur.pem`,
    `${V} -crl_check -CRLfile l-racine.crl -attime ${NOW - 30 * DAY} serveur.pem`, `${V} -crl_check -CRLfile l-racine.crl -no_check_time serveur.pem`,
    ...['l-idp', 'l-idpac', 'l-idpautre', 'l-raisons', 'l-indirecte', 'l-critique', 'l-abimee'].flatMap((list) => ['directe', 'serveur', 'point']
      .flatMap((name) => ['', '-extended_crl', '-ignore_critical'].map((option) => `${V} -crl_check ${option} -CRLfile ${list}.crl ${name}.pem`))),
    `${V} -crl_check -CRLfile absent directe.pem`, `${V} -crl_check -CRLfile racine.pem directe.pem`, `${V} -crl_check -CRLfile l-racine.crl -use_deltas delta.pem`,
  ],
  'la liste delta': [
    ...['', '-use_deltas'].flatMap((option) => [`${V} -crl_check ${option} -CRLfile d-1.crl delta.pem`, `${V} -crl_check ${option} -CRLfile d-1.crl -CRLfile d-delta.crl delta.pem`,
      `${V} -crl_check ${option} -CRLfile d-delta.crl delta.pem`, `${V} -crl_check ${option} -CRLfile d-1.crl -CRLfile d-delta.crl serveur.pem`, `${V} -crl_check ${option} -CRLfile d-2.crl -CRLfile d-delta.crl delta.pem`]),
    ...['', '-sha256', '-sha512'].map((digest) => `crl -in d-1.crl -gendelta d-2.crl -key k0.pem ${digest}`), 'crl -in d-1.crl -gendelta d-2.crl -key k0.pem -noout -text', 'crl -in d-2.crl -gendelta d-1.crl -key k0.pem',
    'crl -in d-1.crl -gendelta d-1.crl -key k0.pem', 'crl -in d-1.crl -gendelta d-idp.crl -key k0.pem', 'crl -in d-1.crl -gendelta d-akid.crl -key k0.pem', 'crl -in d-1.crl -gendelta d-delta.crl -key k0.pem',
    'crl -in d-1.crl -gendelta l-inter.crl -key k0.pem', 'crl -in d-1.crl -gendelta d-2.crl -key k1.pem', 'crl -in d-1.crl -gendelta d-2.crl', 'crl -in d-1.crl -gendelta absent -key k0.pem', 'crl -in d-1.crl -gendelta d-2.crl -key absent',
    'crl -in d-1.crl -badsig', 'crl -in d-1.crl -badsig -noout -verify -CAfile racine.pem',
  ],
  'les politiques': [
    ...['pac', 'ptoute', 'pcarte'].flatMap((issuer) => ['politique4', 'politique9', 'politique7', 'pasac', 'politiquevide']
      .flatMap((name) => ['-policy_check', '-policy_check -policy_print', '-explicit_policy -policy 1.2.3.4 -policy_print', '-policy 1.2.3.9 -explicit_policy -inhibit_any', '-policy 1.2.3.9 -explicit_policy -inhibit_map']
        .map((option) => `${V} -untrusted ${issuer}.pem ${option} ${issuer}-${name}.pem`))),
    `${V} -untrusted pac.pem pac-politique7.pem`, `${V} -policy zz directe.pem`, `${V} -policy anyPolicy -policy_check -policy_print -untrusted pac.pem pac-politique4.pem`,
    `${V} -policy 1.2.3.4 -untrusted pac.pem pac-politique7.pem`, 'verify -CAfile seule.pem -explicit_policy -policy_print seule.pem', `${V} -explicit_policy directe.pem`,
  ],
  'les niveaux de securite et Suite B': [
    ...[0, 1, 2, 3, 6, -1].flatMap((level) => ['faible', 'petite', 'directe'].map((name) => `${V} -auth_level ${level} ${name}.pem`)),
    ...['suiteB_128', 'suiteB_128_only', 'suiteB_192'].flatMap((mode) => [
      `${V} -${mode} directe.pem`, ...['bf256', 'bm384', 'bv1'].map((name) => `verify -CAfile b256.pem -${mode} ${name}.pem`), ...['bf384', 'bx384', 'bd384'].map((name) => `verify -CAfile b384.pem -${mode} ${name}.pem`),
    ]),
  ],
  'le mode strict': [
    ...['directe', 'serveur', 'signature', 'aki', 'nc-site'].map((name) => `${V} -x509_strict ${name}.pem`), `${V} -x509_strict -untrusted inter.pem feuille.pem`,
    `${V} -x509_strict -untrusted sansac.pem fsansac.pem`, `${V} -x509_strict -untrusted nue.pem fnue.pem`, `${V} -x509_strict -untrusted acnc.pem nc-site.pem`, 'verify -x509_strict -CAfile seule.pem seule.pem',
    `${V} -x509_strict -untrusted zero.pem -untrusted sous.pem fsous.pem`,
  ],
};

describe('openssl verify : meme reponse que le vrai', () => {
  for (const [title, commands] of Object.entries(SAME)) {
    describe(title, () => {
      for (const command of commands) it(command, async () => { await oracle.sameAnswer(command.replace(/ +/g, ' '), undefined, WORDING); });
    });
  }
});

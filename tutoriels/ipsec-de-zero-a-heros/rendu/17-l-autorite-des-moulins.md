## L'autorité de certification des Moulins

Imaginez que vous arriviez pour la première fois au moulin d'Ancelin, un soir, sous la pluie. Vous sonnez. Une voix demande, de l'autre côté de la porte : « Qui est là ? »

Vous pouvez répondre « c'est moi », ce qui n'a jamais convaincu personne. Vous pouvez chuchoter le mot de passe de l'entreprise, celui que connaissent aussi le livreur, le stagiaire de l'été dernier et la cousine de Gaspard. Ou vous pouvez glisser votre **carte d'identité** sous la porte.

La personne derrière la porte ne vous connaît pas. Mais elle connaît la **mairie**. Elle sait à quoi ressemble une vraie carte, elle sait que la mairie ne les donne pas à n'importe qui, et cela lui suffit pour vous ouvrir.

Dans ce chapitre, nous allons ouvrir une mairie.

### Ce qu'il manquait à nos signatures

Vous savez déjà presque tout. Au chapitre 4, vous avez fabriqué des paires de clés : une **privée**, que l'on garde, et une **publique**, que l'on distribue. Vous avez signé avec la première et vérifié avec la seconde. Une signature prouve que son auteur possède la clé privée correspondante.

Il restait un trou, et `ECOUTE` s'y était glissé avec délices : quand une clé publique arrive par le réseau, **à qui est-elle ?** L'espion avait simplement donné la sienne en disant « je suis Brézac ». La signature était parfaite. Le nom était faux.

Nous avions bouché ce trou avec une clé pré-partagée. Et nous venons de voir, avec les nomades, pourquoi cela ne suffit plus.

Un **certificat** le bouche autrement. C'est un petit fichier qui contient trois choses :

1. un **nom** ;
2. une **clé publique** ;
3. la **signature d'un tiers**, qui déclare : « j'ai vérifié, cette clé est bien à ce nom ».

Ce tiers s'appelle une **autorité de certification**, en abrégé une **AC** (ou *CA*, pour *Certificate Authority*, le sigle que vous verrez dans toutes les commandes).

<figure><img src="figures/certificat.svg" alt="Chaque passerelle garde sa clé privée ; l'autorité signe son nom et sa clé publique, et tout le monde vérifie avec le certificat de l'autorité"/><figcaption>Chaque passerelle garde sa clé privée ; l'autorité signe son nom et sa clé publique, et tout le monde vérifie avec le certificat de l'autorité</figcaption></figure>

::: question
Je ne vois pas le gain. Avant, il fallait connaître la clé de chacun. Maintenant, il faut connaître celle de l'autorité. On a déplacé le problème !
:::

Exactement, et c'est tout l'intérêt. Avec trois moulins, un siège et deux nomades, les clés pré-partagées font jusqu'à quinze secrets, un par couple. Avec une autorité, chacun a **un** certificat, le sien, et connaît **un** certificat de référence, celui de l'autorité. Un nouveau moulin ouvre ? On lui fait un certificat, et personne d'autre n'a rien à changer.

Et surtout : le certificat de l'autorité est **public**. On peut le mettre sur le site Web, dans le casier, sur un panneau à l'entrée du village. Il ne sert qu'à vérifier, jamais à signer.

### La mairie s'installe à Tréval

Il faut une machine. Dans une grande entreprise, l'autorité racine vit sur un ordinateur **éteint**, dans un coffre, que l'on ne rallume que pour signer. Les Moulins ont un coffre, mais il contient la recette de 1902 et une bouteille de calvados. Nous prendrons `SRV-ERP`, au siège, et nous noterons quelque part que ce n'est pas idéal.

L'autorité a besoin d'un peu de paperasse, comme toute mairie :

```console
root@srv-erp:~# mkdir -p -m 700 /root/pki
root@srv-erp:~# cd /root/pki
root@srv-erp:~/pki# mkdir emis
root@srv-erp:~/pki# touch index.txt
root@srv-erp:~/pki# echo 1000 > serial
root@srv-erp:~/pki# echo 1000 > crlnumber
```

`emis` recevra une copie de chaque certificat délivré ; `index.txt` sera le registre ; `serial` contient le prochain numéro de série, en hexadécimal ; et `crlnumber` servira au prochain chapitre. Le `700` sur le dossier signifie que personne d'autre que `root` n'y entre.

Vient la clé privée. C'est **l'objet le plus précieux de tout ce livre** :

```console
root@srv-erp:~/pki# openssl genrsa -out ca.key 4096
root@srv-erp:~/pki# ls -l ca.key
-rw------- 1 root root 3272 Dec 28 13:33 ca.key
```

4 096 bits, au lieu des 2 048 que nous donnerons aux passerelles : l'autorité vivra dix ans, on lui donne une marge.

::: warning
Celui qui copie `ca.key` peut fabriquer un certificat au nom de n'importe qui, et tous vos équipements le croiront. Dans la vraie vie, protégez-la par une phrase secrète (ajoutez `-aes256` à la commande, `openssl` vous la demandera à chaque signature), sauvegardez-la hors ligne, et ne la laissez jamais traîner sur un serveur qui fait aussi autre chose. Oui, c'est exactement ce que nous sommes en train de faire. Faites ce que je dis…
:::

Qui signe le certificat de l'autorité ? Personne n'est au-dessus d'elle. Elle le signe donc **elle-même** :

```console
root@srv-erp:~/pki# openssl req -x509 -new -key ca.key -sha256 -days 3650 -subj "/C=FR/O=Les Moulins de Treval/CN=Moulins Root CA" -out moulins-ca.crt
```

`-x509` demande un certificat et non une demande, `-new` avec `-key` utilise notre clé, et `-subj` donne le nom, écrit dans le vieux style des annuaires : `C` pour le pays, `O` pour l'organisation, `CN` (*common name*) pour le nom usuel. Lisons le résultat :

```console
root@srv-erp:~/pki# openssl x509 -in moulins-ca.crt -noout -serial -subject -issuer -dates -ext basicConstraints,keyUsage,extendedKeyUsage,crlDistributionPoints
serial=1ED3521F10BE936C8F97351A301FF0E64E3B47BB
subject=C = FR, O = Les Moulins de Treval, CN = Moulins Root CA
issuer=C = FR, O = Les Moulins de Treval, CN = Moulins Root CA
notBefore=Dec 28 13:33:44 2026 GMT
notAfter=Dec 25 13:33:44 2036 GMT
X509v3 Basic Constraints: critical
    CA:TRUE
```

- `subject` et `issuer`, le titulaire et l'émetteur, sont **identiques** : un certificat auto-signé ;
- `CA:TRUE` : ce certificat a le droit d'en signer d'autres ;
- dix ans de validité.

::: question
Mais alors, n'importe qui peut fabriquer un certificat auto-signé qui dit « je suis l'autorité des Moulins » ?
:::

Oui ! Et nous le ferons tout à l'heure. Un certificat racine ne **prouve** rien par lui-même. On lui fait confiance parce qu'on l'a reçu par un chemin sûr, une bonne fois pour toutes. C'est le seul moment de l'histoire où la confiance ne vient pas des mathématiques, mais d'un être humain qui regarde ce qu'il fait. Gardez cette phrase, elle vaut pour tout le chapitre.

### Le règlement intérieur

On pourrait signer à la main, option par option. Mais une mairie qui improvise finit par délivrer un permis de conduire à un chien. `openssl ca` sait suivre un règlement écrit :

```console
root@srv-erp:~/pki# cat > ca.cnf <<'EOF'
[ ca ]
default_ca = moulins

[ moulins ]
dir              = /root/pki
certificate      = $dir/moulins-ca.crt
private_key      = $dir/ca.key
database         = $dir/index.txt
serial           = $dir/serial
crlnumber        = $dir/crlnumber
new_certs_dir    = $dir/emis
default_md       = sha256
default_days     = 825
default_crl_days = 7
policy           = politique
x509_extensions  = passerelle
copy_extensions  = copy
unique_subject   = no

[ politique ]
countryName            = optional
stateOrProvinceName    = optional
localityName           = optional
organizationName       = match
organizationalUnitName = optional
commonName             = supplied

[ passerelle ]
basicConstraints      = critical, CA:FALSE
keyUsage              = critical, digitalSignature
extendedKeyUsage      = serverAuth, clientAuth
crlDistributionPoints = URI:http://203.0.113.22/moulins.crl
EOF
```

Prenez le temps de le lire, ces trente lignes sont une politique de sécurité en miniature.

- `[ moulins ]` dit où sont rangées les choses, et pour combien de temps on signe : **825 jours**, un peu plus de deux ans.
- `copy_extensions = copy` : si une demande contient des informations supplémentaires, on les recopie. Pratique, mais cela veut dire qu'il faut **lire** la demande avant de signer. `openssl` ne lira pas à votre place.
- `[ politique ]` : ce que l'on exige du nom. `match` : l'organisation doit être la même que celle de l'autorité. Un certificat pour « La Boulangerie d'en face » sera refusé. `supplied` : il doit y avoir un `commonName`.
- `[ passerelle ]` : ce que l'on écrit dans chaque certificat délivré, quoi que dise la demande.

Cette dernière section mérite une loupe :

| Extension | Ce qu'elle dit |
|---|---|
| `CA:FALSE` | cette carte d'identité ne permet pas d'ouvrir une mairie |
| `keyUsage: digitalSignature` | la clé sert à signer, donc à s'authentifier |
| `extendedKeyUsage: serverAuth` | son titulaire a le droit de jouer le rôle du serveur ; Windows y tiendra beaucoup au chapitre 19 |
| `crlDistributionPoints` | l'adresse où consulter la liste des cartes annulées ; le chapitre 18 l'ouvrira |

`critical` signifie « si vous ne comprenez pas cette extension, refusez le certificat ».

### La première demande : le FortiGate

Voici la règle d'or, celle que l'on oublie quand on est pressé : **la clé privée ne voyage jamais**. Ce n'est pas l'autorité qui fabrique les clés et les distribue. Chaque équipement fabrique la sienne, la garde, et n'envoie qu'une **demande de signature**, une *CSR* (*Certificate Signing Request*) : son nom, sa clé publique, et une signature qui prouve qu'il possède bien la clé privée correspondante.

Les pare-feux adorent échanger des fichiers par TFTP, un protocole antique, sans mot de passe et sans chiffrement. Pour une demande de signature, cela n'a aucune importance : elle ne contient rien de secret. Installons un petit guichet sur `SRV-ERP`, avec le certificat racine en libre-service :

```console
root@srv-erp:~/pki# apt install -y tftpd-hpa > /dev/null 2>&1
root@srv-erp:~/pki# sed -i 's/--secure"/--secure --create"/' /etc/default/tftpd-hpa
root@srv-erp:~/pki# mkdir -p /srv/tftp
root@srv-erp:~/pki# chown tftp:tftp /srv/tftp
root@srv-erp:~/pki# systemctl restart tftpd-hpa
root@srv-erp:~/pki# cp moulins-ca.crt /srv/tftp/
```

Le FortiGate fabrique sa paire de clés et dépose sa demande :

```fortios
FGT-TREVAL # execute vpn certificate local generate rsa FGT-VPN 2048 203.0.113.2 FR Bretagne Treval "Les Moulins de Treval" Informatique
FGT-TREVAL # execute vpn certificate local export tftp FGT-VPN csr FGT-VPN.csr 10.10.0.20
```

Dans l'ordre : le nom de l'objet (`FGT-VPN`), 2 048 bits, puis le **CN**, et enfin le pays, la région, la ville, l'organisation et le service.

::: question
Pourquoi mettre une adresse IP comme nom usuel ? « FortiGate de Tréval », c'était plus joli.
:::

Parce que le correspondant va comparer. Quand Kermaric appelle `203.0.113.2` et reçoit un certificat, il a besoin de savoir que ce certificat est bien celui de **la machine qu'il voulait appeler**, et pas celui d'un autre équipement des Moulins, tout aussi valable. Le nom doit donc être quelque chose qu'il connaît d'avance : ici, l'adresse. Avec un DNS public, on utiliserait `vpn.moulins.example`, et ce serait mieux : une adresse IP change plus souvent qu'un nom.

L'autorité examine la demande :

```console
root@srv-erp:~/pki# openssl req -in /srv/tftp/FGT-VPN.csr -noout -verify -subject
subject=C = FR, ST = Bretagne, L = Treval, O = Les Moulins de Treval, OU = Informatique, CN = 203.0.113.2
Certificate request self-signature verify OK
```

`self-signature verify OK` : la demande est signée avec la clé privée qui correspond à la clé publique qu'elle contient. Le nom est correct. On signe :

```console
root@srv-erp:~/pki# openssl ca -config ca.cnf -batch -notext -in /srv/tftp/FGT-VPN.csr -out /srv/tftp/FGT-VPN.crt
Using configuration from ca.cnf
Check that the request matches the signature
Signature ok
The Subject's Distinguished Name is as follows
countryName           :PRINTABLE:'FR'
stateOrProvinceName   :ASN.1 12:'Bretagne'
localityName          :ASN.1 12:'Treval'
organizationName      :ASN.1 12:'Les Moulins de Treval'
organizationalUnitName:ASN.1 12:'Informatique'
commonName            :ASN.1 12:'203.0.113.2'
Certificate is to be certified until Apr  1 13:35:44 2029 GMT (825 days)

Write out database with 1 new entries
Database updated
```

`-batch` évite les questions de confirmation, `-notext` évite de recopier tout le contenu en clair au début du fichier. Et voici la carte d'identité toute fraîche :

```console
root@srv-erp:~/pki# openssl x509 -in /srv/tftp/FGT-VPN.crt -noout -serial -subject -issuer -dates -ext basicConstraints,keyUsage,extendedKeyUsage,crlDistributionPoints
serial=1000
subject=C = FR, ST = Bretagne, L = Treval, O = Les Moulins de Treval, OU = Informatique, CN = 203.0.113.2
issuer=C = FR, O = Les Moulins de Treval, CN = Moulins Root CA
notBefore=Dec 28 13:35:44 2026 GMT
notAfter=Apr  1 13:35:44 2029 GMT
X509v3 Basic Constraints: critical
    CA:FALSE
X509v3 Key Usage: critical
    Digital Signature
X509v3 Extended Key Usage:
    TLS Web Server Authentication, TLS Web Client Authentication
X509v3 CRL Distribution Points:
    Full Name:
      URI:http://203.0.113.22/moulins.crl
```

Comparez avec la racine : l'émetteur (`issuer`) n'est plus le titulaire. Le numéro de série est `1000`, et toutes les extensions du règlement sont là. Le registre s'est rempli tout seul :

```console
root@srv-erp:~/pki# cat index.txt
V	290401133544Z		1000	unknown	/C=FR/ST=Bretagne/L=Treval/O=Les Moulins de Treval/OU=Informatique/CN=203.0.113.2
root@srv-erp:~/pki# ls emis
1000.pem
root@srv-erp:~/pki# cat serial
1001
```

`V` pour *valid*, puis la date d'expiration, le numéro, et le nom. Un registre bien tenu est ce qui distingue une autorité d'un tas de fichiers : le jour où l'on vous demandera « combien de certificats sont en circulation, et à qui ? », la réponse sera une commande.

Vérifions, comme le fera n'importe quel correspondant :

```console
root@srv-erp:~/pki# openssl verify -CAfile moulins-ca.crt /srv/tftp/FGT-VPN.crt
/srv/tftp/FGT-VPN.crt: OK
```

Il ne reste qu'à rapporter les deux fichiers au FortiGate. Le certificat de l'autorité d'abord, le sien ensuite :

```fortios
FGT-TREVAL # execute vpn certificate ca import tftp moulins-ca.crt 10.10.0.20
FGT-TREVAL # execute vpn certificate local import tftp FGT-VPN.crt 10.10.0.20
```

```fortios
FGT-TREVAL # get vpn certificate ca
== [ CA_Cert_1 ]
name: CA_Cert_1
FGT-TREVAL # get vpn certificate local | grep FGT
== [ FGT-VPN ]
name: FGT-VPN
```

Le FortiGate a rangé l'autorité sous le nom `CA_Cert_1`. Retenez-le, nous en aurons besoin pour dire « je n'accepte que les certificats signés par celle-ci ». Son propre certificat a rejoint la clé privée qui l'attendait sous le nom `FGT-VPN`.

### La deuxième demande : le routeur de Kermaric

Kermaric n'a pas de serveur TFTP, et `SRV-ERP` est à l'autre bout de la Bretagne. Ce n'est pas grave : une demande de signature est du texte. Nous allons la faire voyager comme la plupart des secrets de l'humanité : par **copier-coller**.

Chez Cisco, tout commence par une paire de clés, et une clé a besoin d'un nom de domaine :

```ios
R-KERMARIC>enable
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#ip domain-name moulins.example
R-KERMARIC(config)#crypto key generate rsa general-keys label KERMARIC modulus 2048
The name for the keys will be: KERMARIC
% The key modulus size is 2048 bits
% Generating 2048 bit RSA keys, keys will be non-exportable...
[OK] (elapsed time was 2 seconds)
```

Vient ensuite un objet nouveau, le **point de confiance**, *trustpoint*. Il regroupe tout ce que le routeur sait d'une autorité : comment la joindre, quel nom lui donner, quelle clé utiliser, et comment vérifier les révocations.

```ios
R-KERMARIC(config)#crypto pki trustpoint MOULINS
R-KERMARIC(ca-trustpoint)#enrollment terminal
R-KERMARIC(ca-trustpoint)#subject-name CN=203.0.113.10,O=Les Moulins de Treval,C=FR
R-KERMARIC(ca-trustpoint)#rsakeypair KERMARIC
R-KERMARIC(ca-trustpoint)#revocation-check crl
R-KERMARIC(ca-trustpoint)#exit
```

`enrollment terminal` veut dire « par copier-coller ». Avec `revocation-check crl`, nous promettons de consulter la liste des cartes annulées avant de faire confiance à quelqu'un ; notez-le, cette promesse va compter.

Premier copier-coller : le certificat de l'**autorité**. On l'affiche au siège :

```console
root@srv-erp:~/pki# cat moulins-ca.crt
-----BEGIN CERTIFICATE-----
MIIFbzCCA1egAwIBAgIUHtNSHxC+k2yPlzUaMB/w5k47R7swDQYJKoZIhvcNAQEL
[... 28 lignes omises ...]
rbew
-----END CERTIFICATE-----
```

Ce format s'appelle **PEM** : du binaire traduit en lettres, entre deux lignes de tirets. On sélectionne tout, tirets compris, et on colle dans le routeur, en terminant par `quit` :

```ios
R-KERMARIC(config)#crypto pki authenticate MOULINS
Enter the base 64 encoded CA certificate.
End with a blank line or the word "quit" on a line by itself
Certificate has the following attributes:
       Fingerprint MD5: C986F8FB 39FF7428 BAE2B9FE 79C3FC51
      Fingerprint SHA1: B21D2A34 72CFE205 B38C837A C66D0E1C A27EA463
Trustpoint CA certificate accepted.
```

Le routeur a affiché deux **empreintes**, et il a accepté.

Arrêtez-vous une seconde. Vous venez de vivre **le** moment délicat, celui où la confiance vient d'un être humain. Si quelqu'un avait remplacé le texte dans votre presse-papiers, dans le courriel ou sur la clé USB, le routeur ferait désormais confiance à une fausse mairie. La parade tient en un coup de téléphone : la personne qui est au siège lit l'empreinte de l'original, et vous comparez.

```console
root@srv-erp:~/pki# openssl x509 -in moulins-ca.crt -noout -fingerprint -md5
md5 Fingerprint=C9:86:F8:FB:39:FF:74:28:BA:E2:B9:FE:79:C3:FC:51
root@srv-erp:~/pki# openssl x509 -in moulins-ca.crt -noout -fingerprint -sha1
sha1 Fingerprint=B2:1D:2A:34:72:CF:E2:05:B3:8C:83:7A:C6:6D:0E:1C:A2:7E:A4:63
```

Ce sont les mêmes chiffres, seule la ponctuation change. Vous pouvez raccrocher.

Deuxième copier-coller, dans l'autre sens : la demande du routeur.

```ios
R-KERMARIC(config)#crypto pki enroll MOULINS
% Start certificate enrollment ..

% The subject name in the certificate will include: CN=203.0.113.10,O=Les Moulins de Treval,C=FR
% The subject name in the certificate will include: R-KERMARIC.moulins.example
% Include the router serial number in the subject name? [yes/no]: no
% Include an IP address in the subject name? [no]: no
Display Certificate Request to terminal? [yes/no]: yes
Certificate Request follows:

-----BEGIN CERTIFICATE REQUEST-----
MIICtDCCAZwCAQAwbzEVMBMGA1UEAwwMMjAzLjAuMTEzLjEwMR4wHAYDVQQKDBVM
ZXMgTW91bGlucyBkZSBUcmV2YWwxCzAJBgNVBAYTAkZSMSkwJwYJKoZIhvcNAQkC
DBpSLUtFUk1BUklDLm1vdWxpbnMuZXhhbXBsZTCCASIwDQYJKoZIhvcNAQEBBQAD
ggEPADCCAQoCggEBAO/Owc2IjhwbSuw0Phj58nXwHwb+/swJkES8YXqLT1cPBkgc
SnUWovo/bqDbf1wPFv2vtxBq9lzxlYFvzJ5FEBwuXw16dunBCagYxqTArUg+mQwZ
YLS2sN/xK8BgZIdE6KffZoZse9Ai/WzzlsRrjtsdoQpgR7U1S7TjdeqQRTuEcdZ1
r1m4U0OV+w6JtSx8MnTQpx3GZbIP/KIFgjz84cL8GOKFnlPOKEqGfVAw9BhDyg0m
8y1gKqHuEigsOHjQK5VTGg1w1HKq9gl3TgQSdbd4hYLKD18vTdPi+0ucq5hwgGZQ
Lp9JX/e5VYkYp3ZtgsLu1Ek/0BE1XCGMpqh7+cECAwEAAaAAMA0GCSqGSIb3DQEB
CwUAA4IBAQBY3A9ZkzZNCweA8Rukm1CWBu9T7cbOmLAgzuQm0wkTVfDY+SdqosLF
/AkFW6SEuWDZdPDcszzwOKhCME5WYdrZYzO0ox+D78XwLLsqs2g/Jzll5P0usZSA
yosnpPRvvDE62wbYaVSgRsKKN9RTn0LmYyNUVVi6JjgzRdeAKjPwHZA5oH8V5gCo
q1beyG7wMnU8P7HQxK16DrkKqzQd2DtEhoO9HdgPaYhlf+2bVNVJ4NQRtWYcPf1m
ZvF2UUDtMVMqxuwkoLh9jGjZV/o1EwIeQp+FdvJ/QGCltB3P68wbCoyOzVFmHURt
LLJElBXWKw54oPEALrqp74MyV1k++kmo
-----END CERTIFICATE REQUEST-----

---End - This line not part of the certificate request---

Redisplay enrollment request? [yes/no]: no
```

Le routeur pose ses questions d'abord : numéro de série, adresse IP dans le nom ? Non : le nom choisi au point de confiance suffit. Afficher la demande ? Oui, c'est elle que l'on copie.

L'autorité la reçoit, la signe, et affiche le résultat :

```console
root@srv-erp:~/pki# cat > kermaric.csr <<'EOF'
-----BEGIN CERTIFICATE REQUEST-----
MIICtDCCAZwCAQAwbzEVMBMGA1UEAwwMMjAzLjAuMTEzLjEwMR4wHAYDVQQKDBVM
ZXMgTW91bGlucyBkZSBUcmV2YWwxCzAJBgNVBAYTAkZSMSkwJwYJKoZIhvcNAQkC
DBpSLUtFUk1BUklDLm1vdWxpbnMuZXhhbXBsZTCCASIwDQYJKoZIhvcNAQEBBQAD
ggEPADCCAQoCggEBAO/Owc2IjhwbSuw0Phj58nXwHwb+/swJkES8YXqLT1cPBkgc
SnUWovo/bqDbf1wPFv2vtxBq9lzxlYFvzJ5FEBwuXw16dunBCagYxqTArUg+mQwZ
YLS2sN/xK8BgZIdE6KffZoZse9Ai/WzzlsRrjtsdoQpgR7U1S7TjdeqQRTuEcdZ1
r1m4U0OV+w6JtSx8MnTQpx3GZbIP/KIFgjz84cL8GOKFnlPOKEqGfVAw9BhDyg0m
8y1gKqHuEigsOHjQK5VTGg1w1HKq9gl3TgQSdbd4hYLKD18vTdPi+0ucq5hwgGZQ
Lp9JX/e5VYkYp3ZtgsLu1Ek/0BE1XCGMpqh7+cECAwEAAaAAMA0GCSqGSIb3DQEB
CwUAA4IBAQBY3A9ZkzZNCweA8Rukm1CWBu9T7cbOmLAgzuQm0wkTVfDY+SdqosLF
/AkFW6SEuWDZdPDcszzwOKhCME5WYdrZYzO0ox+D78XwLLsqs2g/Jzll5P0usZSA
yosnpPRvvDE62wbYaVSgRsKKN9RTn0LmYyNUVVi6JjgzRdeAKjPwHZA5oH8V5gCo
q1beyG7wMnU8P7HQxK16DrkKqzQd2DtEhoO9HdgPaYhlf+2bVNVJ4NQRtWYcPf1m
ZvF2UUDtMVMqxuwkoLh9jGjZV/o1EwIeQp+FdvJ/QGCltB3P68wbCoyOzVFmHURt
LLJElBXWKw54oPEALrqp74MyV1k++kmo
-----END CERTIFICATE REQUEST-----
EOF
root@srv-erp:~/pki# openssl ca -config ca.cnf -batch -notext -in kermaric.csr -out kermaric.crt
Using configuration from ca.cnf
Check that the request matches the signature
Signature ok
The Subject's Distinguished Name is as follows
commonName            :ASN.1 12:'203.0.113.10'
organizationName      :ASN.1 12:'Les Moulins de Treval'
countryName           :PRINTABLE:'FR'
unstructuredName      :ASN.1 12:'R-KERMARIC.moulins.example'
Certificate is to be certified until Apr  1 13:39:44 2029 GMT (825 days)

Write out database with 1 new entries
Database updated
root@srv-erp:~/pki# cat kermaric.crt
-----BEGIN CERTIFICATE-----
MIIEujCCAqKgAwIBAgICEAEwDQYJKoZIhvcNAQELBQAwRzELMAkGA1UEBhMCRlIx
HjAcBgNVBAoMFUxlcyBNb3VsaW5zIGRlIFRyZXZhbDEYMBYGA1UEAwwPTW91bGlu
cyBSb290IENBMB4XDTI2MTIyODEzMzk0NFoXDTI5MDQwMTEzMzk0NFowRDELMAkG
A1UEBhMCRlIxHjAcBgNVBAoMFUxlcyBNb3VsaW5zIGRlIFRyZXZhbDEVMBMGA1UE
AwwMMjAzLjAuMTEzLjEwMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA
787BzYiOHBtK7DQ+GPnydfAfBv7+zAmQRLxheotPVw8GSBxKdRai+j9uoNt/XA8W
/a+3EGr2XPGVgW/MnkUQHC5fDXp26cEJqBjGpMCtSD6ZDBlgtLaw3/ErwGBkh0To
p99mhmx70CL9bPOWxGuO2x2hCmBHtTVLtON16pBFO4Rx1nWvWbhTQ5X7Dom1LHwy
dNCnHcZlsg/8ogWCPPzhwvwY4oWeU84oSoZ9UDD0GEPKDSbzLWAqoe4SKCw4eNAr
lVMaDXDUcqr2CXdOBBJ1t3iFgsoPXy9N0+L7S5yrmHCAZlAun0lf97lViRindm2C
wu7UST/QETVcIYymqHv5wQIDAQABo4GyMIGvMAwGA1UdEwEB/wQCMAAwDgYDVR0P
AQH/BAQDAgeAMB0GA1UdJQQWMBQGCCsGAQUFBwMBBggrBgEFBQcDAjAwBgNVHR8E
KTAnMCWgI6Ahhh9odHRwOi8vMjAzLjAuMTEzLjIyL21vdWxpbnMuY3JsMB0GA1Ud
[... 12 lignes omises ...]
6+bdqdcT/WVbB7Jaa0E=
-----END CERTIFICATE-----
```

Troisième et dernier voyage, le certificat rentre à la maison :

```ios
R-KERMARIC(config)#crypto pki import MOULINS certificate
Enter the base 64 encoded certificate.
End with a blank line or the word "quit" on a line by itself
% Router Certificate successfully imported
```

::: info
Si vous collez le certificat d'un autre, le routeur s'en aperçoit tout de suite : la clé publique ne correspond pas à la clé privée qu'il a gardée. Essayez avec celui du FortiGate, si vous êtes d'humeur taquine.
:::

Le portefeuille de Kermaric, au complet :

```ios
R-KERMARIC(config)#end
*Dec 28 13:40:24.844: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#write memory
Building configuration...
[OK]
R-KERMARIC#show crypto pki certificates MOULINS verbose
Certificate
  Status: Available
  Version: 3
  Certificate Serial Number: 1001
  Certificate Usage: General Purpose
  Issuer:
    c=FR
    o=Les Moulins de Treval
    cn=Moulins Root CA
  Subject:
    c=FR
    o=Les Moulins de Treval
    cn=203.0.113.10
  CRL Distribution Points:
    http://203.0.113.22/moulins.crl
  Validity Date:
    start date: 13:39:44 GMT Dec 28 2026
    end date: 13:39:44 GMT Apr 1 2029
[... 33 lignes omises ...]
  Associated Trustpoints: MOULINS
```

Deux certificats : le sien, et celui de l'autorité, que nous avons coupé pour ne pas remplir la page. Remarquez l'adresse sous `CRL Distribution Points` : elle vient de notre règlement, et le routeur s'en servira.

### Ce que l'espion peut faire, et ce qu'il ne peut pas

Il est temps d'éprouver notre mairie. Pour cela, tout le monde doit avoir accès au certificat racine, y compris l'espion : il est public, assumons-le. Nous le poserons dans le casier. `SRV-ERP` n'a pas encore le droit de sortir vers Internet ; donnons-lui le strict nécessaire, un seul serveur et trois services :

```fortios
FGT-TREVAL # config firewall address
FGT-TREVAL (address) # edit "SRV-ERP"
new entry 'SRV-ERP' added
FGT-TREVAL (SRV-ERP) # set subnet 10.10.0.20 255.255.255.255
FGT-TREVAL (SRV-ERP) # next
FGT-TREVAL (address) # edit "SRV-EXTRANET"
new entry 'SRV-EXTRANET' added
FGT-TREVAL (SRV-EXTRANET) # set subnet 203.0.113.22 255.255.255.255
FGT-TREVAL (SRV-EXTRANET) # next
FGT-TREVAL (address) # end
FGT-TREVAL # config firewall policy
FGT-TREVAL (policy) # edit 50
new entry '50' added
FGT-TREVAL (50) # set name "ERP-vers-Extranet"
FGT-TREVAL (50) # set srcintf "port1"
FGT-TREVAL (50) # set dstintf "wan1"
FGT-TREVAL (50) # set srcaddr "SRV-ERP"
FGT-TREVAL (50) # set dstaddr "SRV-EXTRANET"
FGT-TREVAL (50) # set action accept
FGT-TREVAL (50) # set schedule "always"
FGT-TREVAL (50) # set service "FTP" "HTTP" "SSH"
FGT-TREVAL (50) # set nat enable
FGT-TREVAL (50) # next
FGT-TREVAL (policy) # end
```

```console
root@srv-erp:~/pki# CASIER=ftp://yannick:Froment1902@203.0.113.22
root@srv-erp:~/pki# curl -s -T moulins-ca.crt $CASIER/
```

Passons du côté obscur. L'espion veut se faire passer pour le FortiGate. Première idée : fabriquer un certificat au même nom, `203.0.113.2`, et le signer lui-même.

```console
root@ecoute:~# CASIER=ftp://yannick:Froment1902@203.0.113.22
root@ecoute:~# curl -s $CASIER/moulins-ca.crt -o moulins-ca.crt
root@ecoute:~# openssl req -x509 -newkey rsa:2048 -nodes -keyout faux.key -days 825 -subj "/C=FR/O=Les Moulins de Treval/CN=203.0.113.2" -out faux.crt 2> /dev/null
root@ecoute:~# openssl verify -CAfile moulins-ca.crt faux.crt
C = FR, O = Les Moulins de Treval, CN = 203.0.113.2
error 18 at 0 depth lookup: self-signed certificate
error faux.crt: verification failed
```

`self-signed certificate`. Il a fabriqué une carte d'identité au feutre, avec « signé : moi ». Personne n'en veut.

Il est tenace. Deuxième idée : fabriquer une **fausse mairie**, avec exactement le même nom que la vraie, et lui faire signer le certificat.

```console
root@ecoute:~# openssl req -x509 -newkey rsa:2048 -nodes -keyout fausse-ca.key -days 3650 -subj "/C=FR/O=Les Moulins de Treval/CN=Moulins Root CA" -out fausse-ca.crt 2> /dev/null
root@ecoute:~# openssl req -new -key faux.key -subj "/C=FR/O=Les Moulins de Treval/CN=203.0.113.2" -out faux.csr
root@ecoute:~# openssl x509 -req -in faux.csr -CA fausse-ca.crt -CAkey fausse-ca.key -CAcreateserial -days 825 -out faux.crt
Certificate request self-signature ok
subject=C = FR, O = Les Moulins de Treval, CN = 203.0.113.2
root@ecoute:~# openssl x509 -in faux.crt -noout -issuer
issuer=C = FR, O = Les Moulins de Treval, CN = Moulins Root CA
root@ecoute:~# openssl verify -CAfile moulins-ca.crt faux.crt
C = FR, O = Les Moulins de Treval, CN = 203.0.113.2
error 7 at 0 depth lookup: certificate signature failure
error faux.crt: verification failed
40A7F7BD247F0000:error:02000077:rsa routines:ossl_rsa_verify:wrong signature length:../crypto/rsa/rsa_sign.c:340:
40A7F7BD247F0000:error:1C880004:Provider routines:rsa_verify:RSA lib:../providers/implementations/signature/rsa_sig.c:775:
40A7F7BD247F0000:error:06880006:asn1 encoding routines:ASN1_item_verify_ctx:EVP lib:../crypto/asn1/a_verify.c:217:
```

Regardez la ligne `issuer` : lettre pour lettre, le nom de notre autorité. Un être humain s'y tromperait. Mais la vérification ne compare pas des noms, elle vérifie une **signature** avec la clé publique de la vraie autorité : `certificate signature failure`. Raté.

Que lui reste-t-il ?

- Il peut **copier** le vrai certificat du FortiGate, qui n'est pas secret : le FortiGate le montre à tous ceux qui l'appellent. Mais il n'a pas la **clé privée**, et IKE lui demandera de signer quelque chose avec. Montrer la carte ne suffit pas, il faut que la photo vous ressemble.
- Il peut **voler** la clé privée du FortiGate. Là, oui, il devient le FortiGate, jusqu'à ce que l'on annule la carte.
- Il peut voler `ca.key`. Là, c'est la fin du film.
- Ou il peut **demander poliment** un certificat à quelqu'un qui signe sans regarder. C'est de loin la méthode la plus employée, et c'est le sujet de l'exercice.

::: warning
Un certificat prouve une seule chose : « l'autorité affirme que cette clé est à ce nom ». Il ne dit pas que le titulaire est honnête, ni que sa machine est saine, ni qu'il a le droit d'entrer chez vous. Le certificat de Kermaric et celui de Brézac seront tous les deux parfaitement valables ; à vous de vérifier que c'est bien Kermaric qui se présente à la porte de Kermaric. L'**identité** d'abord, l'**autorisation** ensuite.
:::

### Une carte d'identité se périme

Un dernier détail, qui a cassé plus de tunnels que tous les espions réunis :

```console
root@srv-erp:~/pki# openssl x509 -in moulins-ca.crt -noout -enddate
notAfter=Dec 25 13:33:44 2036 GMT
root@srv-erp:~/pki# openssl x509 -in kermaric.crt -noout -enddate
notAfter=Apr  1 13:39:44 2029 GMT
root@srv-erp:~/pki# openssl x509 -in kermaric.crt -noout -checkend 31536000
Certificate will not expire
```

`-checkend` demande « sera-t-il encore valable dans tant de secondes ? », ici un an. C'est une commande à mettre dans votre supervision **aujourd'hui**, pas le jour où le tunnel tombera, un samedi, parce que deux ans et trois mois ont passé et que plus personne ne se souvient de ce fichier.

Et puisque l'on compare des dates, il faut une **horloge**. Un routeur qui sort d'une panne de courant et se croit en 1993 refusera tous vos certificats, avec un message du genre *not yet valid*. Des certificats sans NTP, c'est un rendez-vous sans montre.

### Exercez-vous

Brézac veut aussi son certificat. Il y a deux demandes dans le casier ce matin. La première a été déposée par Gaspard, depuis une machine de secours « au cas où ». Tapez-la sans la commenter :

```console
root@srv-extranet:~# openssl req -new -newkey rsa:2048 -nodes -keyout secours.key -subj "/C=FR/O=Les Moulins de Treval/CN=203.0.113.18" -addext "subjectAltName=IP:203.0.113.18" -out /home/yannick/demande-1.csr 2> /dev/null
```

La seconde vient de la passerelle de Brézac elle-même. Ses fichiers iront dans `/etc/ipsec.d`, où strongSwan les cherchera :

```console
root@gw-brezac:~# cd /etc/ipsec.d
root@gw-brezac:/etc/ipsec.d# openssl req -new -newkey rsa:2048 -nodes -keyout private/brezac.key -subj "/C=FR/O=Les Moulins de Treval/CN=203.0.113.18" -addext "subjectAltName=IP:203.0.113.18" -out brezac.csr 2> /dev/null
root@gw-brezac:/etc/ipsec.d# chmod 600 private/brezac.key
root@gw-brezac:/etc/ipsec.d# CASIER=ftp://yannick:Froment1902@203.0.113.22
root@gw-brezac:/etc/ipsec.d# curl -s -T brezac.csr $CASIER/demande-2.csr
```

### Exercice : deux demandes pour un nom

1. Au siège, récupérez les deux demandes et examinez-les. Laquelle est la bonne ?
2. Comment en être certain, avec un téléphone pour seul outil ?
3. Signez la bonne, publiez le certificat, installez-le à Brézac avec celui de l'autorité.
4. Gaspard proteste : « Mais la mienne était signée aussi, `verify OK` ! » Expliquez-lui.
5. La demande de Brézac contient un nom de plus que celles du FortiGate et du routeur. Lequel, et qui l'a laissé passer ?

#### Correction

**1.** Regardons :

```console
root@srv-erp:~/pki# for n in 1 2; do curl -s $CASIER/demande-$n.csr -o demande-$n.csr; openssl req -in demande-$n.csr -noout -verify -subject; done
subject=C = FR, O = Les Moulins de Treval, CN = 203.0.113.18
Certificate request self-signature verify OK
subject=C = FR, O = Les Moulins de Treval, CN = 203.0.113.18
Certificate request self-signature verify OK
```

Même nom, même organisation, et deux signatures correctes. Rien, absolument rien, ne permet de choisir. Si vous avez répondu « la deuxième, parce que je viens de lire l'énoncé », vous avez triché, mais avec élégance.

**2.** Ce qui distingue les deux demandes, c'est leur **clé publique**. On appelle donc la personne qui est à Brézac, devant la machine, et on lui demande l'empreinte de **sa** clé :

```console
root@gw-brezac:/etc/ipsec.d# openssl pkey -in private/brezac.key -pubout | openssl sha256
SHA2-256(stdin)= 990c0e228427a6e7a2af5549e5cf77ea89ad4fea33dae5790ce2d4d9744e3c81
```

Puis on calcule celle des deux demandes :

```console
root@srv-erp:~/pki# for n in 1 2; do echo "demande $n"; openssl req -in demande-$n.csr -noout -pubkey | openssl sha256; done
demande 1
SHA2-256(stdin)= f11bb7c9958772965442a9bf5ed1d231ff70e31b5081ea653d21ad5c90c9b551
demande 2
SHA2-256(stdin)= 990c0e228427a6e7a2af5549e5cf77ea89ad4fea33dae5790ce2d4d9744e3c81
```

La deuxième est la bonne. C'est la même manœuvre que pour le certificat racine : une empreinte, lue à voix haute par quelqu'un dont vous reconnaissez la voix.

**3.** On jette la première, on signe la seconde :

```console
root@srv-erp:~/pki# rm demande-1.csr
root@srv-erp:~/pki# openssl ca -config ca.cnf -batch -notext -in demande-2.csr -out brezac.crt 2> /dev/null
root@srv-erp:~/pki# openssl x509 -in brezac.crt -noout -serial -subject -ext subjectAltName,extendedKeyUsage
serial=1002
subject=C = FR, O = Les Moulins de Treval, CN = 203.0.113.18
X509v3 Extended Key Usage:
    TLS Web Server Authentication, TLS Web Client Authentication
X509v3 Subject Alternative Name:
    IP Address:203.0.113.18
root@srv-erp:~/pki# curl -s -T brezac.crt $CASIER/
root@srv-erp:~/pki# cat index.txt
V	290401133544Z		1000	unknown	/C=FR/ST=Bretagne/L=Treval/O=Les Moulins de Treval/OU=Informatique/CN=203.0.113.2
V	290401133944Z		1001	unknown	/C=FR/O=Les Moulins de Treval/CN=203.0.113.10
V	290401134404Z		1002	unknown	/C=FR/O=Les Moulins de Treval/CN=203.0.113.18
```

```console
root@gw-brezac:/etc/ipsec.d# curl -s $CASIER/moulins-ca.crt -o cacerts/moulins-ca.crt
root@gw-brezac:/etc/ipsec.d# curl -s $CASIER/brezac.crt -o certs/brezac.crt
root@gw-brezac:/etc/ipsec.d# openssl verify -CAfile cacerts/moulins-ca.crt certs/brezac.crt
certs/brezac.crt: OK
root@gw-brezac:/etc/ipsec.d# openssl x509 -in cacerts/moulins-ca.crt -noout -fingerprint -sha1
sha1 Fingerprint=B2:1D:2A:34:72:CF:E2:05:B3:8C:83:7A:C6:6D:0E:1C:A2:7E:A4:63
root@gw-brezac:/etc/ipsec.d# ipsec rereadall
root@gw-brezac:/etc/ipsec.d# ipsec listcacerts
List of X.509 CA Certificates

  subject:  "C=FR, O=Les Moulins de Treval, CN=Moulins Root CA"
  issuer:   "C=FR, O=Les Moulins de Treval, CN=Moulins Root CA"
  validity:  not before Dec 28 13:33:44 2026, ok
             not after  Dec 25 13:33:44 2036, ok (expires in 3649 days)
  serial:    1e:d3:52:1f:10:be:93:6c:8f:97:35:1a:30:1f:f0:e6:4e:3b:47:bb
  flags:     CA self-signed
  authkeyId: 72:55:4e:ea:72:ef:7b:02:d5:72:f9:b1:0d:ca:f8:1d:b2:b0:d4:38
  subjkeyId: 72:55:4e:ea:72:ef:7b:02:d5:72:f9:b1:0d:ca:f8:1d:b2:b0:d4:38
  pubkey:    RSA 4096 bits
  keyid:     2d:dd:0d:35:f0:54:65:2d:6c:9e:fc:70:b2:ae:52:d1:c1:a2:53:9e
  subjkey:   72:55:4e:ea:72:ef:7b:02:d5:72:f9:b1:0d:ca:f8:1d:b2:b0:d4:38
```

Remarquez que Brézac a, lui aussi, comparé l'empreinte de la racine avant de s'en servir. Le casier est un serveur FTP en clair, l'espion y a ses habitudes ; tout ce qui en sort se vérifie.

**4.** `verify OK` prouve que l'auteur de la demande possède la clé privée qui va avec. Gaspard possède bien la sienne ! Mais cela ne prouve pas qu'il **est** la passerelle de Brézac. La signature d'une demande répond à « as-tu la clé ? », jamais à « es-tu bien celui que tu dis ? ». Cette deuxième question, c'est le travail de l'autorité, autrement dit le vôtre. Si vous aviez signé la première, une clé privée capable de se faire passer pour Brézac dormirait en ce moment sur une machine que personne ne surveille.

**5.** `subjectAltName`, le **nom alternatif du sujet**, avec l'adresse `203.0.113.18`. C'est l'endroit moderne où écrire les adresses et les noms DNS d'une machine ; les clients récents ignorent parfois le CN et ne regardent que lui. S'il se retrouve dans le certificat final, c'est grâce à `copy_extensions = copy` dans notre règlement. Et c'est la raison pour laquelle on lit une demande en entier : quelqu'un aurait pu y glisser une adresse de trop.

::: summary
- Un **certificat** lie un **nom** à une **clé publique**, sous la signature d'une **autorité**.
- Chaque équipement fabrique sa clé privée et la garde. Seule voyage la **demande** (CSR), puis le certificat : rien de cela n'est secret.
- Le certificat **racine** est auto-signé : il faut comparer son **empreinte** par un autre chemin, une seule fois, avec soin.
- `ca.key` est le secret de tous les secrets. Hors ligne, sous phrase secrète, sauvegardée.
- `openssl ca -config` applique un règlement et tient un registre, `index.txt` : `V` valide, `R` révoqué, `E` expiré.
- Le nom (CN et `subjectAltName`) doit être celui que le correspondant **s'attend** à trouver.
- `verify OK` sur une demande prouve la possession de la clé, pas l'identité du demandeur. Avant de signer, on téléphone.
- Un certificat expire : surveillez-le avec `-checkend`, et gardez les horloges à l'heure.
:::

La mairie est ouverte, les cartes sont distribuées, et aucun tunnel ne s'en sert encore. Au prochain chapitre, nous retirons la première clé pré-partagée des Moulins. Et nous annulerons une carte, pour voir qui s'en aperçoit.

## Les routeurs du chalet

Le chalet d'alpage est relié à Internet par `R-ALPAGE`. La responsable veut que sa balance parle au siège, comme si elle était dans le bureau d'à côté. Il faut un **VPN** : un tunnel chiffré entre les deux routeurs.

La façon habituelle consiste à écrire le même mot de passe des deux côtés. Cela marche. Avec deux routeurs. Avec vingt, on se retrouve avec le même secret dans vingt armoires, et personne n'ose le changer. Avec des certificats, chaque routeur a **sa** clé, et l'on en exclut un sans toucher aux dix-neuf autres.

::: info
Les détails d'IPsec ont leur propre livre dans cette collection. Ici, nous regardons le côté certificats, et nous recopions le reste.
:::

### Un profil de plus

Nos routeurs, des Cisco, préfèrent les clés RSA. Pas de problème : l'émettrice a une clé à courbe elliptique, mais elle peut signer n'importe quelle clé publique. Un profil pour eux, et le certificat que nous allons leur confier :

```console
root@srv-ac:~/ssh# cd /root/emettrice
root@srv-ac:~/emettrice# cat >> emettrice.cnf <<'FIN'

[ v3_routeur ]
basicConstraints       = critical, CA:FALSE
keyUsage               = critical, digitalSignature
extendedKeyUsage       = serverAuth, clientAuth
subjectKeyIdentifier   = hash
authorityKeyIdentifier = keyid:always
crlDistributionPoints  = URI:http://pki.combelune.example/emettrice-e1.crl
FIN
root@srv-ac:~/emettrice# openssl x509 -in emettrice.crt -noout -fingerprint -sha1
sha1 Fingerprint=FE:1F:EC:BD:95:66:FE:AD:46:23:38:2C:9A:55:BA:29:FB:D5:E2:0A
root@srv-ac:~/emettrice# cat emettrice.crt
-----BEGIN CERTIFICATE-----
MIICxTCCAkqgAwIBAgIRAJyKCBw5IBf5GWgJ86ZUvMgwCgYIKoZIzj0EAwMwTDEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAa
BgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MDgwMDAzWhcNMzIw
MTA0MDgwMDAzWjBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMTB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABGlqeOlGOdwN1UH0W4xsQgXxPAOWje6JrNK7XiZc
tSPTJvm7W2rTAi/kMsQ88nxzcSuUog34iDGxGRypck5C75thVqlFNExqHY67fyHn
5tn+1KPSwJvUJ0GBmEkQV5S5i6OB7DCB6TASBgNVHRMBAf8ECDAGAQH/AgEAMA4G
A1UdDwEB/wQEAwIBhjAdBgNVHQ4EFgQUMQLHuZeVPwp260yKiZ7b2pu025IwHwYD
VR0jBBgwFoAUXKQ8Twmy7IUrUnSrBonywKwzIScwRgYIKwYBBQUHAQEEOjA4MDYG
CCsGAQUFBzAChipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL3JhY2luZS1y
MS5jcnQwOwYDVR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5jb21iZWx1bmUuZXhh
bXBsZS9yYWNpbmUtcjEuY3JsMAoGCCqGSM49BAMDA2kAMGYCMQCOuawnZZ90SncT
l4UrbgKEbQ2WBJcRXDKee92rJCVjnYwLHRku//LqNYNJ9GkDM7oCMQCGrLowZs4Z
4+rdUXljNi7h6U4NxHjWAGyNrLi7s+OnAQne2xGZ75S4iof555Gg73w=
-----END CERTIFICATE-----
```

Notez l'empreinte SHA-1 sur un papier. Cisco l'affiche encore, à côté de MD5. Ce sont de vieilles empreintes, cassées pour qui veut fabriquer *deux* documents jumeaux, mais acceptables pour recopier et comparer celle-ci à la main.

### Le point de confiance

Chez Cisco, tout ce qui concerne une autorité se range dans un **trustpoint**, un point de confiance :

```ios
R-ALPAGE>enable
R-ALPAGE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ALPAGE(config)#crypto key generate rsa label VPN modulus 2048
The name for the keys will be: VPN
% The key modulus size is 2048 bits
% Generating 2048 bit RSA keys, keys will be non-exportable...
[OK] (elapsed time was 2 seconds)
R-ALPAGE(config)#crypto pki trustpoint COMBELUNE
R-ALPAGE(ca-trustpoint)# enrollment terminal
R-ALPAGE(ca-trustpoint)# subject-name CN=r-alpage.combelune.example,O=Fruitiere de Combelune,C=FR
R-ALPAGE(ca-trustpoint)# fqdn r-alpage.combelune.example
R-ALPAGE(ca-trustpoint)# rsakeypair VPN
R-ALPAGE(ca-trustpoint)# revocation-check crl
R-ALPAGE(ca-trustpoint)# exit
```

- `enrollment terminal` : on échangera par copier-coller ;
- `subject-name` et `fqdn` : le nom, et le SAN ;
- `rsakeypair` : la clé à utiliser ;
- `revocation-check crl` : vérifier la liste. C'est écrit, et nous allons voir si c'est vrai.

### L'ancre d'abord

```ios
R-ALPAGE(config)#crypto pki authenticate COMBELUNE
Enter the base 64 encoded CA certificate.
End with a blank line or the word "quit" on a line by itself
-----BEGIN CERTIFICATE-----
MIICxTCCAkqgAwIBAgIRAJyKCBw5IBf5GWgJ86ZUvMgwCgYIKoZIzj0EAwMwTDEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAa
BgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MDgwMDAzWhcNMzIw
MTA0MDgwMDAzWjBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMTB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABGlqeOlGOdwN1UH0W4xsQgXxPAOWje6JrNK7XiZc
tSPTJvm7W2rTAi/kMsQ88nxzcSuUog34iDGxGRypck5C75thVqlFNExqHY67fyHn
5tn+1KPSwJvUJ0GBmEkQV5S5i6OB7DCB6TASBgNVHRMBAf8ECDAGAQH/AgEAMA4G
A1UdDwEB/wQEAwIBhjAdBgNVHQ4EFgQUMQLHuZeVPwp260yKiZ7b2pu025IwHwYD
VR0jBBgwFoAUXKQ8Twmy7IUrUnSrBonywKwzIScwRgYIKwYBBQUHAQEEOjA4MDYG
CCsGAQUFBzAChipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL3JhY2luZS1y
MS5jcnQwOwYDVR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5jb21iZWx1bmUuZXhh
bXBsZS9yYWNpbmUtcjEuY3JsMAoGCCqGSM49BAMDA2kAMGYCMQCOuawnZZ90SncT
l4UrbgKEbQ2WBJcRXDKee92rJCVjnYwLHRku//LqNYNJ9GkDM7oCMQCGrLowZs4Z
4+rdUXljNi7h6U4NxHjWAGyNrLi7s+OnAQne2xGZ75S4iof555Gg73w=
-----END CERTIFICATE-----
quit
Certificate has the following attributes:
       Fingerprint MD5: AB6B5295 4F762E0A 5A46F929 87B40FFD
      Fingerprint SHA1: FE1FECBD 9566FEAD 4623382C 9A55BA29 FBD5E20A
% Do you accept this certificate? [yes/no]: yes
Trustpoint CA certificate accepted.
```

Voilà LA question. Le routeur a reçu un certificat par un chemin quelconque, et demande à un être humain : « est-ce bien votre autorité ? » Sortez le papier, comparez, **puis** répondez.

::: remember
Tapée sans regarder, cette réponse annule tout le reste. Celui qui aurait glissé sa propre autorité à cet endroit pourrait signer un faux siège. Sur un vrai réseau, on peut aussi écrire l'empreinte attendue d'avance dans la configuration, avec la commande `fingerprint` : le routeur compare tout seul.
:::

Remarquez l'ancre choisie : c'est l'**émettrice**, pas la racine. Pour Cisco, un certificat déjà accepté suffit, et l'on ne remonte pas plus haut. C'est l'autre habitude dont parlait le chapitre 27.

### La demande

```ios
R-ALPAGE(config)#crypto pki enroll COMBELUNE
% Start certificate enrollment ..
% The subject name in the certificate will include: CN=r-alpage.combelune.example,O=Fruitiere de Combelune,C=FR
Certificate Request follows:

-----BEGIN CERTIFICATE REQUEST-----
MIIC0DCCAbgCAQAwUzEjMCEGA1UEAwwaci1hbHBhZ2UuY29tYmVsdW5lLmV4YW1w
bGUxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxCzAJBgNVBAYTAkZS
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAxkW26DP5YGxUEFzRr44x
wV9Q90hz8bQxAEEbLgz/rBAjCTwaYzwq+u4tyYm2XRr2O728KYC2Cacemm/8WgGB
xBJiwMasFOvMKfduFpMeqdXmCrGwwr91pc/7HdqvwlPTxogAldmiDy5Ms0Tv/WW+
D8WGQfXeZowA0bP3uNzhLQ/2qIF72ovl5XE9bGfXeym49CQD8JnQU4S1DIi6U5H6
g075ilJ1KGVNpelhTJqeLqCuRGdfEs19eANspcryzvC/ZAE3a8ai5jV42OEX5Kyp
NSFDn2iSkKNTXWTU4E/2xswMXgeV8Pu8eBqCE+SMBB58gJ9fgshubS3gHKfx7qd+
ewIDAQABoDgwNgYJKoZIhvcNAQkOMSkwJzAlBgNVHREEHjAcghpyLWFscGFnZS5j
b21iZWx1bmUuZXhhbXBsZTANBgkqhkiG9w0BAQsFAAOCAQEAQUcGySxA1Z3NkfCf
KC2j59Dpjw6CO1OiDf85DAvykGyh1jz9W0/PN/+eSJNc9VhHKmlY1kRtOkFcUTJB
HEd6YmI35B9WmRB6dTf4ku5g3mtBgGiSxp+a78xfzeePvxzBtbgyHDBTvrKrkrUd
OYkjSn3QBG+u8kIpFvikSO+/cZZV/NDQLjBuC1u+nbSolhmtNuD0UfpioGee8ek/
pppvY7Kjnr1cRujpugkx5ekDtzo4k0V9FRUvdndnucr6bSBZzvmf1vpj6/mLB7In
sgaZIJp3+IZUom+mqABBbWErklv9FqOb0XxekJ96XD0qokAx/m7LQHfXpAf8bQs6
f3S7yA==
-----END CERTIFICATE REQUEST-----

---End - This line not part of the certificate request---
```

La clé privée reste dans le routeur. Il ne sait même pas la montrer. On signe au guichet :

```console
root@srv-ac:~/emettrice# cat > r-alpage.csr <<'FIN'
-----BEGIN CERTIFICATE REQUEST-----
MIIC0DCCAbgCAQAwUzEjMCEGA1UEAwwaci1hbHBhZ2UuY29tYmVsdW5lLmV4YW1w
bGUxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxCzAJBgNVBAYTAkZS
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAxkW26DP5YGxUEFzRr44x
wV9Q90hz8bQxAEEbLgz/rBAjCTwaYzwq+u4tyYm2XRr2O728KYC2Cacemm/8WgGB
xBJiwMasFOvMKfduFpMeqdXmCrGwwr91pc/7HdqvwlPTxogAldmiDy5Ms0Tv/WW+
D8WGQfXeZowA0bP3uNzhLQ/2qIF72ovl5XE9bGfXeym49CQD8JnQU4S1DIi6U5H6
g075ilJ1KGVNpelhTJqeLqCuRGdfEs19eANspcryzvC/ZAE3a8ai5jV42OEX5Kyp
NSFDn2iSkKNTXWTU4E/2xswMXgeV8Pu8eBqCE+SMBB58gJ9fgshubS3gHKfx7qd+
ewIDAQABoDgwNgYJKoZIhvcNAQkOMSkwJzAlBgNVHREEHjAcghpyLWFscGFnZS5j
b21iZWx1bmUuZXhhbXBsZTANBgkqhkiG9w0BAQsFAAOCAQEAQUcGySxA1Z3NkfCf
KC2j59Dpjw6CO1OiDf85DAvykGyh1jz9W0/PN/+eSJNc9VhHKmlY1kRtOkFcUTJB
HEd6YmI35B9WmRB6dTf4ku5g3mtBgGiSxp+a78xfzeePvxzBtbgyHDBTvrKrkrUd
OYkjSn3QBG+u8kIpFvikSO+/cZZV/NDQLjBuC1u+nbSolhmtNuD0UfpioGee8ek/
pppvY7Kjnr1cRujpugkx5ekDtzo4k0V9FRUvdndnucr6bSBZzvmf1vpj6/mLB7In
sgaZIJp3+IZUom+mqABBbWErklv9FqOb0XxekJ96XD0qokAx/m7LQHfXpAf8bQs6
f3S7yA==
-----END CERTIFICATE REQUEST-----
FIN
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -batch -notext -passin file:private/phrase -extensions v3_routeur -days 365 -in r-alpage.csr -out r-alpage.crt 2>&1 | grep -E "commonName|updated"
commonName            :ASN.1 12:'r-alpage.combelune.example'
Database updated
root@srv-ac:~/emettrice# cat r-alpage.crt
-----BEGIN CERTIFICATE-----
MIIDdzCCAv2gAwIBAgIUXuenlmmn35zvNVcy57Cd3gieDjswCgYIKoZIzj0EAwIw
TzELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HzAdBgNVBAMMFkNvbWJlbHVuZSBFbWV0dHJpY2UgRTEwHhcNMjcwMTA1MTcwMjA3
WhcNMjgwMTA1MTcwMjA3WjBTMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRp
ZXJlIGRlIENvbWJlbHVuZTEjMCEGA1UEAwwaci1hbHBhZ2UuY29tYmVsdW5lLmV4
YW1wbGUwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQDGRbboM/lgbFQQ
XNGvjjHBX1D3SHPxtDEAQRsuDP+sECMJPBpjPCr67i3JibZdGvY7vbwpgLYJpx6a
b/xaAYHEEmLAxqwU68wp924Wkx6p1eYKsbDCv3Wlz/sd2q/CU9PGiACV2aIPLkyz
RO/9Zb4PxYZB9d5mjADRs/e43OEtD/aogXvai+XlcT1sZ9d7Kbj0JAPwmdBThLUM
iLpTkfqDTvmKUnUoZU2l6WFMmp4uoK5EZ18SzX14A2ylyvLO8L9kATdrxqLmNXjY
4RfkrKk1IUOfaJKQo1NdZNTgT/bGzAxeB5Xw+7x4GoIT5IwEHnyAn1+CyG5tLeAc
p/Hup357AgMBAAGjgecwgeQwDAYDVR0TAQH/BAIwADAOBgNVHQ8BAf8EBAMCB4Aw
HQYDVR0lBBYwFAYIKwYBBQUHAwEGCCsGAQUFBwMCMB0GA1UdDgQWBBS3lp8SgTao
p6yRUnlhMzWCqSXAuDAfBgNVHSMEGDAWgBQxAse5l5U/CnbrTIqJntvam7TbkjA+
BgNVHR8ENzA1MDOgMaAvhi1odHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL2Vt
ZXR0cmljZS1lMS5jcmwwJQYDVR0RBB4wHIIaci1hbHBhZ2UuY29tYmVsdW5lLmV4
YW1wbGUwCgYIKoZIzj0EAwIDaAAwZQIxAKuP9mAMpGvmTGBYbbhpy9uD6yxHaEmP
QZrq3TmLZtiQvwacFZP1ZeQ9mVAn57WEuAIwBZKX0GvCf2cEZZ9S5E5TGXV6ifTJ
zWSaEfr0CwyCXNAsXqQopw13tvTEGFHAoYoh
-----END CERTIFICATE-----
```

```ios
R-ALPAGE(config)#crypto pki import COMBELUNE certificate
Enter the base 64 encoded certificate.
End with a blank line or the word "quit" on a line by itself
-----BEGIN CERTIFICATE-----
MIIDdzCCAv2gAwIBAgIUXuenlmmn35zvNVcy57Cd3gieDjswCgYIKoZIzj0EAwIw
TzELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HzAdBgNVBAMMFkNvbWJlbHVuZSBFbWV0dHJpY2UgRTEwHhcNMjcwMTA1MTcwMjA3
WhcNMjgwMTA1MTcwMjA3WjBTMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRp
ZXJlIGRlIENvbWJlbHVuZTEjMCEGA1UEAwwaci1hbHBhZ2UuY29tYmVsdW5lLmV4
YW1wbGUwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQDGRbboM/lgbFQQ
XNGvjjHBX1D3SHPxtDEAQRsuDP+sECMJPBpjPCr67i3JibZdGvY7vbwpgLYJpx6a
b/xaAYHEEmLAxqwU68wp924Wkx6p1eYKsbDCv3Wlz/sd2q/CU9PGiACV2aIPLkyz
RO/9Zb4PxYZB9d5mjADRs/e43OEtD/aogXvai+XlcT1sZ9d7Kbj0JAPwmdBThLUM
iLpTkfqDTvmKUnUoZU2l6WFMmp4uoK5EZ18SzX14A2ylyvLO8L9kATdrxqLmNXjY
4RfkrKk1IUOfaJKQo1NdZNTgT/bGzAxeB5Xw+7x4GoIT5IwEHnyAn1+CyG5tLeAc
p/Hup357AgMBAAGjgecwgeQwDAYDVR0TAQH/BAIwADAOBgNVHQ8BAf8EBAMCB4Aw
HQYDVR0lBBYwFAYIKwYBBQUHAwEGCCsGAQUFBwMCMB0GA1UdDgQWBBS3lp8SgTao
p6yRUnlhMzWCqSXAuDAfBgNVHSMEGDAWgBQxAse5l5U/CnbrTIqJntvam7TbkjA+
BgNVHR8ENzA1MDOgMaAvhi1odHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL2Vt
ZXR0cmljZS1lMS5jcmwwJQYDVR0RBB4wHIIaci1hbHBhZ2UuY29tYmVsdW5lLmV4
YW1wbGUwCgYIKoZIzj0EAwIDaAAwZQIxAKuP9mAMpGvmTGBYbbhpy9uD6yxHaEmP
QZrq3TmLZtiQvwacFZP1ZeQ9mVAn57WEuAIwBZKX0GvCf2cEZZ9S5E5TGXV6ifTJ
zWSaEfr0CwyCXNAsXqQopw13tvTEGFHAoYoh
-----END CERTIFICATE-----
quit
% Router Certificate successfully imported
```

```ios
R-ALPAGE(config)#end
*Jan  5 17:02:07.692: %SYS-5-CONFIG_I: Configured from console by console
R-ALPAGE#show crypto pki certificates COMBELUNE verbose
Certificate
  Status: Available
  Version: 3
  Certificate Serial Number: 5ee7a79669a7df9cef355732e7b09dde089e0e3b
  Certificate Usage: General Purpose
  Issuer:
    c=fr
    o=fruitiere de combelune
    cn=combelune emettrice e1
  Subject:
    c=fr
    o=fruitiere de combelune
    cn=r-alpage.combelune.example
  CRL Distribution Points:
    http://pki.combelune.example/emettrice-e1.crl
  Validity Date:
    start date: 17:02:07 GMT Jan 5 2027
    end date: 17:02:07 GMT Jan 5 2028
  Subject Key Info:
    Public Key Algorithm: rsaEncryption
  Signature Algorithm: ecdsa-with-SHA256
  Fingerprint MD5: 26B91BE2 38A0B784 8ABF6DFC 08444A6D
  Fingerprint SHA1: 963F7CA5 2A97B825 24BE0EDD CAEB87DC ADF30D6F
  X509v3 extensions:
    X509v3 Key Usage:
      digitalSignature
    X509v3 Subject Key ID: B7:96:9F:12:81:36:A8:A7:AC:91:52:79:61:33:35:82:A9:25:C0:B8
  Associated Trustpoints: COMBELUNE
CA Certificate
  Status: Available
  Version: 3
  Certificate Serial Number: 9c8a081c392017f9196809f3a654bcc8
  Certificate Usage: Not Set
  Issuer:
    c=fr
    o=fruitiere de combelune
    cn=combelune racine r1
  Subject:
    c=fr
    o=fruitiere de combelune
    cn=combelune emettrice e1
  CRL Distribution Points:
    http://pki.combelune.example/racine-r1.crl
  Validity Date:
    start date: 08:00:03 GMT Jan 5 2027
    end date: 08:00:03 GMT Jan 4 2032
  Subject Key Info:
    Public Key Algorithm: id-ecPublicKey
  Signature Algorithm: ecdsa-with-SHA384
  Fingerprint MD5: AB6B5295 4F762E0A 5A46F929 87B40FFD
  Fingerprint SHA1: FE1FECBD 9566FEAD 4623382C 9A55BA29 FBD5E20A
  X509v3 extensions:
    X509v3 Key Usage:
      digitalSignature
      keyCertSign
      cRLSign
    X509v3 Subject Key ID: 31:02:C7:B9:97:95:3F:0A:76:EB:4C:8A:89:9E:DB:DA:9B:B4:DB:92
  Associated Trustpoints: COMBELUNE
```

::: info
Un vrai routeur pose davantage de questions au moment d'`enroll` : faut-il inclure son numéro de série, une adresse IP ? Répondez non, sauf si votre autorité l'exige : une adresse finit toujours par changer.
:::

### Le même travail au siège

Mêmes commandes, un autre nom :

```ios
R-COMBELUNE>enable
R-COMBELUNE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-COMBELUNE(config)#crypto key generate rsa label VPN modulus 2048
The name for the keys will be: VPN
% The key modulus size is 2048 bits
% Generating 2048 bit RSA keys, keys will be non-exportable...
[OK] (elapsed time was 2 seconds)
R-COMBELUNE(config)#crypto pki trustpoint COMBELUNE
R-COMBELUNE(ca-trustpoint)# enrollment terminal
R-COMBELUNE(ca-trustpoint)# subject-name CN=r-combelune.combelune.example,O=Fruitiere de Combelune,C=FR
R-COMBELUNE(ca-trustpoint)# fqdn r-combelune.combelune.example
R-COMBELUNE(ca-trustpoint)# rsakeypair VPN
R-COMBELUNE(ca-trustpoint)# revocation-check crl
R-COMBELUNE(ca-trustpoint)# exit
```

```ios
R-COMBELUNE(config)#crypto pki authenticate COMBELUNE
Enter the base 64 encoded CA certificate.
End with a blank line or the word "quit" on a line by itself
-----BEGIN CERTIFICATE-----
MIICxTCCAkqgAwIBAgIRAJyKCBw5IBf5GWgJ86ZUvMgwCgYIKoZIzj0EAwMwTDEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAa
BgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MDgwMDAzWhcNMzIw
MTA0MDgwMDAzWjBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMTB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABGlqeOlGOdwN1UH0W4xsQgXxPAOWje6JrNK7XiZc
tSPTJvm7W2rTAi/kMsQ88nxzcSuUog34iDGxGRypck5C75thVqlFNExqHY67fyHn
5tn+1KPSwJvUJ0GBmEkQV5S5i6OB7DCB6TASBgNVHRMBAf8ECDAGAQH/AgEAMA4G
A1UdDwEB/wQEAwIBhjAdBgNVHQ4EFgQUMQLHuZeVPwp260yKiZ7b2pu025IwHwYD
VR0jBBgwFoAUXKQ8Twmy7IUrUnSrBonywKwzIScwRgYIKwYBBQUHAQEEOjA4MDYG
CCsGAQUFBzAChipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL3JhY2luZS1y
MS5jcnQwOwYDVR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5jb21iZWx1bmUuZXhh
bXBsZS9yYWNpbmUtcjEuY3JsMAoGCCqGSM49BAMDA2kAMGYCMQCOuawnZZ90SncT
l4UrbgKEbQ2WBJcRXDKee92rJCVjnYwLHRku//LqNYNJ9GkDM7oCMQCGrLowZs4Z
4+rdUXljNi7h6U4NxHjWAGyNrLi7s+OnAQne2xGZ75S4iof555Gg73w=
-----END CERTIFICATE-----
quit
Certificate has the following attributes:
       Fingerprint MD5: AB6B5295 4F762E0A 5A46F929 87B40FFD
      Fingerprint SHA1: FE1FECBD 9566FEAD 4623382C 9A55BA29 FBD5E20A
% Do you accept this certificate? [yes/no]: yes
Trustpoint CA certificate accepted.
```

```ios
R-COMBELUNE(config)#crypto pki enroll COMBELUNE
% Start certificate enrollment ..
% The subject name in the certificate will include: CN=r-combelune.combelune.example,O=Fruitiere de Combelune,C=FR
Certificate Request follows:

-----BEGIN CERTIFICATE REQUEST-----
MIIC1jCCAb4CAQAwVjEmMCQGA1UEAwwdci1jb21iZWx1bmUuY29tYmVsdW5lLmV4
YW1wbGUxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxCzAJBgNVBAYT
AkZSMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAtDurbBC0JxAPnV53
WZvYs9acLFEHnERPkIn/CCSL5abrh2fW7luDhG2YpxqhY5Zn4vRAZIdI8zJeyjbO
5tPg2NclZ4GJNkCRtEVrE+6niBDswUP1q5/pljoPdBO848O3gDdarK++GPfVQhrb
e50rpZFdNdGqXw4QSZImkgunh6gDqGtl9BqB3qLV5kgcArJdIAN/YQj/eV7ZKGDT
MVkx21ooWWSicyAhQYe8K7k68c+whSjmUkhf2s5mFzdvP4B/tOoTzp+ifEm5pUyC
iph2OOh5izc5/M7DAbNxiQb2loofdqPqLwbC5zpF5DzLD6MviRShWBDSdQsVME2W
6KOnCwIDAQABoDswOQYJKoZIhvcNAQkOMSwwKjAoBgNVHREEITAfgh1yLWNvbWJl
bHVuZS5jb21iZWx1bmUuZXhhbXBsZTANBgkqhkiG9w0BAQsFAAOCAQEAmQv10ZMQ
Os/uroz70tuBW5qh0xw/wyhdKuxioxhEos4nKFNonxSdzdQae01j4/8qHN3P6+w1
mqNrW2zHnvcpr7ggJDXUovGrbD92mwfkSKpH1jvBfvy0GpmPAOYubIbJBZN4WSHx
Ad/3qQdizDRVmwUHBqFEeCnle5SaRQXgbQbZU/PrMrIgLKWEDezkGlp4fVGwy9uT
RfaT0oE9EqhPYUUmM/UWPE/fk0EDdd0Pe9zi2i0gnRgR8oAqkosZu4RNNV3HAzlN
NtD/pgWtEW64bGUE/L37lgA+PrCQoslTdIkPcqX9Ct5pWbXcZMfvJEA7XeYEnv64
xf49GTX/BGsY3A==
-----END CERTIFICATE REQUEST-----

---End - This line not part of the certificate request---
```

```console
root@srv-ac:~/emettrice# cat > r-combelune.csr <<'FIN'
-----BEGIN CERTIFICATE REQUEST-----
MIIC1jCCAb4CAQAwVjEmMCQGA1UEAwwdci1jb21iZWx1bmUuY29tYmVsdW5lLmV4
YW1wbGUxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxCzAJBgNVBAYT
AkZSMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAtDurbBC0JxAPnV53
WZvYs9acLFEHnERPkIn/CCSL5abrh2fW7luDhG2YpxqhY5Zn4vRAZIdI8zJeyjbO
5tPg2NclZ4GJNkCRtEVrE+6niBDswUP1q5/pljoPdBO848O3gDdarK++GPfVQhrb
e50rpZFdNdGqXw4QSZImkgunh6gDqGtl9BqB3qLV5kgcArJdIAN/YQj/eV7ZKGDT
MVkx21ooWWSicyAhQYe8K7k68c+whSjmUkhf2s5mFzdvP4B/tOoTzp+ifEm5pUyC
iph2OOh5izc5/M7DAbNxiQb2loofdqPqLwbC5zpF5DzLD6MviRShWBDSdQsVME2W
6KOnCwIDAQABoDswOQYJKoZIhvcNAQkOMSwwKjAoBgNVHREEITAfgh1yLWNvbWJl
bHVuZS5jb21iZWx1bmUuZXhhbXBsZTANBgkqhkiG9w0BAQsFAAOCAQEAmQv10ZMQ
Os/uroz70tuBW5qh0xw/wyhdKuxioxhEos4nKFNonxSdzdQae01j4/8qHN3P6+w1
mqNrW2zHnvcpr7ggJDXUovGrbD92mwfkSKpH1jvBfvy0GpmPAOYubIbJBZN4WSHx
Ad/3qQdizDRVmwUHBqFEeCnle5SaRQXgbQbZU/PrMrIgLKWEDezkGlp4fVGwy9uT
RfaT0oE9EqhPYUUmM/UWPE/fk0EDdd0Pe9zi2i0gnRgR8oAqkosZu4RNNV3HAzlN
NtD/pgWtEW64bGUE/L37lgA+PrCQoslTdIkPcqX9Ct5pWbXcZMfvJEA7XeYEnv64
xf49GTX/BGsY3A==
-----END CERTIFICATE REQUEST-----
FIN
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -batch -notext -passin file:private/phrase -extensions v3_routeur -days 365 -in r-combelune.csr -out r-combelune.crt 2>&1 | grep -E "commonName|updated"
commonName            :ASN.1 12:'r-combelune.combelune.example'
Database updated
root@srv-ac:~/emettrice# cat r-combelune.crt
-----BEGIN CERTIFICATE-----
MIIDfTCCAwOgAwIBAgIUeVqEKcoBMPwq3zyNXzcAbSBkyqwwCgYIKoZIzj0EAwIw
TzELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HzAdBgNVBAMMFkNvbWJlbHVuZSBFbWV0dHJpY2UgRTEwHhcNMjcwMTA1MTcwMjA3
WhcNMjgwMTA1MTcwMjA3WjBWMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRp
ZXJlIGRlIENvbWJlbHVuZTEmMCQGA1UEAwwdci1jb21iZWx1bmUuY29tYmVsdW5l
LmV4YW1wbGUwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQC0O6tsELQn
EA+dXndZm9iz1pwsUQecRE+Qif8IJIvlpuuHZ9buW4OEbZinGqFjlmfi9EBkh0jz
Ml7KNs7m0+DY1yVngYk2QJG0RWsT7qeIEOzBQ/Wrn+mWOg90E7zjw7eAN1qsr74Y
99VCGtt7nSulkV010apfDhBJkiaSC6eHqAOoa2X0GoHeotXmSBwCsl0gA39hCP95
XtkoYNMxWTHbWihZZKJzICFBh7wruTrxz7CFKOZSSF/azmYXN28/gH+06hPOn6J8
SbmlTIKKmHY46HmLNzn8zsMBs3GJBvaWih92o+ovBsLnOkXkPMsPoy+JFKFYENJ1
CxUwTZboo6cLAgMBAAGjgeowgecwDAYDVR0TAQH/BAIwADAOBgNVHQ8BAf8EBAMC
B4AwHQYDVR0lBBYwFAYIKwYBBQUHAwEGCCsGAQUFBwMCMB0GA1UdDgQWBBRKb8c/
rSq39JbDboULvOKK+kvA8zAfBgNVHSMEGDAWgBQxAse5l5U/CnbrTIqJntvam7Tb
kjA+BgNVHR8ENzA1MDOgMaAvhi1odHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxl
L2VtZXR0cmljZS1lMS5jcmwwKAYDVR0RBCEwH4Idci1jb21iZWx1bmUuY29tYmVs
dW5lLmV4YW1wbGUwCgYIKoZIzj0EAwIDaAAwZQIwZ0D+Tid7kyVcsn17UgXmT11j
Z7WNv2whDt4wk2MNnLrUIaXtxf6Os3tlZAz9C0jGAjEA7glI479BVsLzNs4ZsEjU
453IR0imXOyUPWrgEKGmlEGhvgUTS8hJc3592M7G5FiU
-----END CERTIFICATE-----
```

```ios
R-COMBELUNE(config)#crypto pki import COMBELUNE certificate
Enter the base 64 encoded certificate.
End with a blank line or the word "quit" on a line by itself
-----BEGIN CERTIFICATE-----
MIIDfTCCAwOgAwIBAgIUeVqEKcoBMPwq3zyNXzcAbSBkyqwwCgYIKoZIzj0EAwIw
TzELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HzAdBgNVBAMMFkNvbWJlbHVuZSBFbWV0dHJpY2UgRTEwHhcNMjcwMTA1MTcwMjA3
WhcNMjgwMTA1MTcwMjA3WjBWMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRp
ZXJlIGRlIENvbWJlbHVuZTEmMCQGA1UEAwwdci1jb21iZWx1bmUuY29tYmVsdW5l
LmV4YW1wbGUwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQC0O6tsELQn
EA+dXndZm9iz1pwsUQecRE+Qif8IJIvlpuuHZ9buW4OEbZinGqFjlmfi9EBkh0jz
Ml7KNs7m0+DY1yVngYk2QJG0RWsT7qeIEOzBQ/Wrn+mWOg90E7zjw7eAN1qsr74Y
99VCGtt7nSulkV010apfDhBJkiaSC6eHqAOoa2X0GoHeotXmSBwCsl0gA39hCP95
XtkoYNMxWTHbWihZZKJzICFBh7wruTrxz7CFKOZSSF/azmYXN28/gH+06hPOn6J8
SbmlTIKKmHY46HmLNzn8zsMBs3GJBvaWih92o+ovBsLnOkXkPMsPoy+JFKFYENJ1
CxUwTZboo6cLAgMBAAGjgeowgecwDAYDVR0TAQH/BAIwADAOBgNVHQ8BAf8EBAMC
B4AwHQYDVR0lBBYwFAYIKwYBBQUHAwEGCCsGAQUFBwMCMB0GA1UdDgQWBBRKb8c/
rSq39JbDboULvOKK+kvA8zAfBgNVHSMEGDAWgBQxAse5l5U/CnbrTIqJntvam7Tb
kjA+BgNVHR8ENzA1MDOgMaAvhi1odHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxl
L2VtZXR0cmljZS1lMS5jcmwwKAYDVR0RBCEwH4Idci1jb21iZWx1bmUuY29tYmVs
dW5lLmV4YW1wbGUwCgYIKoZIzj0EAwIDaAAwZQIwZ0D+Tid7kyVcsn17UgXmT11j
Z7WNv2whDt4wk2MNnLrUIaXtxf6Os3tlZAz9C0jGAjEA7glI479BVsLzNs4ZsEjU
453IR0imXOyUPWrgEKGmlEGhvgUTS8hJc3592M7G5FiU
-----END CERTIFICATE-----
quit
% Router Certificate successfully imported
```

Pour deux routeurs, le copier-coller passe. Pour deux cents, il existe **SCEP**, un protocole où le routeur envoie sa demande lui-même par HTTP, et revient chercher la réponse : on remplace `enrollment terminal` par `enrollment url`. Pratique, mais l'autorité doit alors décider si elle accepte les yeux fermés. On s'en sort avec un mot de passe à usage unique dans la demande. Son successeur plus sûr s'appelle **EST**.

### Le tunnel

```ios
R-ALPAGE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ALPAGE(config)#interface Loopback0
R-ALPAGE(config-if)# description Reseau du chalet
R-ALPAGE(config-if)# ip address 192.168.70.1 255.255.255.0
R-ALPAGE(config-if)# exit
R-ALPAGE(config)#ip route 192.168.50.0 255.255.255.0 203.0.113.1
R-ALPAGE(config)#ip access-list extended TUNNEL
R-ALPAGE(config-ext-nacl)# permit ip 192.168.70.0 0.0.0.255 192.168.50.0 0.0.0.255
R-ALPAGE(config-ext-nacl)# exit
R-ALPAGE(config)#crypto ikev2 proposal FORT
R-ALPAGE(config-ikev2-proposal)# encryption aes-cbc-256
R-ALPAGE(config-ikev2-proposal)# integrity sha256
R-ALPAGE(config-ikev2-proposal)# group 19
R-ALPAGE(config-ikev2-proposal)# exit
R-ALPAGE(config)#crypto ikev2 policy FORT
R-ALPAGE(config-ikev2-policy)# proposal FORT
R-ALPAGE(config-ikev2-policy)# exit
R-ALPAGE(config)#crypto ikev2 profile CERTIFICATS
R-ALPAGE(config-ikev2-profile)# match identity remote address 203.0.113.1 255.255.255.255
R-ALPAGE(config-ikev2-profile)# authentication remote rsa-sig
R-ALPAGE(config-ikev2-profile)# authentication local rsa-sig
R-ALPAGE(config-ikev2-profile)# pki trustpoint COMBELUNE
R-ALPAGE(config-ikev2-profile)# exit
R-ALPAGE(config)#crypto ipsec transform-set FORT esp-gcm 256
R-ALPAGE(cfg-crypto-trans)# mode tunnel
R-ALPAGE(cfg-crypto-trans)# exit
R-ALPAGE(config)#crypto map VPN 10 ipsec-isakmp
R-ALPAGE(config-crypto-map)# set peer 203.0.113.1
R-ALPAGE(config-crypto-map)# set transform-set FORT
R-ALPAGE(config-crypto-map)# set ikev2-profile CERTIFICATS
R-ALPAGE(config-crypto-map)# match address TUNNEL
R-ALPAGE(config-crypto-map)# exit
R-ALPAGE(config)#interface GigabitEthernet0/0
R-ALPAGE(config-if)# crypto map VPN
R-ALPAGE(config-if)#end
*Jan  5 17:02:07.692: %SYS-5-CONFIG_I: Configured from console by console
R-ALPAGE#write memory
Building configuration...
[OK]
```

```ios
R-COMBELUNE(config)#ip route 192.168.70.0 255.255.255.0 203.0.113.20
R-COMBELUNE(config)#ip access-list extended TUNNEL
R-COMBELUNE(config-ext-nacl)# permit ip 192.168.50.0 0.0.0.255 192.168.70.0 0.0.0.255
R-COMBELUNE(config-ext-nacl)# exit
R-COMBELUNE(config)#crypto ikev2 proposal FORT
R-COMBELUNE(config-ikev2-proposal)# encryption aes-cbc-256
R-COMBELUNE(config-ikev2-proposal)# integrity sha256
R-COMBELUNE(config-ikev2-proposal)# group 19
R-COMBELUNE(config-ikev2-proposal)# exit
R-COMBELUNE(config)#crypto ikev2 policy FORT
R-COMBELUNE(config-ikev2-policy)# proposal FORT
R-COMBELUNE(config-ikev2-policy)# exit
R-COMBELUNE(config)#crypto ikev2 profile CERTIFICATS
R-COMBELUNE(config-ikev2-profile)# match identity remote address 203.0.113.20 255.255.255.255
R-COMBELUNE(config-ikev2-profile)# authentication remote rsa-sig
R-COMBELUNE(config-ikev2-profile)# authentication local rsa-sig
R-COMBELUNE(config-ikev2-profile)# pki trustpoint COMBELUNE
R-COMBELUNE(config-ikev2-profile)# exit
R-COMBELUNE(config)#crypto ipsec transform-set FORT esp-gcm 256
R-COMBELUNE(cfg-crypto-trans)# mode tunnel
R-COMBELUNE(cfg-crypto-trans)# exit
R-COMBELUNE(config)#crypto map VPN 10 ipsec-isakmp
R-COMBELUNE(config-crypto-map)# set peer 203.0.113.20
R-COMBELUNE(config-crypto-map)# set transform-set FORT
R-COMBELUNE(config-crypto-map)# set ikev2-profile CERTIFICATS
R-COMBELUNE(config-crypto-map)# match address TUNNEL
R-COMBELUNE(config-crypto-map)# exit
R-COMBELUNE(config)#interface GigabitEthernet0/2
R-COMBELUNE(config-if)# crypto map VPN
R-COMBELUNE(config-if)#end
*Jan  5 17:02:07.692: %SYS-5-CONFIG_I: Configured from console by console
R-COMBELUNE#write memory
Building configuration...
[OK]
```

Trois lignes seulement nous intéressent : `authentication remote rsa-sig`, `authentication local rsa-sig` et `pki trustpoint COMBELUNE`. « Je me présente avec mon certificat, et j'exige le tien. » C'est du mTLS, sans TLS.

```console
root@pc-admin:~/atelier# ping -c 3 192.168.70.1
PING 192.168.70.1 (192.168.70.1) 56(84) bytes of data.
64 bytes from 192.168.70.1: icmp_seq=1 ttl=254 time=0.594 ms
64 bytes from 192.168.70.1: icmp_seq=2 ttl=254 time=0.088 ms
64 bytes from 192.168.70.1: icmp_seq=3 ttl=254 time=0.088 ms

--- 192.168.70.1 ping statistics ---
3 packets transmitted, 3 received, 0% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.088/0.256/0.594/0.238 ms
```

```ios
R-COMBELUNE#show crypto ikev2 sa
 IPv4 Crypto IKEv2  SA

Tunnel-id Local                 Remote                fvrf/ivrf            Status
1         203.0.113.1/500       203.0.113.20/500      none/none            READY
      Encr: AES-CBC, keysize: 256, PRF: SHA256, Hash: SHA256, DH Grp:19, Auth sign: RSA, Auth verify: RSA
      Life/Active Time: 86400/2 sec

 IPv6 Crypto IKEv2  SA
R-COMBELUNE#show crypto ipsec sa | include encaps|decaps
    #pkts encaps: 3, #pkts encrypt: 3, #pkts digest: 3
    #pkts decaps: 3, #pkts decrypt: 3, #pkts verify: 3
```

`Auth sign: RSA, Auth verify: RSA` : chacun a prouvé qu'il a sa clé. Et les compteurs montrent que les paquets sont bien passés dans le tunnel, chiffrés.

Le routeur vérifie-t-il la liste, comme promis ?

```ios
R-COMBELUNE#show crypto pki crls
CRL Issuer Name:
    C=FR,O=Fruitiere de Combelune,CN=Combelune Emettrice E1
LastUpdate: 08:02:05 GMT Jan 5 2027
NextUpdate: 08:02:05 GMT Jan 12 2027
Retrieved from CRL Distribution Point:
    http://pki.combelune.example/emettrice-e1.crl
```

Il l'a téléchargée tout seul, à l'adresse écrite dans le certificat. Bien.

### Le chalet est cambriolé

Fin de saison. Le routeur du chalet a disparu de son armoire. Vous connaissez la chanson :

```console
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -revoke r-alpage.crt -crl_reason keyCompromise -passin file:private/phrase 2>&1 | tail -n 2
Revoking Certificate 5EE7A79669A7DF9CEF355732E7B09DDE089E0E3B.
Database updated
root@srv-ac:~/emettrice# publier-crl
crlNumber=0x06
nextUpdate=Jan 12 17:02:09 2027 GMT
```

Cette fois, le serveur vérifie les révocations depuis le premier jour. On coupe la session en cours, et l'on essaie :

```ios
R-COMBELUNE#clear crypto ikev2 sa
```

```console
root@pc-admin:~/atelier# ping -c 3 192.168.70.1 | tail -n 2
3 packets transmitted, 3 received, 0% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.088/0.256/0.594/0.238 ms
```

::: question
Encore ! Mais qu'est-ce qui ne va pas, maintenant ?
:::

Relisez la liste affichée plus haut : `NextUpdate`, dans sept jours. Le routeur a une liste valable en mémoire, il ne va pas en chercher une autre. Il a raison : c'est exactement ce que nous lui avons écrit. **La date de péremption de votre CRL est aussi le délai pendant lequel vos clients ont le droit de ne rien savoir.**

On peut lui demander de se dépêcher :

```ios
R-COMBELUNE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-COMBELUNE(config)#crypto pki crl request COMBELUNE
R-COMBELUNE(config)#end
*Jan  5 17:02:11.694: %SYS-5-CONFIG_I: Configured from console by console
R-COMBELUNE#clear crypto ikev2 sa
```

```console
root@pc-admin:~/atelier# ping -c 3 192.168.70.1 | tail -n 2
3 packets transmitted, 0 received, 100% packet loss, time 2000ms
```

```ios
R-COMBELUNE#show logging | include REVOKED
*Jan  5 17:02:11.695: %PKI-3-CERTIFICATE_REVOKED: Certificate chain validation has failed. The certificate (SN: 5ee7a79669a7df9cef355732e7b09dde089e0e3b) is revoked
*Jan  5 17:02:12.696: %PKI-3-CERTIFICATE_REVOKED: Certificate chain validation has failed. The certificate (SN: 5ee7a79669a7df9cef355732e7b09dde089e0e3b) is revoked
*Jan  5 17:02:13.696: %PKI-3-CERTIFICATE_REVOKED: Certificate chain validation has failed. The certificate (SN: 5ee7a79669a7df9cef355732e7b09dde089e0e3b) is revoked
```

Dehors, et le journal dit pourquoi.

Deux réglages découlent de cette histoire. D'abord, une liste plus courte pour ce qui compte : un ou deux jours au lieu de sept. Ensuite, une ligne dans la fiche « incident » : *penser aux caches*.

::: question
À vous de jouer. Le chalet reçoit un routeur neuf. Quelles étapes de ce chapitre faut-il refaire, et lesquelles non ?
:::

Toutes celles de `R-ALPAGE`, avec une **nouvelle** clé. Aucune au siège. C'est toute la différence avec un mot de passe partagé.

::: summary
- Un **trustpoint** réunit une autorité, une clé, un nom et une règle de révocation.
- `authenticate` pose la question qui fonde tout : comparez l'empreinte avant de répondre.
- `enroll` produit la demande, `import` range la réponse. SCEP et EST automatisent l'échange.
- Un client garde une CRL jusqu'à `NextUpdate`. C'est votre vrai délai de révocation.
:::

## L'autorité de Windows

Blanche a acheté un serveur Windows. Dans quelques mois, les postes du bureau seront rangés dans un **domaine**, et le prestataire a déjà glissé une phrase dans son devis : « installation d'une PKI Microsoft ». Il compte cocher une case, et créer une racine toute neuve.

Vous avez une racine. Une vraie, avec une cérémonie, un coffre et des témoins. Il n'en faut pas une deuxième.

Le rôle s'appelle **AD CS**, pour *Active Directory Certificate Services*. Bonne nouvelle : vous savez déjà tout ce qu'il fait. Seuls les noms changent.

| Chez nous, avec OpenSSL | Chez Microsoft |
|---|---|
| un profil dans `emettrice.cnf` | un **modèle** (*certificate template*) |
| `index.txt` | la base de l'autorité |
| `openssl req -new` | `certreq -new` |
| `openssl ca -in …` | `certreq -submit` |
| `/etc/ssl/certs` | le magasin `Cert:\LocalMachine\Root` |

### Deux caractères

Une autorité Microsoft s'installe sous l'une de ces deux formes :

- **autonome** (*standalone*) : elle n'a besoin de personne. Chaque demande attend qu'un humain l'approuve. C'est notre guichet ;
- **d'entreprise** (*enterprise*) : elle vit dans un domaine Active Directory. Elle connaît les machines et les personnes, et elle répond **toute seule**, selon les modèles.

La seconde est celle que l'on rencontre partout, parce qu'elle peut équiper mille postes sans une seule demande à la main. Il lui faut un domaine. Créons-le :

```powershell
PS C:\Users\Administrator> $restauration = ConvertTo-SecureString "Restaure-la-foret-1904" -AsPlainText -Force
PS C:\Users\Administrator> Install-WindowsFeature AD-Domain-Services -IncludeManagementTools | Out-Null
PS C:\Users\Administrator> Install-ADDSForest -DomainName ad.combelune.example -DomainNetbiosName COMBELUNE -SafeModeAdministratorPassword $restauration -Force | Out-Null
```

```powershell
PS C:\Users\Administrator> Get-ADDomain | Format-List DNSRoot, NetBIOSName
DNSRoot     : ad.combelune.example
NetBIOSName : COMBELUNE
```

Le serveur a redémarré, et il est devenu son propre serveur DNS. Du coup, il a oublié le reste de la maison : `srv-ac.combelune.example` ne lui dit plus rien. On lui indique à qui demander ce qu'il ne sait pas :

```powershell
PS C:\Users\Administrator> Add-DnsServerForwarder -IPAddress 192.168.60.1
PS C:\Users\Administrator> Resolve-DnsName srv-ac.combelune.example | Format-List Name, IPAddress
Name      : srv-ac.combelune.example
IPAddress : 192.168.60.10
```

::: info
Un domaine demande bien plus que deux lignes. Le livre sur la sécurité de Windows Server lui consacre une partie entière. Ici, il ne sert que de sol à notre autorité.
:::

### Sous notre racine

```powershell
PS C:\Users\Administrator> Install-WindowsFeature ADCS-Cert-Authority -IncludeManagementTools
Success Restart Needed Exit Code      Feature Result
------- -------------- ---------      --------------
True    No             Success        {Active Directory Certificate Services}
```

La case à ne pas cocher sans réfléchir est celle du type. `EnterpriseRootCa` fabriquerait une racine de plus. Nous voulons `EnterpriseSubordinateCa`, une autorité **subordonnée** :

```powershell
PS C:\Users\Administrator> Install-AdcsCertificationAuthority -CAType EnterpriseSubordinateCa -CACommonName "Combelune Windows W1" -CADistinguishedNameSuffix "O=Fruitiere de Combelune,C=FR" -KeyLength 3072 -OutputCertRequestFile C:\w1.req -Force | Out-Null
WARNING: The Active Directory Certificate Services installation is incomplete. To complete the installation, use the request file "C:\w1.req" to obtain a certificate from the parent CA. Then, use the Certification Authority snap-in to install the certificate. To complete this procedure, right-click the node with the name of the CA, and then click Install CA Certificate. The operation completed successfully. 0x0 (WIN32: 0)
```

Lisez cet avertissement jusqu'au bout. L'installation est *incomplète*, et c'est normal : Windows a créé la clé, l'a gardée, et vous tend une demande.

```powershell
PS C:\Users\Administrator> Get-Content C:\w1.req
-----BEGIN NEW CERTIFICATE REQUEST-----
MIIDvjCCAiYCAQAwTTEdMBsGA1UEAwwUQ29tYmVsdW5lIFdpbmRvd3MgVzExHzAd
BgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxCzAJBgNVBAYTAkZSMIIBojAN
BgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEApeomnnNKbtE1CsCLUN7ZlDRF8yQ5
Lirz/rhKZs9OIXQGw7/D0bLDeTM6o0RFNtgUCdodEsV1q5OFwlYc7RZNDhEL+G6M
RF4i/6EL1kVShAUfhJeWL7XGz85t83jLYZ7BPaJ/nqRMlrqtR5C3KGeYgTGvXZzz
m3fIY8asfCacjd4nnE36ayKbRGatZbDHMoPIvkIrZBLOiW3M+cEUqSy3wl5WaowL
vUQEquUMg9kve9Jquao/TLlKI6p9yJHVe9290gq4vb+X1/Rnx7AHCsbYBmolcban
eIptb2/3auOu5zvSiZ1cCxMDdtqJ233dMDRxaIJ7X2wdMRoFzGvC5E2Cz2pDphzo
rJODhtKYjyozGqibb26Pu5TDsljLXKld1uKRJMl11WWU89FIhSh6Lk4VqNtLfRP+
4LOYPvN6DZR1MuECQFWd4ErYp2eKwwdVPR41ksBSZ8eGCxWv/T4HLzgIG55GUKbC
ZkknBMdgAZDXooJBMpEsQIsSX80HR7QztWepAgMBAAGgLDAqBgkqhkiG9w0BCQ4x
HTAbMAwGA1UdEwQFMAMBAf8wCwYDVR0PBAQDAgGGMA0GCSqGSIb3DQEBCwUAA4IB
gQArv9neWE8QkVat16/a6g4f82HavvzYSRaifMZcJ1csNmfGFLaRVm654p2eCnwS
lH+cfJmNCschJfAytfuEoquYfo1NcqlJJjJ23MI/2mW3qgsv96/ZrPh5CFJXDDn/
SthkEGpnFjUEmHOHEVvKNBww+7wUShZuIrBH7hgfQRV2mtSu2iZXtr7dSnI/V71A
ngHsJ8pXq3V3YZ/RaXVPNp2sfNgW8w+91UTEF+4wUWiFmDWpxxuhV3MnhOFHE4fn
lnb8KMcWvJag8D4NAk7UhvxRMWJmu8AXdz7wvVlwEP6ssts6fA/Hp9Q6HzPtQR+H
U0Xe8JmwXt0Y1Bvx41XrptEZx+F2sGQrCflfTG7I5DkV85/vUQgTrSBhwIhgG2tX
Tas+SXYxemrlSXFQORWbe4pPmd8tJP/Ra+QOwjoDB88hVw+ZfilzMciDslCxOrE/
5gJoXGe6Z+uc52zyuBzw01lnf8VgjD6sKcUXjXtJHdRXz3EzpDQumQHOOe0r8VmU
WjI=
-----END NEW CERTIFICATE REQUEST-----
```

La suite, vous l'avez déjà faite trois fois. Clé USB, cave, phrase de passe, profil d'une émettrice :

```console
root@ac-racine:~/racine2# cd /root/racine2
root@ac-racine:~/racine2# cat > w1.req <<'FIN'
-----BEGIN NEW CERTIFICATE REQUEST-----
MIIDvjCCAiYCAQAwTTEdMBsGA1UEAwwUQ29tYmVsdW5lIFdpbmRvd3MgVzExHzAd
BgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxCzAJBgNVBAYTAkZSMIIBojAN
BgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEApeomnnNKbtE1CsCLUN7ZlDRF8yQ5
Lirz/rhKZs9OIXQGw7/D0bLDeTM6o0RFNtgUCdodEsV1q5OFwlYc7RZNDhEL+G6M
RF4i/6EL1kVShAUfhJeWL7XGz85t83jLYZ7BPaJ/nqRMlrqtR5C3KGeYgTGvXZzz
m3fIY8asfCacjd4nnE36ayKbRGatZbDHMoPIvkIrZBLOiW3M+cEUqSy3wl5WaowL
vUQEquUMg9kve9Jquao/TLlKI6p9yJHVe9290gq4vb+X1/Rnx7AHCsbYBmolcban
eIptb2/3auOu5zvSiZ1cCxMDdtqJ233dMDRxaIJ7X2wdMRoFzGvC5E2Cz2pDphzo
rJODhtKYjyozGqibb26Pu5TDsljLXKld1uKRJMl11WWU89FIhSh6Lk4VqNtLfRP+
4LOYPvN6DZR1MuECQFWd4ErYp2eKwwdVPR41ksBSZ8eGCxWv/T4HLzgIG55GUKbC
ZkknBMdgAZDXooJBMpEsQIsSX80HR7QztWepAgMBAAGgLDAqBgkqhkiG9w0BCQ4x
HTAbMAwGA1UdEwQFMAMBAf8wCwYDVR0PBAQDAgGGMA0GCSqGSIb3DQEBCwUAA4IB
gQArv9neWE8QkVat16/a6g4f82HavvzYSRaifMZcJ1csNmfGFLaRVm654p2eCnwS
lH+cfJmNCschJfAytfuEoquYfo1NcqlJJjJ23MI/2mW3qgsv96/ZrPh5CFJXDDn/
SthkEGpnFjUEmHOHEVvKNBww+7wUShZuIrBH7hgfQRV2mtSu2iZXtr7dSnI/V71A
ngHsJ8pXq3V3YZ/RaXVPNp2sfNgW8w+91UTEF+4wUWiFmDWpxxuhV3MnhOFHE4fn
lnb8KMcWvJag8D4NAk7UhvxRMWJmu8AXdz7wvVlwEP6ssts6fA/Hp9Q6HzPtQR+H
U0Xe8JmwXt0Y1Bvx41XrptEZx+F2sGQrCflfTG7I5DkV85/vUQgTrSBhwIhgG2tX
Tas+SXYxemrlSXFQORWbe4pPmd8tJP/Ra+QOwjoDB88hVw+ZfilzMciDslCxOrE/
5gJoXGe6Z+uc52zyuBzw01lnf8VgjD6sKcUXjXtJHdRXz3EzpDQumQHOOe0r8VmU
WjI=
-----END NEW CERTIFICATE REQUEST-----
FIN
root@ac-racine:~/racine2# openssl ca -config racine.cnf -extensions v3_emettrice -days 1825 -in w1.req -out w1.crt -notext -batch
Using configuration from racine.cnf
Enter pass phrase for /root/racine2/private/racine.key:
Check that the request matches the signature
Signature ok
The Subject's Distinguished Name is as follows
commonName            :ASN.1 12:'Combelune Windows W1'
organizationName      :ASN.1 12:'Fruitiere de Combelune'
countryName           :PRINTABLE:'FR'
Certificate is to be certified until Jan  4 17:03:14 2032 GMT (1825 days)

Write out database with 1 new entries
Database updated
```

```console
root@ac-racine:~/racine2# cat w1.crt
-----BEGIN CERTIFICATE-----
MIID8DCCA3agAwIBAgIRALDKNEvePYXcpS/AdpJhRBYwCgYIKoZIzj0EAwMwTDEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAa
BgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjIwHhcNMjcwMTA1MTcwMzE0WhcNMzIw
MTA0MTcwMzE0WjBNMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEdMBsGA1UEAwwUQ29tYmVsdW5lIFdpbmRvd3MgVzEwggGiMA0G
CSqGSIb3DQEBAQUAA4IBjwAwggGKAoIBgQCl6iaec0pu0TUKwItQ3tmUNEXzJDku
KvP+uEpmz04hdAbDv8PRssN5MzqjREU22BQJ2h0SxXWrk4XCVhztFk0OEQv4boxE
XiL/oQvWRVKEBR+El5YvtcbPzm3zeMthnsE9on+epEyWuq1HkLcoZ5iBMa9dnPOb
d8hjxqx8JpyN3iecTfprIptEZq1lsMcyg8i+QitkEs6Jbcz5wRSpLLfCXlZqjAu9
RASq5QyD2S970mq5qj9MuUojqn3IkdV73b3SCri9v5fX9GfHsAcKxtgGaiVxtqd4
im1vb/dq467nO9KJnVwLEwN22onbfd0wNHFogntfbB0xGgXMa8LkTYLPakOmHOis
k4OG0piPKjMaqJtvbo+7lMOyWMtcqV3W4pEkyXXVZZTz0UiFKHouThWo20t9E/7g
s5g+83oNlHUy4QJAVZ3gStinZ4rDB1U9HjWSwFJnx4YLFa/9PgcvOAgbnkZQpsJm
SScEx2ABkNeigkEykSxAixJfzQdHtDO1Z6kCAwEAAaOB7DCB6TASBgNVHRMBAf8E
CDAGAQH/AgEAMA4GA1UdDwEB/wQEAwIBhjAdBgNVHQ4EFgQUUnswvMmBC6lyYrPy
PItXcYUHeUUwHwYDVR0jBBgwFoAUuqcsRynYfbrW3WggnaqsXSYfdRswRgYIKwYB
BQUHAQEEOjA4MDYGCCsGAQUFBzAChipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFt
cGxlL3JhY2luZS1yMi5jcnQwOwYDVR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5j
b21iZWx1bmUuZXhhbXBsZS9yYWNpbmUtcjIuY3JsMAoGCCqGSM49BAMDA2gAMGUC
MQD2JK3cWyC2WlSy9uYsnWE3RiFlV1Qg4FKA4JH7/7fFS3ynA4AyovOu65Jcs8TQ
FegCMDnpRLqCTxA0CQBqjcPnNs2xgM40VrF0NNvLRWYhYxotUCTHfagXAjIfZFGW
uqHwUQ==
-----END CERTIFICATE-----
```

Retour sur le serveur Windows :

```powershell
PS C:\Users\Administrator> Set-Content C:\w1.crt '-----BEGIN CERTIFICATE-----
>> MIID8DCCA3agAwIBAgIRALDKNEvePYXcpS/AdpJhRBYwCgYIKoZIzj0EAwMwTDEL
>> MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAa
>> BgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjIwHhcNMjcwMTA1MTcwMzE0WhcNMzIw
>> MTA0MTcwMzE0WjBNMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
>> IENvbWJlbHVuZTEdMBsGA1UEAwwUQ29tYmVsdW5lIFdpbmRvd3MgVzEwggGiMA0G
>> CSqGSIb3DQEBAQUAA4IBjwAwggGKAoIBgQCl6iaec0pu0TUKwItQ3tmUNEXzJDku
>> KvP+uEpmz04hdAbDv8PRssN5MzqjREU22BQJ2h0SxXWrk4XCVhztFk0OEQv4boxE
>> XiL/oQvWRVKEBR+El5YvtcbPzm3zeMthnsE9on+epEyWuq1HkLcoZ5iBMa9dnPOb
>> d8hjxqx8JpyN3iecTfprIptEZq1lsMcyg8i+QitkEs6Jbcz5wRSpLLfCXlZqjAu9
>> RASq5QyD2S970mq5qj9MuUojqn3IkdV73b3SCri9v5fX9GfHsAcKxtgGaiVxtqd4
>> im1vb/dq467nO9KJnVwLEwN22onbfd0wNHFogntfbB0xGgXMa8LkTYLPakOmHOis
>> k4OG0piPKjMaqJtvbo+7lMOyWMtcqV3W4pEkyXXVZZTz0UiFKHouThWo20t9E/7g
>> s5g+83oNlHUy4QJAVZ3gStinZ4rDB1U9HjWSwFJnx4YLFa/9PgcvOAgbnkZQpsJm
>> SScEx2ABkNeigkEykSxAixJfzQdHtDO1Z6kCAwEAAaOB7DCB6TASBgNVHRMBAf8E
>> CDAGAQH/AgEAMA4GA1UdDwEB/wQEAwIBhjAdBgNVHQ4EFgQUUnswvMmBC6lyYrPy
>> PItXcYUHeUUwHwYDVR0jBBgwFoAUuqcsRynYfbrW3WggnaqsXSYfdRswRgYIKwYB
>> BQUHAQEEOjA4MDYGCCsGAQUFBzAChipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFt
>> cGxlL3JhY2luZS1yMi5jcnQwOwYDVR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5j
>> b21iZWx1bmUuZXhhbXBsZS9yYWNpbmUtcjIuY3JsMAoGCCqGSM49BAMDA2gAMGUC
>> MQD2JK3cWyC2WlSy9uYsnWE3RiFlV1Qg4FKA4JH7/7fFS3ynA4AyovOu65Jcs8TQ
>> FegCMDnpRLqCTxA0CQBqjcPnNs2xgM40VrF0NNvLRWYhYxotUCTHfagXAjIfZFGW
>> uqHwUQ==
>> -----END CERTIFICATE-----'
PS C:\Users\Administrator> certutil -installcert C:\w1.crt
CertUtil: -installCert command FAILED: 0x800b0109 (-2146762487 CERT_E_UNTRUSTEDROOT)
CertUtil: A certificate chain processed, but terminated in a root certificate which is not trusted by the trust provider.
```

::: question
Refusé ? Nous venons pourtant de le signer !
:::

Et par qui ? Par la racine R2, que ce serveur n'a jamais vue. Il fait son métier : il remonte la chaîne, et tombe sur une inconnue. On lui apporte l'ancre d'abord, copiée depuis `SRV-AC` :

```console
root@srv-ac:~/emettrice# cat /root/releve/racine-r2.crt
-----BEGIN CERTIFICATE-----
MIICGjCCAZ+gAwIBAgIUBOBJM+gwJ2LEKDGAGkgLkMPLFbYwCgYIKoZIzj0EAwMw
TDELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HDAaBgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjIwHhcNMjcwMTA1MDgwMjA3WhcN
NDYxMjMxMDgwMjA3WjBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJl
IGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMjB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABExJbqHr9Xl+cAg+TD122lCreCD7oGG7RgyA2r5o
SgUjEH9xfz7zCiOc8rgFlz1jS5zSTIsc92m7Nw7OuhDwClFd06pcuivJHBt65pi+
X0sHneFooKYwSvG0nWezEdDqbqNCMEAwDwYDVR0TAQH/BAUwAwEB/zAOBgNVHQ8B
Af8EBAMCAQYwHQYDVR0OBBYEFLqnLEcp2H261t1oIJ2qrF0mH3UbMAoGCCqGSM49
BAMDA2kAMGYCMQD7yTgEwudUKhaC/DwSH8jkhdFppnMboT1ovoQYRFZQ95ExQags
0oSu25qufLavHqYCMQDSM/QvY4eiwe474OBqbPFc8Qw9TwhV4LwjYyhC6B8p7rhf
QkSWyunVJjebMwhvtXM=
-----END CERTIFICATE-----
```

```powershell
PS C:\Users\Administrator> Set-Content C:\racine-r2.crt '-----BEGIN CERTIFICATE-----
>> MIICGjCCAZ+gAwIBAgIUBOBJM+gwJ2LEKDGAGkgLkMPLFbYwCgYIKoZIzj0EAwMw
>> TDELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
>> HDAaBgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjIwHhcNMjcwMTA1MDgwMjA3WhcN
>> NDYxMjMxMDgwMjA3WjBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJl
>> IGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMjB2MBAG
>> ByqGSM49AgEGBSuBBAAiA2IABExJbqHr9Xl+cAg+TD122lCreCD7oGG7RgyA2r5o
>> SgUjEH9xfz7zCiOc8rgFlz1jS5zSTIsc92m7Nw7OuhDwClFd06pcuivJHBt65pi+
>> X0sHneFooKYwSvG0nWezEdDqbqNCMEAwDwYDVR0TAQH/BAUwAwEB/zAOBgNVHQ8B
>> Af8EBAMCAQYwHQYDVR0OBBYEFLqnLEcp2H261t1oIJ2qrF0mH3UbMAoGCCqGSM49
>> BAMDA2kAMGYCMQD7yTgEwudUKhaC/DwSH8jkhdFppnMboT1ovoQYRFZQ95ExQags
>> 0oSu25qufLavHqYCMQDSM/QvY4eiwe474OBqbPFc8Qw9TwhV4LwjYyhC6B8p7rhf
>> QkSWyunVJjebMwhvtXM=
>> -----END CERTIFICATE-----'
PS C:\Users\Administrator> certutil -addstore Root C:\racine-r2.crt
Root "Trusted Root Certification Authorities"
Signature matches Public Key
Certificate "Combelune Racine R2" added to store.
CertUtil: -addstore command completed successfully.
PS C:\Users\Administrator> certutil -installcert C:\w1.crt
CertUtil: -installCert command completed successfully.
```

::: remember
Une autorité d'entreprise Microsoft n'a pas à être une racine. Placée sous la vôtre, elle hérite de la confiance déjà installée, et vous pourrez la révoquer.
:::

### Demander un certificat

```powershell
PS C:\Users\Administrator> Get-Service CertSvc
Status   Name               DisplayName
------   ----               -----------
Running  CertSvc            CertSvc
PS C:\Users\Administrator> Get-CATemplate | Format-Table Name
Name
----
WebServer
User
ComputerSigned
SmartcardLogonV2
```

Chaque nom de la liste est un modèle. `WebServer` convient pour un serveur. La demande se prépare dans un petit fichier de politique, l'équivalent de notre fichier `.cnf` :

```powershell
PS C:\Users\Administrator> @'
>> [Version]
>> Signature = "$Windows NT$"
>> [NewRequest]
>> Subject = "CN=srv-domaine.ad.combelune.example"
>> KeyAlgorithm = RSA
>> KeyLength = 2048
>> HashAlgorithm = SHA256
>> MachineKeySet = TRUE
>> Exportable = FALSE
>> RequestType = PKCS10
>> [Extensions]
>> 2.5.29.17 = "{text}"
>> _continue_ = "dns=srv-domaine.ad.combelune.example&"
>> '@ | Set-Content C:\demande.inf
PS C:\Users\Administrator> certreq -new C:\demande.inf C:\demande.req
CertReq: Request Created
```

`2.5.29.17` est le numéro officiel du SAN : Windows préfère ici le numéro au nom. Notez aussi `Exportable = FALSE` : nous y revenons dans une minute.

```powershell
PS C:\Users\Administrator> certreq -submit -config "SRV-DOMAINE\Combelune Windows W1" -attrib "CertificateTemplate:WebServer" C:\demande.req C:\demande.cer
RequestId: 1
RequestId: "1"
Certificate retrieved(Issued) Issued
PS C:\Users\Administrator> certreq -accept C:\demande.cer
Installed Certificate:
  Serial Number: 1e00000001e85ba51a163e490b000000000001
  Subject: CN=srv-domaine.ad.combelune.example
  NotBefore: 1/5/2027 5:03 PM
  NotAfter: 1/4/2029 5:03 PM
  Thumbprint: 6f3af1f8a54fed2625af88252f1898f1da31d51a
```

Aucun guichet, aucune question. La commande `-submit` a répondu dans la seconde, et `-accept` a réuni le certificat et sa clé dans le magasin :

```powershell
PS C:\Users\Administrator> Get-ChildItem Cert:\LocalMachine\My | Format-List Subject, Issuer, NotAfter, HasPrivateKey
Subject       : CN=srv-domaine.ad.combelune.example
Issuer        : CN=Combelune Windows W1, O=Fruitiere de Combelune, C=FR
NotAfter      : 1/4/2029 5:03:14 PM
HasPrivateKey : True
```

::: info
Sur une autorité **autonome**, `-submit` aurait répondu `Certificate request is pending: Taken Under Submission (0)`. L'administrateur l'aurait approuvée avec `certutil -resubmit 1`, et vous l'auriez retirée avec `certreq -retrieve 1`.
:::

Et la clé ? Le Faussaire, s'il ouvre une session sur ce serveur, essaiera ceci :

```powershell
PS C:\Users\Administrator> $mdp = ConvertTo-SecureString 'Etable-et-genepi' -AsPlainText -Force
PS C:\Users\Administrator> Get-ChildItem Cert:\LocalMachine\My | Export-PfxCertificate -FilePath C:\copie.pfx -Password $mdp
Export-PfxCertificate: Cannot export non-exportable private key.
```

::: warning
C'est une serrure, pas un coffre. Un administrateur de la machine muni d'un outil adapté sait contourner ce drapeau, car la clé est tout de même sur le disque. Pour une clé qui ne peut **vraiment** pas sortir, il faut du matériel : c'est le sujet du chapitre 38.
:::

### Tout le monde se comprend

Dernière vérification, sur le serveur Linux, avec les outils du début du livre :

```powershell
PS C:\Users\Administrator> Get-Content C:\demande.cer
-----BEGIN CERTIFICATE-----
MIID4TCCAkmgAwIBAgITHgAAAAHoW6UaFj5JCwAAAAAAATANBgkqhkiG9w0BAQsF
ADBNMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVu
ZTEdMBsGA1UEAwwUQ29tYmVsdW5lIFdpbmRvd3MgVzEwHhcNMjcwMTA1MTcwMzE0
WhcNMjkwMTA0MTcwMzE0WjArMSkwJwYDVQQDDCBzcnYtZG9tYWluZS5hZC5jb21i
ZWx1bmUuZXhhbXBsZTCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBANvZ
/FhNSA74EeXhnbQr8/RHAfSvsZFvFN5Vigd76SofYnCVFTN1M9XqXYklMr4l8Ena
y4yvnrxWJK9NG3HGZRk/A3kbCiT1kQ6j0ATdXoOsW8g8mFAGY+BkeefPNmCzoMu/
u16+GD5OkwJdDK1e0ynrrhjibOlhEG2GKpYsbNzSAPOr6QuwQ0IVB8k9nbd9EFTm
QH9OOaGfPyuHxcnLavbcBSWlIELKuHdow4TybpzjbQLV0n3iG93DOuA+ez/zm1Zw
bLyJoCC/OfYTBg76NHaYvVZfnO2mxr9fG/bjvSEIoMxUwa+cdUbAF38aUv1vFUnL
zB5gqhkIiW14EdELmSkCAwEAAaNcMFowCQYDVR0TBAIwADALBgNVHQ8EBAMCBaAw
EwYDVR0lBAwwCgYIKwYBBQUHAwEwKwYDVR0RBCQwIoIgc3J2LWRvbWFpbmUuYWQu
Y29tYmVsdW5lLmV4YW1wbGUwDQYJKoZIhvcNAQELBQADggGBAIBT6E+CXUrGuONk
GJzbjtcHTTQCSoQm9SMr3aS2175HS+Ny84CPEff36gA3M7GV3UGUWiInScZu9qiY
P75hZvU/8lJvcaEFy6UQNMrsuhBehHC2TmGKxYs7RzxinIRCth22akQ0au2JV7GI
uWJMsWZksTpYytb2PuqCA4xVWl0/5Ck0O/Vo8y2dmtaBFmebklKfH+DfAz4lq7Ca
5Yf/bGQc3sW3VHqW/TI+k4oeMm/PaZ8Pb3iffGnozIWcEMAC6JtTs9dOynmGHbXf
00atV3l1FwdSimEQZyii5D5o9KY65Nli95YH228FqhMd8e771S3C6H4g7xgzroty
rTZr6Dh/rClNV1K5e8mq34HqT8q1cOVviiOOHaQTYyKTca+4GA+kIhqFI0uVVtPz
pjsb6CEDX8MQG3q6xjNBmHJpFdtUA8CF7uN2J1o+XP4UEx01zsBngbdpw643Vfg4
8DNr5MRDnVqYiaSP1foZajCV/YcXJAAspC3txC31OMi3anJjdA==
-----END CERTIFICATE-----
```

```console
root@srv-ac:~/emettrice# cd /root/releve
root@srv-ac:~/releve# cat > w1.crt <<'FIN'
-----BEGIN CERTIFICATE-----
MIID8DCCA3agAwIBAgIRALDKNEvePYXcpS/AdpJhRBYwCgYIKoZIzj0EAwMwTDEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAa
BgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjIwHhcNMjcwMTA1MTcwMzE0WhcNMzIw
MTA0MTcwMzE0WjBNMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEdMBsGA1UEAwwUQ29tYmVsdW5lIFdpbmRvd3MgVzEwggGiMA0G
CSqGSIb3DQEBAQUAA4IBjwAwggGKAoIBgQCl6iaec0pu0TUKwItQ3tmUNEXzJDku
KvP+uEpmz04hdAbDv8PRssN5MzqjREU22BQJ2h0SxXWrk4XCVhztFk0OEQv4boxE
XiL/oQvWRVKEBR+El5YvtcbPzm3zeMthnsE9on+epEyWuq1HkLcoZ5iBMa9dnPOb
d8hjxqx8JpyN3iecTfprIptEZq1lsMcyg8i+QitkEs6Jbcz5wRSpLLfCXlZqjAu9
RASq5QyD2S970mq5qj9MuUojqn3IkdV73b3SCri9v5fX9GfHsAcKxtgGaiVxtqd4
im1vb/dq467nO9KJnVwLEwN22onbfd0wNHFogntfbB0xGgXMa8LkTYLPakOmHOis
k4OG0piPKjMaqJtvbo+7lMOyWMtcqV3W4pEkyXXVZZTz0UiFKHouThWo20t9E/7g
s5g+83oNlHUy4QJAVZ3gStinZ4rDB1U9HjWSwFJnx4YLFa/9PgcvOAgbnkZQpsJm
SScEx2ABkNeigkEykSxAixJfzQdHtDO1Z6kCAwEAAaOB7DCB6TASBgNVHRMBAf8E
CDAGAQH/AgEAMA4GA1UdDwEB/wQEAwIBhjAdBgNVHQ4EFgQUUnswvMmBC6lyYrPy
PItXcYUHeUUwHwYDVR0jBBgwFoAUuqcsRynYfbrW3WggnaqsXSYfdRswRgYIKwYB
BQUHAQEEOjA4MDYGCCsGAQUFBzAChipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFt
cGxlL3JhY2luZS1yMi5jcnQwOwYDVR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5j
b21iZWx1bmUuZXhhbXBsZS9yYWNpbmUtcjIuY3JsMAoGCCqGSM49BAMDA2gAMGUC
MQD2JK3cWyC2WlSy9uYsnWE3RiFlV1Qg4FKA4JH7/7fFS3ynA4AyovOu65Jcs8TQ
FegCMDnpRLqCTxA0CQBqjcPnNs2xgM40VrF0NNvLRWYhYxotUCTHfagXAjIfZFGW
uqHwUQ==
-----END CERTIFICATE-----
FIN
root@srv-ac:~/releve# cat > domaine.crt <<'FIN'
-----BEGIN CERTIFICATE-----
MIID4TCCAkmgAwIBAgITHgAAAAHoW6UaFj5JCwAAAAAAATANBgkqhkiG9w0BAQsF
ADBNMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVu
ZTEdMBsGA1UEAwwUQ29tYmVsdW5lIFdpbmRvd3MgVzEwHhcNMjcwMTA1MTcwMzE0
WhcNMjkwMTA0MTcwMzE0WjArMSkwJwYDVQQDDCBzcnYtZG9tYWluZS5hZC5jb21i
ZWx1bmUuZXhhbXBsZTCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBANvZ
/FhNSA74EeXhnbQr8/RHAfSvsZFvFN5Vigd76SofYnCVFTN1M9XqXYklMr4l8Ena
y4yvnrxWJK9NG3HGZRk/A3kbCiT1kQ6j0ATdXoOsW8g8mFAGY+BkeefPNmCzoMu/
u16+GD5OkwJdDK1e0ynrrhjibOlhEG2GKpYsbNzSAPOr6QuwQ0IVB8k9nbd9EFTm
QH9OOaGfPyuHxcnLavbcBSWlIELKuHdow4TybpzjbQLV0n3iG93DOuA+ez/zm1Zw
bLyJoCC/OfYTBg76NHaYvVZfnO2mxr9fG/bjvSEIoMxUwa+cdUbAF38aUv1vFUnL
zB5gqhkIiW14EdELmSkCAwEAAaNcMFowCQYDVR0TBAIwADALBgNVHQ8EBAMCBaAw
EwYDVR0lBAwwCgYIKwYBBQUHAwEwKwYDVR0RBCQwIoIgc3J2LWRvbWFpbmUuYWQu
Y29tYmVsdW5lLmV4YW1wbGUwDQYJKoZIhvcNAQELBQADggGBAIBT6E+CXUrGuONk
GJzbjtcHTTQCSoQm9SMr3aS2175HS+Ny84CPEff36gA3M7GV3UGUWiInScZu9qiY
P75hZvU/8lJvcaEFy6UQNMrsuhBehHC2TmGKxYs7RzxinIRCth22akQ0au2JV7GI
uWJMsWZksTpYytb2PuqCA4xVWl0/5Ck0O/Vo8y2dmtaBFmebklKfH+DfAz4lq7Ca
5Yf/bGQc3sW3VHqW/TI+k4oeMm/PaZ8Pb3iffGnozIWcEMAC6JtTs9dOynmGHbXf
00atV3l1FwdSimEQZyii5D5o9KY65Nli95YH228FqhMd8e771S3C6H4g7xgzroty
rTZr6Dh/rClNV1K5e8mq34HqT8q1cOVviiOOHaQTYyKTca+4GA+kIhqFI0uVVtPz
pjsb6CEDX8MQG3q6xjNBmHJpFdtUA8CF7uN2J1o+XP4UEx01zsBngbdpw643Vfg4
8DNr5MRDnVqYiaSP1foZajCV/YcXJAAspC3txC31OMi3anJjdA==
-----END CERTIFICATE-----
FIN
root@srv-ac:~/releve# openssl verify -no-CApath -CAfile racine-r2.crt -untrusted w1.crt -show_chain domaine.crt
domaine.crt: OK
Chain:
depth=0: CN = srv-domaine.ad.combelune.example (untrusted)
depth=1: C = FR, O = Fruitiere de Combelune, CN = Combelune Windows W1 (untrusted)
depth=2: C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R2
```

Une demande préparée par Windows, signée par Windows, sous une racine OpenSSL, vérifiée par Linux. Les normes servent à cela.

### Le modèle dangereux

Une autorité qui répond toute seule fait gagner un temps fou. À vous, et au Faussaire.

Imaginez un modèle qui réunit quatre réglages :

1. n'importe quel employé du domaine a le droit de le demander ;
2. aucune approbation n'est exigée ;
3. le certificat sert à **ouvrir une session** (`clientAuth`) ;
4. le demandeur **écrit lui-même le nom** dans sa demande.

Chacun, pris seul, a une bonne raison d'exister. Ensemble, ils permettent à un stagiaire de demander un certificat au nom de l'administrateur du domaine, et de l'obtenir. Aucun mot de passe volé, aucun virus. Les spécialistes ont baptisé ce cas **ESC1**, le premier d'une longue liste publiée en 2021 par des chercheurs de SpecterOps.

::: remember
La question à poser devant chaque modèle : **qui choisit le nom écrit dans le certificat ?** Si c'est le demandeur, quelqu'un doit relire.
:::

Souvenez-vous du petit chef, au chapitre 14 : il demandait une couronne, et notre profil lui a rendu un badge. Un modèle est un guichet sans guichetier.

::: audit
- Quelle est la liste des modèles **publiés**, et à quoi sert chacun ? On retire ceux dont personne ne se souvient.
- Pour chacun : qui peut le demander, qui choisit le nom, qui approuve ?
- Le serveur AD CS est-il protégé comme un contrôleur de domaine ? Qui le tient peut devenir n'importe qui.
- La liste de révocation est-elle publiée à une adresse que les machines **hors du domaine** savent lire ? Par défaut, une partie des adresses est en LDAP.
:::

::: question
À vous de jouer. Le prestataire insiste : « Une racine Microsoft, c'est plus simple, tout le domaine lui fait confiance automatiquement. » Que répondez-vous ?
:::

Que notre racine peut l'être aussi : un administrateur la publie une fois dans le domaine, et chaque poste la reçoit. Et que le jour où le serveur Windows sera compromis, nous révoquerons une émettrice, au lieu de changer toutes les ancres de la maison.

::: summary
- **AD CS** est la PKI de Microsoft. Un **modèle** y joue le rôle d'un profil.
- Installez-la **sous** votre racine hors ligne : type `EnterpriseSubordinateCa`, demande signée, puis `certutil -installcert`.
- `certreq -new`, `-submit`, `-accept` : préparer, soumettre, ranger.
- Une clé non exportable gêne le voleur, sans l'arrêter.
- Un modèle ouvert à tous, sans relecture, où l'on choisit son nom et qui ouvre une session, livre le domaine entier.
:::

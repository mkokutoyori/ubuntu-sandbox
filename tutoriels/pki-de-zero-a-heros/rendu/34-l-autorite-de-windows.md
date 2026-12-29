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
BgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEA9gYYUPga5wKqyWXK07H2ZciVUMId
s8V3s5EpU8sqtLIBTpkoyBk19XiKz838wfoJz8bP7yGyXIIvtmAN4pug+YcPoy4a
yRxrCJdE4XU/JbzscB7Cy5Ia526mgm9OPyDtHfFzSHJ29CHfaekGTJqURnUH1ULM
f0OGqqVjzTYjJN3xHiLivcSZ0nrenNxXDpN/1VzH8nf+3NnvQVjwpewGGj6WALOq
rrByZMVv/I+yQ68buu0FLifOo3QJ4N9lHvDgB6m9whyiZ0ziSxtxrP/JwAHRPwA2
It6+0YyzbShm5+hmpFXKLmdbrBDoEx0PbD5okRjLrNbL9XUtsdO71xo27YdUI3n+
EfSFb0iFIpRoAtX+WJcqQjzrPkFTbbtuR+1sYdQ1+AB1s5i8ZlGdGgYjBnzkRgwX
9f758wOXOJPLP94jxqjz2LbIxC5RFNch2MJ0G8/shawP13w0fT7BELZniVHWQYSQ
Oiidgkdq1C35jodu1B/lzU8Ss6PyWeIK970RAgMBAAGgLDAqBgkqhkiG9w0BCQ4x
HTAbMAwGA1UdEwQFMAMBAf8wCwYDVR0PBAQDAgGGMA0GCSqGSIb3DQEBCwUAA4IB
gQAU5/deSx9IEOG1+9QRmBFj0Y/auXJuESf2ixH96/1gcThWWWt1ZW1wn3PVvaqT
KWOq8lY/fhe2ExSZxwCHG9ETdDxiIXRdfBV82rlrAdA0SNEv6ImOSyr1UAFyt38t
yZ1XsXFOTc1+itR67MGTQIy2KDinZD3//ZHvYfq9gBVLw7qrDlI5G8ansAOjXJw7
R+WJDEQuW42SuYbrGW7z3UnrjCTT0rVuRaaS5ocJyKnH6ioLTZyibBEUin9NyQ4k
Oy3IqobUHO5LaLTHnIy4ie85dxu1WGs8MlBS7Ux5d9L6R/jj2PRORMLEurr82PPE
KgQbb1mwE0oryNHWqodRMwV2Javr62ZZ7DmpYq3f84cHyfQpOguVwDUrSHCNLdP6
fQ50Q5idtHDT4r2eVVnW+dlcAgg5mWJV3tTh6kGNSH5jZkG6nDNwO5ce4+4bQi4N
jfqRWOUuzVXq2tm6VektS+blS7/gX/YQbU6L26noplWAftb9d55/MQgQeT7Lwp7+
SlE=
-----END NEW CERTIFICATE REQUEST-----
```

La suite, vous l'avez déjà faite trois fois. Clé USB, chalet, phrase de passe, profil d'une émettrice :

```console
root@ac-racine:~/racine2# cd /root/racine2
root@ac-racine:~/racine2# cat > w1.req <<'FIN'
-----BEGIN NEW CERTIFICATE REQUEST-----
MIIDvjCCAiYCAQAwTTEdMBsGA1UEAwwUQ29tYmVsdW5lIFdpbmRvd3MgVzExHzAd
BgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxCzAJBgNVBAYTAkZSMIIBojAN
BgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEA9gYYUPga5wKqyWXK07H2ZciVUMId
s8V3s5EpU8sqtLIBTpkoyBk19XiKz838wfoJz8bP7yGyXIIvtmAN4pug+YcPoy4a
yRxrCJdE4XU/JbzscB7Cy5Ia526mgm9OPyDtHfFzSHJ29CHfaekGTJqURnUH1ULM
f0OGqqVjzTYjJN3xHiLivcSZ0nrenNxXDpN/1VzH8nf+3NnvQVjwpewGGj6WALOq
rrByZMVv/I+yQ68buu0FLifOo3QJ4N9lHvDgB6m9whyiZ0ziSxtxrP/JwAHRPwA2
It6+0YyzbShm5+hmpFXKLmdbrBDoEx0PbD5okRjLrNbL9XUtsdO71xo27YdUI3n+
EfSFb0iFIpRoAtX+WJcqQjzrPkFTbbtuR+1sYdQ1+AB1s5i8ZlGdGgYjBnzkRgwX
9f758wOXOJPLP94jxqjz2LbIxC5RFNch2MJ0G8/shawP13w0fT7BELZniVHWQYSQ
Oiidgkdq1C35jodu1B/lzU8Ss6PyWeIK970RAgMBAAGgLDAqBgkqhkiG9w0BCQ4x
HTAbMAwGA1UdEwQFMAMBAf8wCwYDVR0PBAQDAgGGMA0GCSqGSIb3DQEBCwUAA4IB
gQAU5/deSx9IEOG1+9QRmBFj0Y/auXJuESf2ixH96/1gcThWWWt1ZW1wn3PVvaqT
KWOq8lY/fhe2ExSZxwCHG9ETdDxiIXRdfBV82rlrAdA0SNEv6ImOSyr1UAFyt38t
yZ1XsXFOTc1+itR67MGTQIy2KDinZD3//ZHvYfq9gBVLw7qrDlI5G8ansAOjXJw7
R+WJDEQuW42SuYbrGW7z3UnrjCTT0rVuRaaS5ocJyKnH6ioLTZyibBEUin9NyQ4k
Oy3IqobUHO5LaLTHnIy4ie85dxu1WGs8MlBS7Ux5d9L6R/jj2PRORMLEurr82PPE
KgQbb1mwE0oryNHWqodRMwV2Javr62ZZ7DmpYq3f84cHyfQpOguVwDUrSHCNLdP6
fQ50Q5idtHDT4r2eVVnW+dlcAgg5mWJV3tTh6kGNSH5jZkG6nDNwO5ce4+4bQi4N
jfqRWOUuzVXq2tm6VektS+blS7/gX/YQbU6L26noplWAftb9d55/MQgQeT7Lwp7+
SlE=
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
Certificate is to be certified until Jan  4 17:03:13 2032 GMT (1825 days)

Write out database with 1 new entries
Database updated
```

```console
root@ac-racine:~/racine2# cat w1.crt
-----BEGIN CERTIFICATE-----
MIID8DCCA3agAwIBAgIRAOyktf6/GqpHYSH3zkbSitEwCgYIKoZIzj0EAwMwTDEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAa
BgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjIwHhcNMjcwMTA1MTcwMzEzWhcNMzIw
MTA0MTcwMzEzWjBNMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEdMBsGA1UEAwwUQ29tYmVsdW5lIFdpbmRvd3MgVzEwggGiMA0G
CSqGSIb3DQEBAQUAA4IBjwAwggGKAoIBgQD2BhhQ+BrnAqrJZcrTsfZlyJVQwh2z
xXezkSlTyyq0sgFOmSjIGTX1eIrPzfzB+gnPxs/vIbJcgi+2YA3im6D5hw+jLhrJ
HGsIl0ThdT8lvOxwHsLLkhrnbqaCb04/IO0d8XNIcnb0Id9p6QZMmpRGdQfVQsx/
Q4aqpWPNNiMk3fEeIuK9xJnSet6c3FcOk3/VXMfyd/7c2e9BWPCl7AYaPpYAs6qu
sHJkxW/8j7JDrxu67QUuJ86jdAng32Ue8OAHqb3CHKJnTOJLG3Gs/8nAAdE/ADYi
3r7RjLNtKGbn6GakVcouZ1usEOgTHQ9sPmiRGMus1sv1dS2x07vXGjbth1Qjef4R
9IVvSIUilGgC1f5YlypCPOs+QVNtu25H7Wxh1DX4AHWzmLxmUZ0aBiMGfORGDBf1
/vnzA5c4k8s/3iPGqPPYtsjELlEU1yHYwnQbz+yFrA/XfDR9PsEQtmeJUdZBhJA6
KJ2CR2rULfmOh27UH+XNTxKzo/JZ4gr3vRECAwEAAaOB7DCB6TASBgNVHRMBAf8E
CDAGAQH/AgEAMA4GA1UdDwEB/wQEAwIBhjAdBgNVHQ4EFgQUXbocnnYFlsmigF7a
dHS6hfteX+4wHwYDVR0jBBgwFoAUT3DOQlcMWrr+FRja23HC9lIeatowRgYIKwYB
BQUHAQEEOjA4MDYGCCsGAQUFBzAChipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFt
cGxlL3JhY2luZS1yMi5jcnQwOwYDVR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5j
b21iZWx1bmUuZXhhbXBsZS9yYWNpbmUtcjIuY3JsMAoGCCqGSM49BAMDA2gAMGUC
MQC5DKu8+86QQEMfKQZiOFUTsBDWm3UcIEJd1Kga0wrS09E4Ov3qjYoT94g3TJ7k
8WgCMCGvaN+mZH7XljOeGhg7bbnqFaSXJGmS2DdZeT9AGse+eycO7LRiZoKfmRZo
cPg0Mw==
-----END CERTIFICATE-----
```

Retour sur le serveur Windows :

```powershell
PS C:\Users\Administrator> Set-Content C:\w1.crt '-----BEGIN CERTIFICATE-----
>> MIID8DCCA3agAwIBAgIRAOyktf6/GqpHYSH3zkbSitEwCgYIKoZIzj0EAwMwTDEL
>> MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAa
>> BgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjIwHhcNMjcwMTA1MTcwMzEzWhcNMzIw
>> MTA0MTcwMzEzWjBNMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
>> IENvbWJlbHVuZTEdMBsGA1UEAwwUQ29tYmVsdW5lIFdpbmRvd3MgVzEwggGiMA0G
>> CSqGSIb3DQEBAQUAA4IBjwAwggGKAoIBgQD2BhhQ+BrnAqrJZcrTsfZlyJVQwh2z
>> xXezkSlTyyq0sgFOmSjIGTX1eIrPzfzB+gnPxs/vIbJcgi+2YA3im6D5hw+jLhrJ
>> HGsIl0ThdT8lvOxwHsLLkhrnbqaCb04/IO0d8XNIcnb0Id9p6QZMmpRGdQfVQsx/
>> Q4aqpWPNNiMk3fEeIuK9xJnSet6c3FcOk3/VXMfyd/7c2e9BWPCl7AYaPpYAs6qu
>> sHJkxW/8j7JDrxu67QUuJ86jdAng32Ue8OAHqb3CHKJnTOJLG3Gs/8nAAdE/ADYi
>> 3r7RjLNtKGbn6GakVcouZ1usEOgTHQ9sPmiRGMus1sv1dS2x07vXGjbth1Qjef4R
>> 9IVvSIUilGgC1f5YlypCPOs+QVNtu25H7Wxh1DX4AHWzmLxmUZ0aBiMGfORGDBf1
>> /vnzA5c4k8s/3iPGqPPYtsjELlEU1yHYwnQbz+yFrA/XfDR9PsEQtmeJUdZBhJA6
>> KJ2CR2rULfmOh27UH+XNTxKzo/JZ4gr3vRECAwEAAaOB7DCB6TASBgNVHRMBAf8E
>> CDAGAQH/AgEAMA4GA1UdDwEB/wQEAwIBhjAdBgNVHQ4EFgQUXbocnnYFlsmigF7a
>> dHS6hfteX+4wHwYDVR0jBBgwFoAUT3DOQlcMWrr+FRja23HC9lIeatowRgYIKwYB
>> BQUHAQEEOjA4MDYGCCsGAQUFBzAChipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFt
>> cGxlL3JhY2luZS1yMi5jcnQwOwYDVR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5j
>> b21iZWx1bmUuZXhhbXBsZS9yYWNpbmUtcjIuY3JsMAoGCCqGSM49BAMDA2gAMGUC
>> MQC5DKu8+86QQEMfKQZiOFUTsBDWm3UcIEJd1Kga0wrS09E4Ov3qjYoT94g3TJ7k
>> 8WgCMCGvaN+mZH7XljOeGhg7bbnqFaSXJGmS2DdZeT9AGse+eycO7LRiZoKfmRZo
>> cPg0Mw==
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
MIICGjCCAZ+gAwIBAgIUOSckkrp3eRJumJfeARRsySAfOOUwCgYIKoZIzj0EAwMw
TDELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
HDAaBgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjIwHhcNMjcwMTA1MDgwMjA2WhcN
NDYxMjMxMDgwMjA2WjBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJl
IGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMjB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABIcN8yKPyL8UQ921DHyrp0ArUSEd5j7Cp7ok/BwS
yJ/KpS9ZkbRq0cJZCT6NTWIu3nrPcjgFYvFxyZ4Wef83kEXvf5WVlvJY4+I38kWn
7H0JqnMzU8RHgj0BNov9180k7aNCMEAwDwYDVR0TAQH/BAUwAwEB/zAOBgNVHQ8B
Af8EBAMCAQYwHQYDVR0OBBYEFE9wzkJXDFq6/hUY2ttxwvZSHmraMAoGCCqGSM49
BAMDA2kAMGYCMQD5l2piM5GrAgzhVmuyNkVgrP0MW9CY6tT565G2+iOwZhgW8Dz7
cX7lsU817Q/40aACMQCC+TjNvThfYF71tSSurRvvz7q1plC6bqLy698NM3EeZltS
SusDi+D8PJxpiYBdLck=
-----END CERTIFICATE-----
```

```powershell
PS C:\Users\Administrator> Set-Content C:\racine-r2.crt '-----BEGIN CERTIFICATE-----
>> MIICGjCCAZ+gAwIBAgIUOSckkrp3eRJumJfeARRsySAfOOUwCgYIKoZIzj0EAwMw
>> TDELMAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUx
>> HDAaBgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjIwHhcNMjcwMTA1MDgwMjA2WhcN
>> NDYxMjMxMDgwMjA2WjBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJl
>> IGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMjB2MBAG
>> ByqGSM49AgEGBSuBBAAiA2IABIcN8yKPyL8UQ921DHyrp0ArUSEd5j7Cp7ok/BwS
>> yJ/KpS9ZkbRq0cJZCT6NTWIu3nrPcjgFYvFxyZ4Wef83kEXvf5WVlvJY4+I38kWn
>> 7H0JqnMzU8RHgj0BNov9180k7aNCMEAwDwYDVR0TAQH/BAUwAwEB/zAOBgNVHQ8B
>> Af8EBAMCAQYwHQYDVR0OBBYEFE9wzkJXDFq6/hUY2ttxwvZSHmraMAoGCCqGSM49
>> BAMDA2kAMGYCMQD5l2piM5GrAgzhVmuyNkVgrP0MW9CY6tT565G2+iOwZhgW8Dz7
>> cX7lsU817Q/40aACMQCC+TjNvThfYF71tSSurRvvz7q1plC6bqLy698NM3EeZltS
>> SusDi+D8PJxpiYBdLck=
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
  Serial Number: 7b000000015c9ac54efb8a759c000000000001
  Subject: CN=srv-domaine.ad.combelune.example
  NotBefore: 1/5/2027 5:03 PM
  NotAfter: 1/4/2029 5:03 PM
  Thumbprint: 517895b6a66fc368fea5b737939080a861752bf4
```

Aucun guichet, aucune question. La commande `-submit` a répondu dans la seconde, et `-accept` a réuni le certificat et sa clé dans le magasin :

```powershell
PS C:\Users\Administrator> Get-ChildItem Cert:\LocalMachine\My | Format-List Subject, Issuer, NotAfter, HasPrivateKey
Subject       : CN=srv-domaine.ad.combelune.example
Issuer        : CN=Combelune Windows W1, O=Fruitiere de Combelune, C=FR
NotAfter      : 1/4/2029 5:03:13 PM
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
MIID4TCCAkmgAwIBAgITewAAAAFcmsVO+4p1nAAAAAAAATANBgkqhkiG9w0BAQsF
ADBNMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVu
ZTEdMBsGA1UEAwwUQ29tYmVsdW5lIFdpbmRvd3MgVzEwHhcNMjcwMTA1MTcwMzEz
WhcNMjkwMTA0MTcwMzEzWjArMSkwJwYDVQQDDCBzcnYtZG9tYWluZS5hZC5jb21i
ZWx1bmUuZXhhbXBsZTCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBAMBw
0O8chZAtxUXoeVCKueN8Y1xwWjVqOyWg34UaRaBx/B4j5yxP30aqd2j2fAFAVITx
1MWc3rT0abiNlgXriozfBRU5Cz3msyYWqBxFbBIHBsjFQVcKIn0JfJ0FZ3lEoyBi
famdL/BSu3Vm15MVdPHjIGYhVUsmMlEycpnPx0/4txYIuVylMc10m6homLKE/uJX
Y+ko2SElD2pfm5LdG0LN8U7n302lY+dV5G2BuYH9rsSdNefR0I7bWLp5bNy57FVo
SRorx1qO4R1S6fJrXL8m79Fm8c8Xv22lDtp8aOHD8/S+Ik5d6vrSaO9KofLydwkq
BiYsmdga5oFrgc+NcdUCAwEAAaNcMFowCQYDVR0TBAIwADALBgNVHQ8EBAMCBaAw
EwYDVR0lBAwwCgYIKwYBBQUHAwEwKwYDVR0RBCQwIoIgc3J2LWRvbWFpbmUuYWQu
Y29tYmVsdW5lLmV4YW1wbGUwDQYJKoZIhvcNAQELBQADggGBAB2G2QqBBx0BjYZc
9dpDGPAZ0dCHLjoihk8A5CwPFpQfHaGW4HxRBU+DZFbpjkMnjt7iwDeofTGsGXJH
ieYBKPL1HgZ03HepvUOblzjqpH2OnjrxzQnKFf1rqX/sl9slhKIs5mToiE3iEs75
tuK35Yy5LBed0I3ekgGzt/hs8ta3LZKNHEoctjrH3zB5UVCNrv2Gg82PmzqxU2G0
B9R8MKBdMqHJZKbByV6j3X4ZaLv8uc1MEATRyWIeZxQ2voBAhYzyxisrEmVI4YoW
hWMyCBRFqIN8QFB+8rv2DTSUW8kgzi+v8048f9AFAznt4f/LCsD5Ihca/xviqmkZ
Q14OJJaHgJGYurAyKELb9Vfnw8Cw/q9nBed2B/qnegIVk0cBNLY9ZbxYin71S93y
VImTTAkUPs0b5ZUoH4frKIB+xjYoH5/tjgQGF0I6guDyh3MO7mKF/S3aUe5tfxSs
k0YzJqgs65a298zSLobXmOJyUSHtRbM4xMVrnekeNK4k9Dmfpg==
-----END CERTIFICATE-----
```

```console
root@srv-ac:~/emettrice# cd /root/releve
root@srv-ac:~/releve# cat > w1.crt <<'FIN'
-----BEGIN CERTIFICATE-----
MIID8DCCA3agAwIBAgIRAOyktf6/GqpHYSH3zkbSitEwCgYIKoZIzj0EAwMwTDEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAa
BgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjIwHhcNMjcwMTA1MTcwMzEzWhcNMzIw
MTA0MTcwMzEzWjBNMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEdMBsGA1UEAwwUQ29tYmVsdW5lIFdpbmRvd3MgVzEwggGiMA0G
CSqGSIb3DQEBAQUAA4IBjwAwggGKAoIBgQD2BhhQ+BrnAqrJZcrTsfZlyJVQwh2z
xXezkSlTyyq0sgFOmSjIGTX1eIrPzfzB+gnPxs/vIbJcgi+2YA3im6D5hw+jLhrJ
HGsIl0ThdT8lvOxwHsLLkhrnbqaCb04/IO0d8XNIcnb0Id9p6QZMmpRGdQfVQsx/
Q4aqpWPNNiMk3fEeIuK9xJnSet6c3FcOk3/VXMfyd/7c2e9BWPCl7AYaPpYAs6qu
sHJkxW/8j7JDrxu67QUuJ86jdAng32Ue8OAHqb3CHKJnTOJLG3Gs/8nAAdE/ADYi
3r7RjLNtKGbn6GakVcouZ1usEOgTHQ9sPmiRGMus1sv1dS2x07vXGjbth1Qjef4R
9IVvSIUilGgC1f5YlypCPOs+QVNtu25H7Wxh1DX4AHWzmLxmUZ0aBiMGfORGDBf1
/vnzA5c4k8s/3iPGqPPYtsjELlEU1yHYwnQbz+yFrA/XfDR9PsEQtmeJUdZBhJA6
KJ2CR2rULfmOh27UH+XNTxKzo/JZ4gr3vRECAwEAAaOB7DCB6TASBgNVHRMBAf8E
CDAGAQH/AgEAMA4GA1UdDwEB/wQEAwIBhjAdBgNVHQ4EFgQUXbocnnYFlsmigF7a
dHS6hfteX+4wHwYDVR0jBBgwFoAUT3DOQlcMWrr+FRja23HC9lIeatowRgYIKwYB
BQUHAQEEOjA4MDYGCCsGAQUFBzAChipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFt
cGxlL3JhY2luZS1yMi5jcnQwOwYDVR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5j
b21iZWx1bmUuZXhhbXBsZS9yYWNpbmUtcjIuY3JsMAoGCCqGSM49BAMDA2gAMGUC
MQC5DKu8+86QQEMfKQZiOFUTsBDWm3UcIEJd1Kga0wrS09E4Ov3qjYoT94g3TJ7k
8WgCMCGvaN+mZH7XljOeGhg7bbnqFaSXJGmS2DdZeT9AGse+eycO7LRiZoKfmRZo
cPg0Mw==
-----END CERTIFICATE-----
FIN
root@srv-ac:~/releve# cat > domaine.crt <<'FIN'
-----BEGIN CERTIFICATE-----
MIID4TCCAkmgAwIBAgITewAAAAFcmsVO+4p1nAAAAAAAATANBgkqhkiG9w0BAQsF
ADBNMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVu
ZTEdMBsGA1UEAwwUQ29tYmVsdW5lIFdpbmRvd3MgVzEwHhcNMjcwMTA1MTcwMzEz
WhcNMjkwMTA0MTcwMzEzWjArMSkwJwYDVQQDDCBzcnYtZG9tYWluZS5hZC5jb21i
ZWx1bmUuZXhhbXBsZTCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBAMBw
0O8chZAtxUXoeVCKueN8Y1xwWjVqOyWg34UaRaBx/B4j5yxP30aqd2j2fAFAVITx
1MWc3rT0abiNlgXriozfBRU5Cz3msyYWqBxFbBIHBsjFQVcKIn0JfJ0FZ3lEoyBi
famdL/BSu3Vm15MVdPHjIGYhVUsmMlEycpnPx0/4txYIuVylMc10m6homLKE/uJX
Y+ko2SElD2pfm5LdG0LN8U7n302lY+dV5G2BuYH9rsSdNefR0I7bWLp5bNy57FVo
SRorx1qO4R1S6fJrXL8m79Fm8c8Xv22lDtp8aOHD8/S+Ik5d6vrSaO9KofLydwkq
BiYsmdga5oFrgc+NcdUCAwEAAaNcMFowCQYDVR0TBAIwADALBgNVHQ8EBAMCBaAw
EwYDVR0lBAwwCgYIKwYBBQUHAwEwKwYDVR0RBCQwIoIgc3J2LWRvbWFpbmUuYWQu
Y29tYmVsdW5lLmV4YW1wbGUwDQYJKoZIhvcNAQELBQADggGBAB2G2QqBBx0BjYZc
9dpDGPAZ0dCHLjoihk8A5CwPFpQfHaGW4HxRBU+DZFbpjkMnjt7iwDeofTGsGXJH
ieYBKPL1HgZ03HepvUOblzjqpH2OnjrxzQnKFf1rqX/sl9slhKIs5mToiE3iEs75
tuK35Yy5LBed0I3ekgGzt/hs8ta3LZKNHEoctjrH3zB5UVCNrv2Gg82PmzqxU2G0
B9R8MKBdMqHJZKbByV6j3X4ZaLv8uc1MEATRyWIeZxQ2voBAhYzyxisrEmVI4YoW
hWMyCBRFqIN8QFB+8rv2DTSUW8kgzi+v8048f9AFAznt4f/LCsD5Ihca/xviqmkZ
Q14OJJaHgJGYurAyKELb9Vfnw8Cw/q9nBed2B/qnegIVk0cBNLY9ZbxYin71S93y
VImTTAkUPs0b5ZUoH4frKIB+xjYoH5/tjgQGF0I6guDyh3MO7mKF/S3aUe5tfxSs
k0YzJqgs65a298zSLobXmOJyUSHtRbM4xMVrnekeNK4k9Dmfpg==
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

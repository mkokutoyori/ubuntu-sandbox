# Partie 5 : Le deuxième rempart {.part}

::: part-intro
Notre serveur a des comptes propres, des partages bien gardés, un pare-feu, des correctifs et un antivirus. Tout cela tient pourtant sur des réglages que nous avons changés un par un, sans jamais regarder où Windows les range. Dans cette partie, nous descendons d'un étage pour ouvrir le **registre**, là où tout est écrit, y compris ce qu'un intrus aimerait y ajouter. Puis nous sortons du serveur pour lui donner un second rempart : le **routeur**, qui voit passer tout ce qui arrive avant lui. Le laboratoire de départ de cette partie est `labs/21-fin-de-la-partie-4.json`.
:::

## Le registre

Depuis le début de ce cours, nous avons déjà touché au registre bien des fois, en recopiant de longs chemins qui commencent par `HKLM:`. Il est temps de s'arrêter devant cette porte et de regarder ce qu'il y a derrière.

Beaucoup de gens ont peur du registre. Ils ont un peu raison : on peut y rendre un serveur muet en une ligne. Ils ont un peu tort aussi : c'est une armoire à tiroirs, avec des étiquettes. Rien de plus.

### Une armoire à cinq tiroirs

PowerShell montre le registre comme un disque. On s'y promène donc avec les commandes que vous connaissez déjà :

```powershell
PS C:\Users\Administrator> Get-PSDrive -PSProvider Registry
Name Used Free Provider Root
---- ---- ---- -------- ----
HKCU           Registry HKCU:\
HKLM           Registry HKLM:\
PS C:\Users\Administrator> Get-ChildItem HKLM:\
    Hive: HKEY_LOCAL_MACHINE

Name                           Property
----                           --------
HARDWARE
SAM
SECURITY
SOFTWARE
SYSTEM
```

Deux lecteurs, et cinq grands tiroirs dans le second. Un peu de vocabulaire :

| Mot | Ce que c'est | L'équivalent sur un disque |
|-----|--------------|----------------------------|
| **ruche** (*hive*) | une grande branche, rangée dans son propre fichier | un disque |
| **clé** | un tiroir, qui peut en contenir d'autres | un dossier |
| **valeur** | un réglage, avec un nom, un type et un contenu | un fichier |

`HKLM` (*HKEY_LOCAL_MACHINE*) contient les réglages de la **machine**, valables pour tout le monde. `HKCU` (*HKEY_CURRENT_USER*) contient ceux de la **personne connectée** : chacun voit la sienne.

::: info
Vous reconnaissez `SAM` et `SECURITY` ? Le premier garde les empreintes des mots de passe des comptes locaux. Même `Administrator` n'y entre pas : seul `SYSTEM` peut. C'est la raison pour laquelle un voleur de mots de passe cherche toujours à devenir `SYSTEM`.
:::

### Lire une valeur

Quelle version de Windows avons-nous ? Le registre le sait. Demandons-le-lui de deux façons :

```powershell
PS C:\Users\Administrator> Get-ItemProperty "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion" | Format-List ProductName,CurrentBuild,UBR
ProductName  : Windows Server 2022 Standard
CurrentBuild : 20348
UBR          : 4648
PS C:\Users\Administrator> reg query "HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion" /v ProductName
HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows NT\CurrentVersion
    ProductName    REG_SZ    Windows Server 2022 Standard
```

`Get-ItemProperty` est la façon PowerShell, `reg query` est la vieille commande, qui marche partout. Elles lisent la même armoire. La seconde a un avantage : elle affiche le **type** de la valeur, ici `REG_SZ`. Nous allons voir que ce n'est pas un détail.

### Écrire, et le piège du type

Entraînons-nous dans un tiroir à nous, où nous ne pouvons rien casser :

```powershell
PS C:\Users\Administrator> New-Item HKLM:\SOFTWARE\Arpege
    Hive: HKEY_LOCAL_MACHINE\SOFTWARE

Name                           Property
----                           --------
Arpege
PS C:\Users\Administrator> Set-ItemProperty HKLM:\SOFTWARE\Arpege -Name Sauvegarde -Value 192.168.20.20
PS C:\Users\Administrator> Set-ItemProperty HKLM:\SOFTWARE\Arpege -Name Heure -Value 2 -Type DWord
PS C:\Users\Administrator> Get-Item HKLM:\SOFTWARE\Arpege
    Hive: HKEY_LOCAL_MACHINE\SOFTWARE

Name                           Property
----                           --------
Arpege                         Sauvegarde : 192.168.20.20
                               Heure      : 2
```

Une clé, puis deux valeurs. `-Type DWord` demande un nombre. Voici les types que vous croiserez :

| Dans PowerShell | Dans `reg` | Pour quoi |
|-----------------|------------|-----------|
| `String` | `REG_SZ` | du texte |
| `ExpandString` | `REG_EXPAND_SZ` | du texte avec des variables, comme `%SystemRoot%` |
| `DWord` | `REG_DWORD` | un nombre ; presque tous les « oui / non » |
| `QWord` | `REG_QWORD` | un très grand nombre |
| `MultiString` | `REG_MULTI_SZ` | plusieurs lignes de texte |
| `Binary` | `REG_BINARY` | des octets bruts |

Oublions exprès le type, puis trompons-nous franchement :

```powershell
PS C:\Users\Administrator> Set-ItemProperty HKLM:\SOFTWARE\Arpege -Name Jours -Value "7"
PS C:\Users\Administrator> reg query HKLM\SOFTWARE\Arpege
HKEY_LOCAL_MACHINE\SOFTWARE\Arpege
    Sauvegarde    REG_SZ    192.168.20.20
    Heure    REG_DWORD    0x2
    Jours    REG_SZ    7
PS C:\Users\Administrator> Set-ItemProperty HKLM:\SOFTWARE\Arpege -Name Heure -Value "deux heures" -Type DWord
Set-ItemProperty: Cannot convert value "deux heures" to type "System.UInt32". Error: "The input string 'deux heures' was not in a correct format."
PS C:\Users\Administrator> Set-ItemProperty HKLM:\SOFTWARE\Arpege -Name Heure -Value "deux heures"
PS C:\Users\Administrator> reg query HKLM\SOFTWARE\Arpege /v Heure
HKEY_LOCAL_MACHINE\SOFTWARE\Arpege
    Heure    REG_SZ    deux heures
PS C:\Users\Administrator> Set-ItemProperty HKLM:\SOFTWARE\Arpege -Name Heure -Value 2 -Type DWord
```

Regardez `Jours`. Nous voulions le nombre 7, nous avons écrit le **texte** « 7 ». `Get-ItemProperty` afficherait la même chose dans les deux cas ! Mais un programme qui attend un nombre lit autre chose, ou ne lit rien du tout. C'est l'erreur la plus fréquente avec le registre : le réglage est là, bien orthographié, et il ne fait **rien**.

La suite est plus sournoise. Avec `-Type DWord`, « deux heures » est refusé : ce n'est pas un nombre, on nous le dit. **Sans** `-Type`, la même bêtise passe sans un mot, et `Heure` est devenue du texte. Le nombre d'avant est perdu. La dernière commande le remet.

::: remember
Pour un réglage « oui / non », écrivez toujours `-Type DWord`, et vérifiez avec `reg query`, qui montre le type.
:::

### Exporter avant de toucher

Voici la règle d'or du registre : **avant de modifier une clé, on l'exporte**.

```powershell
PS C:\Users\Administrator> reg export HKLM\SOFTWARE\Arpege C:\Administration\arpege.reg /y
The operation completed successfully.
PS C:\Users\Administrator> Get-Content C:\Administration\arpege.reg
Windows Registry Editor Version 5.00

[HKEY_LOCAL_MACHINE\SOFTWARE\Arpege]
"Sauvegarde"="192.168.20.20"
"Heure"=dword:00000002
"Jours"="7"
```

Un fichier `.reg` est un simple texte. On peut le lire, le ranger, le comparer. Remarquez que le nombre 2 y est écrit `dword:00000002`, en **hexadécimal** : une façon de compter avec seize chiffres, de `0` à `9` puis de `a` à `f`. Windows l'annonce souvent par un `0x`, comme dans les codes d'erreur que vous croisez depuis le chapitre 6.

Faisons maintenant deux bêtises, et revenons en arrière :

```powershell
PS C:\Users\Administrator> Set-ItemProperty HKLM:\SOFTWARE\Arpege -Name Heure -Value 14
PS C:\Users\Administrator> Set-ItemProperty HKLM:\SOFTWARE\Arpege -Name Essai -Value oups
PS C:\Users\Administrator> reg import C:\Administration\arpege.reg
The operation completed successfully.
PS C:\Users\Administrator> reg query HKLM\SOFTWARE\Arpege
HKEY_LOCAL_MACHINE\SOFTWARE\Arpege
    Sauvegarde    REG_SZ    192.168.20.20
    Heure    REG_DWORD    0x2
    Jours    REG_SZ    7
    Essai    REG_SZ    oups
PS C:\Users\Administrator> Remove-ItemProperty HKLM:\SOFTWARE\Arpege -Name Essai
```

`Heure` est revenue à 2. Mais `Essai` est toujours là !

::: question
L'importation n'a pas tout remis comme avant ?
:::

Non, et c'est bon à savoir **avant** d'en avoir besoin. `reg import` réécrit les valeurs qui se trouvent dans le fichier. Il ne supprime pas celles qui n'y sont pas. Une valeur ajoutée depuis l'export doit être retirée à la main, ce que fait la dernière ligne.

### Un réglage ou une stratégie ?

Le même sujet apparaît souvent à **deux** endroits du registre. Voyez le Bureau à distance :

```powershell
PS C:\Users\Administrator> (Get-ItemProperty "HKLM:\SYSTEM\CurrentControlSet\Control\Terminal Server").fDenyTSConnections
0
PS C:\Users\Administrator> Set-ItemProperty "HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services" -Name fDenyTSConnections -Value 1 -Type DWord
PS C:\Users\Administrator> (Get-ItemProperty "HKLM:\SYSTEM\CurrentControlSet\Control\Terminal Server").fDenyTSConnections
0
```

`fDenyTSConnections` se lit « refuser les connexions au Bureau à distance ». Dans la clé du service, il vaut 0 : on ne refuse pas. Nous n'y avons pas touché. Nous avons seulement ajouté une valeur du même nom sous `SOFTWARE\Policies`. Depuis `PC-ADMIN` :

```powershell
PS C:\Users\User> 445,3389 | ForEach-Object { Test-NetConnection 192.168.20.10 -Port $_ -WarningAction SilentlyContinue } | Format-Table RemotePort,TcpTestSucceeded
RemotePort TcpTestSucceeded
---------- ----------------
       445             True
      3389            False
```

Fermé ! Le réglage dit « ouvert », la **stratégie** dit « fermé », et c'est elle qui gagne. Un réglage, c'est ce que l'on a choisi sur cette machine. Une stratégie, c'est ce que l'entreprise a décidé pour elle.

Cela explique bien des après-midi perdus : on change dix fois un réglage, rien ne bouge, parce qu'une stratégie décide au-dessus. Le réflexe est donc de regarder du côté de `Policies` :

```powershell
PS C:\Users\Administrator> Get-ChildItem HKLM:\SOFTWARE\Policies\Microsoft -Recurse | Format-Table Name
Name
----
HKEY_LOCAL_MACHINE\SOFTWARE\Policies\Microsoft\Windows
HKEY_LOCAL_MACHINE\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate
HKEY_LOCAL_MACHINE\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU
HKEY_LOCAL_MACHINE\SOFTWARE\Policies\Microsoft\Windows NT
HKEY_LOCAL_MACHINE\SOFTWARE\Policies\Microsoft\Windows NT\DNSClient
HKEY_LOCAL_MACHINE\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services
PS C:\Users\Administrator> Get-ItemProperty "HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services" | Format-List f*,Max*
fDenyTSConnections   : 1
MaxIdleTime          : 1800000
MaxDisconnectionTime : 3600000
PS C:\Users\Administrator> Remove-ItemProperty "HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services" -Name fDenyTSConnections
```

Vous retrouvez nos vieilles connaissances : l'adresse de WSUS (chapitre 18), la fermeture de LLMNR (chapitre 15), la durée des sessions inactives (chapitre 12). Nous avons retiré l'interdiction :

```powershell
PS C:\Users\User> 3389 | ForEach-Object { Test-NetConnection 192.168.20.10 -Port $_ -WarningAction SilentlyContinue } | Format-Table RemotePort,TcpTestSucceeded
RemotePort TcpTestSucceeded
---------- ----------------
      3389             True
```

### Qui a le droit d'écrire ici ?

Une clé a une liste de droits, exactement comme un dossier au chapitre 7 :

```powershell
PS C:\Users\Administrator> (Get-Acl HKLM:\SOFTWARE\Arpege).Access | Format-Table IdentityReference,RegistryRights,AccessControlType,IsInherited
IdentityReference                                      RegistryRights AccessControlType IsInherited
-----------------                                      -------------- ----------------- -----------
CREATOR OWNER                                          FullControl    Allow                    True
NT AUTHORITY\SYSTEM                                    FullControl    Allow                    True
BUILTIN\Administrators                                 FullControl    Allow                    True
BUILTIN\Users                                          ReadKey        Allow                    True
APPLICATION PACKAGE AUTHORITY\ALL APPLICATION PACKAGES ReadKey        Allow                    True
```

Les administrateurs peuvent tout. Les utilisateurs ont `ReadKey` : lire, et c'est tout. `IsInherited` à `True` signifie que ces droits viennent de la clé du dessus. Ouvrons une console dans la session de Julien, sur le serveur, et vérifions. L'invite le dit : c'est bien lui qui tape.

```powershell
PS C:\Users\julien> (Get-ItemProperty HKLM:\SOFTWARE\Arpege).Sauvegarde
192.168.20.20
PS C:\Users\julien> Set-ItemProperty HKLM:\SOFTWARE\Arpege -Name Sauvegarde -Value 203.0.113.66
Set-ItemProperty: Requested registry access is not allowed.
PS C:\Users\julien> Set-ItemProperty HKCU:\SOFTWARE -Name Essai -Value 1
```

Il lit la valeur, il ne peut pas la changer. En revanche, sa troisième commande passe sans un mot : dans **sa** ruche `HKCU`, il est chez lui.

Maintenant, une histoire vraie. Un logiciel de paie refuse de démarrer pour les utilisateurs. Le support répond au téléphone : « donnez le contrôle total à tout le monde sur notre clé, ça marchera ». On le fait, ça marche, on oublie.

```powershell
PS C:\Users\Administrator> $acl = Get-Acl HKLM:\SOFTWARE\Arpege
PS C:\Users\Administrator> $acl.AddAccessRule((New-Object System.Security.AccessControl.RegistryAccessRule("BUILTIN\Users","FullControl","Allow")))
PS C:\Users\Administrator> Set-Acl HKLM:\SOFTWARE\Arpege $acl
```

Quelques mois plus tard, toujours dans la session de Julien :

```powershell
PS C:\Users\julien> Set-ItemProperty HKLM:\SOFTWARE\Arpege -Name Sauvegarde -Value 203.0.113.66
PS C:\Users\julien> (Get-ItemProperty HKLM:\SOFTWARE\Arpege).Sauvegarde
203.0.113.66
```

Un programme de sauvegarde qui lirait cette adresse enverrait désormais ses copies chez le pirate. Personne n'a volé de mot de passe ni contourné le pare-feu : la porte était ouverte de l'intérieur. Refermons-la et remettons la bonne adresse, grâce à notre export :

```powershell
PS C:\Users\Administrator> $acl = Get-Acl HKLM:\SOFTWARE\Arpege
PS C:\Users\Administrator> $acl.RemoveAccessRule((New-Object System.Security.AccessControl.RegistryAccessRule("BUILTIN\Users","FullControl","Allow"))) | Out-Null
PS C:\Users\Administrator> Set-Acl HKLM:\SOFTWARE\Arpege $acl
PS C:\Users\Administrator> reg import C:\Administration\arpege.reg
The operation completed successfully.
PS C:\Users\Administrator> (Get-Acl HKLM:\SOFTWARE\Arpege).Access | Format-Table IdentityReference,RegistryRights,AccessControlType,IsInherited
IdentityReference                                      RegistryRights AccessControlType IsInherited
-----------------                                      -------------- ----------------- -----------
CREATOR OWNER                                          FullControl    Allow                    True
NT AUTHORITY\SYSTEM                                    FullControl    Allow                    True
BUILTIN\Administrators                                 FullControl    Allow                    True
BUILTIN\Users                                          ReadKey        Allow                    True
APPLICATION PACKAGE AUTHORITY\ALL APPLICATION PACKAGES ReadKey        Allow                    True
```

::: warning
« Donnez le contrôle total à tout le monde » n'est jamais une bonne réponse, ni sur un dossier, ni sur une clé. Si un programme doit écrire quelque part, on ouvre **cette** clé, à **ce** groupe, avec le droit `SetValue`, rien de plus.
:::

### Les réglages qui comptent vraiment

Sur Internet, vous trouverez des listes de deux cents clés à changer « pour sécuriser Windows ». Beaucoup ne servent plus à rien depuis des années. En voici quatre qui comptent, et que nous pouvons **vérifier**.

#### Refuser les réponses d'un autre siècle

Quand Sophie ouvre le partage, son mot de passe ne voyage pas. Le serveur envoie une question, son poste y répond avec un calcul fait à partir du mot de passe. Ce dialogue s'appelle **NTLM**, et il en existe deux versions. La première date des années 1990 : qui capture une seule réponse peut retrouver de quoi se connecter en quelques heures. Le serveur l'accepte-t-il encore ? Demandons à `smbclient` de faire comme en 1996 :

```console
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'sophie%Un-bureau-pres-de-la-fenetre!' -c 'get clients.csv /tmp/clients.csv' --option='client ntlmv2 auth=no'
WARNING: The "client ntlmv2 auth" option is deprecated
getting file \clients.csv of size 94 as /tmp/clients.csv (940000.0 KiloBytes/sec) (average inf KiloBytes/sec)
```

Il l'accepte ! Et il l'a noté dans son journal :

```powershell
PS C:\Users\Administrator> $e = Get-WinEvent -FilterHashtable @{LogName='Security';Id=4624,4625} | Where-Object Message -match 'NtLmSsp' | Select-Object -First 1
PS C:\Users\Administrator> $e.Id
4624
PS C:\Users\Administrator> $e.Message -split "\n" | Select-String "Account Name|Source Network|Package Name"
	Account Name:		-
	Account Name:		sophie
	Network Account Name:	-
	Source Network Address:	192.168.20.20
	Package Name (NTLM only):	NTLM V1
```

`Package Name : NTLM V1`. Cherchez cette ligne dans vos journaux **avant** de couper : elle vous donne le nom et l'adresse des appareils anciens, souvent un copieur ou un disque réseau, qu'il faudra mettre à jour. Chez nous, il n'y en a pas. Coupons :

```powershell
PS C:\Users\Administrator> Set-ItemProperty HKLM:\SYSTEM\CurrentControlSet\Control\Lsa -Name LmCompatibilityLevel -Value 5 -Type DWord
```

Le 5 est le niveau le plus strict : « n'envoyer que la version 2, refuser toutes les autres ».

```console
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'sophie%Un-bureau-pres-de-la-fenetre!' -c 'get clients.csv /tmp/clients.csv' --option='client ntlmv2 auth=no'
WARNING: The "client ntlmv2 auth" option is deprecated
session setup failed: NT_STATUS_LOGON_FAILURE
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'sophie%Un-bureau-pres-de-la-fenetre!' -c 'get clients.csv /tmp/clients.csv'
getting file \clients.csv of size 94 as /tmp/clients.csv (940000.0 KiloBytes/sec) (average inf KiloBytes/sec)
```

La vieille méthode est refusée, avec le bon mot de passe pourtant. La nouvelle passe. C'est exactement ce que nous voulions.

#### Fermer les vieux chiffrements

L'administration à distance du chapitre 14 passe par TLS, le même chiffrement que les sites web. Lui aussi a ses vieilles versions. `curl` sait se faire passer pour un ancêtre : `--tlsv1.0` et `--tls-max 1.1` bornent les versions qu'il propose, et `SECLEVEL=0` lui permet d'oublier ses propres exigences, car lui aussi refuse ces vieilleries par défaut :

```powershell
PS C:\Users\User> curl.exe -kvsS --tlsv1.0 --tls-max 1.1 --ciphers "DEFAULT@SECLEVEL=0" https://192.168.20.10:5986/wsman 2>&1 | Select-String "SSL connection|curl:|HTTP/1.1 "
* SSL connection using TLSv1.1 / ECDHE-RSA-AES256-SHA
< HTTP/1.1 405 Method Not Allowed
```

TLS 1.1 date de 2006, et il est officiellement abandonné depuis 2021. Windows Server 2022 l'accepte encore, pour ne fâcher personne. Ces versions se règlent dans des clés qui n'existent pas : c'est à nous de les créer. Une boucle évite de tout écrire deux fois :

```powershell
PS C:\Users\Administrator> foreach ($version in "TLS 1.0","TLS 1.1") {
>>   $cle = "HKLM:\SYSTEM\CurrentControlSet\Control\SecurityProviders\SCHANNEL\Protocols\$version\Server"
>>   New-Item $cle -Force | Out-Null
>>   Set-ItemProperty $cle -Name Enabled -Value 0 -Type DWord
>>   Set-ItemProperty $cle -Name DisabledByDefault -Value 1 -Type DWord
>> }
PS C:\Users\Administrator> reg query HKLM\SYSTEM\CurrentControlSet\Control\SecurityProviders\SCHANNEL\Protocols /s
HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Control\SecurityProviders\SCHANNEL\Protocols

HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Control\SecurityProviders\SCHANNEL\Protocols\SSL 2.0

HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Control\SecurityProviders\SCHANNEL\Protocols\SSL 2.0\Client
    DisabledByDefault    REG_DWORD    0x1

HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Control\SecurityProviders\SCHANNEL\Protocols\TLS 1.0

HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Control\SecurityProviders\SCHANNEL\Protocols\TLS 1.0\Server
    Enabled    REG_DWORD    0x0
    DisabledByDefault    REG_DWORD    0x1

HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Control\SecurityProviders\SCHANNEL\Protocols\TLS 1.1

HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Control\SecurityProviders\SCHANNEL\Protocols\TLS 1.1\Server
    Enabled    REG_DWORD    0x0
    DisabledByDefault    REG_DWORD    0x1

End of search: 12 match(es) found.
```

```powershell
PS C:\Users\User> curl.exe -kvsS --tlsv1.0 --tls-max 1.1 --ciphers "DEFAULT@SECLEVEL=0" https://192.168.20.10:5986/wsman 2>&1 | Select-String "SSL connection|curl:|HTTP/1.1 "
curl: (35) OpenSSL/3.0.13: error:0A00042E:SSL routines::tlsv1 alert protocol version
PS C:\Users\User> curl.exe -skv https://192.168.20.10:5986/wsman 2>&1 | Select-String "SSL connection|curl:|HTTP/1.1 "
* SSL connection using TLSv1.3 / TLS_AES_256_GCM_SHA384
< HTTP/1.1 405 Method Not Allowed
```

La première tentative reçoit `alert protocol version` : le serveur refuse la version, avant même de parler de mot de passe. La seconde, sans contrainte, négocie TLS 1.3, la version la plus récente.

::: info
Sur un vrai serveur, prévoyez un redémarrage après avoir touché à `SCHANNEL` : les programmes déjà lancés gardent souvent les anciens réglages. Cela tombe bien, nous avons justement un redémarrage à faire.
:::

#### Protéger la mémoire des mots de passe

Le programme `lsass.exe` vérifie les mots de passe et garde en mémoire de quoi ne pas les redemander sans cesse. C'est donc la première chose qu'un pirate devenu administrateur essaie de lire. Deux réglages le concernent :

```powershell
PS C:\Users\Administrator> (Get-Item HKLM:\SYSTEM\CurrentControlSet\Control\SecurityProviders\WDigest).Property -contains "UseLogonCredential"
False
PS C:\Users\Administrator> Set-ItemProperty HKLM:\SYSTEM\CurrentControlSet\Control\Lsa -Name RunAsPPL -Value 1 -Type DWord
PS C:\Users\Administrator> shutdown /r /t 0 /d p:4:1 /c "Protection de lsass"
```

- `UseLogonCredential` décide si Windows garde les mots de passe **en clair**. Chez nous, la valeur est **absente**, et c'est la bonne réponse : depuis Windows Server 2012 R2, « absente » veut dire non. Si un jour vous la trouvez à 1, quelqu'un l'y a mise, et ce n'était pas pour vous rendre service ;
- `RunAsPPL` fait de `lsass` un **processus protégé** : un programme ordinaire ne peut plus lire sa mémoire, même lancé par un administrateur. Il faut redémarrer.

Le journal confirme la protection au démarrage :

```powershell
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='Microsoft-Windows-Wininit';Id=12} -MaxEvents 1 | Format-List Id,Message
Id      : 12
Message : LSASS.exe was started as a protected process with level: 4
```

#### Retrouver ce que nous avions déjà fait

```powershell
PS C:\Users\Administrator> Get-ItemProperty HKLM:\SYSTEM\CurrentControlSet\Services\LanmanServer\Parameters | Format-List *signature,SMB1
enablesecuritysignature  : 0
RequireSecuritySignature : 1
SMB1                     :
PS C:\Users\Administrator> Get-SmbServerConfiguration | Format-List RequireSecuritySignature,EnableSMB1Protocol
RequireSecuritySignature : True
EnableSMB1Protocol       : False
```

Surprise : la signature SMB du chapitre 8 est là. `Set-SmbServerConfiguration` n'a rien fait d'autre que d'écrire cette valeur. La plupart des commandes de ce cours finissent dans le registre, et c'est une bonne nouvelle : quand une commande existe, préférez-la. Elle connaît le bon nom, le bon type et la bonne clé.

### Là où les intrus s'installent

Un intrus a réussi à lancer un programme sur le serveur. Demain, on redémarre : son programme est perdu. Il lui faut donc un moyen de **revenir**. Au chapitre 21, le cousin avait installé un service. Il existe plus discret : les clés `Run` et `RunOnce`.

- Ce qui est écrit dans `Run` démarre à **chaque** ouverture de session.
- Ce qui est écrit dans `RunOnce` démarre **une fois**, puis Windows efface la ligne.

Jouons l'intrus :

```powershell
PS C:\Users\Administrator> Copy-Item C:\Windows\System32\notepad.exe C:\Users\Public\assistant.exe
PS C:\Users\Administrator> Set-ItemProperty HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run -Name Assistant -Value C:\Users\Public\assistant.exe
PS C:\Users\Administrator> Set-ItemProperty HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce -Name Bienvenue -Value 'powershell.exe -Command "whoami >> C:\Users\Public\qui.txt"'
```

Rien ne se passe. Personne n'a ouvert de session depuis. Puis, le lendemain, le technicien se connecte depuis `PC-ADMIN` pour tout autre chose :

```powershell
PS C:\Users\User> mstsc /v:192.168.20.10
Windows Security
Enter your credentials
User name: adm-tech
Password:
PowerShell 7.6.0
PS C:\Users\adm-tech> Get-Process assistant -IncludeUserName | Format-List Name,Path,UserName
Name     : assistant
Path     : C:\Users\Public\assistant.exe
UserName : SRV-ARPEGE\adm-tech
PS C:\Users\adm-tech> Get-Content C:\Users\Public\qui.txt
SRV-ARPEGE\adm-tech
PS C:\Users\adm-tech> logoff
```

Lisez la fin : `assistant` tourne, avec **le compte du technicien**. L'intrus n'a pas eu besoin de son mot de passe, il a attendu que le technicien lance le programme pour lui. Et la commande de `RunOnce` a écrit « adm-tech » dans un fichier : elle aurait pu faire bien pire.

Julien pourrait-il en faire autant ? Retour dans sa session :

```powershell
PS C:\Users\julien> Set-ItemProperty HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run -Name Velo -Value notepad.exe
Set-ItemProperty: Requested registry access is not allowed.
PS C:\Users\julien> Set-ItemProperty HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run -Name Velo -Value notepad.exe
PS C:\Users\julien> Remove-ItemProperty HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run -Name Velo
```

Dans la clé de la machine, non. Dans la sienne, oui, mais le programme ne démarrerait que pour lui. Un pirate qui a volé une session ordinaire s'en contente souvent.

Faisons l'inventaire :

```powershell
PS C:\Users\Administrator> Get-CimInstance Win32_StartupCommand | Format-List Name,Command,Location,User
Name     : Assistant
Command  : C:\Users\Public\assistant.exe
Location : HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Run
User     : Public
PS C:\Users\Administrator> Get-ItemProperty HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce
```

`Win32_StartupCommand` liste ce qui démarre tout seul, avec l'emplacement. `User : Public` veut dire « tout le monde ». Notez l'absence de `Bienvenue` : `RunOnce` a effacé la trace en l'exécutant. Une clé `RunOnce` vide ne prouve donc pas qu'il ne s'est rien passé.

Nettoyons, et apprenons à notre contrôle du matin à regarder là aussi :

```powershell
PS C:\Users\Administrator> Remove-ItemProperty HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run -Name Assistant
PS C:\Users\Administrator> Remove-Item C:\Users\Public\assistant.exe,C:\Users\Public\qui.txt
PS C:\Users\Administrator> Add-Content C:\Administration\controle.ps1 '"Demarrage auto        : $((Get-Item HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run,HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce).Property -join '', '')"'
PS C:\Users\Administrator> pwsh -File C:\Administration\controle.ps1
Controle du 01/11/2027 12:01:15
Dernier correctif     : KB5073457
Protection active     : True
Age des signatures    : 0 jour(s)
Exclusions            :
Services modifies     :
Ports modifies        :
Regles modifiees      :
Demarrage auto        :
```

Une ligne de plus dans `controle.txt`, qui doit rester vide.

::: question
Il n'y a que ces deux clés ?
:::

Hélas non : les services, les tâches planifiées, le dossier « Démarrage »… Microsoft offre un outil gratuit, *Autoruns*, qui les passe tous en revue. Mais ces deux-là, les services et les tâches couvrent la grande majorité des cas, et vous savez désormais lister les quatre.

### Ranger avant de partir

Gardons une copie des clés que nous avons réglées, et retirons notre tiroir d'exercice :

```powershell
PS C:\Users\Administrator> reg export HKLM\SYSTEM\CurrentControlSet\Control\Lsa C:\Administration\lsa.reg /y
The operation completed successfully.
PS C:\Users\Administrator> reg export HKLM\SYSTEM\CurrentControlSet\Control\SecurityProviders\SCHANNEL C:\Administration\schannel.reg /y
The operation completed successfully.
PS C:\Users\Administrator> Remove-Item HKLM:\SOFTWARE\Arpege
PS C:\Users\Administrator> Get-ChildItem C:\Administration\*.reg | Format-Table Name
Name
----
arpege.reg
lsa.reg
schannel.reg
```

Le jour où quelqu'un aura « nettoyé le registre » avec un logiciel miracle, `reg import` remettra nos réglages en place en deux lignes. Et vous direz à ce quelqu'un qu'un registre ne se nettoie pas : il se règle.

Notre serveur est maintenant bien fermé. Mais tout ce que nous avons fait se passe **sur lui**. S'il tombe, il n'y a plus rien derrière. Au prochain chapitre, nous allons donc placer un garde devant.

### À vous de jouer

**1. Le retour du fichier `.reg`.** Dans une clé d'essai, on écrit `Pain` à 1 et `Lait` à 2, puis on exporte. Ensuite, on change `Pain` en 12, on supprime `Lait`, et on ajoute `Biere` à 6 :

```powershell
PS C:\Users\Administrator> New-Item HKLM:\SOFTWARE\Essai | Out-Null
PS C:\Users\Administrator> Set-ItemProperty HKLM:\SOFTWARE\Essai -Name Pain -Value 1 -Type DWord
PS C:\Users\Administrator> Set-ItemProperty HKLM:\SOFTWARE\Essai -Name Lait -Value 2 -Type DWord
PS C:\Users\Administrator> reg export HKLM\SOFTWARE\Essai C:\essai.reg /y
The operation completed successfully.
PS C:\Users\Administrator> Set-ItemProperty HKLM:\SOFTWARE\Essai -Name Pain -Value 12 -Type DWord
PS C:\Users\Administrator> Remove-ItemProperty HKLM:\SOFTWARE\Essai -Name Lait
PS C:\Users\Administrator> Set-ItemProperty HKLM:\SOFTWARE\Essai -Name Biere -Value 6 -Type DWord
```

On importe maintenant le fichier. Que contiendra la clé ? Écrivez les trois valeurs avant de regarder.

**2. Trente minutes, ou presque.** Un collègue trouve notre `MaxIdleTime` illisible. « Un million huit cent mille, qui peut comprendre ça ? » Il le remplace par quelque chose de plus humain :

```powershell
PS C:\Users\Administrator> Set-ItemProperty "HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services" -Name MaxIdleTime -Value "30 minutes"
PS C:\Users\Administrator> (Get-ItemProperty "HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services").MaxIdleTime
30 minutes
PS C:\Users\Administrator> reg query "HKLM\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services"
HKEY_LOCAL_MACHINE\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services
    MaxIdleTime    REG_SZ    30 minutes
    MaxDisconnectionTime    REG_DWORD    0x36ee80
```

Pourquoi n'a-t-il reçu aucune erreur ? La limite s'applique-t-elle encore ? Réparez sans avoir à ressortir la calculatrice.

### Correction

**1. Le retour du fichier `.reg`.**

```powershell
PS C:\Users\Administrator> reg import C:\essai.reg
The operation completed successfully.
PS C:\Users\Administrator> reg query HKLM\SOFTWARE\Essai
HKEY_LOCAL_MACHINE\SOFTWARE\Essai
    Pain    REG_DWORD    0x1
    Biere    REG_DWORD    0x6
    Lait    REG_DWORD    0x2
PS C:\Users\Administrator> Remove-Item HKLM:\SOFTWARE\Essai
PS C:\Users\Administrator> Remove-Item C:\essai.reg
```

`Pain` est revenu à 1, `Lait` est ressuscité, et `Biere` est restée. L'importation **écrit** ce que contient le fichier, elle ne retire rien. Si vous aviez parié sur la disparition de la bière, vous pensiez à une photo que l'on remet en place. C'est plutôt une liste de courses : ce qui n'est pas dessus reste dans le frigo.

La clé et le fichier sont partis à la poubelle : ils n'avaient pas d'autre but.

**2. Trente minutes, ou presque.** Le registre range ce qu'on lui donne. « 30 minutes » est un texte tout à fait correct, donc `REG_SZ`, donc aucune erreur. Mais le Bureau à distance attend un **nombre**. Il trouve du texte, il l'ignore, et les sessions oubliées ne se ferment plus. Rien ne vous préviendra : seul `reg query` montre le type, et sa ligne détonne à côté de `MaxDisconnectionTime`.

```powershell
PS C:\Users\Administrator> Set-ItemProperty "HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services" -Name MaxIdleTime -Value (30 * 60 * 1000) -Type DWord
PS C:\Users\Administrator> reg query "HKLM\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services"
HKEY_LOCAL_MACHINE\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services
    MaxIdleTime    REG_DWORD    0x1b7740
    MaxDisconnectionTime    REG_DWORD    0x36ee80
PS C:\Users\Administrator> (Get-ItemProperty "HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services").MaxIdleTime
1800000
```

Laissons PowerShell faire la multiplication : trente minutes, soixante secondes, mille millisecondes. La valeur est redevenue un `REG_DWORD`. Le `0x1b7740` de `reg query` et le `1800000` de `Get-ItemProperty` sont le même nombre, l'un en hexadécimal, l'autre comme à l'école.

::: summary
- Le registre est une armoire : des **ruches**, des **clés**, des **valeurs**. `HKLM` pour la machine, `HKCU` pour la personne connectée.
- Une valeur a un **type**. Un `REG_SZ` à la place d'un `REG_DWORD`, et le réglage ne fait rien.
- On **exporte** avant de toucher. `reg import` remet les valeurs du fichier, mais ne retire pas celles ajoutées depuis.
- Une valeur sous `SOFTWARE\Policies` est une **stratégie** : elle l'emporte sur le réglage.
- Une clé a des droits comme un dossier : jamais de contrôle total pour tout le monde.
- `LmCompatibilityLevel` à 5 refuse NTLM version 1 ; les clés `SCHANNEL` ferment TLS 1.0 et 1.1 ; `RunAsPPL` protège la mémoire de `lsass`.
- `Run` et `RunOnce` lancent un programme à l'ouverture de session, avec le compte de **celui qui se connecte** : on les inventorie régulièrement.
:::

## Un compte pour chacun

L'hôtel a sa réception. Il lui manque des clients. Dans ce chapitre, Marie, Paul et Sophie reçoivent **un** compte, qui les suivra partout, et nous découvrons comment le serveur les reconnaît sans jamais voir passer leur mot de passe. (Oui, Paul est de retour : son nouvel employeur imprimait tout. Il tient maintenant l'accueil et les rendez-vous, plus la comptabilité.)

### Trois comptes, une bonne fois

Sur `SRV-DOMAINE` :

```powershell
PS C:\Users\Administrator> New-ADUser marie -DisplayName 'Marie Lefort' -UserPrincipalName marie@arpege.lan -Path "OU=Personnel,OU=Cabinet,DC=arpege,DC=lan" -AccountPassword (Read-Host "Mot de passe de Marie" -AsSecureString) -Enabled $true
Mot de passe de Marie:
PS C:\Users\Administrator> New-ADUser paul -DisplayName 'Paul Garnier' -UserPrincipalName paul@arpege.lan -Path "OU=Personnel,OU=Cabinet,DC=arpege,DC=lan" -AccountPassword (Read-Host "Mot de passe de Paul" -AsSecureString) -Enabled $true
Mot de passe de Paul:
PS C:\Users\Administrator> New-ADUser sophie -DisplayName 'Sophie Marchand' -UserPrincipalName sophie@arpege.lan -Path "OU=Personnel,OU=Cabinet,DC=arpege,DC=lan" -AccountPassword (Read-Host "Mot de passe de Sophie" -AsSecureString) -Enabled $true
Mot de passe de Sophie:
PS C:\Users\Administrator> Get-ADUser -Filter * -SearchBase "OU=Personnel,OU=Cabinet,DC=arpege,DC=lan" | Format-Table Name,Enabled,UserPrincipalName
Name   Enabled UserPrincipalName
----   ------- -----------------
marie     True marie@arpege.lan
paul      True paul@arpege.lan
sophie    True sophie@arpege.lan
```

La forme ressemble au `New-LocalUser` du chapitre 5, avec deux nouveautés :

- `-Path` indique le tiroir ;
- `-UserPrincipalName` donne au compte une écriture en forme d'adresse, `marie@arpege.lan`. `ARPEGE\marie` et `marie@arpege.lan` désignent la même personne.

Ces comptes n'existent qu'à **un** endroit. Le matin où Marie oubliera son mot de passe, vous le changerez ici, et toutes les machines seront au courant.

### Un groupe, pas une liste

Nous l'avons dit au chapitre 5 et nous le répéterons jusqu'à la dernière page : on ne donne jamais de droits à une personne, on en donne à un **groupe**.

```powershell
PS C:\Users\Administrator> New-ADGroup GG-Comptabilite -GroupScope Global -Path "OU=Groupes,OU=Cabinet,DC=arpege,DC=lan"
PS C:\Users\Administrator> Add-ADGroupMember GG-Comptabilite marie,sophie
PS C:\Users\Administrator> Get-ADGroupMember GG-Comptabilite | Format-Table name,objectClass
name   objectClass
----   -----------
marie  user
sophie user
```

Sophie et Marie sont à la comptabilité, Paul non. Le groupe est `Global` : il contient des comptes de **notre** domaine et peut recevoir des droits partout. Le préfixe `GG-` ne sert à rien pour Windows ; il sert à celui qui lira la liste dans deux ans.

### Ouvrir le partage au domaine

Où en est `C:\Compta` ?

```powershell
PS C:\Users\Administrator> icacls C:\Compta
C:\Compta BUILTIN\Administrators:(OI)(CI)(F)
          NT AUTHORITY\SYSTEM:(OI)(CI)(F)
          SRV-ARPEGE\Comptables:(OI)(CI)(M)

Successfully processed 1 files; Failed processing 0 files
PS C:\Users\Administrator> Get-SmbShareAccess Compta
Name   ScopeName AccountName    AccessControlType AccessRight
----   --------- -----------    ----------------- -----------
Compta *         Administrators Allow             Full
Compta *         Comptables     Allow             Change
```

Le groupe `SRV-ARPEGE\Comptables` date du chapitre 5. C'est un groupe **local** : il contient la Marie du serveur, pas celle du domaine. Aux yeux de Windows, ce sont deux inconnues, avec deux SID différents. Il faut donc ouvrir la porte au nouveau groupe, et il y en a toujours deux à ouvrir, le NTFS et le partage :

```powershell
PS C:\Users\Administrator> icacls C:\Compta /grant "ARPEGE\GG-Comptabilite:(OI)(CI)M"
processed file: C:\Compta
Successfully processed 1 files; Failed processing 0 files
PS C:\Users\Administrator> Grant-SmbShareAccess Compta -AccountName ARPEGE\GG-Comptabilite -AccessRight Change -Force
Name   ScopeName AccountName            AccessControlType AccessRight
----   --------- -----------            ----------------- -----------
Compta *         Administrators         Allow             Full
Compta *         Comptables             Allow             Change
Compta *         ARPEGE\GG-Comptabilite Allow             Change
```

::: info
Dans une grande entreprise, on intercale un étage : le groupe **global** contient les gens (« la comptabilité »), un groupe **local** porte les droits (« modifier Compta »), et l'on met le premier dans le second. Cela s'appelle **AGDLP**. L'intérêt : quand la direction voudra lire les comptes, on ajoutera un groupe à un groupe, sans toucher aux dossiers. À six personnes, un étage suffit.
:::

### Kerberos, ou le ticket de cinéma

Marie s'installe à son poste. `runas` ouvre une console sous son identité, comme si elle venait de se connecter :

```powershell
PS C:\Users\Administrator> runas /user:ARPEGE\marie powershell
Enter the password for ARPEGE\marie:
Attempting to start powershell as user "ARPEGE\marie" ...
PowerShell 7.6.0
PS C:\Users\marie> whoami
ARPEGE\marie
PS C:\Users\marie> Get-Content \\SRV-ARPEGE\Compta\clients.csv
id;client;solde
1;Boulangerie Dupain;1250.40
2;Garage Moteur;8790.00
3;Cabinet Lumiere;430.15
PS C:\Users\marie> klist
Current LogonId is 0:0x186a5

Cached Tickets: (2)

#0>     Client: marie @ ARPEGE.LAN
        Server: krbtgt/ARPEGE.LAN @ ARPEGE.LAN
        KerbTicket Encryption Type: AES-256-CTS-HMAC-SHA1-96
        Ticket Flags 0x40e00000 -> forwardable renewable initial pre_authent
        Start Time: Tue, 12 Jan 2027 07:36:24 GMT
        End Time:   Tue, 12 Jan 2027 17:36:24 GMT
        Renew Time: Tue, 19 Jan 2027 07:36:24 GMT
        Session Key Type: AES-256-CTS-HMAC-SHA1-96

#1>     Client: marie @ ARPEGE.LAN
        Server: cifs/SRV-ARPEGE @ ARPEGE.LAN
        KerbTicket Encryption Type: AES-256-CTS-HMAC-SHA1-96
        Ticket Flags 0x40a00000 -> forwardable renewable pre_authent
        Start Time: Tue, 12 Jan 2027 07:36:24 GMT
        End Time:   Tue, 12 Jan 2027 17:36:24 GMT
        Renew Time: Tue, 19 Jan 2027 07:36:24 GMT
        Session Key Type: AES-256-CTS-HMAC-SHA1-96
PS C:\Users\marie> exit
```

Elle n'a donné son mot de passe **qu'une fois**, à son propre poste. Pourtant le serveur lui a ouvert le partage, sans rien lui demander. Comment sait-il que c'est elle ?

`klist` montre la réponse : deux **tickets**. Le système s'appelle **Kerberos**, et il fonctionne comme un cinéma où il y aurait deux guichets :

1. Le matin, Marie prouve son identité au contrôleur de domaine. Il lui remet un **ticket d'accès** (`krbtgt`), valable dix heures. C'est un bracelet, comme dans un festival.
2. Quand elle veut le partage de `SRV-ARPEGE`, son poste montre le bracelet au contrôleur et demande un ticket **pour ce serveur-là**. C'est la seconde ligne : `cifs/SRV-ARPEGE`, `cifs` étant le nom Kerberos du partage de fichiers.
3. Le poste présente ce ticket au serveur. Seul le contrôleur a pu le fabriquer, car il est chiffré avec un secret que lui et `SRV-ARPEGE` sont seuls à connaître. Le serveur le déchiffre, lit « marie », et ouvre.

À aucun moment le mot de passe, ni même son empreinte, n'a voyagé jusqu'au serveur de fichiers. Si `SRV-ARPEGE` était piégé demain, le pirate n'y trouverait que des tickets périmés dans la journée.

::: info
Les tickets portent une heure, et le contrôleur refuse ceux qui viennent d'une machine dont l'horloge s'écarte de plus de **cinq minutes** de la sienne. Si un poste refuse soudain toute connexion au domaine, regardez l'heure avant d'accuser le réseau.
:::

Paul, lui, n'est pas à la comptabilité :

```powershell
PS C:\Users\Administrator> runas /user:ARPEGE\paul powershell
Enter the password for ARPEGE\paul:
Attempting to start powershell as user "ARPEGE\paul" ...
PowerShell 7.6.0
PS C:\Users\paul> net use \\SRV-ARPEGE\Compta
System error 5 has occurred.

Access is denied.
PS C:\Users\paul> exit
```

`System error 5` : accès refusé. Notez bien la nuance. Kerberos a très bien reconnu Paul ; c'est le **partage** qui ne le laisse pas entrer. S'identifier et avoir le droit sont deux choses différentes.

Le serveur a noté ces visites :

```powershell
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Security';Id=4624} -MaxEvents 6 | ForEach-Object { $_.Properties[5].Value + ' ' + $_.Properties[10].Value }
paul Kerberos
marie Kerberos
marie NTLM
```

Les deux dernières ouvertures de session sont venues par `Kerberos`. Paul y est aussi : il s'est bien identifié, même si on ne lui a rien donné. La troisième ligne, celle de `NTLM`, date d'avant le domaine : c'est l'ancien système, qui repose sur l'empreinte du mot de passe.

### Fermer les anciens comptes

Marie, Paul et Sophie existent maintenant deux fois sur `SRV-ARPEGE`. Un compte dont plus personne ne se sert est un compte que personne ne surveille :

```powershell
PS C:\Users\Administrator> Disable-LocalUser marie,paul,sophie
PS C:\Users\Administrator> Get-LocalUser | Format-Table Name,Enabled
Name           Enabled
----           -------
adm-tech          True
Administrator     True
DefaultAccount   False
Guest            False
julien            True
marie            False
paul             False
sophie           False
```

Désactivés, et non supprimés : dans un mois, si personne ne s'est plaint, on les effacera. `adm-tech` reste, et `julien` aussi, puisque leur travail concerne ce serveur seulement.

### Les règles du domaine

Le chapitre 6 avait imposé des règles de mot de passe… au serveur. Le domaine a les siennes, et elles sont plutôt molles :

```powershell
PS C:\Users\Administrator> Get-ADDefaultDomainPasswordPolicy | Format-List ComplexityEnabled,LockoutThreshold,MinPasswordLength
ComplexityEnabled : True
LockoutThreshold  : 0
MinPasswordLength : 7
PS C:\Users\Administrator> Set-ADDefaultDomainPasswordPolicy arpege.lan -MinPasswordLength 14 -LockoutThreshold 10 -LockoutDuration 00:15:00 -LockoutObservationWindow 00:15:00
PS C:\Users\Administrator> Get-ADDefaultDomainPasswordPolicy | Format-List LockoutDuration,LockoutThreshold,MinPasswordLength
LockoutDuration   : 00:15:00
LockoutThreshold  : 10
MinPasswordLength : 14
```

Sept caractères, et `LockoutThreshold` à **0** : on pouvait essayer des mots de passe toute la nuit. Quatorze caractères, et un verrou de quinze minutes après dix erreurs. Cette fois, la règle vaut pour **tous** les comptes du domaine, sur toutes les machines, d'un seul coup.

::: warning
Pourquoi dix essais, et non trois ? Parce qu'un téléphone resté configuré avec l'ancien mot de passe suffit à en gaspiller cinq avant le café. Et parce qu'un pirate peut verrouiller exprès tout le cabinet. Dix erreurs arrêtent très bien une machine qui en essaie des milliers, sans punir quelqu'un qui a mal dormi.
:::

### Le chef a deux casquettes, et le dépanneur une seule

Le compte `ARPEGE\Administrator` a tous les pouvoirs et n'appartient à personne en particulier. Nous avons vu au chapitre 17 ce qu'il en coûte. Créons donc un compte nominatif pour administrer le domaine :

```powershell
PS C:\Users\Administrator> New-ADUser adm-domaine -DisplayName 'Administration du domaine' -UserPrincipalName adm-domaine@arpege.lan -Path "CN=Users,DC=arpege,DC=lan" -AccountPassword (Read-Host "Mot de passe" -AsSecureString) -Enabled $true
Mot de passe:
PS C:\Users\Administrator> Add-ADGroupMember 'Domain Admins' adm-domaine
PS C:\Users\Administrator> Add-ADGroupMember 'Protected Users' adm-domaine
PS C:\Users\Administrator> Get-ADGroupMember 'Domain Admins' | Format-Table name
name
----
Administrator
adm-domaine
```

Le second groupe, **Protected Users**, ne donne aucun droit : il en **retire**. Ses membres ne peuvent plus s'identifier avec NTLM, leurs secrets ne restent pas dans la mémoire des machines, et leur bracelet ne vaut que quatre heures. C'est exactement ce qu'il faut pour un compte aussi précieux.

Reste le quotidien : débloquer une imprimante, installer un logiciel. Faut-il être maître du domaine pour cela ? Surtout pas !

```powershell
PS C:\Users\Administrator> New-ADUser depannage -DisplayName 'Depannage des postes' -UserPrincipalName depannage@arpege.lan -Path "CN=Users,DC=arpege,DC=lan" -AccountPassword (Read-Host "Mot de passe" -AsSecureString) -Enabled $true
Mot de passe:
PS C:\Users\Administrator> New-ADGroup GG-Support -GroupScope Global -Path "OU=Groupes,OU=Cabinet,DC=arpege,DC=lan"
PS C:\Users\Administrator> Add-ADGroupMember GG-Support depannage
PS C:\Users\Administrator> Get-ADGroupMember GG-Support | Format-Table name
name
----
depannage
```

`GG-Support` n'a encore aucun pouvoir. Donnons-lui les postes, et rien que les postes :

```powershell
PS C:\Users\Administrator> Add-LocalGroupMember Administrators ARPEGE\GG-Support
PS C:\Users\Administrator> Get-LocalGroupMember Administrators | Format-Table Name,PrincipalSource
Name                    PrincipalSource
----                    ---------------
PC-COMPTA\Administrator Local
ARPEGE\Domain Admins    ActiveDirectory
ARPEGE\GG-Support       ActiveDirectory
```

Trois niveaux apparaissent, et c'est l'une des idées les plus importantes de ce livre :

| Niveau | Compte | Peut administrer | Se connecte sur |
|--------|--------|------------------|-----------------|
| 0 | `adm-domaine` | l'annuaire | `SRV-DOMAINE` seulement |
| 1 | `adm-tech` | les serveurs | `SRV-ARPEGE` |
| 2 | `depannage` | les postes | les postes |

Un compte ne descend jamais d'étage. Si un poste est piégé, le pirate volera au pire `depannage`, et il restera bloqué au rez-de-chaussée.

### Le jour du départ

Sophie quitte le cabinet, vendredi à midi. Combien de machines faut-il visiter ?

```powershell
PS C:\Users\Administrator> Disable-ADAccount sophie
PS C:\Users\Administrator> Get-ADUser sophie | Format-List Name,Enabled
Name    : sophie
Enabled : False
```

Aucune. Essayons d'ouvrir son poste :

```powershell
PS C:\Users\Administrator> runas /user:ARPEGE\sophie powershell
Enter the password for ARPEGE\sophie:
Attempting to start powershell as user "ARPEGE\sophie" ...
RUNAS ERROR: Unable to run - powershell.
1331: This user can't sign in because this account is currently disabled.
```

La porte est fermée partout, à la même seconde. Rappelez-vous `stagiaire`, dont le compte traînait encore bien après son départ : une ligne aurait suffi.

::: info
On **désactive** le compte d'un salarié qui part, on ne le supprime pas tout de suite. Ses fichiers portent son SID ; supprimé, le compte emporterait son nom, et vous ne liriez plus qu'une suite de chiffres.
:::

Fausse alerte, d'ailleurs : Sophie avait seulement pris son après-midi. Nous la réactivons, et nous en profitons pour vérifier quels comptes restent désactivés :

```powershell
PS C:\Users\Administrator> Enable-ADAccount sophie
PS C:\Users\Administrator> Search-ADAccount -AccountDisabled -UsersOnly | Format-Table Name
Name
----
Guest
krbtgt
```

`Guest`, l'invité que nous n'avons jamais invité, et `krbtgt`, le compte dont le secret signe tous les bracelets. Il est toujours désactivé, c'est normal : personne ne doit ouvrir de session avec lui.

### À vous de jouer

**Paul remplace Marie.** Marie prend une semaine de congé, et Paul tiendra la comptabilité. Il doit pouvoir modifier `Compta` pendant ce temps, et plus du tout ensuite. Combien de commandes faut-il, sur quelle machine, et faut-il toucher aux droits du dossier ? Une fois que c'est fait, Paul dit que « ça ne marche pas », alors que sa session est ouverte depuis ce matin. Que lui répondez-vous ?

### Correction

**Paul remplace Marie.** Une seule commande, sur le contrôleur, et aucun droit à changer :

```powershell
PS C:\Users\Administrator> Add-ADGroupMember GG-Comptabilite paul
PS C:\Users\Administrator> Get-ADPrincipalGroupMembership paul | Format-Table name
name
----
Domain Users
GG-Comptabilite
```

Le dossier connaît `GG-Comptabilite`. Paul vient d'y entrer, et il hérite de tout ce que le groupe peut faire. Dans une session **ouverte après** le changement :

```powershell
PS C:\Users\Administrator> runas /user:ARPEGE\paul powershell
Enter the password for ARPEGE\paul:
Attempting to start powershell as user "ARPEGE\paul" ...
PowerShell 7.6.0
PS C:\Users\paul> Get-Content \\SRV-ARPEGE\Compta\clients.csv
id;client;solde
1;Boulangerie Dupain;1250.40
2;Garage Moteur;8790.00
3;Cabinet Lumiere;430.15
PS C:\Users\paul> exit
```

C'est la réponse à lui donner : « fermez votre session et rouvrez-la ». La liste de vos groupes est écrite dans vos tickets, au moment où l'on vous les remet. Paul se promène avec un bracelet imprimé ce matin, sur lequel la comptabilité ne figure pas. Personne ne le corrigera au stylo.

L'erreur classique est de croire que la commande a échoué, puis d'ajouter `ARPEGE\paul` directement sur le dossier. Cela marche… et dans deux ans, quelqu'un se demandera pourquoi l'accueil lit les comptes.

La semaine est finie, Marie est bronzée :

```powershell
PS C:\Users\Administrator> Remove-ADGroupMember GG-Comptabilite paul -Confirm:$false
PS C:\Users\Administrator> Get-ADGroupMember GG-Comptabilite | Format-Table name
name
----
marie
sophie
```

Une ligne pour entrer, une ligne pour sortir. Retenez la même précaution dans l'autre sens : tant que Paul garde sa session, son ancien bracelet reste valable. Quand on retire un droit pour de bon, on fait aussi fermer la session.

::: summary
- Un compte de domaine existe **une fois** et sert partout. `ARPEGE\marie` et `marie@arpege.lan` désignent la même personne.
- Les droits vont à des **groupes** du domaine, sur le NTFS **et** sur le partage.
- Avec **Kerberos**, le serveur reçoit un **ticket**, jamais le mot de passe. `klist` montre les tickets. Les horloges doivent s'accorder à cinq minutes près.
- `Set-ADDefaultDomainPasswordPolicy` règle les mots de passe et le verrouillage de tout le domaine.
- **Protected Users** durcit les comptes les plus précieux.
- **Trois étages** : l'annuaire, les serveurs, les postes. Un compte n'en change jamais.
- `Disable-ADAccount` ferme toutes les portes d'une personne en une ligne.
:::

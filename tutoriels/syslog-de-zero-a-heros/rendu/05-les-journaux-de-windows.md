## Les journaux de Windows

Troisième et dernier monde de notre réseau : Windows. La Brûlerie en a deux représentants, le poste de la comptabilité, `PC-COMPTA`, et le serveur de fichiers, `SRV-FICHIERS`. Eux aussi tiennent un journal, et un journal très riche : Windows note le démarrage de ses services, les erreurs de ses programmes, et surtout, chaque fois qu'on le lui demande, qui s'est connecté, quand, et qui a échoué.

Mais Windows fait cavalier seul. Il ne parle pas syslog, il n'a pas de dossier `/var/log`, et ses journaux ne sont pas des fichiers texte que l'on lit avec `tail`. Il a son propre système, le **journal des événements** (*Event Log*), avec son vocabulaire et ses outils. Ce chapitre vous apprend à vous y retrouver, en comparant à chaque pas avec ce que vous connaissez déjà de Linux et de Cisco.

Nous travaillerons surtout sur `SRV-FICHIERS`. Double-cliquez dessus, puis tapez `powershell` comme au chapitre 2. Remarquez l'invite : `PS C:\Users\Administrator>`. Sur ce serveur, vous êtes connecté avec le compte `Administrator`, l'administrateur de la machine, et vous allez voir que cela compte.

### Trois journaux principaux

Sous Windows, les journaux portent des noms, et la commande PowerShell qui les manipule s'appelle `Get-WinEvent`. Avec l'option `-ListLog`, elle décrit les journaux au lieu de les lire. Demandons-lui les trois principaux :

```powershell
PS C:\Users\Administrator> Get-WinEvent -ListLog Application,System,Security
LogMode   MaximumSizeInBytes RecordCount LogName
-------   ------------------ ----------- -------
Circular            20971520           2 Application
Circular            20971520           7 System
Circular           134217728           5 Security
```

| Journal | Ce qu'il contient |
|---------|-------------------|
| `System` | la vie de Windows lui-même : démarrage, services, pilotes, réseau, heure |
| `Application` | ce que racontent les programmes installés sur la machine |
| `Security` | l'**audit** : les connexions réussies et ratées, les comptes créés, les droits utilisés… |

Les colonnes se lisent sans peine. `RecordCount`, c'est le nombre d'événements que contient le journal. `MaximumSizeInBytes`, sa taille maximale : 20 Mo pour `System` et `Application`, 128 Mo pour `Security`, le plus bavard des trois sur un serveur. Et `LogMode` dit ce qui se passe quand le journal est plein : `Circular`, c'est-à-dire que les événements les plus anciens sont effacés pour faire de la place aux nouveaux. Exactement comme le tampon du routeur Cisco, en plus grand !

::: info
Ces trois journaux ne sont pas les seuls : Windows en tient bien d'autres, souvent un par composant ou par application. Tapez `Get-WinEvent -ListLog *` pour les voir tous. Nous en croiserons un à la fin de ce chapitre.
:::

::: question
Et où sont les fichiers ? On ne peut pas les ouvrir directement ?
:::

Ils existent bien, dans le dossier `C:\Windows\System32\winevt\Logs`, avec l'extension `.evtx`. Mais ce sont des fichiers **binaires**, dans un format propre à Windows : ils ne se lisent pas comme un fichier texte. Pour les lire, il faut passer par les outils de Windows : `Get-WinEvent` dans PowerShell, `wevtutil` dans l'invite de commandes, ou l'**Observateur d'événements** (*Event Viewer*), l'outil graphique que les administrateurs Windows connaissent bien. C'est la différence de fond avec syslog : là où un message syslog est une ligne de texte que n'importe quel outil sait lire, un événement Windows est une petite fiche structurée, que seul Windows sait déchiffrer.

### Le récit du démarrage

Lisons maintenant le journal `System`, avec `-LogName`. Par défaut, `Get-WinEvent` affiche les événements **du plus récent au plus ancien**, l'inverse de `tail`. Pour lire le début de l'histoire dans l'ordre, on lui demande les plus anciens d'abord avec `-Oldest`, et on se limite aux six premiers avec `-MaxEvents` :

```powershell
PS C:\Users\Administrator> Get-WinEvent -LogName System -Oldest -MaxEvents 6
   ProviderName: Microsoft-Windows-Kernel-General

TimeCreated                      Id LevelDisplayName Message
-----------                      -- ---------------- -------
12/23/2026 11:09:08 PM           12 Information      The operating system started at system time 2026-12-23T23:09:08.976000000Z.

   ProviderName: Microsoft-Windows-Kernel-Boot

TimeCreated                      Id LevelDisplayName Message
-----------                      -- ---------------- -------
12/23/2026 11:09:08 PM           20 Information      The last shutdown's success status was true. The last boot's success status was true.

   ProviderName: EventLog

TimeCreated                      Id LevelDisplayName Message
-----------                      -- ---------------- -------
12/23/2026 11:09:08 PM         6005 Information      The Event log service was started.

   ProviderName: Service Control Manager

TimeCreated                      Id LevelDisplayName Message
-----------                      -- ---------------- -------
12/23/2026 11:09:08 PM         7036 Information      The DHCP Client service entered the running state.
12/23/2026 11:09:08 PM         7036 Information      The Windows Update service entered the running state.

   ProviderName: Microsoft-Windows-Winlogon

TimeCreated                      Id LevelDisplayName Message
-----------                      -- ---------------- -------
12/23/2026 11:09:08 PM         7001 Information      User Logon Notification for Customer Experience Improvement Program
```

PowerShell range les événements par **fournisseur** (*ProviderName*), le composant de Windows qui les a écrits, et ouvre un petit paragraphe chaque fois que le fournisseur change. On y lit le démarrage du serveur, comme on lisait celui du routeur au chapitre précédent :

- le noyau annonce que le système a démarré (`Microsoft-Windows-Kernel-General`, événement 12), et donne l'heure exacte du démarrage ;
- `Microsoft-Windows-Kernel-Boot` précise que le dernier arrêt et le dernier démarrage se sont bien passés ;
- le service des journaux lui-même démarre (`EventLog`, événement 6005) : à partir de là, Windows peut écrire ;
- le gestionnaire des services (`Service Control Manager`) note chaque service qui passe à l'état « en marche » (`running`), ici le client DHCP et Windows Update ;
- enfin, `Microsoft-Windows-Winlogon` signale l'ouverture de session de l'utilisateur.

Tous ces événements portent le niveau `Information` : tout va bien.

### Anatomie d'un événement

Tout ne va pas si bien, pourtant. Demandons l'événement **le plus récent** du journal (sans `-Oldest`, cette fois), et, plutôt qu'un tableau trop étroit, affichons ses champs sous forme de liste avec `Format-List` :

```powershell
PS C:\Users\Administrator> Get-WinEvent -LogName System -MaxEvents 1 | Format-List TimeCreated,ProviderName,Id,LevelDisplayName,Message
TimeCreated      : 12/23/2026 11:09:08 PM
ProviderName     : Microsoft-Windows-Time-Service
Id               : 134
LevelDisplayName : Warning
Message          : NtpClient was unable to set a manual peer to use as a time source because of DNS resolution error on 'time.windows.com'. NtpClient will try again in 15 minutes and double the reattempt interval thereafter. The error was: No such host is known. (0x80072AF9)
```

Voilà un avertissement (`Warning`). Le service de temps de Windows (`Microsoft-Windows-Time-Service`) a voulu régler l'horloge du serveur sur `time.windows.com`, le serveur de temps de Microsoft, et il n'a pas réussi à trouver son adresse : notre laboratoire n'a pas accès à Internet. Il réessaiera dans 15 minutes. Rien de grave pour nous, mais c'est exactement le genre d'information qu'un journal sert à faire remonter : nous reparlerons des horloges dans la partie 4.

Découpons cette fiche, comme nous l'avons fait pour une ligne syslog et pour un message Cisco :

| Champ | Exemple | Signification |
|-------|---------|---------------|
| `TimeCreated` | `12/23/2026 11:09:08 PM` | le moment de l'événement, à l'heure locale de la machine |
| `ProviderName` | `Microsoft-Windows-Time-Service` | qui parle : le composant qui a écrit l'événement |
| `Id` | `134` | le numéro de l'événement |
| `LevelDisplayName` | `Warning` | la gravité |
| `Message` | `NtpClient was unable to…` | ce qui s'est passé, en clair |

L'`Id` joue le même rôle que le mnémonique d'un message Cisco : pour un fournisseur donné, l'événement 134 désigne **toujours** la même situation, quelle que soit la machine. C'est lui que l'on cherche dans la documentation de Microsoft, et lui que l'on surveille. Attention, le numéro seul ne suffit pas : deux fournisseurs différents peuvent utiliser le même numéro pour des choses sans rapport. Un événement se désigne donc par le couple fournisseur et numéro.

La gravité, enfin, n'a que cinq niveaux sous Windows, contre huit pour syslog. Les voici, avec la valeur numérique que leur donne la documentation de `Get-WinEvent`, et leur équivalent le plus proche chez syslog :

| Niveau Windows | Valeur | Équivalent syslog |
|----------------|--------|-------------------|
| `Critical` | 1 | `crit` (2) |
| `Error` | 2 | `err` (3) |
| `Warning` | 3 | `warning` (4) |
| `Information` | 4 | `notice` (5) ou `info` (6) |
| `Verbose` | 5 | `debug` (7) |

Ici aussi, plus le nombre est petit, plus c'est grave. Mais les échelles ne se superposent pas : Windows n'a pas d'équivalent à `emerg` ni à `alert`, et il range dans `Information` aussi bien le banal que le notable. Le jour où il faudra traduire un événement Windows en message syslog, il faudra choisir une correspondance ; nous y reviendrons dans la partie 2.

::: remember
Un événement Windows est une fiche : une date (`TimeCreated`), un fournisseur (`ProviderName`), un numéro (`Id`), un niveau (`LevelDisplayName`) et un message. Le couple fournisseur et numéro désigne toujours la même situation.
:::

### Provoquer des événements

Comme sur le routeur, faisons naître quelques événements. Le gestionnaire des services écrit dans le journal `System` chaque fois qu'un service change d'état. Arrêtons puis redémarrons le service d'impression, le *Spooler*, avec `Stop-Service` et `Start-Service`, puis relisons les quatre derniers événements :

```powershell
PS C:\Users\Administrator> Stop-Service Spooler
PS C:\Users\Administrator> Start-Service Spooler
PS C:\Users\Administrator> Get-WinEvent -LogName System -MaxEvents 4
   ProviderName: Service Control Manager

TimeCreated                      Id LevelDisplayName Message
-----------                      -- ---------------- -------
12/23/2026 11:14:20 PM         7036 Information      The Print Spooler service entered the running state.
12/23/2026 11:14:20 PM         7035 Information      The Print Spooler service was successfully sent a start control.
12/23/2026 11:14:20 PM         7036 Information      The Print Spooler service entered the stopped state.
12/23/2026 11:14:20 PM         7035 Information      The Print Spooler service was successfully sent a stop control.
```

Pour chaque opération, deux événements, à lire de bas en haut puisque le plus récent est en tête :

- **7035** : le gestionnaire des services a bien transmis l'ordre (`stop`, puis `start`) au service ;
- **7036** : le service a effectivement changé d'état (`stopped`, puis `running`).

La distinction a son utilité : un 7035 sans le 7036 qui devrait le suivre, c'est un service qui a reçu un ordre et ne l'a pas exécuté.

Arrêter un service est pourtant une opération d'administrateur. Essayez la même chose sur `PC-COMPTA`, où vous êtes connecté avec le compte `User`, un simple utilisateur :

```powershell
PS C:\Users\User> Stop-Service Spooler
Stop-Service: Service 'Print Spooler (Spooler)' cannot be stopped due to the following error: Cannot open 'Spooler' service on computer '.'.
```

PowerShell nomme le service, avec son nom d'affichage puis son nom court entre parenthèses, et donne la raison du refus : il n'a pas pu « ouvrir » le service, c'est-à-dire obtenir de Windows le droit de lui donner des ordres. L'ordre n'a donc jamais été transmis, et vous ne trouverez ni 7035 ni 7036 dans le journal `System` de `PC-COMPTA`.

### Écrire son propre événement

Sous Linux, `logger` nous permettait d'écrire nos propres messages. Windows a un équivalent, la commande `eventcreate`, que l'on peut taper aussi bien dans l'invite de commandes que dans PowerShell. Il faut lui donner le type de l'événement (`/T`, ici un avertissement), son numéro (`/ID`, entre 1 et 1000), le journal où l'écrire (`/L`), le nom de la source (`/SO`, notre « fournisseur ») et le texte (`/D`). Signalons, comme au chapitre 3, que le four numéro 2 chauffe trop :

```powershell
PS C:\Users\Administrator> eventcreate /T WARNING /ID 100 /L APPLICATION /SO Brulerie /D "Four numero 2 en surchauffe"
SUCCESS: An event of type 'WARNING' was created in the 'APPLICATION' log with 'Brulerie' as the source.
PS C:\Users\Administrator> Get-WinEvent -LogName Application -MaxEvents 1 | Format-List TimeCreated,ProviderName,Id,LevelDisplayName,Message
TimeCreated      : 12/23/2026 11:14:50 PM
ProviderName     : Brulerie
Id               : 100
LevelDisplayName : Warning
Message          : Four numero 2 en surchauffe
```

Notre événement est là, dans le journal `Application`, au nom de la source `Brulerie`, avec le niveau `Warning` et le numéro 100 que nous avons choisis. C'est ainsi qu'un script d'administration peut laisser une trace dans les journaux de Windows, à côté de celles des programmes.

### Filtrer

Sur un vrai serveur, les journaux comptent des dizaines de milliers d'événements. Il faut savoir trier. `Get-WinEvent` le fait avec l'option `-FilterHashtable`, qui prend une liste de critères entre `@{` et `}`, séparés par des points-virgules. Par exemple, tous les événements de notre source `Brulerie` dans le journal `Application` :

```powershell
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Application'; ProviderName='Brulerie'}
   ProviderName: Brulerie

TimeCreated                      Id LevelDisplayName Message
-----------                      -- ---------------- -------
12/23/2026 11:14:50 PM          100 Warning          Four numero 2 en surchauffe
```

C'est l'équivalent de `journalctl -t brulerie`. Et pour l'équivalent de `journalctl -p warning`, on filtre sur le niveau, avec les valeurs numériques du tableau plus haut. Voici les erreurs (2) et les avertissements (3) du journal `System` :

```powershell
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='System'; Level=2,3}
   ProviderName: Microsoft-Windows-Time-Service

TimeCreated                      Id LevelDisplayName Message
-----------                      -- ---------------- -------
12/23/2026 11:09:08 PM          134 Warning          NtpClient was unable to set a manual peer to use as a time source because of DNS resolution error on 'time.windows.com'. NtpClient will try again in 15 minutes and double the reattempt interval thereafter. The error was: No such host is known. (0x80072AF9)
```

Seul l'avertissement du service de temps ressort : le démarrage et nos manipulations du *Spooler* n'étaient que des `Information`.

::: info
Une différence avec syslog : `Level=3` ne veut pas dire « 3 et plus grave », mais « exactement 3 ». Pour un seuil, il faut donc énumérer les niveaux voulus, comme nous venons de le faire avec `Level=2,3`. Les autres critères courants sont `Id` (un ou plusieurs numéros), `StartTime` et `EndTime` (une période).
:::

### Le journal de sécurité

Venons-en au plus précieux des trois : `Security`. C'est là que Windows note les connexions, réussies ou ratées. Autant dire que c'est le premier journal qu'on lit quand on soupçonne une intrusion… et le premier qu'un intrus aimerait lire, ou effacer.

Windows le protège donc. Passez sur `PC-COMPTA`, où vous êtes connecté avec le compte `User`, un simple utilisateur, et essayez de le lire :

```powershell
PS C:\Users\User> Get-WinEvent -LogName Security -MaxEvents 1
Get-WinEvent: Attempted to perform an unauthorized operation.
```

Refusé. Le journal `Security` n'est lisible que par les administrateurs de la machine (et par les membres d'un groupe prévu pour cela, *Event Log Readers*). C'est la même idée que sous Linux, où `/var/log/auth.log` n'est lisible que par `root` et le groupe `adm`.

Retour sur `SRV-FICHIERS`. Pour avoir quelque chose à y lire, jouons à nouveau les intrus : depuis le terminal de `PC-ADMIN`, essayons de nous connecter en SSH au serveur de fichiers avec le compte `Administrator` et un mauvais mot de passe, comme nous l'avions fait au chapitre 3 contre `SRV-WEB` :

```console
root@pc-admin:~# sshpass -p mauvais ssh -o StrictHostKeyChecking=no Administrator@srv-fichiers hostname
Warning: Permanently added 'srv-fichiers' (ED25519) to the list of known hosts.
Permission denied, please try again.
root@pc-admin:~# echo $?
5
```

Refusé, évidemment. Sur `SRV-FICHIERS`, cherchons dans le journal `Security` le dernier échec de connexion. Sous Windows, il porte le numéro **4625**, un numéro à connaître par cœur :

```powershell
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4625} -MaxEvents 1 | Format-List TimeCreated,Id,KeywordsDisplayNames,Message
TimeCreated          : 12/23/2026 11:15:20 PM
Id                   : 4625
KeywordsDisplayNames : {Audit Failure}
Message              : An account failed to log on.

Subject:
	Security ID:		S-1-5-18
	Account Name:		SRV-FICHIERS$
	Account Domain:		WORKGROUP
	Logon ID:		0x3E7

Logon Type:			8

Account For Which Logon Failed:
	Security ID:		S-1-5-21-3623811015-3361044348-30300820-500
	Account Name:		Administrator
	Account Domain:		SRV-FICHIERS

Failure Information:
	Failure Reason:		Unknown user name or bad password.
	Status:			0xC000006D
	Sub Status:		0xC000006A

Process Information:
	Caller Process ID:	0x440
	Caller Process Name:	C:\Windows\System32\OpenSSH\sshd.exe

Network Information:
	Workstation Name:	SRV-FICHIERS
	Source Network Address:	-
	Source Port:		-

Detailed Authentication Information:
	Logon Process:		Advapi
	Authentication Package:	Negotiate
	Transited Services:	-
	Package Name (NTLM only):	-
	Key Length:		0
```

Le message est long, mais très bien rangé :

- `KeywordsDisplayNames` vaut `{Audit Failure}` : dans le journal `Security`, on ne parle pas de gravité, mais de **succès** ou d'**échec** d'audit ;
- `Account For Which Logon Failed` : le compte visé, `Administrator` ;
- `Failure Information` : la raison, nom d'utilisateur inconnu ou mauvais mot de passe (Windows ne dit volontairement pas lequel des deux) ;
- `Logon Type: 8` : le type d'ouverture de session. Le type 8 signifie que le mot de passe a été transmis en clair à Windows, ce que fait le serveur SSH après l'avoir reçu, chiffré, de son client ;
- `Caller Process Name` : le programme qui a demandé l'ouverture de session, `sshd.exe`, le serveur SSH. Juste au-dessus, `Caller Process ID` donne son numéro de processus, écrit en hexadécimal comme le veut l'habitude de Windows.

Vérifions que c'est bien lui, en demandant à PowerShell le processus `sshd` :

```powershell
PS C:\Users\Administrator> Get-Process sshd
 NPM(K)    PM(M)      WS(M)     CPU(s)      Id  SI ProcessName
 ------    -----      -----     ------      --  -- -----------
     12     8.00      17.58       0.40    1088   0 sshd
```

La colonne `Id` donne 1088. Et `0x440`, en hexadécimal, vaut 4 × 256 + 4 × 16 + 0 = 1024 + 64 = 1088 : c'est le même processus.

Il manque pourtant l'essentiel : **d'où** venait l'attaque ? `Source Network Address` ne contient qu'un tiret. Ce n'est pas Windows qui a reçu la connexion réseau, c'est le serveur SSH, qui a seulement demandé à Windows de vérifier un mot de passe. Pour l'adresse de l'attaquant, il faut lire le journal du serveur SSH lui-même, qui a le sien :

```powershell
PS C:\Users\Administrator> Get-WinEvent -LogName OpenSSH/Operational -MaxEvents 2
   ProviderName: OpenSSH

TimeCreated                      Id LevelDisplayName Message
-----------                      -- ---------------- -------
12/23/2026 11:15:20 PM            4 Information      sshd: Connection closed by authenticating user Administrator 192.168.10.20 port 56074 [preauth]
12/23/2026 11:15:20 PM            4 Information      sshd: Failed password for Administrator from 192.168.10.20 port 56074 ssh2
```

Surprise : ces lignes, vous les connaissez ! `Failed password for Administrator from 192.168.10.20 port … ssh2` : c'est mot pour mot le message que `sshd` écrivait dans `/var/log/auth.log` sur `SRV-WEB`. Le serveur SSH de Windows est le même programme, OpenSSH, et il écrit ses messages façon syslog, simplement rangés dans un journal Windows, `OpenSSH/Operational`. On y trouve l'adresse de `PC-ADMIN`, `192.168.10.20`.

C'est un bon exemple de ce qui nous attend : pour reconstituer un incident, il faut souvent croiser **plusieurs journaux**, et parfois plusieurs machines. Tout l'intérêt de la centralisation est là.

### L'ancêtre : wevtutil

Avant PowerShell, les administrateurs avaient `wevtutil`, une commande de l'invite de commandes que l'on trouve encore partout dans les scripts. Elle sait tout faire : lister les journaux (`wevtutil el`), décrire leur configuration (`wevtutil gl System`), les vider (`wevtutil cl`)… et lire leurs événements avec `qe` (*query events*). Relisons notre événement du four, le plus récent (`/rd:true`, *reverse direction*) et un seul (`/c:1`), en texte (`/f:text`) :

```powershell
PS C:\Users\Administrator> wevtutil qe Application /c:1 /rd:true /f:text
Event[0]:
  Log Name: Application
  Source: Brulerie
  Date: 2026-12-23T23:14:50.988
  Event ID: 100
  Task: N/A
  Level: Warning
  Opcode: Info
  Keyword: Classic
  User: N/A
  User Name: N/A
  Computer: SRV-FICHIERS
  Description:
Four numero 2 en surchauffe
```

On y retrouve les mêmes informations, présentées autrement. Le champ `Keyword: Classic` rappelle que `eventcreate` écrit des événements à l'ancienne mode, sans les métadonnées des fournisseurs modernes.

::: summary
- Windows ne parle pas syslog : il tient un **journal des événements**, dans des fichiers binaires `.evtx` qu'on lit avec `Get-WinEvent` (PowerShell), `wevtutil` (invite de commandes) ou l'Observateur d'événements.
- Trois journaux principaux : `System` (Windows et ses services), `Application` (les programmes), `Security` (l'audit, réservé aux administrateurs).
- Un événement est une fiche : `TimeCreated`, `ProviderName`, `Id`, `LevelDisplayName`, `Message`. Le couple fournisseur et numéro désigne toujours la même situation.
- Cinq niveaux : `Critical` (1), `Error` (2), `Warning` (3), `Information` (4), `Verbose` (5) ; dans `Security`, on parle de succès et d'échec d'audit.
- `-LogName`, `-MaxEvents`, `-Oldest` pour lire ; `-FilterHashtable @{…}` pour filtrer par journal, source, numéro, niveau ou période ; `Format-List` pour voir une fiche en entier.
- `eventcreate` écrit un événement, comme `logger` sous Linux.
- Un échec de connexion, c'est l'événement **4625** du journal `Security` ; le serveur SSH de Windows écrit en plus ses propres messages, façon syslog, dans `OpenSSH/Operational`.
:::

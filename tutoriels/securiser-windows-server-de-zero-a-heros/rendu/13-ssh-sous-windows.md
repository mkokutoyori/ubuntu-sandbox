## SSH sous Windows

Le Bureau à distance affiche un écran entier pour, bien souvent, taper une seule commande. Les administrateurs Linux ont depuis toujours un outil plus léger : **SSH** (*Secure Shell*), qui ouvre une ligne de commande chiffrée sur une machine distante. Depuis Windows Server 2019, Microsoft le livre avec le système, et c'est le même **OpenSSH** que sous Linux.

Dans ce chapitre, nous allons l'installer, nous y connecter, puis faire ce que le Bureau à distance ne permet pas facilement : **supprimer le mot de passe**. À la fin, le pirate pourra connaître tous les mots de passe du cabinet, il n'entrera pas par là.

### Installer le serveur

OpenSSH fait partie des *capacités* de Windows : des morceaux facultatifs que l'on ajoute au besoin. Demandons où nous en sommes, avec `-Online` pour désigner le Windows en marche :

```powershell
PS C:\Users\Administrator> Get-WindowsCapability -Online -Name OpenSSH*
Name  : OpenSSH.Client~~~~0.0.1.0
State : Installed

Name  : OpenSSH.Server~~~~0.0.1.0
State : NotPresent
```

Le **client** est là, le **serveur** non. C'est une bonne chose : ce qui n'est pas installé ne s'attaque pas. Ajoutons-le :

```powershell
PS C:\Users\Administrator> Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0
Path          :
Online        : True
RestartNeeded : False
```

L'installation crée un service, `sshd` (le *d* final vient de *daemon*, le mot d'Unix pour « service »). Mais elle ne le démarre pas :

```powershell
PS C:\Users\Administrator> Get-Service sshd | Format-List Name,DisplayName,Status,StartType
Name        : sshd
DisplayName : OpenSSH SSH Server
Status      : Stopped
StartType   : Manual
PS C:\Users\Administrator> Start-Service sshd
PS C:\Users\Administrator> Set-Service -Name sshd -StartupType Automatic
PS C:\Users\Administrator> Get-Service sshd | Format-List Name,DisplayName,Status,StartType
Name        : sshd
DisplayName : OpenSSH SSH Server
Status      : Running
StartType   : Automatic
```

::: warning
`Start-Service` démarre le service **maintenant** ; `Set-Service -StartupType Automatic` le démarrera **à chaque allumage**. Oubliez le second, et votre accès disparaîtra au prochain redémarrage du serveur, en général un dimanche soir.
:::

L'installation a aussi ouvert le pare-feu :

```powershell
PS C:\Users\Administrator> Get-NetFirewallRule -Name *ssh* | Format-List Name,DisplayName,Enabled,Direction,Action
Name        : OpenSSH-Server-In-TCP
DisplayName : OpenSSH Server (sshd)
Enabled     : True
Direction   : Inbound
Action      : Allow
PS C:\Users\Administrator> netstat -an | Select-String ":22 "
  TCP    0.0.0.0:22             0.0.0.0:0              LISTENING
  TCP    [::]:22                [::]:0                 LISTENING
```

Le port de SSH est le **22**. La règle ne précise aucune adresse : tout le monde peut frapper. Nous y reviendrons.

### À qui parlons-nous ?

Vous vous rappelez le chapitre 8 : ce qui traverse le réseau peut être intercepté. Avant de donner un mot de passe à un serveur, il faut donc être sûr que c'est le bon. Pour cela, chaque serveur SSH fabrique à son premier démarrage une **clé d'hôte**, sa carte d'identité. Elle est longue ; on en compare un résumé, l'**empreinte**. Lisons-la sur la console du serveur, là où personne ne peut nous mentir :

```powershell
PS C:\Users\Administrator> ssh-keygen -lf C:\ProgramData\ssh\ssh_host_ed25519_key.pub
256 SHA256:lrN22VuztBryyaB4O/R1cuPwIxBz/8JCAw4qKRpskA4 system@SRV-ARPEGE (ED25519)
```

Notez cette empreinte, puis passez sur `PC-ADMIN`. La commande s'écrit `ssh utilisateur@machine` :

```powershell
PS C:\Users\User> ssh adm-tech@192.168.20.10
The authenticity of host '192.168.20.10 (192.168.20.10)' can't be established.
ED25519 key fingerprint is SHA256:lrN22VuztBryyaB4O/R1cuPwIxBz/8JCAw4qKRpskA4.
This key is not known by any other names
Are you sure you want to continue connecting (yes/no/[fingerprint])? yes
Warning: Permanently added '192.168.20.10' (ED25519) to the list of known hosts.
adm-tech@192.168.20.10's password:
Microsoft Windows [Version 10.0.20348.587]
(c) Microsoft Corporation. All rights reserved.
```

SSH ne connaît pas encore ce serveur, et il nous demande si l'empreinte est la bonne. Comparez-la avec celle de la console. Elles sont identiques ? Alors, et alors seulement, on répond `yes`. Le mot de passe, lui, ne s'affiche pas quand on le tape.

::: warning
Presque tout le monde répond `yes` sans regarder. C'est pourtant la seule question qui vous protège d'un pirate placé entre vous et le serveur. Si l'empreinte ne correspond pas, on répond `no` et on cherche pourquoi.
:::

Nous voilà dans l'invite de commandes `cmd` du serveur. Regardons qui nous sommes, puis repartons (`findstr` est le `Select-String` de `cmd` : il ne garde que les lignes qui contiennent un mot) :

```powershell
C:\Users\adm-tech>hostname
SRV-ARPEGE
C:\Users\adm-tech>whoami /groups | findstr /i "Label"
Mandatory Label\High Mandatory Level                          Label            S-1-16-12288
C:\Users\adm-tech>exit
Connection to 192.168.20.10 closed.
PS C:\Users\User> hostname
PC-ADMIN
```

Niveau d'intégrité **High** ! Au chapitre 11, par le Bureau à distance, le même `adm-tech` arrivait en **Medium**, avec un jeton filtré par l'UAC. Par SSH, il n'y a pas de bureau, donc personne pour cliquer sur « Oui » : un administrateur reçoit tout de suite son jeton complet. Raison de plus pour bien garder cette porte.

L'empreinte acceptée est rangée dans le profil, dans le fichier `known_hosts` :

```powershell
PS C:\Users\User> Get-Content C:\Users\User\.ssh\known_hosts
192.168.20.10 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAINbDPlceROAAa/QTbh5PReBlv6Zt8gA55Jll5IAQbnyV
```

La question ne sera plus posée pour ce serveur. Et si un jour sa clé change, SSH refusera de se connecter avec un avertissement en lettres capitales. Il peut y avoir une bonne raison, comme un serveur réinstallé. Vérifiez-la avant d'effacer quoi que ce soit.

### Une clé à la place du mot de passe

Un mot de passe a un défaut que rien ne corrige : pour prouver qu'on le connaît, il faut le donner. Et on peut le deviner, le voler ou le réutiliser ailleurs.

SSH propose mieux : une **paire de clés**. La clé **publique** est un cadenas ouvert, que vous pouvez distribuer à tous les serveurs. La clé **privée** ouvre ce cadenas, et ne quitte jamais votre poste. À la connexion, le serveur envoie un défi que seule la clé privée sait relever : vous prouvez que vous l'avez **sans jamais la montrer**.

Fabriquons la nôtre sur `PC-ADMIN`. `ed25519` est le nom d'un type de clé moderne, court et solide. À la première question, appuyez sur Entrée pour garder l'emplacement proposé ; aux deux suivantes, tapez `Mon-vieux-trousseau-rouille` :

```powershell
PS C:\Users\User> ssh-keygen -t ed25519
Generating public/private ed25519 key pair.
Enter file in which to save the key (C:\Users\User/.ssh/id_ed25519):
Enter passphrase (empty for no passphrase):
Enter same passphrase again:
Your identification has been saved in C:\Users\User/.ssh/id_ed25519
Your public key has been saved in C:\Users\User/.ssh/id_ed25519.pub
The key fingerprint is:
SHA256:/JfuYAYLANrncetN7aYDIG8WVIpQ2JyXA6KMeCLjbJM user@PC-ADMIN
The key's randomart image is:
+--[ED25519 256]--+
|o=+o o.          |
|*=+o=.           |
|O.+o=..          |
|++ooo+ o .       |
| E o.oo S .      |
|. . +..+ =   .   |
|   o  ..o B o    |
|        .= +     |
|        .. .o    |
+----[SHA256]-----+
```

::: question
Une phrase secrète ? Je croyais qu'on supprimait le mot de passe !
:::

Elle ne part jamais sur le réseau. Elle chiffre la clé privée **sur votre disque** : si on vous vole votre portable, le voleur a un fichier dont il ne peut rien faire. Il faudrait désormais vous voler deux choses, le fichier et la phrase.

```powershell
PS C:\Users\User> Get-ChildItem C:\Users\User\.ssh | Format-Table Name,Length
Name           Length
----           ------
id_ed25519        444
id_ed25519.pub     95
known_hosts        95
PS C:\Users\User> Get-Content C:\Users\User\.ssh\id_ed25519.pub
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDud0v4kc8KU90GoMt3H3RLBXuXmG/c8WspXyhCo4BO3 user@PC-ADMIN
```

Le fichier sans extension est la clé privée : on ne la copie pas, on ne l'envoie pas, on ne la montre pas. Le fichier `.pub` est la clé publique. C'est lui que nous allons porter sur le serveur, avec `scp`, la commande de copie de SSH :

```powershell
PS C:\Users\User> scp C:\Users\User\.ssh\id_ed25519.pub adm-tech@192.168.20.10:C:/Users/adm-tech/cle.pub
id_ed25519.pub                               100%   95     0.1KB/s   00:00
```

### Où poser la clé publique ?

Regardons la configuration du serveur, `sshd_config`. `Select-String "^[^#]"` ne garde que les lignes qui ne commencent pas par un `#`, donc sans les commentaires :

```powershell
PS C:\Users\Administrator> Get-Content C:\ProgramData\ssh\sshd_config | Select-String "^[^#]"
AuthorizedKeysFile	.ssh/authorized_keys
Subsystem	sftp	sftp-server.exe
Match Group administrators
       AuthorizedKeysFile __PROGRAMDATA__/ssh/administrators_authorized_keys
```

D'ordinaire, chaque utilisateur range ses clés autorisées dans `.ssh\authorized_keys`, dans son propre profil. Mais lisez les deux dernières lignes : pour les membres du groupe **administrators**, le fichier est ailleurs, et il est commun à tous. C'est **la** surprise de SSH sous Windows : un administrateur qui pose sa clé dans son profil, comme sous Linux, ne comprend pas pourquoi elle est ignorée.

::: info
Pourquoi cette différence ? Un programme malveillant lancé sans élévation peut écrire dans votre profil. S'il pouvait y ajouter sa propre clé, il lui suffirait de revenir par SSH pour obtenir un jeton complet. Le dossier `C:\ProgramData\ssh`, lui, n'est modifiable que par un vrai administrateur.
:::

Posons donc notre clé au bon endroit :

```powershell
PS C:\Users\Administrator> Copy-Item C:\Users\adm-tech\cle.pub C:\ProgramData\ssh\administrators_authorized_keys
PS C:\Users\Administrator> Remove-Item C:\Users\adm-tech\cle.pub
PS C:\Users\Administrator> icacls C:\ProgramData\ssh\administrators_authorized_keys
C:\ProgramData\ssh\administrators_authorized_keys NT AUTHORITY\SYSTEM:(I)(F)
                                                  BUILTIN\Administrators:(I)(F)
                                                  NT AUTHORITY\Authenticated Users:(I)(RX)

Successfully processed 1 files; Failed processing 0 files
```

Tout utilisateur connecté (`Authenticated Users`) peut lire ce fichier. Ce n'est pas une faille, puisqu'une clé publique n'est pas un secret. Mais inutile de révéler qui administre le serveur, et Microsoft recommande de réserver ce fichier aux administrateurs et au système. Avec les options du chapitre 7 :

```powershell
PS C:\Users\Administrator> icacls C:\ProgramData\ssh\administrators_authorized_keys /inheritance:r /grant "Administrators:F" /grant "SYSTEM:F"
processed file: C:\ProgramData\ssh\administrators_authorized_keys
Successfully processed 1 files; Failed processing 0 files
PS C:\Users\Administrator> icacls C:\ProgramData\ssh\administrators_authorized_keys
C:\ProgramData\ssh\administrators_authorized_keys BUILTIN\Administrators:(F)
                                                  NT AUTHORITY\SYSTEM:(F)

Successfully processed 1 files; Failed processing 0 files
```

::: warning
Si un compte ordinaire avait le droit d'**écrire** dans ce fichier, il pourrait s'y ajouter et devenir administrateur. `sshd` le vérifie lui-même : dans ce cas, il ignore le fichier entier et note `Bad permissions` dans son journal. Pensez-y si une clé « ne marche pas ».
:::

Essayons. Quand on ajoute une commande après l'adresse, SSH l'exécute et rend la main :

```powershell
PS C:\Users\User> ssh adm-tech@192.168.20.10 hostname
Enter passphrase for key 'C:\Users\User/.ssh/id_ed25519':
SRV-ARPEGE
```

SSH a demandé la phrase de **notre clé**, sur notre poste, et plus le mot de passe du serveur.

### L'agent : taper la phrase une seule fois

Taper cette phrase à chaque commande serait vite pénible, et l'on finirait par s'en passer. L'**agent SSH** garde la clé déverrouillée pour nous. C'est un service, désactivé au départ. Changer un service est un geste d'administrateur, même sur notre propre poste : il nous faut une console élevée, comme au chapitre 9. Le compte de travail de `PC-ADMIN` n'est pas administrateur, et c'est très bien ainsi : l'UAC nous demande donc un compte qui l'est. C'est `Administrator`, avec le mot de passe `Arpege2020`. On referme la console aussitôt :

```powershell
PS C:\Users\User> Start-Process pwsh -Verb RunAs
User Account Control
Do you want to allow this app to make changes to your device?

PowerShell 7
Verified publisher: Microsoft Corporation
File origin: Hard drive on this computer

To continue, enter an admin user name and password.
User name: Administrator
Password:
PS C:\Windows\System32> Set-Service ssh-agent -StartupType Automatic
PS C:\Windows\System32> Start-Service ssh-agent
PS C:\Windows\System32> Get-Service ssh-agent | Format-List Name,Status,StartType
Name      : ssh-agent
Status    : Running
StartType : Automatic
PS C:\Windows\System32> exit
```

::: question
Attendez, `Arpege2020` ? On ne l'avait pas changé, celui-là ?
:::

Sur le **serveur**, oui. Chaque machine a son propre compte `Administrator`, avec son propre mot de passe, et personne n'a pensé aux postes. C'est très courant, et très dangereux : un seul poste volé livre le mot de passe de tous les autres. Prenez-en note, nous réglerons cela avec Active Directory. En attendant, confions la clé à l'agent, en tapant la phrase une dernière fois :

```powershell
PS C:\Users\User> ssh-add
Enter passphrase for C:\Users\User/.ssh/id_ed25519:
Identity added: C:\Users\User/.ssh/id_ed25519 (user@PC-ADMIN)
```

```powershell
PS C:\Users\User> ssh-add -l
256 SHA256:/JfuYAYLANrncetN7aYDIG8WVIpQ2JyXA6KMeCLjbJM user@PC-ADMIN (ED25519)
PS C:\Users\User> ssh adm-tech@192.168.20.10 hostname
SRV-ARPEGE
```

Plus rien à taper, et pourtant aucun mot de passe n'a circulé.

### Fermer la porte aux mots de passe

Pour l'instant, la clé est seulement **possible** : le pirate peut toujours essayer des mots de passe. Changeons trois réglages de `sshd_config`, après en avoir gardé une copie :

| Réglage | Effet |
|---------|-------|
| `PasswordAuthentication no` | plus aucun mot de passe : une clé, ou rien |
| `MaxAuthTries 3` | trois essais par connexion au lieu de six |
| `AllowGroups administrators` | seuls les membres de ce groupe peuvent se connecter |

Dans le fichier d'origine, les réglages par défaut sont écrits en commentaire. `-replace` les remplace par les nôtres, et `` `n `` insère un retour à la ligne :

```powershell
PS C:\Users\Administrator> Copy-Item C:\ProgramData\ssh\sshd_config C:\ProgramData\ssh\sshd_config.avant
PS C:\Users\Administrator> $config = Get-Content C:\ProgramData\ssh\sshd_config
PS C:\Users\Administrator> $config = $config -replace '^#PasswordAuthentication yes','PasswordAuthentication no'
PS C:\Users\Administrator> $config = $config -replace '^#MaxAuthTries 6',"MaxAuthTries 3`nAllowGroups administrators"
PS C:\Users\Administrator> $config | Set-Content C:\ProgramData\ssh\sshd_config
PS C:\Users\Administrator> Get-Content C:\ProgramData\ssh\sshd_config | Select-String "^[^#]"
MaxAuthTries 3
AllowGroups administrators
AuthorizedKeysFile	.ssh/authorized_keys
PasswordAuthentication no
Subsystem	sftp	sftp-server.exe
Match Group administrators
       AuthorizedKeysFile __PROGRAMDATA__/ssh/administrators_authorized_keys
```

::: warning
Pourquoi ne pas simplement ajouter nos lignes à la fin ? Parce que le fichier se termine par `Match Group administrators` : tout ce qui suit ne vaut que **pour ce groupe**. Un `PasswordAuthentication no` posé là laisserait les mots de passe ouverts à tous les autres comptes, sans le moindre message d'erreur. Les réglages généraux vont **avant** le premier `Match`.
:::

Une faute de frappe dans ce fichier, et `sshd` ne redémarre plus. L'option `-t` vérifie la configuration sans rien toucher ; pas de réponse, pas d'erreur :

```powershell
PS C:\Users\Administrator> C:\Windows\System32\OpenSSH\sshd.exe -t
PS C:\Users\Administrator> Restart-Service sshd
PS C:\Users\Administrator> Get-Service sshd
Status   Name               DisplayName
------   ----               -----------
Running  sshd               OpenSSH SSH Server
```

Avant de crier victoire, le réflexe de tout administrateur : vérifier qu'il peut **encore entrer**, et garder sa console ouverte sur le serveur tant que l'essai n'a pas réussi.

```powershell
PS C:\Users\User> ssh adm-tech@192.168.20.10 hostname
SRV-ARPEGE
```

### Retour chez le pirate

```console
user@pc-pirate:~$ nmap -Pn -sV -p 22 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-21 09:59 UTC
Nmap scan report for 192.168.20.10
Host is up (0.00023s latency).
PORT   STATE SERVICE VERSION
22/tcp open  ssh     OpenSSH for_Windows_8.6 (protocol 2.0)

Service detection performed. Please report any incorrect results at https://nmap.org/submit/ .
Nmap done: 1 IP address (1 host up) scanned in 0.00 seconds
user@pc-pirate:~$ ssh -o StrictHostKeyChecking=no adm-tech@192.168.20.10
Warning: Permanently added '192.168.20.10' (ED25519) to the list of known hosts.
adm-tech@192.168.20.10: Permission denied (publickey).
user@pc-pirate:~$ ssh -o StrictHostKeyChecking=no marie@192.168.20.10
marie@192.168.20.10: Permission denied (publickey).
```

`Permission denied (publickey)` : entre parenthèses, le serveur donne ce qu'il accepte, une clé et rien d'autre. Le pirate n'a même pas été invité à taper un mot de passe. Il n'y a plus rien à deviner, et plus de compte à verrouiller en boucle comme au chapitre précédent.

SSH tient son propre journal, `OpenSSH/Operational` :

```powershell
PS C:\Users\Administrator> Get-WinEvent -LogName OpenSSH/Operational -MaxEvents 30 | Where-Object Message -match "203.0.113.66|Accepted" | Select-Object -First 5 -ExpandProperty Message
sshd: Connection closed by invalid user marie 203.0.113.66 port 42486 [preauth]
sshd: User marie from 203.0.113.66 not allowed because none of user's groups are listed in AllowGroups
sshd: Connection closed by authenticating user adm-tech 203.0.113.66 port 42470 [preauth]
sshd: Connection closed by 203.0.113.66 port 42454
sshd: Connection closed by 203.0.113.66 port 42442
```

La réponse faite au pirate est la même pour Marie et pour `adm-tech` ; la vraie raison n'est écrite que dans le journal. C'est voulu : on n'explique pas à un inconnu pourquoi il n'entre pas.

Reste qu'il **atteint** toujours le service. Même remède qu'au chapitre 12 :

```powershell
PS C:\Users\Administrator> New-NetFirewallRule -Name SSH-Hors-Cabinet -DisplayName "SSH hors du cabinet" -Direction Inbound -Protocol TCP -LocalPort 22 -RemoteAddress 0.0.0.0-192.168.9.255,192.168.11.0-255.255.255.255 -Action Block | Format-List Name,Enabled,Action
Name    : SSH-Hors-Cabinet
Enabled : True
Action  : Block
```

```console
user@pc-pirate:~$ nmap -Pn -p 22 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-21 09:59 UTC
Nmap scan report for 192.168.20.10
Host is up.
PORT   STATE    SERVICE
22/tcp filtered ssh

Nmap done: 1 IP address (1 host up) scanned in 2.00 seconds
```

### Arriver dans PowerShell

Dernier confort : SSH ouvre `cmd`, alors que nous travaillons en PowerShell. Le programme lancé à la connexion se choisit dans le registre, avec la valeur `DefaultShell` :

```powershell
PS C:\Users\Administrator> New-ItemProperty -Path HKLM:\SOFTWARE\OpenSSH -Name DefaultShell -Value C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe -PropertyType String -Force | Out-Null
PS C:\Users\Administrator> Get-ItemProperty HKLM:\SOFTWARE\OpenSSH | Format-List DefaultShell
DefaultShell : C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe
```

Pas besoin de redémarrer le service :

```powershell
PS C:\Users\User> ssh adm-tech@192.168.20.10 "Get-Service sshd | Format-List Name,Status"
Name   : sshd
Status : Running
PS C:\Users\User> ssh adm-tech@192.168.20.10
PowerShell 7.6.0
PS C:\Users\adm-tech> hostname
SRV-ARPEGE
PS C:\Users\adm-tech> exit
Connection to 192.168.20.10 closed.
```

Nous administrons maintenant le serveur en PowerShell, depuis notre poste, sans mot de passe sur le réseau. PowerShell possède aussi son propre accès distant, capable de parler à dix serveurs à la fois : c'est le sujet du prochain chapitre.

### À vous de jouer

**Une lettre et tout s'arrête.** Un collègue veut interdire les comptes sans mot de passe. Il ajoute une ligne en tête de `sshd_config`, et vous laisse la main avant de redémarrer le service. Voici ce que dit la vérification :

```powershell
PS C:\Users\Administrator> $config = Get-Content C:\ProgramData\ssh\sshd_config
PS C:\Users\Administrator> "PermitEmptyPassword no",$config | Set-Content C:\ProgramData\ssh\sshd_config
PS C:\Users\Administrator> C:\Windows\System32\OpenSSH\sshd.exe -t
C:\ProgramData\ssh\sshd_config: line 1: Bad configuration option: PermitEmptyPassword
C:\ProgramData\ssh\sshd_config: terminating, 1 bad configuration options
PS C:\Users\Administrator> Get-Service sshd
Status   Name               DisplayName
------   ----               -----------
Running  sshd               OpenSSH SSH Server
```

Que se passerait-il si vous redémarriez maintenant ? Pourquoi `sshd` tourne-t-il encore malgré l'erreur ? Corrigez le fichier, vérifiez-le, puis redémarrez, dans cet ordre.

### Correction

**Une lettre et tout s'arrête.** `sshd` lit son fichier **au démarrage**, et une seule fois. Celui qui tourne a lu l'ancienne version ; il ignore tout de la nouvelle. Un redémarrage l'aurait arrêté pour de bon, puisqu'il refuse un mot qu'il ne connaît pas. Sur un serveur que vous n'administrez que par SSH, la porte se serait refermée derrière vous, et elle n'a pas de poignée à l'extérieur.

Le mot juste prend un **s** : `PermitEmptyPasswords`.

```powershell
PS C:\Users\Administrator> (Get-Content C:\ProgramData\ssh\sshd_config) -replace '^PermitEmptyPassword no','PermitEmptyPasswords no' | Set-Content C:\ProgramData\ssh\sshd_config
PS C:\Users\Administrator> C:\Windows\System32\OpenSSH\sshd.exe -t
PS C:\Users\Administrator> Restart-Service sshd
PS C:\Users\Administrator> Get-Content C:\ProgramData\ssh\sshd_config | Select-String "^P"
PermitEmptyPasswords no
PasswordAuthentication no
```

`-t` ne dit plus rien, donc tout va bien. Le redémarrage passe, et nous avons toujours notre clé pour entrer :

```powershell
PS C:\Users\User> ssh adm-tech@192.168.20.10 hostname
SRV-ARPEGE
```

Avez-vous pensé à recopier la sauvegarde `sshd_config.avant` ? C'était le piège. Elle date d'**avant** notre durcissement : elle aurait réparé la faute, et rouvert les mots de passe au passage. Une sauvegarde rend tout, y compris ce que l'on ne voulait plus.

Nous gardons cette ligne, sans nous raconter d'histoires : `no` est déjà la valeur par défaut de `sshd`. Elle écrit noir sur blanc ce que le serveur faisait déjà, et ne protège rien de plus. Tout ce travail pour une ligne inutile, avec une faute dedans : votre collègue est vraiment très fort.

::: summary
- Le serveur OpenSSH est une **capacité** : `Add-WindowsCapability`, puis `Start-Service` **et** démarrage `Automatic`.
- À la première connexion, on compare l'**empreinte** affichée avec celle de la console avant de répondre `yes`.
- Un administrateur obtient par SSH un **jeton complet**, sans passer par l'UAC.
- La clé **privée** reste sur le poste, protégée par une phrase ; la clé **publique** va sur le serveur. L'**agent** évite de retaper la phrase.
- Pour les administrateurs, les clés vont dans `C:\ProgramData\ssh\administrators_authorized_keys`, modifiable par eux seuls et par le système.
- `PasswordAuthentication no` et `AllowGroups` se placent **avant** le premier `Match` ; `sshd -t` vérifie le fichier avant le redémarrage, et l'on garde une session ouverte tant qu'on n'a pas testé.
- Le port 22, comme le 3389, ne s'ouvre pas à Internet.
:::

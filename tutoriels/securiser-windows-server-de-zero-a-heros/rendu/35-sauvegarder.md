# Partie 9 : Le jour où tout brûle {.part}

::: part-intro
Les défauts du premier état des lieux corrigés, un domaine en ordre, des journaux lus chaque matin. Reste une question que le patron n'a jamais posée, parce qu'il croit connaître la réponse : « Et si on perdait tout ? » Cette partie y répond en trois temps. On fabrique une copie, on prouve qu'elle sert à quelque chose, puis on la joue pour de vrai, un matin où plus un fichier ne s'ouvre.

Laboratoire de départ : le vôtre, dans l'état où la partie précédente l'a laissé, ou `labs/34-fin-de-la-partie-8.json`.
:::

## Sauvegarder

Dans le placard, à côté de `SRV-ARPEGE`, il y a une machine que nous croisons depuis le premier jour sans jamais lui avoir demandé son métier : `SRV-SAUVEGARDE`. Son nom promet beaucoup. Nous y avons rangé des journaux. Des sauvegardes, il n'y en a aucune.

::: question
Le cabinet a une machine qui s'appelle « sauvegarde ». Que manque-t-il pour avoir une sauvegarde ?
:::

Une copie, d'abord. Puis une copie *récente*. Puis une copie que l'incendie, le voleur ou le pirate n'atteint pas en même temps que l'original. Ce chapitre s'occupe des trois.

### Qu'est-ce qui nous manquerait ?

On ne sauvegarde pas « le serveur ». On sauvegarde ce qu'on ne saurait pas refabriquer. Faisons le tour :

```powershell
PS C:\Users\Administrator> Get-ChildItem C:\Compta -File | Format-Table Name,Length,LastWriteTime
Name        Length LastWriteTime
----        ------ -------------
clients.csv     94 12/21/2026 8:10:00 AM
PS C:\Users\Administrator> Get-ChildItem C:\Administration | Format-Table Name
Name
----
arpege.reg
audit-actuel.csv
audit.csv
coffre.ps1
coffre.txt
controle.ps1
controle.txt
definitions.ps1
envoye.txt
envoyer.ps1
lsa.reg
ports.ps1
ports.txt
regles.txt
schannel.reg
services-avant.csv
services.csv
PS C:\Users\Administrator> Get-Volume | Format-Table DriveLetter,Size,SizeRemaining
DriveLetter Size      SizeRemaining
----------- ----      -------------
C           100.00 GB 99.80 GB
D           50.00 GB  50.00 GB
```

- `C:\Compta` : le travail de Marie et de Sophie. Personne ne peut le réinventer. C'est la première urgence ;
- `C:\Administration` : nos scripts et nos états de référence. Des heures de travail, et la mémoire de ce livre ;
- les comptes, les droits, les services, le registre : ce que Windows appelle l'**état du système** (*system state*). On pourrait tout refaire à la main. En une semaine, en oubliant la moitié.

Windows lui-même, en revanche, se réinstalle. L'économiser rend la copie plus petite, donc plus rapide, donc plus fréquente.

Deux questions à poser au patron, dans ses mots à lui :

1. « Combien de travail acceptez-vous de refaire ? » Une journée. C'est l'âge maximal de la dernière copie, le **RPO** des documents techniques.
2. « Combien de temps le cabinet peut-il attendre ? » Une demi-journée. C'est la durée maximale de la remise en route, le **RTO**.

Ces deux chiffres décident de tout le reste. Une copie par nuit suffit ; et nous mesurerons la remise en route au chapitre suivant.

### L'outil de la maison

Windows Server a son propre outil de sauvegarde. Il n'est pas installé :

```powershell
PS C:\Users\Administrator> wbadmin get versions
wbadmin: The term 'wbadmin' is not recognized as a name of a cmdlet, function, script file, or executable program.
Check the spelling of the name, or if a path was included, verify that the path is correct and try again.
```

Comme toute fonctionnalité, il s'ajoute :

```powershell
PS C:\Users\Administrator> Install-WindowsFeature Windows-Server-Backup
Success Restart Needed Exit Code      Feature Result
------- -------------- ---------      --------------
True    No             Success        {Windows Server Backup}
PS C:\Users\Administrator> wbadmin get versions
wbadmin 1.0 - Backup command-line tool
(C) Copyright Microsoft Corporation. All rights reserved.

ERROR - No backup was found.
```

`No backup was found` : la phrase la plus honnête que ce serveur nous ait dite.

L'outil s'appelle `wbadmin`. Il existe aussi en version fenêtres (*Sauvegarde Windows Server*, dans les outils d'administration), qui fait la même chose avec plus de clics.

### La première copie

```powershell
PS C:\Users\Administrator> wbadmin start backup -backupTarget:D: "-include:C:\Compta,C:\Administration" -systemState -quiet
wbadmin 1.0 - Backup command-line tool
(C) Copyright Microsoft Corporation. All rights reserved.

Retrieving volume information...
This will back up (C:) (Selected Files),System State to D:.
The backup operation to D: is starting.
Creating a shadow copy of the volumes specified for backup...
The backup of files reported by 'System Writer' is complete.
The backup of files reported by 'Registry Writer' is complete.
The backup of files reported by 'COM+ REGDB Writer' is complete.
The backup of files reported by 'WMI Writer' is complete.
Please wait while files to backup for volume (C:) are identified.
This might take several minutes.
Scanning the file system...
Found (19) files.
Creating a backup of volume (C:), copied (100%).
Summary of the backup operation:
------------------

The backup operation successfully completed.
The backup of the system state successfully completed [1/13/2027 10:29 AM].
The backup of volume (C:) completed successfully.
Log of files successfully backed up:
C:\Windows\Logs\WindowsServerBackup\Backup-13-01-2027_10-29-22.log
```

Lisons la commande :

- `-backupTarget:D:` : la destination, le second disque ;
- `-include:` : les dossiers à prendre, séparés par une virgule. Les guillemets sont pour PowerShell, qui sinon couperait à la virgule ;
- `-systemState` : l'état du système en plus ;
- `-quiet` : ne pas demander confirmation.

::: info
Une ligne mérite qu'on s'y arrête : « *Creating a shadow copy of the volumes* ». Pendant la copie, Sophie continue de taper. Si l'outil lisait les fichiers un par un, il attraperait une moitié d'avant et une moitié d'après. Windows fige donc une **photo** du disque et copie la photo. Nous nous servirons directement de ces photos au chapitre suivant.
:::

Que possède-t-on maintenant ?

```powershell
PS C:\Users\Administrator> wbadmin get versions
wbadmin 1.0 - Backup command-line tool
(C) Copyright Microsoft Corporation. All rights reserved.

Backup time: 1/13/2027 10:29 AM
Backup target: Fixed Disk labeled D:
Version identifier: 01/13/2027-10:29
Can recover: Volume(s), File(s), Application(s), System State
Snapshot ID: {0a590246-a4eb-4e6c-82d1-c90dcbfe78ba}
```

Trois lignes à savoir lire. `Version identifier` est le nom de cette copie : il faudra le donner pour restaurer. `Can recover` dit ce qu'elle contient. `Backup target` dit où elle est.

```powershell
PS C:\Users\Administrator> Get-ChildItem D:\WindowsImageBackup -Recurse | Format-Table Name,Length
Name                                      Length
----                                      ------
SRV-ARPEGE
Backup 2027-01-13 102922
Catalog
c9f01aba-5a96-452a-ac1c-7ed3757ed756.vhdx 45034
SystemState.xml                           74477
GlobalCatalog                             349
```

Un dossier par machine, un dossier par date, et dedans un disque virtuel (`.vhdx`). Tout tient dans `D:\WindowsImageBackup`.

### Trois, deux, un

::: question
La copie est sur `D:`. À quels accidents survit-elle ?
:::

| Accident | La copie sur `D:` |
|:---|:---|
| Marie efface un fichier | sauvée |
| Le disque `C:` meurt | sauvée |
| Le serveur brûle, ou on le vole | perdue avec lui |
| Un pirate administrateur efface tout | perdue avec le reste |

`D:` est dans la même boîte que `C:`. C'est une photocopie rangée dans le même tiroir que l'original.

La règle du métier tient en trois chiffres, **3-2-1** :

- **3** exemplaires des données (l'original et deux copies) ;
- **2** supports différents ;
- **1** exemplaire ailleurs, hors de portée.

Nous avons l'original et une copie. Il manque la troisième, et c'est la plus importante.

### Pousser ou tirer

L'idée naturelle : `SRV-ARPEGE` envoie sa copie à `SRV-SAUVEGARDE`. `wbadmin` sait le faire (`-backupTarget:\\machine\partage`). Réfléchissez deux secondes à ce que cela suppose : pour écrire là-bas, `SRV-ARPEGE` doit posséder un droit d'écriture là-bas. Le jour où un pirate est administrateur de `SRV-ARPEGE`, il hérite de ce droit. Il efface la copie d'abord, le reste ensuite. C'est exactement ce que font les rançongiciels, et ils le font en premier.

Alors inversons. Le serveur ne pousse rien : c'est le coffre qui **vient chercher**. `SRV-SAUVEGARDE` a le droit de lire chez `SRV-ARPEGE` ; `SRV-ARPEGE` n'a aucun droit chez `SRV-SAUVEGARDE`.

Il faut donc un compte pour le visiteur, qui lit et ne fait que lire. Le mot de passe se tape sans s'afficher (`Une-copie-loin-du-feu-3` dans ce laboratoire) :

```powershell
PS C:\Users\Administrator> New-LocalUser sauvegarde -Description 'Vient chercher les copies' -Password (Read-Host 'Mot de passe' -AsSecureString) -PasswordNeverExpires | Out-Null
Mot de passe:
PS C:\Users\Administrator> icacls D:\WindowsImageBackup /inheritance:r /grant "Administrators:(OI)(CI)F" /grant "SYSTEM:(OI)(CI)F" /grant "sauvegarde:(OI)(CI)RX"
processed file: D:\WindowsImageBackup
Successfully processed 1 files; Failed processing 0 files
PS C:\Users\Administrator> New-SmbShare -Name Sauvegardes$ -Path D:\WindowsImageBackup -ReadAccess sauvegarde -EncryptData $true | Format-Table Name,Path
Name         Path
----         ----
Sauvegardes$ D:\WindowsImageBackup
PS C:\Users\Administrator> Get-SmbShareAccess Sauvegardes$ | Format-Table AccountName,AccessRight
AccountName AccessRight
----------- -----------
sauvegarde  Read
```

Tout ce que nous avons appris est dans ces quatre commandes : un compte par usage (chapitre 5), des droits NTFS au plus juste (chapitre 7), un partage caché, nominatif et chiffré (chapitre 8).

::: warning
Une sauvegarde contient **tout** : la comptabilité, mais aussi les comptes de l'état du système. Qui lit la copie lit le serveur. Elle mérite autant de protection que l'original, et `Everyone` n'a rien à y faire.
:::

### La porte rouverte dans notre dos

::: question
Nous venons de créer un partage. Le chapitre 16 nous avait prévenus de quelque chose. De quoi ?
:::

Interrogeons notre gardien, le script de contrôle :

```powershell
PS C:\Users\Administrator> pwsh -File C:\Administration\controle.ps1 | Select-String modifi
Services modifies     : wbengine
Ports modifies        :
Regles modifiees      : FPS-ICMP6-ERQ-In FPS-LLMNR-In-UDP FPS-NB_Datagram-In-UDP FPS-NB_Name-In-UDP FPS-NB_Session-In-TCP FPS-SMB-In-TCP
Audit modifie         :
```

Un service de plus, `wbengine` : c'est le moteur de sauvegarde, nous l'avons installé, il est chez lui. Et une volée de règles `FPS-` que personne n'a demandées. En créant le partage, Windows a **rouvert le partage de fichiers à la terre entière**, pour rendre service. Notre règle étroite, `Arpege-SMB`, autorise déjà le coffre ; celles-là n'ont rien à faire ici.

On les referme toutes d'un coup, en comparant avec la liste de référence, puis on inscrit le nouveau service dans l'inventaire :

```powershell
PS C:\Users\Administrator> Compare-Object (Get-Content C:\Administration\regles.txt) (Get-NetFirewallRule -Direction Inbound -Enabled True | Select-Object -ExpandProperty Name | Sort-Object) | ForEach-Object { Disable-NetFirewallRule -Name $_.InputObject }
PS C:\Users\Administrator> Get-Service | Select-Object Name,Status,StartType,UserName,BinaryPathName | Export-Csv C:\Administration\services.csv
PS C:\Users\Administrator> pwsh -File C:\Administration\controle.ps1 | Select-String modifi
Services modifies     :
Ports modifies        :
Regles modifiees      :
Audit modifie         :
```

Plus aucun écart. Sans ce contrôle, nous aurions protégé les données d'une main et ouvert la maison de l'autre. C'est à cela qu'il sert, et c'est rarement un pirate qu'il attrape : c'est nous.

### Le coffre vient chercher

Sur `SRV-SAUVEGARDE`. D'abord un dossier que seul `root` peut ouvrir, et le mot de passe dans un fichier que seul `root` peut lire. Le mettre dans la ligne de commande serait le montrer à tous ceux qui regardent la liste des programmes :

```console
root@srv-sauvegarde:~# mkdir -p /srv/copies
root@srv-sauvegarde:~# chmod 700 /srv/copies
root@srv-sauvegarde:~# cat > /root/.arpege <<FIN
username = sauvegarde
password = Une-copie-loin-du-feu-3
FIN
root@srv-sauvegarde:~# chmod 600 /root/.arpege
root@srv-sauvegarde:~# ls -l /root/.arpege
-rw------- 1 root root 57 Jan 13 10:29 /root/.arpege
```

Puis le script :

```console
root@srv-sauvegarde:~# cat > /usr/local/bin/copier-arpege <<'FIN'
#!/bin/bash
jour=/srv/copies/$(date +%F)
mkdir -p "$jour" && cd "$jour" || exit 1
smbclient '//192.168.20.10/Sauvegardes$' -A /root/.arpege -c 'recurse; prompt; mget *' || exit 1
find SRV-ARPEGE -type f -exec sha256sum {} + > empreintes.txt
chmod -R a-w "$jour"
FIN
root@srv-sauvegarde:~# chmod 700 /usr/local/bin/copier-arpege
root@srv-sauvegarde:~# copier-arpege
getting file \SRV-ARPEGE\Backup 2027-01-13 102922\c9f01aba-5a96-452a-ac1c-7ed3757ed756.vhdx of size 45034 as SRV-ARPEGE/Backup 2027-01-13 102922/c9f01aba-5a96-452a-ac1c-7ed3757ed756.vhdx (450340000.0 KiloBytes/sec) (average inf KiloBytes/sec)
getting file \SRV-ARPEGE\Backup 2027-01-13 102922\SystemState.xml of size 74477 as SRV-ARPEGE/Backup 2027-01-13 102922/SystemState.xml (72724.3 KiloBytes/sec) (average 116710.0 KiloBytes/sec)
getting file \SRV-ARPEGE\Catalog\GlobalCatalog of size 349 as SRV-ARPEGE/Catalog/GlobalCatalog (3490000.0 KiloBytes/sec) (average 117050.8 KiloBytes/sec)
root@srv-sauvegarde:~# du -sh /srv/copies/*
144K	/srv/copies/2027-01-13
```

`recurse` descend dans les dossiers, `prompt` coupe les questions, `mget *` prend tout. Chaque passage a son dossier, nommé par la date. À la fin, deux gestes : une **empreinte** de chaque fichier, puis `chmod -R a-w` pour qu'une maladresse ne modifie plus rien.

L'empreinte sert à cela :

```console
root@srv-sauvegarde:~# cd /srv/copies/* && sha256sum -c empreintes.txt
SRV-ARPEGE/Backup 2027-01-13 102922/c9f01aba-5a96-452a-ac1c-7ed3757ed756.vhdx: OK
SRV-ARPEGE/Backup 2027-01-13 102922/SystemState.xml: OK
SRV-ARPEGE/Catalog/GlobalCatalog: OK
```

`OK` partout : ce qui est dans le coffre est, au bit près, ce qui a été reçu. Dans six mois, la même commande dira si un disque fatigué a grignoté la copie.

### Prouver que c'est hors de portée

Une affirmation de sécurité se teste. Le visiteur peut-il écrire chez nous ? Peut-il lire autre chose que les copies ?

```console
root@srv-sauvegarde:/srv/copies/2027-01-13# echo essai > /tmp/essai.txt
root@srv-sauvegarde:/srv/copies/2027-01-13# smbclient '//192.168.20.10/Sauvegardes$' -A /root/.arpege -c 'put /tmp/essai.txt essai.txt'
NT_STATUS_ACCESS_DENIED opening remote file \essai.txt
root@srv-sauvegarde:/srv/copies/2027-01-13# smbclient '//192.168.20.10/Compta' -A /root/.arpege -c ls
tree connect failed: NT_STATUS_ACCESS_DENIED
```

Deux refus. Et dans l'autre sens, que peut faire un administrateur de `SRV-ARPEGE` contre le coffre ?

```powershell
PS C:\Users\Administrator> net view \\192.168.20.20
System error 1225 has occurred.

The remote computer refused the network connection.
PS C:\Users\Administrator> 445,2049,22 | ForEach-Object { Test-NetConnection 192.168.20.20 -Port $_ -WarningAction SilentlyContinue } | Format-Table RemotePort,TcpTestSucceeded
RemotePort TcpTestSucceeded
---------- ----------------
       445            False
      2049            False
        22             True
```

Aucun partage, aucun montage. Il reste SSH, et `SRV-ARPEGE` n'en a ni la clé ni le mot de passe.

::: info
Dans une plus grande maison, on irait plus loin : une copie sur un support débranché, rangé hors des murs, ou un stockage « immuable » qui refuse l'effacement pendant un nombre de jours fixé. Pour le cabinet, le patron emportera un disque externe chez lui à chaque fin de semaine. Le même script, un autre dossier.
:::

### Toutes les nuits, sans y penser

Une sauvegarde qui dépend de la mémoire de quelqu'un s'arrête à la première semaine de vacances. Côté Windows, une tâche à une heure du matin :

```powershell
PS C:\Users\Administrator> $action = New-ScheduledTaskAction -Execute pwsh.exe -Argument "-Command wbadmin start backup -backupTarget:D: '-include:C:\Compta,C:\Administration' -systemState -quiet > C:\Administration\sauvegarde.txt"
PS C:\Users\Administrator> $heure = New-ScheduledTaskTrigger -Daily -At 1am
PS C:\Users\Administrator> Register-ScheduledTask -TaskName Arpege-Sauvegarde -Action $action -Trigger $heure -User SYSTEM -RunLevel Highest | Format-Table TaskName,State
TaskName          State
--------          -----
Arpege-Sauvegarde Ready
```

Côté coffre, le passage à trois heures et demie, quand la première est finie depuis longtemps :

```console
root@srv-sauvegarde:/srv/copies/2027-01-13# echo '30 3 * * * root /usr/local/bin/copier-arpege > /var/log/copier-arpege.log 2>&1' > /etc/cron.d/copier-arpege
root@srv-sauvegarde:/srv/copies/2027-01-13# cat /etc/cron.d/copier-arpege
30 3 * * * root /usr/local/bin/copier-arpege > /var/log/copier-arpege.log 2>&1
```

Laissons passer une nuit, puis vérifions les deux :

```powershell
PS C:\Users\Administrator> Get-Content C:\Administration\sauvegarde.txt | Select-String successfully
The backup operation successfully completed.
The backup of the system state successfully completed [1/14/2027 1:00 AM].
The backup of volume (C:) completed successfully.
Log of files successfully backed up:
PS C:\Users\Administrator> wbadmin get versions | Select-String identifier
Version identifier: 01/13/2027-10:29
Version identifier: 01/14/2027-01:00
```

```console
root@srv-sauvegarde:/srv/copies/2027-01-13# du -sh /srv/copies/*
144K	/srv/copies/2027-01-13
272K	/srv/copies/2027-01-14
root@srv-sauvegarde:/srv/copies/2027-01-13# tail -n 2 /var/log/copier-arpege.log
getting file \SRV-ARPEGE\Backup 2027-01-14 010000\SystemState.xml of size 74919 as SRV-ARPEGE/Backup 2027-01-14 010000/SystemState.xml (73155.9 KiloBytes/sec) (average 116972.7 KiloBytes/sec)
getting file \SRV-ARPEGE\Catalog\GlobalCatalog of size 697 as SRV-ARPEGE/Catalog/GlobalCatalog (6970000.0 KiloBytes/sec) (average 117313.0 KiloBytes/sec)
```

Deux versions sur `D:`, deux dossiers dans le coffre. Personne n'a rien tapé.

::: question
Et si, une nuit, la copie échoue ?
:::

C'est la panne la plus fréquente, et la plus sournoise : elle ne fait aucun bruit. On la découvre le jour où l'on a besoin de la copie. Ajoutez donc `Get-Content C:\Administration\sauvegarde.txt` à votre lecture du matin, juste après le contrôle du chapitre 21. Dix secondes.

Il nous reste à commettre l'erreur de tout le monde : croire que nous avons terminé.

### À vous de jouer

**Un octet de trop.** Un disque vieillit, un bit se retourne, et personne ne s'en rend compte. Imitons-le, mais **sur une copie de la copie**, dans `/tmp` :

```console
root@srv-sauvegarde:/srv/copies/2027-01-13# cp -r "$(ls -d /srv/copies/* | tail -n 1)" /tmp/essai
root@srv-sauvegarde:/srv/copies/2027-01-13# chmod -R u+w /tmp/essai
root@srv-sauvegarde:/srv/copies/2027-01-13# printf x >> "$(find /tmp/essai -name GlobalCatalog)"
root@srv-sauvegarde:/srv/copies/2027-01-13# ls -l "$(find /tmp/essai -name GlobalCatalog)"
-rw-r--r-- 1 root root 698 Jan 14 10:29 /tmp/essai/SRV-ARPEGE/Catalog/GlobalCatalog
```

Un seul caractère a été ajouté, à un seul fichier. Rien n'a changé à l'œil nu. Comment le découvrir, et combien de fichiers seront signalés ? Une fois la réponse trouvée, jetez cette copie abîmée.

### Correction

**Un octet de trop.** C'est le travail des empreintes :

```console
root@srv-sauvegarde:/srv/copies/2027-01-13# cd /tmp/essai && sha256sum -c empreintes.txt; echo "code $?"
SRV-ARPEGE/Backup 2027-01-13 102922/c9f01aba-5a96-452a-ac1c-7ed3757ed756.vhdx: OK
SRV-ARPEGE/Backup 2027-01-13 102922/SystemState.xml: OK
SRV-ARPEGE/Backup 2027-01-14 010000/c5c202a9-eab0-4c36-a027-30e7851712f8.vhdx: OK
SRV-ARPEGE/Backup 2027-01-14 010000/SystemState.xml: OK
SRV-ARPEGE/Catalog/GlobalCatalog: FAILED
sha256sum: WARNING: 1 computed checksum did NOT match
code 1
root@srv-sauvegarde:/tmp/essai# cd && rm -r /tmp/essai
```

**Un** fichier en `FAILED`, tous les autres en `OK`. Une empreinte ne dit pas combien a changé, ni où : un octet ou la moitié du fichier, le résultat est le même, « ce n'est plus lui ». Et le code de retour vaut 1 au lieu de 0 : un script peut donc s'en apercevoir, même la nuit.

Si vous aviez comparé les **tailles**, vous auriez gagné cette fois-ci, à un octet près. Mais un bit retourné ne change pas la taille. Et si vous aviez recalculé `empreintes.txt` pour que « tout redevienne vert »… vous auriez réussi à certifier un fichier abîmé.

Voilà pourquoi une copie ne se croit pas sur parole. Celle du coffre, à laquelle nous n'avons pas touché, a gardé ses empreintes et ses droits en lecture seule.

::: summary
- On sauvegarde ce qu'on ne sait pas refabriquer : les données, nos scripts, l'**état du système**.
- **RPO** : combien de travail on accepte de perdre. **RTO** : combien de temps on accepte d'attendre.
- `wbadmin start backup` fabrique la copie, `wbadmin get versions` la montre.
- **3-2-1** : trois exemplaires, deux supports, un ailleurs.
- Le coffre **tire**, le serveur ne pousse pas : celui qui prend le serveur ne doit rien pouvoir faire aux copies.
- Un compte de lecture, un partage chiffré, un mot de passe dans un fichier fermé, une empreinte par fichier.
- Une copie automatique se lit chaque matin, parce qu'une copie ratée ne prévient pas.
:::

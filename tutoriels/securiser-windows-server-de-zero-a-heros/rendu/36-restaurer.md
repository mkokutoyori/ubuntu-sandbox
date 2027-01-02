## Restaurer

Une sauvegarde jamais restaurée n'existe pas. C'est une croyance.

Des entreprises très sérieuses l'ont découvert avec dix ans de copies parfaites : du mauvais dossier, chiffrées avec une clé perdue, ou illisibles depuis le changement de disque. Tous les voyants étaient verts. Aujourd'hui, nous allons casser des choses exprès, en commençant petit.

Quatre pannes, de la plus banale à la plus grave : un fichier, un dossier, les réglages du système, puis le disque des copies lui-même. À chaque fois, la même méthode : **casser, constater, choisir la copie, restaurer, vérifier**. La vérification compte autant que le reste. « Opération terminée » veut dire que la commande est contente, pas que la comptable l'est.

### Un fichier

Le cas de tous les jours. Quelqu'un a cliqué où il ne fallait pas :

```powershell
PS C:\Users\Administrator> Remove-Item C:\Compta\clients.csv
PS C:\Users\Administrator> Get-ChildItem C:\Compta -File
```

Plus rien. Pas de corbeille non plus : un fichier effacé sur un partage n'y passe jamais.

Première étape : choisir la copie. On prend la dernière, et on demande ce qu'elle contient. Plutôt que de recopier l'identifiant à la main, laissons PowerShell le lire :

```powershell
PS C:\Users\Administrator> $version = (wbadmin get versions | Select-String 'Version identifier: (.*)' | Select-Object -Last 1).Matches.Groups[1].Value
PS C:\Users\Administrator> $version
01/14/2027-01:00
PS C:\Users\Administrator> wbadmin get items "-version:$version"
wbadmin 1.0 - Backup command-line tool
(C) Copyright Microsoft Corporation. All rights reserved.

Volume ID = {c5c202a9-eab0-4c36-a027-30e7851712f8}
Volume '', mounted at C: (Selected Files)
```

::: question
On restaure tout de suite, à sa place ?
:::

Non. Un réflexe à prendre pour toujours : **on restaure d'abord à côté**. Si la copie est vieille, ou si elle n'est pas celle qu'on croyait, on ne veut pas écraser par-dessus le peu qui reste.

```powershell
PS C:\Users\Administrator> $version = (wbadmin get versions | Select-String 'Version identifier: (.*)' | Select-Object -Last 1).Matches.Groups[1].Value
PS C:\Users\Administrator> New-Item -ItemType Directory C:\Retour | Out-Null
PS C:\Users\Administrator> wbadmin start recovery "-version:$version" -items:C:\Compta\clients.csv -itemType:File -recoveryTarget:C:\Retour -quiet
wbadmin 1.0 - Backup command-line tool
(C) Copyright Microsoft Corporation. All rights reserved.

Retrieving volume information...
You have chosen to recover the file(s) C:\Compta\clients.csv from the
backup created on 1/14/2027 1:00 AM to C:\Retour.
Preparing to recover files...

Successfully recovered C:\Compta\clients.csv to C:\Retour\.
The recovery operation completed.
Summary of the recovery operation:
--------------------

Recovery of C:\Compta\clients.csv to C:\Retour\ successfully completed.
Total bytes recovered: 94 Bytes
Total files recovered: 1
Total files failed: 0

Log of files successfully recovered:
C:\Windows\Logs\WindowsServerBackup\FileRestore-14-01-2027_10-29-25.log
PS C:\Users\Administrator> Get-Content C:\Retour\clients.csv
id;client;solde
1;Boulangerie Dupain;1250.40
2;Garage Moteur;8790.00
3;Cabinet Lumiere;430.15
```

C'est bien lui, trois clients, les bons montants. On peut le remettre à sa place :

```powershell
PS C:\Users\Administrator> $version = (wbadmin get versions | Select-String 'Version identifier: (.*)' | Select-Object -Last 1).Matches.Groups[1].Value
PS C:\Users\Administrator> wbadmin start recovery "-version:$version" -items:C:\Compta\clients.csv -itemType:File -overwrite:Overwrite -quiet | Select-String recovered
Successfully recovered C:\Compta\clients.csv to C:\Compta\.
Total bytes recovered: 94 Bytes
Total files recovered: 1
Log of files successfully recovered:
PS C:\Users\Administrator> icacls C:\Compta\clients.csv
C:\Compta\clients.csv BUILTIN\Administrators:(I)(F)
                      NT AUTHORITY\SYSTEM:(I)(F)
                      SRV-ARPEGE\Comptables:(I)(M)
                      ARPEGE\GG-Comptabilite:(I)(M)

Successfully processed 1 files; Failed processing 0 files
PS C:\Users\Administrator> Remove-Item C:\Retour -Recurse
```

Regardez la réponse d'`icacls` : les droits du chapitre 7 sont là, hérités du dossier (`(I)`). `wbadmin` rend aussi les droits posés sur un fichier ou un dossier lui-même ; un simple `Copy-Item` depuis une clé USB, non.

`-overwrite` décide de ce qui arrive quand un fichier du même nom existe déjà : `Overwrite` l'écrase, `Skip` le garde, et `CreateCopy`, la valeur par défaut, garde les deux.

::: info
La dernière ligne de `wbadmin` donne le chemin d'un journal, dans `C:\Windows\Logs\WindowsServerBackup`. Il liste chaque fichier restauré. Pour un seul fichier, cela prête à sourire ; pour dix mille, c'est là qu'on cherche les trois qui ont échoué.
:::

### Un dossier entier

Un cran au-dessus. Nous notons d'abord les droits du dossier, puis nous supprimons tout, pour de bon :

```powershell
PS C:\Users\Administrator> $version = (wbadmin get versions | Select-String 'Version identifier: (.*)' | Select-Object -Last 1).Matches.Groups[1].Value
PS C:\Users\Administrator> icacls C:\Compta | Set-Content C:\Administration\droits-avant.txt
PS C:\Users\Administrator> Remove-Item C:\Compta -Recurse -Force
PS C:\Users\Administrator> wbadmin start recovery "-version:$version" -items:C:\Compta -itemType:File -recursive -overwrite:Overwrite -quiet | Select-String 'Total'
Total bytes recovered: 105 Bytes
Total files recovered: 2
Total files failed: 0
PS C:\Users\Administrator> Compare-Object (Get-Content C:\Administration\droits-avant.txt) (icacls C:\Compta)
PS C:\Users\Administrator> Get-SmbShare Compta | Format-Table Name,Path
Name   Path
----   ----
Compta C:\Compta
```

`-recursive` descend dans les sous-dossiers. La comparaison ne dit rien, et c'est ce qu'on veut : les droits d'avant et d'après sont identiques. Le partage `Compta`, lui, n'avait pas bougé ; il pointait simplement vers un trou.

### La photo du disque

Pour une bêtise de dix heures du matin, la copie d'une heure du matin est un peu ancienne. Les **clichés instantanés** (*shadow copies*) comblent ce trou. C'est la photo que `wbadmin` prenait en coulisses ; rien n'interdit d'en prendre une nous-mêmes :

```powershell
PS C:\Users\Administrator> vssadmin create shadow /for=C:
vssadmin 1.1 - Volume Shadow Copy Service administrative command-line tool
(C) Copyright 2001-2013 Microsoft Corp.

Successfully created shadow copy for 'C:\'
    Shadow Copy ID: {45272238-1825-4aa3-b1f0-2469cd7ab280}
    Shadow Copy Volume Name: \\?\GLOBALROOT\Device\HarddiskVolumeShadowCopy3
PS C:\Users\Administrator> vssadmin list shadows
vssadmin 1.1 - Volume Shadow Copy Service administrative command-line tool
(C) Copyright 2001-2013 Microsoft Corp.

Contents of shadow copy set ID: {83a6cae5-bc41-4b51-a11e-3851be006cb6}
   Contained 1 shadow copies at creation time: 1/14/2027 10:29:25 AM
      Shadow Copy ID: {45272238-1825-4aa3-b1f0-2469cd7ab280}
         Original Volume: (C:)\\?\Volume{84cc7d6e-68c6-41cb-ba4c-7779a35d1ad4}\
         Shadow Copy Volume: \\?\GLOBALROOT\Device\HarddiskVolumeShadowCopy3
         Originating Machine: SRV-ARPEGE
         Service Machine: SRV-ARPEGE
         Provider: 'Microsoft Software Shadow Copy provider 1.0'
         Type: ClientAccessible
         Attributes: Persistent, Client-accessible, No auto release, No writers, Differential
```

La photo est instantanée et ne pèse presque rien : Windows ne copie que les morceaux qui changent *ensuite*. Elle n'a pas de lettre de lecteur, seulement ce long nom qui commence par `\\?\GLOBALROOT`. PowerShell s'en contente, à condition d'écrire `-LiteralPath`, « prends ce nom à la lettre » : sans cela, il verrait un joker dans le point d'interrogation.

```powershell
PS C:\Users\Administrator> Set-Content C:\Compta\clients.csv 'id;client;solde'
PS C:\Users\Administrator> $cliche = (vssadmin list shadows | Select-String 'Shadow Copy Volume: (.*)' | Select-Object -Last 1).Matches.Groups[1].Value.Trim()
PS C:\Users\Administrator> Copy-Item -LiteralPath "$cliche\Compta\clients.csv" C:\Compta\clients.csv
PS C:\Users\Administrator> Get-Content C:\Compta\clients.csv
id;client;solde
1;Boulangerie Dupain;1250.40
2;Garage Moteur;8790.00
3;Cabinet Lumiere;430.15
```

Quelqu'un avait vidé le fichier ; il est revenu dans l'état de la photo.

```powershell
PS C:\Users\Administrator> vssadmin list shadowstorage
vssadmin 1.1 - Volume Shadow Copy Service administrative command-line tool
(C) Copyright 2001-2013 Microsoft Corp.

Shadow Copy Storage association
   For volume: (C:)\\?\Volume{84cc7d6e-68c6-41cb-ba4c-7779a35d1ad4}\
   Shadow Copy Storage volume: (C:)\\?\Volume{84cc7d6e-68c6-41cb-ba4c-7779a35d1ad4}\
   Used Shadow Copy Storage space: 588 KB (0%)
   Allocated Shadow Copy Storage space: 588 KB (0%)
   Maximum Shadow Copy Storage space: 10.0 GB (10%)
PS C:\Users\Administrator> Get-ScheduledTask -TaskName Arpege-* | Format-Table TaskName,State
TaskName           State
--------           -----
Arpege-Definitions Ready
Arpege-Controle    Ready
Arpege-Journaux    Ready
Arpege-Coffre      Ready
Arpege-Sauvegarde  Ready
```

L'espace est limité : quand il est plein, les plus anciennes photos disparaissent. Et dans la liste de nos tâches, seule celle de la sauvegarde prend un cliché, la nuit. Pour en avoir un chaque midi, il suffirait d'en ajouter une qui lance `vssadmin create shadow /for=C:`.

::: warning
Un cliché n'est **pas** une sauvegarde. Il vit sur le disque qu'il photographie : si `C:` meurt, il meurt avec. Et une seule commande d'administrateur les supprime tous. Gardez-les pour les petites bêtises.
:::

Quand choisir quoi ? La photo pour une bêtise de l'heure, la copie du disque `D:` pour une bêtise de la veille, le coffre pour une catastrophe. Du plus rapide au plus sûr. On commence par le haut de la liste, et l'on descend tant que ça ne suffit pas.

### L'état du système

Troisième cran. Cette fois, ce n'est pas un fichier : quelqu'un a fait le ménage dans le registre et dans les comptes.

```powershell
PS C:\Users\Administrator> Remove-Item 'HKLM:\SYSTEM\CurrentControlSet\Control\Lsa' -Recurse -Force
PS C:\Users\Administrator> Remove-LocalUser sauvegarde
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

Une clé entière a disparu, celle qui portait nos réglages d'authentification, et le compte `sauvegarde` avec elle. On pourrait les refaire à la main, à condition de savoir ce qui manque. C'est tout le problème : d'habitude, on ne le sait pas.

```powershell
PS C:\Users\Administrator> $version = (wbadmin get versions | Select-String 'Version identifier: (.*)' | Select-Object -Last 1).Matches.Groups[1].Value
PS C:\Users\Administrator> wbadmin start systemstaterecovery "-version:$version" -quiet
wbadmin 1.0 - Backup command-line tool
(C) Copyright Microsoft Corporation. All rights reserved.

A computer restart is required to complete the system state recovery operation.
Press [Y] to restart the computer now.
[Y] Yes
```

Le serveur doit redémarrer : on ne change pas le registre d'un système en marche comme une ampoule allumée. Après le redémarrage :

```powershell
PS C:\Users\Administrator> Get-LocalUser sauvegarde | Format-Table Name,Enabled
Name       Enabled
----       -------
sauvegarde    True
PS C:\Users\Administrator> Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Lsa' | Format-List LmCompatibilityLevel,RunAsPPL
LmCompatibilityLevel : 5
RunAsPPL             : 1
```

::: info
Tout l'état revient, le bon comme le mauvais. Un compte créé après la copie disparaît ; un mot de passe changé depuis redevient l'ancien. Et si la copie date d'*après* l'arrivée d'un pirate, elle ramène aussi le pirate. D'où la question du chapitre suivant : quelle date choisir ?
:::

::: info
Sur un contrôleur de domaine, c'est une autre histoire. L'annuaire ne se restaure que hors service, dans un mode de démarrage spécial, avec le mot de passe de restauration choisi au chapitre 27. La vraie protection de l'annuaire, c'est un deuxième contrôleur.
:::

### Le disque des copies est mort

Dernier cran, le pire. Le second disque a rendu l'âme, et les copies avec lui :

```powershell
PS C:\Users\Administrator> Remove-Item D:\WindowsImageBackup\* -Recurse -Force
PS C:\Users\Administrator> wbadmin get versions -backupTarget:D:
wbadmin 1.0 - Backup command-line tool
(C) Copyright Microsoft Corporation. All rights reserved.

ERROR - No backup was found.
```

Reste le coffre. Un contrôle avant de s'en servir :

```console
root@srv-sauvegarde:~# cd "$(ls -d /srv/copies/* | tail -n 1)" && sha256sum --quiet -c empreintes.txt && echo COPIE INTACTE
COPIE INTACTE
```

::: question
Comment ramener la copie ? Le compte `sauvegarde` ne sait que lire chez nous, et le serveur n'a aucun droit sur le coffre.
:::

C'est voulu, et ce sera un peu pénible. Une restauration est rare et se fait à la main, par quelqu'un qui tape un mot de passe et qui l'emporte en partant. Sur le coffre, on fabrique un compte qui ne vivra que le temps de la manœuvre, `retour`, et on lui confie une copie de la copie :

```console
root@srv-sauvegarde:/srv/copies/2027-01-14# useradd -m -s /bin/bash retour
root@srv-sauvegarde:/srv/copies/2027-01-14# echo 'retour:Le-temps-dun-aller-retour-9' | chpasswd
root@srv-sauvegarde:/srv/copies/2027-01-14# cp -r "$(ls -d /srv/copies/* | tail -n 1)/SRV-ARPEGE" /home/retour/
root@srv-sauvegarde:/srv/copies/2027-01-14# chown -R retour: /home/retour/SRV-ARPEGE
root@srv-sauvegarde:/srv/copies/2027-01-14# ls -l /home/retour
total 4
dr-xr-xr-x 5 retour retour 4096 Jan 14 10:29 SRV-ARPEGE
```

Puis on va la chercher depuis le serveur, en tapant le mot de passe du compte :

```powershell
PS C:\Users\Administrator> scp -r retour@192.168.20.20:SRV-ARPEGE D:\WindowsImageBackup\
Warning: Permanently added '192.168.20.20' (ED25519) to the list of known hosts.
c9f01aba-5a96-452a-ac1c-7ed3757ed756.vhdx    100%   44KB  44.0KB/s   00:00
SystemState.xml                              100%   73KB  72.7KB/s   00:00
c5c202a9-eab0-4c36-a027-30e7851712f8.vhdx    100%   44KB  44.1KB/s   00:00
SystemState.xml                              100%   73KB  73.2KB/s   00:00
GlobalCatalog                                100%  697     0.7KB/s   00:00
PS C:\Users\Administrator> wbadmin get versions -backupTarget:D:
wbadmin 1.0 - Backup command-line tool
(C) Copyright Microsoft Corporation. All rights reserved.

Backup time: 1/13/2027 10:29 AM
Backup target: Fixed Disk labeled D:
Version identifier: 01/13/2027-10:29
Can recover: Volume(s), File(s), Application(s), System State
Snapshot ID: {0a590246-a4eb-4e6c-82d1-c90dcbfe78ba}

Backup time: 1/14/2027 1:00 AM
Backup target: Fixed Disk labeled D:
Version identifier: 01/14/2027-01:00
Can recover: Volume(s), File(s), Application(s), System State
Snapshot ID: {d3dde3aa-2ca8-401b-b342-dd4fac62f4e5}
```

`wbadmin` reconnaît la copie revenue comme si elle n'était jamais partie. On essaie, sinon rien n'est prouvé :

```powershell
PS C:\Users\Administrator> $version = (wbadmin get versions | Select-String 'Version identifier: (.*)' | Select-Object -Last 1).Matches.Groups[1].Value
PS C:\Users\Administrator> Remove-Item C:\Compta\clients.csv
PS C:\Users\Administrator> wbadmin start recovery "-version:$version" -items:C:\Compta\clients.csv -itemType:File -overwrite:Overwrite -quiet | Select-String Total
Total bytes recovered: 94 Bytes
Total files recovered: 1
Total files failed: 0
PS C:\Users\Administrator> Get-Content C:\Compta\clients.csv
id;client;solde
1;Boulangerie Dupain;1250.40
2;Garage Moteur;8790.00
3;Cabinet Lumiere;430.15
```

Et on range. Le compte disparaît, et la copie sortie du coffre avec lui :

```console
root@srv-sauvegarde:/srv/copies/2027-01-14# userdel -r retour
userdel: retour mail spool (/var/mail/retour) not found
root@srv-sauvegarde:/srv/copies/2027-01-14# id retour
id: ‘retour’: no such user
```

### Les pièges qui attendent

Trois surprises gâchent la plupart des premières restaurations. Autant les connaître avant.

- **On restaure trop.** Il manquait un fichier, on a remis tout le dossier, et le travail de la matinée des collègues est écrasé. On ne rend que ce qui manque.
- **On restaure trop tard.** Le fichier abîmé il y a un mois est abîmé dans toutes les copies du mois. D'où l'intérêt d'en garder de très anciennes, même peu nombreuses.
- **On n'a plus le droit de lire.** Un fichier remis à la main par un administrateur peut perdre ses droits, et l'on passe l'après-midi à répondre au téléphone. `wbadmin` les rend ; une copie ordinaire, non. Vérifiez avec `icacls`, et surtout avec le compte d'un utilisateur.

### Le chronomètre

Nous avions promis au patron deux chiffres. Le premier est tenu par construction : une copie par nuit, donc une journée de travail au pire. Le second se **mesure**. Refaites la dernière manœuvre montre en main, en partant de la phrase « tout est perdu », et notez la durée, y compris les cinq minutes passées à chercher le mot de passe du coffre.

Écrivez ensuite la marche à suivre sur une feuille. En papier. Le jour où elle servira, le serveur qui contiendrait le fichier sera éteint :

1. quelle machine, quel dossier, quel compte ;
2. les commandes, dans l'ordre ;
3. où se trouvent les mots de passe ;
4. qui prévenir ;
5. la durée du dernier essai, et sa date.

Et refaites l'essai tous les trois mois. Une restauration répétée est une formalité ; une restauration découverte est une épreuve.

### À vous de jouer

**Le mémo de ce matin.** À 9 heures, Sophie écrit `memo.txt` dans `Compta`. À 9 h 05, elle l'efface par erreur. À 9 h 06, elle vous appelle : « Mais puisqu'on a des sauvegardes ! » Peut-on lui rendre son mémo ? Et qu'aurait-il fallu pour que la réponse soit l'inverse ?

### Correction

**Le mémo de ce matin.**

```powershell
PS C:\Users\Administrator> Set-Content C:\Compta\memo.txt 'Rappeler M. Dubois'
PS C:\Users\Administrator> Remove-Item C:\Compta\memo.txt
PS C:\Users\Administrator> $version = (wbadmin get versions | Select-String 'Version identifier: (.*)' | Select-Object -Last 1).Matches.Groups[1].Value
PS C:\Users\Administrator> wbadmin start recovery "-version:$version" -items:C:\Compta\memo.txt -itemType:File -quiet
wbadmin 1.0 - Backup command-line tool
(C) Copyright Microsoft Corporation. All rights reserved.

Retrieving volume information...
You have chosen to recover the file(s) C:\Compta\memo.txt from the
backup created on 1/14/2027 1:00 AM to C:\Compta.
ERROR - The system cannot find the file specified.
```

La sauvegarde ne connaît pas ce fichier. Elle a été faite avant sa naissance, et à la prochaine il sera déjà mort. Le cliché n'aide pas davantage : lui aussi a été pris plus tôt. Une sauvegarde ne rend que ce qu'elle a **vu**.

Ce que l'on peut perdre entre deux copies, c'est le **RPO** du chapitre précédent ; en français, la *perte maximale admissible*. Avec une copie par nuit, elle vaut une journée. Le patron doit le savoir **avant** l'accident, car c'est lui qui paie. S'il répond « une heure, pas plus », on ajoute des clichés dans la journée ; ils ne coûtent presque rien, et ils auraient sauvé le mémo… à condition d'en prendre un entre 9 h 00 et 9 h 05.

L'erreur serait de répondre à Sophie « je vais regarder », et de la laisser espérer jusqu'à midi. Le mémo tenait en une ligne. Elle l'a réécrit pendant que nous cherchions.

::: summary
- Une sauvegarde jamais restaurée n'est qu'une croyance.
- On restaure **à côté**, on regarde, puis on remet à sa place.
- `wbadmin start recovery` rend un fichier, un dossier (`-recursive`), avec ses **droits**.
- Un **cliché** (`vssadmin create shadow`) répare une bêtise récente. Il n'est pas une sauvegarde.
- `wbadmin start systemstaterecovery` rend le registre et les comptes, et demande un redémarrage.
- La copie du coffre se ramène à la main : le confort en moins est la protection en plus.
- La durée de remise en route se mesure, et la marche à suivre se garde sur papier.
:::

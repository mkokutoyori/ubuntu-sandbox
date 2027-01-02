## TP : la nuit du placard

Ce matin, le fichier des clients n'est plus dans le partage de la comptabilité. Sophie est en larmes, le patron aussi, Marie cherche un coupable et tout le monde regarde Julien.

Cette fois, nous n'allons pas deviner. Nous allons **lire**. Ce TP est une enquête : quatre scènes à jouer, que vous taperez sans trop réfléchir, puis dix questions auxquelles seuls les journaux répondront.

### La scène

::: warning
Vous jouez le rôle de l'intrus, dans votre laboratoire et sur vos propres machines. Rien de ce qui suit ne se fait ailleurs.
:::

L'après-midi, le technicien passe vérifier que tout va bien sur l'écran du serveur, dans le placard. Le téléphone sonne, il s'en va :

```powershell
PS C:\Users\adm-tech> Get-Service LanmanServer | Format-Table Name,Status
Name          Status
----          ------
LanmanServer Running
```

Il est tard maintenant, le cabinet est vide. Devant le poste de la comptabilité, quelqu'un tâtonne, puis trouve :

```powershell
PS C:\Users\User> net use * /delete /yes
1 connections removed.
The command completed successfully.
PS C:\Users\User> net use \\192.168.20.10\Compta /user:adm-tech Placard-2024
System error 1326 has occurred.

The user name or password is incorrect.
PS C:\Users\User> net use \\192.168.20.10\Compta /user:adm-tech Balai-2024
System error 1326 has occurred.

The user name or password is incorrect.
PS C:\Users\User> net use \\192.168.20.10\Compta /user:adm-tech Cle-du-placard
System error 1326 has occurred.

The user name or password is incorrect.
PS C:\Users\User> net use \\192.168.20.10\Compta /user:sophie 'Un-bureau-pres-de-la-fenetre!'
The command completed successfully.
PS C:\Users\User> Copy-Item \\192.168.20.10\Compta\clients.csv C:\Users\Public\clients.csv
PS C:\Users\User> Remove-Item \\192.168.20.10\Compta\clients.csv
PS C:\Users\User> net use \\192.168.20.10\Compta /delete
\\192.168.20.10\Compta was deleted successfully.
```

Quatre minutes plus tard, il ouvre le placard où ronronne le serveur, et trouve l'écran allumé :

```powershell
PS C:\Users\adm-tech> Start-Process pwsh -Verb RunAs
User Account Control
Do you want to allow this app to make changes to your device?

PowerShell 7
Verified publisher: Microsoft Corporation
File origin: Hard drive on this computer

Yes / No: Yes
PS C:\Windows\System32> net user support Je-reviendrai-souvent-1 /add
The command completed successfully.
PS C:\Windows\System32> net localgroup Administrators support /add
The command completed successfully.
PS C:\Windows\System32> $action = New-ScheduledTaskAction -Execute pwsh.exe -Argument '-Command net user support /active:yes'
PS C:\Windows\System32> $minuit = New-ScheduledTaskTrigger -Daily -At 11:50pm
PS C:\Windows\System32> Register-ScheduledTask -TaskName MajImprimante -Action $action -Trigger $minuit -User SYSTEM -RunLevel Highest | Out-Null
PS C:\Windows\System32> exit
```

Et avant de partir, il passe la gomme :

```powershell
PS C:\Users\adm-tech> Start-Process pwsh -Verb RunAs
User Account Control
Do you want to allow this app to make changes to your device?

PowerShell 7
Verified publisher: Microsoft Corporation
File origin: Hard drive on this computer

Yes / No: Yes
PS C:\Windows\System32> wevtutil cl Security
PS C:\Windows\System32> exit
```

Fermez la fenêtre. Vous n'avez rien vu, vous venez d'arriver au bureau.

### Le cahier des charges

Le patron veut un rapport d'une page. Il doit répondre à ceci :

1. Quel est le premier signe que quelque chose s'est passé ?
2. Le journal du serveur peut-il nous aider ?
3. Quand le journal a-t-il été effacé, et avec quel compte ?
4. Qui a lu, puis effacé `clients.csv`, et à quelle heure ?
5. De quelle machine venaient ces connexions ? Y a-t-il eu des essais ratés ?
6. L'intrus a-t-il créé un compte ? Lequel, avec quels pouvoirs ?
7. Quelles commandes a-t-il tapées ?
8. A-t-il prévu de revenir ?
9. Mettez la preuve à l'abri.
10. Fermez tout ce qu'il a laissé ouvert.

Essayez vraiment avant de lire la suite. Une heure passée à chercher dans ces lignes vous apprendra plus que ce chapitre.

### Indices

- La ronde du matin commence toujours par le même script.
- La copie des journaux est dans `/var/log/distants`, sur `SRV-SAUVEGARDE`.
- Chaque ligne commence par la date, la machine, le numéro d'enregistrement et le **numéro d'événement**. `grep ' 4720 '`, avec les espaces, ne se trompe pas de colonne.
- `grep -oE` n'affiche que le morceau qui correspond. C'est précieux quand une ligne fait mille caractères.
- Pour les connexions : 4624 et 4625. Pour les fichiers : 4663. Pour les programmes : 4688. Pour les tâches : 4698.
- Une tâche planifiée raconte dans sa définition ce qu'elle lance.

### Correction

#### 1. Le premier signe

```powershell
PS C:\Users\Administrator> pwsh -File C:\Administration\controle.ps1
Controle du 01/12/2027 07:35:43
Dernier correctif     : KB5073457
Protection active     : True
Age des signatures    : 0 jour(s)
Exclusions            :
Services modifies     :
Ports modifies        :
Regles modifiees      :
Demarrage auto        :
Audit modifie         :
Echecs de connexion   : 0 en 24 h
Journal efface        : 1 fois
Dernier envoi         : il y a 0 minute(s)
```

`Journal efface : 1 fois`. Personne n'efface un journal par distraction. Avant même d'ouvrir un fichier, nous savons qu'un administrateur a voulu cacher quelque chose cette nuit.

#### 2. Ce que dit le serveur

```powershell
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Security';Id=1102} -MaxEvents 1 | ForEach-Object { "$($_.TimeCreated) $($_.Properties[1].Value)" }
01/12/2027 00:35:42 adm-tech
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Security';Id=4663,4720,4732,4698} -ErrorAction SilentlyContinue | Measure-Object | Format-List Count
Count : 0
```

Le 1102 donne le compte, et c'est tout. Zéro événement de fichier, de compte ou de tâche : la gomme a bien fait son travail. Sans le chapitre 25, l'enquête s'arrêterait ici, devant une page blanche.

#### 3. L'heure de la gomme

Passons sur `SRV-SAUVEGARDE` :

```console
root@srv-sauvegarde:~# grep ' 1102 ' /var/log/distants/192.168.20.10.log | tail -n 1 | sed -E 's/Subject.*(Account Name: [^ ]+).*/\1/'
2027-01-12T00:35:42+00:00 SRV-ARPEGE 2111 1102 The audit log was cleared. Account Name: adm-tech
```

La même information, au même instant, mais dans un fichier que l'intrus n'a pas pu toucher. Voilà notre borne de fin. Tout ce qui nous intéresse se trouve juste **avant**.

#### 4. Le fichier

```console
root@srv-sauvegarde:~# grep 'Compta.clients.csv' /var/log/distants/192.168.20.10.log | grep -E 'ReadData|DELETE' | tail -n 2 | grep -oE '^[^ ]+|Account Name: [^ ]+|Accesses: [A-Za-z]+'
2027-01-12T00:29:42+00:00
Account Name: sophie
Accesses: ReadData
2027-01-12T00:29:42+00:00
Account Name: sophie
Accesses: DELETE
```

Lecture, puis effacement, dans la même minute, avec le compte de **sophie**. Il a donc une **copie** des clients : c'est une fuite de données, pas seulement une suppression. Notez-le dans le rapport, le patron devra peut-être prévenir ces clients.

::: question
C'est donc Sophie ?
:::

Attendez la question suivante.

#### 5. D'où venait-il ?

```console
root@srv-sauvegarde:~# grep -E ' (4624|4625) ' /var/log/distants/192.168.20.10.log | grep 'Logon Type: 3 ' | tail -n 4 | sed -E 's/^([^ ]+) [^ ]+ [^ ]+ (4624|4625).*Account Name: ([^ ]+) Account Domain.*Source Network Address: ([^ ]+).*/\1 \2 \3 \4/'
2027-01-12T00:29:42+00:00 4625 adm-tech 192.168.10.20
2027-01-12T00:29:42+00:00 4625 adm-tech 192.168.10.20
2027-01-12T00:29:42+00:00 4625 adm-tech 192.168.10.20
2027-01-12T00:29:42+00:00 4624 sophie 192.168.10.20
```

Trois échecs sur `adm-tech`, puis une réussite avec `sophie`, le tout depuis **192.168.10.20** : `PC-COMPTA`, le poste que partagent Marie et Sophie. Regardez l'heure : le cabinet était fermé depuis longtemps.

Rappelez-vous le chapitre 17 : le mot de passe de Sophie avait déjà circulé, et nous avions écrit qu'il fallait le changer. L'avez-vous fait ? Nous non plus. Il est peut-être aussi sur un papier, collé sous le clavier.

Remarquez les trois essais. **Trois**, pas cinq : il connaissait notre limite de verrouillage, et s'est arrêté avant.

#### 6. Le compte en trop

```console
root@srv-sauvegarde:~# grep -E ' (4720|4732) ' /var/log/distants/192.168.20.10.log | grep adm-tech | sed -E 's/^([^ ]+) .* (4720|4732) ([^.]+)\. Subject: Security ID: [^ ]+ Account Name: ([^ ]+) .*(New Account|Group): .*(Account|Group) Name: ([^ ]+) (Account|Group) Domain.*/\1 \2 \5: \7 (\4)/'
2027-01-12T00:33:42+00:00 4720 New Account: support (adm-tech)
2027-01-12T00:33:42+00:00 4732 Group: Users (adm-tech)
2027-01-12T00:33:42+00:00 4732 Group: Administrators (adm-tech)
```

`support`, créé puis ajouté aux administrateurs en quelques secondes, par **adm-tech**. C'est écrit dans *Subject*, celui qui demande.

::: question
L'intrus avait donc trouvé le mot de passe du technicien ?
:::

Non, et c'est le plus joli indice de l'enquête. Cherchons les dernières ouvertures de session de `adm-tech`, réussies ou non :

```console
root@srv-sauvegarde:~# grep -E ' (4624|4625) ' /var/log/distants/192.168.20.10.log | grep 'Account Name: adm-tech' | tail -n 4 | cut -d ' ' -f 1-4
2027-01-12T00:29:42+00:00 SRV-ARPEGE 2086 4625
2027-01-12T00:29:42+00:00 SRV-ARPEGE 2087 4625
2027-01-12T00:29:42+00:00 SRV-ARPEGE 2088 4625
```

Trois échecs, trois **4625**, et ensuite **rien**. Pas un seul 4624. Or `adm-tech` agit quatre minutes plus tard. La seule explication : une session était déjà ouverte, celle que le technicien n'avait pas fermée l'après-midi. L'intrus n'a pas forcé la porte, il a trouvé la chaise encore tiède.

#### 7. Les commandes

```console
root@srv-sauvegarde:~# grep ' 4688 ' /var/log/distants/192.168.20.10.log | grep adm-tech | sed -E 's/^([^ ]+) .*Process Command Line: (.*) Token Elevation.*/\1 \2/' | tail -n 5
2027-01-11T17:29:42+00:00 pwsh.exe
2027-01-12T00:33:42+00:00 pwsh.exe
2027-01-12T00:33:42+00:00 pwsh.exe
2027-01-12T00:33:42+00:00 "C:\Windows\System32\net.exe" user support Je-reviendrai-souvent-1 /add
2027-01-12T00:33:42+00:00 "C:\Windows\System32\net.exe" localgroup Administrators support /add
```

La ligne de commande vaut toutes les explications : une console élevée, la création du compte, puis ses pouvoirs. Dans le placard, l'UAC n'a rien arrêté : devant l'écran d'un administrateur, il suffit de répondre « oui ». On y lit même le mot de passe choisi pour `support`. L'inconvénient du chapitre 24 est devenu un avantage, et c'est exactement pour cela que ce fichier est illisible aux curieux.

Il manque `wevtutil`. La gomme a emporté sa propre ligne, écrite juste avant l'effacement et pas encore envoyée. Le 1102 parle pour elle.

#### 8. Prévu de revenir

```console
root@srv-sauvegarde:~# grep ' 4698 ' /var/log/distants/192.168.20.10.log | tail -n 1 | grep -oE '^[^ ]+|Account Name: [^ ]+|Task Name: [^ ]+|<Command>.*</Arguments>'
2027-01-12T00:33:42+00:00
Account Name: adm-tech
Task Name: \MajImprimante
<Command>pwsh.exe</Command> <Arguments>-Command net user support /active:yes</Arguments>
```

Une tâche au nom rassurant, `MajImprimante`, réactive le compte `support` tous les soirs. Si nous nous étions contentés de désactiver ce compte, il serait revenu chaque nuit, et nous aurions cru à un fantôme.

#### 9. La preuve

```console
root@srv-sauvegarde:~# cp /var/log/distants/192.168.20.10.log /root/enquete.log
root@srv-sauvegarde:~# chmod 400 /root/enquete.log
root@srv-sauvegarde:~# sha256sum /var/log/distants/192.168.20.10.log /root/enquete.log
4b0c839ad87123c2480dbe25eef0a12672fac38f2a5b1e2a8575cb050c3f65df  /var/log/distants/192.168.20.10.log
4b0c839ad87123c2480dbe25eef0a12672fac38f2a5b1e2a8575cb050c3f65df  /root/enquete.log
```

Une copie en lecture seule, et son **empreinte**. Si quelqu'un met le fichier en doute, il suffira de la recalculer : un seul caractère changé donnerait un résultat complètement différent. Notez-la sur le rapport, à la main s'il le faut.

::: info
On copie la preuve **avant** de réparer. Réparer écrit de nouveaux événements, et une enquête se relit souvent plusieurs semaines plus tard.
:::

#### 10. Fermer

```powershell
PS C:\Users\Administrator> Get-ScheduledTask MajImprimante | Format-List TaskName,State
TaskName : MajImprimante
State    : Ready
PS C:\Users\Administrator> Unregister-ScheduledTask MajImprimante -Confirm:$false
PS C:\Users\Administrator> Remove-LocalUser support
PS C:\Users\Administrator> Get-LocalGroupMember Administrators | Format-Table Name,ObjectClass
Name                     ObjectClass
----                     -----------
SRV-ARPEGE\Administrator User
SRV-ARPEGE\adm-tech      User
```

Dans l'ordre : la tâche d'abord, sinon elle rétablirait le compte ; le compte ensuite ; et enfin la liste des administrateurs, où `support` ne figure plus.

```powershell
PS C:\Users\Administrator> net user sophie *
Type a password for the user:
Retype the password to confirm:
The command completed successfully.
```

`net user sophie *` demande le mot de passe sans l'afficher, et sans l'écrire dans le journal. Celui de Sophie était connu, il change aujourd'hui. Celui du technicien n'a jamais été trouvé : ce sont ses **habitudes** qui changent. On ne quitte pas un serveur sans fermer sa session, ou au moins sans la verrouiller avec `Windows + L`.

### Le rapport

Une page, comme promis :

> Cette nuit, une personne utilisant le poste de la comptabilité a essayé trois mots de passe sur le compte du technicien, sans succès, puis s'est connectée avec celui de Sophie. Elle a copié le fichier des clients et l'a effacé. Quatre minutes plus tard, elle a utilisé la session du technicien, restée ouverte sur l'écran du serveur. Elle a créé un administrateur nommé `support`, préparé son retour quotidien, puis effacé le journal du serveur. La copie des journaux est intacte et protégée. Le compte, la tâche et le mot de passe ont été traités ce matin. **Les données des clients sont à considérer comme divulguées.**

Relisez-le bien : il n'accuse **personne**. Il parle d'« une personne » connectée avec le compte de Sophie, parce que c'est tout ce que les journaux savent. Le patron accuse Julien ? Les journaux, eux, n'ont pas vu Julien. Pour mettre un visage, il faudrait la porte d'entrée, une caméra, ou une seconde preuve d'identité au moment de la connexion. Accuser au-delà des preuves est la faute la plus grave d'un enquêteur.

Et le fichier des clients ? Nous n'en avons aucune sauvegarde. Par chance, l'intrus a oublié sa copie sur le poste de la comptabilité. Marie la remet à sa place :

```powershell
PS C:\Users\User> net use \\192.168.20.10\Compta /user:marie 'Trois-cafes-sans-sucre!'
The command completed successfully.
PS C:\Users\User> Move-Item C:\Users\Public\clients.csv \\192.168.20.10\Compta\clients.csv
PS C:\Users\User> Get-ChildItem \\192.168.20.10\Compta -File | Format-Table Name,Length
Name        Length
----        ------
clients.csv     94
PS C:\Users\User> net use \\192.168.20.10\Compta /delete
\\192.168.20.10\Compta was deleted successfully.
```

Un voleur distrait n'est pas une stratégie. Nous reparlerons de sauvegardes.

Il reste une réparation que PowerShell ne fera pas : **une serrure au placard**, et plus aucun papier sous les claviers.

### Le tableau, enfin

Souvenez-vous du chapitre 4 et de ses dix défauts. Le voici, vingt-deux chapitres plus tard :

| N° | Défaut | Gravité | État |
|----|--------|---------|------|
| 1 | Un compte oublié (`stagiaire`) est encore actif | élevée | **fermé** (chapitre 5) |
| 2 | Trop de comptes administrateurs | critique | **fermé** (chapitres 5 et 9) |
| 3 | Aucune exigence sur les mots de passe, aucun verrouillage | critique | **fermé** (chapitre 6) |
| 4 | Le partage `Compta` est ouvert à tous en contrôle total | critique | **fermé** (chapitres 7 et 8) |
| 5 | Onze ports ouverts à tout le réseau | élevée | **fermé** (chapitres 15 et 16) |
| 6 | Pare-feu qui laisse tout entrer par défaut | critique | **fermé** (chapitre 16) |
| 7 | Échanges SMB non signés | moyenne | **fermé** (chapitre 8) |
| 8 | Bureau à distance ouvert à tous | élevée | **fermé** (chapitres 11 et 12) |
| 9 | Audit incomplet | moyenne | **fermé** (chapitre 24) |
| 10 | Journaux ni surveillés ni exportés | moyenne | **fermé** (chapitre 25) |

Dix sur dix. Et pourtant, un intrus est entré cette nuit. Ce n'est pas une contradiction : la sécurité n'empêche pas tout. Elle oblige à faire du bruit, elle garde la trace, et elle réduit une catastrophe à une mauvaise matinée.

La fin du laboratoire est enregistrée dans `labs/26-fin-de-la-partie-6.json`.

::: summary
- Une enquête part d'un **signe** (ici le 1102) et remonte le temps à partir de lui.
- On travaille sur la **copie distante** : le journal local appartient à celui qui a pris la machine.
- On suit un fil : fichier → compte → adresse d'origine → programmes → retour prévu.
- On met la preuve à l'abri, avec son **empreinte**, avant de réparer.
- On supprime d'abord ce qui **recrée** l'accès (la tâche), ensuite l'accès lui-même.
- Un rapport nomme des comptes et des machines, jamais plus que ce qui est prouvé.
- Les dix défauts sont fermés. Il reste à vivre avec : lire, chaque matin.
:::

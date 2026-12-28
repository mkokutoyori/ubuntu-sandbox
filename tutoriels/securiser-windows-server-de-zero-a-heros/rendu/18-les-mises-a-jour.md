# Partie 4 : Ce qui s'use avec le temps {.part}

::: part-intro
Les comptes sont rangés, les fichiers protégés, les portes fermées. Un serveur bien réglé reste-t-il bien réglé ? Non. On découvre chaque mois des failles dans des programmes que tout le monde croyait solides, un antivirus vieillit en quelques heures, et des services dont personne ne se sert continuent de tourner parce que personne ne les a regardés. Cette partie est celle de l'entretien : les mises à jour, l'antivirus, les services inutiles. Le laboratoire de départ de cette partie est `labs/17-fin-de-la-partie-3.json`.
:::

## Les mises à jour

Quand un chercheur découvre une faille dans Windows, il la signale à Microsoft, qui publie un correctif. Ce jour-là, tout le monde est prévenu : les administrateurs **et** les pirates. Ces derniers comparent le programme d'avant et le programme d'après, trouvent ce qui a changé, et savent donc où frapper. Il leur faut parfois moins d'une journée.

Un correctif publié et non installé est donc pire qu'une faille inconnue : c'est une faille avec son mode d'emploi. En 2017, le rançongiciel WannaCry a paralysé des hôpitaux entiers en passant par une faille de SMB, notre fameux port 445. Le correctif existait depuis **deux mois**.

### De quand date notre serveur ?

Trois commandes suffisent pour le savoir :

```powershell
PS C:\Users\Administrator> cmd /c ver
Microsoft Windows [Version 10.0.20348.587]
PS C:\Users\Administrator> Get-HotFix
Source        Description      HotFixID      InstalledBy          InstalledOn
------        -----------      --------      -----------          -----------
SRV-ARPEGE    Security Update  KB5011497     NT AUTHORITY\SYSTEM  3/8/2022 12:00:00 AM
PS C:\Users\Administrator> Get-Date
Monday, December 21, 2026 11:44:50 AM
```

La première ligne donne la version complète de Windows. Découpons-la :

| Morceau | Signification |
|---------|---------------|
| `10.0` | la famille : Windows 10, 11, Server 2016 et suivants |
| `20348` | le **build** : ici, Windows Server 2022 |
| `587` | la **révision**, qui augmente à chaque mise à jour mensuelle |

`Get-HotFix` liste les correctifs installés. Chacun porte un numéro **KB** (*Knowledge Base*), qui est aussi celui de la page de Microsoft qui le décrit. Le nôtre date du 8 mars 2022, et nous sommes fin 2026 : ce serveur n'a pas été mis à jour depuis plus de **quatre ans**. Son dernier entretien remonte sans doute au prestataire qui l'a installé.

::: question
Un seul correctif en liste ? Il devrait y en avoir des dizaines !
:::

Les mises à jour de Windows sont **cumulatives** : celle du mois contient toutes les précédentes. On ne voit donc que la dernière, et c'est une bonne nouvelle pour nous : il ne faudra pas rattraper quatre ans un mois après l'autre, une seule installation suffira.

Et les postes ?

```powershell
PS C:\Users\User> cmd /c ver
Microsoft Windows [Version 10.0.22631.6649]
PS C:\Users\User> Get-HotFix
Source        Description      HotFixID      InstalledBy          InstalledOn
------        -----------      --------      -----------          -----------
PC-COMPTA     Security Update  KB5075941     NT AUTHORITY\SYSTEM  2/10/2026 12:00:00 AM
```

Le poste de la comptabilité se porte bien mieux : son dernier correctif est de février 2026, le plus récent que connaisse notre laboratoire. Windows 11 s'en occupe tout seul, et Marie éteint son poste le soir. Le serveur, lui, ne s'éteint jamais, et personne n'ose le redémarrer. C'est presque toujours ainsi : dans une entreprise, la machine la plus importante est la moins à jour.

### Qui fait le travail

Trois services se partagent la tâche :

```powershell
PS C:\Users\Administrator> Get-Service wuauserv,BITS,TrustedInstaller | Format-Table Name,Status,StartType
Name              Status StartType
----              ------ ---------
wuauserv         Stopped    Manual
BITS             Stopped    Manual
TrustedInstaller Stopped    Manual
```

- `wuauserv`, *Windows Update*, cherche ce qui manque ;
- `BITS` télécharge, doucement, pour ne pas étouffer le réseau ;
- `TrustedInstaller` installe. Il est le seul à avoir le droit de toucher aux fichiers de Windows : même `Administrator` ne peut pas les remplacer.

Ils sont en démarrage manuel et arrêtés : Windows les réveille quand il en a besoin. Un service arrêté n'est donc pas un défaut ici. Un service **désactivé**, si : c'est souvent la trace d'un logiciel malveillant, ou d'un administrateur excédé par les redémarrages.

Demandons-lui de chercher. Windows Server n'a pas de commande toute faite pour cela, mais il expose un objet, que PowerShell sait piloter :

```powershell
PS C:\Users\Administrator> $session = New-Object -ComObject Microsoft.Update.Session
PS C:\Users\Administrator> $trouve = $session.CreateUpdateSearcher().Search("IsInstalled=0 and Type='Software'")
OperationStopped: Exception from HRESULT: 0x8024402C
```

Raté. Le code `0x8024402C` veut dire : « je n'arrive pas à trouver l'adresse du serveur de mises à jour ». Notre serveur cherche celui de Microsoft, or il n'a pas accès à Internet.

::: question
On lui ouvre Internet, alors ?
:::

On pourrait. Mais un serveur de fichiers qui navigue sur Internet, c'est aussi un serveur d'où l'on peut faire **sortir** des données. Mieux vaut que les mises à jour viennent à lui.

### Un guichet unique : WSUS

**WSUS** (*Windows Server Update Services*) est un rôle de Windows Server. Une seule machine récupère les mises à jour auprès de Microsoft, et toutes les autres se servent chez elle. On y gagne deux choses :

- on **choisit** ce qui est installé, et quand ;
- on **sait** qui est à jour et qui ne l'est pas.

```powershell
PS C:\Users\Administrator> Install-WindowsFeature UpdateServices -IncludeManagementTools
Success Restart Needed Exit Code      Feature Result
------- -------------- ---------      --------------
True    No             Success        {Windows Server Update Services}
PS C:\Users\Administrator> Get-WsusServer
Name       PortNumber
----       ----------
SRV-ARPEGE       8530
```

WSUS répond sur le port **8530**. Voyons son catalogue :

```powershell
PS C:\Users\Administrator> Get-WsusUpdate | Where-Object Title -match 'server' | Format-Table Title,Approved -Wrap
Title                                                                                                          Approved
-----                                                                                                          --------
2022-03 Cumulative Update for Microsoft server operating system version 21H2 for x64-based Systems (KB5011497) NotApproved
2023-10 Cumulative Update for Microsoft server operating system version 21H2 for x64-based Systems (KB5031364) NotApproved
2024-08 Cumulative Update for Microsoft server operating system version 21H2 for x64-based Systems (KB5041160) NotApproved
2025-04 Cumulative Update for Microsoft server operating system version 21H2 for x64-based Systems (KB5055526) NotApproved
2025-07 Cumulative Update for Microsoft server operating system version 21H2 for x64-based Systems (KB5062572) NotApproved
2025-08 Cumulative Update for Microsoft server operating system version 21H2 for x64-based Systems (KB5063880) NotApproved
2025-10 Cumulative Update for Microsoft server operating system version 21H2 for x64-based Systems (KB5066782) NotApproved
2025-11 Cumulative Update for Microsoft server operating system version 21H2 for x64-based Systems (KB5068787) NotApproved
2026-01 Cumulative Update for Microsoft server operating system version 21H2 for x64-based Systems (KB5073457) NotApproved
```

::: info
Dans la vraie vie, WSUS se synchronise d'abord avec Microsoft, ce qui prend plusieurs heures et beaucoup de place sur le disque. Dans le laboratoire, un petit catalogue est déjà là. Il ne contient que quelques mois, mais ce sont de vrais numéros de KB.
:::

Neuf mises à jour, toutes `NotApproved`. WSUS ne distribue **rien** tant qu'un humain n'a pas dit oui. Pour ne pas dire oui à tout le monde en même temps, on range les machines dans des groupes :

```powershell
PS C:\Users\Administrator> $wsus = Get-WsusServer
PS C:\Users\Administrator> $wsus.CreateComputerTargetGroup("Serveurs") | Out-Null
PS C:\Users\Administrator> $wsus.CreateComputerTargetGroup("Postes") | Out-Null
PS C:\Users\Administrator> $wsus.GetComputerTargetGroups()
Name
----
All Computers
Unassigned Computers
Serveurs
Postes
```

Les deux premiers existent toujours : toutes les machines, et celles qu'on n'a pas encore rangées.

### Approuver, mais laquelle ?

Il arrive qu'une mise à jour casse quelque chose : une imprimante muette, un logiciel de comptabilité qui refuse de démarrer. D'où une règle de prudence :

- les **postes** reçoivent la mise à jour dès sa sortie ; si l'un d'eux tombe en panne, on perd une matinée ;
- les **serveurs** la reçoivent une à deux semaines après, si les postes se portent bien.

Une à deux semaines, pas quatre ans. Et si la faille est déjà exploitée par des pirates, on n'attend pas.

Commençons par celle de novembre 2025, l'avant-dernière :

```powershell
PS C:\Users\Administrator> Get-WsusUpdate | Where-Object Title -match KB5068787 | Approve-WsusUpdate -Action Install -TargetGroupName Serveurs
PS C:\Users\Administrator> Get-WsusUpdate -Approval Approved | Format-List Title,Approved
Title    : 2025-11 Cumulative Update for Microsoft server operating system version 21H2 for x64-based Systems (KB5068787)
Approved : Install
```

`Approve-WsusUpdate` reçoit la mise à jour par le tube et demande deux choses : quoi faire (`Install`) et pour qui (`Serveurs`).

### Dire au serveur où se servir

Il reste à indiquer à Windows Update l'adresse du guichet. Cela s'écrit dans le registre, sous la branche `Policies`, celle des réglages imposés par l'administrateur :

```powershell
PS C:\Users\Administrator> $cle = "HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate"
PS C:\Users\Administrator> New-Item -Path "$cle\AU" -Force | Out-Null
PS C:\Users\Administrator> Set-ItemProperty $cle WUServer "http://localhost:8530"
PS C:\Users\Administrator> Set-ItemProperty $cle WUStatusServer "http://localhost:8530"
PS C:\Users\Administrator> Set-ItemProperty $cle TargetGroup Serveurs
PS C:\Users\Administrator> Set-ItemProperty $cle TargetGroupEnabled 1 -Type DWord
PS C:\Users\Administrator> Set-ItemProperty "$cle\AU" UseWUServer 1 -Type DWord
PS C:\Users\Administrator> Get-ItemProperty $cle | Format-List WU*,Target*
WUServer           : http://localhost:8530
WUStatusServer     : http://localhost:8530
TargetGroup        : Serveurs
TargetGroupEnabled : 1
```

`WUServer` est l'endroit où l'on se sert, `WUStatusServer` celui où l'on rend compte : les deux doivent être **identiques**, sinon Windows ignore le tout. `UseWUServer` est l'interrupteur, et `TargetGroup` annonce le groupe. Ici le serveur se sert chez lui-même, d'où `localhost`.

Cherchons de nouveau :

```powershell
PS C:\Users\Administrator> $session = New-Object -ComObject Microsoft.Update.Session
PS C:\Users\Administrator> $trouve = $session.CreateUpdateSearcher().Search("IsInstalled=0 and Type='Software'")
PS C:\Users\Administrator> $trouve.Updates | Format-List Title,IsDownloaded,RebootRequired
Title          : 2025-11 Cumulative Update for Microsoft server operating system version 21H2 for x64-based Systems (KB5068787)
IsDownloaded   : False
RebootRequired : False
```

Une seule réponse, celle que nous avons approuvée. Celle de janvier existe, mais le serveur n'en sait rien.

### Télécharger, installer

```powershell
PS C:\Users\Administrator> $session = New-Object -ComObject Microsoft.Update.Session
PS C:\Users\Administrator> $trouve = $session.CreateUpdateSearcher().Search("IsInstalled=0 and Type='Software'")
PS C:\Users\Administrator> $telecharge = $session.CreateUpdateDownloader()
PS C:\Users\Administrator> $telecharge.Updates = $trouve.Updates
PS C:\Users\Administrator> $telecharge.Download()
ResultCode HResult
---------- -------
         2       0
PS C:\Users\Administrator> $installe = $session.CreateUpdateInstaller()
PS C:\Users\Administrator> $installe.Updates = $trouve.Updates
PS C:\Users\Administrator> $installe.Install()
ResultCode HResult RebootRequired
---------- ------- --------------
         2       0           True
```

Un `ResultCode` de 2 signifie « réussi » ; 3, « réussi avec des erreurs » ; 4, « échoué ». Et `RebootRequired` vaut `True` : il faut redémarrer. Vérifions ce qui a changé en attendant :

```powershell
PS C:\Users\Administrator> cmd /c ver
Microsoft Windows [Version 10.0.20348.587]
PS C:\Users\Administrator> (Get-HotFix).HotFixID
KB5011497
PS C:\Users\Administrator> (New-Object -ComObject Microsoft.Update.SystemInfo).RebootRequired
True
```

**Rien.** Même révision, même KB. Windows ne peut pas remplacer un fichier dont il est en train de se servir : les nouveaux attendent à côté, et prendront leur place au démarrage.

::: warning
Une mise à jour installée mais pas redémarrée ne protège **de rien**. C'est le piège le plus courant : tout le monde croit le serveur à jour, il est toujours troué. La question à poser n'est pas « a-t-on installé ? » mais « a-t-on redémarré ? ».
:::

### Redémarrer sans se fâcher avec tout le monde

La commande `shutdown` sait prévenir et patienter :

```powershell
PS C:\Users\Administrator> shutdown /r /t 600 /d p:2:18 /c "Correctifs de securite, retour dans dix minutes"
PS C:\Users\Administrator> shutdown /a
```

- `/r` redémarre, là où `/s` éteindrait ;
- `/t 600` laisse dix minutes à Marie pour enregistrer son travail ;
- `/d p:2:18` donne la raison : *planned*, système d'exploitation, correctif de sécurité ;
- `/c` ajoute un commentaire.

Et `/a`, *abort*, annule tant que le délai court : Marie vient d'appeler, elle termine une déclaration. À midi, elle part déjeuner :

```powershell
PS C:\Users\Administrator> shutdown /r /t 0 /d p:2:18 /c "Correctifs de novembre"
```

`Restart-Computer` fait la même chose en PowerShell, sans raison ni délai. Une minute plus tard :

```powershell
PS C:\Users\Administrator> cmd /c ver
Microsoft Windows [Version 10.0.20348.4405]
PS C:\Users\Administrator> Get-HotFix
Source        Description      HotFixID      InstalledBy          InstalledOn
------        -----------      --------      -----------          -----------
SRV-ARPEGE    Security Update  KB5068787     NT AUTHORITY\SYSTEM  12/21/2026 12:00:00 AM
PS C:\Users\Administrator> (New-Object -ComObject Microsoft.Update.SystemInfo).RebootRequired
False
```

De `587` à `4405`, et plus rien en attente. Le correctif de 2022 a disparu de la liste : le nouveau le contient. Le journal raconte toute l'histoire, avec notre raison et nos commentaires, y compris le redémarrage que nous avions annulé :

```powershell
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='System';Id=1074,6006,6005,19,43,44} -MaxEvents 6 | Sort-Object TimeCreated,RecordId | Format-List Id,Message
Id      : 43
Message : Installation Started: Windows has started installing the following update: 2025-11 Cumulative Update for Microsoft server operating system version 21H2 for x64-based Systems (KB5068787)

Id      : 1074
Message : The process C:\Windows\system32\shutdown.exe (SRV-ARPEGE) has initiated the restart of computer SRV-ARPEGE on behalf of user SRV-ARPEGE\Administrator for the following reason: Operating System: Security fix (Planned)
 Reason Code: 0x80020012
 Shutdown Type: restart
 Comment: Correctifs de securite, retour dans dix minutes

Id      : 1074
Message : The process C:\Windows\system32\shutdown.exe (SRV-ARPEGE) has initiated the restart of computer SRV-ARPEGE on behalf of user SRV-ARPEGE\Administrator for the following reason: Operating System: Security fix (Planned)
 Reason Code: 0x80020012
 Shutdown Type: restart
 Comment: Correctifs de novembre

Id      : 6006
Message : The Event log service was stopped.

Id      : 6005
Message : The Event log service was started.

Id      : 19
Message : Installation Successful: Windows successfully installed the following update: 2025-11 Cumulative Update for Microsoft server operating system version 21H2 for x64-based Systems (KB5068787)
```

L'événement **1074** dit qui a redémarré la machine et pourquoi, le **19** qu'une mise à jour est réellement en place. Un arrêt sans 1074 n'a été demandé par personne : une coupure de courant, ou une panne.

Et pour WSUS, y a-t-il encore quelque chose à faire ?

```powershell
PS C:\Users\Administrator> $session = New-Object -ComObject Microsoft.Update.Session
PS C:\Users\Administrator> $trouve = $session.CreateUpdateSearcher().Search("IsInstalled=0 and Type='Software'")
PS C:\Users\Administrator> $trouve.Updates.Count
0
```

Rien d'approuvé, en tout cas.

### Vérifier qu'on n'a rien cassé

Après chaque mise à jour, on contrôle. Notre inventaire du chapitre 16 est fait pour cela :

```powershell
PS C:\Users\Administrator> (Get-NetTCPConnection -State Listen | Select-Object -ExpandProperty LocalPort | Sort-Object -Unique) -join ' '
22 135 445 3389 5986 8530
PS C:\Users\Administrator> Compare-Object (Get-Content C:\Administration\ports.txt) (Get-NetTCPConnection -State Listen | Select-Object -ExpandProperty LocalPort | Sort-Object -Unique)
InputObject SideIndicator
----------- -------------
       8530 =>
PS C:\Users\Administrator> Compare-Object (Get-Content C:\Administration\regles.txt) (Get-NetFirewallRule -Direction Inbound -Enabled True | Select-Object -ExpandProperty Name | Sort-Object)
```

Les règles du pare-feu n'ont pas bougé, et il y a un port de plus, `8530`. C'est normal, nous venons d'installer un rôle, mais notez que la comparaison l'a vu tout de suite.

### Servir aussi les postes

Le poste de la comptabilité va se servir au même guichet. Même réglage, avec cette fois l'adresse du serveur et le groupe `Postes`. Attention, il faut une console **administrateur** :

```powershell
PS C:\Users\Administrator> $cle = "HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate"
PS C:\Users\Administrator> New-Item -Path "$cle\AU" -Force | Out-Null
PS C:\Users\Administrator> Set-ItemProperty $cle WUServer "http://192.168.20.10:8530"
PS C:\Users\Administrator> Set-ItemProperty $cle WUStatusServer "http://192.168.20.10:8530"
PS C:\Users\Administrator> Set-ItemProperty $cle TargetGroup Postes
PS C:\Users\Administrator> Set-ItemProperty $cle TargetGroupEnabled 1 -Type DWord
PS C:\Users\Administrator> Set-ItemProperty "$cle\AU" UseWUServer 1 -Type DWord
PS C:\Users\Administrator> $session = New-Object -ComObject Microsoft.Update.Session
PS C:\Users\Administrator> $trouve = $session.CreateUpdateSearcher().Search("IsInstalled=0 and Type='Software'")
OperationStopped: Exception from HRESULT: 0x80072EE2
```

Le code a changé : `0x80072EE2`, « le serveur n'a pas répondu à temps ». Il est bien trouvé, mais il reste muet. Vous devinez pourquoi : le pare-feu est fermé par défaut, et personne n'a autorisé le 8530. Il a fait son travail.

On ouvre donc, pour les bureaux seulement, et l'on **met à jour l'inventaire** :

```powershell
PS C:\Users\Administrator> New-NetFirewallRule -Name Arpege-WSUS -DisplayName "Mises a jour pour les bureaux" -Direction Inbound -Protocol TCP -LocalPort 8530 -RemoteAddress 192.168.10.0/24 -Action Allow | Out-Null
PS C:\Users\Administrator> Get-NetTCPConnection -State Listen | Select-Object -ExpandProperty LocalPort | Sort-Object -Unique | Set-Content C:\Administration\ports.txt
PS C:\Users\Administrator> Get-NetFirewallRule -Direction Inbound -Enabled True | Select-Object -ExpandProperty Name | Sort-Object | Set-Content C:\Administration\regles.txt
PS C:\Users\Administrator> Get-Content C:\Administration\ports.txt
22
135
445
3389
5986
8530
```

```powershell
PS C:\Users\Administrator> $session = New-Object -ComObject Microsoft.Update.Session
PS C:\Users\Administrator> $trouve = $session.CreateUpdateSearcher().Search("IsInstalled=0 and Type='Software'")
PS C:\Users\Administrator> $trouve.Updates.Count
0
```

Zéro, et sans erreur : le poste a parlé au serveur, et rien ne lui manque.

::: warning
Ne laissez jamais le port 8530 visible d'Internet. En octobre 2025, une faille de WSUS lui-même permettait de prendre le contrôle du serveur à distance, sans mot de passe, et elle a été exploitée en quelques jours. Un distributeur de correctifs est une cible de choix : qui le tient, tient toutes les machines.
:::

### Qui est en retard ?

```powershell
PS C:\Users\Administrator> Get-WsusComputer
Computer   IP Address    Operating System                       Last Status Report
--------   ----------    ----------------                       ------------------
SRV-ARPEGE 127.0.0.1     Microsoft Windows Server 2022 Standard 12/21/2026 11:44:52 AM
PC-COMPTA  192.168.10.20 Microsoft Windows 11 Pro               12/21/2026 11:44:52 AM
PS C:\Users\Administrator> Get-WsusUpdate -Status Needed | Format-Table Title,Approved -Wrap
Title                                                                                                          Approved
-----                                                                                                          --------
2026-01 Cumulative Update for Microsoft server operating system version 21H2 for x64-based Systems (KB5073457) NotApproved
```

Deux machines ont donné de leurs nouvelles, et une mise à jour manque encore quelque part : celle de janvier 2026. C'est la page à regarder chaque mois. Une machine **absente** de la première liste est plus inquiétante qu'une machine en retard : elle ne se met plus à jour, et personne ne le sait.

### Ne plus y penser

Faire tout cela à la main chaque mois, on le fait une fois, deux fois, puis on oublie. Le serveur sait se débrouiller seul si on lui fixe un rendez-vous :

```powershell
PS C:\Users\Administrator> $au = "HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU"
PS C:\Users\Administrator> Set-ItemProperty $au AUOptions 4 -Type DWord
PS C:\Users\Administrator> Set-ItemProperty $au ScheduledInstallDay 1 -Type DWord
PS C:\Users\Administrator> Set-ItemProperty $au ScheduledInstallTime 3 -Type DWord
PS C:\Users\Administrator> Get-ItemProperty $au | Format-List AUOptions,Scheduled*,UseWUServer
AUOptions            : 4
ScheduledInstallDay  : 1
ScheduledInstallTime : 3
UseWUServer          : 1
```

`AUOptions` à 4 veut dire « télécharge et installe à heure fixe ». Les jours vont de 1, **dimanche**, à 7, samedi ; 0 signifie tous les jours. Ce sera donc le dimanche à 3 heures du matin, quand le cabinet dort.

Il ne reste qu'à approuver la mise à jour de janvier, et à partir en week-end :

```powershell
PS C:\Users\Administrator> Get-WsusUpdate | Where-Object Title -match KB5073457 | Approve-WsusUpdate -Action Install -TargetGroupName Serveurs
PS C:\Users\Administrator> Get-WsusUpdate -Approval Approved | Format-List Title,Approved
Title    : 2025-11 Cumulative Update for Microsoft server operating system version 21H2 for x64-based Systems (KB5068787)
Approved : Install

Title    : 2026-01 Cumulative Update for Microsoft server operating system version 21H2 for x64-based Systems (KB5073457)
Approved : Install
```

Une semaine passe.

```powershell
PS C:\Users\Administrator> Get-Date
Tuesday, December 29, 2026 11:45:06 AM
PS C:\Users\Administrator> cmd /c ver
Microsoft Windows [Version 10.0.20348.4648]
PS C:\Users\Administrator> Get-HotFix
Source        Description      HotFixID      InstalledBy          InstalledOn
------        -----------      --------      -----------          -----------
SRV-ARPEGE    Security Update  KB5073457     NT AUTHORITY\SYSTEM  12/27/2026 12:00:00 AM
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='System';Id=1074} -MaxEvents 1 | Format-List TimeCreated,Message
TimeCreated : 12/27/2026 3:15:02 AM
Message     : The process C:\Windows\system32\svchost.exe (SRV-ARPEGE) has initiated the restart of computer SRV-ARPEGE on behalf of user NT AUTHORITY\SYSTEM for the following reason: Operating System: Service pack (Planned)
 Reason Code: 0x80020010
 Shutdown Type: restart
 Comment:
```

Révision `4648`. Le serveur a installé la mise à jour dans la nuit du dimanche 27 décembre, a attendu un quart d'heure, puis a redémarré. L'événement 1074 désigne cette fois `NT AUTHORITY\SYSTEM` : c'est Windows, pas un humain.

```powershell
PS C:\Users\Administrator> Get-WsusUpdate -Status Needed | Measure-Object | Select-Object Count
Count
-----
    0
PS C:\Users\Administrator> Get-WsusComputer
Computer   IP Address    Operating System                       Last Status Report
--------   ----------    ----------------                       ------------------
SRV-ARPEGE 127.0.0.1     Microsoft Windows Server 2022 Standard 12/28/2026 7:46:04 PM
PC-COMPTA  192.168.10.20 Microsoft Windows 11 Pro               12/21/2026 11:44:52 AM
```

Plus rien ne manque. Vous gardez la seule décision qui compte, **approuver**, et la machine fait le reste.

::: info
WSUS est ancien : Microsoft a annoncé en 2024 qu'il ne recevrait plus de nouveautés, tout en continuant de le maintenir. Il reste l'outil le plus simple pour un petit réseau sans accès à Internet. Pour des postes nomades, on se tourne aujourd'hui vers des services en ligne comme Intune.
:::

### Et le reste ?

Windows Update s'occupe de Windows. Il ne connaît ni le logiciel de comptabilité, ni le lecteur de PDF, ni le navigateur s'il n'est pas de Microsoft, ni le serveur Linux de sauvegarde, ni le routeur. Tenez une liste : une ligne par logiciel, sa version, et l'endroit où son éditeur publie ses correctifs. Un quart d'heure par mois suffit, le deuxième mercredi par exemple : Microsoft publie ses correctifs le deuxième **mardi** de chaque mois, le fameux *Patch Tuesday*.

### À vous de jouer

**Deux chiffres à l'envers.** Sur `PC-COMPTA`, quelqu'un a retapé à la main l'adresse du serveur WSUS. Depuis, la recherche échoue :

```powershell
PS C:\Users\Administrator> "WUServer","WUStatusServer" | ForEach-Object { Set-ItemProperty "HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate" $_ "http://192.168.20.10:8350" }
PS C:\Users\Administrator> $session = New-Object -ComObject Microsoft.Update.Session
PS C:\Users\Administrator> $trouve = $session.CreateUpdateSearcher().Search("IsInstalled=0 and Type='Software'")
OperationStopped: Exception from HRESULT: 0x80072EE2
```

Le code est `0x80072EE2`. Avant de le chercher sur Internet, posez-vous deux questions : **à qui** ce poste demande-t-il ses mises à jour, et ce port-là répond-il ? Trouvez la faute et corrigez-la.

### Correction

**Deux chiffres à l'envers.** Le code veut dire « délai dépassé » : le poste a frappé, personne n'a ouvert. Relisons donc l'adresse, et frappons nous-mêmes à la bonne porte :

```powershell
PS C:\Users\Administrator> Get-ItemProperty "HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate" | Format-List WU*,Target*
WUServer           : http://192.168.20.10:8350
WUStatusServer     : http://192.168.20.10:8350
TargetGroup        : Postes
TargetGroupEnabled : 1
PS C:\Users\Administrator> Test-NetConnection 192.168.20.10 -Port 8530 -WarningAction SilentlyContinue | Format-List RemotePort,TcpTestSucceeded
RemotePort       : 8530
TcpTestSucceeded : True
```

Le serveur répond très bien sur le **8530**. Mais `WUServer` et `WUStatusServer` disent **8350**. Deux chiffres inversés, comme sur un numéro de téléphone. Corrigeons les deux valeurs, car Windows exige qu'elles soient identiques :

```powershell
PS C:\Users\Administrator> "WUServer","WUStatusServer" | ForEach-Object { Set-ItemProperty "HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate" $_ "http://192.168.20.10:8530" }
PS C:\Users\Administrator> $session = New-Object -ComObject Microsoft.Update.Session
PS C:\Users\Administrator> $trouve = $session.CreateUpdateSearcher().Search("IsInstalled=0 and Type='Software'")
PS C:\Users\Administrator> $trouve.Updates.Count
0
```

Plus d'erreur, et zéro mise à jour manquante.

Le mauvais réflexe serait d'effacer la stratégie pour que le poste retourne chez Microsoft. La recherche marcherait, et vous n'auriez plus aucune nouvelle de ce poste dans le tableau de WSUS. Un poste muet ne se plaint pas ; c'est bien le problème.

::: summary
- `ver` donne la révision de Windows, `Get-HotFix` les correctifs installés. Une mise à jour **cumulative** contient toutes les précédentes.
- **WSUS** distribue sur le port 8530 ce qu'un administrateur a **approuvé**, groupe par groupe : `Get-WsusUpdate`, `Approve-WsusUpdate`.
- Les clients trouvent le guichet dans le registre : `WUServer`, `WUStatusServer` et `UseWUServer`, sous `Policies`.
- Tant qu'on n'a pas **redémarré**, rien n'est corrigé.
- `shutdown /r /t … /d p:2:18 /c "…"` prévient et justifie, `shutdown /a` annule. L'événement **1074** garde la trace.
- `0x8024402C` : serveur introuvable. `0x80072EE2` : serveur muet, pensez au pare-feu.
- `AUOptions` à 4 installe à heure fixe. Les postes d'abord, les serveurs une à deux semaines après.
- Une machine absente de `Get-WsusComputer` est plus inquiétante qu'une machine en retard.
:::

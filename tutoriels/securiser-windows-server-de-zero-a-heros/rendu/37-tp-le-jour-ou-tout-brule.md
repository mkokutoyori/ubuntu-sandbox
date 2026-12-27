## TP : le jour où tout brûle

Le téléphone sonne avant votre café. C'est Marie : « Tous mes fichiers ont changé de nom. Et il y a une lettre. »

Vous savez ce que c'est. Un **rançongiciel** entre comme n'importe quel intrus, attend, détruit les copies qu'il trouve, chiffre les fichiers, puis réclame de l'argent. Le chiffrement n'est que le dernier acte, et le seul qui se voie.

::: warning
Rien de malveillant ici, et rien à télécharger. Nous **simulons les dégâts** dans le laboratoire : des fichiers d'essai écrasés et renommés avec les commandes de tous les jours. Une donnée écrasée est aussi perdue qu'une donnée chiffrée sans la clé, et l'exercice de restauration est le même. Ne jouez jamais cette scène sur une machine qui sert à quelqu'un.
:::

### La scène

Quelqu'un a laissé une session d'administrateur ouverte sur le serveur. C'est vous qui jouez le mauvais rôle, une dernière fois :

```powershell
PS C:\Users\Administrator> Get-ChildItem C:\Compta -File | ForEach-Object { Set-Content $_.FullName '#### illisible ####'; Rename-Item $_.FullName "$($_.Name).perdu" }
PS C:\Users\Administrator> Set-Content C:\Compta\LISEZ-MOI.txt 'Vos fichiers sont illisibles. Ceci est un exercice.'
PS C:\Users\Administrator> vssadmin delete shadows /all /quiet
vssadmin 1.1 - Volume Shadow Copy Service administrative command-line tool
(C) Copyright 2001-2013 Microsoft Corp.
PS C:\Users\Administrator> Remove-Item D:\WindowsImageBackup\* -Recurse -Force
```

Trois gestes, dans l'esprit de ces attaques : les fichiers, puis les clichés, puis les copies du disque `D:`. Rien de tout cela n'a demandé un outil spécial.

::: question
Pourquoi avoir commencé par les fichiers et fini par les copies ? N'est-ce pas l'inverse de ce qu'on vient de dire ?
:::

Si, et un vrai attaquant aurait fait l'inverse, la nuit, sans bruit. Le résultat est le même pour nous : au moment où quelqu'un s'en aperçoit, les trois gestes sont faits. C'est ce qu'il faut retenir. On ne sera pas prévenu pendant, on sera prévenu **après**.

### Le cahier des charges

Vous êtes le technicien. Le patron est derrière vous. Dans l'ordre :

1. **Constater**, sans rien toucher. Que reste-t-il sur le serveur ?
2. **Isoler** le serveur, sans l'éteindre.
3. **Contrôler le coffre.** Les copies sont-elles là, intactes ?
4. **Comprendre** : quand, avec quel compte, avec quels programmes ? Le serveur est suspect ; où lisez-vous ?
5. **Choisir** la copie à restaurer, et justifier la date.
6. **Restaurer** sans exposer le coffre ni les postes.
7. **Vérifier** les données, les droits, le partage. Refaire une copie tout de suite.
8. **Rouvrir**, puis dire au patron combien de travail est perdu.

### Indices

- le commutateur `SW-SERVEURS` coupe une prise avec `shutdown` ; le serveur est sur `Fa0/2`, la montée vers le routeur sur `Fa0/1` ;
- les empreintes du chapitre 35 se vérifient avec `sha256sum -c` ;
- `/var/log/distants/192.168.20.10.log` ne dépend pas du serveur touché ;
- 4688 dit quel programme a démarré, 4663 quel fichier a été ouvert ;
- la marche à suivre est celle de la fin du chapitre 36. Elle est sur votre feuille, n'est-ce pas ?

### Correction

#### 1. Constater

```powershell
PS C:\Users\Administrator> Get-ChildItem C:\Compta | Format-Table Name,Length,LastWriteTime
Name              Length LastWriteTime
----              ------ -------------
Archives                 1/13/2027 10:11:58 AM
clients.csv.perdu 20     1/14/2027 10:12:01 AM
LISEZ-MOI.txt     52     1/14/2027 10:12:01 AM
PS C:\Users\Administrator> Get-Content C:\Compta\LISEZ-MOI.txt,C:\Compta\clients.csv.perdu
Vos fichiers sont illisibles. Ceci est un exercice.
#### illisible ####
PS C:\Users\Administrator> wbadmin get versions -backupTarget:D:
wbadmin 1.0 - Backup command-line tool
(C) Copyright Microsoft Corporation. All rights reserved.

ERROR - No backup was found.
PS C:\Users\Administrator> vssadmin list shadows
vssadmin 1.1 - Volume Shadow Copy Service administrative command-line tool
(C) Copyright 2001-2013 Microsoft Corp.

No items found that satisfy the query.
```

Fichiers illisibles, plus de copie sur `D:`, plus de cliché. Si le cabinet s'était arrêté à la sauvegarde sur le second disque, l'histoire finirait ici.

On photographie l'écran, on note l'heure, et on ne touche à rien d'autre. Pas de redémarrage, pas de nettoyage, et surtout pas de réponse à la lettre.

::: question
Et si on payait ?
:::

Payer ne garantit rien : ni la clé, ni qu'elle marche, ni que les données volées ne seront pas vendues, ni qu'ils ne reviendront pas. L'ANSSI et la police déconseillent de payer. Et nous n'en avons pas besoin.

#### 2. Isoler

On ne l'éteint pas : la mémoire contient des traces. On débranche le réseau, par le commutateur :

```ios
SW-SERVEURS>enable
SW-SERVEURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-SERVEURS(config)#interface FastEthernet0/2
SW-SERVEURS(config-if)#description SRV-ARPEGE isole
SW-SERVEURS(config-if)#shutdown
*Jan 14 10:14:01.808: %LINK-5-CHANGED: Interface FastEthernet0/2, changed state to administratively down
*Jan 14 10:14:01.808: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/2, changed state to down
SW-SERVEURS(config-if)#end
*Jan 14 10:14:01.808: %SYS-5-CONFIG_I: Configured from console by console
SW-SERVEURS#show interfaces FastEthernet0/2 status
Port      Name               Status       Vlan       Duplex  Speed Type
Fa0/2     SRV-ARPEGE isole   disabled     1            auto   auto 10/100BaseTX
```

```powershell
PS C:\Users\User> Test-NetConnection 192.168.20.10 -Port 445 -WarningAction SilentlyContinue | Format-List TcpTestSucceeded
TcpTestSucceeded : False
PS C:\Users\User> ping -n 1 192.168.20.20
Pinging 192.168.20.20 with 32 bytes of data:
Reply from 192.168.20.20: bytes=32 time<1ms TTL=63

Ping statistics for 192.168.20.20:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

Le serveur n'atteint plus personne, personne ne l'atteint. Le coffre, lui, répond toujours. Le pire est contenu, on peut respirer et réfléchir.

#### 3. Le coffre

La question dont tout dépend :

```console
root@srv-sauvegarde:/srv/copies/2027-01-14# for jour in /srv/copies/*; do cd $jour; echo $jour $(sha256sum -c empreintes.txt | grep -c ': OK$') fichiers intacts; done
/srv/copies/2027-01-13 3 fichiers intacts
/srv/copies/2027-01-14 5 fichiers intacts
```

Intact. L'attaquant était administrateur du serveur, il a effacé tout ce qu'il pouvait voir, et il n'a **rien pu faire** ici. Il n'avait ni compte, ni partage, ni clé. C'est la décision de « tirer » plutôt que « pousser », prise au chapitre 35, qui vient de sauver le cabinet.

#### 4. Comprendre

On n'interroge pas le serveur : on lit la copie de ses journaux, partie avant la coupure.

```console
root@srv-sauvegarde:/srv/copies/2027-01-14# grep ' 4688 ' /var/log/distants/192.168.20.10.log | grep 'vssadmin.exe' | grep delete | tail -n 1 | grep -oE '^[^ ]+|Account Name: [^ ]+|Process Command Line: .* Token' | sed 's/<109>1 //; s/ Token//'
2027-01-14T10:12:01+00:00
Account Name: Administrator
Account Name: -
Process Command Line: "C:\Windows\System32\vssadmin.exe" delete shadows /all /quiet
```

```console
root@srv-sauvegarde:/srv/copies/2027-01-14# grep ' 4663 ' /var/log/distants/192.168.20.10.log | grep 'Compta.*clients.csv' | grep WriteData | tail -n 1 | cut -d ' ' -f 1-4
2027-01-14T10:12:01+00:00 SRV-ARPEGE 5650 4663
```

Une heure, un compte, une ligne de commande. Il ne s'agit pas d'accuser une personne, vous connaissez la règle depuis le chapitre 26 : le journal nomme un **compte**. La session restée ouverte, voilà la vraie cause.

Reste à savoir si l'intrus a laissé de quoi revenir. Sur la console du serveur, toujours débranché :

```powershell
PS C:\Users\Administrator> pwsh -File C:\Administration\controle.ps1
Controle du 01/14/2027 10:14:01
Dernier correctif     : KB5073457
Protection active     : True
Age des signatures    : 1 jour(s)
Exclusions            :
Services modifies     :
Ports modifies        :
Regles modifiees      :
Demarrage auto        :
Audit modifie         :
Echecs de connexion   : 0 en 24 h
Journal efface        : 0 fois
Dernier envoi         : il y a 1 minute(s)
PS C:\Users\Administrator> Get-LocalGroupMember Administrators | Format-Table Name
Name
----
SRV-ARPEGE\Administrator
SRV-ARPEGE\adm-tech
ARPEGE\Domain Admins
PS C:\Users\Administrator> Get-ScheduledTask | Where-Object TaskPath -eq \ | Format-Table TaskName,State
TaskName           State
--------           -----
Arpege-Definitions Ready
Arpege-Controle    Ready
Arpege-Journaux    Ready
Arpege-Coffre      Ready
Arpege-Sauvegarde  Ready
```

Pas de service ajouté, pas de règle ouverte, pas de démarrage automatique, pas d'administrateur inconnu, pas de tâche étrangère. Au moindre doute, dans la vraie vie, on ne nettoie pas : on réinstalle Windows, puis on restaure les données. Un système dont on n'est pas sûr ne se répare pas, il se remplace. Et l'on change les mots de passe de tous les comptes qui ont ouvert une session sur la machine.

::: info
Notez ce que vous trouvez au fur et à mesure, avec l'heure : ce que vous avez vu, ce que vous avez fait. Dans deux heures, vous ne saurez plus dans quel ordre. Et l'assurance, la police et le patron vous poseront tous la même question.
:::

#### 5. Choisir la date

La dernière copie du coffre est de la nuit, les dégâts sont du matin : elle est saine. Mais méfiez-vous : souvent, l'intrus était là depuis trois semaines. Ses fichiers à lui sont alors aussi dans les copies. On restaure donc les **données** de la dernière nuit, et le **système** d'une date antérieure à son arrivée. C'est pour cela qu'on garde plusieurs copies, et des journaux qui disent quand il est entré.

#### 6. Restaurer sur un îlot

Il faut que le serveur parle au coffre, mais ni aux postes, ni à Internet. On coupe la montée vers le routeur et on rallume la prise du serveur : les deux machines se retrouvent sur une île. Le contrôleur de domaine, sur `Fa0/4`, y reste avec elles : sans lui, le serveur ne saurait plus mettre un nom sur les comptes `ARPEGE\…`. Si vous aviez un doute sur lui aussi, il faudrait couper sa prise.

```ios
SW-SERVEURS#enable
SW-SERVEURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-SERVEURS(config)#interface FastEthernet0/1
SW-SERVEURS(config-if)#shutdown
*Jan 14 10:14:01.908: %LINK-5-CHANGED: Interface FastEthernet0/1, changed state to administratively down
*Jan 14 10:14:01.908: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/1, changed state to down
SW-SERVEURS(config-if)#interface FastEthernet0/2
SW-SERVEURS(config-if)#no shutdown
*Jan 14 10:14:01.908: %LINK-3-UPDOWN: Interface FastEthernet0/2, changed state to up
*Jan 14 10:14:01.908: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/2, changed state to up
SW-SERVEURS(config-if)#end
*Jan 14 10:14:01.908: %SYS-5-CONFIG_I: Configured from console by console
SW-SERVEURS#show interfaces status | exclude notconnect
Port      Name               Status       Vlan       Duplex  Speed Type
Fa0/1                        disabled     1            auto   auto 10/100BaseTX
Fa0/2     SRV-ARPEGE isole   connected    1          a-full  a-100 10/100BaseTX
Fa0/3                        connected    1          a-full  a-100 10/100BaseTX
Fa0/4                        connected    1          a-full  a-100 10/100BaseTX
```

Puis la manœuvre du chapitre 36, à la lettre, avec son compte jetable :

```console
root@srv-sauvegarde:/srv/copies/2027-01-14# useradd -m -s /bin/bash retour
root@srv-sauvegarde:/srv/copies/2027-01-14# echo 'retour:Le-temps-dun-aller-retour-9' | chpasswd
root@srv-sauvegarde:/srv/copies/2027-01-14# cp -r "$(ls -d /srv/copies/* | tail -n 1)/SRV-ARPEGE" /home/retour/
root@srv-sauvegarde:/srv/copies/2027-01-14# chown -R retour: /home/retour/SRV-ARPEGE
root@srv-sauvegarde:/srv/copies/2027-01-14# ls -l /home/retour
total 4
dr-xr-xr-x 5 retour retour 4096 Jan 14 10:14 SRV-ARPEGE
```

```powershell
PS C:\Users\Administrator> scp -r retour@192.168.20.20:SRV-ARPEGE D:\WindowsImageBackup\
2f5e9d8a-c07c-4dc4-a903-da28a7644266.vhdx    100%   44KB  43.6KB/s   00:00
SystemState.xml                              100%   73KB  72.7KB/s   00:00
cbc055c7-5c5e-4992-a735-567c92995040.vhdx    100%   44KB  43.7KB/s   00:00
SystemState.xml                              100%   73KB  73.2KB/s   00:00
GlobalCatalog                                100%  697     0.7KB/s   00:00
PS C:\Users\Administrator> wbadmin get versions -backupTarget:D:
wbadmin 1.0 - Backup command-line tool
(C) Copyright Microsoft Corporation. All rights reserved.

Backup time: 1/13/2027 10:11 AM
Backup target: Fixed Disk labeled D:
Version identifier: 01/13/2027-10:11
Can recover: Volume(s), File(s), Application(s), System State
Snapshot ID: {3379a86f-c186-47bc-ae64-1a39f1e25401}

Backup time: 1/14/2027 1:00 AM
Backup target: Fixed Disk labeled D:
Version identifier: 01/14/2027-01:00
Can recover: Volume(s), File(s), Application(s), System State
Snapshot ID: {fde28c00-5a20-4a69-8f05-b349978ec7f7}
```

```powershell
PS C:\Users\Administrator> $version = (wbadmin get versions | Select-String 'Version identifier: (.*)' | Select-Object -Last 1).Matches.Groups[1].Value
PS C:\Users\Administrator> Remove-Item C:\Compta\* -Recurse -Force
PS C:\Users\Administrator> wbadmin start recovery "-version:$version" -items:C:\Compta -itemType:File -recursive -overwrite:Overwrite -quiet | Select-String 'Total'
Total bytes recovered: 105 Bytes
Total files recovered: 2
Total files failed: 0
```

#### 7. Vérifier

```powershell
PS C:\Users\Administrator> Get-ChildItem C:\Compta | Format-Table Name,Length
Name        Length
----        ------
Archives
clients.csv 94
PS C:\Users\Administrator> Get-Content C:\Compta\clients.csv
id;client;solde
1;Boulangerie Dupain;1250.40
2;Garage Moteur;8790.00
3;Cabinet Lumiere;430.15
PS C:\Users\Administrator> Compare-Object (Get-Content C:\Administration\droits-avant.txt) (icacls C:\Compta)
PS C:\Users\Administrator> Get-SmbShare Compta,Sauvegardes$ | Format-Table Name,Path
Name         Path
----         ----
Compta       C:\Compta
Sauvegardes$ D:\WindowsImageBackup
```

Les clients sont là, les droits sont ceux d'avant (la comparaison est muette), les partages pointent au bon endroit. Aucun `.perdu`, aucune lettre.

::: question
Et si la restauration avait échoué, là, maintenant ?
:::

Nous aurions recommencé avec la nuit d'avant. L'exemplaire resté dans le coffre n'a pas bougé : nous n'avons travaillé que sur une copie de la copie. Tant qu'on ne touche pas à l'original, on a droit à l'erreur.

Avant toute autre chose, on se refait un filet, et l'on supprime le compte jetable :

```powershell
PS C:\Users\Administrator> wbadmin start backup -backupTarget:D: "-include:C:\Compta,C:\Administration" -systemState -quiet | Select-String successfully
The backup operation successfully completed.
The backup of the system state successfully completed [1/14/2027 10:14 AM].
The backup of volume (C:) completed successfully.
Log of files successfully backed up:
PS C:\Users\Administrator> vssadmin create shadow /for=C:
vssadmin 1.1 - Volume Shadow Copy Service administrative command-line tool
(C) Copyright 2001-2013 Microsoft Corp.

Successfully created shadow copy for 'C:\'
    Shadow Copy ID: {ae025aed-6f87-43d7-99fe-38d4207a05cf}
    Shadow Copy Volume Name: \\?\GLOBALROOT\Device\HarddiskVolumeShadowCopy5
```

```console
root@srv-sauvegarde:/srv/copies/2027-01-14# userdel -r retour
userdel: retour mail spool (/var/mail/retour) not found
root@srv-sauvegarde:/srv/copies/2027-01-14# id retour
id: ‘retour’: no such user
root@srv-sauvegarde:/srv/copies/2027-01-14# copier-arpege | tail -n 1
getting file \SRV-ARPEGE\Catalog\GlobalCatalog of size 1045 as SRV-ARPEGE/Catalog/GlobalCatalog (10450000.0 KiloBytes/sec) (average 176444.3 KiloBytes/sec)
root@srv-sauvegarde:/srv/copies/2027-01-14# du -sh /srv/copies/*
144K	/srv/copies/2027-01-13
396K	/srv/copies/2027-01-14
```

#### 8. Rouvrir

```ios
SW-SERVEURS#enable
SW-SERVEURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-SERVEURS(config)#interface FastEthernet0/1
SW-SERVEURS(config-if)#no shutdown
*Jan 14 10:14:02.155: %LINK-3-UPDOWN: Interface FastEthernet0/1, changed state to up
*Jan 14 10:14:02.155: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/1, changed state to up
SW-SERVEURS(config-if)#interface FastEthernet0/2
SW-SERVEURS(config-if)#no description
SW-SERVEURS(config-if)#end
*Jan 14 10:14:02.155: %SYS-5-CONFIG_I: Configured from console by console
SW-SERVEURS#show interfaces status | exclude notconnect
Port      Name               Status       Vlan       Duplex  Speed Type
Fa0/1                        connected    1          a-full  a-100 10/100BaseTX
Fa0/2                        connected    1          a-full  a-100 10/100BaseTX
Fa0/3                        connected    1          a-full  a-100 10/100BaseTX
Fa0/4                        connected    1          a-full  a-100 10/100BaseTX
```

```powershell
PS C:\Users\User> Test-NetConnection 192.168.20.10 -Port 445 -WarningAction SilentlyContinue | Format-List TcpTestSucceeded
TcpTestSucceeded : True
```

Et la question rituelle, depuis Internet :

```console
user@pc-pirate:~$ nmap -Pn 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2027-01-14 10:15 UTC
Nmap scan report for 192.168.20.10
Host is up.
All 1000 scanned ports on 192.168.20.10 are in ignored states.
Not shown: 1000 filtered tcp ports (no-response)

Nmap done: 1 IP address (1 host up) scanned in 201.00 seconds
user@pc-pirate:~$ nmap -Pn 192.168.20.20
Starting Nmap 7.94 ( https://nmap.org ) at 2027-01-14 10:15 UTC
Nmap scan report for 192.168.20.20
Host is up.
All 1000 scanned ports on 192.168.20.20 are in ignored states.
Not shown: 1000 filtered tcp ports (no-response)

Nmap done: 1 IP address (1 host up) scanned in 201.00 seconds
```

Le rapport au patron tient en quatre lignes :

> Ce matin, les fichiers de la comptabilité ont été détruits depuis une session d'administrateur restée ouverte. Le serveur a été isolé aussitôt. Les données ont été restaurées depuis la copie de la nuit : le travail de ce matin est à refaire, rien d'autre n'est perdu. Aucune rançon n'a été payée. À partir d'aujourd'hui, les sessions d'administrateur se ferment toutes seules.

Si des données personnelles ont pu être lues ou emportées, il reste un devoir : prévenir la CNIL dans les soixante-douze heures, et porter plainte. Un cabinet comptable y est presque toujours obligé. Mieux vaut avoir écrit le numéro sur la feuille.

### Le lendemain

Une fois tout le monde au travail, on se remet à table, sans chercher de coupable, avec trois questions.

**Qu'est-ce qui a marché ?** Le coffre, les journaux partis à temps, la feuille en papier. On garde.

**Qu'est-ce qui a permis l'attaque ?** Une session ouverte sur le serveur. On ne travaille pas sur un serveur, on l'administre depuis son poste, puis on ferme. Un écran qui se verrouille tout seul après cinq minutes coûte un réglage.

**Qu'est-ce qui nous a ralentis ?** Le mot de passe introuvable, le commutateur dont personne ne connaissait la prise. Une étiquette, une ligne de plus sur la feuille, et la prochaine fois ira plus vite.

### Et maintenant ?

Rappelez-vous le premier chapitre. Un administrateur dont le mot de passe était `Arpege2020`, un pirate qui voyait cinq portes béantes, un compte oublié qui commandait tout. Et personne n'y touchait, puisqu'il marchait.

Vous savez aujourd'hui :

- faire l'état des lieux d'une machine que vous n'avez pas installée ;
- donner à chacun son compte, et à chaque compte le strict nécessaire ;
- fermer ce qui ne sert pas, et surveiller ce qui reste ouvert ;
- tenir à jour, au même endroit, des machines et des gens ;
- lire ce qui s'est passé, dans un journal que l'intrus ne peut pas effacer ;
- et tout perdre un matin sans que ce soit grave.

Le dernier point est celui qui permet de dormir. La sécurité n'est pas l'art de ne jamais tomber. C'est celui de tomber de moins haut, de l'entendre, et de se relever avant le déjeuner.

Marie vous a apporté un café. Avec trois sucres, cette fois : elle a changé de mot de passe.

::: summary
- Constater, **isoler sans éteindre**, contrôler le coffre, comprendre, restaurer, vérifier, rouvrir : dans cet ordre.
- Un rançongiciel détruit d'abord les copies qu'il peut atteindre. Celle qui sauve est celle qu'il **ne peut pas** atteindre.
- On enquête sur les journaux distants, jamais sur ceux de la machine touchée.
- On restaure les données récentes et un système **antérieur à l'intrusion** ; au moindre doute, on réinstalle.
- On restaure sur un îlot : le serveur et le coffre, loin des postes et d'Internet.
- On ne paie pas. On prévient, on porte plainte, on écrit ce qui s'est passé.
- La sécurité ne promet pas qu'il n'arrivera rien. Elle promet qu'on s'en relèvera.
:::

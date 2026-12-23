## TP : un seul terminal pour tout voir

Vous annoncez fièrement au patron que les journaux de la Brûlerie arrivent maintenant sur `SRV-LOGS`. Il hoche la tête, reprend une gorgée de café, et sort une feuille pliée en quatre :

> « Très bien. Alors trois choses. La comptable me dit que son logiciel plante, et personne n'est au courant : je veux que ça remonte aussi. On m'a dit que tes alertes Windows arrivent parfois en double : ça fait désordre. Et surtout, l'histoire de l'autre week-end, là, avec les quatre écrans : je veux que tu me la refasses, mais depuis **un seul** cette fois. »

C'est le TP de la deuxième partie. Comme au chapitre 7, vous avez d'abord le cahier des charges, puis des pistes, puis la correction. Cherchez avant de lire la suite : vous avez déjà rencontré presque tout ce qu'il faut.

### Le cahier des charges

1. **Un script qui se souvient.** Sur `SRV-FICHIERS`, `Transfert-Echecs.ps1` doit envoyer chaque échec de connexion **une fois et une seule**, même si `SRV-LOGS` est en panne au moment du passage de la tâche.
2. **`PC-COMPTA` entre dans la danse.** Les avertissements, les erreurs et les événements critiques de son journal `Application` doivent arriver sur `SRV-LOGS`, avec la bonne gravité. Les événements d'information restent chez eux.
3. **L'enquête depuis un seul terminal.** Rejouez la visite du week-end, puis retrouvez-la tout entière depuis `SRV-LOGS`, dans l'ordre, avec une seule commande.
4. **La preuve que tout le monde parle.** Montrez que les huit machines de la Brûlerie ont laissé des messages sur `SRV-LOGS`.

*Pistes : chaque événement Windows a un numéro, son `RecordId`, qui ne fait que grandir, et un fichier texte suffit pour retenir un nombre. `Send-SyslogMessage` a un paramètre `-Transport`. En PowerShell, `try { … } catch { … }` permet de réagir à une erreur. Un dossier se partage avec `New-SmbShare`. Et `sort` met des lignes dans l'ordre.*

### Correction

#### 1. Un script qui se souvient

Notre script du chapitre 11 envoie « les cinq dernières minutes ». Le remède est de changer la question : non plus « que s'est-il passé depuis cinq minutes ? », mais « que s'est-il passé **depuis le dernier événement que j'ai envoyé** ? ». Il lui faut donc une mémoire : un petit fichier qui contient un nombre, le `RecordId` du dernier événement parti.

Reste la panne du collecteur. En UDP, le script n'a aucun moyen de savoir que personne n'écoute : il croirait l'événement envoyé, et le retiendrait à tort. En **TCP**, au contraire, il faut d'abord établir une connexion ; si `SRV-LOGS` ne répond pas, la commande échoue. Voici le nouveau script :

```powershell
PS C:\Users\Administrator> Set-Content C:\Scripts\Transfert-Echecs.ps1 -Value @'
>> $memoire = 'C:\Scripts\dernier-echec.txt'
>> $dernier = 0
>> if (Test-Path $memoire) { $dernier = [int](Get-Content $memoire) }
>> $echecs = Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4625} -ErrorAction SilentlyContinue |
>>     Where-Object RecordId -gt $dernier | Sort-Object RecordId
>> foreach ($e in $echecs) {
>>     $compte = $e.Properties[5].Value
>>     $processus = Split-Path -Leaf $e.Properties[18].Value
>>     $texte = "Echec de connexion pour $compte via $processus (evenement $($e.RecordId))"
>>     try {
>>         Send-SyslogMessage -Server 192.168.50.10 -Transport TCP -Port 514 -Facility authpriv -Severity Warning -Timestamp $e.TimeCreated -MessageID $e.Id -Message $texte
>>     } catch {
>>         break
>>     }
>>     Set-Content $memoire -Value $e.RecordId
>> }
>> '@
PS C:\Users\Administrator> Test-Path C:\Scripts\Transfert-Echecs.ps1
True
```

Il est un peu plus long que le premier, mais chaque ligne a son rôle :

- `$memoire` est le chemin du fichier. S'il existe (`Test-Path`), son contenu devient un nombre entier (`[int]`) ; sinon, `$dernier` reste à 0 et tout sera envoyé ;
- `Where-Object RecordId -gt $dernier` ne garde que les événements dont le numéro est plus grand que (`-gt`, *greater than*) le dernier envoyé ;
- `Sort-Object RecordId` les remet du plus ancien au plus récent. `Get-WinEvent` fait l'inverse, et il est important d'avancer dans l'ordre : le fichier ne retient qu'un seul nombre ;
- `try` essaie l'envoi. S'il échoue, PowerShell saute dans le bloc `catch`, et `break` arrête la boucle : inutile d'essayer les suivants ;
- `Set-Content` n'est donc atteint **que si l'envoi a réussi**. C'est là que se cache toute la solidité du script.

::: remember
Un programme qui transmet des messages ne doit retenir « c'est envoyé » qu'**après** l'envoi, jamais avant. Dans le pire des cas, il enverra un message deux fois ; dans l'autre sens, il en perdrait un.
:::

Les échecs déjà envoyés au chapitre 11 ne doivent pas repartir. Nous donnons donc tout de suite au script le numéro du dernier échec connu :

```powershell
PS C:\Users\Administrator> Set-Content C:\Scripts\dernier-echec.txt -Value (Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4625} -MaxEvents 1).RecordId
PS C:\Users\Administrator> Get-Content C:\Scripts\dernier-echec.txt
1038
```

À l'épreuve, maintenant ! Coupons la réception sur `SRV-LOGS` :

```console
root@srv-logs:~# systemctl stop rsyslog
root@srv-logs:~# ss -tln
State    Recv-Q   Send-Q     Local Address:Port     Peer Address:Port  Process
LISTEN   0        128              0.0.0.0:22            0.0.0.0:*
LISTEN   0        4096       127.0.0.53%lo:53            0.0.0.0:*
LISTEN   0        128                 [::]:22               [::]:*
```

Le port 514 a disparu de la liste : plus personne n'écoute. Et, comme par hasard, c'est le moment que choisit un intrus :

```console
root@pc-admin:~# sshpass -p panne ssh -o StrictHostKeyChecking=no Administrator@srv-fichiers hostname
Permission denied, please try again.
```

La tâche planifiée passe toutes les cinq minutes. Attendons son prochain passage, puis regardons où en est le script :

```powershell
PS C:\Users\Administrator> Get-ScheduledTask -TaskName Transfert-Echecs | Get-ScheduledTaskInfo
TaskName           : Transfert-Echecs
TaskPath           : \
LastRunTime        : 12/23/2026 7:45:15 PM
LastTaskResult     : 0
NextRunTime        : 12/23/2026 7:50:15 PM
NumberOfMissedRuns : 0
PS C:\Users\Administrator> (Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4625} -MaxEvents 1).RecordId
1047
PS C:\Users\Administrator> Get-Content C:\Scripts\dernier-echec.txt
1038
```

La tâche a tourné (`LastRunTime`), le journal contient un nouvel échec, le numéro **1047**, et pourtant la mémoire en est toujours à **1038**. C'est exactement ce que nous voulions : l'envoi a échoué, le script n'a rien retenu, et il réessaiera. Rallumons le collecteur :

```console
root@srv-logs:~# systemctl start rsyslog
root@srv-logs:~# systemctl is-active rsyslog
active
```

Encore un passage de la tâche…

```console
root@srv-logs:~# grep Transfert /var/log/auth.log | tail -n 1
Dec 23 19:40:45 SRV-FICHIERS.mirabelle.lan Transfert-Echecs.ps1[5160] Echec de connexion pour Administrator via sshd.exe (evenement 1047)
```

L'événement 1047 est arrivé, **avec l'heure de l'échec**, et non celle de son arrivée : merci `-Timestamp`. Laissons passer deux tours de plus et comptons combien de fois chaque numéro figure dans `auth.log`. L'option `-o` de `grep` n'affiche que le morceau de ligne qui correspond, et `uniq -c` compte les lignes identiques :

```console
root@srv-logs:~# grep -o 'evenement [0-9]*' /var/log/auth.log | sort | uniq -c
      2 evenement 1025
      1 evenement 1029
      1 evenement 1038
      1 evenement 1047
```

Le seul doublon est celui du chapitre 11, écrit par l'ancien script. Depuis, chaque échec est là une fois et une seule.

::: question
Et si le collecteur tombe en panne juste **après** avoir accepté la connexion ?
:::

Bonne remarque ! Le message peut alors se perdre : TCP nous dit que l'autre machine est là, pas que rsyslog a rangé le message sur son disque. Le risque est faible, mais il existe. Nous verrons dans la partie 4 un protocole conçu pour fermer cette porte.

#### 2. PC-COMPTA entre dans la danse

`PC-COMPTA` n'a pas le module Posh-SYSLOG. Le plus simple est de le lui prêter depuis `SRV-FICHIERS`, qui l'a déjà dans `C:\Logiciels`. C'est un serveur de fichiers, après tout ! Partageons ce dossier, en lecture seule, pour tout le monde :

```powershell
PS C:\Users\Administrator> New-SmbShare -Name Logiciels -Path C:\Logiciels -ReadAccess Everyone
Name      ScopeName Path         Description
----      --------- ----         -----------
Logiciels *         C:\Logiciels
```

Passons sur `PC-COMPTA`. Vous y êtes connecté avec le compte `User`, qui n'a le droit ni d'installer un module pour tous, ni de créer une tâche pour `SYSTEM` : c'était tout l'objet du refus du chapitre 5. Il nous faut une fenêtre PowerShell **administrateur**. Le verbe `RunAs` demande à Windows de l'ouvrir, et Windows vous demande alors un compte qui en a le droit (`Administrator`, mot de passe `admin`) :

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
PS C:\Windows\System32> $env:USERNAME
Administrator
```

Cette question s'appelle le **contrôle de compte d'utilisateur**, ou UAC. Remarquez l'invite : la nouvelle fenêtre s'ouvre dans `C:\Windows\System32`, et `$env:USERNAME` confirme que nous avons changé d'identité. Copions le module :

```powershell
PS C:\Windows\System32> net use Z: \\srv-fichiers\Logiciels /user:Administrator admin
The command completed successfully.
PS C:\Windows\System32> Copy-Item Z:\Posh-SYSLOG 'C:\Program Files\PowerShell\Modules' -Recurse
PS C:\Windows\System32> net use Z: /delete
Z: was deleted successfully.
PS C:\Windows\System32> Get-Command Send-SyslogMessage
CommandType     Name                                               Version    Source
-----------     ----                                               -------    ------
Function        Send-SyslogMessage                                 4.1.5      Posh-SYSLOG
```

`net use` a branché le partage `\\srv-fichiers\Logiciels` sur la lettre `Z:`, comme s'il s'agissait d'un disque de plus ; une fois la copie faite, nous l'avons débranché. `Get-Command` retrouve `Send-SyslogMessage` : le module est bien rangé.

Donnons aussi à la carte réseau son suffixe DNS, pour que le poste signe ses messages de son nom et non de son adresse (chapitre 11) :

```powershell
PS C:\Windows\System32> Set-DnsClient -InterfaceAlias 'Ethernet 0' -ConnectionSpecificSuffix mirabelle.lan
PS C:\Windows\System32> Get-DnsClient -InterfaceAlias 'Ethernet 0' | Format-List InterfaceAlias,ConnectionSpecificSuffix
InterfaceAlias           : Ethernet 0
ConnectionSpecificSuffix : mirabelle.lan
```

Et voici son script. Il ressemble comme un frère au précédent :

```powershell
PS C:\Windows\System32> New-Item -ItemType Directory C:\Scripts | Out-Null
PS C:\Windows\System32> Set-Content C:\Scripts\Transfert-Alertes.ps1 -Value @'
>> $memoire = 'C:\Scripts\derniere-alerte.txt'
>> $gravites = @{ 1 = 'Critical'; 2 = 'Error'; 3 = 'Warning' }
>> $derniere = 0
>> if (Test-Path $memoire) { $derniere = [int](Get-Content $memoire) }
>> $alertes = Get-WinEvent -FilterHashtable @{LogName='Application'; Level=1,2,3} -ErrorAction SilentlyContinue |
>>     Where-Object RecordId -gt $derniere | Sort-Object RecordId
>> foreach ($e in $alertes) {
>>     try {
>>         Send-SyslogMessage -Server 192.168.50.10 -Transport TCP -Port 514 -Facility local1 -Severity $gravites[[int]$e.Level] -Timestamp $e.TimeCreated -ApplicationName $e.ProviderName -MessageID $e.Id -Message $e.Message
>>     } catch {
>>         break
>>     }
>>     Set-Content $memoire -Value $e.RecordId
>> }
>> '@
PS C:\Windows\System32> Test-Path C:\Scripts\Transfert-Alertes.ps1
True
```

Trois choses changent :

- le filtre `Level=1,2,3` demande au journal `Application` les événements critiques (1), les erreurs (2) et les avertissements (3). Les événements d'information, de niveau 4, ne sont même pas lus ;
- la table `$gravites` traduit le niveau de Windows en gravité syslog. Les deux échelles ne se correspondent pas : une erreur vaut 2 chez Windows, mais 3 en syslog ;
- `-ApplicationName $e.ProviderName` met la **source** de l'événement dans le champ APP-NAME. On saura quel logiciel se plaint, et pas seulement quel script l'a transmis. Quant à la catégorie, `local1`, elle est à nous : syslog réserve `local0` à `local7` aux usages maison.

Il ne manque que la tâche planifiée, sur le modèle du chapitre 11 :

```powershell
PS C:\Windows\System32> $action = New-ScheduledTaskAction -Execute 'pwsh.exe' -Argument '-NoProfile -File C:\Scripts\Transfert-Alertes.ps1'
PS C:\Windows\System32> $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)
PS C:\Windows\System32> Register-ScheduledTask -TaskName 'Transfert-Alertes' -Action $action -Trigger $trigger -User 'SYSTEM'
TaskPath TaskName          State
-------- --------          -----
\        Transfert-Alertes Ready
```

Pour vérifier, faisons tomber le logiciel de comptabilité en panne, puis remettons-le en route, avec la commande `eventcreate` du chapitre 5 :

```powershell
PS C:\Windows\System32> eventcreate /T ERROR /ID 200 /L APPLICATION /SO Compta /D "Export des factures interrompu"
SUCCESS: An event of type 'ERROR' was created in the 'APPLICATION' log with 'Compta' as the source.
PS C:\Windows\System32> eventcreate /T INFORMATION /ID 201 /L APPLICATION /SO Compta /D "Export des factures repris"
SUCCESS: An event of type 'INFORMATION' was created in the 'APPLICATION' log with 'Compta' as the source.
```

Le travail d'administrateur est fini ; `exit` ferme cette fenêtre et nous rend celle de `User` :

```powershell
PS C:\Windows\System32> exit
PS C:\Users\User> $env:USERNAME
User
```

::: warning
Ne restez pas administrateur plus longtemps que nécessaire. C'est une bonne habitude sur Windows comme sur Linux : une fausse manœuvre dans une fenêtre ordinaire se rattrape presque toujours, dans une fenêtre administrateur, c'est moins sûr.
:::

Une minute plus tard, sur `SRV-LOGS` :

```console
root@srv-logs:~# grep PC-COMPTA /var/log/syslog
Dec 23 20:01:25 PC-COMPTA.mirabelle.lan Compta[5148] Export des factures interrompu
```

Une seule ligne : l'erreur est arrivée, signée `Compta`, et la reprise, simple information, est restée sur le poste. Elle est dans `/var/log/syslog`, puisque la catégorie `local1` n'a pas de règle à elle.

#### 3. L'enquête depuis un seul terminal

Rejouons la visite du week-end, avec les mêmes commandes qu'au chapitre 7, depuis `PC-ADMIN` :

```console
root@pc-admin:~# for compte in root test stagiaire; do sshpass -p 123456 ssh -o StrictHostKeyChecking=no $compte@srv-web true; done
Permission denied, please try again.
Permission denied, please try again.
Permission denied, please try again.
root@pc-admin:~# sshpass -p 123456 ssh -o StrictHostKeyChecking=no Administrator@srv-fichiers true
Permission denied, please try again.
root@pc-admin:~# ip link set eth0 down; sleep 8; ip link set eth0 up
```

Les machines Linux et les équipements Cisco envoient leurs messages à l'instant même. Windows, lui, attend le passage de sa tâche : patientons cinq minutes. Puis, sur `SRV-LOGS`, et nulle part ailleurs :

```console
root@srv-logs:~# grep -h 'Failed password\|Transfert-Echecs\|UPDOWN' /var/log/auth.log /var/log/cisco.log | sort | tail -n 8
Dec 23 20:02:55 SRV-FICHIERS.mirabelle.lan Transfert-Echecs.ps1[5172] Echec de connexion pour Administrator via sshd.exe (evenement 1091)
Dec 23 20:02:55 SW-BUREAU %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/2, changed state to down
Dec 23 20:02:55 SW-BUREAU %LINK-3-UPDOWN: Interface FastEthernet0/2, changed state to down
Dec 23 20:02:55 srv-web sshd[101]: Failed password for root from 192.168.10.20 port 51944 ssh2
Dec 23 20:02:55 srv-web sshd[102]: Failed password for invalid user test from 192.168.10.20 port 51950 ssh2
Dec 23 20:02:55 srv-web sshd[103]: Failed password for invalid user stagiaire from 192.168.10.20 port 51960 ssh2
Dec 23 20:03:03 SW-BUREAU %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/2, changed state to up
Dec 23 20:03:03 SW-BUREAU %LINK-3-UPDOWN: Interface FastEthernet0/2, changed state to up
```

Prenez le temps de savourer. Une commande, huit lignes, et toute l'histoire est là : le serveur Linux, le serveur Windows et le commutateur Cisco racontent la même visite, côte à côte. Décortiquons la commande :

- `'A\|B\|C'` cherche l'un **ou** l'autre des trois textes : les échecs de SSH, ceux que transmet notre script Windows, et les changements d'état des liens Cisco ;
- `-h` retire le nom du fichier que `grep` écrit devant chaque ligne quand on lui en donne plusieurs. Sans cela, les lignes ne commenceraient plus par l'heure ;
- `sort` les range par ordre alphabétique. Comme elles commencent toutes par la date et l'heure écrites de la même façon, l'ordre alphabétique est aussi l'ordre du temps ;
- `tail -n 8` garde les huit dernières.

::: warning
Le tri a deux limites. Deux messages de la même seconde sont rangés selon le nom de la machine, et non dans l'ordre où ils se sont produits : ne concluez donc pas que le port est tombé avant les mots de passe essayés à la même seconde. Et l'ordre alphabétique met `Apr` (avril) avant `Mar` (mars) : cette astuce ne marche qu'à l'intérieur d'un même mois. Le format RFC 5424 du chapitre 6, avec son année et son mois en chiffres, n'a aucun de ces deux défauts.
:::

Ce qui nous donne, pour le patron :

| Heure | Où | Ce que disent les journaux |
| --- | --- | --- |
| 20:02:55 | `srv-web` | trois mots de passe essayés depuis 192.168.10.20 : `root`, `test`, `stagiaire` |
| 20:02:55 | `SRV-FICHIERS` | un mot de passe essayé pour `Administrator`, par SSH |
| 20:02:55 | `SW-BUREAU` | le port `FastEthernet0/2` perd son lien |
| 20:03:03 | `SW-BUREAU` | il le retrouve, huit secondes plus tard |

C'est le même tableau qu'au chapitre 7. La première fois, il nous avait fallu ouvrir quatre machines et parler trois langages. Et les heures sont maintenant toutes écrites de la même façon.

Regardez pourtant ce qui **manque**. La ligne de `SRV-FICHIERS` ne dit pas d'où venait le visiteur : au chapitre 7, nous avions trouvé l'adresse dans le journal d'OpenSSH, et notre script ne transmet que le journal `Security`. De même, rien ici ne dit quelle machine est branchée sur `FastEthernet0/2` : cette réponse-là est dans la table d'adresses MAC du commutateur, qui n'est pas un journal.

::: remember
Un serveur de journaux ne montre que ce qu'on lui envoie. Il dit où et quand chercher ; il arrive qu'il faille encore aller voir la machine pour le reste.
:::

#### 4. Tout le monde parle

Dans un journal classique, le nom de la machine est le quatrième mot de la ligne, après le mois, le jour et l'heure. `awk '{print $4}'` affiche ce quatrième mot ; il n'y a plus qu'à compter :

```console
root@srv-logs:~# cat /var/log/auth.log /var/log/syslog /var/log/cisco.log | awk '{print $4}' | sort | uniq -c | sort -rn
    128 srv-logs
     69 srv-web
     34 pc-admin
      8 192.168.50.1
      7 SRV-FICHIERS.mirabelle.lan
      5 SW-BUREAU
      2 192.168.50.30
      1 SW-SERVEURS
      1 R-MIRABELLE
      1 PC-COMPTA.mirabelle.lan
      1 192.168.50.2
      1 192.168.10.2
```

Comptons les machines : `srv-logs`, `srv-web`, `pc-admin`, `R-MIRABELLE`, `SW-BUREAU`, `SW-SERVEURS`, `SRV-FICHIERS` et `PC-COMPTA`. Les huit sont là !

Et ces lignes qui portent une adresse à la place d'un nom ? Ce sont les traces de nos débuts : les premiers messages des équipements Cisco, avant que nous leur donnions un analyseur à leur mesure (chapitre 10), et ceux de `SRV-FICHIERS` avant qu'il connaisse son suffixe DNS (chapitre 11). Un journal ne se réécrit pas : il garde aussi nos brouillons.

### Le bilan

Voici ce que nous avons construit dans cette deuxième partie :

| Machines | Qui envoie | Transport | Si le collecteur est en panne |
| --- | --- | --- | --- |
| `SRV-WEB`, `PC-ADMIN` | rsyslog | TCP, port 514 | les messages attendent dans une file, sur le disque |
| `R-MIRABELLE`, `SW-BUREAU`, `SW-SERVEURS` | IOS, `logging host` | UDP, port 10514 | les messages sont perdus ; il reste le tampon de l'équipement |
| `SRV-FICHIERS`, `PC-COMPTA` | un script et une tâche planifiée | TCP, port 514 | le script réessaie cinq minutes plus tard |

Le patron voulait un seul écran, il l'a. Mais regardez encore une fois le contenu de `SRV-LOGS` : tout s'entasse dans trois fichiers, les erreurs de la comptabilité se perdent au milieu des messages de `cron`, et nous ne retrouvons nos petits qu'à coups de `grep`. Avec huit machines, cela va encore ; avec quatre-vingts, ce serait vite un grenier. Il est temps de **ranger**, et c'est tout le sujet de la partie 3.

::: summary
- Un script de transfert fiable retient le numéro (`RecordId`) du **dernier événement envoyé**, et ne le retient qu'après un envoi réussi.
- En UDP, un envoi vers un serveur éteint semble réussir. En **TCP** (`-Transport TCP`), il échoue, et `try { … } catch { … }` permet d'y réagir.
- Sous Windows, `Start-Process pwsh -Verb RunAs` ouvre une fenêtre administrateur après la question de l'UAC ; `exit` la referme.
- `New-SmbShare` partage un dossier, et `net use Z: \\serveur\partage` le branche sur une lettre de lecteur.
- Les niveaux de Windows (1 critique, 2 erreur, 3 avertissement, 4 information) ne sont **pas** les gravités syslog : il faut les traduire.
- `grep -h 'A\|B' fichiers | sort` fusionne plusieurs journaux en une seule histoire, tant qu'elle tient dans un même mois.
- `awk '{print $4}' | sort | uniq -c` compte les messages de chaque machine : une machine qui n'y est plus est une machine qui ne parle plus.
- Un serveur de journaux ne sait que ce qu'on lui envoie.
:::

## Les journaux qui partent

Le chapitre précédent s'est mal terminé : une commande a suffi pour effacer des semaines d'histoire. Nous avions pourtant tout bien allumé. C'est le **défaut n° 10** : des journaux que personne ne lit, rangés à l'endroit exact où l'intrus se trouvera.

Trois choses à faire, dans l'ordre : leur donner de la place, apprendre à les lire vite, et en envoyer une copie **ailleurs**.

### Un cahier qui tourne en rond

Regardons les réglages du journal de sécurité :

```powershell
PS C:\Users\Administrator> wevtutil gl Security
name: Security
enabled: true
type: Admin
owningPublisher:
isolation: Custom
channelAccess: O:BAG:SYD:(A;;0xf0005;;;SY)(A;;0x5;;;BA)(A;;0x1;;;S-1-5-32-573)
logging:
  logFileName: %SystemRoot%\System32\Winevt\Logs\Security.evtx
  retention: false
  autoBackup: false
  maxSize: 134217728
publishing:
  fileMax: 1
```

`maxSize` vaut 128 Mo et `retention: false` signifie : « quand c'est plein, écrase le plus ancien ». C'est un cahier dont on gommerait la première page pour écrire la suivante.

::: question
Combien de temps tient-il ?
:::

Cela dépend du bavardage. Un serveur calme garde des mois ; un serveur dont on a allumé `Filtering Platform Connection` garde quelques heures. Un intrus patient peut même en profiter : il fait du bruit jusqu'à ce que sa première visite soit gommée.

Quadruplons la taille. Le disque ne le sentira pas :

```powershell
PS C:\Users\Administrator> wevtutil sl Security /ms:536870912
PS C:\Users\Administrator> Get-WinEvent -ListLog Security | Format-List MaximumSizeInBytes,LogMode,RecordCount
MaximumSizeInBytes : 536870912
LogMode            : Circular
RecordCount        : 13
```

`Circular` confirme le fonctionnement en boucle. Il existe un autre réglage, `/rt:true`, qui refuse d'écraser. Il paraît plus sûr et c'est un piège : une fois plein, le journal cesse d'enregistrer. Il suffirait de le remplir pour devenir invisible.

::: info
Sur Internet, vous croiserez `Limit-EventLog`, `Get-EventLog` et `Clear-EventLog`. Ces commandes appartiennent à l'ancien PowerShell 5.1 et n'existent plus dans PowerShell 7. `wevtutil` et `Get-WinEvent` les remplacent.
:::

### Lire sans attendre

Pour avoir de la matière, laissons quelqu'un essayer le même mot de passe sur cinq comptes :

```console
root@srv-sauvegarde:~# for compte in marie sophie julien compta admin; do smbclient //192.168.20.10/Compta -U "$compte%Arpege2024" -c ls; done
session setup failed: NT_STATUS_LOGON_FAILURE
session setup failed: NT_STATUS_LOGON_FAILURE
session setup failed: NT_STATUS_LOGON_FAILURE
session setup failed: NT_STATUS_LOGON_FAILURE
session setup failed: NT_STATUS_LOGON_FAILURE
```

Comment les retrouver ? La méthode du débutant prend tout le journal et trie ensuite :

```powershell
PS C:\Users\Administrator> Get-WinEvent -LogName Security | Where-Object Id -eq 4625 | Measure-Object | Format-List Count
Count : 5
```

Ça marche, mais PowerShell a dû lire **chaque** événement pour en garder une poignée. Sur un vrai serveur, l'attente se compte en minutes. La bonne méthode demande au journal de trier lui-même :

```powershell
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625;StartTime=(Get-Date).AddDays(-1)} | Measure-Object | Format-List Count
Count : 5
```

`-FilterHashtable` accepte notamment `LogName`, `Id`, `StartTime` et `EndTime`. Prenez l'habitude de toujours y mettre une date : « depuis hier » est presque toujours la vraie question.

Cinq échecs en une journée. Est-ce grave ? Un nombre seul ne dit rien, il faut le **découper** :

```powershell
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625;StartTime=(Get-Date).AddDays(-1)} | Group-Object { $_.Properties[19].Value } | Format-Table Count,Name
Count Name
----- ----
    5 192.168.20.20
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625;StartTime=(Get-Date).AddDays(-1)} | Group-Object { $_.Properties[5].Value } | Format-Table Count,Name
Count Name
----- ----
    1 admin
    1 compta
    1 julien
    1 marie
    1 sophie
```

Voilà deux portraits du même événement. `Properties[19]` est l'adresse d'où vient l'essai, `Properties[5]` le compte visé. Lisez-les ensemble :

| Ce qu'on voit | Ce que c'est, le plus souvent |
|---------------|-------------------------------|
| une adresse, un compte, beaucoup d'échecs | un appareil mal réglé, souvent resté sur l'ancien mot de passe |
| une adresse, **beaucoup de comptes** | quelqu'un essaie un mot de passe sur tout le monde |
| beaucoup d'adresses, un compte | une attaque répartie sur ce compte |

Une seule adresse, cinq comptes, un essai chacun : c'est la deuxième ligne. Remarquez que **personne** n'a été verrouillé, puisque notre limite est de cinq essais par compte. Cette attaque porte un nom, le *password spraying*, et seul un journal lu la révèle.

### Pourquoi la copie doit partir

Le journal est maintenant grand, et nous savons le lire. Mais il est toujours sur le serveur, et celui qui a volé un compte administrateur peut l'effacer.

Une copie sur un autre disque ? Il a aussi accès à ce disque. Un zip dans `C:\Administration` ? Même chose. Il faut une **autre machine**, avec d'autres comptes, à laquelle le serveur puisse **ajouter** des lignes sans pouvoir en **retirer**.

Nous en avons une : `SRV-SAUVEGARDE`. C'est un Linux, le mot de passe de `root` (l'administrateur, chez les Linux) n'a rien de commun avec ceux de Windows, et il contient déjà un programme dont c'est le métier : **rsyslog**.

::: question
Windows sait-il parler à rsyslog ?
:::

Non, pas tout seul. Le protocole **syslog**, que parlent les Linux, les routeurs et les imprimantes, n'a jamais été intégré à Windows. Trois solutions existent :

- un **agent** à installer, comme NXLog ou Winlogbeat. C'est le choix courant dans les entreprises ;
- **Windows Event Forwarding**, intégré, mais qui n'envoie que vers un autre Windows ;
- un **petit script**, lancé par une tâche planifiée.

Pour un cabinet de six personnes, un script de quinze lignes suffit, et vous comprendrez chacune d'elles.

### Préparer la réception

Sur `SRV-SAUVEGARDE`, un nouveau fichier de configuration :

```console
root@srv-sauvegarde:~# cat > /etc/rsyslog.d/10-distants.conf <<'FIN'
module(load="imtcp")
template(name="Fichier" type="string" string="/var/log/distants/%fromhost-ip%.log")
template(name="Ligne" type="string" string="%TIMESTAMP:::date-rfc3339% %HOSTNAME% %PROCID% %MSGID% %msg%\n")
ruleset(name="distants") {
  action(type="omfile" dynaFile="Fichier" template="Ligne" dirCreateMode="0750" fileCreateMode="0640")
}
input(type="imtcp" port="514" ruleset="distants")
FIN
root@srv-sauvegarde:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-sauvegarde:~# systemctl restart rsyslog
root@srv-sauvegarde:~# ss -tln | grep ':514 '
LISTEN 0      25           0.0.0.0:514       0.0.0.0:*
LISTEN 0      25              [::]:514          [::]:*
```

De haut en bas :

- `imtcp` est le module qui reçoit des journaux par TCP ;
- `Fichier` donne un fichier à chaque machine. Nous le nommons d'après `fromhost-ip`, l'**adresse réelle** de l'expéditeur, et pas d'après le nom qu'il prétend porter : un menteur n'écrira que dans son propre fichier ;
- `Ligne` décrit le format : date, machine, numéro d'enregistrement, numéro d'événement, texte ;
- `ruleset` range tout cela à part, sans mélanger avec les journaux du Linux ;
- `0640` interdit la lecture au reste du monde. Ces fichiers contiennent des lignes de commande, donc peut-être des mots de passe.

`rsyslogd -N1` vérifie la configuration sans rien lancer, et le port 514 est ouvert.

::: info
Pourquoi TCP, alors que syslog utilise souvent UDP ? UDP envoie sans vérifier que quelqu'un écoute. Une ligne perdue ne laisserait aucune trace, ce qui est fâcheux pour une preuve.
:::

### Le script qui envoie

Retour sur le serveur Windows :

```powershell
PS C:\Users\Administrator> @'
>> $ErrorActionPreference = 'Stop'
>> $marque = 'C:\Administration\envoye.txt'
>> $dernier = [int](Get-Content $marque -ErrorAction SilentlyContinue)
>> $suite = @(Get-WinEvent -LogName Security | Where-Object RecordId -gt $dernier | Sort-Object RecordId)
>> if ($suite.Count -eq 0) { exit }
>> $connexion = New-Object System.Net.Sockets.TcpClient
>> $connexion.Connect('192.168.20.20', 514)
>> $flux = New-Object System.IO.StreamWriter($connexion.GetStream())
>> foreach ($e in $suite) {
>>   $texte = $e.Message -replace '\s+', ' '
>>   $date = $e.TimeCreated.ToString('yyyy-MM-ddTHH:mm:sszzz')
>>   $flux.WriteLine("<109>1 $date $env:COMPUTERNAME Security $($e.RecordId) $($e.Id) - $texte")
>> }
>> $flux.Close()
>> $connexion.Close()
>> $suite[-1].RecordId | Set-Content $marque
>> '@ | Set-Content C:\Administration\envoyer.ps1
```

Prenons-le par morceaux.

1. `envoye.txt` est un **marque-page** : le numéro du dernier événement parti.
2. On prend ce qui le suit, du plus ancien au plus récent. S'il n'y a rien, on s'arrête.
3. `TcpClient` ouvre la connexion. S'il n'y arrive pas, le script s'arrête **ici**, avant d'avoir touché au marque-page.
4. Chaque événement devient une ligne : `<109>` est la priorité (109, « sécurité, à noter »), puis la date, la machine, le numéro d'enregistrement, le numéro d'événement et le texte, débarrassé de ses retours à la ligne.
5. Le marque-page n'avance qu'à la **fin**. En cas de coupure, le pire qui puisse arriver est une ligne en double, jamais une ligne perdue.

Un essai à la main :

```powershell
PS C:\Users\Administrator> pwsh -File C:\Administration\envoyer.ps1
PS C:\Users\Administrator> Get-Content C:\Administration\envoye.txt
1319
```

Et de l'autre côté :

```console
root@srv-sauvegarde:~# ls -l /var/log/distants
total 20
-rw-r----- 1 syslog syslog 18794 Jan 11 12:01 192.168.20.10.log
root@srv-sauvegarde:~# head -n 3 /var/log/distants/192.168.20.10.log | cut -c 1-110
2027-01-11T12:01:41+00:00 SRV-ARPEGE 1301 1102 The audit log was cleared. Subject: Security ID: S-1-5-21-36238
2027-01-11T12:01:41+00:00 SRV-ARPEGE 1302 4688 A new process has been created. Creator Subject: Security ID: S
2027-01-11T12:01:41+00:00 SRV-ARPEGE 1303 4719 System audit policy was changed. Subject: Security ID: S-1-5-21
root@srv-sauvegarde:~# grep -c ' 4625 ' /var/log/distants/192.168.20.10.log
5
```

Le journal de Windows est devenu un fichier texte, sur un Linux. Tout l'outillage de `grep` et d'`awk` s'applique.

Confions le script à une tâche, chaque minute :

```powershell
PS C:\Users\Administrator> $action = New-ScheduledTaskAction -Execute pwsh.exe -Argument '-File C:\Administration\envoyer.ps1'
PS C:\Users\Administrator> $minute = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 1)
PS C:\Users\Administrator> Register-ScheduledTask -TaskName Arpege-Journaux -Action $action -Trigger $minute -User SYSTEM -RunLevel Highest | Out-Null
PS C:\Users\Administrator> Get-ScheduledTask Arpege-* | Format-Table TaskName,State
TaskName           State
--------           -----
Arpege-Definitions Ready
Arpege-Controle    Ready
Arpege-Journaux    Ready
```

`SYSTEM` a le droit de lire le journal de sécurité, et aucun mot de passe n'est à ranger quelque part. En revanche, protégeons le script : ce que `SYSTEM` exécute, un simple utilisateur ne doit pas pouvoir le modifier. Seuls les administrateurs peuvent écrire dans `C:\Administration`, vérifions :

```powershell
PS C:\Users\Administrator> icacls C:\Administration
C:\Administration BUILTIN\Administrators:(OI)(CI)(F)
                  NT AUTHORITY\SYSTEM:(OI)(CI)(F)

Successfully processed 1 files; Failed processing 0 files
```

### Et si la réception tombe ?

Un mécanisme de secours s'essaie avant d'en avoir besoin. Coupons rsyslog, et travaillons pendant ce temps :

```console
root@srv-sauvegarde:~# systemctl stop rsyslog
root@srv-sauvegarde:~# systemctl is-active rsyslog
inactive
```

```powershell
PS C:\Users\Administrator> Get-Content C:\Administration\envoye.txt
1324
PS C:\Users\Administrator> $secret = ConvertTo-SecureString 'Pendant-la-panne-1' -AsPlainText -Force
PS C:\Users\Administrator> New-LocalUser essai -Password $secret | Out-Null
PS C:\Users\Administrator> Remove-LocalUser essai
```

Trois minutes et trois essais plus tard :

```powershell
PS C:\Users\Administrator> Get-Content C:\Administration\envoye.txt
1324
```

Le marque-page n'a pas bougé. Rallumons, et attendons un peu :

```console
root@srv-sauvegarde:~# systemctl start rsyslog
root@srv-sauvegarde:~# systemctl is-active rsyslog
active
```

```console
root@srv-sauvegarde:~# grep -E ' (4720|4726) ' /var/log/distants/192.168.20.10.log | cut -c 1-95
2027-01-11T12:03:41+00:00 SRV-ARPEGE 1325 4720 A user account was created. Subject: Security ID
2027-01-11T12:03:41+00:00 SRV-ARPEGE 1326 4726 A user account was deleted. Subject: Security ID
```

Le compte `essai`, créé **pendant** la panne, est bien arrivé. Le script a rattrapé son retard tout seul.

### L'intrus efface tout

Voici le moment que nous attendions. Quelqu'un crée un compte administrateur :

```powershell
PS C:\Users\Administrator> $secret = ConvertTo-SecureString 'Ni-vu-ni-connu-1' -AsPlainText -Force
PS C:\Users\Administrator> New-LocalUser fantome -Password $secret | Out-Null
PS C:\Users\Administrator> Add-LocalGroupMember Administrators fantome
```

Il fait ce qu'il a à faire, puis nettoie derrière lui, deux minutes plus tard :

```powershell
PS C:\Users\Administrator> Remove-LocalUser fantome
PS C:\Users\Administrator> wevtutil cl Security
PS C:\Users\Administrator> Get-WinEvent -LogName Security | Where-Object Message -match 'fantome' | Measure-Object | Format-List Count
Count : 0
```

Localement, plus une ligne ne parle de `fantome`. L'intrus est tranquille. Sur `SRV-SAUVEGARDE` :

```console
root@srv-sauvegarde:~# grep -E ' (4720|4732|4726|1102) ' /var/log/distants/192.168.20.10.log | tail -n 5 | cut -c 1-95
2027-01-11T12:03:41+00:00 SRV-ARPEGE 1325 4720 A user account was created. Subject: Security ID
2027-01-11T12:03:41+00:00 SRV-ARPEGE 1326 4726 A user account was deleted. Subject: Security ID
2027-01-11T12:08:41+00:00 SRV-ARPEGE 1332 4720 A user account was created. Subject: Security ID
2027-01-11T12:08:41+00:00 SRV-ARPEGE 1333 4732 A member was added to a security-enabled local g
2027-01-11T12:10:41+00:00 SRV-ARPEGE 1338 1102 The audit log was cleared. Subject: Security ID:
root@srv-sauvegarde:~# grep -c fantome /var/log/distants/192.168.20.10.log
1
```

L'essentiel est là : la création du compte `fantome`, son entrée chez les administrateurs, puis l'effacement du journal, signé. Il peut formater le serveur s'il le souhaite, ces lignes ne lui appartiennent plus.

Une ligne manque pourtant : la **suppression** du compte. L'intrus l'a faite juste avant de vider le journal, dans la même minute, et notre envoi est passé trop tard.

::: question
Peut-on au moins savoir qu'il manque quelque chose ?
:::

Oui, car Windows numérote ses événements sans jamais sauter. Ce qui disparaît laisse un **trou** :

```console
root@srv-sauvegarde:~# awk 'NR > 1 && $3 != n + 1 { print "TROU entre", n, "et", $3 } { n = $3 } END { print NR, "lignes lues" }' /var/log/distants/192.168.20.10.log
TROU entre 1335 et 1338
38 lignes lues
```

`awk` compare chaque numéro au précédent. Un seul trou, à l'endroit exact où le journal a été vidé. Vous ne saurez pas ce que disaient ces lignes, mais vous savez combien il y en avait, et à quelle heure. L'intrus a gagné une minute, pas davantage.

Reste une dernière ruse : arrêter la tâche avant d'agir. Le journal distant ne montrerait alors rien de suspect, seulement du **silence**. Un serveur qui ne dit plus rien pendant une heure est une alerte à lui tout seul :

```console
root@srv-sauvegarde:~# find /var/log/distants -name "*.log" -mmin +60
```

`find` affiche ici les fichiers qui n'ont pas bougé depuis plus d'une heure. Une réponse vide est une bonne nouvelle. Une tâche `cron`, la tâche planifiée de Linux, peut poser la question toutes les heures.

### Le contrôle du matin, complété

Notre `controle.ps1` surveille les services et les ports. Ajoutons-lui la mémoire :

```powershell
PS C:\Users\Administrator> @'
>> auditpol /backup /file:C:\Administration\audit-actuel.csv | Out-Null
>> $modele = Get-Content C:\Administration\audit.csv
>> $actuel = Get-Content C:\Administration\audit-actuel.csv
>> $ecarts = Compare-Object $modele $actuel | Where-Object SideIndicator -eq '=>'
>> $hier = (Get-Date).AddDays(-1)
>> $echecs = Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625;StartTime=$hier} -ErrorAction SilentlyContinue
>> $efface = Get-WinEvent -FilterHashtable @{LogName='Security';Id=1102;StartTime=$hier} -ErrorAction SilentlyContinue
>> $envoi = (Get-Item C:\Administration\envoye.txt).LastWriteTime
>> "Audit modifie         : $(($ecarts.InputObject -split ',')[2])"
>> "Echecs de connexion   : $(@($echecs).Count) en 24 h"
>> "Journal efface        : $(@($efface).Count) fois"
>> "Dernier envoi         : il y a $([int]((Get-Date) - $envoi).TotalMinutes) minute(s)"
>> '@ | Add-Content C:\Administration\controle.ps1
PS C:\Users\Administrator> pwsh -File C:\Administration\controle.ps1
Controle du 01/11/2027 12:12:41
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

Quatre lignes de plus : l'audit est-il toujours celui de `audit.csv` ? Combien d'échecs depuis hier ? Le journal a-t-il été effacé ? L'envoi est-il à jour ? Ce matin, la troisième dit la vérité : `1`. C'est notre intrus. La deuxième dit `0`, et c'est sa faute aussi : les cinq essais de tout à l'heure ont disparu avec le journal. Le Linux, lui, les a gardés.

Et pour l'œil humain, voici la ronde que nous ferons désormais :

| Quand | Quoi | Numéros |
|-------|------|---------|
| chaque matin | échecs de connexion, par compte et par adresse | 4625, 4740 |
| chaque matin | comptes et groupes modifiés | 4720, 4726, 4732 |
| chaque matin | services et tâches installés | 7045, 4697, 4698 |
| **tout de suite** | journal effacé, audit modifié | 1102, 4719 |
| au premier doute | qui a lu, écrit, effacé | 4663 |
| au premier doute | quels programmes, avec quels arguments | 4688 |

Dix minutes avec le café. Le **défaut n° 10** est fermé, et avec lui le dernier de la liste.

### À vous de jouer

**1. Dressez le portrait.** Le téléphone sonne : Sophie ne peut plus rien ouvrir « depuis la nouvelle tablette ». Sur le réseau, voici ce qui se passe :

```console
root@srv-sauvegarde:~# for i in 1 2 3; do smbclient //192.168.20.10/Compta -U 'sophie%Compta2023' -c ls; done
session setup failed: NT_STATUS_LOGON_FAILURE
session setup failed: NT_STATUS_LOGON_FAILURE
session setup failed: NT_STATUS_LOGON_FAILURE
```

(Le cabinet n'a pas les moyens d'une vraie tablette de démonstration : `SRV-SAUVEGARDE` tient le rôle.)

En **une** commande, faites apparaître sur la même ligne l'adresse, le compte et le nombre d'échecs. À quelle ligne du tableau des portraits cela ressemble-t-il ?

**2. Un silence suspect.** Un quart d'heure plus tard, sur `SRV-SAUVEGARDE`, vous cherchez les journaux immobiles depuis plus de dix minutes :

```console
root@srv-sauvegarde:~# find /var/log/distants -name "*.log" -mmin +10
/var/log/distants/192.168.20.10.log
```

Notre serveur ne dit plus rien. Est-il éteint, attaqué, ou simplement en panne de facteur ? Trouvez la cause, et surtout **qui** en est responsable. Puis réparez : a-t-on perdu des lignes ? Un indice : la vie des tâches planifiées s'écrit à partir du numéro **4698**, et la suite n'est pas loin.

(Pour rejouer la panne, tapez d'abord la deuxième commande de la correction, `Disable-ScheduledTask`, puis laissez passer un quart d'heure.)

### Correction

**1. Dressez le portrait.** On regroupe sur les deux champs à la fois, en les collant dans un même texte :

```powershell
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625;StartTime=(Get-Date).AddDays(-1)} | Group-Object { "$($_.Properties[19].Value) $($_.Properties[5].Value)" } | Format-Table Count,Name
Count Name
----- ----
    3 192.168.20.20 sophie
```

Une adresse, un compte, plusieurs échecs : un appareil mal réglé, ici la tablette à qui l'on a donné un mauvais mot de passe. Rien à voir avec les cinq comptes de tout à l'heure, essayés une fois chacun. On corrige la tablette avant le cinquième essai, sinon c'est le compte de Sophie qui se verrouille, et elle rappellera.

**2. Un silence suspect.** Le serveur tourne, la réception aussi. Reste le facteur :

```powershell
PS C:\Users\Administrator> Get-ScheduledTask Arpege-* | Format-Table TaskName,State
TaskName           State
--------           -----
Arpege-Definitions Ready
Arpege-Controle    Ready
Arpege-Journaux    Disabled
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Security';Id=4701} -MaxEvents 1 | ForEach-Object { "$($_.TimeCreated) $($_.Properties[1].Value) $($_.Properties[4].Value)" }
01/11/2027 12:12:41 Administrator \Arpege-Journaux
PS C:\Users\Administrator> Enable-ScheduledTask Arpege-Journaux | Format-Table TaskName,State
TaskName        State
--------        -----
Arpege-Journaux Ready
```

`Arpege-Journaux` est **Disabled**, et l'événement **4701**, « tâche désactivée », nomme l'auteur. Le voici, son geste, avec un quart d'heure de retard :

```powershell
PS C:\Users\Administrator> Disable-ScheduledTask Arpege-Journaux | Format-Table TaskName,State
TaskName        State
--------        -----
Arpege-Journaux Disabled
```

C'était nous, bien sûr. Un intrus aurait fait exactement la même chose, et c'est pour cela que le silence est une alerte.

```console
root@srv-sauvegarde:~# find /var/log/distants -name "*.log" -mmin +10
root@srv-sauvegarde:~# grep -c ' 4701 ' /var/log/distants/192.168.20.10.log
1
```

`find` ne trouve plus rien d'immobile, et le 4701 lui-même est arrivé à bon port. Le marque-page a fait son travail : rien n'est perdu, tant que personne ne vide le journal pendant la pause. Un intrus soigneux ferait les deux.

::: summary
- Un journal **circulaire** écrase ses plus vieilles lignes : `wevtutil gl` pour voir, `wevtutil sl /ms:` pour agrandir.
- `Get-WinEvent -FilterHashtable` trie **dans** le journal. `Where-Object` lit tout, puis jette.
- On découpe les 4625 par **compte** et par **adresse** : une adresse et beaucoup de comptes trahissent un *password spraying*, sans aucun verrouillage.
- Un journal resté sur la machine ne prouve rien : celui qui prend la machine prend le journal.
- La copie part vers une machine qui n'a **ni les mêmes comptes, ni les mêmes mots de passe**.
- Le marque-page n'avance qu'après un envoi réussi, et l'envoi rattrape son retard après une panne.
- Un trou dans la numérotation, ou un long silence, sont aussi des informations.
:::

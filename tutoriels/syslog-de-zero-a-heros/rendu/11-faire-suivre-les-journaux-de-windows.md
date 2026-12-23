## Faire suivre les journaux de Windows

Une machine manque encore à l'appel de `SRV-LOGS` : `SRV-FICHIERS`, notre serveur Windows. Elle a pourtant des choses à dire. Souvenez-vous du chapitre 5 : quelqu'un, depuis `PC-ADMIN`, a tenté de se connecter à `SRV-FICHIERS` avec un mauvais mot de passe, et seul le journal `Security` de Windows en a gardé la trace. Si `SRV-FICHIERS` tombe en panne, ou si l'intrus réussit et efface ce journal, la trace disparaît avec lui.

Le problème, vous le connaissez depuis le chapitre 5 : Windows ne parle pas syslog. Ses journaux sont des événements, rangés dans des fichiers `.evtx`, et aucun service livré avec Windows ne les envoie à un serveur syslog. Il nous faut donc un outil de plus. Dans ce chapitre, nous allons l'installer, l'apprivoiser, puis lui confier une mission : prévenir `SRV-LOGS` à chaque échec de connexion.

### Un outil qui n'est pas là

L'outil s'appelle `Send-SyslogMessage`. C'est une commande PowerShell, mais elle ne fait pas partie de PowerShell. Vérifions-le sur `SRV-FICHIERS`, dans la session administrateur du chapitre 5 :

```powershell
PS C:\Users\Administrator> Get-Command Send-SyslogMessage
Get-Command: The term 'Send-SyslogMessage' is not recognized as a name of a cmdlet, function, script file, or executable program.
Check the spelling of the name, or if a path was included, verify that the path is correct and try again.
```

PowerShell ne la connaît pas. `Send-SyslogMessage` vient d'un **module**, c'est-à-dire d'un paquet de commandes qu'on ajoute à PowerShell. Celui-ci s'appelle Posh-SYSLOG, il est publié sous licence libre (MIT) sur la PowerShell Gallery, le grand dépôt public des modules PowerShell.

::: info
Sur une machine reliée à Internet, une seule commande suffirait à l'installer : `Install-Module Posh-SYSLOG`. Mais un serveur de fichiers n'a pas à sortir sur Internet, et le nôtre n'y a pas accès. L'administrateur de la Brûlerie a donc téléchargé le module à l'avance, depuis un autre poste, et l'a déposé dans `C:\Logiciels`. C'est une pratique très courante en entreprise.
:::

### Ce que contient un module

Jetons un œil au paquet :

```powershell
PS C:\Users\Administrator> Get-ChildItem C:\Logiciels\Posh-SYSLOG\4.1.5
    Directory: C:\Logiciels\Posh-SYSLOG\4.1.5

Mode                 LastWriteTime         Length Name
----                 -------------         ------ ----
d----          12/23/2026  5:49 PM                private
d----          12/23/2026  5:49 PM                public
-a---          12/23/2026  5:49 PM           1072 LICENSE.MD
-a---          12/23/2026  5:49 PM           3531 Posh-SYSLOG.psd1
-a---          12/23/2026  5:49 PM            718 Posh-SYSLOG.psm1
-a---          12/23/2026  5:49 PM           2510 README.MD
```

Un module PowerShell, c'est un dossier, au nom du module, qui contient un sous-dossier par version (ici `4.1.5`). Dans ce sous-dossier :

- `Posh-SYSLOG.psd1` est le **manifeste** du module, sa carte d'identité : son numéro de version, son auteur, la version de PowerShell qu'il demande, et surtout la liste des commandes qu'il apporte ;
- `Posh-SYSLOG.psm1` est le module lui-même, le fichier que PowerShell charge ;
- `public` et `private` rangent les fonctions qui le composent : celles que vous pourrez taper, et celles qu'il utilise en coulisse ;
- `LICENSE.MD` et `README.MD`, la licence et le mode d'emploi.

Le manifeste est un simple fichier texte. Cherchons-y les trois lignes qui nous intéressent avec `Select-String`, le `grep` de PowerShell :

```powershell
PS C:\Users\Administrator> Select-String -Path C:\Logiciels\Posh-SYSLOG\4.1.5\Posh-SYSLOG.psd1 -Pattern 'ModuleVersion|FunctionsToExport|PowerShellVersion'
C:\Logiciels\Posh-SYSLOG\4.1.5\Posh-SYSLOG.psd1:15:ModuleVersion = '4.1.5'
C:\Logiciels\Posh-SYSLOG\4.1.5\Posh-SYSLOG.psd1:33:PowerShellVersion = '3.0'
C:\Logiciels\Posh-SYSLOG\4.1.5\Posh-SYSLOG.psd1:69:FunctionsToExport = 'Send-SyslogMessage'
```

Comme `grep -n`, `Select-String` donne le fichier et le numéro de la ligne trouvée. `FunctionsToExport` le confirme : le module n'apporte qu'une seule commande, `Send-SyslogMessage`. C'est une **fonction**, écrite en PowerShell, et non une cmdlet compilée comme `Get-WinEvent`. Son code se lit donc comme un texte, et nous ne nous en priverons pas.

### Où PowerShell cherche ses modules

Le module est sur le disque, et pourtant PowerShell ne le trouve pas. C'est qu'il ne fouille pas tout le disque : il ne cherche ses modules que dans quelques dossiers, dont la liste est rangée dans la variable d'environnement `PSModulePath`. Les dossiers y sont séparés par des points-virgules, découpons-la :

```powershell
PS C:\Users\Administrator> $env:PSModulePath -split ';'
C:\Users\Administrator\Documents\PowerShell\Modules
C:\Program Files\PowerShell\Modules
c:\program files\powershell\7\Modules
C:\Program Files\WindowsPowerShell\Modules
C:\Windows\system32\WindowsPowerShell\v1.0\Modules
```

Lisons-les dans l'ordre :

1. le dossier `Documents\PowerShell\Modules` de l'utilisateur : un module rangé là n'existe que pour lui ;
2. `C:\Program Files\PowerShell\Modules` : un module rangé là existe pour **tous** les utilisateurs de la machine ;
3. le dossier `Modules` de PowerShell lui-même, réservé aux modules livrés avec lui ;
4. les deux derniers appartiennent à Windows PowerShell, l'ancêtre de PowerShell 7, toujours présent dans Windows.

Notre script devra tourner sans personne devant l'écran, sous un autre compte que le nôtre. Le module doit donc être visible de tous : ce sera le deuxième dossier.

### Installer le module

Installer un module à la main, c'est simplement copier son dossier au bon endroit. `Copy-Item` avec `-Recurse` copie le dossier `Posh-SYSLOG` et tout ce qu'il contient ; puis `Get-Command -Module` nous dit ce que PowerShell trouve maintenant dans ce module :

```powershell
PS C:\Users\Administrator> Copy-Item C:\Logiciels\Posh-SYSLOG 'C:\Program Files\PowerShell\Modules' -Recurse
PS C:\Users\Administrator> Get-Command -Module Posh-SYSLOG
CommandType     Name                                               Version    Source
-----------     ----                                               -------    ------
Function        Send-SyslogMessage                                 4.1.5      Posh-SYSLOG
```

Cette fois, PowerShell trouve `Send-SyslogMessage`. La colonne `CommandType` confirme que c'est une fonction, `Version` reprend le numéro du manifeste, et `Source` le nom du module. Pas besoin de « charger » le module : la première fois que vous taperez la commande, PowerShell importera le module tout seul.

### Le mode d'emploi est dans le fichier

Comment se sert-on de cette commande ? Son auteur l'a écrit dans le fichier même de la fonction, `public\Send-SyslogMessage.ps1`, sous la forme d'un long commentaire placé en tête : une description, puis des exemples. Les exemples commencent tous par `Send-SyslogMessage -Server`, allons les chercher :

```powershell
PS C:\Users\Administrator> Select-String -Path 'C:\Program Files\PowerShell\Modules\Posh-SYSLOG\4.1.5\public\Send-SyslogMessage.ps1' -Pattern '^\s+Send-SyslogMessage -Server'
C:\Program Files\PowerShell\Modules\Posh-SYSLOG\4.1.5\public\Send-SyslogMessage.ps1:67:            Send-SyslogMessage -Server mySyslogserver -Message 'The server is down!' -Severity Emergency -Facility Mail
C:\Program Files\PowerShell\Modules\Posh-SYSLOG\4.1.5\public\Send-SyslogMessage.ps1:71:            Send-SyslogMessage -Server mySyslogserver -Message 'The server is up' -Severity Informational -Facility Mail -Transport TCP
```

Deux exemples, qui envoient chacun un message au serveur `mySyslogserver` (le nom du serveur de l'auteur, à remplacer par le vôtre). On y retrouve les quatre paramètres essentiels : le serveur (`-Server`), le texte (`-Message`), la gravité (`-Severity`) et la catégorie (`-Facility`). Le second y ajoute `-Transport TCP` : par défaut, comme `logger`, la commande parle UDP.

Mais quelles valeurs ont le droit de prendre `-Severity` et `-Facility` ? La réponse est tout en haut du fichier. Affichons ses 28 premières lignes, sans la toute première :

```powershell
PS C:\Users\Administrator> Get-Content 'C:\Program Files\PowerShell\Modules\Posh-SYSLOG\4.1.5\public\Send-SyslogMessage.ps1' -TotalCount 28 | Select-Object -Skip 1
public enum Syslog_Facility
{
    kern,
    user,
    mail,
    daemon,
    auth,
    syslog,
    lpr,
    news,
    uucp,
    clock,
    authpriv,
    ftp,
    ntp,
    logaudit,
    logalert,
    cron,
    local0,
    local1,
    local2,
    local3,
    local4,
    local5,
    local6,
    local7,
}
```

Vous avez sous les yeux une **énumération** (`enum`), c'est-à-dire une liste de noms auxquels le langage C# donne des numéros, dans l'ordre, à partir de 0 : `kern` vaut 0, `user` 1, `mail` 2, et ainsi de suite jusqu'à `local7`, qui vaut 23. Ça ne vous rappelle rien ? Ce sont les numéros du tableau des catégories du chapitre 6 : `user` vaut 1, `authpriv`, onzième de la liste, vaut bien 10, et `local0` vaut 16. Seuls quelques noms changent. Posh-SYSLOG a pris ceux du tableau de la RFC 5424, qui décrit la catégorie 9 comme une horloge (*clock daemon*) : elle s'appelle donc `clock` ici, là où Linux dit `cron`. Les catégories 12 à 14, que `logger` laissait sans nom, deviennent `ntp`, `logaudit` et `logalert`. Et le `cron` de Posh-SYSLOG est la catégorie 15, que la RFC décrit, elle aussi, comme une horloge. Méfiance donc : `-Facility cron` n'envoie pas la catégorie 9 !

Juste en dessous, le fichier définit de la même façon les gravités, de `Emergency` (0) à `Debug` (7). Posh-SYSLOG n'invente rien : il donne des noms aux nombres de la norme.

::: remember
Les noms des catégories et des gravités ne sont pas les mêmes partout. `logger` accepte `info` ou `err`, Posh-SYSLOG veut `Informational` ou `Error`. Mais derrière les noms, ce sont toujours les mêmes nombres, ceux de la RFC 5424, et c'est le nombre qui voyage dans le PRI.
:::

### Un premier message

Avant d'envoyer quoi que ce soit, posons notre micro sur `SRV-LOGS`. Nous ne voulons que le premier datagramme venu de `SRV-FICHIERS`, dont l'adresse est `192.168.50.30` :

```console
root@srv-logs:~# tcpdump -n -A -c 1 -i eth0 udp port 514 and host 192.168.50.30 > /tmp/windows.txt 2>/dev/null &
[1] 64
```

Envoyons un bonjour, de gravité `Informational`, dans la catégorie `user`. Comme au chapitre 8 avec `echo $?`, nous demanderons ensuite si la commande a réussi : PowerShell a lui aussi sa variable `$?`, qui répond par `True` ou `False` plutôt que par un nombre.

```powershell
PS C:\Users\Administrator> Send-SyslogMessage -Server 192.168.50.10 -Message 'Bonjour SRV-LOGS, ici SRV-FICHIERS' -Severity Informational -Facility user
PS C:\Users\Administrator> $?
True
```

`True`, et rien d'autre : comme `logger`, `Send-SyslogMessage` est silencieuse quand tout va bien. Allons voir de l'autre côté :

```console
root@srv-logs:~# cat /tmp/windows.txt
18:07:05.515585 IP 192.168.50.30.60388 > 192.168.50.10.514: SYSLOG user.info, length: 107
E....1....w...2...2
.....s/.<14>1 2026-12-23T18:07:05.515000+00:00 192.168.50.30 PowerShell 5140 - - Bonjour SRV-LOGS, ici SRV-FICHIERS
[1]+  Done                    tcpdump -n -A -c 1 -i eth0 udp port 514 and host 192.168.50.30 > /tmp/windows.txt 2>/dev/null
root@srv-logs:~# grep -i fichiers /var/log/syslog
Dec 23 18:07:05 192.168.50.30 PowerShell[5140] Bonjour SRV-LOGS, ici SRV-FICHIERS
```

Le message est arrivé, et dans le fichier `syslog` de `SRV-LOGS` encore ! Décortiquons le datagramme, vous savez faire depuis le chapitre 6 :

- `<14>` : le PRI. Catégorie `user` (1) fois 8, plus la gravité `Informational` (6) : 1 × 8 + 6 = 14 ;
- `1` : la version du format. Comme `logger` au chapitre 8, Posh-SYSLOG parle **RFC 5424** par défaut, le format moderne ;
- l'horodatage, à la RFC 5424 : l'année, la date, l'heure avec ses fractions de seconde, et le décalage `+00:00` ;
- `192.168.50.30` : le champ HOSTNAME. Tiens, une adresse IP, et pas le nom `SRV-FICHIERS`. Nous y reviendrons ;
- `PowerShell` : le champ APP-NAME, le nom du programme qui parle ;
- un nombre : le champ PROCID, le numéro du processus ;
- `- -` : MSGID et STRUCTURED-DATA, tous deux vides ;
- et enfin le texte.

Dans le fichier `syslog`, rsyslog a remis tout cela à sa façon, comme d'habitude : la date courte, le nom de la machine, le programme et son numéro entre crochets.

D'où vient ce numéro de processus ? C'est celui de la session PowerShell dans laquelle vous tapez. PowerShell le range dans la variable automatique `$PID`, et `Get-Process` nous montre le processus qui porte ce numéro :

```powershell
PS C:\Users\Administrator> $PID
5140
PS C:\Users\Administrator> Get-Process -Id $PID
 NPM(K)    PM(M)      WS(M)     CPU(s)      Id  SI ProcessName
 ------    -----      -----     ------      --  -- -----------
     10     7.53       9.14       0.00    5140   1 pwsh
```

C'est bien `pwsh`, PowerShell 7. Le PROCID est donc la même chose que le numéro entre crochets des lignes de Linux : `sshd[…]` sur `SRV-WEB`, `PowerShell[…]` ici.

### Les noms qu'il faut taper

Les noms de l'énumération ne sont pas des suggestions. Essayez donc l'abréviation que `logger` accepte :

```powershell
PS C:\Users\Administrator> Send-SyslogMessage -Server 192.168.50.10 -Message 'essai' -Severity Info -Facility user
Send-SyslogMessage: Cannot process argument transformation on parameter 'Severity'. Cannot convert value "Info" to type "Syslog_Severity". Error: "Unable to match the identifier name Info to a valid enumerator name. Specify one of the following enumerator names and try again:
Emergency, Alert, Critical, Error, Warning, Notice, Informational, Debug"
```

Le message est long, mais il dit tout : PowerShell n'a pas pu transformer le texte `"Info"` en une valeur du type `Syslog_Severity`, et il vous donne la liste des noms permis. C'est l'énumération que nous avons lue dans le fichier. Rien n'est parti sur le réseau.

### Le nom de la machine

Revenons à ce champ HOSTNAME qui contient une adresse IP. Pour comprendre d'où il vient, demandons à `Send-SyslogMessage` de nous raconter ce qu'elle fait, avec le paramètre `-Verbose`, commun à toutes les commandes PowerShell. Profitons-en pour essayer une autre catégorie, `local3`, et la gravité `Notice` :

```powershell
PS C:\Users\Administrator> Send-SyslogMessage -Server 192.168.50.10 -Message 'essai bavard' -Severity Notice -Facility local3 -Verbose
VERBOSE: Selected Transport is UDP
VERBOSE: No Hostname value provided, Detecting correct HOSTNAME value...
VERBOSE: A statically assigned IP was detected as the source for the route to 192.168.50.30, so the static IP (192.168.50.30) will be used as the HOSTNAME value.
VERBOSE: Syslog Facility value is 19, Severity value is 5
VERBOSE: Priority (PRI) is 157
VERBOSE: No APP-NAME value was provided by caller, using previously detected value: PowerShell
VERBOSE: Using RFC 5424 message format. Maxmimum length of 2048 bytes.
VERBOSE: Message attempting to send is: <157>1 2026-12-23T18:07:07.515000+00:00 192.168.50.30 PowerShell 5140 - - essai bavard
VERBOSE: <157>1 2026-12-23T18:07:07.515000+00:00 192.168.50.30 PowerShell 5140 - - essai bavard
VERBOSE: Cleaning up the UDP client object
```

Chaque ligne `VERBOSE:` est une étape du travail. La troisième nous intéresse : la commande cherche quelle adresse elle va utiliser pour joindre `SRV-LOGS`, constate qu'elle a été **attribuée à la main** (« statically assigned »), et la prend comme nom. Vient ensuite le calcul du PRI : catégorie 19 (`local3`), gravité 5 (`Notice`), 19 × 8 + 5 = 157. Puis le message complet, juste avant son départ.

Pourquoi pas le nom de la machine ? Parce que la RFC 5424 (section 6.2.4) recommande de mettre dans HOSTNAME, dans cet ordre de préférence : le nom complet de la machine (son **FQDN**, *Fully Qualified Domain Name*, comme `SRV-FICHIERS.mirabelle.lan`), puis une adresse IP fixe, puis le nom court, puis une adresse IP attribuée automatiquement. Posh-SYSLOG suit cet ordre à la lettre. Or `SRV-FICHIERS` ne connaît pas son nom complet : elle ne sait pas qu'elle appartient au domaine `mirabelle.lan`. Disons-le à sa carte réseau, `Ethernet 0` :

```powershell
PS C:\Users\Administrator> Set-DnsClient -InterfaceAlias 'Ethernet 0' -ConnectionSpecificSuffix mirabelle.lan
PS C:\Users\Administrator> Get-DnsClient -InterfaceAlias 'Ethernet 0' | Format-List InterfaceAlias,ConnectionSpecificSuffix
InterfaceAlias           : Ethernet 0
ConnectionSpecificSuffix : mirabelle.lan
```

`Set-DnsClient` a donné à la carte un **suffixe DNS**, le domaine qui complète le nom de la machine. Recommençons :

```powershell
PS C:\Users\Administrator> Send-SyslogMessage -Server 192.168.50.10 -Message 'avec un nom' -Severity Notice -Facility local3 -Verbose
VERBOSE: Selected Transport is UDP
VERBOSE: No Hostname value provided, Detecting correct HOSTNAME value...
VERBOSE: DNS Suffix is specified on the network adapter used for the connection, using FQDN SRV-FICHIERS.mirabelle.lan
VERBOSE: Syslog Facility value is 19, Severity value is 5
VERBOSE: Priority (PRI) is 157
VERBOSE: No APP-NAME value was provided by caller, using previously detected value: PowerShell
VERBOSE: Using RFC 5424 message format. Maxmimum length of 2048 bytes.
VERBOSE: Message attempting to send is: <157>1 2026-12-23T18:07:08.515000+00:00 SRV-FICHIERS.mirabelle.lan PowerShell 5140 - - avec un nom
VERBOSE: <157>1 2026-12-23T18:07:08.515000+00:00 SRV-FICHIERS.mirabelle.lan PowerShell 5140 - - avec un nom
VERBOSE: Cleaning up the UDP client object
```

Cette fois, la commande a trouvé le suffixe, et le HOSTNAME devient `SRV-FICHIERS.mirabelle.lan`. Comparez les deux arrivées sur `SRV-LOGS` :

```console
root@srv-logs:~# tail -n 2 /var/log/syslog
Dec 23 18:07:07 192.168.50.30 PowerShell[5140] essai bavard
Dec 23 18:07:08 SRV-FICHIERS.mirabelle.lan PowerShell[5140] avec un nom
```

La seconde ligne est bien plus parlante. Sur un serveur qui reçoit les journaux de cinquante machines, une adresse IP oblige à chercher à qui elle appartient ; un nom complet se lit d'un coup d'œil.

::: info
Pourquoi le nom de la machine apparaît-il en majuscules, alors que nos machines Linux s'écrivent en minuscules (`srv-web`) ? Parce que c'est ainsi que la machine a été baptisée, et que Posh-SYSLOG recopie son nom tel quel. Les noms DNS ne tiennent pas compte de la casse, mais un `grep` si : pensez à `grep -i` pour chercher une machine Windows.
:::

### Retrouver les échecs de connexion

Nous savons envoyer un message. Reste à envoyer les **bons** messages : ceux qui racontent un échec de connexion. Pour avoir quelque chose à envoyer, provoquons-en un, depuis `PC-ADMIN`, avec un mot de passe au hasard :

```console
root@pc-admin:~# sshpass -p azerty ssh -o StrictHostKeyChecking=no Administrator@srv-fichiers hostname
Permission denied, please try again.
root@pc-admin:~# echo $?
5
```

Au chapitre 5, nous avons vu que chaque échec laisse un événement 4625 dans le journal `Security`. `Get-WinEvent` sait le retrouver, et cette fois, au lieu de lire son texte, nous allons le ranger dans une **variable**, `$e`, pour fouiller dans ses morceaux :

```powershell
PS C:\Users\Administrator> $e = Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4625} -MaxEvents 1
PS C:\Users\Administrator> $e.Properties.Count
21
PS C:\Users\Administrator> $e.Properties[5].Value
Administrator
PS C:\Users\Administrator> $e.Properties[18].Value
C:\Windows\System32\OpenSSH\sshd.exe
PS C:\Users\Administrator> $e.RecordId
1025
PS C:\Users\Administrator> $e.TimeCreated
Wednesday, December 23, 2026 6:07:39 PM
```

Un événement Windows n'est pas qu'un texte. C'est un **objet**, qui transporte ses informations dans des cases bien rangées. La case `Properties` en contient 21, numérotées à partir de 0 : ce sont les champs que le message de l'événement affichait au chapitre 5, dans le même ordre. La case 5 donne le compte visé (`Account Name`, ici `Administrator`), la case 18 le programme qui a demandé l'ouverture de session (`Caller Process Name`, le serveur SSH). `RecordId` est le numéro d'ordre de l'événement dans son journal, et `TimeCreated` l'heure à laquelle il s'est produit.

Pour un humain, le texte de l'événement est plus agréable. Pour un script, l'objet est bien plus commode : pas besoin de découper une phrase pour en extraire un nom.

### Un script pour faire suivre

Nous avons toutes les pièces. Assemblons-les dans un **script**, un fichier `.ps1` qui contient des commandes PowerShell. Il fera trois choses :

1. chercher les événements 4625 des cinq dernières minutes ;
2. pour chacun, fabriquer une phrase avec le compte visé, le programme et le numéro de l'événement ;
3. envoyer cette phrase à `SRV-LOGS`.

Nous rangerons le script dans un dossier `C:\Scripts`. Pour l'écrire sans éditeur, nous passons son texte à `Set-Content` entre `@'` et `'@` : c'est une chaîne de plusieurs lignes, que PowerShell recopie telle quelle dans le fichier, sans rien interpréter. Tapez la première ligne, puis les suivantes : PowerShell affiche `>>` tant que la chaîne n'est pas refermée. `Test-Path`, pour finir, vérifie que le fichier existe bien.

```powershell
PS C:\Users\Administrator> New-Item -ItemType Directory C:\Scripts | Out-Null
PS C:\Users\Administrator> Set-Content C:\Scripts\Transfert-Echecs.ps1 -Value @'
>> $depuis = (Get-Date).AddMinutes(-5)
>> $echecs = Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4625; StartTime=$depuis} -ErrorAction SilentlyContinue
>> foreach ($e in $echecs) {
>>     $compte = $e.Properties[5].Value
>>     $processus = Split-Path -Leaf $e.Properties[18].Value
>>     $texte = "Echec de connexion pour $compte via $processus (evenement $($e.RecordId))"
>>     Send-SyslogMessage -Server 192.168.50.10 -Facility authpriv -Severity Warning -Timestamp $e.TimeCreated -MessageID $e.Id -Message $texte
>> }
>> '@
PS C:\Users\Administrator> Test-Path C:\Scripts\Transfert-Echecs.ps1
True
```

Relisons ce script ligne à ligne :

- `$depuis` contient l'heure qu'il était il y a cinq minutes : `Get-Date` donne l'heure actuelle, et `AddMinutes(-5)` recule de cinq minutes ;
- `Get-WinEvent -FilterHashtable` fait le tri directement dans le journal : journal `Security`, numéro 4625, à partir de `$depuis`. `-ErrorAction SilentlyContinue` lui demande de se taire s'il ne trouve rien, ce qui sera le cas le plus courant ;
- `foreach` répète le bloc entre accolades pour chaque événement trouvé, rangé à tour de rôle dans `$e` ;
- `$compte` et `$processus` récupèrent les cases 5 et 18. `Split-Path -Leaf` ne garde que le dernier morceau du chemin : `sshd.exe` au lieu de `C:\Windows\System32\OpenSSH\sshd.exe` ;
- `$texte` assemble la phrase. Entre guillemets doubles, PowerShell remplace les variables par leur valeur ; `$($e.RecordId)` est la façon d'y glisser une case d'un objet ;
- enfin, `Send-SyslogMessage` envoie la phrase, avec quatre réglages nouveaux pour nous.

Ces quatre réglages méritent qu'on s'y arrête :

- `-Facility authpriv` : la catégorie des messages de sécurité, celle qu'utilise `sshd` sur Linux. Un échec de connexion est une affaire de sécurité ;
- `-Severity Warning` : un échec isolé n'est pas une catastrophe, mais il mérite l'attention ;
- `-Timestamp $e.TimeCreated` : l'horodatage du message sera l'heure de **l'événement**, et non l'heure de l'envoi. Notre script passera après coup ; il serait trompeur de dater l'échec du moment où on en parle ;
- `-MessageID $e.Id` : le champ MSGID du message portera le numéro de l'événement, 4625. Ce champ de la RFC 5424 est fait pour ça : dire de quel genre de message il s'agit, en un mot, pour qu'un programme puisse trier sans lire le texte.

Lançons le script à la main. L'opérateur `&` demande à PowerShell d'exécuter ce qui suit :

```powershell
PS C:\Users\Administrator> & C:\Scripts\Transfert-Echecs.ps1
PS C:\Users\Administrator> $?
True
```

Pas d'erreur, et `$?` vaut `True`. Et sur `SRV-LOGS` ? Cherchons le nom du script dans le fichier `syslog` :

```console
root@srv-logs:~# grep -c Transfert /var/log/syslog
0
```

Zéro ligne ! Le message serait-il perdu ? Non : souvenez-vous des règles d'Ubuntu, que nous avons lues au chapitre 3.

```console
root@srv-logs:~# grep authpriv /etc/rsyslog.d/50-default.conf
auth,authpriv.*			/var/log/auth.log
*.*;auth,authpriv.none		-/var/log/syslog
#	auth,authpriv.none;\
#	auth,authpriv.none;\
root@srv-logs:~# tail -n 1 /var/log/auth.log
Dec 23 18:07:39 SRV-FICHIERS.mirabelle.lan Transfert-Echecs.ps1[5140] Echec de connexion pour Administrator via sshd.exe (evenement 1025)
```

La première règle range la catégorie `authpriv` dans `/var/log/auth.log`, et la deuxième l'exclut (`authpriv.none`) du fichier `syslog`. Notre message a donc rejoint les journaux de sécurité de Linux, à côté de ceux de `sshd`, exactement là où un administrateur ira les chercher. Remarquez aussi deux détails de cette ligne :

- l'heure est celle de l'échec, grâce à `-Timestamp` ;
- le programme n'est plus `PowerShell` mais `Transfert-Echecs.ps1` : quand la commande est appelée depuis un script, Posh-SYSLOG prend le nom du script comme APP-NAME. Pratique pour savoir qui parle.

### Un script qui tourne tout seul

Il reste un détail : nous ne voulons pas lancer ce script à la main toutes les cinq minutes. Windows a pour cela le **Planificateur de tâches**, l'équivalent de `cron` sur Linux. Une tâche planifiée se décrit en trois morceaux :

- une **action** : ce qu'il faut lancer. Ici `pwsh.exe`, PowerShell 7, avec en argument le chemin de notre script (`-File`). `-NoProfile` lui évite de charger les réglages personnels d'un utilisateur ;
- un **déclencheur** : quand le lancer. Une première fois dans une minute (`-Once -At`), puis toutes les cinq minutes (`-RepetitionInterval`) ;
- un **compte** : sous quelle identité le lancer. `SYSTEM`, le compte de Windows lui-même, qui a le droit de lire le journal `Security` et n'a besoin de personne pour ouvrir une session.

```powershell
PS C:\Users\Administrator> $action = New-ScheduledTaskAction -Execute 'pwsh.exe' -Argument '-NoProfile -File C:\Scripts\Transfert-Echecs.ps1'
PS C:\Users\Administrator> $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)
PS C:\Users\Administrator> Register-ScheduledTask -TaskName 'Transfert-Echecs' -Action $action -Trigger $trigger -User 'SYSTEM'
TaskPath TaskName         State
-------- --------         -----
\        Transfert-Echecs Ready
```

La tâche est enregistrée, à la racine (`\`) de la bibliothèque des tâches, et prête (`Ready`). Demandons-lui des nouvelles :

```powershell
PS C:\Users\Administrator> Get-ScheduledTask -TaskName Transfert-Echecs | Get-ScheduledTaskInfo
TaskName           : Transfert-Echecs
TaskPath           : \
LastRunTime        :
LastTaskResult     : 267011
NextRunTime        : 12/23/2026 6:08:40 PM
NumberOfMissedRuns : 0
```

`NextRunTime` annonce le premier lancement, dans une minute. `LastTaskResult` affiche un drôle de nombre, 267011 : c'est un code de Windows qui signifie « la tâche n'a encore jamais été lancée ». Profitons de cette minute pour qu'un intrus tente sa chance une nouvelle fois :

```console
root@pc-admin:~# sshpass -p encore ssh -o StrictHostKeyChecking=no Administrator@srv-fichiers hostname
Permission denied, please try again.
```

Patientons un peu, puis regardons ce qui est arrivé dans `auth.log` :

```console
root@srv-logs:~# grep Transfert /var/log/auth.log
Dec 23 18:07:39 SRV-FICHIERS.mirabelle.lan Transfert-Echecs.ps1[5140] Echec de connexion pour Administrator via sshd.exe (evenement 1025)
Dec 23 18:07:40 SRV-FICHIERS.mirabelle.lan Transfert-Echecs.ps1[5148] Echec de connexion pour Administrator via sshd.exe (evenement 1029)
Dec 23 18:07:39 SRV-FICHIERS.mirabelle.lan Transfert-Echecs.ps1[5148] Echec de connexion pour Administrator via sshd.exe (evenement 1025)
```

Trois lignes. La première est celle de notre lancement à la main. Les deux suivantes viennent de la tâche, avec un autre numéro de processus : l'échec que nous venons de provoquer, et... de nouveau l'échec d'avant, avec le même numéro d'événement que la première ligne !

::: question
Mais pourquoi le même échec est-il envoyé deux fois ?
:::

Parce que notre script ne retient rien d'une fois sur l'autre. Il envoie tout ce qui s'est passé dans les cinq dernières minutes, et notre lancement à la main remontait à moins de cinq minutes. Ce défaut ne se limite pas à ce premier tour : si la tâche est lancée un peu en retard, deux tours se chevauchent, et un événement part deux fois ; si elle saute un tour, un événement n'est jamais envoyé. Nous corrigerons cela dans le TP du prochain chapitre, en apprenant au script à se souvenir du dernier événement envoyé.

La tâche, elle, a bien tourné :

```powershell
PS C:\Users\Administrator> Get-ScheduledTask -TaskName Transfert-Echecs | Get-ScheduledTaskInfo
TaskName           : Transfert-Echecs
TaskPath           : \
LastRunTime        : 12/23/2026 6:08:40 PM
LastTaskResult     : 0
NextRunTime        : 12/23/2026 6:13:40 PM
NumberOfMissedRuns : 0
```

`LastTaskResult` vaut maintenant 0 : tout s'est bien passé. Et ce numéro de processus, dans `auth.log` ? Le Planificateur de tâches tient son propre journal, et y note chaque lancement :

```powershell
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-TaskScheduler/Operational'; Id=129} -MaxEvents 1 | Format-List TimeCreated,Id,Message
TimeCreated : 12/23/2026 6:08:40 PM
Id          : 129
Message     : Task Scheduler launch task "\Transfert-Echecs" ; instance "pwsh.exe"  with process ID 5148.
```

L'événement 129 donne le numéro du processus `pwsh.exe` lancé par la tâche : c'est le PROCID de la ligne reçue par `SRV-LOGS`. Le journal de Windows et celui de Linux racontent la même histoire, chacun avec ses mots.

::: question
Mais j'ai entendu dire que Windows refusait de lancer les scripts PowerShell ! Pourquoi le nôtre a-t-il tourné ?
:::

Windows a en effet une **stratégie d'exécution**, qui décide quels scripts PowerShell ont le droit de tourner :

```powershell
PS C:\Users\Administrator> Get-ExecutionPolicy
RemoteSigned
PS C:\Users\Administrator> Get-ExecutionPolicy -List
        Scope ExecutionPolicy
        ----- ---------------
MachinePolicy       Undefined
   UserPolicy       Undefined
      Process       Undefined
  CurrentUser       Undefined
 LocalMachine    RemoteSigned
```

À l'installation, PowerShell 7 choisit `RemoteSigned` pour toute la machine : un script écrit sur la machine elle-même peut tourner librement, mais un script venu d'Internet doit être **signé** par son auteur. Le nôtre a été écrit sur place, il passe. La liste montre tous les endroits où cette stratégie peut être réglée, du plus prioritaire au moins prioritaire : par une stratégie de groupe (`MachinePolicy` et `UserPolicy`), pour le PowerShell en cours, pour l'utilisateur, et enfin pour toute la machine. Le premier qui n'est pas `Undefined` gagne : ici, le dernier de la liste.

### Le message de la tâche, sur le fil

Dernière vérification : regardons un message de la tâche tel qu'il voyage. Reposons le micro sur `SRV-LOGS` :

```console
root@srv-logs:~# tcpdump -n -A -c 1 -i eth0 udp port 514 and host 192.168.50.30 > /tmp/windows.txt 2>/dev/null &
[1] 65
```

Un dernier échec, pour que la tâche ait quelque chose à dire :

```console
root@pc-admin:~# sshpass -p toujours ssh -o StrictHostKeyChecking=no Administrator@srv-fichiers hostname
Permission denied, please try again.
```

Et attendons le lancement suivant, au plus cinq minutes. Le journal du Planificateur nous dira quand il a eu lieu, et sous quel numéro de processus :

```powershell
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-TaskScheduler/Operational'; Id=129} -MaxEvents 1 | Format-List TimeCreated,Id,Message
TimeCreated : 12/23/2026 6:13:40 PM
Id          : 129
Message     : Task Scheduler launch task "\Transfert-Echecs" ; instance "pwsh.exe"  with process ID 5152.
```

Un nouveau `pwsh.exe`, avec un nouveau numéro. Voyons ce que le micro a entendu :

```console
root@srv-logs:~# cat /tmp/windows.txt
18:13:40.518589 IP 192.168.50.30.53390 > 192.168.50.10.514: SYSLOG authpriv.warning, length: 166
E....m....wD..2...2
......-><84>1 2026-12-23T18:09:10.523000+00:00 SRV-FICHIERS.mirabelle.lan Transfert-Echecs.ps1 5152 4625 - Echec de connexion pour Administrator via sshd.exe (evenement 1038)
[1]+  Done                    tcpdump -n -A -c 1 -i eth0 udp port 514 and host 192.168.50.30 > /tmp/windows.txt 2>/dev/null
```

Tout ce que nous avons réglé se lit dans ce datagramme :

- `<84>` : catégorie `authpriv` (10) fois 8, plus la gravité `Warning` (4) : 84. `tcpdump` le traduit pour nous, `authpriv.warning` ;
- l'horodatage est celui de l'échec, plusieurs minutes **avant** l'heure de la capture, affichée par `tcpdump` au début de la ligne ;
- le HOSTNAME est le nom complet de la machine, l'APP-NAME le nom du script, le PROCID le processus que le Planificateur vient d'annoncer ;
- `4625` occupe le champ MSGID : un programme qui trie les messages sait, sans lire le texte, qu'il s'agit d'un échec d'ouverture de session Windows ;
- le champ STRUCTURED-DATA reste vide (`-`), puis vient notre phrase.

`SRV-FICHIERS` fait désormais suivre ses échecs de connexion, toute seule, toutes les cinq minutes. Le poste `PC-COMPTA` attendra le TP du prochain chapitre.

::: summary
- Windows ne sait pas envoyer ses journaux à un serveur syslog. Le module **Posh-SYSLOG** apporte une commande PowerShell pour le faire : **`Send-SyslogMessage`**.
- Un module est un **dossier** (manifeste `.psd1`, module `.psm1`, fonctions). PowerShell le trouve s'il est rangé dans un des dossiers de **`$env:PSModulePath`** ; `C:\Program Files\PowerShell\Modules` le rend visible de tous les comptes.
- `Send-SyslogMessage -Server … -Message … -Severity … -Facility …` envoie un message en **RFC 5424** et en UDP. Les noms permis pour la gravité et la catégorie sont des **énumérations** qui reprennent les nombres de la norme (`Informational` et non `info`).
- Le champ **HOSTNAME** suit l'ordre de la RFC 5424 : le nom complet si la carte réseau connaît son suffixe DNS (`Set-DnsClient -ConnectionSpecificSuffix`), sinon l'adresse IP fixe. **APP-NAME** est `PowerShell`, ou le nom du script appelant ; **PROCID** est le numéro du processus (`$PID`).
- `-Verbose` raconte le travail de la commande, PRI compris.
- Un événement Windows est un **objet** : `Get-WinEvent` le range dans une variable, et ses cases (`Properties`, `RecordId`, `TimeCreated`, `Id`) se lisent sans découper de texte.
- `-Timestamp` date le message de l'heure de l'**événement**, `-MessageID` remplit le champ MSGID.
- Une **tâche planifiée** (`New-ScheduledTaskAction`, `New-ScheduledTaskTrigger`, `Register-ScheduledTask`) lance le script toute seule. `Get-ScheduledTaskInfo` donne son dernier résultat, et l'événement 129 du Planificateur le numéro de processus lancé.
- Un script qui envoie « les cinq dernières minutes » peut envoyer un événement deux fois, ou jamais. Le TP du prochain chapitre corrigera ce défaut.
:::

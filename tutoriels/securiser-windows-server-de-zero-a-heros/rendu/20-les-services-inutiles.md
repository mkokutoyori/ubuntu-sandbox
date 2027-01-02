## Les services inutiles

Le serveur est à jour, son antivirus est réveillé. Il reste un défaut plus discret : il en fait trop. Il cherche des manettes Bluetooth dans une salle sans fenêtre, il télécharge des cartes routières pour un ordinateur qui ne bouge jamais, et il attend depuis des années qu'on lui demande d'imprimer.

Un programme qui tourne occupe de la mémoire, ce qui n'est pas bien grave. Mais il a aussi des failles, comme tous les programmes, et cela l'est davantage. La mise à jour bouche le trou une fois qu'il est connu. **Arrêter ce qui ne sert pas** bouche aussi ceux que personne n'a encore trouvés.

### Qu'est-ce qu'un service ?

Un **service** est un programme qui tourne sans fenêtre et sans attendre qu'on ouvre une session. Celui qui partage les fichiers répond à Marie à 7 heures du matin, alors que personne n'est devant le serveur. Combien en avons-nous ?

```powershell
PS C:\Users\Administrator> Get-Service | Group-Object Status | Format-Table Name,Count
Name    Count
----    -----
Stopped    34
Running    50
```

Une cinquantaine de programmes au travail, sur une machine où personne n'est assis. Vous en connaissez une dizaine. Prenons-en un que nous n'avons jamais croisé :

```powershell
PS C:\Users\Administrator> Get-Service Spooler | Format-List Name,DisplayName,Description,Status,StartType,UserName,BinaryPathName
Name           : Spooler
DisplayName    : Print Spooler
Description    : This service spools print jobs and handles interaction with the printer. If you turn off this service, you can't print or see your printers.
Status         : Running
StartType      : Automatic
UserName       : LocalSystem
BinaryPathName : C:\Windows\System32\spoolsv.exe
```

Quatre lignes méritent votre attention :

| Ligne | Question |
|-------|----------|
| `Status` | tourne-t-il **en ce moment** ? |
| `StartType` | que fera-t-il **au prochain démarrage** ? |
| `UserName` | avec les droits de **qui** ? |
| `BinaryPathName` | quel **programme** se cache derrière ? |

Les deux premières se confondent facilement. Elles sont pourtant indépendantes, comme la lampe et la minuterie : on peut éteindre la lampe ce soir et la voir se rallumer demain matin. `StartType` peut valoir :

- `Automatic` : démarre avec Windows ;
- `Manual` : démarre si quelqu'un, ou un autre service, le demande ;
- `Disabled` : ne démarre pas, même si on le demande.

### Au nom de qui ?

Un programme lancé par Marie a les droits de Marie. Mais un service, personne ne l'a lancé. Il lui faut quand même un compte :

```powershell
PS C:\Users\Administrator> Get-Service | Where-Object Status -eq Running | Group-Object UserName | Format-Table Name,Count
Name                        Count
----                        -----
LocalSystem                    28
NT AUTHORITY\LocalService      13
NT AUTHORITY\NetworkService     9
```

Windows possède trois comptes prévus pour cela, sans mot de passe à retenir ni session à ouvrir :

| Compte | Sur la machine | Sur le réseau |
|--------|----------------|---------------|
| `LocalSystem` | tout, plus qu'un administrateur | se présente comme l'ordinateur |
| `NetworkService` | à peu près un utilisateur ordinaire | se présente comme l'ordinateur |
| `LocalService` | à peu près un utilisateur ordinaire | anonyme |

`LocalSystem` est l'ancien nom de `NT AUTHORITY\SYSTEM`, que nous avons rencontré plusieurs fois. Plus de la moitié de nos services tournent sous ce compte. Celui qui trouve une faille dans l'un d'eux ne gagne pas les droits d'un employé : il gagne la machine.

### L'histoire du spouleur

Le `Spooler` (« spouleur » en français) range les documents dans la file d'attente de l'imprimante. Il existe depuis les années 1990, il démarre avec Windows, et il tourne en `LocalSystem`.

En juin 2021, des chercheurs publient par erreur la recette d'une faille de ce service. On la baptise **PrintNightmare**, le cauchemar de l'impression. N'importe quel utilisateur, même le stagiaire, pouvait demander au spouleur d'installer un pilote d'imprimante. Le pilote était un programme à lui, et le spouleur l'exécutait avec ses propres droits. Le tour était joué, y compris **à travers le réseau**.

Pendant les jours qui ont précédé le correctif, le conseil tenait en une phrase : arrêtez le spouleur partout où l'on n'imprime pas. Ceux qui l'avaient fait des mois plus tôt ont lu la nouvelle en buvant leur café.

Personne n'imprime depuis `SRV-ARPEGE`. Il n'a même pas d'imprimante.

### Avant de couper

::: question
Alors on coupe tout ce qu'on ne connaît pas ?
:::

Surtout pas. Essayons d'arrêter un service dont le nom ne dit rien :

```powershell
PS C:\Users\Administrator> Stop-Service RpcSs
Stop-Service: Cannot stop service 'Remote Procedure Call (RPC) (RpcSs)' because it has dependent services. It can only be stopped if the Force flag is set.
PS C:\Users\Administrator> Get-Service RpcSs -DependentServices | Measure-Object | Select-Object Count
Count
-----
   17
PS C:\Users\Administrator> (Get-Service Spooler).DependentServices.Count
0
```

Dix-sept services s'appuient sur celui-là. Windows nous retient, et il précise comment lui forcer la main. Le jour où vous lirez « use the Force flag », demandez-vous d'abord ce que ces dix-sept-là font pour vous.

Le spouleur, lui, ne porte personne : zéro dépendant.

La règle tient en trois temps :

1. **chercher** à quoi sert le service, dans sa description puis dans la documentation de Microsoft ;
2. **noter** l'état actuel, pour savoir revenir en arrière ;
3. **couper**, puis vérifier que tout le monde travaille encore.

Le deuxième temps ne coûte rien, et c'est toujours lui qu'on oublie :

```powershell
PS C:\Users\Administrator> Get-Service | Select-Object Name,Status,StartType,UserName,BinaryPathName | Export-Csv C:\Administration\services-avant.csv
PS C:\Users\Administrator> Import-Csv C:\Administration\services-avant.csv | Where-Object Name -eq Spooler
Name           : Spooler
Status         : Running
StartType      : Automatic
UserName       : LocalSystem
BinaryPathName : C:\Windows\System32\spoolsv.exe
```

`Export-Csv` range le tableau dans un fichier, `Import-Csv` le relit. Nous venons de prendre la photo du serveur avant travaux.

### Couper le spouleur

```powershell
PS C:\Users\Administrator> Stop-Service Spooler
PS C:\Users\Administrator> Set-Service Spooler -StartupType Disabled
PS C:\Users\Administrator> Get-Service Spooler | Format-Table Name,Status,StartType
Name     Status StartType
----     ------ ---------
Spooler Stopped  Disabled
PS C:\Users\Administrator> net start Spooler
The service cannot be started, either because it is disabled or because
it has no enabled devices associated with it.

More help is available by typing NET HELPMSG 3521.
```

`Stop-Service` éteint la lampe, `Set-Service -StartupType Disabled` débranche la minuterie. Il faut **les deux** : le premier seul ne tient que jusqu'au redémarrage, le second seul laisse tourner le programme jusque-là. La dernière commande vérifie qu'on ne peut plus le rallumer par mégarde.

Le journal système garde la trace de chaque geste :

```powershell
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='System';Id=7036,7040} -MaxEvents 2 | Format-List Id,Message
Id      : 7040
Message : The start type of the Print Spooler service was changed from auto start to disabled.

Id      : 7036
Message : The Print Spooler service entered the stopped state.
```

L'événement **7036** note qu'un service a changé d'état, le **7040** qu'on a changé son mode de démarrage. Le jour où vous en trouverez un que vous n'avez pas fait, posez des questions. Couper l'antivirus ou la journalisation est l'un des premiers gestes d'un intrus.

### Et les autres ?

Microsoft a publié une liste de tous les services de Windows Server, avec un avis pour chacun :

| Avis | Ce qu'il faut en comprendre |
|------|-----------------------------|
| *Should be disabled* | à couper ; sur Server 2022, c'est déjà fait |
| *OK to disable* | à couper si vous n'en avez pas l'usage |
| *Do not disable* | n'y touchez pas |
| *No guidance* | Microsoft ne s'engage pas ; dans le doute, laissez |

Cherchez « disabling system services Windows Server » pour la trouver. Voici ceux de la deuxième catégorie dont un serveur de fichiers n'a que faire :

```powershell
PS C:\Users\Administrator> $inutiles = 'AudioSrv','AudioEndpointBuilder','bthserv','lfsvc','MapsBroker','PcaSvc','PrintNotify','SharedAccess','ShellHWDetection','wisvc','wlidsvc','WpnService'
PS C:\Users\Administrator> Get-Service $inutiles | Format-Table Name,DisplayName,Status,StartType
Name                 DisplayName                                Status StartType
----                 -----------                                ------ ---------
AudioSrv             Windows Audio                             Stopped    Manual
AudioEndpointBuilder Windows Audio Endpoint Builder            Stopped    Manual
bthserv              Bluetooth Support Service                 Stopped    Manual
lfsvc                Geolocation Service                       Stopped    Manual
MapsBroker           Downloaded Maps Manager                   Running Automatic
PcaSvc               Program Compatibility Assistant Service   Running Automatic
PrintNotify          Printer Extensions and Notifications      Stopped    Manual
SharedAccess         Internet Connection Sharing (ICS)         Stopped    Manual
ShellHWDetection     Shell Hardware Detection                  Running Automatic
wisvc                Windows Insider Service                   Stopped    Manual
wlidsvc              Microsoft Account Sign-in Assistant       Stopped    Manual
WpnService           Windows Push Notifications System Service Running Automatic
```

Du son, du Bluetooth, de la géolocalisation, des cartes, des notifications… C'est l'héritage de Windows pour particuliers. La plupart dormaient déjà. Un service en `Manual` peut pourtant être réveillé par un programme ; en `Disabled`, il ne le peut plus.

```powershell
PS C:\Users\Administrator> Get-Service $inutiles | Where-Object Status -eq Running | Stop-Service
PS C:\Users\Administrator> Get-Service $inutiles | Set-Service -StartupType Disabled
PS C:\Users\Administrator> Get-Service $inutiles | Group-Object Status,StartType | Format-Table Name,Count
Name              Count
----              -----
Stopped, Disabled    12
```

`Set-Service` et `Stop-Service` acceptent des objets par le pipeline : douze services d'un coup, sans une boucle.

::: warning
Une liste trouvée dans un livre, celui-ci compris, n'est pas faite pour **votre** serveur. `SharedAccess` partage une connexion Internet : inutile ici, indispensable sur la machine qui s'en sert. Relisez chaque nom avant de valider.
:::

### Vérifier, et savoir revenir

Troisième temps : le serveur fait-il toujours son travail ? Nous avons un inventaire des ports depuis le chapitre 16, profitons-en :

```powershell
PS C:\Users\Administrator> Compare-Object (Get-Content C:\Administration\ports.txt) (C:\Administration\ports.ps1)
InputObject SideIndicator
----------- -------------
spoolsv     <=
```

Une seule ligne, et la flèche pointe vers la photo : `spoolsv` y était, et n'y est plus. C'est le programme du spouleur, celui qui tenait le 49668, l'un des six numéros étranges du chapitre 15. Un service arrêté, une porte de moins, sans toucher au pare-feu : voilà la surface d'attaque qui rétrécit. Toutes les autres portes sont à leur place. Et le partage de Marie ?

```console
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'marie%Trois-cafes-sans-sucre!' -c 'ls'
  .                                   D        0  Tue Jan  5 12:00:00 2027
  ..                                  D        0  Tue Jan  5 12:00:00 2027
  Archives                            D        0  Mon Dec 21 11:41:44 2026
  clients.csv                         A       94  Mon Dec 21 08:10:00 2026

		26214400 blocks of size 4096. 26163247 blocks available
```

Tout va bien. Un peu plus tard, pourtant, le technicien se plaint : quand il branche une clé USB sur le serveur, Windows ne lui propose plus rien. C'était le travail de `ShellHWDetection`. Vous pourriez lui répondre qu'on ne branche pas de clé USB sur un serveur. Vous pouvez aussi montrer que vous avez pris une photo :

```powershell
PS C:\Users\Administrator> Import-Csv C:\Administration\services-avant.csv | Where-Object Name -eq ShellHWDetection | ForEach-Object {
>>   Set-Service $_.Name -StartupType $_.StartType -Status $_.Status
>> }
PS C:\Users\Administrator> Get-Service ShellHWDetection | Format-Table Name,Status,StartType
Name              Status StartType
----              ------ ---------
ShellHWDetection Running Automatic
```

On relit la photo, on garde la ligne qui nous intéresse, et on rend au service l'état qu'il avait. Pas besoin de se souvenir, ni de deviner.

### Le programme du fournisseur

Tous les services ne viennent pas de Microsoft. Un fournisseur propose au cabinet un logiciel qui copie les dossiers la nuit. Sa notice demande de créer un service. Nous n'avons pas ce programme sous la main ; `snmptrap.exe`, un vrai service livré avec Windows, jouera son rôle pour la démonstration.

L'installateur a bien fait les choses : il a protégé son dossier, où les utilisateurs ne peuvent que lire.

```powershell
PS C:\Users\Administrator> mkdir "C:\Outils Cabinet\copie nuit" | Out-Null
PS C:\Users\Administrator> Copy-Item C:\Windows\System32\snmptrap.exe "C:\Outils Cabinet\copie nuit\copie.exe"
PS C:\Users\Administrator> icacls "C:\Outils Cabinet\copie nuit" /inheritance:r /grant "Administrators:(OI)(CI)F" "SYSTEM:(OI)(CI)F" "Users:(OI)(CI)RX"
processed file: C:\Outils Cabinet\copie nuit
Successfully processed 1 files; Failed processing 0 files
PS C:\Users\Administrator> New-Service -Name CopieNuit -DisplayName "Copie de nuit" -BinaryPathName "C:\Outils Cabinet\copie nuit\copie.exe" -StartupType Automatic
Status   Name               DisplayName
------   ----               -----------
Stopped  CopieNuit          Copie de nuit
PS C:\Users\Administrator> Start-Service CopieNuit
PS C:\Users\Administrator> Get-Process copie -IncludeUserName | Format-List Name,Path,UserName
Name     : copie
Path     : C:\Outils Cabinet\copie nuit\copie.exe
UserName : NT AUTHORITY\SYSTEM
```

Le service tourne, en `SYSTEM`, depuis `C:\Outils Cabinet\copie nuit\copie.exe`. Lisez bien ce chemin. Quelque chose y manque.

Julien, qui a découvert le mot « pirate » le mois dernier, a une session sur le serveur et un après-midi devant lui. Il voudrait que son programme à lui s'exécute à la place du vrai :

```powershell
PS C:\Users\julien> Copy-Item C:\Windows\System32\snmptrap.exe "C:\Outils Cabinet\copie nuit\copie.exe"
Copy-Item: Access to the path 'C:\Outils Cabinet\copie nuit\copie.exe' is denied.
PS C:\Users\julien> Copy-Item C:\Windows\System32\snmptrap.exe C:\Outils.exe
Copy-Item: Access to the path 'C:\Outils.exe' is denied.
PS C:\Users\julien> Copy-Item C:\Windows\System32\snmptrap.exe "C:\Outils Cabinet\copie.exe"
PS C:\Users\julien> Get-ChildItem "C:\Outils Cabinet"
    Directory: C:\Outils Cabinet

Mode                 LastWriteTime         Length Name
----                 -------------         ------ ----
d----            1/5/2027 12:00 PM                copie nuit
-a---          12/21/2026  8:10 AM          16896 copie.exe
PS C:\Users\julien> Restart-Service CopieNuit
Restart-Service: Service 'Copie de nuit (CopieNuit)' cannot be stopped due to the following error: Cannot open 'CopieNuit' service on computer '.'.
```

Remplacer le programme : refusé. Déposer un fichier à la racine du disque : refusé. Déposer un `copie.exe` un étage plus haut, dans `C:\Outils Cabinet` : **accepté**. Redémarrer le service pour en profiter : refusé. Il n'en a pas besoin. Il suffit d'attendre que quelqu'un redémarre le serveur, et ce quelqu'un, c'est vous.

```powershell
PS C:\Users\Administrator> shutdown /r /t 0 /d p:4:1 /c "Redemarrage mensuel"
```

```powershell
PS C:\Users\Administrator> Get-Process copie -IncludeUserName | Format-List Name,Path,UserName
Name     : copie
Path     : C:\Outils Cabinet\copie.exe
UserName : NT AUTHORITY\SYSTEM
```

Le service `CopieNuit` a démarré le programme **de Julien**, avec les droits de **SYSTEM**.

::: question
Mais le chemin du service est toujours le bon ! Comment Windows a-t-il pu se tromper de fichier ?
:::

Le chemin contient des espaces, et rien ne dit où il s'arrête. `Cabinet\copie nuit\copie.exe` pourrait être la suite du nom, ou bien l'argument d'un programme nommé `C:\Outils`. Windows essaie donc, dans l'ordre :

1. `C:\Outils.exe`
2. `C:\Outils Cabinet\copie.exe`
3. `C:\Outils Cabinet\copie nuit\copie.exe`

Il prend le **premier qui existe**. C'est le même malentendu qu'avec « Vends lit pour enfant en bois » : sans ponctuation, chacun coupe la phrase où il veut. La ponctuation, ici, ce sont les guillemets.

### Boucher le trou

Commençons par chercher tous les services dans ce cas : un chemin sans guillemets, avec un espace avant `.exe`.

```powershell
PS C:\Users\Administrator> Get-CimInstance Win32_Service | Where-Object PathName -match '^[^"]* [^"]*\.exe' | Format-List Name,PathName,StartName,StartMode
Name      : CopieNuit
PathName  : C:\Outils Cabinet\copie nuit\copie.exe
StartName : LocalSystem
StartMode : Auto
```

Il n'y en a qu'un, le nôtre. Les services de Microsoft dont le chemin contient un espace ont tous leurs guillemets. Ceux des éditeurs, beaucoup moins souvent : gardez cette commande, elle vous servira. Réparons :

```powershell
PS C:\Users\Administrator> sc.exe config CopieNuit binPath= '"C:\Outils Cabinet\copie nuit\copie.exe"'
[SC] ChangeServiceConfig SUCCESS
PS C:\Users\Administrator> sc.exe qc CopieNuit
[SC] QueryServiceConfig SUCCESS

SERVICE_NAME: CopieNuit
        TYPE               : 10  WIN32_OWN_PROCESS
        START_TYPE         : 2   AUTO_START
        ERROR_CONTROL      : 1   NORMAL
        BINARY_PATH_NAME   : "C:\Outils Cabinet\copie nuit\copie.exe"
        LOAD_ORDER_GROUP   :
        TAG                : 0
        DISPLAY_NAME       : Copie de nuit
        DEPENDENCIES       :
        SERVICE_START_NAME : LocalSystem
```

Attention à la syntaxe de `sc.exe`, qui date d'un autre siècle : l'espace **après** `binPath=` est obligatoire. Et sous PowerShell, les apostrophes autour préservent les guillemets.

Débarrassons-nous ensuite de l'intrus :

```powershell
PS C:\Users\Administrator> Remove-Item "C:\Outils Cabinet\copie.exe"
Remove-Item: Cannot remove item C:\Outils Cabinet\copie.exe: Access to the path 'C:\Outils Cabinet\copie.exe' is denied.
PS C:\Users\Administrator> Stop-Service CopieNuit
PS C:\Users\Administrator> Remove-Item "C:\Outils Cabinet\copie.exe"
PS C:\Users\Administrator> Start-Service CopieNuit
PS C:\Users\Administrator> (Get-Process copie).Path
C:\Outils Cabinet\copie nuit\copie.exe
```

Windows refuse d'effacer un programme en train de tourner. On arrête le service, on efface, on redémarre, et cette fois c'est le bon.

Est-ce fini ? Non. Les guillemets ont fermé **ce** passage, mais Julien peut toujours écrire dans `C:\Outils Cabinet`. Un dossier créé à la racine de `C:` donne par défaut aux utilisateurs connectés le droit d'y modifier. C'est ce droit, le vrai défaut.

```powershell
PS C:\Users\Administrator> icacls "C:\Outils Cabinet" /inheritance:r /grant "Administrators:(OI)(CI)F" "SYSTEM:(OI)(CI)F" "Users:(OI)(CI)RX"
processed file: C:\Outils Cabinet
Successfully processed 1 files; Failed processing 0 files
PS C:\Users\Administrator> icacls "C:\Outils Cabinet"
C:\Outils Cabinet BUILTIN\Administrators:(OI)(CI)(F)
                  NT AUTHORITY\SYSTEM:(OI)(CI)(F)
                  BUILTIN\Users:(OI)(CI)(RX)

Successfully processed 1 files; Failed processing 0 files
```

::: info
C'est pour cette raison que les programmes s'installent dans `C:\Program Files` : les utilisateurs n'y ont que la lecture. Un logiciel qui tient à s'installer dans `C:\MonLogiciel` se fait remarquer dès le premier jour.
:::

### Moins de droits

Dernière question : pourquoi une copie de fichiers aurait-elle tous les pouvoirs sur la machine ? Parce que `LocalSystem` est la valeur par défaut, et que personne n'a demandé mieux.

```powershell
PS C:\Users\Administrator> sc.exe config CopieNuit obj= "NT AUTHORITY\LocalService"
[SC] ChangeServiceConfig SUCCESS
PS C:\Users\Administrator> Restart-Service CopieNuit
PS C:\Users\Administrator> Get-Process copie -IncludeUserName | Format-List Name,Path,UserName
Name     : copie
Path     : C:\Outils Cabinet\copie nuit\copie.exe
UserName : NT AUTHORITY\LocalService
```

Le même programme, un compte bien plus petit. Si Julien trouve un jour une autre faille, il n'y gagnera presque rien. En vrai, il faudrait donner à ce compte le droit de lire les dossiers à copier, et l'éditeur devrait vous dire lesquels. S'il répond « mettez administrateur, ça marche », vous savez ce que vaut son logiciel.

### Le journal des arrivées

```powershell
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='System';Id=7045} | Format-List Id,Message
Id      : 7045
Message : A service was installed in the system.

Service Name:  CopieNuit
Service File Name:  C:\Outils Cabinet\copie nuit\copie.exe
Service Type:  user mode service
Service Start Type:  auto start
Service Account:  LocalSystem

Id      : 7045
Message : A service was installed in the system.

Service Name:  WsusService
Service File Name:  "C:\Program Files\Update Services\Services\WsusService.exe"
Service Type:  user mode service
Service Start Type:  auto start
Service Account:  LocalSystem
```

L'événement **7045** est écrit chaque fois qu'un service est créé, avec son nom, son programme et son compte. Nous reconnaissons celui du fournisseur, et celui de WSUS, que nous avons installé au chapitre 18. Un 7045 que vous ne reconnaissez pas est l'une des alertes les plus sérieuses du journal : créer un service est le moyen le plus simple de revenir à chaque démarrage, avec tous les droits.

### Désinstaller plutôt que désactiver

Après réflexion, le cabinet ne gardera pas ce logiciel : nous fabriquerons nous-mêmes les copies, au chapitre 35. Que faire de `CopieNuit` ? Le mettre en `Disabled` serait dommage : un programme qui reste sur le disque vieillit sans mises à jour, et quelqu'un le rallumera. La désactivation convient aux services **de Windows**, qu'on ne peut pas retirer. Les autres, on les enlève :

```powershell
PS C:\Users\Administrator> Stop-Service CopieNuit
PS C:\Users\Administrator> Remove-Service CopieNuit
PS C:\Users\Administrator> Remove-Item "C:\Outils Cabinet" -Recurse
PS C:\Users\Administrator> Get-Service CopieNuit
Get-Service: Cannot find any service with service name 'CopieNuit'.
```

Et l'inventaire, pour finir. Comparons la photo d'avant et celle d'après. Une porte a disparu : nous refaisons aussi la liste des ports, sinon elle nous réclamerait `spoolsv` à chaque contrôle :

```powershell
PS C:\Users\Administrator> Get-Service | Select-Object Name,Status,StartType,UserName,BinaryPathName | Export-Csv C:\Administration\services.csv
PS C:\Users\Administrator> C:\Administration\ports.ps1 | Set-Content C:\Administration\ports.txt
PS C:\Users\Administrator> Compare-Object (Import-Csv C:\Administration\services-avant.csv) (Import-Csv C:\Administration\services.csv) -Property Name,StartType | Where-Object SideIndicator -eq '=>' | Sort-Object Name
Name                 StartType SideIndicator
----                 --------- -------------
AudioEndpointBuilder Disabled  =>
AudioSrv             Disabled  =>
bthserv              Disabled  =>
lfsvc                Disabled  =>
MapsBroker           Disabled  =>
PcaSvc               Disabled  =>
PrintNotify          Disabled  =>
SharedAccess         Disabled  =>
Spooler              Disabled  =>
wisvc                Disabled  =>
wlidsvc              Disabled  =>
WpnService           Disabled  =>
```

Douze services de moins, tous choisis, et `services.csv` rejoint `regles.txt` et un `ports.txt` remis à jour dans `C:\Administration`. Le jour où un service apparaîtra, vous le saurez en une commande.

### À vous de jouer

**1. Le service au nom bizarre.** Dans la liste, un collègue remarque `LanmanServer`. « LAN Man, ça date des années 1980, ça doit être un vieux truc. Je l'arrête ? » Trouvez à quoi il sert, puis prédisez : qui va vous téléphoner en premier ? Le soir, quand le cabinet est vide, faites l'essai, et remettez tout en marche.

**2. Le chemin du fax.** Un logiciel de télécopie s'est installé dans `C:\Program Files\Outil Fax`, un dossier où les utilisateurs ne peuvent pas écrire. Pour jouer l'installateur :

```powershell
PS C:\Users\Administrator> New-Service -Name Telecopie -BinaryPathName 'C:\Program Files\Outil Fax\fax.exe' -StartupType Manual | Out-Null
```

Ce service a pourtant le même défaut que celui de la copie de nuit. Faites comme si vous ne connaissiez pas son nom : retrouvez-le, corrigez-le, puis supprimez-le, puisque plus personne n'envoie de fax. Est-ce aussi grave que tout à l'heure ?

### Correction

**1. Le service au nom bizarre.** Son nom est vieux, mais sa description est claire :

```powershell
PS C:\Users\Administrator> Get-Service LanmanServer | Format-List Name,DisplayName,Description,Status
Name        : LanmanServer
DisplayName : Server
Description : Supports file, print, and named-pipe sharing over the network for this computer. If you stop this service, these functions become unavailable. If you disable this service, any services that explicitly depend on it become unable to start.
Status      : Running
PS C:\Users\Administrator> Stop-Service LanmanServer -Force
PS C:\Users\Administrator> Get-Service LanmanServer | Format-Table Name,Status,StartType
Name          Status StartType
----          ------ ---------
LanmanServer Stopped Automatic
```

C'est le partage de fichiers. Marie serait la première à vous appeler :

```console
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'marie%Trois-cafes-sans-sucre!' -c 'ls'
do_connect: Connection to 192.168.20.10 failed (Error NT_STATUS_IO_TIMEOUT)
```

Remettons-le en marche tout de suite, et vérifions :

```powershell
PS C:\Users\Administrator> Start-Service LanmanServer
PS C:\Users\Administrator> Get-Service LanmanServer | Format-Table Name,Status,StartType
Name          Status StartType
----          ------ ---------
LanmanServer Running Automatic
PS C:\Users\Administrator> Compare-Object (Get-Content C:\Administration\ports.txt) (C:\Administration\ports.ps1)
PS C:\Users\Administrator> Get-SmbShare | Format-Table Name,Path
Name   Path
----   ----
ADMIN$ C:\Windows
C$     C:\
Compta C:\Compta
IPC$
```

Le service tourne, il démarre toujours avec Windows, la liste des ports est la même qu'avant, et les partages sont revenus tout seuls. L'erreur était de juger un service sur son nom. Chez Microsoft, les vieux noms cachent souvent les services les plus utiles, justement parce que personne n'ose plus y toucher.

**2. Le chemin du fax.** Notre recherche le trouve, et la même correction s'applique. Comme personne n'envoie plus de fax, nous l'avons ensuite supprimé :

```powershell
PS C:\Users\Administrator> Get-CimInstance Win32_Service | Where-Object PathName -match '^[^"]* [^"]*\.exe' | Format-List Name,PathName
Name     : Telecopie
PathName : C:\Program Files\Outil Fax\fax.exe
PS C:\Users\Administrator> sc.exe config Telecopie binPath= '"C:\Program Files\Outil Fax\fax.exe"'
[SC] ChangeServiceConfig SUCCESS
PS C:\Users\Administrator> Get-CimInstance Win32_Service | Where-Object PathName -match '^[^"]* [^"]*\.exe' | Measure-Object | Select-Object Count
Count
-----
    0
PS C:\Users\Administrator> Remove-Service Telecopie
```

Était-ce aussi grave ? Pas aujourd'hui. Windows essaierait `C:\Program.exe`, puis `C:\Program Files\Outil.exe`, et Julien ne peut écrire ni à la racine du disque, ni dans `Program Files`. Il faut **deux** défauts pour faire une brèche : un chemin ambigu et un dossier ouvert.

On corrige quand même. Un droit de trop, ajouté dans deux ans pour « dépanner » un logiciel, et le premier défaut attendait déjà le second.

::: summary
- Un **service** tourne sans session ouverte. `Status` dit ce qu'il fait maintenant, `StartType` ce qu'il fera au démarrage.
- `LocalSystem` peut tout. Un service qui n'en a pas besoin doit tourner en `LocalService` ou en `NetworkService`.
- Pour couper : `Stop-Service` **et** `Set-Service -StartupType Disabled`. Le spouleur d'abord, si personne n'imprime.
- Avant de couper : chercher à quoi il sert, regarder qui en dépend, **exporter l'état actuel**.
- Un chemin de service avec des espaces et **sans guillemets** laisse Windows essayer d'autres programmes. On le corrige avec `sc.exe config … binPath=`, et on ferme le dossier en écriture.
- Un service de Windows se désactive, un logiciel dont on ne veut plus se **désinstalle**.
- À surveiller : **7036** (état), **7040** (mode de démarrage), et surtout **7045** (nouveau service).
:::

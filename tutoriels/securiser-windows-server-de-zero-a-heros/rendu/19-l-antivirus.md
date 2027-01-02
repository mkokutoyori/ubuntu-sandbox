## L'antivirus

Sophie reçoit un mail : « Facture en retard, voir pièce jointe ». Elle clique. Le pare-feu n'y peut rien, puisque c'est Sophie qui est allée chercher le fichier. Les mots de passe non plus : Sophie est bien Sophie. Il reste une dernière barrière, celle qui regarde **ce qu'il y a dans** le fichier : l'antivirus.

Bonne nouvelle, il est déjà installé. Depuis Windows Server 2016, **Microsoft Defender Antivirus** est livré avec le système. Encore faut-il savoir s'il travaille.

### Est-il réveillé ?

```powershell
PS C:\Users\Administrator> Get-Service WinDefend
Status   Name               DisplayName
------   ----               -----------
Running  WinDefend          Microsoft Defender Antivirus Service
PS C:\Users\Administrator> Get-MpComputerStatus | Format-List AMServiceEnabled,RealTimeProtectionEnabled,Antivirus*,QuickScan*,FullScanAge
AMServiceEnabled              : True
RealTimeProtectionEnabled     : True
AntivirusEnabled              : True
AntivirusSignatureAge         : 1757
AntivirusSignatureLastUpdated : 3/8/2022 12:00:00 AM
AntivirusSignatureVersion     : 1.360.723.0
QuickScanAge                  : 0
QuickScanEndTime              : 12/29/2026 2:00:59 AM
QuickScanStartTime            : 12/29/2026 2:00:59 AM
FullScanAge                   : 4294967295
```

Lisons les lignes qui comptent :

| Ligne | Question |
|-------|----------|
| `AMServiceEnabled` | le service tourne-t-il ? |
| `RealTimeProtectionEnabled` | les fichiers sont-ils examinés au moment où on les touche ? |
| `AntivirusSignatureLastUpdated` | de quand date ce qu'il sait ? |
| `AntivirusSignatureAge` | la même chose, en jours |
| `QuickScanEndTime` | quand a-t-il fait sa dernière ronde ? |
| `FullScanAge` | et la dernière fouille complète ? |

Il est réveillé, il fait sa ronde toutes les nuits à 2 heures, et pourtant quelque chose cloche.

::: question
Une fouille complète il y a 4 294 967 295 jours ? Windows n'existait pas !
:::

Les dinosaures non plus. Ce nombre est le plus grand que l'on puisse écrire sur 32 bits, et Microsoft s'en sert pour dire « **jamais** ». La vraie mauvaise nouvelle est au-dessus : les **signatures** datent de mars 2022.

Une signature est un signe particulier qui permet de reconnaître un programme malveillant, comme une photo dans un avis de recherche. Notre gardien est donc à son poste, bien éveillé, avec un classeur de photos vieux de quatre ans. Tous les bandits arrivés depuis passent devant lui en le saluant.

Nous lui donnerons un classeur neuf. Vérifions d'abord qu'il sait arrêter quelqu'un.

### Un faux virus

On n'essaie pas un antivirus avec un vrai virus, pour la même raison qu'on n'essaie pas une alarme incendie en brûlant la maison. Les éditeurs se sont entendus sur un fichier d'essai, **EICAR** : 68 caractères parfaitement inoffensifs, que tous les antivirus acceptent de traiter comme une menace.

```powershell
PS C:\Users\Administrator> mkdir C:\Essais | Out-Null
PS C:\Users\Administrator> $eicar = 'X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR' + '-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'
PS C:\Users\Administrator> Set-Content C:\Essais\eicar.com $eicar
PS C:\Users\Administrator> Get-ChildItem C:\Essais
```

La chaîne est coupée en deux, pour que votre propre antivirus ne prenne pas ce livre pour un virus : `+` la recolle.

`Set-Content` n'a rien dit, et `Get-ChildItem` non plus. Le dossier est **vide**. Le fichier a été écrit, reconnu et retiré avant même que nous ayons eu le temps de le lister. Personne n'a été prévenu à l'écran : il faut demander.

```powershell
PS C:\Users\Administrator> Get-MpThreat | Format-List ThreatName,SeverityID,IsActive
ThreatName : Virus:DOS/EICAR_Test_File
SeverityID : 5
IsActive   : False
PS C:\Users\Administrator> Get-MpThreatDetection | Format-List DomainUser,ProcessName,Resources,CleaningActionID,ThreatStatusID
DomainUser       : SRV-ARPEGE\Administrator
ProcessName      : C:\Program Files\PowerShell\7\pwsh.exe
Resources        : {file:_C:\Essais\eicar.com}
CleaningActionID : 2
ThreatStatusID   : 3
```

`Get-MpThreat` donne la menace, `Get-MpThreatDetection` les circonstances : quel compte, quel programme, quel fichier. `CleaningActionID` à 2 et `ThreatStatusID` à 3 disent la même chose : mis en **quarantaine**. Le fichier n'est pas détruit, il est enfermé là où personne ne peut l'exécuter.

L'observateur d'événements en garde aussi la trace, dans un journal à part :

```powershell
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-Windows Defender/Operational';Id=1116} -MaxEvents 1 | Format-List Id,Message
Id      : 1116
Message : Microsoft Defender Antivirus has detected malware or other potentially unwanted software.
 For more information please see the following:
https://go.microsoft.com/fwlink/?linkid=37020&name=Virus:DOS/EICAR_Test_File&threatid=2147519003&enterprise=0
 	Name: Virus:DOS/EICAR_Test_File
 	ID: 2147519003
 	Severity: Severe
 	Category: Virus
 	Path: file:_C:\Essais\eicar.com
 	Detection Origin: Local machine
 	Detection Type: Concrete
 	Detection Source: Real-Time Protection
 	User: SRV-ARPEGE\Administrator
 	Process Name: C:\Program Files\PowerShell\7\pwsh.exe
 	Security intelligence Version: AV: 1.360.723.0, AS: 1.360.723.0, NIS: 1.360.723.0
 	Engine Version: AM: 1.1.19000.8, NIS: 1.1.19000.8
```

L'événement **1116** veut dire « j'ai trouvé quelque chose », le **1117** qui le suit « voilà ce que j'en ai fait ». Un 1116 sans 1117 est une urgence.

### Et par le réseau ?

La plupart des fichiers n'arrivent pas sur un serveur par son clavier, mais par ses partages. Déposons donc notre facture piégée depuis une autre machine, avec le compte de Marie :

```console
root@srv-sauvegarde:~# echo 'X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR''-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*' > facture.com
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'marie%Trois-cafes-sans-sucre!' -c 'put facture.com' >/dev/null 2>&1
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'marie%Trois-cafes-sans-sucre!' -c 'ls'
  .                                   D        0  Tue Dec 29 11:42:00 2026
  ..                                  D        0  Tue Dec 29 11:42:00 2026
  Archives                            D        0  Mon Dec 21 11:41:44 2026
  clients.csv                         A       94  Mon Dec 21 08:10:00 2026

		26214400 blocks of size 4096. 26163256 blocks available
```

Le serveur Linux n'a pas d'antivirus et n'a pas sourcillé. Mais le fichier n'est pas dans le partage. Qu'en dit Defender ?

```powershell
PS C:\Users\Administrator> Get-MpThreatDetection | Select-Object -Last 1 | Format-List DomainUser,ProcessName,Resources
DomainUser  : SRV-ARPEGE\marie
ProcessName : System
Resources   : {file:_C:\Compta\facture.com}
```

Le programme est `System`, car c'est le noyau de Windows qui écrit pour le compte des visiteurs du réseau. Et le compte est celui de Marie. Voilà votre journée : ce n'est pas le serveur qu'il faut examiner, il va bien, c'est **le poste de Marie**.

### Le trou dans la clôture

Un jour, l'éditeur du logiciel de comptabilité vous écrira : « Notre programme est lent à cause de votre antivirus. Merci d'exclure le dossier `C:\Compta`. » C'est une demande courante, et parfois justifiée. Voyons ce qu'elle coûte.

```powershell
PS C:\Users\Administrator> Add-MpPreference -ExclusionPath C:\Compta
PS C:\Users\Administrator> $eicar = 'X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR' + '-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'
PS C:\Users\Administrator> Set-Content C:\Compta\essai.com $eicar
PS C:\Users\Administrator> Get-ChildItem C:\Compta | Format-Table Name,Length
Name        Length
----        ------
Archives
clients.csv 94
essai.com   69
```

Le faux virus est là, bien rangé à côté du fichier clients. Defender ne regarde plus ce dossier **du tout** : ni les fichiers de l'éditeur, ni ceux des autres.

```powershell
PS C:\Users\Administrator> (Get-MpPreference).ExclusionPath
C:\Compta
PS C:\Users\Administrator> & "C:\Program Files\Windows Defender\MpCmdRun.exe" -CheckExclusion -Path C:\Compta\essai.com
C:\Compta\essai.com [\Device\HarddiskVolume1\Compta\essai.com] is excluded. Exit code is 0.
```

`MpCmdRun.exe` est l'outil en ligne de commande de Defender, et `-CheckExclusion` répond à la question « ce fichier est-il surveillé ? ». Il faut le chemin complet et l'opérateur `&`, car son dossier n'est pas dans le `PATH`.

::: warning
Les exclusions sont la première chose qu'un pirate cherche : un dossier exclu est une chambre d'ami. C'est pourquoi un utilisateur ordinaire qui les demande n'obtient que `N/A: Must be admin to view exclusions`. S'il en faut une, excluez un **fichier** ou un programme précis, jamais un dossier où tout le monde peut écrire, et notez pourquoi dans votre inventaire.
:::

Refermons, et essayons de lire le fichier :

```powershell
PS C:\Users\Administrator> Remove-MpPreference -ExclusionPath C:\Compta
PS C:\Users\Administrator> Get-Content C:\Compta\essai.com
Get-Content: Operation did not complete successfully because the file contains a virus or potentially unwanted software. : 'C:\Compta\essai.com'.
PS C:\Users\Administrator> Get-ChildItem C:\Compta | Format-Table Name,Length
Name        Length
----        ------
Archives
clients.csv 94
```

La lecture a suffi. La protection en **temps réel** examine un fichier quand on l'écrit, mais aussi quand on l'ouvre : le nouvel examen l'a condamné.

### Faire taire le gardien

Mettons-nous à la place d'un pirate qui vient de devenir administrateur. Son premier geste sera d'arrêter l'antivirus. Peut-il ?

```powershell
PS C:\Users\Administrator> Stop-Service WinDefend
Stop-Service: Service 'Microsoft Defender Antivirus Service (WinDefend)' cannot be stopped due to the following error: Cannot open 'WinDefend' service on computer '.'.
PS C:\Users\Administrator> Set-Service WinDefend -StartupType Disabled
Set-Service: Service 'Microsoft Defender Antivirus Service (WinDefend)' cannot be configured due to the following error: Access is denied.
PS C:\Users\Administrator> Stop-Process -Name MsMpEng -Force
Stop-Process: Cannot stop process "MsMpEng (2340)" because of the following error: Access is denied.
```

Non, non et non. Le service est **protégé** : même `Administrator` ne peut ni l'arrêter, ni le désactiver, ni tuer son programme `MsMpEng`. Mais il y a plus discret :

```powershell
PS C:\Users\Administrator> Set-MpPreference -DisableRealtimeMonitoring $true
PS C:\Users\Administrator> $eicar = 'X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR' + '-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'
PS C:\Users\Administrator> Set-Content C:\Essais\cache.com $eicar
PS C:\Users\Administrator> Get-ChildItem C:\Essais | Format-Table Name,Length
Name      Length
----      ------
cache.com     69
```

Un seul réglage, aucun message d'erreur, et le faux virus s'installe. Le service tourne toujours, `Get-Service` affiche fièrement `Running`, et plus rien n'est surveillé. Il reste une trace, une seule :

```powershell
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-Windows Defender/Operational';Id=5001,5007} -MaxEvents 2 | Format-List Id,Message
Id      : 5001
Message : Microsoft Defender Antivirus real-time protection scanning for malware and other potentially unwanted software was disabled.

Id      : 5007
Message : Microsoft Defender Antivirus configuration changed. If this event is unexpected, you should review the settings as the event might be the result of malware.
 	Old value: HKLM\SOFTWARE\Microsoft\Windows Defender\Real-Time Protection\DisableRealtimeMonitoring = 0x0
 	New value: HKLM\SOFTWARE\Microsoft\Windows Defender\Real-Time Protection\DisableRealtimeMonitoring = 0x1
```

Le **5007** note tout changement de réglage, avec l'ancienne valeur et la nouvelle. Le **5001** annonce que la protection est coupée. Ce sont, avec le 1116, les trois numéros à surveiller.

Rallumons la lumière :

```powershell
PS C:\Users\Administrator> Set-MpPreference -DisableRealtimeMonitoring $false
PS C:\Users\Administrator> Get-ChildItem C:\Essais | Format-Table Name,Length
Name      Length
----      ------
cache.com     69
PS C:\Users\Administrator> Start-MpScan -ScanType FullScan
PS C:\Users\Administrator> Get-ChildItem C:\Essais | Format-Table Name,Length
PS C:\Users\Administrator> Get-MpThreatDetection | Select-Object -Last 1 | Format-List DetectionSourceTypeID,Resources
DetectionSourceTypeID : 1
Resources             : {file:_C:\Essais\cache.com}
```

Remarquez que `cache.com` est resté là après le rallumage : la protection en temps réel ne regarde que les fichiers **qu'on touche**, et personne ne touchait celui-ci. Il a fallu une **analyse** pour le débusquer. Il en existe trois sortes :

- `QuickScan`, la rapide, visite les endroits où les programmes malveillants aiment s'installer ;
- `FullScan`, la complète, ouvre tout ;
- `CustomScan`, avec `-ScanPath`, n'examine que ce qu'on lui montre.

::: info
Après une coupure, volontaire ou non, une analyse complète s'impose. On ne sait pas ce qui est entré pendant ce temps-là.
:::

### Le poste, lui, se défend

La même manœuvre, dans une console administrateur du poste de la comptabilité :

```powershell
PS C:\Users\Administrator> Set-MpPreference -DisableRealtimeMonitoring $true
PS C:\Users\Administrator> Get-MpComputerStatus | Format-List IsTamperProtected,RealTimeProtectionEnabled
IsTamperProtected         : True
RealTimeProtectionEnabled : True
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-Windows Defender/Operational';Id=5013} -MaxEvents 1 | Format-List Id,Message
Id      : 5013
Message : Tamper protection blocked a change to Microsoft Defender Antivirus.
 	Value: HKLM\SOFTWARE\Microsoft\Windows Defender\Real-Time Protection\DisableRealtimeMonitoring = 0x1
```

La commande n'a rien refusé… et n'a rien fait. Sur Windows 11, la **protection contre les falsifications** (*Tamper Protection*) est active d'origine : ces réglages-là ne se changent plus en ligne de commande, et l'événement **5013** note la tentative.

Et sur le serveur ? Elle n'y est pas active, et elle ne s'allume pas depuis PowerShell, ce qui est logique : un verrou que l'on ouvre avec une commande n'arrêterait pas celui qui sait taper des commandes. Elle s'allume dans l'application *Sécurité Windows*, ou depuis les services en ligne de Microsoft. Notre laboratoire ne va pas jusque-là : nous nous reposerons sur le 5001.

### Ce qui dort en quarantaine

```powershell
PS C:\Users\Administrator> & "C:\Program Files\Windows Defender\MpCmdRun.exe" -Restore -ListAll
The following items are quarantined:

ThreatName = Virus:DOS/EICAR_Test_File
      file:C:\Essais\eicar.com quarantined at 12/29/2026 11:42:00 AM (UTC)
      file:C:\Compta\facture.com quarantined at 12/29/2026 11:42:00 AM (UTC)
      file:C:\Compta\essai.com quarantined at 12/29/2026 11:42:00 AM (UTC)
      file:C:\Essais\cache.com quarantined at 12/29/2026 11:42:00 AM (UTC)
```

Nos quatre essais y sont. Defender vide lui-même la quarantaine, au bout de 90 jours si l'on ne change rien. S'il a pris un fichier innocent, on le récupère avec `-Restore -Name`, suivi du nom de la menace. On y réfléchit à deux fois : un antivirus se trompe rarement, un utilisateur pressé souvent.

### Un classeur neuf

Il est temps de s'occuper de ces signatures de 2022.

```powershell
PS C:\Users\Administrator> Update-MpSignature
Update-MpSignature: Virus and spyware definitions update was completed with errors.
```

Même cause qu'au chapitre précédent : pas d'Internet. Et même remède, notre guichet WSUS. S'il n'en distribue pas encore, c'est que personne ne le lui a demandé :

```powershell
PS C:\Users\Administrator> Get-WsusProduct
Title                                  ID
-----                                  --
Microsoft Defender Antivirus           ee3cb70f-6061-772d-4e0b-e7628d6905ed
Microsoft Server operating system-21H2 2bd1af5a-50fa-097f-8fd0-bb1404e32602
Windows 11                             16af515c-320c-4753-c69d-bb5b372044ac
PS C:\Users\Administrator> Get-WsusProduct | Where-Object { $_.Product.Title -eq 'Microsoft Defender Antivirus' } | Set-WsusProduct
PS C:\Users\Administrator> (Get-WsusServer).GetSubscription().StartSynchronization()
PS C:\Users\Administrator> Get-WsusUpdate | Where-Object Classification -eq 'Definition Updates' | Format-List Title,Approved
Title    : Security Intelligence Update for Microsoft Defender Antivirus - KB2267602 (Version 1.465.478.0)
Approved : NotApproved
```

La première liste montre les produits que WSUS connaît. Nous cochons l'antivirus, nous lançons une **synchronisation**, et les définitions apparaissent. Elles portent toujours le même numéro, `KB2267602` ; c'est la **version** qui change.

Comme toujours, WSUS attend qu'on approuve. Le serveur, lui, doit savoir où se servir :

```powershell
PS C:\Users\Administrator> Get-WsusUpdate -Approval Unapproved | Where-Object Classification -eq 'Definition Updates' | Approve-WsusUpdate -Action Install -TargetGroupName 'All Computers'
PS C:\Users\Administrator> Set-MpPreference -SignatureFallbackOrder InternalDefinitionUpdateServer
PS C:\Users\Administrator> Update-MpSignature
PS C:\Users\Administrator> Get-MpComputerStatus | Format-List AntivirusSignatureVersion,AntivirusSignatureAge,DefenderSignaturesOutOfDate
AntivirusSignatureVersion   : 1.465.478.0
AntivirusSignatureAge       : 0
DefenderSignaturesOutOfDate : False
```

`SignatureFallbackOrder` est la liste des endroits où Defender cherche ses signatures. `InternalDefinitionUpdateServer` désigne notre WSUS. Plus de quatre ans rattrapés d'un coup, et cette fois **sans redémarrer** : le classeur de photos n'est pas un morceau de Windows.

### Tous les jours, sans y penser

Microsoft publie de nouvelles signatures plusieurs fois par jour. Pour les correctifs de Windows, nous tenions à approuver à la main. Ici, attendre est plus dangereux que se tromper : on automatise tout. Une tâche planifiée se chargera du guichet, chaque matin à 5 heures.

Elle s'exécutera en tant que `SYSTEM`. Qui peut modifier son script devient donc `SYSTEM` à 5 heures du matin : voyons d'abord qui peut écrire dans notre dossier d'administration.

```powershell
PS C:\Users\Administrator> icacls C:\Administration
C:\Administration BUILTIN\Administrators:(OI)(CI)(F)
                  NT AUTHORITY\SYSTEM:(OI)(CI)(F)

Successfully processed 1 files; Failed processing 0 files
```

Les administrateurs et `SYSTEM`, personne d'autre : nous l'avions fermé en le créant, et c'est maintenant que cela paie. Un script lancé par `SYSTEM` dans un dossier ouvert à tous est l'un des moyens les plus classiques de devenir maître d'un serveur.

La tâche, à présent :

```powershell
PS C:\Users\Administrator> @'
>> (Get-WsusServer).GetSubscription().StartSynchronization()
>> Get-WsusUpdate -Approval Unapproved | Where-Object Classification -eq 'Definition Updates' | Approve-WsusUpdate -Action Install -TargetGroupName 'All Computers'
>> '@ | Set-Content C:\Administration\definitions.ps1
PS C:\Users\Administrator> $action = New-ScheduledTaskAction -Execute pwsh.exe -Argument "-File C:\Administration\definitions.ps1"
PS C:\Users\Administrator> $heure = New-ScheduledTaskTrigger -Daily -At 5am
PS C:\Users\Administrator> Register-ScheduledTask -TaskName Arpege-Definitions -Action $action -Trigger $heure -User SYSTEM -RunLevel Highest | Out-Null
PS C:\Users\Administrator> Set-MpPreference -SignatureUpdateInterval 4
PS C:\Users\Administrator> Get-ScheduledTask Arpege-Definitions | Format-List TaskName,State
TaskName : Arpege-Definitions
State    : Ready
```

Le `@'…'@` permet d'écrire un texte de plusieurs lignes, sans que PowerShell y remplace quoi que ce soit. Les `>>` ne se tapent pas : c'est l'invite qui dit « continuez, je n'ai pas encore tout ». `SignatureUpdateInterval` à 4 demande à Defender de se servir toutes les quatre heures.

Ajoutons une analyse complète le dimanche à 1 heure du matin, deux heures avant les mises à jour de Windows :

```powershell
PS C:\Users\Administrator> Set-MpPreference -ScanParameters FullScan -ScanScheduleDay Sunday -ScanScheduleTime 01:00:00
PS C:\Users\Administrator> Get-MpPreference | Format-List ScanParameters,ScanScheduleDay,ScanScheduleTime
ScanParameters   : 2
ScanScheduleDay  : 1
ScanScheduleTime : 01:00:00
```

PowerShell a traduit `FullScan` en 2 et `Sunday` en 1 : ce sont les nombres rangés dans le registre. Comme pour Windows Update, 0 signifie « tous les jours ».

Le poste de la comptabilité a droit au même traitement. Il connaît déjà l'adresse du guichet :

```powershell
PS C:\Users\Administrator> Set-MpPreference -SignatureFallbackOrder InternalDefinitionUpdateServer -SignatureUpdateInterval 4
PS C:\Users\Administrator> Update-MpSignature
PS C:\Users\Administrator> Get-MpComputerStatus | Format-List AntivirusSignatureVersion,AntivirusSignatureAge,DefenderSignaturesOutOfDate
AntivirusSignatureVersion   : 1.465.478.0
AntivirusSignatureAge       : 0
DefenderSignaturesOutOfDate : False
```

Puis nous laissons passer une semaine.

```powershell
PS C:\Users\Administrator> Get-Date
Tuesday, January 5, 2027 12:00:00 PM
PS C:\Users\Administrator> Get-MpComputerStatus | Format-List AntivirusSignatureVersion,AntivirusSignatureAge,DefenderSignaturesOutOfDate
AntivirusSignatureVersion   : 1.465.1230.0
AntivirusSignatureAge       : 0
DefenderSignaturesOutOfDate : False
PS C:\Users\Administrator> Get-MpComputerStatus | Format-List FullScanEndTime,LastFullScanSource
FullScanEndTime    : 1/3/2027 1:00:07 AM
LastFullScanSource : 2
PS C:\Users\Administrator> (Get-WsusUpdate | Where-Object Classification -eq 'Definition Updates' | Measure-Object).Count
8
```

Les signatures ont été rafraîchies sans nous, et l'analyse complète a eu lieu le dimanche 3 janvier à 1 heure. `LastFullScanSource` à 2 veut dire « lancée par l'horaire », et non par quelqu'un. Quant aux huit définitions du guichet, ce sont celle que nous avons approuvée à la main et les sept que notre tâche a rapportées depuis, une par matin.

### Ce qu'un antivirus ne fera pas

Souvenez-vous du chapitre 17 : la porte dérobée n'utilisait que des outils de Windows. Defender n'avait rien à dire, car il n'y avait aucun fichier à reconnaître. Un antivirus arrête ce qui ressemble à ce qu'il a déjà vu. C'est beaucoup, et ce n'est pas tout.

Il reste une barrière parmi d'autres. Celles des chapitres précédents gardent leur rôle : comme Sophie n'est pas administratrice, un programme malveillant qui passe entre les mailles n'aura que les droits de Sophie.

### À vous de jouer

**L'exclusion étroite.** L'éditeur du logiciel de comptabilité rappelle. Son `calcul.exe` est, dit-il, « injustement soupçonné ». Cette fois, vous n'excluez pas le dossier, mais **ce fichier-là**. Un virus déposé juste à côté, dans le même dossier, passera-t-il ? Faites votre pronostic, demandez son avis à `MpCmdRun`, puis essayez avec notre faux virus. N'oubliez pas de retirer l'exclusion.

### Correction

**L'exclusion étroite.** Demandons d'abord à Defender ce qu'il a compris :

```powershell
PS C:\Users\Administrator> Add-MpPreference -ExclusionPath C:\Compta\calcul.exe
PS C:\Users\Administrator> & "C:\Program Files\Windows Defender\MpCmdRun.exe" -CheckExclusion -Path C:\Compta\calcul.exe
C:\Compta\calcul.exe [\Device\HarddiskVolume1\Compta\calcul.exe] is excluded. Exit code is 0.
PS C:\Users\Administrator> & "C:\Program Files\Windows Defender\MpCmdRun.exe" -CheckExclusion -Path C:\Compta\facture.com
C:\Compta\facture.com [\Device\HarddiskVolume1\Compta\facture.com] is not excluded. Exit code is 1.
```

L'exclusion vaut pour `calcul.exe` et pour lui seul. Déposons maintenant EICAR à côté :

```powershell
PS C:\Users\Administrator> $eicar = 'X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR' + '-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'
PS C:\Users\Administrator> Set-Content C:\Compta\facture.com $eicar
PS C:\Users\Administrator> Get-ChildItem C:\Compta | Format-Table Name
Name
----
Archives
clients.csv
PS C:\Users\Administrator> Remove-MpPreference -ExclusionPath C:\Compta\calcul.exe
PS C:\Users\Administrator> (Get-MpPreference).ExclusionPath -contains "C:\Compta\calcul.exe"
False
```

`facture.com` n'a pas survécu une seconde, et `clients.csv` va bien. Comparez avec l'exclusion de dossier de tout à l'heure : la même demande de l'éditeur, le même dossier, et une différence énorme.

Est-ce parfait ? Non. Un pirate qui connaît l'exclusion nommera son programme `calcul.exe`. C'est pourquoi on l'a retirée, et pourquoi la bonne réponse à un éditeur reste : « envoyez le fichier à Microsoft pour analyse ». L'exclusion étroite est un pansement ; l'exclusion large est une porte.

::: summary
- `Get-MpComputerStatus` dit si Defender travaille, et surtout **de quand datent ses signatures**.
- Le fichier **EICAR** sert à essayer un antivirus sans danger.
- `Get-MpThreatDetection` donne le compte, le programme et le fichier. Si le programme est `System`, le fichier est venu du réseau : allez voir le poste.
- Une **exclusion** est un trou : la plus étroite possible, et notée. `MpCmdRun.exe -CheckExclusion` les vérifie.
- À surveiller : **1116** (menace trouvée), **5001** (protection coupée), **5007** (réglage changé), **5013** (falsification bloquée).
- Après une coupure, `Start-MpScan -ScanType FullScan`.
- Sans Internet, les signatures passent par WSUS : le produit, la synchronisation, l'approbation, puis `SignatureFallbackOrder`.
- Les correctifs s'approuvent à la main, les signatures automatiquement.
:::

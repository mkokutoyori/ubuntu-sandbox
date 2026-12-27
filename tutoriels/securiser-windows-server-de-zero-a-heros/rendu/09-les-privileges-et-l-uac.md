## Les privilèges et l'UAC

Les deux chapitres précédents ont posé des serrures sur des **objets** : un dossier, un fichier, un partage. Mais beaucoup de choses qu'on peut faire sur un serveur ne sont pas des objets. Changer l'heure. Éteindre la machine. Lire la mémoire d'un autre programme. Sauvegarder **tous** les fichiers, y compris ceux qu'on n'a pas le droit de lire. Ou, tout simplement, **se connecter** au serveur par le réseau.

Pour tout cela, il n'y a pas de liste de droits accrochée à un fichier. Windows tient à la place un registre central, appelé **attribution des droits utilisateur**, qui répond à des questions du genre « qui a le droit de déboguer des programmes ? » ou « qui a le droit d'ouvrir une session par le réseau ? ». C'est le sujet de ce chapitre, avec son garde du corps : l'**UAC**.

Toutes les commandes se tapent sur `SRV-ARPEGE`, en `Administrator`, sauf indication contraire.

### Le jeton d'accès

Commençons par une question qui a l'air bête : quand vous ouvrez un fichier, comment Windows sait-il qui vous êtes ?

Il ne relit **pas** la base des comptes à chaque fois. Au moment où vous ouvrez votre session, Windows fabrique un petit dossier qui vous suit partout : le **jeton d'accès** (*access token*). Il contient votre SID, la liste de tous vos groupes et la liste de vos privilèges. Chaque programme que vous lancez en reçoit une copie, et c'est ce jeton que Windows présente à chaque vérification. La commande `whoami` permet de le lire. Commençons par les groupes :

```powershell
PS C:\> whoami /groups
GROUP INFORMATION
-----------------

Group Name                                                    Type             SID          Attributes
============================================================= ================ ============ ===============================================================
Mandatory Label\High Mandatory Level                          Label            S-1-16-12288
Everyone                                                      Well-known group S-1-1-0      Mandatory group, Enabled by default, Enabled group
NT AUTHORITY\Local account and member of Administrators group Well-known group S-1-5-114    Mandatory group, Enabled by default, Enabled group
BUILTIN\Administrators                                        Alias            S-1-5-32-544 Mandatory group, Enabled by default, Enabled group, Group owner
BUILTIN\Users                                                 Alias            S-1-5-32-545 Mandatory group, Enabled by default, Enabled group
NT AUTHORITY\INTERACTIVE                                      Well-known group S-1-5-4      Mandatory group, Enabled by default, Enabled group
CONSOLE LOGON                                                 Well-known group S-1-2-1      Mandatory group, Enabled by default, Enabled group
NT AUTHORITY\Authenticated Users                              Well-known group S-1-5-11     Mandatory group, Enabled by default, Enabled group
NT AUTHORITY\This Organization                                Well-known group S-1-5-15     Mandatory group, Enabled by default, Enabled group
NT AUTHORITY\Local account                                    Well-known group S-1-5-113    Mandatory group, Enabled by default, Enabled group
LOCAL                                                         Well-known group S-1-2-0      Mandatory group, Enabled by default, Enabled group
NT AUTHORITY\NTLM Authentication                              Well-known group S-1-5-64-10  Mandatory group, Enabled by default, Enabled group
```

Il y a plus de lignes que vous ne l'attendiez sans doute. Le compte `Administrator` n'est membre que du groupe `Administrators`, et pourtant son jeton contient une dizaine de groupes. Passons-les en revue :

| Groupe | Pourquoi il est là |
|--------|--------------------|
| `Mandatory Label\High Mandatory Level` | le **niveau d'intégrité** du jeton ; nous y revenons avec l'UAC |
| `Everyone` | tout le monde, sans exception |
| `NT AUTHORITY\Local account and member of Administrators group` | un compte **local** (pas un compte de domaine) qui est administrateur |
| `BUILTIN\Administrators` | l'appartenance réelle du compte ; `Group owner` signifie que les objets créés lui appartiendront |
| `BUILTIN\Users` | `Authenticated Users` et `INTERACTIVE` sont eux-mêmes membres de `Users` : tout compte connecté y est donc, par ricochet |
| `NT AUTHORITY\INTERACTIVE` et `CONSOLE LOGON` | la session a été ouverte **devant la machine** |
| `NT AUTHORITY\Authenticated Users` | quelqu'un qui a prouvé son identité (ce qui exclut l'accès anonyme) |
| `NT AUTHORITY\This Organization` | quelqu'un de la maison, et non d'une entreprise partenaire |
| `NT AUTHORITY\Local account` | un compte de la base locale du serveur |
| `LOCAL` | quelqu'un qui s'est connecté localement |
| `NT AUTHORITY\NTLM Authentication` | le mot de passe a été vérifié par **NTLM**, la méthode de Windows quand il n'y a pas de domaine |

Ces groupes « automatiques » ne figurent dans aucune liste de membres : Windows les ajoute au jeton selon **la manière** dont vous vous êtes connecté. Retenez surtout celui-ci : quelqu'un qui se connecte par le réseau n'a pas `INTERACTIVE` mais `NETWORK`. On peut donc donner des droits différents à une même personne selon qu'elle est assise devant le serveur ou à l'autre bout du câble.

::: remember
Le jeton est fabriqué **à l'ouverture de session**. Si vous ajoutez quelqu'un à un groupe, son jeton actuel ne change pas : il doit fermer sa session et la rouvrir. C'est pour la même raison qu'au chapitre précédent, changer un mot de passe ne mettait pas dehors une session SMB déjà ouverte.
:::

### Les privilèges

Passons à la seconde moitié du jeton :

```powershell
PS C:\> whoami /priv
PRIVILEGES INFORMATION
----------------------

Privilege Name                            Description                               State
========================================= ========================================= ========
SeIncreaseQuotaPrivilege                  Adjust memory quotas for a process        Disabled
SeSecurityPrivilege                       Manage auditing and security log          Disabled
SeTakeOwnershipPrivilege                  Take ownership of files or other objects  Disabled
SeLoadDriverPrivilege                     Load and unload device drivers            Disabled
SeSystemProfilePrivilege                  Profile system performance                Disabled
SeSystemtimePrivilege                     Change the system time                    Disabled
SeProfileSingleProcessPrivilege           Profile single process                    Disabled
SeIncreaseBasePriorityPrivilege           Increase scheduling priority              Disabled
SeCreatePagefilePrivilege                 Create a pagefile                         Disabled
SeBackupPrivilege                         Back up files and directories             Disabled
SeRestorePrivilege                        Restore files and directories             Disabled
SeShutdownPrivilege                       Shut down the system                      Disabled
SeDebugPrivilege                          Debug programs                            Disabled
SeSystemEnvironmentPrivilege              Modify firmware environment values        Disabled
SeChangeNotifyPrivilege                   Bypass traverse checking                  Enabled
SeRemoteShutdownPrivilege                 Force shutdown from a remote system       Disabled
SeUndockPrivilege                         Remove computer from docking station      Disabled
SeManageVolumePrivilege                   Perform volume maintenance tasks          Disabled
SeImpersonatePrivilege                    Impersonate a client after authentication Enabled
SeCreateGlobalPrivilege                   Create global objects                     Enabled
SeIncreaseWorkingSetPrivilege             Increase a process working set            Disabled
SeTimeZonePrivilege                       Change the time zone                      Disabled
SeCreateSymbolicLinkPrivilege             Create symbolic links                     Disabled
SeDelegateSessionUserImpersonatePrivilege Obtain an impersonation token             Disabled
```

Vingt-quatre privilèges. Chacun autorise une action **sur le système** plutôt que sur un objet. Ne vous laissez pas tromper par la colonne `State` : `Disabled` ne veut pas dire que vous ne l'avez pas. Le privilège est dans le jeton, mais « rangé » ; un programme qui en a besoin l'active juste le temps de s'en servir, puis le range. Un privilège absent de la liste, en revanche, est hors de portée.

Certains de ces privilèges sont anodins. D'autres valent à eux seuls les clés du royaume :

| Privilège | Ce qu'il permet | Pourquoi c'est dangereux |
|-----------|-----------------|--------------------------|
| `SeDebugPrivilege` | ouvrir la mémoire de n'importe quel processus | c'est ainsi que les outils d'attaque lisent les mots de passe dans la mémoire du système |
| `SeBackupPrivilege` | lire n'importe quel fichier, **en ignorant NTFS** | tout le chapitre 7 s'effondre devant lui |
| `SeRestorePrivilege` | écrire n'importe quel fichier, en ignorant NTFS | on peut remplacer un programme du système |
| `SeTakeOwnershipPrivilege` | devenir propriétaire de n'importe quel objet | le propriétaire peut ensuite changer les droits |
| `SeLoadDriverPrivilege` | charger un pilote | un pilote s'exécute au cœur du système, sans aucun contrôle |
| `SeImpersonatePrivilege` | agir au nom d'un client connecté | toute une famille d'attaques s'en sert pour passer d'un service à `SYSTEM` |

::: question
Mais alors, `SeBackupPrivilege` est-il une faille ?
:::

Non : c'est un **outil**. Un logiciel de sauvegarde doit pouvoir copier tous les fichiers, quels que soient leurs droits, sinon la sauvegarde aura des trous. Mais cela veut dire que donner ce privilège à quelqu'un, c'est lui donner la lecture de **tout** le serveur. Windows a même un groupe pour cela, `Backup Operators` : ses membres ne sont pas administrateurs, et pourtant ils lisent les comptes du cabinet. Un privilège, c'est une exception aux règles ; on n'en distribue pas à la légère.

Et un utilisateur ordinaire ? Ouvrons une session de Julien sur le serveur :

```powershell
PS C:\Users\julien> whoami /priv
PRIVILEGES INFORMATION
----------------------

Privilege Name                Description                    State
============================= ============================== ========
SeChangeNotifyPrivilege       Bypass traverse checking       Enabled
SeIncreaseWorkingSetPrivilege Increase a process working set Disabled
```

Deux privilèges, et aucun qui pose problème : `SeChangeNotifyPrivilege` (traverser un dossier qu'on n'a pas le droit de lister pour atteindre un sous-dossier autorisé, ce qui est indispensable) et `SeIncreaseWorkingSetPrivilege` (une affaire de gestion de mémoire). Sur le poste de Marie, un utilisateur en a un peu plus :

```powershell
PS C:\Users\User> whoami /priv
PRIVILEGES INFORMATION
----------------------

Privilege Name                Description                          State
============================= ==================================== ========
SeShutdownPrivilege           Shut down the system                 Disabled
SeChangeNotifyPrivilege       Bypass traverse checking             Enabled
SeUndockPrivilege             Remove computer from docking station Disabled
SeIncreaseWorkingSetPrivilege Increase a process working set       Disabled
SeTimeZonePrivilege           Change the time zone                 Disabled
```

Sur un poste de travail, les utilisateurs peuvent en plus **éteindre** la machine, la retirer d'une station d'accueil et changer de fuseau horaire : c'est bien le moins qu'on puisse faire avec son propre ordinateur portable. Sur un serveur, éteindre est réservé aux administrateurs et aux opérateurs de sauvegarde. Même système, réglages différents, selon le rôle de la machine.

### Qui a quels droits ?

D'où viennent ces listes ? De la **stratégie de sécurité locale**, que nous avons déjà ouverte au chapitre 6 avec `secedit`. Cette fois, exportons la zone `USER_RIGHTS`, et filtrons quelques lignes, car le fichier en compte une trentaine :

```powershell
PS C:\Users\julien> secedit /export /cfg C:\Windows\Temp\droits.inf /areas USER_RIGHTS
The task has completed successfully.
See log %windir%\security\logs\scesrv.log for detail info.
PS C:\Users\julien> Select-String -Path C:\Windows\Temp\droits.inf -Pattern "SeNetworkLogonRight|SeInteractiveLogonRight|SeRemoteInteractiveLogonRight|SeDebugPrivilege|SeBackupPrivilege"
C:\Windows\Temp\droits.inf:4:SeNetworkLogonRight = *S-1-1-0,*S-1-5-32-544,*S-1-5-32-545,*S-1-5-32-551
C:\Windows\Temp\droits.inf:5:SeBackupPrivilege = *S-1-5-32-544,*S-1-5-32-551
C:\Windows\Temp\droits.inf:9:SeDebugPrivilege = *S-1-5-32-544
C:\Windows\Temp\droits.inf:17:SeInteractiveLogonRight = *S-1-5-32-544,*S-1-5-32-545,*S-1-5-32-551
C:\Windows\Temp\droits.inf:28:SeRemoteInteractiveLogonRight = *S-1-5-32-544,*S-1-5-32-555
```

Chaque ligne associe un droit à une liste de comptes. Les comptes y sont écrits sous forme de SID, précédés d'une étoile, parce qu'un SID ne change jamais alors qu'un nom peut être modifié. Il suffit d'en connaître une poignée pour tout lire :

| SID | Compte |
|-----|--------|
| `S-1-1-0` | `Everyone` |
| `S-1-5-19` et `S-1-5-20` | `LOCAL SERVICE` et `NETWORK SERVICE`, les comptes des services |
| `S-1-5-32-544` | `Administrators` |
| `S-1-5-32-545` | `Users` |
| `S-1-5-32-551` | `Backup Operators` |
| `S-1-5-32-555` | `Remote Desktop Users` |

On y lit deux familles de droits. Ceux dont le nom finit par `Privilege` sont les privilèges que nous venons de voir. Ceux qui finissent par `LogonRight` sont les **droits d'ouverture de session** : ils décident **comment** chacun a le droit d'entrer. `SeInteractiveLogonRight`, c'est devant la machine ; `SeNetworkLogonRight`, par le réseau (un partage, par exemple) ; `SeRemoteInteractiveLogonRight`, par le Bureau à distance.

Chaque droit d'ouverture de session a son **contraire** : `SeDenyNetworkLogonRight`, `SeDenyInteractiveLogonRight`, etc. Comme toujours chez Windows, **le refus l'emporte** : un compte qui est à la fois autorisé (par `Everyone`, par exemple) et interdit est interdit.

::: info
Ces réglages ont une interface graphique : la console `secpol.msc`, rubrique *Stratégies locales > Attribution des droits utilisateur*. Elle affiche des noms en clair (« Accéder à cet ordinateur à partir du réseau ») à la place des `Se…Right`. `secedit` a l'avantage de se scripter, et de laisser une trace écrite de ce que l'on a changé.
:::

### L'UAC, ou l'administrateur qui se retient

Au chapitre 5, nous avons créé `adm-tech`, un compte d'administration nominatif, membre d'`Administrators`. Regardons son jeton, en ouvrant une session à son nom :

```powershell
PS C:\Users\adm-tech> whoami /groups
GROUP INFORMATION
-----------------

Group Name                                                    Type             SID          Attributes
============================================================= ================ ============ ==================================================
Mandatory Label\Medium Mandatory Level                        Label            S-1-16-8192
Everyone                                                      Well-known group S-1-1-0      Mandatory group, Enabled by default, Enabled group
NT AUTHORITY\Local account and member of Administrators group Well-known group S-1-5-114    Group used for deny only
BUILTIN\Administrators                                        Alias            S-1-5-32-544 Group used for deny only
BUILTIN\Users                                                 Alias            S-1-5-32-545 Mandatory group, Enabled by default, Enabled group
NT AUTHORITY\INTERACTIVE                                      Well-known group S-1-5-4      Mandatory group, Enabled by default, Enabled group
CONSOLE LOGON                                                 Well-known group S-1-2-1      Mandatory group, Enabled by default, Enabled group
NT AUTHORITY\Authenticated Users                              Well-known group S-1-5-11     Mandatory group, Enabled by default, Enabled group
NT AUTHORITY\This Organization                                Well-known group S-1-5-15     Mandatory group, Enabled by default, Enabled group
NT AUTHORITY\Local account                                    Well-known group S-1-5-113    Mandatory group, Enabled by default, Enabled group
LOCAL                                                         Well-known group S-1-2-0      Mandatory group, Enabled by default, Enabled group
NT AUTHORITY\NTLM Authentication                              Well-known group S-1-5-64-10  Mandatory group, Enabled by default, Enabled group
PS C:\Users\adm-tech> whoami /priv
PRIVILEGES INFORMATION
----------------------

Privilege Name                Description                          State
============================= ==================================== ========
SeShutdownPrivilege           Shut down the system                 Disabled
SeChangeNotifyPrivilege       Bypass traverse checking             Enabled
SeUndockPrivilege             Remove computer from docking station Disabled
SeIncreaseWorkingSetPrivilege Increase a process working set       Disabled
SeTimeZonePrivilege           Change the time zone                 Disabled
```

Surprise : `adm-tech` est administrateur, mais son jeton dit le contraire. `BUILTIN\Administrators` est marqué `Group used for deny only` (le groupe ne sert plus qu'à lui **refuser** des choses, jamais à lui en accorder), le niveau d'intégrité est `Medium` au lieu de `High`, et il ne reste que cinq privilèges inoffensifs.

C'est l'œuvre de l'**UAC** (*User Account Control*, contrôle de compte d'utilisateur). Quand un administrateur ouvre sa session, Windows lui fabrique **deux** jetons : un jeton complet, et un jeton **filtré**, débarrassé de tout ce qui fait un administrateur. Le bureau et tous les programmes démarrent avec le jeton filtré. Quand une tâche a réellement besoin du jeton complet, Windows **demande la permission** : c'est la fameuse fenêtre qui assombrit l'écran, celle qui s'ouvre quand vous faites « Exécuter en tant qu'administrateur ».

::: question
Si l'administrateur n'a qu'à cliquer sur « Oui », à quoi bon ?
:::

À ce que **rien** ne s'exécute en administrateur sans que vous l'ayez voulu. Un document piégé ouvert dans un traitement de texte, un script téléchargé, un programme qui s'installe en douce : tous héritent du jeton filtré. Pour obtenir le jeton complet, il leur faudrait votre clic, et la fenêtre de l'UAC s'affiche sur un **bureau sécurisé**, que les autres programmes ne peuvent ni voir ni piloter.

Voyons-le à l'œuvre, toujours dans la session d'`adm-tech`. `net session` dresse la liste des ordinateurs connectés à nos partages ; c'est une commande réservée aux administrateurs. Nous la tapons une première fois, puis nous demandons une console élevée avec `Start-Process pwsh -Verb RunAs`, l'équivalent au clavier de « Exécuter en tant qu'administrateur » :

```powershell
PS C:\Users\adm-tech> net session
System error 5 has occurred.

Access is denied.
PS C:\Users\adm-tech> Start-Process pwsh -Verb RunAs
User Account Control
Do you want to allow this app to make changes to your device?

PowerShell 7
Verified publisher: Microsoft Corporation
File origin: Hard drive on this computer

Yes / No: yes
PS C:\Windows\System32> net session
Computer             User name            Client Type       Opens Idle time
-------------------------------------------------------------------------
\\192.168.10.20       marie                                      1  00:00:00
The command completed successfully.
PS C:\Windows\System32> whoami /groups | Select-String 'Mandatory Label'
Mandatory Label\High Mandatory Level                          Label            S-1-16-12288
PS C:\Windows\System32> exit
PS C:\Users\adm-tech> whoami /groups | Select-String 'Mandatory Label'
Mandatory Label\Medium Mandatory Level                        Label            S-1-16-8192
```

Tout y est. Avec le jeton filtré, `net session` répond `Access is denied`, alors même qu'`adm-tech` est membre d'`Administrators`. `Start-Process` fait apparaître la question de l'UAC, avec le nom du programme et celui de son éditeur : lisez-les **toujours** avant de répondre. Après le `yes`, une **nouvelle** console s'ouvre dans `C:\Windows\System32`, et là, `net session` obéit : le niveau est passé à `High`. Quand on la quitte avec `exit`, on retrouve la première console, qui n'a jamais cessé d'être `Medium`.

::: info
L'élévation ne transforme pas la console où vous êtes : elle en ouvre une **autre**. Prenez l'habitude de garder la console élevée le temps d'une tâche, puis de la fermer. Dans notre laboratoire, le bouton en forme de bouclier d'une machine Windows ouvre directement un terminal administrateur ; un utilisateur ordinaire devra y donner le nom et le mot de passe d'un administrateur.
:::

Les réglages de l'UAC sont rangés dans le registre :

```powershell
PS C:\Users\adm-tech> Get-ItemProperty HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System | Format-List EnableLUA,ConsentPromptBehaviorAdmin,PromptOnSecureDesktop,FilterAdministratorToken
EnableLUA                  : 1
ConsentPromptBehaviorAdmin : 5
PromptOnSecureDesktop      : 1
FilterAdministratorToken   : 0
```

| Valeur | Signification | Valeur par défaut |
|--------|---------------|-------------------|
| `EnableLUA` | l'UAC est activé | `1` (oui) |
| `ConsentPromptBehaviorAdmin` | comment demander la permission à un administrateur | `5` : demander pour tout programme qui ne fait pas partie de Windows |
| `PromptOnSecureDesktop` | afficher la question sur le bureau sécurisé | `1` (oui) |
| `FilterAdministratorToken` | appliquer l'UAC au compte `Administrator` intégré | `0` (non) |

La dernière ligne explique pourquoi notre session `Administrator` avait, elle, un jeton complet et un niveau `High` : le compte intégré est **exempté** de l'UAC par défaut. C'est une raison de plus pour en faire un compte de secours, comme décidé au chapitre 5, et travailler au quotidien avec `adm-tech`.

::: warning
Ne mettez jamais `EnableLUA` à `0`, même pour « faire taire ces fenêtres agaçantes ». Tout programme lancé par un administrateur tournerait alors avec le jeton complet, et c'est exactement ce que les logiciels malveillants espèrent.
:::

### L'UAC à distance

L'UAC ne s'arrête pas aux fenêtres. Il a un second effet, moins connu, et qui concerne directement notre réseau. Passons sur `PC-ADMIN`. Commençons par supprimer le lecteur `Z:`, celui qui portait l'ancien mot de passe de Marie au chapitre précédent ; puis essayons d'ouvrir le partage `C$` du serveur, d'abord avec `adm-tech`, ensuite avec `Administrator` :

```powershell
PS C:\Users\User> net use Z: /delete
Z: was deleted successfully.
PS C:\Users\User> net use \\192.168.20.10\C$ /user:adm-tech Cle-du-placard-a-balais-42
System error 5 has occurred.

Access is denied.
PS C:\Users\User> net use \\192.168.20.10\C$ /user:Administrator Le-coffre-du-cabinet-est-ferme-2024
The command completed successfully.
PS C:\Users\User> net use \\192.168.20.10\C$ /delete
\\192.168.20.10\C$ was deleted successfully.
```

`adm-tech` est refusé ! Et pourtant `C$` est ouvert aux membres d'`Administrators`, et `adm-tech` en est un. Mais quand un compte **local** administrateur se connecte par le réseau, Windows lui donne, là aussi, le jeton **filtré**, et il n'y a pas de fenêtre pour demander la permission à distance. Avec son groupe `Administrators` en « refus seulement », `adm-tech` n'entre pas dans `C$`. Microsoft appelle cela les **restrictions distantes de l'UAC**.

Ces restrictions sont précieuses : un attaquant qui a volé le mot de passe d'un administrateur local sur une machine ne peut pas s'en servir pour prendre la main sur les autres machines par le réseau. Elles se désactivent avec la valeur `LocalAccountTokenFilterPolicy` (à `1`) dans la même clé du registre ; vous trouverez sur Internet beaucoup de tutoriels qui le conseillent pour « faire marcher » un outil d'administration. Ne le faites pas : c'est rouvrir la porte que l'UAC vient de fermer.

Reste le compte `Administrator`, exempté comme toujours, qui entre sans difficulté. Et c'est un problème : au chapitre 1, c'est précisément avec lui, et par le réseau, que le pirate a vidé le dossier de la comptabilité.

### Interdire le réseau à l'administrateur intégré

Microsoft donne, dans sa documentation du droit *Deny access to this computer from the network*, une liste de comptes à qui l'on refuse l'accès par le réseau. On y trouve la connexion anonyme, le compte invité, les comptes de service (sauf ceux qui doivent vraiment passer par le réseau)… et le **compte administrateur intégré**. C'est exactement notre cas. Écrivons un petit modèle qui interdit le réseau à `Administrator` et à `Guest`, et appliquons-le, cette fois avec `/areas USER_RIGHTS` :

```powershell
PS C:\Users\adm-tech> Set-Content -Path C:\Windows\Temp\refus-reseau.inf -Value '[Unicode]','Unicode=yes','[Privilege Rights]','SeDenyNetworkLogonRight = Administrator,Guest','[Version]','signature="$CHICAGO$"','Revision=1'
PS C:\Users\adm-tech> secedit /configure /db C:\Windows\Temp\refus-reseau.sdb /cfg C:\Windows\Temp\refus-reseau.inf /areas USER_RIGHTS
The task has completed successfully.
See log %windir%\security\logs\scesrv.log for detail info.
PS C:\Users\adm-tech> secedit /export /cfg C:\Windows\Temp\droits.inf /areas USER_RIGHTS
The task has completed successfully.
See log %windir%\security\logs\scesrv.log for detail info.
PS C:\Users\adm-tech> Select-String -Path C:\Windows\Temp\droits.inf -Pattern Deny
C:\Windows\Temp\droits.inf:35:SeDenyNetworkLogonRight = Administrator,Guest
```

Vérifions depuis `PC-ADMIN` :

```powershell
PS C:\Users\User> net use \\192.168.20.10\C$ /user:Administrator Le-coffre-du-cabinet-est-ferme-2024
System error 1385 has occurred.

Logon failure: the user has not been granted the requested logon type at this computer.
```

L'erreur 1385 dit exactement ce qui se passe : le mot de passe est **bon**, mais le compte n'a pas le droit d'ouvrir **ce type** de session (une session réseau) sur ce serveur. Rejouons maintenant l'attaque du chapitre 1, depuis `PC-PIRATE`, en imaginant que le pirate a de nouveau mis la main sur le mot de passe de l'administrateur :

```console
root@pc-pirate:~# smbclient //192.168.20.10/Compta -U 'Administrator%Le-coffre-du-cabinet-est-ferme-2024' -c 'get clients.csv /tmp/butin.csv'
session setup failed: NT_STATUS_LOGON_TYPE_NOT_GRANTED
```

`NT_STATUS_LOGON_TYPE_NOT_GRANTED` : même avec le bon mot de passe, le pirate reste dehors. Les comptables, eux, ne voient aucune différence :

```powershell
PS C:\Users\User> Get-ChildItem Z:\ | Select-Object Name
Name
----
clients.csv
factures-2024.csv
```

Enfin, la tentative du pirate a laissé une trace dans le journal de sécurité. L'événement 4625 (« un compte n'a pas réussi à ouvrir une session ») en donne la raison précise :

```powershell
PS C:\Users\adm-tech> (Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625} -MaxEvents 1).Message -split "`n" | Select-String 'Failure Reason|Status:|Source Network Address'
	Failure Reason:		The user has not been granted the requested logon type at this machine.
	Status:			0xC000015B
	Sub Status:		0x0
	Source Network Address:	203.0.113.66
```

Le statut `0xC000015B` est une signature très parlante pour qui surveille les journaux : Windows ne vérifie le type de session qu'**après** le mot de passe, si bien que ce statut n'apparaît qu'avec un mot de passe **correct**. Un 4625 avec ce statut, venu d'Internet, signifie que quelqu'un, dehors, connaît le mot de passe de l'administrateur. Nous apprendrons dans la sixième partie à lire ces événements chaque matin, et à en garder une copie ailleurs.

::: info
Sur un serveur membre d'un domaine, on va plus loin : les recommandations de sécurité de Microsoft refusent l'accès réseau à `S-1-5-114`, le groupe automatique « compte local et membre des Administrateurs » que nous avons vu dans le jeton. D'un seul coup, **aucun** administrateur local ne peut plus entrer par le réseau, et l'administration à distance passe par des comptes du domaine. Nous n'avons pas encore de domaine ; ce sera pour la septième partie.
:::

::: question
Mais alors, comment l'administrateur administre-t-il le serveur à distance ?
:::

Pas par un partage ! Il se connecte avec son compte nominatif `adm-tech`, par le **Bureau à distance** (un autre type de session, `RemoteInteractive`, que nous n'avons pas interdit), et il élève ses droits **sur place**, à travers l'UAC. C'est le sujet de la troisième partie.

### À vous de jouer

**1. L'administrateur à la porte.** Ouvrez une session `adm-tech` sur `SRV-ARPEGE`. Il est membre d'`Administrators`, et ce groupe a le contrôle total de `C:\Compta`. Si vous tapez `Get-Content C:\Compta\clients.csv` dans sa console, que se passe-t-il ? Et pourquoi ? Trouvez comment lire quand même le fichier, sans changer un seul droit.

**2. Lequel vous empêche de dormir ?** Le pirate vient de faire deux essais sur le compte `Administrator` :

```console
root@pc-pirate:~# smbclient -L //192.168.20.10 -U 'Administrator%Le-coffre-est-vide'
session setup failed: NT_STATUS_LOGON_FAILURE
root@pc-pirate:~# smbclient -L //192.168.20.10 -U 'Administrator%Le-coffre-du-cabinet-est-ferme-2024'
session setup failed: NT_STATUS_LOGON_TYPE_NOT_GRANTED
```

Les deux ont échoué. L'un est une simple gêne, l'autre une urgence. Lequel, et à quoi le verrez-vous dans le journal du serveur, où les mots de passe ne sont évidemment pas écrits ?

### Correction

**1. L'administrateur à la porte.** Refusé, tout administrateur qu'il est :

```powershell
PS C:\Users\adm-tech> Get-Content C:\Compta\clients.csv
Get-Content: Access to the path 'C:\Compta\clients.csv' is denied.
PS C:\Users\adm-tech> Start-Process pwsh -Verb RunAs
User Account Control
Do you want to allow this app to make changes to your device?

PowerShell 7
Verified publisher: Microsoft Corporation
File origin: Hard drive on this computer

Yes / No: yes
PS C:\Windows\System32> Get-Content C:\Compta\clients.csv
id;client;solde
1;Boulangerie Dupain;1250.40
2;Garage Moteur;8790.00
3;Cabinet Lumiere;430.15
PS C:\Windows\System32> exit
```

Sa console porte le jeton **filtré**. Le groupe `Administrators` y figure, mais il ne sert plus qu'à refuser. Et `adm-tech` n'est pas dans `Comptables`. Pour NTFS, il ne reste donc plus personne à qui dire oui.

Dans la console élevée, le même compte lit le même fichier : seul le jeton a changé. Le mauvais réflexe, que l'on voit partout, serait d'ajouter `adm-tech` à la liste du dossier. Le problème aurait l'air réglé, et le moindre programme lancé dans sa session pourrait désormais lire la compta. Le garde du corps, on lui répond ; on ne le met pas à la porte.

**2. Lequel vous empêche de dormir ?** Demandons au journal les deux derniers 4625, le plus récent en premier :

```powershell
PS C:\Users\adm-tech> Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625} -MaxEvents 2 | ForEach-Object { $_.Message -split "`n" | Select-String 'Account Name:\s+Admin|Status:' }
	Account Name:		Administrator
	Status:			0xC000015B
	Sub Status:		0x0
	Account Name:		Administrator
	Status:			0xC000006D
	Sub Status:		0xC000006A
```

Le statut `0xC000006D`, c'est l'essai raté ordinaire : mauvais mot de passe. Un serveur visible depuis Internet en reçoit toute la journée. Le statut `0xC000015B` dit : « le mot de passe était **bon**, mais ce compte n'entre pas par ici ». Quelqu'un, dehors, possède la clé. Notre interdiction a tenu, mais il faut changer ce mot de passe sans attendre, et chercher par où il est parti. (Dans notre laboratoire, c'est nous qui avons prêté la clé au pirate : inutile de changer la serrure.)

Le piège est de trier ces lignes par nombre. Mille `0xC000006D` font du bruit, un seul `0xC000015B` est une alarme.

::: summary
- À l'ouverture de session, Windows fabrique un **jeton d'accès** : le SID, tous les groupes (y compris des groupes automatiques comme `INTERACTIVE` ou `NETWORK`) et les privilèges. `whoami /groups` et `whoami /priv` le lisent.
- Un **privilège** autorise une action sur le système (déboguer, sauvegarder, charger un pilote…). Certains, comme `SeDebugPrivilege` ou `SeBackupPrivilege`, valent les pleins pouvoirs.
- Un **droit d'ouverture de session** décide **comment** on peut entrer (devant la machine, par le réseau, par le Bureau à distance). Le **refus** l'emporte toujours sur l'autorisation.
- `secedit /export /areas USER_RIGHTS` liste qui détient quoi ; les comptes y sont écrits en SID (`*S-1-5-32-544` = `Administrators`). `secedit /configure /areas USER_RIGHTS` applique un modèle.
- L'**UAC** donne aux administrateurs un jeton **filtré** au quotidien ; le jeton complet exige une confirmation (`Start-Process pwsh -Verb RunAs`) et n'existe que dans la nouvelle console. Par le réseau, un administrateur local ne reçoit que le jeton filtré : il n'entre pas dans `C$`. Ne touchez ni à `EnableLUA`, ni à `LocalAccountTokenFilterPolicy`.
- Le compte `Administrator` intégré est exempté de l'UAC : interdisez-lui l'accès par le réseau (`SeDenyNetworkLogonRight`). Un refus produit un 4625 de statut `0xC000015B`, signe que le mot de passe était bon.
:::

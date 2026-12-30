# Partie 6 : Savoir ce qui se passe {.part}

::: part-intro
Notre serveur est fermé, entretenu et surveillé une fois par jour. Il reste une question, celle que tout le monde pose après un incident : *que s'est-il passé ?* Windows peut répondre, à condition qu'on lui ait demandé d'écrire, qu'on sache le lire, et que l'intrus n'ait pas emporté le cahier. Cette partie referme les deux derniers défauts de notre état des lieux, l'audit et les journaux, puis vous confie une enquête. Le laboratoire de départ de cette partie est `labs/21-fin-de-la-partie-4.json`, complété par les réglages des chapitres 22 et 23.
:::

## L'audit : qui a fait quoi

Neuf heures. Marie ouvre le partage de la comptabilité : le devis d'un client a disparu. Elle n'y a pas touché. Sophie non plus. Le patron vous regarde :

« Vous qui surveillez tout, dites-moi donc qui l'a effacé. »

Demandons au serveur. Trois numéros d'événement nous intéressent : l'accès à un fichier (4663), le lancement d'un programme (4688), la création d'une tâche planifiée (4698).

```powershell
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Security';Id=4663,4688,4698}
Get-WinEvent: No events were found that match the specified selection criteria.
```

Rien. Pas « rien de grave » : **rien d'écrit**. Vous allez devoir l'expliquer au patron, et faire en sorte que cela n'arrive plus.

### Ce que Windows écrit tout seul

La liste de ce que Windows note s'appelle la **stratégie d'audit**. Nous l'avions aperçue au chapitre 4, regardons-la de près :

```powershell
PS C:\Users\Administrator> auditpol /get "/category:Account Management,Detailed Tracking,Logon/Logoff,Object Access"
System audit policy
Category/Subcategory                      Setting
Logon/Logoff
  Logon                                   Success and Failure
  Logoff                                  Success
  Account Lockout                         Success
  IPsec Main Mode                         No Auditing
  IPsec Quick Mode                        No Auditing
  IPsec Extended Mode                     No Auditing
  Special Logon                           Success
  Other Logon/Logoff Events               No Auditing
  Network Policy Server                   Success and Failure
  User / Device Claims                    No Auditing
  Group Membership                        No Auditing
Object Access
  File System                             No Auditing
  Registry                                No Auditing
  Kernel Object                           No Auditing
  SAM                                     No Auditing
  Certification Services                  No Auditing
  Application Generated                   No Auditing
  Handle Manipulation                     No Auditing
  File Share                              No Auditing
  Filtering Platform Packet Drop          No Auditing
  Filtering Platform Connection           No Auditing
  Other Object Access Events              No Auditing
  Detailed File Share                     No Auditing
  Removable Storage                       No Auditing
  Central Policy Staging                  No Auditing
Detailed Tracking
  Process Creation                        No Auditing
  Process Termination                     No Auditing
  DPAPI Activity                          No Auditing
  RPC Events                              No Auditing
  Plug and Play Events                    No Auditing
Account Management
  User Account Management                 Success
  Computer Account Management             No Auditing
  Security Group Management               Success
  Distribution Group Management           No Auditing
  Application Group Management            No Auditing
  Other Account Management Events         No Auditing
```

Chaque ligne est une **sous-catégorie**. Elle peut noter les succès, les échecs, les deux, ou rien du tout. D'origine, Windows Server surveille bien les comptes et les ouvertures de session. Il ne surveille **pas** les fichiers, ni les programmes, ni les tâches planifiées.

::: question
Pourquoi ne pas tout activer d'un coup ?
:::

Parce qu'un serveur qui note tout ne note plus rien d'utile. `Filtering Platform Connection`, par exemple, écrit une ligne à chaque connexion réseau, des dizaines de milliers par jour. Le journal a une taille fixe : le bavardage chasse l'essentiel. Un bon audit choisit peu d'événements, et les lit.

### Qui est entré

Commençons par ce que nous avons déjà. L'événement **4624** est une ouverture de session réussie. Regroupons-les par type :

```powershell
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Security';Id=4624} | Group-Object { $_.Properties[8].Value } | Sort-Object Count -Descending | Format-Table Count,Name
Count Name
----- ----
   58 3
    9 10
    2 5
    2 8
```

`Properties[8]` est le neuvième champ de l'événement : le **type d'ouverture**. Vous en connaissez déjà deux :

| Type | Signification |
|------|---------------|
| 2 | devant l'écran et le clavier |
| 3 | par le réseau : un partage, PowerShell à distance |
| 4 | une tâche planifiée |
| 5 | un service |
| 7 | déverrouillage de l'écran |
| 8 | par le réseau, avec un mot de passe envoyé tel quel au serveur |
| 10 | Bureau à distance |

Voici le plus récent, en entier :

```powershell
PS C:\Users\Administrator> (Get-WinEvent -FilterHashtable @{LogName='Security';Id=4624} -MaxEvents 1).Message
An account was successfully logged on.

Subject:
	Security ID:		S-1-0-0
	Account Name:		-
	Account Domain:		-
	Logon ID:		0x0

Logon Information:
	Logon Type:		3
	Restricted Admin Mode:	-
	Virtual Account:		No
	Elevated Token:		No

Impersonation Level:		Impersonation

New Logon:
	Security ID:		S-1-5-21-3623811015-3361044348-30300820-1015
	Account Name:		sophie
	Account Domain:		SRV-ARPEGE
	Logon ID:		0x10055
	Linked Logon ID:		0x0
	Network Account Name:	-
	Network Account Domain:	-
	Logon GUID:		{00000000-0000-0000-0000-000000000000}

Process Information:
	Process ID:		0x0
	Process Name:		-

Network Information:
	Workstation Name:	SRV-SAUVEGARDE
	Source Network Address:	192.168.20.20
	Source Port:		40748

Detailed Authentication Information:
	Logon Process:		NtLmSsp
	Authentication Package:	NTLM
	Transited Services:	-
	Package Name (NTLM only):	NTLM V2
	Key Length:		128
```

Deux parties se ressemblent. *Subject* est le programme qui a **demandé** l'ouverture sur cette machine : le système, quand quelqu'un s'assoit devant l'écran, et personne ici (`S-1-0-0`, un tiret), puisque la demande arrive du réseau. *New Logon* est celui qui est **entré**. On confond les deux une fois, puis plus jamais.

Retenez aussi le **Logon ID**. C'est le ticket de vestiaire de la session : on le retrouve dans tout ce que fait l'utilisateur, jusqu'à sa sortie, l'événement **4634**. L'échec, vous le connaissez depuis longtemps : c'est le **4625**.

Quand le compte qui entre a des pouvoirs d'administrateur, un second événement accompagne le premier :

```powershell
PS C:\Users\Administrator> (Get-WinEvent -FilterHashtable @{LogName='Security';Id=4672} -MaxEvents 1).Message
Special privileges assigned to new logon.

Subject:
	Security ID:		S-1-5-21-3623811015-3361044348-30300820-1010
	Account Name:		adm-tech
	Account Domain:		SRV-ARPEGE
	Logon ID:		0x10054

Privileges:		SeSecurityPrivilege
			SeTakeOwnershipPrivilege
			SeLoadDriverPrivilege
			SeBackupPrivilege
			SeRestorePrivilege
			SeDebugPrivilege
			SeSystemEnvironmentPrivilege
			SeImpersonatePrivilege
```

Le **4672** liste les privilèges reçus. `SeDebugPrivilege` permet de fouiller la mémoire des autres programmes, mots de passe compris. Un 4672 à 3 heures du matin mérite qu'on se lève.

### Qui a touché aux comptes

Un intrus qui veut revenir se fabrique volontiers un compte bien à lui. Faisons la même chose, pour voir ce qui s'écrit :

```powershell
PS C:\Users\Administrator> $secret = ConvertTo-SecureString 'Une-lampe-de-poche-1' -AsPlainText -Force
PS C:\Users\Administrator> New-LocalUser essai -Password $secret | Out-Null
PS C:\Users\Administrator> Add-LocalGroupMember Administrators essai
PS C:\Users\Administrator> Remove-LocalUser essai
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Security';Id=4720,4732,4726} -MaxEvents 3 | Format-Table TimeCreated,Id,Message
TimeCreated             Id Message
-----------             -- -------
1/11/2027 12:02:29 PM 4726 A user account was deleted.
1/11/2027 12:02:29 PM 4732 A member was added to a security-enabled local group.
1/11/2027 12:02:29 PM 4720 A user account was created.
```

Tout y est, dans l'ordre : créé (**4720**), ajouté à des groupes (**4732**), supprimé (**4726**). Remarquez qu'effacer le compte n'efface pas son histoire.

Le message complet dit **qui** l'a promu administrateur :

```powershell
PS C:\Users\Administrator> (Get-WinEvent -FilterHashtable @{LogName='Security';Id=4732} -MaxEvents 1).Message
A member was added to a security-enabled local group.

Subject:
	Security ID:		S-1-5-21-3623811015-3361044348-30300820-500
	Account Name:		Administrator
	Account Domain:		SRV-ARPEGE
	Logon ID:		0x10056

Member:
	Security ID:		S-1-5-21-3623811015-3361044348-30300820-1016
	Account Name:		-

Group:
	Security ID:		S-1-5-32-544
	Group Name:		Administrators
	Group Domain:		Builtin

Additional Information:
	Privileges		-
```

::: info
Le membre ajouté n'apparaît que par son **SID**, le long numéro qui commence par `S-1-5-21`. C'est normal : Windows note l'identité, pas le nom, puisqu'un nom peut changer. Le 4720 qui précède porte le même SID, et le nom qui va avec.
:::

Reste le verrouillage. Quelqu'un essaie six fois un mauvais mot de passe sur le compte de Sophie, depuis le serveur de sauvegarde :

```console
root@srv-sauvegarde:~# for i in 1 2 3 4 5 6; do smbclient //192.168.20.10/Compta -U 'sophie%Compta2023' -c 'ls'; done
session setup failed: NT_STATUS_LOGON_FAILURE
session setup failed: NT_STATUS_LOGON_FAILURE
session setup failed: NT_STATUS_LOGON_FAILURE
session setup failed: NT_STATUS_LOGON_FAILURE
session setup failed: NT_STATUS_LOGON_FAILURE
session setup failed: NT_STATUS_ACCOUNT_LOCKED_OUT
```

Le cinquième échec a verrouillé le compte, la sixième réponse l'avoue. Côté serveur :

```powershell
PS C:\Users\Administrator> (Get-WinEvent -FilterHashtable @{LogName='Security';Id=4740} -MaxEvents 1).Message
A user account was locked out.

Subject:
	Security ID:		S-1-5-18
	Account Name:		SRV-ARPEGE$
	Account Domain:		WORKGROUP
	Logon ID:		0x3E7

Account That Was Locked Out:
	Security ID:		S-1-5-21-3623811015-3361044348-30300820-1015
	Account Name:		sophie

Additional Information:
	Caller Computer Name:	SRV-SAUVEGARDE
PS C:\Users\Administrator> net user sophie /active:yes
The command completed successfully.
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Security';Id=4767} -MaxEvents 1 | Format-Table TimeCreated,Id,Message
TimeCreated             Id Message
-----------             -- -------
1/11/2027 12:02:29 PM 4767 A user account was unlocked.
```

Le **4740** contient le champ le plus utile de tout ce chapitre, *Caller Computer Name* : la machine **d'où viennent** les essais. Neuf fois sur dix, c'est un téléphone ou un lecteur réseau resté sur l'ancien mot de passe. La dixième fois, vous savez où aller.

`net user sophie /active:yes` déverrouille le compte, et le **4767** note que c'est vous.

### Ce qu'il faut allumer

Trois sous-catégories nous manquent, et un réglage de registre :

```powershell
PS C:\Users\Administrator> auditpol /set /subcategory:"Process Creation" /success:enable
The command was successfully executed.
PS C:\Users\Administrator> auditpol /set /subcategory:"Other Object Access Events" /success:enable
The command was successfully executed.
PS C:\Users\Administrator> auditpol /set /subcategory:"Security System Extension" /success:enable
The command was successfully executed.
PS C:\Users\Administrator> New-Item HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System\Audit -Force | Out-Null
PS C:\Users\Administrator> Set-ItemProperty HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System\Audit ProcessCreationIncludeCmdLine_Enabled 1 -Type DWord
```

- `Process Creation` : chaque programme lancé (**4688**) ;
- `Other Object Access Events` : les tâches planifiées (**4698** et suivants) ;
- `Security System Extension` : l'installation d'un service (**4697**). Le `WinTurbo` du cousin y aurait gagné une ligne de plus.

La valeur `ProcessCreationIncludeCmdLine_Enabled` ajoute au 4688 la **ligne de commande**. Sans elle, on saurait que `net.exe` a tourné. Avec elle, on sait ce qu'on lui a demandé :

```powershell
PS C:\Users\Administrator> net user support2 Un-secret-mal-garde-1 /add
The command completed successfully.
PS C:\Users\Administrator> net user support2 /delete
The command completed successfully.
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Security';Id=4688} -MaxEvents 2 | ForEach-Object { "$($_.Properties[1].Value) : $($_.Properties[8].Value)" }
Administrator : "C:\Windows\System32\net.exe" user support2 /delete
Administrator : "C:\Windows\System32\net.exe" user support2 Un-secret-mal-garde-1 /add
```

La colonne de gauche dit qui, celle de droite dit quoi. Mais lisez bien la seconde ligne : le mot de passe y est, **en clair**, à la disposition de tous ceux qui lisent le journal.

::: warning
Une fois la ligne de commande enregistrée, ne tapez plus jamais un secret dans une commande. `net user support2 *` le demande sans l'afficher, et `Read-Host -AsSecureString` fait de même en PowerShell.
:::

Au tour des tâches planifiées, la cachette préférée des intrus parce qu'elles survivent à un redémarrage :

```powershell
PS C:\Users\Administrator> $action = New-ScheduledTaskAction -Execute notepad.exe
PS C:\Users\Administrator> Register-ScheduledTask Essai -Action $action | Out-Null
PS C:\Users\Administrator> Unregister-ScheduledTask Essai -Confirm:$false
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Security';Id=4698,4699} -MaxEvents 2 | ForEach-Object { "$($_.Id) $($_.Properties[1].Value) $($_.Properties[4].Value)" }
4699 Administrator \Essai
4698 Administrator \Essai
```

Création et suppression, avec l'auteur. Le message complet contient toute la définition de la tâche, donc le programme qu'elle lançait, même si elle n'existe plus.

### Qui a lu le fichier des clients

Il est temps de répondre au patron. La sous-catégorie s'appelle `File System`. On l'allume, on lit le fichier, on regarde :

```powershell
PS C:\Users\Administrator> auditpol /set /subcategory:"File System" /success:enable /failure:enable
The command was successfully executed.
PS C:\Users\Administrator> Get-Content C:\Compta\clients.csv
id;client;solde
1;Boulangerie Dupain;1250.40
2;Garage Moteur;8790.00
3;Cabinet Lumiere;430.15
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Security';Id=4663}
Get-WinEvent: No events were found that match the specified selection criteria.
```

Toujours rien ! Et c'est voulu. Un serveur ouvre des milliers de fichiers par minute ; s'il fallait tous les noter, le disque n'y suffirait pas. Il faut donc une **seconde** condition : dire quels fichiers comptent.

Chaque fichier porte déjà une liste qui dit qui a le **droit** d'y toucher. C'est la DACL, celle du chapitre 7. Il en a une autre, vide d'origine, qui dit quels accès doivent être **notés** : la **SACL**. La première est le videur, la seconde est le registre à l'entrée.

```powershell
PS C:\Users\Administrator> $droits = 'ReadData,WriteData,Delete'
PS C:\Users\Administrator> $regle = New-Object System.Security.AccessControl.FileSystemAuditRule('Everyone',$droits,'ContainerInherit,ObjectInherit','None','Success,Failure')
PS C:\Users\Administrator> $acl = Get-Acl C:\Compta -Audit
PS C:\Users\Administrator> $acl.AddAuditRule($regle)
PS C:\Users\Administrator> Set-Acl C:\Compta $acl
PS C:\Users\Administrator> (Get-Acl C:\Compta\clients.csv -Audit).Audit | Format-List FileSystemRights,AuditFlags,IdentityReference,IsInherited
FileSystemRights  : ReadData, WriteData, Delete
AuditFlags        : Success, Failure
IdentityReference : Everyone
IsInherited       : True
```

La règle se lit de gauche à droite :

- `Everyone` : on surveille tout le monde. L'intrus ne préviendra pas du compte qu'il utilise ;
- `ReadData,WriteData,Delete` : lire, écrire, effacer. Rien d'autre ;
- `ContainerInherit,ObjectInherit` : la règle descend dans les sous-dossiers et les fichiers ;
- `Success,Failure` : les accès réussis **et** les refus.

La dernière ligne le confirme : `clients.csv`, qui existait bien avant nous, a reçu la règle par **héritage**.

::: info
Le `-Audit` de `Get-Acl` n'est pas décoratif : lire une SACL est un pouvoir d'administrateur, et il faut le demander.
:::

Laissons maintenant la comptabilité travailler. Marie copie la liste des clients et dépose un devis ; un peu plus tard, Sophie l'efface :

```console
root@srv-sauvegarde:~# echo 'devis;12' > devis.csv
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'marie%Trois-cafes-sans-sucre!' -c 'get clients.csv; put devis.csv'
getting file \clients.csv of size 94 as clients.csv (91.8 KiloBytes/sec) (average 91.8 KiloBytes/sec)
putting file devis.csv as \devis.csv (90000.0 kb/s) (average inf kb/s)
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'sophie%Un-bureau-pres-de-la-fenetre!' -c 'del devis.csv'
```

Le serveur a-t-il vu quelque chose ?

```powershell
PS C:\Users\Administrator> $sens = @{'0x1'='lit'; '0x6'='ecrit'; '0x10000'='efface'}
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Security';Id=4663} -MaxEvents 3 | Sort-Object RecordId | ForEach-Object { "$($_.TimeCreated) $($_.Properties[1].Value) $($sens[$_.Properties[9].Value]) $($_.Properties[6].Value)" }
01/11/2027 12:02:29 marie lit C:\Compta\clients.csv
01/11/2027 12:02:29 marie ecrit C:\Compta\devis.csv
01/11/2027 12:02:29 sophie efface C:\Compta\devis.csv
```

Voilà la réponse que le patron attendait : une heure, un nom, un verbe, un fichier. Le petit dictionnaire `$sens` traduit le **masque d'accès**, un code qui résume ce qui a été fait. Trois valeurs suffisent au quotidien :

| Masque | Texte de Windows | En français |
|--------|------------------|-------------|
| `0x1` | `ReadData` | lire |
| `0x6` | `WriteData`, `AppendData` | écrire |
| `0x10000` | `DELETE` | effacer |

Et l'événement d'origine :

```powershell
PS C:\Users\Administrator> (Get-WinEvent -FilterHashtable @{LogName='Security';Id=4663} -MaxEvents 1).Message
An attempt was made to access an object.

Subject:
	Security ID:		S-1-5-21-3623811015-3361044348-30300820-1015
	Account Name:		sophie
	Account Domain:		SRV-ARPEGE
	Logon ID:		0x10058

Object:
	Object Server:		Security
	Object Type:		File
	Object Name:		C:\Compta\devis.csv
	Handle ID:		0x210
	Resource Attributes:	S:AI

Process Information:
	Process ID:		0x4
	Process Name:

Access Request Information:
	Accesses:		DELETE

	Access Mask:		0x10000
```

*Process ID* vaut `0x4` et le nom du programme est vide. C'est la signature d'un accès **par le partage** : c'est Windows lui-même, le processus numéro 4, qui ouvre le fichier pour le compte de Sophie. Si le fichier avait été effacé sur le serveur, vous liriez `pwsh.exe` ou `explorer.exe`.

::: question
Et si Sophie jure que ce n'était pas elle ?
:::

Elle a peut-être raison. Le journal connaît des **comptes**, pas des personnes. Il prouve qu'on a utilisé le mot de passe de Sophie. C'est aussi pour cela que nous avons donné à chacun le sien : un compte partagé rend l'audit inutile.

### Combien ça coûte

Toute surveillance se paie en lignes. Comptons-les :

```powershell
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Security'} | Group-Object Id | Sort-Object Count -Descending | Select-Object -First 6 | Format-Table Count,Name
Count Name
----- ----
   73 4624
   67 4634
   40 4625
   25 4672
   15 4732
   10 4798
```

Refaites ce compte après une journée normale. Si un numéro écrase tous les autres, posez-vous une seule question : *l'ai-je déjà lu ?* Si la réponse est non, restreignez la règle, ou éteignez la sous-catégorie.

Pour nous, la règle porte sur **un** dossier, celui qui ferait mal. Auditer `C:\` en entier est l'erreur classique : en une heure, le journal ne parle plus que de Windows.

### Garder la recette, protéger le cahier

La stratégie d'audit est un réglage comme les autres, qu'un visiteur peut défaire. Mettons-en une copie avec nos inventaires :

```powershell
PS C:\Users\Administrator> auditpol /backup /file:C:\Administration\audit.csv
The command was successfully executed.
PS C:\Users\Administrator> Get-Content C:\Administration\audit.csv | Select-String 'File System|Process Creation'
SRV-ARPEGE,System,File System,{0CCE921D-69AE-11D9-BED3-505054503030},Success and Failure,,3
SRV-ARPEGE,System,Process Creation,{0CCE922B-69AE-11D9-BED3-505054503030},Success,,1
```

`auditpol /restore /file:` la remettra en place.

Il reste un trou, et il est de taille. Si vous étiez l'intrus, que feriez-vous en partant ?

```powershell
PS C:\Users\Administrator> wevtutil cl Security
PS C:\Users\Administrator> Get-WinEvent -LogName Security | Format-List Id,RecordId,Message
Id       : 1102
RecordId : 1301
Message  : The audit log was cleared.
Subject:
	Security ID:	S-1-5-21-3623811015-3361044348-30300820-500
	Account Name:	Administrator
	Domain Name:	SRV-ARPEGE
	Logon ID:	0x10056
```

Une commande, et des semaines d'histoire ont disparu : les connexions, les comptes, le devis effacé par Sophie. Windows proteste à sa façon, en écrivant un **1102** en tête du journal vide, avec le nom du coupable. Vous savez **qu'on** a effacé, et avec quel compte. Mais vous ne saurez jamais **quoi**.

C'est une alarme, pas une preuve. Le défaut n° 9 est fermé, et le n° 10 vient de vous montrer pourquoi il figurait dans la liste. Au prochain chapitre, les journaux déménagent.

### À vous de jouer

**1. Le cahier muet.** Un collègue a trouvé que le serveur « écrivait beaucoup », et il a fait un peu de silence. Quelqu'un lit ensuite le fichier des clients :

```powershell
PS C:\Users\Administrator> auditpol /set /subcategory:"File System" /success:disable /failure:disable
The command was successfully executed.
PS C:\Users\Administrator> Get-Content C:\Compta\clients.csv | Select-Object -First 1
id;client;solde
```

Oubliez que vous venez de lire la commande. Vous savez seulement que `C:\Administration\audit.csv` contient la bonne recette. Trouvez ce qui a changé, qui l'a changé, et remettez tout en place d'un seul geste. Un indice : Windows note tout changement de la stratégie d'audit sous le numéro **4719**.

**2. Deux lectures, deux traces.** Sophie copie `clients.csv` depuis le réseau. Au même moment, vous l'ouvrez dans la console du serveur. Deux événements 4663 s'écrivent. Quel champ sera différent, en dehors du nom de compte ? Répondez avant de regarder.

### Correction

**1. Le cahier muet.** On photographie la stratégie du moment, et on la compare à la bonne :

```powershell
PS C:\Users\Administrator> auditpol /backup /file:C:\audit-actuel.csv
The command was successfully executed.
PS C:\Users\Administrator> Compare-Object (Get-Content C:\Administration\audit.csv) (Get-Content C:\audit-actuel.csv) | Format-List SideIndicator,InputObject
SideIndicator : =>
InputObject   : SRV-ARPEGE,System,File System,{0CCE921D-69AE-11D9-BED3-505054503030},No Auditing,,0

SideIndicator : <=
InputObject   : SRV-ARPEGE,System,File System,{0CCE921D-69AE-11D9-BED3-505054503030},Success and Failure,,3
PS C:\Users\Administrator> (Get-WinEvent -FilterHashtable @{LogName='Security';Id=4719} -MaxEvents 1).Message
System audit policy was changed.

Subject:
	Security ID:		S-1-5-21-3623811015-3361044348-30300820-500
	Account Name:		Administrator
	Account Domain:		SRV-ARPEGE
	Logon ID:		0x10056

Audit Policy Change:
	Category:		Object Access
	Subcategory:		File System
	Subcategory GUID:	{0CCE921D-69AE-11D9-BED3-505054503030}
	Changes:		Success Removed, Failure Removed
```

La flèche `<=` montre la ligne de notre recette, `=>` celle du serveur : `File System` est passé à `No Auditing`. Et l'événement **4719**, « la stratégie d'audit a été modifiée », donne le nom du coupable. Windows écrit celui-ci même quand on lui demande de se taire : faire taire un témoin, c'est déjà un témoignage.

Pas besoin de retrouver la bonne ligne `auditpol /set` :

```powershell
PS C:\Users\Administrator> auditpol /restore /file:C:\Administration\audit.csv
The command was successfully executed.
PS C:\Users\Administrator> Remove-Item C:\audit-actuel.csv
PS C:\Users\Administrator> auditpol /get /subcategory:"File System"
System audit policy
Category/Subcategory                      Setting
Object Access
  File System                             Success and Failure
```

L'erreur classique est de tout réactiver « pour être sûr ». Vous auriez réparé le silence en inventant le vacarme. Notez aussi ce qui est perdu pour de bon : la lecture du fichier, tout à l'heure, n'a laissé aucune trace. On répare l'avenir, jamais le passé.

**2. Deux lectures, deux traces.** Sophie se sert par le réseau :

```console
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'sophie%Un-bureau-pres-de-la-fenetre!' -c 'get clients.csv'
getting file \clients.csv of size 94 as clients.csv (91.8 KiloBytes/sec) (average 91.8 KiloBytes/sec)
```

Puis c'est notre tour, et nous comparons :

```powershell
PS C:\Users\Administrator> Get-Content C:\Compta\clients.csv | Out-Null
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName='Security';Id=4663} -MaxEvents 2 | Format-List @{n='Compte';e={$_.Properties[1].Value}},@{n='Processus';e={$_.Properties[10].Value}},@{n='Programme';e={$_.Properties[11].Value}}
Compte    : Administrator
Processus : 0x148c
Programme : C:\Program Files\PowerShell\7\pwsh.exe

Compte    : sophie
Processus : 0x4
Programme :
```

Pour Sophie, processus `0x4` et pas de programme : c'est Windows qui a ouvert le fichier à sa place, à travers le partage. Pour nous, `pwsh.exe`, avec son numéro. Vous savez donc, sans interroger personne, si le coupable était devant le serveur ou de l'autre côté du câble.

::: summary
- Windows n'écrit que ce qu'on lui demande : `auditpol /get` montre la **stratégie d'audit**, `auditpol /set` la change.
- D'origine : les comptes (**4720**, **4732**, **4726**, **4740**) et les sessions (**4624**, **4625**, **4634**, **4672**). À ajouter : programmes (**4688**), services (**4697**), tâches (**4698**), fichiers (**4663**).
- Le **4740** donne la machine d'où viennent les essais, dans *Caller Computer Name*.
- La ligne de commande dans le 4688 est précieuse, mais elle contient aussi les mots de passe qu'on y tape.
- Auditer un fichier demande **deux** réglages : la sous-catégorie `File System` et une règle dans la **SACL**.
- On surveille peu de choses, mais on les lit. Auditer tout le disque revient à ne rien auditer.
- Un journal connaît des comptes, pas des personnes.
- Effacer le journal laisse un **1102**, et rien d'autre.
:::

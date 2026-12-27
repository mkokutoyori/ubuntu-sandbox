## TP : la remplaçante pressée

Le domaine tourne, les postes obéissent, les vieux mots de passe sont morts. Il faut donc que quelqu'un vienne tout casser. Vous connaissez la règle : l'énoncé, les indices, la correction, dans cet ordre.

### Le cahier des charges

Vous partez trois jours en formation. Une remplaçante assure l'intérim, pleine de bonne volonté et débordée. Paul n'arrive pas à installer un logiciel, Marie se plaint d'une imprimante, un prestataire réclame un accès « tout de suite ». Elle dépanne tout le monde, vite.

C'est vous qui jouez son rôle. D'abord sur `SRV-DOMAINE` :

```powershell
PS C:\Users\Administrator> Add-ADGroupMember 'Domain Admins' paul
PS C:\Users\Administrator> Set-ADUser paul -PasswordNeverExpires $true
PS C:\Users\Administrator> New-ADUser assistance -DisplayName 'Assistance' -UserPrincipalName assistance@arpege.lan -Path "OU=Personnel,OU=Cabinet,DC=arpege,DC=lan" -AccountPassword (Read-Host "Mot de passe" -AsSecureString) -Enabled $true
Mot de passe:
PS C:\Users\Administrator> Add-ADGroupMember 'Enterprise Admins' assistance
PS C:\Users\Administrator> Set-GPLink 'Postes - protections' -Target 'OU=Postes,OU=Cabinet,DC=arpege,DC=lan' -LinkEnabled No | Out-Null
```

Puis sur `PC-COMPTA` :

```powershell
PS C:\Users\Administrator> Add-LocalGroupMember Administrators ARPEGE\marie
PS C:\Users\Administrator> Remove-Item 'HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\DNSClient' -Recurse
PS C:\Users\Administrator> gpupdate /force
Updating policy...

Computer Policy update has completed successfully.
User Policy update has completed successfully.
PS C:\Users\Administrator> Restart-Service Dnscache -Force
```

Oubliez tout, revenez de formation. Votre mission :

1. **Les chefs.** Qui est aujourd'hui tout-puissant dans le domaine ? Qui ne devrait pas l'être ?
2. **Les éternels.** Quels comptes ont un mot de passe qui n'expire jamais ? Un compte vous est inconnu : depuis quand existe-t-il ?
3. **Le poste.** Marie dit que « ça marche beaucoup mieux ». Mauvais signe. Que s'est-il passé sur `PC-COMPTA` ?
4. **La cause.** Pourquoi la stratégie `Postes - protections` ne fait-elle plus son travail ?
5. **Réparez** le domaine et le poste, sans empêcher personne de travailler.
6. **Une embauche.** Hugo Perrin arrive lundi à la comptabilité. Préparez son compte.
7. **Le contrôle du matin.** Écrivez un script qui surveille l'annuaire comme celui du chapitre 21 surveille le serveur, et prouvez qu'il voit clair.
8. **La contre-visite.** Marie travaille-t-elle ? Que voit le pirate ?

### Indices

- quatre groupes commandent tout : `Domain Admins`, `Enterprise Admins`, `Schema Admins` et `Administrators` ;
- un groupe peut contenir un groupe : `Get-ADGroupMember -Recursive` va jusqu'aux personnes ;
- `Search-ADAccount` cherche les comptes par leur **état** ;
- `gpresult /r /scope computer` montre les stratégies appliquées, `Get-GPInheritance` montre celles qui **devraient** l'être ;
- `whenCreated` est une propriété que `Get-ADUser` n'affiche que si on la demande ;
- `-ChangePasswordAtLogon` oblige à choisir un nouveau mot de passe à la première ouverture de session.

### Correction

#### 1. Les chefs

```powershell
PS C:\Users\Administrator> foreach ($groupe in 'Domain Admins','Enterprise Admins','Schema Admins','Administrators') { Get-ADGroupMember $groupe -Recursive | ForEach-Object { "$groupe : $($_.SamAccountName)" } }
Domain Admins : Administrator
Domain Admins : adm-domaine
Domain Admins : paul
Enterprise Admins : Administrator
Enterprise Admins : assistance
Schema Admins : Administrator
Administrators : Administrator
Administrators : adm-domaine
Administrators : paul
Administrators : assistance
```

Le chapitre 28 avait laissé deux personnes dans `Domain Admins`. Elles sont trois : `paul` est devenu maître du cabinet, pour installer **un** logiciel. Et une inconnue, `assistance`, est dans `Enterprise Admins`, le seul groupe plus puissant encore.

La liste `Administrators` les répète tous, puisque les deux autres groupes y sont contenus. Sans `-Recursive`, vous n'y auriez vu que des noms de groupes, tous légitimes. Retenez cette commande : ces quatre groupes se relisent **chaque semaine**, et la liste doit tenir sur les doigts d'une main.

#### 2. Les éternels

```powershell
PS C:\Users\Administrator> Search-ADAccount -PasswordNeverExpires -UsersOnly | Format-Table Name,Enabled
Name Enabled
---- -------
paul    True
PS C:\Users\Administrator> Get-ADUser assistance -Properties whenCreated | Format-List Name,Enabled,DistinguishedName,whenCreated
Name              : assistance
Enabled           : True
DistinguishedName : CN=assistance,OU=Personnel,OU=Cabinet,DC=arpege,DC=lan
whenCreated       : 1/12/2027 7:37:24 AM
```

Paul cumule : tout-puissant, et avec un mot de passe qui n'expirera jamais. Quant à `assistance`, elle est rangée parmi le personnel, elle est active, et sa date de création tombe pendant votre absence. Un compte au nom vague, créé pour un prestataire dont personne n'a noté le nom : `stagiaire` a fait des petits.

#### 3. Le poste

```powershell
PS C:\Users\Administrator> gpresult /r /scope computer
Microsoft (R) Windows (R) Operating System Group Policy Result tool v2.0
Copyright (C) Microsoft Corp. 1981-2001

RSOP data for  on PC-COMPTA : Logging Mode
-------------------------------------------

OS Configuration:            Member Workstation
OS Version:                  10.0.22631 N/A Build 22631
Site Name:                   Default-First-Site-Name
Roaming Profile:
Local Profile:
Connected over a slow link?: No

COMPUTER SETTINGS
------------------
    CN=PC-COMPTA,OU=Postes,OU=Cabinet,DC=arpege,DC=lan
    Last time Group Policy was applied: 1/12/2027 at 7:37:24 AM
    Group Policy was applied from:      SRV-DOMAINE.arpege.lan
    Group Policy slow link threshold:   500 kbps
    Domain Name:                        ARPEGE
    Domain Type:                        Windows 2008 or later

    Applied Group Policy Objects
    -----------------------------
        Postes - LAPS
        Default Domain Policy

    The following GPOs were not applied because they were filtered out
    -------------------------------------------------------------------
        Local Group Policy
            Filtering:  Not Applied (Empty)

    The computer is a part of the following security groups
    -------------------------------------------------------
        Domain Computers
        Everyone
        BUILTIN\Administrators
        BUILTIN\Users
        NT AUTHORITY\NETWORK
        NT AUTHORITY\Authenticated Users
        This Organization
        System Mandatory Level
PS C:\Users\Administrator> Get-LocalGroupMember Administrators | Format-Table Name
Name
----
PC-COMPTA\Administrator
ARPEGE\Domain Admins
ARPEGE\GG-Support
ARPEGE\marie
PS C:\Users\Administrator> Get-NetUDPEndpoint -LocalPort 5355,5353 | Format-Table LocalPort
LocalPort
---------
     5355
     5355
     5353
     5353
```

Trois anomalies :

- `gpresult` ne cite plus que `Postes - LAPS` et la stratégie du domaine : `Postes - protections` a disparu ;
- `ARPEGE\marie` est administratrice de son poste. Le prochain programme qu'elle ouvrira par erreur aura tous les droits ;
- les ports 5353 et 5355 parlent de nouveau.

#### 4. La cause

La GPO n'a pas été supprimée, sinon quelqu'un l'aurait remarqué. Demandons au tiroir ce qui s'applique à lui :

```powershell
PS C:\Users\Administrator> (Get-GPInheritance 'OU=Postes,OU=Cabinet,DC=arpege,DC=lan').GpoLinks | Format-Table DisplayName,Enabled,Order
DisplayName          Enabled Order
-----------          ------- -----
Postes - protections   False     1
Postes - LAPS           True     2
```

`Enabled : False`. Le lien existe toujours, mais il est **débranché**. C'est ce qu'on fait pour tester (« est-ce la stratégie qui bloque l'imprimante ? »), et ce qu'on oublie de défaire. L'écran, d'ailleurs, ne se verrouillait plus non plus après dix minutes. Voilà ce qui « marchait beaucoup mieux ».

#### 5. Réparer

Le domaine d'abord : c'est là que se trouve le danger.

```powershell
PS C:\Users\Administrator> Disable-ADAccount assistance
PS C:\Users\Administrator> Remove-ADGroupMember 'Enterprise Admins' assistance -Confirm:$false
PS C:\Users\Administrator> Remove-ADGroupMember 'Domain Admins' paul -Confirm:$false
PS C:\Users\Administrator> Set-ADUser paul -PasswordNeverExpires $false
PS C:\Users\Administrator> Set-GPLink 'Postes - protections' -Target 'OU=Postes,OU=Cabinet,DC=arpege,DC=lan' -LinkEnabled Yes | Out-Null
PS C:\Users\Administrator> foreach ($groupe in 'Domain Admins','Enterprise Admins','Schema Admins','Administrators') { Get-ADGroupMember $groupe -Recursive | ForEach-Object { "$groupe : $($_.SamAccountName)" } }
Domain Admins : Administrator
Domain Admins : adm-domaine
Enterprise Admins : Administrator
Schema Admins : Administrator
Administrators : Administrator
Administrators : adm-domaine
```

`assistance` est désactivée **avant** d'être retirée du groupe : on coupe d'abord l'accès, on range ensuite. Nous la gardons quelques jours, le temps d'identifier le prestataire et de lire ce qu'il a fait.

::: question
Et Paul, avec son logiciel ?
:::

Il l'aura. Le dépanneur passera l'installer, avec le compte `depannage` ou le mot de passe LAPS de la machine. Il y a presque toujours une façon de rendre service sans donner les clés du bâtiment. Et comme Paul a été administrateur du domaine pendant trois jours, on lui demande aussi de changer son mot de passe.

Le poste ensuite :

```powershell
PS C:\Users\Administrator> Remove-LocalGroupMember Administrators ARPEGE\marie
PS C:\Users\Administrator> gpupdate /force
Updating policy...

Computer Policy update has completed successfully.
User Policy update has completed successfully.
PS C:\Users\Administrator> Get-NetUDPEndpoint | Where-Object LocalPort -in 5353,5355
PS C:\Users\Administrator> gpresult /r /scope computer
Microsoft (R) Windows (R) Operating System Group Policy Result tool v2.0
Copyright (C) Microsoft Corp. 1981-2001

RSOP data for  on PC-COMPTA : Logging Mode
-------------------------------------------

OS Configuration:            Member Workstation
OS Version:                  10.0.22631 N/A Build 22631
Site Name:                   Default-First-Site-Name
Roaming Profile:
Local Profile:
Connected over a slow link?: No

COMPUTER SETTINGS
------------------
    CN=PC-COMPTA,OU=Postes,OU=Cabinet,DC=arpege,DC=lan
    Last time Group Policy was applied: 1/12/2027 at 7:37:24 AM
    Group Policy was applied from:      SRV-DOMAINE.arpege.lan
    Group Policy slow link threshold:   500 kbps
    Domain Name:                        ARPEGE
    Domain Type:                        Windows 2008 or later

    Applied Group Policy Objects
    -----------------------------
        Postes - protections
        Postes - LAPS
        Default Domain Policy

    The following GPOs were not applied because they were filtered out
    -------------------------------------------------------------------
        Local Group Policy
            Filtering:  Not Applied (Empty)

    The computer is a part of the following security groups
    -------------------------------------------------------
        Domain Computers
        Everyone
        BUILTIN\Administrators
        BUILTIN\Users
        NT AUTHORITY\NETWORK
        NT AUTHORITY\Authenticated Users
        This Organization
        System Mandatory Level
```

`Postes - protections` est revenue dans la liste, et les deux ports se sont tus. Une dernière précaution, si vous êtes prudent : le compte `krbtgt`. Quelqu'un qui a été administrateur du domaine a pu en copier le secret et fabriquer ses propres bracelets. Dans une vraie enquête, on renouvelle son mot de passe **deux fois**, puisque l'annuaire accepte encore le précédent.

#### 6. Bienvenue, Hugo

```powershell
PS C:\Users\Administrator> New-ADUser hugo -DisplayName 'Hugo Perrin' -UserPrincipalName hugo@arpege.lan -Path "OU=Personnel,OU=Cabinet,DC=arpege,DC=lan" -AccountPassword (Read-Host "Mot de passe provisoire" -AsSecureString) -ChangePasswordAtLogon $true -Enabled $true
Mot de passe provisoire:
PS C:\Users\Administrator> Add-ADGroupMember GG-Comptabilite hugo
PS C:\Users\Administrator> Get-ADGroupMember GG-Comptabilite | Format-Table name
name
----
marie
sophie
hugo
```

Deux commandes, et Hugo a son poste, son partage et toutes les règles du cabinet : le groupe lui donne les droits, le tiroir lui donne les réglages. `-ChangePasswordAtLogon $true` fait du mot de passe provisoire un mot de passe jetable : vous ne connaîtrez pas le vrai, et c'est très bien ainsi.

#### 7. Le contrôle du matin

Même recette qu'au chapitre 21 : une photographie du domaine en bonne santé, et un script qui compare.

```powershell
PS C:\Users\Administrator> New-Item -ItemType Directory C:\Administration | Out-Null
PS C:\Users\Administrator> icacls C:\Administration /inheritance:r /grant "Administrators:(OI)(CI)F" /grant "SYSTEM:(OI)(CI)F" | Out-Null
PS C:\Users\Administrator> $chefs = foreach ($groupe in 'Domain Admins','Enterprise Admins','Schema Admins','Administrators') { Get-ADGroupMember $groupe -Recursive | ForEach-Object { "$groupe : $($_.SamAccountName)" } }
PS C:\Users\Administrator> $chefs | Set-Content C:\Administration\chefs.txt
PS C:\Users\Administrator> @'
>> $chefs = foreach ($groupe in 'Domain Admins','Enterprise Admins','Schema Admins','Administrators') { Get-ADGroupMember $groupe -Recursive | ForEach-Object { "$groupe : $($_.SamAccountName)" } }
>> $ecarts = Compare-Object (Get-Content C:\Administration\chefs.txt) $chefs
>> "Chefs en plus ou en moins : $($ecarts.InputObject -join ', ')"
>> "Mots de passe eternels    : $((Search-ADAccount -PasswordNeverExpires -UsersOnly).Name -join ', ')"
>> $liens = (Get-GPInheritance 'OU=Postes,OU=Cabinet,DC=arpege,DC=lan').GpoLinks | Where-Object { -not $_.Enabled }
>> "Strategies debranchees    : $($liens.DisplayName -join ', ')"
>> '@ | Set-Content C:\Administration\domaine.ps1
PS C:\Users\Administrator> pwsh -File C:\Administration\domaine.ps1
Chefs en plus ou en moins :
Mots de passe eternels    :
Strategies debranchees    :
```

Trois lignes, qui doivent rester vides. Chacune correspond à une bêtise de la remplaçante. C'est une bonne méthode, d'ailleurs : après chaque incident, on ajoute au contrôle la ligne qui l'aurait vu.

On le confie à la tâche de 6 heures, et l'on provoque une anomalie :

```powershell
PS C:\Users\Administrator> $action = New-ScheduledTaskAction -Execute pwsh.exe -Argument "-Command C:\Administration\domaine.ps1 > C:\Administration\domaine.txt"
PS C:\Users\Administrator> $heure = New-ScheduledTaskTrigger -Daily -At 6am
PS C:\Users\Administrator> Register-ScheduledTask -TaskName Arpege-Domaine -Action $action -Trigger $heure -User SYSTEM -RunLevel Highest | Out-Null
PS C:\Users\Administrator> Add-ADGroupMember 'Schema Admins' depannage
```

Le lendemain matin :

```powershell
PS C:\Users\Administrator> Get-Content C:\Administration\domaine.txt
Chefs en plus ou en moins : Schema Admins : depannage
Mots de passe eternels    :
Strategies debranchees    :
PS C:\Users\Administrator> Remove-ADGroupMember 'Schema Admins' depannage -Confirm:$false
PS C:\Users\Administrator> pwsh -File C:\Administration\domaine.ps1
Chefs en plus ou en moins :
Mots de passe eternels    :
Strategies debranchees    :
```

`Schema Admins : depannage`. Le rapport nomme le groupe et l'intrus. Nous le retirons, et la ligne redevient vide.

::: info
`Schema Admins` devrait d'ailleurs être **vide** en temps normal. On y met quelqu'un le jour où l'on modifie le schéma, comme pour LAPS, et on l'en retire le soir. Si vous avez envie de le faire, n'oubliez pas de refaire la photographie !
:::

#### 8. La contre-visite

Marie, depuis son poste où elle n'est plus administratrice :

```powershell
PS C:\Users\Administrator> runas /user:ARPEGE\marie powershell
Enter the password for ARPEGE\marie:
Attempting to start powershell as user "ARPEGE\marie" ...
PowerShell 7.6.0
PS C:\Users\marie> Get-Content \\SRV-ARPEGE\Compta\clients.csv
id;client;solde
1;Boulangerie Dupain;1250.40
2;Garage Moteur;8790.00
3;Cabinet Lumiere;430.15
PS C:\Users\marie> exit
```

Et l'adversaire, devant le contrôleur :

```console
user@pc-pirate:~$ nmap -Pn 192.168.20.30
Starting Nmap 7.94 ( https://nmap.org ) at 2027-01-13 07:37 UTC
Nmap scan report for 192.168.20.30
Host is up.
All 1000 scanned ports on 192.168.20.30 are in ignored states.
Not shown: 1000 filtered tcp ports (no-response)

Nmap done: 1 IP address (1 host up) scanned in 201.00 seconds
```

### Bilan de la partie

Où sont passés nos problèmes de machines solitaires ?

| Avant | Maintenant |
|-------|------------|
| un compte par personne **et par machine** | un compte par personne |
| chaque serveur gardait une empreinte du mot de passe | un ticket Kerberos, valable quelques heures |
| les réglages se faisaient à la main, poste par poste | des GPO, maintenues toutes seules |
| `Arpege2020` ouvrait tous les postes | LAPS : une clé par poste, renouvelée |
| un départ oublié laissait un compte actif | `Disable-ADAccount`, une ligne |

En échange, nous avons mis tous nos œufs dans le même panier. Celui qui prend le contrôleur prend tout. C'est pourquoi `SRV-DOMAINE` ne fait qu'un métier, n'ouvre que ses ports, ne reçoit que `adm-domaine`, et se fait surveiller tous les matins. Une entreprise un peu plus grande en installerait un **deuxième**, copie conforme du premier, pour que le cabinet ne s'arrête pas le jour où celui-ci tombera en panne.

Il reste un angle mort. Le contrôleur, le serveur et les postes sont protégés tant qu'ils sont **allumés et debout**. Que se passe-t-il si quelqu'un emporte le disque sous le bras ? C'est la question de la partie suivante.

La fin du laboratoire est enregistrée dans `labs/31-fin-de-la-partie-7.json`.

::: summary
- `Domain Admins`, `Enterprise Admins`, `Schema Admins`, `Administrators` : quatre listes à relire souvent, avec `-Recursive`.
- `Search-ADAccount` trouve les comptes désactivés, verrouillés, ou dont le mot de passe n'expire jamais.
- Une GPO qui « ne marche plus » : `gpresult` d'abord, puis `Get-GPInheritance`. Un lien peut être **débranché** sans être supprimé.
- Un utilisateur n'est pas administrateur de son poste, même pour rendre service.
- On coupe l'accès d'un compte suspect **avant** de le ranger, et on ne le supprime pas tout de suite.
- Une arrivée : un compte dans le bon tiroir, dans le bon groupe, avec un mot de passe provisoire à changer.
- Après chaque incident, on ajoute au **contrôle du matin** la ligne qui l'aurait vu.
:::

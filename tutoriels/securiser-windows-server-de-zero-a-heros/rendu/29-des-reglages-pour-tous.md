## Des réglages pour tous

Au chapitre 15, nous avons fait taire LLMNR et mDNS sur le serveur, ces crieurs publics qui demandent leur chemin au premier venu. Et j'avais ajouté : « il faudra le même réglage sur tous les postes ». Puis nous étions passés à autre chose, un peu lâchement. C'est le moment de tenir parole.

### L'administrateur à roulettes

Voici le poste de Marie, qui crie toujours :

```powershell
PS C:\Users\Administrator> Get-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\DNSClient' -ErrorAction SilentlyContinue
PS C:\Users\Administrator> Get-NetUDPEndpoint -LocalPort 5355,5353 -ErrorAction SilentlyContinue | Format-Table LocalPort
LocalPort
---------
     5355
     5355
     5353
     5353
```

La première commande ne répond rien : aucune stratégie. Les ports 5353 et 5355 sont ouverts.

La mauvaise solution consiste à prendre sa chaise à roulettes et à visiter chaque bureau. On en oublie un, on se trompe sur un autre, et le poste acheté en mars ne recevra jamais rien. Ce qu'il nous faut, c'est une règle écrite **une fois**, à un seul endroit, et que toutes les machines viennent lire.

### Les stratégies de groupe

Cette règle s'appelle une **stratégie de groupe**, en anglais *Group Policy Object*, ou **GPO**. C'est une liste de réglages, rangée dans l'annuaire. Un domaine tout neuf en contient déjà deux :

```powershell
PS C:\Users\Administrator> Get-GPO -All | Format-Table DisplayName,GpoStatus,ModificationTime
DisplayName                                GpoStatus ModificationTime
-----------                                --------- ----------------
Default Domain Policy             AllSettingsEnabled 1/12/2027 7:36:55 AM
Default Domain Controllers Policy AllSettingsEnabled 1/12/2027 7:36:44 AM
```

`Default Domain Policy` porte notamment les règles de mot de passe que nous avons durcies au chapitre précédent. Vous aviez donc déjà modifié une GPO sans le savoir.

::: warning
Ne mettez pas vos propres réglages dans ces deux-là. Le jour où quelque chose ira de travers, vous voudrez débrancher **un** réglage, pas toute la politique du domaine. Une GPO par sujet, avec un nom qui dit ce qu'elle fait.
:::

Créons la nôtre :

```powershell
PS C:\Users\Administrator> New-GPO 'Postes - protections' -Comment 'Reglages communs a tous les postes'
DisplayName      : Postes - protections
DomainName       : arpege.lan
Owner            : ARPEGE\Domain Admins
Id               : c632b4a4-4ee2-4ffb-99a7-f6324e4a0219
GpoStatus        : AllSettingsEnabled
Description      : Reglages communs a tous les postes
CreationTime     : 1/12/2027 7:36:55 AM
ModificationTime : 1/12/2027 7:36:55 AM
UserVersion      : AD Version: 0, SysVol Version: 0
ComputerVersion  : AD Version: 0, SysVol Version: 0
WmiFilter        :
```

Elle existe, et elle est vide. Une GPO est rangée en deux morceaux, sa fiche dans l'annuaire (`AD Version`) et ses fichiers dans un partage du contrôleur, `SYSVOL` (`SysVol Version`) : le numéro augmente à chaque réglage, et les deux doivent rester égaux. Remplissons-la :

```powershell
PS C:\Users\Administrator> Set-GPRegistryValue 'Postes - protections' -Key 'HKLM\SOFTWARE\Policies\Microsoft\Windows NT\DNSClient' -ValueName EnableMulticast -Type DWord -Value 0 | Out-Null
PS C:\Users\Administrator> Set-GPRegistryValue 'Postes - protections' -Key 'HKLM\SOFTWARE\Policies\Microsoft\Windows NT\DNSClient' -ValueName EnableMDNS -Type DWord -Value 0 | Out-Null
PS C:\Users\Administrator> Set-GPRegistryValue 'Postes - protections' -Key 'HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System' -ValueName InactivityTimeoutSecs -Type DWord -Value 600 | Out-Null
PS C:\Users\Administrator> Set-GPRegistryValue 'Postes - protections' -Key 'HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System' -ValueName legalnoticecaption -Type String -Value 'Cabinet Arpege' | Out-Null
PS C:\Users\Administrator> Set-GPRegistryValue 'Postes - protections' -Key 'HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System' -ValueName legalnoticetext -Type String -Value 'Poste reserve au personnel. Les connexions sont enregistrees.' | Out-Null
PS C:\Users\Administrator> Get-GPO 'Postes - protections' | Format-List DisplayName,ComputerVersion
DisplayName     : Postes - protections
ComputerVersion : AD Version: 5, SysVol Version: 5
```

Une GPO ordinaire écrit tout simplement des valeurs dans le **registre** des machines, celui du chapitre 22. Nous en avons mis cinq :

| Valeur | Effet |
|--------|-------|
| `EnableMulticast` à 0 | plus de LLMNR |
| `EnableMDNS` à 0 | plus de mDNS |
| `InactivityTimeoutSecs` à 600 | l'écran se verrouille après dix minutes sans personne |
| `legalnoticecaption`, `legalnoticetext` | un avertissement s'affiche avant l'ouverture de session |

Les deux premières sont une promesse tenue. La troisième règle le problème le plus banal du monde : Marie part déjeuner, son poste reste ouvert, et le livreur attend dans le couloir.

::: info
En entreprise, on règle tout cela à la souris, dans la *Console de gestion des stratégies de groupe* (`gpmc.msc`), où chaque réglage a un nom lisible et une explication. Derrière chaque case à cocher, il y a une valeur de registre comme les nôtres. PowerShell a un avantage : le script reste, et l'on peut le relire.
:::

### Une règle que personne ne lit

Allons voir le poste. `gpupdate /force` lui demande de relire ses stratégies tout de suite, et `gpresult` dit lesquelles il a appliquées :

```powershell
PS C:\Users\Administrator> gpupdate /force
Updating policy...

Computer Policy update has completed successfully.
User Policy update has completed successfully.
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
    Last time Group Policy was applied: 1/12/2027 at 7:36:55 AM
    Group Policy was applied from:      SRV-DOMAINE.arpege.lan
    Group Policy slow link threshold:   500 kbps
    Domain Name:                        ARPEGE
    Domain Type:                        Windows 2008 or later

    Applied Group Policy Objects
    -----------------------------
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

Le rapport dit d'abord de qui il parle : la fiche du poste dans l'annuaire (`CN=PC-COMPTA`…), le contrôleur qui a répondu, et si la liaison est trop lente (`slow link`) pour tout télécharger. Puis vient la liste qui nous intéresse. Seulement `Default Domain Policy` : la nôtre a été ignorée. Avons-nous raté quelque chose ?

Oui : nous avons écrit une loi, mais nous n'avons pas dit **à qui** elle s'applique. Une GPO ne fait rien tant qu'elle n'est pas **liée** à un tiroir de l'annuaire. Et voilà pourquoi nous avons rangé avant de remplir :

```powershell
PS C:\Users\Administrator> New-GPLink 'Postes - protections' -Target 'OU=Postes,OU=Cabinet,DC=arpege,DC=lan'
GpoId       : c632b4a4-4ee2-4ffb-99a7-f6324e4a0219
DisplayName : Postes - protections
Enabled     : True
Enforced    : False
Target      : OU=Postes,OU=Cabinet,DC=arpege,DC=lan
Order       : 1
PS C:\Users\Administrator> Get-GPInheritance 'OU=Postes,OU=Cabinet,DC=arpege,DC=lan'
Name                  : Postes
ContainerType         : OU
Path                  : OU=Postes,OU=Cabinet,DC=arpege,DC=lan
GpoInheritanceBlocked : No
GpoLinks              : {Postes - protections}
InheritedGpoLinks     : {Postes - protections, Default Domain Policy}
```

Tout ce qui se trouve dans `Postes`, aujourd'hui ou dans trois ans, obéira. De retour chez Marie :

```powershell
PS C:\Users\Administrator> gpupdate /force
Updating policy...

Computer Policy update has completed successfully.
User Policy update has completed successfully.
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
    Last time Group Policy was applied: 1/12/2027 at 7:36:55 AM
    Group Policy was applied from:      SRV-DOMAINE.arpege.lan
    Group Policy slow link threshold:   500 kbps
    Domain Name:                        ARPEGE
    Domain Type:                        Windows 2008 or later

    Applied Group Policy Objects
    -----------------------------
        Postes - protections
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
PS C:\Users\Administrator> Get-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\DNSClient' | Format-List Enable*
EnableMulticast : 0
EnableMDNS      : 0
```

Et les crieurs ?

```powershell
PS C:\Users\Administrator> Get-NetUDPEndpoint | Where-Object LocalPort -in 5353,5355
```

Silence. Le poste d'administration, lui, n'attendait que cela :

```powershell
PS C:\Users\Administrator> gpupdate /force
Updating policy...

Computer Policy update has completed successfully.
User Policy update has completed successfully.
PS C:\Users\Administrator> Get-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\DNSClient' | Format-List Enable*
EnableMulticast : 0
EnableMDNS      : 0
```

Un réglage écrit une fois, deux postes corrigés. Le jour où le cabinet en achètera un troisième, il suffira de le faire entrer dans le domaine, dans le bon tiroir.

### À quel rythme ?

::: question
Faudra-t-il taper `gpupdate` sur chaque poste ? Dans ce cas, on n'a pas gagné grand-chose !
:::

Heureusement, non. Une machine relit ses stratégies :

- quand elle **démarre**, et quand quelqu'un ouvre une session ;
- toutes les **90 minutes**, plus un délai au hasard jusqu'à 30 minutes, pour que trois cents postes n'appellent pas le contrôleur à la même seconde ;
- toutes les **5 minutes** pour un contrôleur de domaine.

`gpupdate /force` n'est là que pour les impatients et les auteurs de tutoriels.

### Et si quelqu'un triche ?

Supposons qu'un logiciel, ou un cousin, remette la valeur à 1 :

```powershell
PS C:\Users\Administrator> Set-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\DNSClient' -Name EnableMulticast -Value 1
PS C:\Users\Administrator> Get-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\DNSClient' | Format-List EnableMulticast
EnableMulticast : 1
PS C:\Users\Administrator> gpupdate /force
Updating policy...

Computer Policy update has completed successfully.
User Policy update has completed successfully.
PS C:\Users\Administrator> Get-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\DNSClient' | Format-List EnableMulticast
EnableMulticast : 0
```

La valeur a changé, puis la stratégie est repassée derrière. C'est une propriété précieuse : une GPO n'est pas un réglage que l'on pose, c'est un réglage que l'on **maintient**. Un poste dérangé finit par rentrer dans le rang.

::: info
Pour ne pas fatiguer les machines, un poste ne réécrit pas une GPO qui n'a pas changé depuis la dernière fois ; `/force` l'y oblige. Un réglage trafiqué peut donc survivre au passage des 90 minutes, jusqu'à la prochaine modification de la GPO. Le réglage *Configure registry policy processing* permet de tout réappliquer à chaque passage, même sans changement.
:::

### Qui gagne ?

Que se passe-t-il quand deux GPO disent le contraire ? Les stratégies s'appliquent dans un ordre fixe, et **la dernière appliquée l'emporte** :

1. la stratégie **locale** de la machine ;
2. celles du **site**, c'est-à-dire du lieu : un cabinet à deux adresses peut avoir deux sites, nous n'en avons qu'un ;
3. celles du **domaine** ;
4. celles des **OU**, de la plus haute à la plus proche de la machine.

C'est du bon sens : la règle la plus proche connaît le mieux la situation. Les postes de la comptabilité peuvent ainsi faire exception à une règle du cabinet. Dans un même tiroir, c'est le lien numéro **1** (`Order : 1`) qui gagne.

Deux façons de forcer le destin existent, à employer avec modération :

- un lien `Enforced` ne se laisse pas contredire par les tiroirs du dessous ;
- un tiroir peut bloquer l'héritage. Il se coupe alors de tout ce qui vient d'en haut, sauf des liens `Enforced`.

::: warning
Si vous vous surprenez à combiner les deux, arrêtez-vous et rangez votre annuaire. Chaque exception est un piège pour votre successeur, qui sera peut-être vous.
:::

### Relire ce qu'on a écrit

Six mois plus tard, personne ne se rappelle ce que contient `Postes - protections`. Posez-lui la question :

```powershell
PS C:\Users\Administrator> Get-GPRegistryValue 'Postes - protections' -Key 'HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System'
FullKeyPath : HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System
Hive        : LocalMachine
KeyPath     : SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System
ValueName   : InactivityTimeoutSecs
Type        : DWord
Value       : 600
PolicyState : Set

FullKeyPath : HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System
Hive        : LocalMachine
KeyPath     : SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System
ValueName   : legalnoticecaption
Type        : String
Value       : Cabinet Arpege
PolicyState : Set

FullKeyPath : HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System
Hive        : LocalMachine
KeyPath     : SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System
ValueName   : legalnoticetext
Type        : String
Value       : Poste reserve au personnel. Les connexions sont enregistrees.
PolicyState : Set
```

Et quand un poste ne se comporte pas comme prévu, suivez toujours le même chemin :

1. `gpresult /r /scope computer` : la GPO est-elle dans la liste ?
2. Si elle n'y est pas : la machine est-elle dans le bon tiroir ? Le lien existe-t-il, est-il activé ?
3. Si elle y est : une autre GPO, plus proche, dit-elle le contraire ?

### À vous de jouer

**La stratégie égarée.** Vous voulez interdire la caméra sur l'écran verrouillé de tous les postes. Un collègue prépare la stratégie :

```powershell
PS C:\Users\Administrator> New-GPO 'Postes - camera' | New-GPLink -Target 'OU=Personnel,OU=Cabinet,DC=arpege,DC=lan' | Out-Null
PS C:\Users\Administrator> Set-GPRegistryValue 'Postes - camera' -Key 'HKLM\SOFTWARE\Policies\Microsoft\Windows\Personalization' -ValueName NoLockScreenCamera -Type DWord -Value 1 | Out-Null
PS C:\Users\Administrator> Get-GPO 'Postes - camera' | Format-List DisplayName,GpoStatus,ComputerVersion
DisplayName     : Postes - camera
GpoStatus       : AllSettingsEnabled
ComputerVersion : AD Version: 1, SysVol Version: 1
```

Tout a l'air parfait : elle existe, elle est active, elle contient un réglage. Mais sur `PC-COMPTA`, après un `gpupdate /force` :

```powershell
PS C:\Users\Administrator> gpupdate /force
Updating policy...

Computer Policy update has completed successfully.
User Policy update has completed successfully.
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
    Last time Group Policy was applied: 1/12/2027 at 7:36:55 AM
    Group Policy was applied from:      SRV-DOMAINE.arpege.lan
    Group Policy slow link threshold:   500 kbps
    Domain Name:                        ARPEGE
    Domain Type:                        Windows 2008 or later

    Applied Group Policy Objects
    -----------------------------
        Postes - protections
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

Pas de trace de `Postes - camera`. Relisez la première commande du collègue. Où est l'erreur ? Corrigez-la, vérifiez, puis retirez cette stratégie d'essai.

### Correction

**La stratégie égarée.** Elle est liée au tiroir `Personnel`. Or `NoLockScreenCamera` s'écrit dans `HKLM` : c'est un réglage de **machine**. Dans `Personnel`, il n'y a que des gens. La stratégie attend donc un ordinateur qui ne viendra jamais, et personne ne vous le signale. Déplaçons le lien :

```powershell
PS C:\Users\Administrator> Remove-GPLink 'Postes - camera' -Target 'OU=Personnel,OU=Cabinet,DC=arpege,DC=lan' | Out-Null
PS C:\Users\Administrator> New-GPLink 'Postes - camera' -Target 'OU=Postes,OU=Cabinet,DC=arpege,DC=lan' | Out-Null
PS C:\Users\Administrator> (Get-GPInheritance 'OU=Postes,OU=Cabinet,DC=arpege,DC=lan').GpoLinks | Format-Table DisplayName,Enabled,Order
DisplayName          Enabled Order
-----------          ------- -----
Postes - protections    True     1
Postes - camera         True     2
```

```powershell
PS C:\Users\Administrator> gpupdate /force
Updating policy...

Computer Policy update has completed successfully.
User Policy update has completed successfully.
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
    Last time Group Policy was applied: 1/12/2027 at 7:36:55 AM
    Group Policy was applied from:      SRV-DOMAINE.arpege.lan
    Group Policy slow link threshold:   500 kbps
    Domain Name:                        ARPEGE
    Domain Type:                        Windows 2008 or later

    Applied Group Policy Objects
    -----------------------------
        Postes - protections
        Postes - camera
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
PS C:\Users\Administrator> (Get-ItemProperty HKLM:\SOFTWARE\Policies\Microsoft\Windows\Personalization).NoLockScreenCamera
1
```

Cette fois, elle arrive. Si vous aviez lancé `gpupdate` dix fois en espérant mieux, vous n'êtes pas seul. Devant une stratégie absente, on pose toujours la même question : **où est rangé l'objet que je veux régler**, et le lien est-il au-dessus de lui ?

Ce n'était qu'un essai, retirons-la :

```powershell
PS C:\Users\Administrator> Remove-GPO 'Postes - camera'
PS C:\Users\Administrator> (Get-GPInheritance 'OU=Postes,OU=Cabinet,DC=arpege,DC=lan').GpoLinks | Format-Table DisplayName,Enabled,Order
DisplayName          Enabled Order
-----------          ------- -----
Postes - protections    True     1
```

```powershell
PS C:\Users\Administrator> gpupdate /force
Updating policy...

Computer Policy update has completed successfully.
User Policy update has completed successfully.
PS C:\Users\Administrator> (Get-ItemProperty HKLM:\SOFTWARE\Policies\Microsoft\Windows\Personalization -ErrorAction SilentlyContinue).NoLockScreenCamera
```

La valeur a quitté le poste avec sa stratégie. C'est l'avantage des clés `Policies` : elles se remplissent et se vident toutes seules. Un réglage écrit à la main, lui, resterait là jusqu'à la retraite de la machine.

::: summary
- Une **GPO** est une liste de réglages rangée dans l'annuaire ; la plupart sont des valeurs de **registre**.
- Une GPO par sujet, avec un nom parlant. On ne surcharge pas les deux GPO d'origine.
- Sans **lien** vers un domaine ou une OU, une GPO ne fait rien.
- Une machine relit ses stratégies au démarrage, puis toutes les 90 à 120 minutes ; `gpupdate /force` accélère, `gpresult /r` montre ce qui s'applique.
- Ordre d'application : **locale, site, domaine, OU**. La plus proche l'emporte, sauf lien `Enforced`.
- Une GPO **maintient** un réglage : ce qu'on trafique à la main finit par être remis en place.
- LLMNR et mDNS se coupent sur **tous** les postes, pas seulement sur le serveur.
:::

# Windows Server et Active Directory — un parcours guidé dans l'entreprise « Boreal Industries »

> **Ce tutoriel est fait pour toi qui débutes.** Tu n'as besoin de connaître ni Active Directory, ni PowerShell avancé : on part d'un réseau où les machines ont une adresse IP et rien d'autre, et on construit **un domaine d'entreprise complet** — contrôleurs de domaine, sites, DNS, DHCP, comptes, groupes, partages de fichiers, stratégies de groupe — puis on **provoque une panne de réplication et on la répare**.

> **Ce tutoriel n'a pas été écrit à la main.** Chaque bloc de sortie est la réponse **réelle** du simulateur, capturée en rejouant toutes les commandes sur le lab de départ rouvert depuis `labs/boreal-ad/topology-depart.json`. Un test (`src/__tests__/unit/labs/boreal-ad-tutorial.test.ts`) refait ce parcours à chaque modification du simulateur : si une commande cessait de produire ce que le tutoriel annonce, il échouerait. À la fin, il vérifie aussi que l'annuaire construit à la main passe les mêmes quinze vérifications que le lab fini (`labs/boreal-ad/topology.json`). Les dates, les identifiants (SID, GUID) et les adresses de bail changent d'une exécution à l'autre ; la structure, elle, ne change pas.

---

## Le lab

Boreal Industries est une PME de deux sites : le **siège de Paris** et un **site de Lyon**, reliés par un routeur Cisco.

| Machine | Rôle | Site | Adresse |
|---|---|---|---|
| `R-BOREAL` | routeur Cisco, une patte par site | — | 10.30.10.1 (Paris), 10.30.20.1 (Lyon) |
| `DC1` | premier contrôleur de domaine, DNS, DHCP | Paris | 10.30.10.10 |
| `FS1` | serveur de fichiers (membre du domaine) | Paris | 10.30.10.20 |
| `WS1` | poste de travail | Paris | DHCP (10.30.10.100…200) |
| `DC2` | second contrôleur de domaine | Lyon | 10.30.20.10 |
| `WS2` | poste de travail | Lyon | DHCP, **relayé par le routeur** (10.30.20.100…200) |

Le domaine s'appellera `boreal.local` (nom court `BOREAL`). Trois employés : **Awa** (comptabilité), **René** (ressources humaines) et **Tidiane** (informatique).

Ouvre `labs/boreal-ad/topology-depart.json` dans le simulateur : toutes les machines sont câblées et adressées, **aucun rôle Windows n'est installé**. C'est notre point de départ. Le lab fini est dans `labs/boreal-ad/topology.json` — tu peux l'ouvrir pour comparer avec ce que tu auras construit.

### Comment lire les blocs de code

- `PS C:\Users\Administrator>` : une commande tapée dans **PowerShell** sur la machine indiquée dans le titre de l'étape ;
- la suite du bloc est ce que la machine répond **réellement** ;
- `R-BOREAL` se pilote en ligne de commande Cisco.

---

## Chapitre 1 — Regarder avant de toucher

🎯 **Objectif** : vérifier que le réseau est sain **avant** d'y installer quoi que ce soit. Un domaine qui se comporte mal vient presque toujours d'un réseau mal adressé.

🧠 **Comprendre** : Active Directory ne fonctionne que si les machines **se voient** et **se trouvent par leur nom**. On contrôle donc d'abord l'adressage et le routage.

🔧 **Manipuler** — l'identité de `DC1`, puis un ping de Paris vers le routeur et vers Lyon :

```
PS C:\Users\Administrator> hostname
DC1
PS C:\Users\Administrator> ipconfig
Windows IP Configuration

Ethernet adapter Ethernet 0:

   Connection-specific DNS Suffix  . :
   Link-local IPv6 Address. . . . . . : fe80::ff:fe00:34%2
   IPv4 Address. . . . . . . . . . . : 10.30.10.10
   Subnet Mask . . . . . . . . . . . : 255.255.255.0
   Default Gateway . . . . . . . . . : 10.30.10.1

Ethernet adapter Ethernet 1:

   Connection-specific DNS Suffix  . :
   Media State . . . . . . . . . . . : Media disconnected

Ethernet adapter Ethernet 2:

   Connection-specific DNS Suffix  . :
   Media State . . . . . . . . . . . : Media disconnected

Ethernet adapter Ethernet 3:

   Connection-specific DNS Suffix  . :
   Media State . . . . . . . . . . . : Media disconnected
PS C:\Users\Administrator> Get-WindowsFeature | Where-Object Installed
Display Name                                            Name                       Install State
------------------------------------------------------------------------------------------------
[X] File and Storage Services                           FileAndStorage-Services    Installed
[X] Storage Services                                    Storage-Services           Installed
[X] .NET Framework 4.6 Features                         NET-Framework-45-Features  Installed
[X] .NET Framework 4.6                                  NET-Framework-45-Core      Installed
[X] WCF Services                                        NET-WCF-Services45         Installed
[X] TCP Port Sharing                                    NET-WCF-TCP-PortSharing45  Installed
[X] Windows Defender Features                           Windows-Defender-Features  Installed
[X] Windows Defender                                    Windows-Defender           Installed
[X] WoW64 Support                                       WoW64-Support              Installed
```

```
PS C:\Users\Administrator> ping -n 2 10.30.10.1
Pinging 10.30.10.1 with 32 bytes of data:
Reply from 10.30.10.1: bytes=32 time<1ms TTL=255
Reply from 10.30.10.1: bytes=32 time<1ms TTL=255

Ping statistics for 10.30.10.1:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
PS C:\Users\Administrator> ping -n 2 10.30.20.10
Pinging 10.30.20.10 with 32 bytes of data:
Reply from 10.30.20.10: bytes=32 time<1ms TTL=127
Reply from 10.30.20.10: bytes=32 time<1ms TTL=127

Ping statistics for 10.30.20.10:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

Le TTL passe de 255 (le routeur répond lui-même) à 127 (le paquet a traversé un routeur) : c'est la preuve que Lyon est bien **derrière** `R-BOREAL`.

```
R-BOREAL>show ip interface brief
Interface                  IP-Address      OK? Method Status                Protocol
GigabitEthernet0/0         10.30.10.1      YES manual up                    up
GigabitEthernet0/1         10.30.20.1      YES manual up                    up
GigabitEthernet0/2         unassigned      YES unset  administratively down down
```

✅ **À retenir** : un ping qui traverse le routeur est le premier test d'un lab à deux sites. S'il échoue, inutile d'aller plus loin.

---

## Chapitre 2 — Créer le domaine

🎯 **Objectif** : transformer `DC1` en contrôleur de domaine et créer la **forêt** `boreal.local`.

🧠 **Comprendre** :
- Un **domaine** est une frontière d'administration ; une **forêt** est un ensemble de domaines qui partagent un schéma. Ici : une forêt, un domaine.
- Un **contrôleur de domaine** (DC) héberge l'annuaire (la base des comptes, des groupes, des machines) et authentifie par **Kerberos**.
- L'installation du rôle (`AD-Domain-Services`) copie les binaires ; la **promotion** (`Install-ADDSForest`) crée réellement le domaine.

🔧 **Manipuler**

```
PS C:\Users\Administrator> Install-WindowsFeature -Name AD-Domain-Services -IncludeManagementTools
Success Restart Needed Exit Code      Feature Result
------- -------------- ---------      --------------
True    No             Success        {Active Directory Domain Services, Active Directory module for Windows PowerShell}
```

Le compte `Administrator` de cette machine va devenir l'administrateur de tout le domaine, **avec le mot de passe qu'il a aujourd'hui**. Donnons-lui-en un vrai avant de promouvoir :

```
PS C:\Users\Administrator> Set-LocalUser -Name Administrator -Password (ConvertTo-SecureString "DSRM@Bor3al!" -AsPlainText -Force)
PS C:\Users\Administrator> Get-LocalUser -Name Administrator
Name          Enabled Description
----          ------- -----------
Administrator True    Built-in account for administering the computer/domain
```

```
PS C:\Users\Administrator> Install-ADDSForest -DomainName boreal.local -DomainNetBiosName BOREAL -SafeModeAdministratorPassword (ConvertTo-SecureString "DSRM@Bor3al!" -AsPlainText -Force) -Force:$true
Message  Context RebootRequired Status
-------  ------- -------------- ------
Success. DCPromo          False      0
```

👀 **Lire la sortie** : `Success.`, puis la promotion redémarre le serveur toute seule. Au retour, le domaine est actif. Le mot de passe donné à `-SafeModeAdministratorPassword` n'est pas celui du domaine : il sert au mode de réparation de l'annuaire, le jour où il ne démarre plus. Dans ce lab, les deux sont identiques pour n'en retenir qu'un ; dans la vraie vie, on les choisit différents.

```
PS C:\Users\Administrator> Get-ADDomain
DNSRoot              : boreal.local
NetBIOSName          : BOREAL
DomainMode           : Windows2016Domain
InfrastructureMaster : DC1.boreal.local
PDCEmulator          : DC1.boreal.local
RIDMaster            : DC1.boreal.local
PS C:\Users\Administrator> Get-ADForest
ForestMode         : Windows2016Forest
Domains            : {boreal.local}
RootDomain         : boreal.local
SchemaMaster       : DC1.boreal.local
DomainNamingMaster : DC1.boreal.local
PS C:\Users\Administrator> Get-ADDomainController -Filter *
ComputerObjectDN           : CN=DC1,OU=Domain Controllers,DC=boreal,DC=local
DefaultPartition           : DC=boreal,DC=local
Domain                     : boreal.local
Enabled                    : True
Forest                     : boreal.local
HostName                   : DC1.boreal.local
InvocationId               : 896c0eee-23f0-4d15-94e9-6084ce844cc3
IPv4Address                : 10.30.10.10
IPv6Address                :
IsGlobalCatalog            : True
IsReadOnly                 : False
LdapPort                   : 389
Name                       : DC1
NTDSSettingsObjectDN       : CN=NTDS Settings,CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
OperatingSystem            : Windows Server 2022 Standard
OperatingSystemHotfix      :
OperatingSystemServicePack :
OperatingSystemVersion     : 10.0 (20348)
OperationMasterRoles       : {SchemaMaster, DomainNamingMaster, PDCEmulator, RIDMaster, InfrastructureMaster}
Partitions                 : {DC=boreal,DC=local, CN=Configuration,DC=boreal,DC=local, CN=Schema,CN=Configuration,DC=boreal,DC=local, DC=DomainDnsZones,DC=boreal,DC=local, DC=ForestDnsZones,DC=boreal,DC=local}
ServerObjectDN             : CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
ServerObjectGuid           : f0ef53dd-6031-4b9c-a5df-4b473099c5f6
Site                       : Default-First-Site-Name
SslPort                    : 636
```

Les trois commandes disent la même chose sous trois angles : le domaine (`DNSRoot`, `PDCEmulator`…), la forêt (`SchemaMaster`, `DomainNamingMaster`) et la liste des contrôleurs. `DC1` porte **tous** les rôles de maître d'opérations (FSMO) :

```
PS C:\Users\Administrator> netdom query fsmo
Schema master               DC1.boreal.local
Domain naming master        DC1.boreal.local
PDC                         DC1.boreal.local
RID pool manager            DC1.boreal.local
Infrastructure master       DC1.boreal.local
The command completed successfully.
```

```
PS C:\Users\Administrator> dcdiag
Directory Server Diagnosis

Performing initial setup:
   * Verifying that the local machine DC1, is a DC.
   * Connecting to directory service on server DC1.
   Done gathering initial info.

Doing initial required tests

   Testing server: Default-First-Site-Name\DC1
      Starting test: Connectivity
         ......................... DC1 passed test Connectivity

Doing primary tests

   Testing server: Default-First-Site-Name\DC1
      Starting test: Advertising
         ......................... DC1 passed test Advertising
      Starting test: NetLogons
         ......................... DC1 passed test NetLogons
      Starting test: Replications
         ......................... DC1 passed test Replications
      Starting test: SysVolCheck
         ......................... DC1 passed test SysVolCheck
      Starting test: KdcEvent
         ......................... DC1 passed test KdcEvent

Running enterprise tests on : boreal.local
      Starting test: LocatorCheck
         ......................... boreal.local passed test LocatorCheck
```

`dcdiag` exécute des tests de santé ; chaque ligne `passed test …` est un voyant vert.

🧠 **Pourquoi le DNS apparaît ici** : un client trouve un contrôleur en interrogeant le DNS, pas en connaissant son adresse. La promotion a donc créé la zone `boreal.local` et y a écrit les **enregistrements SRV** que les clients cherchent :

```
PS C:\Users\Administrator> Get-DnsServerResourceRecord -ZoneName boreal.local
HostName                                                RecordType Type Timestamp TimeToLive RecordData
--------                                                ---------- ---- --------- ---------- ----------
@                                                       SOA           6                 3600 [7][900][600][86400][3600] ns1.boreal.local hostmaster.boreal.local
@                                                       A             1                 3600 10.30.10.10
dc1                                                     A             1                 3600 10.30.10.10
_ldap._tcp.dc._msdcs                                    SRV          33                 3600 [0][100] 389 DC1.boreal.local
_kerberos._tcp.dc._msdcs                                SRV          33                 3600 [0][100] 88 DC1.boreal.local
_ldap._tcp.default-first-site-name._sites.dc._msdcs     SRV          33                 3600 [0][100] 389 DC1.boreal.local
_kerberos._tcp.default-first-site-name._sites.dc._msdcs SRV          33                 3600 [0][100] 88 DC1.boreal.local
```

⚠️ **Piège** : un domaine sans DNS fonctionnel est un domaine cassé. Quand « rien ne marche » dans AD, regarde d'abord le DNS.

✅ **À retenir** : forêt → domaine → contrôleur. `dcdiag` et `netdom query fsmo` sont les deux premières commandes de diagnostic.

---

## Chapitre 3 — Les sites : dire à AD où sont les machines

🎯 **Objectif** : décrire la géographie du réseau pour qu'AD sache **qui est proche de qui**.

🧠 **Comprendre** :
- Un **site** est un ensemble de réseaux bien reliés (un LAN). Un **sous-réseau** est rattaché à un site. Un **lien de site** décrit comment deux sites échangent, avec un **coût** et une **fréquence de réplication**.
- Dans un même site, les contrôleurs se préviennent **presque aussitôt** (15 secondes). Entre deux sites, ils **respectent la fréquence du lien** pour ne pas saturer la liaison.

🔧 **Manipuler** — on crée `LYON` et on rattache les deux sous-réseaux à leur site (Paris reste dans le site initial), puis on déclare le lien :

```
PS C:\Users\Administrator> New-ADReplicationSite -Name LYON
Name DistinguishedName
---- -----------------
LYON CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
PS C:\Users\Administrator> New-ADReplicationSubnet -Name 10.30.10.0/24 -Site Default-First-Site-Name
PS C:\Users\Administrator> New-ADReplicationSubnet -Name 10.30.20.0/24 -Site LYON
```

```
PS C:\Users\Administrator> New-ADReplicationSiteLink -Name PARIS-LYON -SitesIncluded Default-First-Site-Name,LYON -Cost 100 -ReplicationFrequencyInMinutes 15
Name                          : PARIS-LYON
DistinguishedName             : CN=PARIS-LYON,CN=IP,CN=Inter-Site Transports,CN=Sites,CN=Configuration,DC=boreal,DC=local
SitesIncluded                 : {Default-First-Site-Name, LYON}
Cost                          : 100
ReplicationFrequencyInMinutes : 15
InterSiteTransportProtocol    : IP
Description                   :
PS C:\Users\Administrator> Get-ADReplicationSite -Filter *
Name                    DistinguishedName
----                    -----------------
Default-First-Site-Name CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
LYON                    CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
PS C:\Users\Administrator> Get-ADReplicationSubnet -Filter *
Name          DistinguishedName                                                        Site                    Description
----          -----------------                                                        ----                    -----------
10.30.10.0/24 CN=10.30.10.0/24,CN=Subnets,CN=Sites,CN=Configuration,DC=boreal,DC=local Default-First-Site-Name
10.30.20.0/24 CN=10.30.20.0/24,CN=Subnets,CN=Sites,CN=Configuration,DC=boreal,DC=local LYON
```

👀 **Lire la sortie** : `ReplicationFrequencyInMinutes : 15` — c'est ce chiffre qui rythmera la réplication entre Paris et Lyon au chapitre 5.

⚠️ **Piège** : créer les sites **avant** de promouvoir `DC2`. Un contrôleur promu sans site existant atterrit dans le site par défaut et il faut ensuite le déplacer.

---

## Chapitre 4 — Un second contrôleur à Lyon

🎯 **Objectif** : ajouter `DC2` dans le site de Lyon, pour que Lyon puisse travailler même si la liaison avec Paris tombe.

🧠 **Comprendre** : un contrôleur supplémentaire ne crée rien : il **copie** l'annuaire d'un contrôleur existant (la *synchronisation initiale*), puis reçoit les changements en continu. Il est promu directement dans le site `LYON`.

🔧 **Manipuler**

```
PS C:\Users\Administrator> Install-WindowsFeature -Name AD-Domain-Services -IncludeManagementTools
Success Restart Needed Exit Code      Feature Result
------- -------------- ---------      --------------
True    No             Success        {Active Directory Domain Services, Active Directory module for Windows PowerShell}
```

```
PS C:\Users\Administrator> Install-ADDSDomainController -DomainName boreal.local -Credential "Administrator:DSRM@Bor3al!" -Server 10.30.10.10 -InstallDns:$true -SiteName LYON -SafeModeAdministratorPassword (ConvertTo-SecureString "DSRM@Bor3al!" -AsPlainText -Force) -Force:$true
Message  Context RebootRequired Status
-------  ------- -------------- ------
Success. DCPromo          False      0
```

```
PS C:\Users\Administrator> Get-ADDomainController -Filter *
ComputerObjectDN           : CN=DC1,OU=Domain Controllers,DC=boreal,DC=local
DefaultPartition           : DC=boreal,DC=local
Domain                     : boreal.local
Enabled                    : True
Forest                     : boreal.local
HostName                   : DC1.boreal.local
InvocationId               : 896c0eee-23f0-4d15-94e9-6084ce844cc3
IPv4Address                : 10.30.10.10
IPv6Address                :
IsGlobalCatalog            : True
IsReadOnly                 : False
LdapPort                   : 389
Name                       : DC1
NTDSSettingsObjectDN       : CN=NTDS Settings,CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
OperatingSystem            : Windows Server 2022 Standard
OperatingSystemHotfix      :
OperatingSystemServicePack :
OperatingSystemVersion     : 10.0 (20348)
OperationMasterRoles       : {SchemaMaster, DomainNamingMaster, PDCEmulator, RIDMaster, InfrastructureMaster}
Partitions                 : {DC=boreal,DC=local, CN=Configuration,DC=boreal,DC=local, CN=Schema,CN=Configuration,DC=boreal,DC=local, DC=DomainDnsZones,DC=boreal,DC=local, DC=ForestDnsZones,DC=boreal,DC=local}
ServerObjectDN             : CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
ServerObjectGuid           : f0ef53dd-6031-4b9c-a5df-4b473099c5f6
Site                       : Default-First-Site-Name
SslPort                    : 636

ComputerObjectDN           : CN=DC2,OU=Domain Controllers,DC=boreal,DC=local
DefaultPartition           : DC=boreal,DC=local
Domain                     : boreal.local
Enabled                    : True
Forest                     : boreal.local
HostName                   : DC2.boreal.local
InvocationId               : 846c070f-24f0-4ea8-8be9-5259db84613a
IPv4Address                : 10.30.20.10
IPv6Address                :
IsGlobalCatalog            : True
IsReadOnly                 : False
LdapPort                   : 389
Name                       : DC2
NTDSSettingsObjectDN       : CN=NTDS Settings,CN=DC2,CN=Servers,CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
OperatingSystem            : Windows Server 2022 Standard
OperatingSystemHotfix      :
OperatingSystemServicePack :
OperatingSystemVersion     : 10.0 (20348)
OperationMasterRoles       : {}
Partitions                 : {DC=boreal,DC=local, CN=Configuration,DC=boreal,DC=local, CN=Schema,CN=Configuration,DC=boreal,DC=local, DC=DomainDnsZones,DC=boreal,DC=local, DC=ForestDnsZones,DC=boreal,DC=local}
ServerObjectDN             : CN=DC2,CN=Servers,CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
ServerObjectGuid           : 0b3f701b-8eb3-4876-ae20-cf9dc9070170
Site                       : LYON
SslPort                    : 636
PS C:\Users\Administrator> repadmin /showrepl
Repadmin: running command /showrepl against full DC localhost
LYON\DC2
DSA Options: IS_GC
Site Options: (none)
DSA object GUID: f1d4818c-8ec4-4607-b673-8262f60c05d5
DSA invocationID: 846c070f-24f0-4ea8-8be9-5259db84613a

==== INBOUND NEIGHBORS ======================================

DC=boreal,DC=local
    Default-First-Site-Name\DC1 via RPC
        DSA object GUID: d5610652-f49a-4079-bb8f-96d892979a2f
        Last attempt @ 2027-01-02 10:59:32 was successful.

CN=Configuration,DC=boreal,DC=local
    Default-First-Site-Name\DC1 via RPC
        DSA object GUID: d5610652-f49a-4079-bb8f-96d892979a2f
        Last attempt @ 2027-01-02 10:59:32 was successful.

CN=Schema,CN=Configuration,DC=boreal,DC=local
    Default-First-Site-Name\DC1 via RPC
        DSA object GUID: d5610652-f49a-4079-bb8f-96d892979a2f
        Last attempt @ 2027-01-02 10:59:32 was successful.

DC=DomainDnsZones,DC=boreal,DC=local
    Default-First-Site-Name\DC1 via RPC
        DSA object GUID: d5610652-f49a-4079-bb8f-96d892979a2f
        Last attempt @ 2027-01-02 10:59:32 was successful.

DC=ForestDnsZones,DC=boreal,DC=local
    Default-First-Site-Name\DC1 via RPC
        DSA object GUID: d5610652-f49a-4079-bb8f-96d892979a2f
        Last attempt @ 2027-01-02 10:59:32 was successful.
PS C:\Users\Administrator> repadmin /replsummary
Replication Summary Start Time: 2027-01-02 10:59:32

Beginning data collection for replication summary, this may take awhile:
  .....

Source DSA          largest delta    fails/total %%   error
 DC1                          :00s    0 /   5    0
 DC2                          :00s    0 /   5    0

Destination DSA     largest delta    fails/total %%   error
 DC1                          :00s    0 /   5    0
 DC2                          :00s    0 /   5    0
```

👀 **Lire la sortie** :
- `Get-ADDomainController` liste maintenant **deux** contrôleurs, chacun dans son site ;
- `repadmin /showrepl` montre le **partenaire de réplication** de `DC2` (`DC1`) et le résultat de la dernière tentative ; le nom du site, devant celui du partenaire, montre que la relation traverse deux sites ;
- `repadmin /replsummary` résume l'état : `0 / 1  Fails 0` signifie zéro échec sur une tentative.

Les deux contrôleurs se connaissent aussi par leur **nom** : la zone DNS de chacun contient désormais les enregistrements de l'autre.

```
PS C:\Users\Administrator> Resolve-DnsName dc2.boreal.local
Name      : dc2.boreal.local
Type      : A
TTL       : 3600
Section   : Answer
IPAddress : 10.30.20.10
PS C:\Users\Administrator> ping -n 1 dc2
Pinging dc2 [10.30.20.10] with 32 bytes of data:
Reply from 10.30.20.10: bytes=32 time<1ms TTL=127

Ping statistics for 10.30.20.10:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
PS C:\Users\Administrator> nltest /dclist:boreal.local
Get list of DCs in domain 'boreal.local' from '\\DC1'.
    DC1.boreal.local  [PDC]  [DS] Site: Default-First-Site-Name
    DC2.boreal.local         [DS] Site: LYON
The command completed successfully
```

`nltest /dclist` donne la vue « annuaire » : qui sont les contrôleurs, dans quel site, et lequel porte le rôle d'émulateur PDC.

✅ **À retenir** : promouvoir = copier puis répliquer. Un DC se vérifie avec `Get-ADDomainController`, `repadmin /showrepl` et `nltest /dclist`.

---

## Chapitre 5 — L'organisation : unités, groupes, comptes

🎯 **Objectif** : ranger l'annuaire et créer les comptes des trois employés avec une règle simple : **on donne les droits aux groupes, jamais aux personnes**.

🧠 **Comprendre** :
- Une **unité d'organisation** (OU) est un dossier de l'annuaire. Elle sert à **déléguer** l'administration et à **cibler** des stratégies de groupe.
- Un **groupe global** (`GG-…`) rassemble des comptes. On mettra les groupes dans les droits d'accès des dossiers.

🔧 **Manipuler** — l'arborescence, puis les groupes :

```
PS C:\Users\Administrator> New-ADOrganizationalUnit -Name Boreal -Path "DC=boreal,DC=local"
PS C:\Users\Administrator> New-ADOrganizationalUnit -Name Utilisateurs -Path "OU=Boreal,DC=boreal,DC=local"
PS C:\Users\Administrator> New-ADOrganizationalUnit -Name Postes -Path "OU=Boreal,DC=boreal,DC=local"
PS C:\Users\Administrator> New-ADOrganizationalUnit -Name Serveurs -Path "OU=Boreal,DC=boreal,DC=local"
PS C:\Users\Administrator> New-ADOrganizationalUnit -Name Groupes -Path "OU=Boreal,DC=boreal,DC=local"
PS C:\Users\Administrator> Get-ADOrganizationalUnit -Filter * -SearchBase "OU=Boreal,DC=boreal,DC=local"
City                     :
Country                  :
DistinguishedName        : OU=Boreal,DC=boreal,DC=local
LinkedGroupPolicyObjects : {}
ManagedBy                :
Name                     : Boreal
ObjectClass              : organizationalUnit
PostalCode               :
State                    :
StreetAddress            :

City                     :
Country                  :
DistinguishedName        : OU=Utilisateurs,OU=Boreal,DC=boreal,DC=local
LinkedGroupPolicyObjects : {}
ManagedBy                :
Name                     : Utilisateurs
ObjectClass              : organizationalUnit
PostalCode               :
State                    :
StreetAddress            :

City                     :
Country                  :
DistinguishedName        : OU=Postes,OU=Boreal,DC=boreal,DC=local
LinkedGroupPolicyObjects : {}
ManagedBy                :
Name                     : Postes
ObjectClass              : organizationalUnit
PostalCode               :
State                    :
StreetAddress            :

City                     :
Country                  :
DistinguishedName        : OU=Serveurs,OU=Boreal,DC=boreal,DC=local
LinkedGroupPolicyObjects : {}
ManagedBy                :
Name                     : Serveurs
ObjectClass              : organizationalUnit
PostalCode               :
State                    :
StreetAddress            :

City                     :
Country                  :
DistinguishedName        : OU=Groupes,OU=Boreal,DC=boreal,DC=local
LinkedGroupPolicyObjects : {}
ManagedBy                :
Name                     : Groupes
ObjectClass              : organizationalUnit
PostalCode               :
State                    :
StreetAddress            :
```

`-SearchBase` limite la recherche à une branche : les contrôleurs de domaine (`Domain Controllers`) n'apparaissent pas parce qu'ils sont hors de `Boreal`.

```
PS C:\Users\Administrator> New-ADGroup -Name GG-Compta -GroupScope Global -Path "OU=Groupes,OU=Boreal,DC=boreal,DC=local"
PS C:\Users\Administrator> New-ADGroup -Name GG-RH -GroupScope Global -Path "OU=Groupes,OU=Boreal,DC=boreal,DC=local"
PS C:\Users\Administrator> New-ADGroup -Name GG-IT -GroupScope Global -Path "OU=Groupes,OU=Boreal,DC=boreal,DC=local"
PS C:\Users\Administrator> Get-ADGroup -Filter "Name -like 'GG-*'"
DistinguishedName : CN=GG-Compta,OU=Groupes,OU=Boreal,DC=boreal,DC=local
GroupCategory     : Security
GroupScope        : Global
Name              : GG-Compta
ObjectClass       : group
SamAccountName    : GG-Compta
SID               : S-1-5-21-3161917295-3139274308-2740240993-1103

DistinguishedName : CN=GG-RH,OU=Groupes,OU=Boreal,DC=boreal,DC=local
GroupCategory     : Security
GroupScope        : Global
Name              : GG-RH
ObjectClass       : group
SamAccountName    : GG-RH
SID               : S-1-5-21-3161917295-3139274308-2740240993-1104

DistinguishedName : CN=GG-IT,OU=Groupes,OU=Boreal,DC=boreal,DC=local
GroupCategory     : Security
GroupScope        : Global
Name              : GG-IT
ObjectClass       : group
SamAccountName    : GG-IT
SID               : S-1-5-21-3161917295-3139274308-2740240993-1105
```

```
PS C:\Users\Administrator> New-ADUser -Name "Awa Compta" -SamAccountName acompta -UserPrincipalName acompta@boreal.local -GivenName Awa -Surname Compta -Department Compta -Path "OU=Utilisateurs,OU=Boreal,DC=boreal,DC=local" -AccountPassword (ConvertTo-SecureString "Compta@Bor3al1!" -AsPlainText -Force) -Enabled $true
PS C:\Users\Administrator> New-ADUser -Name "Rene Ressources" -SamAccountName rrh -UserPrincipalName rrh@boreal.local -GivenName Rene -Surname Ressources -Department RH -Path "OU=Utilisateurs,OU=Boreal,DC=boreal,DC=local" -AccountPassword (ConvertTo-SecureString "Rh@Bor3al1234!" -AsPlainText -Force) -Enabled $true
PS C:\Users\Administrator> New-ADUser -Name "Tidiane Admin" -SamAccountName tit -UserPrincipalName tit@boreal.local -GivenName Tidiane -Surname Admin -Department IT -Path "OU=Utilisateurs,OU=Boreal,DC=boreal,DC=local" -AccountPassword (ConvertTo-SecureString "It@Bor3al12345!" -AsPlainText -Force) -Enabled $true
PS C:\Users\Administrator> Add-ADGroupMember -Identity GG-Compta -Members acompta
PS C:\Users\Administrator> Add-ADGroupMember -Identity GG-RH -Members rrh
PS C:\Users\Administrator> Add-ADGroupMember -Identity GG-IT -Members tit
PS C:\Users\Administrator> Get-ADUser -Filter * -SearchBase "OU=Utilisateurs,OU=Boreal,DC=boreal,DC=local"
DistinguishedName : CN=Awa Compta,OU=Utilisateurs,OU=Boreal,DC=boreal,DC=local
Enabled           : True
GivenName         : Awa
Name              : Awa Compta
ObjectClass       : user
ObjectGUID        : c6e89d04-bf78-4923-ae11-6b722e458fa1
SamAccountName    : acompta
SID               : S-1-5-21-3161917295-3139274308-2740240993-1106
Surname           : Compta
UserPrincipalName : acompta@boreal.local

DistinguishedName : CN=Rene Ressources,OU=Utilisateurs,OU=Boreal,DC=boreal,DC=local
Enabled           : True
GivenName         : Rene
Name              : Rene Ressources
ObjectClass       : user
ObjectGUID        : c7e89e97-be78-4790-af11-6d052d458e0e
SamAccountName    : rrh
SID               : S-1-5-21-3161917295-3139274308-2740240993-1107
Surname           : Ressources
UserPrincipalName : rrh@boreal.local

DistinguishedName : CN=Tidiane Admin,OU=Utilisateurs,OU=Boreal,DC=boreal,DC=local
Enabled           : True
GivenName         : Tidiane
Name              : Tidiane Admin
ObjectClass       : user
ObjectGUID        : c4ead875-4175-4432-9c14-5733a0427180
SamAccountName    : tit
SID               : S-1-5-21-3161917295-3139274308-2740240993-1108
Surname           : Admin
UserPrincipalName : tit@boreal.local
PS C:\Users\Administrator> Get-ADGroupMember -Identity GG-Compta
distinguishedName : CN=Awa Compta,OU=Utilisateurs,OU=Boreal,DC=boreal,DC=local
name              : Awa Compta
objectClass       : user
objectGUID        : c6e89d04-bf78-4923-ae11-6b722e458fa1
SamAccountName    : acompta
SID               : S-1-5-21-3161917295-3139274308-2740240993-1106
```

👀 **Lire la sortie** : `UserPrincipalName` est le nom de connexion « courriel » (`acompta@boreal.local`) ; `DistinguishedName` est l'adresse complète de l'objet dans l'arbre. La dernière fiche montre les membres du groupe `GG-Compta`.

🔧 **Une politique de mots de passe**

```
PS C:\Users\Administrator> Set-ADDefaultDomainPasswordPolicy -Identity boreal.local -MinPasswordLength 12 -ComplexityEnabled $true -LockoutThreshold 5
PS C:\Users\Administrator> Get-ADDefaultDomainPasswordPolicy
ComplexityEnabled           : True
DistinguishedName           : DC=boreal,DC=local
LockoutDuration             : 00:30:00
LockoutObservationWindow    : 00:30:00
LockoutThreshold            : 5
MaxPasswordAge              : 42.00:00:00
MinPasswordAge              : 1.00:00:00
MinPasswordLength           : 12
PasswordHistoryCount        : 24
ReversibleEncryptionEnabled : False
```

Douze caractères minimum, complexité exigée, verrouillage du compte après cinq échecs. C'est la politique **par défaut du domaine**.

🔧 **Chercher** — `-Filter` accepte une expression :

```
PS C:\Users\Administrator> Get-ADUser -Filter "Department -eq 'RH'"
DistinguishedName : CN=Rene Ressources,OU=Utilisateurs,OU=Boreal,DC=boreal,DC=local
Enabled           : True
GivenName         : Rene
Name              : Rene Ressources
ObjectClass       : user
ObjectGUID        : c7e89e97-be78-4790-af11-6d052d458e0e
SamAccountName    : rrh
SID               : S-1-5-21-3161917295-3139274308-2740240993-1107
Surname           : Ressources
UserPrincipalName : rrh@boreal.local
PS C:\Users\Administrator> Get-ADUser -Filter "SamAccountName -like 'a*' -and Department -eq 'Compta'"
DistinguishedName : CN=Awa Compta,OU=Utilisateurs,OU=Boreal,DC=boreal,DC=local
Enabled           : True
GivenName         : Awa
Name              : Awa Compta
ObjectClass       : user
ObjectGUID        : c6e89d04-bf78-4923-ae11-6b722e458fa1
SamAccountName    : acompta
SID               : S-1-5-21-3161917295-3139274308-2740240993-1106
Surname           : Compta
UserPrincipalName : acompta@boreal.local
```

⚠️ **Piège** : une recherche sans `-SearchBase` parcourt **tout** le domaine, y compris les comptes de service (`krbtgt`, `Administrator`). Borne toujours tes recherches.

✅ **À retenir** : OU pour ranger, groupes pour les droits, politique de mots de passe pour tout le domaine.

---

## Chapitre 6 — La réplication, pour de vrai

🎯 **Objectif** : **voir** un changement traverser les deux sites, et comprendre pourquoi il met du temps.

🧠 **Comprendre** : tout ce que tu as créé au chapitre 5 l'a été sur `DC1`. `DC2` ne le sait pas encore. Dans AD :
- entre **deux contrôleurs d'un même site**, celui qui change **prévient** l'autre après **15 secondes** et celui-ci vient chercher la modification ;
- entre **deux sites**, il n'y a pas de notification : la modification attend la **fréquence du lien de site** — **15 minutes** ici.

`DC1` est à Paris et `DC2` à Lyon : c'est la deuxième règle qui s'applique. Regarde.

🔧 **Manipuler** — sur `DC2`, le compte d'Awa existe-t-il ?

```
PS C:\Users\Administrator> Get-ADUser -Filter "SamAccountName -eq 'acompta'"
```

Rien (la sortie est vide) : normal, on vient de le créer. Seize secondes plus tard — assez pour un même site, **pas** pour un autre site :

```
PS C:\Users\Administrator> Get-ADUser -Filter "SamAccountName -eq 'acompta'"
```

Toujours rien. Quinze minutes plus tard :

```
PS C:\Users\Administrator> Get-ADUser -Filter "SamAccountName -eq 'acompta'"
DistinguishedName : CN=Awa Compta,OU=Utilisateurs,OU=Boreal,DC=boreal,DC=local
Enabled           : True
GivenName         : Awa
Name              : Awa Compta
ObjectClass       : user
ObjectGUID        : c6e89d04-bf78-4923-ae11-6b722e458fa1
SamAccountName    : acompta
SID               : S-1-5-21-3161917295-3139274308-2740240993-1106
Surname           : Compta
UserPrincipalName : acompta@boreal.local
```

Le compte est arrivé, avec son identifiant (`SID`) d'origine : `DC2` a reçu **le même objet**, pas une copie recréée.

🔧 **Forcer la réplication** — quand on ne veut pas attendre (un compte à créer en urgence, un test) :

```
PS C:\Users\Administrator> repadmin /syncall /AdeP
Syncing all NC's held on DC1.
Syncing partition: DC=ForestDnsZones,DC=boreal,DC=local
CALLBACK MESSAGE: The following replication is in progress:
    From: CN=NTDS Settings,CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
    To  : CN=NTDS Settings,CN=DC2,CN=Servers,CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: The following replication completed successfully:
    From: CN=NTDS Settings,CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
    To  : CN=NTDS Settings,CN=DC2,CN=Servers,CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: SyncAll Finished.
SyncAll terminated with no errors.

Syncing partition: DC=DomainDnsZones,DC=boreal,DC=local
CALLBACK MESSAGE: The following replication is in progress:
    From: CN=NTDS Settings,CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
    To  : CN=NTDS Settings,CN=DC2,CN=Servers,CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: The following replication completed successfully:
    From: CN=NTDS Settings,CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
    To  : CN=NTDS Settings,CN=DC2,CN=Servers,CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: SyncAll Finished.
SyncAll terminated with no errors.

Syncing partition: CN=Schema,CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: The following replication is in progress:
    From: CN=NTDS Settings,CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
    To  : CN=NTDS Settings,CN=DC2,CN=Servers,CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: The following replication completed successfully:
    From: CN=NTDS Settings,CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
    To  : CN=NTDS Settings,CN=DC2,CN=Servers,CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: SyncAll Finished.
SyncAll terminated with no errors.

Syncing partition: CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: The following replication is in progress:
    From: CN=NTDS Settings,CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
    To  : CN=NTDS Settings,CN=DC2,CN=Servers,CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: The following replication completed successfully:
    From: CN=NTDS Settings,CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
    To  : CN=NTDS Settings,CN=DC2,CN=Servers,CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: SyncAll Finished.
SyncAll terminated with no errors.

Syncing partition: DC=boreal,DC=local
CALLBACK MESSAGE: The following replication is in progress:
    From: CN=NTDS Settings,CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
    To  : CN=NTDS Settings,CN=DC2,CN=Servers,CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: The following replication completed successfully:
    From: CN=NTDS Settings,CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
    To  : CN=NTDS Settings,CN=DC2,CN=Servers,CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: SyncAll Finished.
SyncAll terminated with no errors.
```

`/AdeP` : toutes les partitions, ce contrôleur **pousse** vers ses partenaires. La réponse `SyncAll terminated with no errors.` signifie que `DC2` a été prévenu et est venu chercher ce qui lui manquait.

⚠️ **Piège** : se dire « mon compte n'existe pas sur l'autre site, c'est cassé ». Avant de conclure, compare le temps écoulé à la fréquence du lien de site.

✅ **À retenir** : même site ≈ 15 s ; autre site = fréquence du lien ; `repadmin /syncall /AdeP` pour ne pas attendre.

---

## Chapitre 7 — DHCP, et le relais de Lyon

🎯 **Objectif** : donner leur adresse automatiquement aux postes, **y compris à Lyon** qui n'a pas de serveur DHCP.

🧠 **Comprendre** : une demande DHCP est un message diffusé (*broadcast*) : un routeur ne le fait pas traverser. À Lyon, le routeur doit donc **relayer** la demande vers `DC1`, grâce à `ip helper-address`. `DC1` choisit **l'étendue** d'après l'adresse du relais : il sait ainsi qu'il répond à un poste de Lyon.

🔧 **Manipuler** — le rôle et les deux étendues sur `DC1` :

```
PS C:\Users\Administrator> Install-WindowsFeature DHCP -IncludeManagementTools
Success Restart Needed Exit Code      Feature Result
------- -------------- ---------      --------------
True    No             Success        {DHCP Server}
PS C:\Users\Administrator> Add-DhcpServerInDC -DnsName dc1.boreal.local -IPAddress 10.30.10.10
PS C:\Users\Administrator> Add-DhcpServerv4Scope -Name PARIS -StartRange 10.30.10.100 -EndRange 10.30.10.200 -SubnetMask 255.255.255.0
PS C:\Users\Administrator> Set-DhcpServerv4OptionValue -ScopeId 10.30.10.0 -Router 10.30.10.1 -DnsServer 10.30.10.10 -DnsDomain boreal.local
PS C:\Users\Administrator> Add-DhcpServerv4Scope -Name LYON -StartRange 10.30.20.100 -EndRange 10.30.20.200 -SubnetMask 255.255.255.0
PS C:\Users\Administrator> Set-DhcpServerv4OptionValue -ScopeId 10.30.20.0 -Router 10.30.20.1 -DnsServer 10.30.10.10 -DnsDomain boreal.local
PS C:\Users\Administrator> Get-DhcpServerv4Scope
ScopeId       : 10.30.10.0
Name          : PARIS
StartRange    : 10.30.10.100
EndRange      : 10.30.10.200
SubnetMask    : 255.255.255.0
LeaseDuration : 691200
State         : Active

ScopeId       : 10.30.20.0
Name          : LYON
StartRange    : 10.30.20.100
EndRange      : 10.30.20.200
SubnetMask    : 255.255.255.0
LeaseDuration : 691200
State         : Active
```

Le relais sur l'interface Lyon du routeur :

```
R-BOREAL>enable
R-BOREAL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-BOREAL(config)#interface GigabitEthernet0/1
R-BOREAL(config-if)#ip helper-address 10.30.10.10
R-BOREAL(config-if)#end
*Jan  2 11:14:48.191: %SYS-5-CONFIG_I: Configured from console by console
R-BOREAL#show running-config interface GigabitEthernet0/1
Building configuration...

Current configuration : 103 bytes
!
interface GigabitEthernet0/1
 ip address 10.30.20.1 255.255.255.0
 ip helper-address 10.30.10.10
end
```

Puis chaque poste demande son bail :

```
PS C:\Users\Administrator> ipconfig /renew
Windows IP Configuration

Ethernet adapter Ethernet 0:
   Connection-specific DNS Suffix  . : boreal.local
   Link-local IPv6 Address. . . . . . : fe80::ff:fe00:3c%2
   IPv4 Address. . . . . . . . . . . : 10.30.10.100
   Subnet Mask . . . . . . . . . . . : 255.255.255.0
   Default Gateway . . . . . . . . . : 10.30.10.1
```

```
PS C:\Users\Administrator> ipconfig /renew
Windows IP Configuration

Ethernet adapter Ethernet 0:
   Connection-specific DNS Suffix  . : boreal.local
   Link-local IPv6 Address. . . . . . : fe80::ff:fe00:44%2
   IPv4 Address. . . . . . . . . . . : 10.30.20.100
   Subnet Mask . . . . . . . . . . . : 255.255.255.0
   Default Gateway . . . . . . . . . : 10.30.20.1
```

```
PS C:\Users\Administrator> Get-DhcpServerv4Lease -ScopeId 10.30.10.0
IPAddress       : 10.30.10.100
ClientId        : 02:00:00:00:00:3C
ScopeId         : 10.30.10.0
LeaseExpiryTime : 1/10/2027 11:14:48 AM
AddressState    : Active
PS C:\Users\Administrator> Get-DhcpServerv4Lease -ScopeId 10.30.20.0
IPAddress       : 10.30.20.100
ClientId        : 02:00:00:00:00:44
ScopeId         : 10.30.20.0
LeaseExpiryTime : 1/10/2027 11:14:48 AM
AddressState    : Active
```

👀 **Lire la sortie** : `WS1` reçoit une adresse de l'étendue PARIS, `WS2` une adresse de l'étendue LYON, **bien que `DC1` soit à Paris** : c'est le relais qui a fait le travail. Le suffixe DNS `boreal.local` leur est aussi remis.

---

## Chapitre 8 — Joindre les machines au domaine

🎯 **Objectif** : faire de `FS1`, `WS1` et `WS2` des **membres** du domaine.

🧠 **Comprendre** : joindre un domaine crée un **compte d'ordinateur** dans l'annuaire et établit un **canal sécurisé** entre la machine et un contrôleur : à partir de là, la machine fait confiance au domaine pour authentifier ses utilisateurs.

🔧 **Manipuler**

```
PS C:\Users\Administrator> Add-Computer -DomainName boreal.local -Credential "Administrator:DSRM@Bor3al!" -Server 10.30.10.10
PS C:\Users\Administrator> Test-ComputerSecureChannel
True
PS C:\Users\Administrator> nltest /dsgetdc:boreal.local
           DC: \\DC1.boreal.local
      Address: \\10.30.10.10
     Dom Name: boreal.local
 Dc Site Name: Default-First-Site-Name
Our Site Name: Default-First-Site-Name
The command completed successfully
```

`Test-ComputerSecureChannel` répond `True` : le canal est établi. `nltest /dsgetdc` demande « quel contrôleur dois-je utiliser ? ».

```
PS C:\Users\Administrator> Add-Computer -DomainName boreal.local -Credential "Administrator:DSRM@Bor3al!" -Server 10.30.10.10
PS C:\Users\Administrator> nltest /dsgetdc:boreal.local
           DC: \\DC1.boreal.local
      Address: \\10.30.10.10
     Dom Name: boreal.local
 Dc Site Name: Default-First-Site-Name
Our Site Name: Default-First-Site-Name
The command completed successfully
```

Voici le point qui compte pour Lyon :

```
PS C:\Users\Administrator> Add-Computer -DomainName boreal.local -Credential "Administrator:DSRM@Bor3al!" -Server 10.30.10.10
PS C:\Users\Administrator> nltest /dsgetdc:boreal.local
           DC: \\DC2.boreal.local
      Address: \\10.30.20.10
     Dom Name: boreal.local
 Dc Site Name: LYON
Our Site Name: LYON
The command completed successfully
PS C:\Users\Administrator> nltest /sc_query:boreal.local
Flags: 30 HAS_IP  HAS_TIMESERV
Trusted DC Name \\DC1.boreal.local
Trusted DC Connection Status Status = 0 0x0 NERR_Success
The command completed successfully
```

👀 **Lire la sortie** — deux commandes, deux réponses différentes, et c'est **normal** :
- `nltest /dsgetdc` fait un **nouveau calcul** : `WS2` est dans le sous-réseau 10.30.20.0/24, donc dans le site `LYON` (`Our Site Name`), et le **localisateur de contrôleur** (via les enregistrements SRV par site) désigne `DC2`, le contrôleur **de son site** ;
- `nltest /sc_query` montre le canal sécurisé **réellement en cours** : il a été établi avec `DC1`, parce que c'est lui qu'on a nommé avec `-Server` lors de la jonction.

```
PS C:\Users\Administrator> Get-ADComputer -Filter *
DistinguishedName : CN=FS1,CN=Computers,DC=boreal,DC=local
DNSHostName       : FS1.boreal.local
Enabled           : True
Name              : FS1
ObjectClass       : computer
ObjectGUID        : c3ead6e2-4275-45c5-9b14-55a0a1427313
SamAccountName    : FS1$
SID               : S-1-5-21-3161917295-3139274308-2740240993-1109
UserPrincipalName :

DistinguishedName : CN=WS1,CN=Computers,DC=boreal,DC=local
DNSHostName       : WS1.boreal.local
Enabled           : True
Name              : WS1
ObjectClass       : computer
ObjectGUID        : c2ead54f-3f75-410c-9e14-5a59a24274a6
SamAccountName    : WS1$
SID               : S-1-5-21-3161917295-3139274308-2740240993-1110
UserPrincipalName :

DistinguishedName : CN=WS2,CN=Computers,DC=boreal,DC=local
DNSHostName       : WS2.boreal.local
Enabled           : True
Name              : WS2
ObjectClass       : computer
ObjectGUID        : c1ead3bc-4075-429f-9d14-58c6a3427639
SamAccountName    : WS2$
SID               : S-1-5-21-3161917295-3139274308-2740240993-1111
UserPrincipalName :

DistinguishedName : CN=DC1,OU=Domain Controllers,DC=boreal,DC=local
DNSHostName       : DC1.boreal.local
Enabled           : True
Name              : DC1
ObjectClass       : computer
ObjectGUID        : 2d129b19-fb5d-4334-8a7c-f713df4a33e6
SamAccountName    : DC1$
SID               : S-1-5-21-3161917295-3139274308-2740240993-1000
UserPrincipalName :

DistinguishedName : CN=DC2,OU=Domain Controllers,DC=boreal,DC=local
DNSHostName       : DC2.boreal.local
Enabled           : True
Name              : DC2
ObjectClass       : computer
ObjectGUID        : efb4bd38-e5c7-4d0f-bf13-169a94d9d701
SamAccountName    : DC2$
SID               : S-1-5-21-3161917295-3139274308-2740240993-1600
UserPrincipalName :
```

Les ordinateurs sont tombés dans le conteneur par défaut `CN=Computers`, où aucune stratégie ne peut les cibler. On les range :

```
PS C:\Users\Administrator> Get-ADComputer -Filter "Name -like 'WS*'" | Move-ADObject -TargetPath "OU=Postes,OU=Boreal,DC=boreal,DC=local"
PS C:\Users\Administrator> Get-ADComputer -Identity FS1 | Move-ADObject -TargetPath "OU=Serveurs,OU=Boreal,DC=boreal,DC=local"
PS C:\Users\Administrator> Get-ADComputer -Filter * -SearchBase "OU=Postes,OU=Boreal,DC=boreal,DC=local"
DistinguishedName : CN=WS1,OU=Postes,OU=Boreal,DC=boreal,DC=local
DNSHostName       : WS1.boreal.local
Enabled           : True
Name              : WS1
ObjectClass       : computer
ObjectGUID        : c2ead54f-3f75-410c-9e14-5a59a24274a6
SamAccountName    : WS1$
SID               : S-1-5-21-3161917295-3139274308-2740240993-1110
UserPrincipalName :

DistinguishedName : CN=WS2,OU=Postes,OU=Boreal,DC=boreal,DC=local
DNSHostName       : WS2.boreal.local
Enabled           : True
Name              : WS2
ObjectClass       : computer
ObjectGUID        : c1ead3bc-4075-429f-9d14-58c6a3427639
SamAccountName    : WS2$
SID               : S-1-5-21-3161917295-3139274308-2740240993-1111
UserPrincipalName :
```

⚠️ **Piège** : laisser les ordinateurs dans `CN=Computers`. Une stratégie de groupe se lie à une **OU**, jamais à ce conteneur.

---

## Chapitre 9 — Le serveur de fichiers : partage **et** permissions NTFS

🎯 **Objectif** : donner aux comptables l'accès au dossier `Compta`, aux ressources humaines l'accès au dossier `RH`, et à personne d'autre.

🧠 **Comprendre** : l'accès à un partage passe par **deux filtres**, et le plus restrictif gagne :
1. les **permissions de partage** (qui peut se connecter au partage réseau) ;
2. les **permissions NTFS** (qui peut lire ou écrire dans le dossier lui-même).

Règle d'or : **donner les droits à des groupes** (`GG-Compta`), pas à des personnes.

🔧 **Manipuler** — les dossiers et les partages :

```
PS C:\Users\Administrator> Install-WindowsFeature FS-FileServer
Success Restart Needed Exit Code      Feature Result
------- -------------- ---------      --------------
True    No             Success        {File Server}
PS C:\Users\Administrator> New-Item -ItemType Directory -Path C:\Partages\Compta
    Directory: C:\Partages

Mode                 LastWriteTime         Length Name
----                 -------------         ------ ----
d----            1/2/2027 11:14 AM                Compta
PS C:\Users\Administrator> New-SmbShare -Name Compta -Path C:\Partages\Compta -ChangeAccess BOREAL\GG-Compta
Name   ScopeName Path               Description
----   --------- ----               -----------
Compta *         C:\Partages\Compta
PS C:\Users\Administrator> New-Item -ItemType Directory -Path C:\Partages\RH
    Directory: C:\Partages

Mode                 LastWriteTime         Length Name
----                 -------------         ------ ----
d----            1/2/2027 11:14 AM                RH
PS C:\Users\Administrator> New-SmbShare -Name RH -Path C:\Partages\RH -ChangeAccess BOREAL\GG-RH
Name ScopeName Path           Description
---- --------- ----           -----------
RH   *         C:\Partages\RH
PS C:\Users\Administrator> Get-SmbShareAccess -Name Compta
Name   ScopeName AccountName      AccessControlType AccessRight
----   --------- -----------      ----------------- -----------
Compta *         BOREAL\GG-Compta Allow             Change
PS C:\Users\Administrator> Get-SmbShareAccess -Name RH
Name ScopeName AccountName  AccessControlType AccessRight
---- --------- -----------  ----------------- -----------
RH   *         BOREAL\GG-RH Allow             Change
```

Puis les permissions NTFS. `(OI)(CI)` fait **hériter** les droits aux fichiers et sous-dossiers ; `/inheritance:r` coupe l'héritage venu du dossier parent, pour qu'on n'ait **que** les droits qu'on a écrits :

```
PS C:\Users\Administrator> icacls C:\Partages\Compta /inheritance:r /grant "BUILTIN\Administrators:(OI)(CI)F" /grant "BOREAL\GG-Compta:(OI)(CI)M"
processed file: C:\Partages\Compta
Successfully processed 1 files; Failed processing 0 files
PS C:\Users\Administrator> icacls C:\Partages\RH /inheritance:r /grant "BUILTIN\Administrators:(OI)(CI)F" /grant "BOREAL\GG-RH:(OI)(CI)M"
processed file: C:\Partages\RH
Successfully processed 1 files; Failed processing 0 files
PS C:\Users\Administrator> icacls C:\Partages\Compta
C:\Partages\Compta BUILTIN\Administrators:(OI)(CI)(F)
                   BOREAL\GG-Compta:(OI)(CI)(M)

Successfully processed 1 files; Failed processing 0 files
PS C:\Users\Administrator> Set-Content C:\Partages\Compta\budget.txt "budget 2026"
```

🔧 **Tester comme un employé** — depuis `WS1`, Awa ouvre le partage de la comptabilité avec **son compte de domaine** :

```
PS C:\Users\Administrator> net use Z: \\10.30.10.20\Compta /user:BOREAL\acompta Compta@Bor3al1!
The command completed successfully.
PS C:\Users\Administrator> net use
New connections will be remembered.

Status       Local     Remote                    Network
-------------------------------------------------------------------------------
OK           Z:        \\10.30.10.20\Compta      Microsoft Windows Network
The command completed successfully.
PS C:\Users\Administrator> Get-Content Z:\budget.txt
budget 2026
PS C:\Users\Administrator> Set-Content Z:\note.txt "ecrit par la comptable"
PS C:\Users\Administrator> Get-Content Z:\note.txt
ecrit par la comptable
PS C:\Users\Administrator> net use Z: /delete
Z: was deleted successfully.
```

Elle lit le fichier et en écrit un nouveau : les deux filtres la laissent passer. René, des ressources humaines, n'est pas dans `GG-Compta` :

```
PS C:\Users\Administrator> net use Y: \\10.30.10.20\Compta /user:BOREAL\rrh Rh@Bor3al1234!
System error 5 has occurred.

Access is denied.
```

`System error 5` / `Access is denied` : son **mot de passe est bon** (l'authentification a réussi), mais il n'a **pas le droit** (l'autorisation refuse). C'est la différence entre « qui es-tu ? » et « qu'as-tu le droit de faire ? ».

```
PS C:\Users\Administrator> net use Y: \\10.30.10.20\RH /user:BOREAL\rrh Rh@Bor3al1234!
The command completed successfully.
PS C:\Users\Administrator> net use Y: /delete
Y: was deleted successfully.
```

⚠️ **Piège** : l'erreur `1219` (« connexions multiples… par le même utilisateur avec plusieurs noms »). Windows refuse deux connexions à un même serveur sous deux identités différentes : déconnecte la première (`net use Z: /delete`) avant d'ouvrir la seconde.

✅ **À retenir** : partage + NTFS, le plus restrictif gagne ; des groupes, jamais des personnes.

---

## Chapitre 10 — Une stratégie de groupe

🎯 **Objectif** : imposer un réglage à **tous les postes d'une OU** sans passer machine par machine.

🧠 **Comprendre** : une **stratégie de groupe** (GPO) est un ensemble de réglages stocké dans le domaine. On la **lie** à une OU ; les ordinateurs de cette OU l'appliquent à leur démarrage et périodiquement (`gpupdate /force` force l'application).

🔧 **Manipuler** — on crée la stratégie, on la lie à l'OU `Postes`, on y pose une valeur de registre :

```
PS C:\Users\Administrator> New-GPO -Name "Postes-Securises"
DisplayName      : Postes-Securises
DomainName       : boreal.local
Owner            : BOREAL\Domain Admins
Id               : c0ead229-3d75-4de6-a014-5d7fa44277cc
GpoStatus        : AllSettingsEnabled
Description      :
CreationTime     : 1/2/2027 11:14:48 AM
ModificationTime : 1/2/2027 11:14:48 AM
UserVersion      : AD Version: 0, SysVol Version: 0
ComputerVersion  : AD Version: 0, SysVol Version: 0
WmiFilter        :
PS C:\Users\Administrator> New-GPLink -Name "Postes-Securises" -Target "OU=Postes,OU=Boreal,DC=boreal,DC=local"
GpoId       : c0ead229-3d75-4de6-a014-5d7fa44277cc
DisplayName : Postes-Securises
Enabled     : True
Enforced    : False
Target      : OU=Postes,OU=Boreal,DC=boreal,DC=local
Order       : 1
PS C:\Users\Administrator> Set-GPRegistryValue -Name "Postes-Securises" -Key "HKLM\SOFTWARE\Policies\Microsoft\Windows\System" -ValueName EnableSmartScreen -Type DWord -Value 1
DisplayName      : Postes-Securises
DomainName       : boreal.local
Owner            : BOREAL\Domain Admins
Id               : c0ead229-3d75-4de6-a014-5d7fa44277cc
GpoStatus        : AllSettingsEnabled
Description      :
CreationTime     : 1/2/2027 11:14:48 AM
ModificationTime : 1/2/2027 11:14:48 AM
UserVersion      : AD Version: 0, SysVol Version: 0
ComputerVersion  : AD Version: 1, SysVol Version: 1
WmiFilter        :
PS C:\Users\Administrator> Get-GPO -All
DisplayName      : Default Domain Policy
DomainName       : boreal.local
Owner            : BOREAL\Domain Admins
Id               : 31b2f340-016d-11d2-945f-00c04fb984f9
GpoStatus        : AllSettingsEnabled
Description      :
CreationTime     : 1/2/2027 10:59:32 AM
ModificationTime : 1/2/2027 10:59:32 AM
UserVersion      : AD Version: 0, SysVol Version: 0
ComputerVersion  : AD Version: 2, SysVol Version: 2
WmiFilter        :

DisplayName      : Default Domain Controllers Policy
DomainName       : boreal.local
Owner            : BOREAL\Domain Admins
Id               : 6ac1786c-016f-11d2-945f-00c04fb984f9
GpoStatus        : AllSettingsEnabled
Description      :
CreationTime     : 1/2/2027 10:59:32 AM
ModificationTime : 1/2/2027 10:59:32 AM
UserVersion      : AD Version: 0, SysVol Version: 0
ComputerVersion  : AD Version: 0, SysVol Version: 0
WmiFilter        :

DisplayName      : Postes-Securises
DomainName       : boreal.local
Owner            : BOREAL\Domain Admins
Id               : c0ead229-3d75-4de6-a014-5d7fa44277cc
GpoStatus        : AllSettingsEnabled
Description      :
CreationTime     : 1/2/2027 11:14:48 AM
ModificationTime : 1/2/2027 11:14:48 AM
UserVersion      : AD Version: 0, SysVol Version: 0
ComputerVersion  : AD Version: 1, SysVol Version: 1
WmiFilter        :
PS C:\Users\Administrator> Get-GPInheritance -Target "OU=Postes,OU=Boreal,DC=boreal,DC=local"
Name                  : Postes
ContainerType         : OU
Path                  : OU=Postes,OU=Boreal,DC=boreal,DC=local
GpoInheritanceBlocked : No
GpoLinks              : {Postes-Securises}
InheritedGpoLinks     : {Postes-Securises, Default Domain Policy}
```

Sur `WS1` — un poste de l'OU `Postes` — on force l'application et on constate le résultat :

```
PS C:\Users\Administrator> gpupdate /force
Updating policy...

Computer Policy update has completed successfully.
User Policy update has completed successfully.
PS C:\Users\Administrator> gpresult /r
Microsoft (R) Windows (R) Operating System Group Policy Result tool v2.0
Copyright (C) Microsoft Corp. 1981-2001

RSOP data for WS1\Administrator on WS1 : Logging Mode
------------------------------------------------------

OS Configuration:            Member Workstation
OS Version:                  10.0.22631 N/A Build 22631
Site Name:                   Default-First-Site-Name
Roaming Profile:             N/A
Local Profile:               C:\Users\Administrator
Connected over a slow link?: No

COMPUTER SETTINGS
------------------
    CN=WS1,OU=Postes,OU=Boreal,DC=boreal,DC=local
    Last time Group Policy was applied: 1/2/2027 at 11:14:48 AM
    Group Policy was applied from:      DC1.boreal.local
    Group Policy slow link threshold:   500 kbps
    Domain Name:                        BOREAL
    Domain Type:                        Windows 2008 or later

    Applied Group Policy Objects
    -----------------------------
        Postes-Securises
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

USER SETTINGS
--------------
    Last time Group Policy was applied: 1/2/2027 at 11:14:48 AM
    Group Policy was applied from:      N/A
    Group Policy slow link threshold:   500 kbps
    Domain Name:                        WS1
    Domain Type:                        <Local Computer>

    Applied Group Policy Objects
    -----------------------------
        N/A

    The following GPOs were not applied because they were filtered out
    -------------------------------------------------------------------
        Local Group Policy
            Filtering:  Not Applied (Empty)

    The user is a part of the following security groups
    ---------------------------------------------------
        Everyone
        NT AUTHORITY\Local account and member of Administrators group
        BUILTIN\Administrators
        BUILTIN\Users
        NT AUTHORITY\INTERACTIVE
        CONSOLE LOGON
        NT AUTHORITY\Authenticated Users
        This Organization
        NT AUTHORITY\Local account
        LOCAL
        NT AUTHORITY\NTLM Authentication
        High Mandatory Level
PS C:\Users\Administrator> Get-ItemProperty "HKLM:\SOFTWARE\Policies\Microsoft\Windows\System" | Select-Object EnableSmartScreen
EnableSmartScreen
-----------------
                1
```

👀 **Lire la sortie** : `Postes-Securises` figure parmi les **objets de stratégie appliqués**, et la valeur `EnableSmartScreen` est arrivée dans le registre du poste : c'est la preuve que la stratégie a **réellement** modifié la machine. `USER SETTINGS … N/A` : aucune stratégie utilisateur n'est liée ; la session est celle d'un compte local de la machine.

---

## Chapitre 11 — Au quotidien

🎯 **Objectif** : les deux gestes que tu referas cent fois.

```
PS C:\Users\Administrator> Set-ADAccountPassword -Identity tit -Reset -NewPassword (ConvertTo-SecureString "Nouveau@Bor3al1!" -AsPlainText -Force)
PS C:\Users\Administrator> Disable-ADAccount -Identity tit
PS C:\Users\Administrator> Get-ADUser -Identity tit
DistinguishedName : CN=Tidiane Admin,OU=Utilisateurs,OU=Boreal,DC=boreal,DC=local
Enabled           : False
GivenName         : Tidiane
Name              : Tidiane Admin
ObjectClass       : user
ObjectGUID        : c4ead875-4175-4432-9c14-5733a0427180
SamAccountName    : tit
SID               : S-1-5-21-3161917295-3139274308-2740240993-1108
Surname           : Admin
UserPrincipalName : tit@boreal.local
PS C:\Users\Administrator> Enable-ADAccount -Identity tit
PS C:\Users\Administrator> Get-ADUser -Identity tit
DistinguishedName : CN=Tidiane Admin,OU=Utilisateurs,OU=Boreal,DC=boreal,DC=local
Enabled           : True
GivenName         : Tidiane
Name              : Tidiane Admin
ObjectClass       : user
ObjectGUID        : c4ead875-4175-4432-9c14-5733a0427180
SamAccountName    : tit
SID               : S-1-5-21-3161917295-3139274308-2740240993-1108
Surname           : Admin
UserPrincipalName : tit@boreal.local
```

On réinitialise le mot de passe, on **désactive** puis on **réactive** un compte. Remarque `Enabled : False` puis `Enabled : True`. Un compte qu'on désactive n'est **pas supprimé** : c'est la bonne réponse à « il a quitté l'entreprise » (on garde l'historique, on coupe l'accès).

---

## Chapitre 12 — Une panne de réplication : constater, comprendre, réparer

🎯 **Objectif** : vivre la panne d'un administrateur de garde — « les modifications n'arrivent plus à Lyon » — et la résoudre avec méthode : **situation → diagnostic → réparation → vérification**.

🧠 **Mise en situation** : on désactive la réplication entrante de `DC2` (comme le ferait un incident, ou une maintenance oubliée), puis on crée un compte sur `DC1`.

```
PS C:\Users\Administrator> repadmin /options DC2 +DISABLE_INBOUND_REPL
[DC2] New DC Options: option DISABLE_INBOUND_REPL set.
PS C:\Users\Administrator> repadmin /options DC2
Current DC Options: IS_GC DISABLE_INBOUND_REPL
```

```
PS C:\Users\Administrator> New-ADUser -Name "Test Panne" -SamAccountName panne -AccountPassword (ConvertTo-SecureString "Panne@Bor3al12!" -AsPlainText -Force) -Enabled $true
```

🔎 **Diagnostic** — plus de seize minutes plus tard, le compte est-il arrivé sur `DC2` ? Et que dit la mémoire des échecs de `DC2` ?

```
PS C:\Users\Administrator> Get-ADUser -Filter "SamAccountName -eq 'panne'"
PS C:\Users\Administrator> repadmin /failcache
DC1	First failure: 2027-01-02 11:29:48	Failures: 1	Last error: 8457 (0x2109) The destination server is currently rejecting replication requests.
```

👀 **Lire la sortie** : le compte **n'est pas** là, et `repadmin /failcache` nomme le partenaire fautif (`DC1`), le nombre d'échecs et l'**erreur exacte** : `The destination server is currently rejecting replication requests.` Le diagnostic est immédiat : ce n'est ni le réseau ni le DNS, c'est une **option** posée sur `DC2`.

🔧 **Réparation** — on retire l'option puis on demande à `DC1` de pousser :

```
PS C:\Users\Administrator> repadmin /options DC2 -DISABLE_INBOUND_REPL
[DC2] New DC Options: option DISABLE_INBOUND_REPL cleared.
PS C:\Users\Administrator> repadmin /syncall /AdeP
Syncing all NC's held on DC1.
Syncing partition: DC=ForestDnsZones,DC=boreal,DC=local
CALLBACK MESSAGE: The following replication is in progress:
    From: CN=NTDS Settings,CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
    To  : CN=NTDS Settings,CN=DC2,CN=Servers,CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: The following replication completed successfully:
    From: CN=NTDS Settings,CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
    To  : CN=NTDS Settings,CN=DC2,CN=Servers,CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: SyncAll Finished.
SyncAll terminated with no errors.

Syncing partition: DC=DomainDnsZones,DC=boreal,DC=local
CALLBACK MESSAGE: The following replication is in progress:
    From: CN=NTDS Settings,CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
    To  : CN=NTDS Settings,CN=DC2,CN=Servers,CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: The following replication completed successfully:
    From: CN=NTDS Settings,CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
    To  : CN=NTDS Settings,CN=DC2,CN=Servers,CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: SyncAll Finished.
SyncAll terminated with no errors.

Syncing partition: CN=Schema,CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: The following replication is in progress:
    From: CN=NTDS Settings,CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
    To  : CN=NTDS Settings,CN=DC2,CN=Servers,CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: The following replication completed successfully:
    From: CN=NTDS Settings,CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
    To  : CN=NTDS Settings,CN=DC2,CN=Servers,CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: SyncAll Finished.
SyncAll terminated with no errors.

Syncing partition: CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: The following replication is in progress:
    From: CN=NTDS Settings,CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
    To  : CN=NTDS Settings,CN=DC2,CN=Servers,CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: The following replication completed successfully:
    From: CN=NTDS Settings,CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
    To  : CN=NTDS Settings,CN=DC2,CN=Servers,CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: SyncAll Finished.
SyncAll terminated with no errors.

Syncing partition: DC=boreal,DC=local
CALLBACK MESSAGE: The following replication is in progress:
    From: CN=NTDS Settings,CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
    To  : CN=NTDS Settings,CN=DC2,CN=Servers,CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: The following replication completed successfully:
    From: CN=NTDS Settings,CN=DC1,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=boreal,DC=local
    To  : CN=NTDS Settings,CN=DC2,CN=Servers,CN=LYON,CN=Sites,CN=Configuration,DC=boreal,DC=local
CALLBACK MESSAGE: SyncAll Finished.
SyncAll terminated with no errors.
```

✅ **Vérification** :

```
PS C:\Users\Administrator> Get-ADUser -Filter "SamAccountName -eq 'panne'"
DistinguishedName : CN=Test Panne,CN=Users,DC=boreal,DC=local
Enabled           : True
GivenName         :
Name              : Test Panne
ObjectClass       : user
ObjectGUID        : beeacf03-3b75-4ac0-a214-60a5a6427af2
SamAccountName    : panne
SID               : S-1-5-21-3161917295-3139274308-2740240993-1112
Surname           :
UserPrincipalName : panne@boreal.local
```

Le compte est arrivé. **Leçon** : devant une réplication en panne, on lit d'abord `repadmin /failcache` et `repadmin /showrepl` ; l'erreur dit presque toujours où chercher.

---

## Ce que ce simulateur fait — et ne fait pas — encore

Pour que tu saches où te fier à lui et où ouvrir une vraie machine :

- **Réplication** : le simulateur réplique **par notification de changement** (15 secondes dans un site, fréquence du lien entre sites). La topologie est calculée à la manière du KCC : dans un site les contrôleurs forment un anneau (chacun a deux voisins) et un changement est relayé de proche en proche ; entre sites, seul le contrôleur de tête de chaque site (le premier par nom) échange avec le site voisin relié par un lien, à la plus courte fréquence de ces liens (180 minutes sans lien défini). Les fenêtres horaires de réplication d'un lien de site ne sont pas appliquées. Ce qui est mesuré dans ce tutoriel : création et modification d'objets.
- **DNS** : les enregistrements de **localisation des contrôleurs** (A, SRV par site) et ceux que les postes inscrivent dynamiquement (`ws1`, `fs1`) sont portés par l'annuaire : un contrôleur qui les reçoit les écrit dans sa propre zone, après le même délai de réplication que le reste. Leurs suppressions sont propagées de la même façon.
- **Redémarrage** : la promotion et la jonction au domaine prennent effet **immédiatement** ; il n'y a pas de redémarrage à simuler.
- **Session interactive d'un utilisateur de domaine** : `net user /domain` répond sur un contrôleur de domaine, mais pas depuis un poste ou un serveur membre ; `net group /domain` fonctionne sur un contrôleur de domaine (liste, membres, création, suppression, ajout et retrait de membres), mais pas depuis un membre ; les textes viennent de la syntaxe publiée de la commande et de captures connues, la page officielle n'étant pas dans le dépôt. Depuis un membre, on utilise `Get-ADGroup` et `Get-ADGroupMember`. `runas /user:BOREAL\compte` depuis un membre vérifie l'existence du compte sur le domaine avec le compte machine ; un compte inconnu est refusé. Pour tester un compte de domaine depuis un poste, on ouvre un partage avec `net use … /user:BOREAL\compte motdepasse`, ce qui exerce la même authentification Kerberos.
- **Affichage** : `Get-ADDomain`, `Get-ADForest` et `Get-ADDomainController` affichent un sous-ensemble des propriétés d'une vraie machine.

## Aide-mémoire

| Je veux… | Commande |
|---|---|
| Voir le domaine, la forêt, les contrôleurs | `Get-ADDomain`, `Get-ADForest`, `Get-ADDomainController -Filter *` |
| Voir les rôles FSMO | `netdom query fsmo` |
| Diagnostiquer un contrôleur | `dcdiag` |
| Voir la réplication | `repadmin /showrepl`, `repadmin /replsummary`, `repadmin /failcache` |
| Forcer la réplication | `repadmin /syncall /AdeP` |
| Lister les contrôleurs et leur site | `nltest /dclist:boreal.local` |
| Savoir quel contrôleur un poste utiliserait | `nltest /dsgetdc:boreal.local` |
| Voir le canal sécurisé d'un membre | `nltest /sc_query:boreal.local`, `Test-ComputerSecureChannel` |
| Chercher dans l'annuaire | `Get-ADUser -Filter "Department -eq 'RH'" -SearchBase "OU=…"` |
| Voir qui a accès à un partage | `Get-SmbShareAccess -Name Compta` |
| Voir les droits NTFS | `icacls C:\Partages\Compta` |
| Appliquer les stratégies | `gpupdate /force`, `gpresult /r` |

## Vérifie-toi

1. Pourquoi un compte créé sur `DC1` n'apparaît-il pas tout de suite sur `DC2` ? Combien de temps faut-il attendre, et quel réglage commande cette durée ? *(Les deux contrôleurs sont dans des sites différents : la fréquence du lien de site, 15 minutes.)*
2. `nltest /dsgetdc` et `nltest /sc_query` donnent deux contrôleurs différents sur `WS2`. Qui a raison ? *(Les deux : le premier calcule le meilleur contrôleur maintenant, le second montre celui avec lequel le canal est établi.)*
3. René a le bon mot de passe mais reçoit `Access is denied` sur le partage de la comptabilité. Pourquoi ? *(L'authentification réussit, l'autorisation refuse : il n'est pas dans `GG-Compta`.)*
4. Pourquoi lier une stratégie à l'OU `Postes` plutôt qu'au conteneur `Computers` ? *(Une stratégie ne se lie qu'à une OU, un site ou le domaine.)*

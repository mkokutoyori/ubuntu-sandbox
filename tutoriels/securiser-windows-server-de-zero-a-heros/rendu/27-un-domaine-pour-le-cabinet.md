# Partie 7 : Un annuaire pour tout le monde {.part}

::: part-intro
Jusqu'ici, nous avons soigné **un** serveur. Mais un cabinet, c'est aussi des postes, et chacun vit sa vie dans son coin : ses comptes, ses mots de passe, ses réglages. Dans cette partie, nous allons leur donner un cerveau commun, **Active Directory**. Nous créerons un domaine, nous y ferons entrer les machines et les gens, nous distribuerons des réglages à tous les postes d'un seul geste, et nous réglerons enfin son compte à `Arpege2020`.

Laboratoire de départ : `labs/26-fin-de-la-partie-6.json`.
:::

## Un domaine pour le cabinet

8 h 30. Marie a oublié le mot de passe de son poste. Vous le changez. À 8 h 35, elle rappelle : son poste s'ouvre, mais le partage `Compta` refuse ce nouveau mot de passe. Bien sûr : vous aviez changé celui **du poste**, et le serveur, lui, n'en sait rien. Pour les machines, il y a deux Marie, une sur chacune, qui n'ont rien en commun.

Avec trois machines, on en rit. Avec trente, on démissionne.

### Le problème des machines solitaires

Regardons comment vit le poste de la comptabilité :

```powershell
PS C:\Users\Administrator> Get-LocalUser | Where-Object Enabled | Format-Table Name,PasswordLastSet
Name          PasswordLastSet
----          ---------------
Administrator 12/21/2026 8:10:00 AM
alice         12/21/2026 8:10:00 AM
bob           12/21/2026 8:10:00 AM
carl          12/21/2026 8:10:00 AM
dave          12/21/2026 8:10:00 AM
User          12/21/2026 8:10:00 AM
PS C:\Users\Administrator> (Get-CimInstance Win32_ComputerSystem).Workgroup
WORKGROUP
```

`WORKGROUP`, le « groupe de travail », est un bien grand mot : c'est juste le nom que porte une machine Windows qui n'appartient à personne. Et voyez cette liste de comptes : `alice`, `bob`, `carl`, `dave`… Personne ne porte ces prénoms au cabinet. Ce poste a été préparé par quelqu'un, pour quelqu'un d'autre, et personne n'est jamais venu voir.

Chaque machine a **sa** base de comptes, la SAM du chapitre 5. Cela a trois conséquences :

- pour **embaucher** quelqu'un, il faut créer son compte sur chaque machine ;
- pour s'en **séparer**, il faut penser à toutes les machines, et en oublier une suffit. Souvenez-vous de `stagiaire` ;
- pour **changer un réglage**, il faut passer partout.

### L'annuaire, le domaine et son contrôleur

La solution existe depuis longtemps. On installe un serveur qui tient **la** liste des utilisateurs et des ordinateurs, et toutes les autres machines acceptent de lui faire confiance. Trois mots à distinguer :

| Mot | Ce que c'est | Au cabinet |
|-----|--------------|------------|
| **Active Directory** | l'annuaire : une base de données de comptes, de groupes et de machines | un seul, pour tous |
| **domaine** | l'ensemble des machines et des comptes décrits par cet annuaire | `arpege.lan`, ou `ARPEGE` en court |
| **contrôleur de domaine** | le serveur qui héberge l'annuaire et vérifie les mots de passe | `SRV-DOMAINE` |

Une analogie : dans un immeuble sans gardien, chaque appartement a sa serrure et sa clé. Le domaine, c'est l'hôtel. La réception connaît tous les clients, fabrique les cartes, et les annule en une seconde. Chaque porte ne demande qu'une chose : « est-ce que la réception est d'accord ? »

::: question
Pourquoi ne pas installer l'annuaire sur `SRV-ARPEGE` ? Il est déjà là, et il est bien fermé.
:::

Justement parce qu'il sert à autre chose. Un contrôleur de domaine garde la clé de **toutes** les portes. Plus un serveur rend de services, plus il a de raisons d'être attaqué : partages de fichiers, bureau à distance, WSUS… Celui qui entrerait par l'une de ces portes-là aurait tout le domaine d'un coup. La règle est donc simple : **un contrôleur de domaine ne fait que cela**.

### Une machine neuve

Il nous faut un nouveau serveur. Dans le simulateur, posez un **Windows Server** sur le canevas, appelez-le `SRV-DOMAINE`, et câblez son `eth0` sur le port `FastEthernet0/4` de `SW-SERVEURS`. Ouvrez une console PowerShell : c'est un serveur sorti du carton.

Et que fait-on d'un serveur sorti du carton, depuis le chapitre 5 ? Le ménage. On retire les comptes d'exemple, on lui donne un nom, et un vrai mot de passe :

```powershell
PS C:\Users\Administrator> Remove-LocalUser alice,bob,carl,dave,User
PS C:\Users\Administrator> Rename-Computer -NewName SRV-DOMAINE -Force
WARNING: The changes will take effect after you restart the computer SRV-DOMAINE.
PS C:\Users\Administrator> Set-LocalUser Administrator -Password (Read-Host "Nouveau mot de passe" -AsSecureString)
Nouveau mot de passe:
PS C:\Users\Administrator> Get-LocalUser
Name           Enabled Description
----           ------- -----------
Administrator  True    Built-in account for administering the computer/domain
DefaultAccount False   A user account managed by the system.
Guest          False   Built-in account for guest access to the computer/domain
```

Le mot de passe que j'ai tapé est `Une-boussole-sous-la-neige-7`. Prenez soin de celui-ci : dans quelques minutes, ce compte deviendra l'administrateur du domaine entier.

Ensuite, une adresse **fixe**. Un contrôleur dont l'adresse change, c'est une réception d'hôtel qui déménage la nuit :

```powershell
PS C:\Users\Administrator> New-NetIPAddress -InterfaceAlias "Ethernet 0" -IPAddress 192.168.20.30 -PrefixLength 24 -DefaultGateway 192.168.20.1 | Out-Null
PS C:\Users\Administrator> Set-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -ServerAddresses 192.168.20.30
PS C:\Users\Administrator> Restart-Computer
```

Regardez bien la deuxième ligne : le serveur DNS de cette machine, c'est **elle-même**. Ce n'est pas une erreur, et nous allons comprendre pourquoi. Après le redémarrage, vérifions le nom et le réseau :

```powershell
PS C:\Users\Administrator> hostname
SRV-DOMAINE
PS C:\Users\Administrator> ping -n 2 192.168.10.20
Pinging 192.168.10.20 with 32 bytes of data:
Reply from 192.168.20.1: Destination host unreachable.
Reply from 192.168.20.1: Destination host unreachable.

Ping statistics for 192.168.10.20:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
```

Le nom est bon, mais le poste de la comptabilité reste injoignable. Un câble mal branché ? Lisez bien qui parle : ces réponses viennent de `192.168.20.1`, c'est-à-dire du routeur. C'est lui qui nous dit non. Souvenez-vous du chapitre 23 : il ne laisse passer entre les deux réseaux que ce que nous avons autorisé, et personne ne lui a parlé de ce nouveau serveur. Il fait exactement son travail, et c'est à nous de faire le nôtre.

Les postes parleront sans cesse à leur contrôleur, dans les deux sens et sur beaucoup de ports. Sur `R-ARPEGE`, nous ouvrons donc le passage vers **cette seule adresse**, avant les lignes qui interdisent. La console du routeur vous attend en mode utilisateur : `enable` demande le mot de passe choisi au chapitre 23.

```ios
R-ARPEGE>enable
*Jan 12 07:36:18.038: %SEC-6-IPACCESSLOGP: list DEPUIS-SERVEURS denied udp 192.168.20.10(5353) -> 224.0.0.251(5353), 1 packet
R-ARPEGE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ARPEGE(config)#ip access-list extended DEPUIS-BUREAUX
R-ARPEGE(config-ext-nacl)#80 permit ip 192.168.10.0 0.0.0.255 host 192.168.20.30
R-ARPEGE(config-ext-nacl)#exit
R-ARPEGE(config)#ip access-list extended DEPUIS-SERVEURS
R-ARPEGE(config-ext-nacl)#35 permit ip host 192.168.20.30 192.168.10.0 0.0.0.255
R-ARPEGE(config-ext-nacl)#end
*Jan 12 07:36:18.038: %SYS-5-CONFIG_I: Configured from console by console
R-ARPEGE#write memory
Building configuration...
[OK]
*Jan 12 07:36:18.038: %SEC-6-IPACCESSLOGP: list DEPUIS-SERVEURS denied udp 192.168.20.30(50967) -> 224.0.0.251(5353), 1 packet
R-ARPEGE#show access-lists | include 192.168.20.30
    80 permit ip 192.168.10.0 0.0.0.255 host 192.168.20.30
    35 permit ip host 192.168.20.30 192.168.10.0 0.0.0.255
```

Si une ligne `%SEC-6-IPACCESSLOGP` vous coupe la parole pendant que vous tapez, laissez-la dire : c'est le routeur qui tient son carnet, comme au chapitre 23.

Un numéro devant chaque ligne la glisse à la bonne place : `80` avant le refus numéro 100, `35` avant le refus numéro 40.

```powershell
PS C:\Users\Administrator> ping 192.168.10.20
Pinging 192.168.10.20 with 32 bytes of data:
Reply from 192.168.10.20: bytes=32 time<1ms TTL=127
Reply from 192.168.10.20: bytes=32 time<1ms TTL=127
Reply from 192.168.10.20: bytes=32 time<1ms TTL=127
Reply from 192.168.10.20: bytes=32 time<1ms TTL=127

Ping statistics for 192.168.10.20:
    Packets: Sent = 4, Received = 4, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

::: question
« Tout ouvrir » vers le contrôleur, n'est-ce pas contraire à tout ce que nous avons appris ?
:::

Ce le serait si nous nous arrêtions là. Le tri fin, port par port, se fera sur le serveur lui-même, à la fin de ce chapitre. Et Internet reste dehors : ces deux lignes ne concernent que les bureaux.

### Créer le domaine

L'annuaire est un **rôle** de Windows Server : une fonction livrée avec le système, mais pas installée d'office.

```powershell
PS C:\Users\Administrator> Install-WindowsFeature AD-Domain-Services -IncludeManagementTools
Success Restart Needed Exit Code      Feature Result
------- -------------- ---------      --------------
True    No             Success        {Active Directory Domain Services, Active Directory module for Windows PowerShell}
```

Cette commande apporte les programmes, rien de plus. Le serveur a désormais tout ce qu'il faut pour devenir contrôleur, il ne l'est pas encore. L'étape suivante s'appelle la **promotion** :

```powershell
PS C:\Users\Administrator> $restauration = Read-Host "Mot de passe de restauration" -AsSecureString
Mot de passe de restauration:
PS C:\Users\Administrator> Install-ADDSForest -DomainName arpege.lan -DomainNetbiosName ARPEGE -SafeModeAdministratorPassword $restauration -Force | Out-Null
```

Détaillons :

- `-DomainName arpege.lan` : le nom complet du domaine. On choisit un nom qui n'existe pas sur Internet, ou un sous-domaine d'un nom que l'on possède ;
- `-DomainNetbiosName ARPEGE` : le nom court, celui que l'on tapera devant les comptes, comme dans `ARPEGE\marie` ;
- `-SafeModeAdministratorPassword` : un mot de passe **de secours**, pour réparer l'annuaire le jour où il refusera de démarrer. Il ne sert jamais, sauf ce jour-là. Écrivez-le et rangez-le au coffre ;
- `Forest` : une **forêt** est un ensemble de domaines qui se font confiance. La nôtre n'a qu'un arbre, et cela suffit à la plupart des entreprises.

Le serveur redémarre tout seul. À la reconnexion, quelque chose a changé :

```powershell
PS C:\Users\Administrator> whoami
ARPEGE\Administrator
PS C:\Users\Administrator> Get-ADDomain | Format-List DNSRoot,NetBIOSName,PDCEmulator
DNSRoot     : arpege.lan
NetBIOSName : ARPEGE
PDCEmulator : SRV-DOMAINE.arpege.lan
PS C:\Users\Administrator> Get-Service NTDS,Kdc,DNS
Status   Name               DisplayName
------   ----               -----------
Running  NTDS               Active Directory Domain Services
Running  Kdc                Kerberos Key Distribution Center
Running  DNS                DNS Server
```

`whoami` ne répond plus `SRV-DOMAINE\Administrator`, mais `ARPEGE\Administrator`. Le compte local a été **absorbé** par l'annuaire. Il ouvre maintenant toutes les machines du domaine, y compris celles qui n'y sont pas encore.

Trois services travaillent ensemble :

| Service | Son métier |
|---------|------------|
| `NTDS` | la base de données de l'annuaire |
| `Kdc` | il délivre les tickets **Kerberos** : on en parle au prochain chapitre |
| `DNS` | il dit aux machines où trouver les deux autres |

### Pourquoi le DNS est au cœur de tout

Quand un poste démarre, il doit trouver son contrôleur de domaine. Il ne connaît pas son adresse ; il ne connaît que le nom du domaine. Alors il pose une question au DNS : « qui rend le service LDAP pour `arpege.lan` ? » **LDAP** est la langue dans laquelle on interroge un annuaire ; demander « qui parle LDAP ici ? », c'est demander « où est le contrôleur de domaine ? ».

```powershell
PS C:\Users\Administrator> Resolve-DnsName _ldap._tcp.dc._msdcs.arpege.lan -Type SRV | Format-List NameTarget,Port
NameTarget : SRV-DOMAINE.arpege.lan
Port       : 389
PS C:\Users\Administrator> Resolve-DnsName SRV-DOMAINE.arpege.lan
Name      : SRV-DOMAINE.arpege.lan
Type      : A
TTL       : 3600
Section   : Answer
IPAddress : 192.168.20.30
```

Un enregistrement **SRV** ne donne pas l'adresse d'une machine, mais celle d'un **service** : le nom du serveur et le port, ici 389. Le contrôleur a écrit cet enregistrement lui-même, dans son propre DNS.

::: warning
Neuf pannes de domaine sur dix sont des pannes de DNS. Un poste qui interroge le DNS de la box ou celui d'un fournisseur d'accès ne trouvera **jamais** `arpege.lan`, puisque ce nom n'existe que chez nous. Avant de chercher plus loin, vérifiez quel serveur DNS utilise la machine en panne.
:::

### Ranger avant de remplir

Une armoire vide se range en deux minutes, une armoire pleine jamais. Les tiroirs d'un annuaire s'appellent des **unités d'organisation** (OU) :

```powershell
PS C:\Users\Administrator> New-ADOrganizationalUnit Cabinet -Path "DC=arpege,DC=lan"
PS C:\Users\Administrator> foreach ($unite in 'Postes','Serveurs','Personnel','Groupes') {
>>   New-ADOrganizationalUnit $unite -Path "OU=Cabinet,DC=arpege,DC=lan"
>> }
PS C:\Users\Administrator> Get-ADOrganizationalUnit -Filter * | Format-Table Name,DistinguishedName
Name               DistinguishedName
----               -----------------
Domain Controllers OU=Domain Controllers,DC=arpege,DC=lan
Cabinet            OU=Cabinet,DC=arpege,DC=lan
Postes             OU=Postes,OU=Cabinet,DC=arpege,DC=lan
Serveurs           OU=Serveurs,OU=Cabinet,DC=arpege,DC=lan
Personnel          OU=Personnel,OU=Cabinet,DC=arpege,DC=lan
Groupes            OU=Groupes,OU=Cabinet,DC=arpege,DC=lan
```

Un tiroir `Cabinet`, et quatre dedans. La notation `OU=Postes,OU=Cabinet,DC=arpege,DC=lan` se lit de droite à gauche, comme une adresse postale : le pays, la ville, la rue. C'est le **nom distinctif** d'un objet. Il est unique dans l'annuaire.

Pourquoi séparer les postes, les serveurs et les gens ? Parce que nous appliquerons des réglages **par tiroir**, au chapitre 29. On range donc selon ce que l'on voudra régler ensemble, et non selon l'organigramme.

### Faire entrer les machines

Au tour du poste de la comptabilité. Deux gestes : lui indiquer le bon DNS, puis demander à entrer.

```powershell
PS C:\Users\Administrator> Set-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -ServerAddresses 192.168.20.30
PS C:\Users\Administrator> Add-Computer -DomainName arpege.lan -Credential ARPEGE\Administrator -OUPath "OU=Postes,OU=Cabinet,DC=arpege,DC=lan" -Restart
PowerShell credential request
Enter your credentials.
Password for user ARPEGE\Administrator:
```

Le mot de passe demandé est celui de `ARPEGE\Administrator` : n'entre pas qui veut. `-OUPath` range la machine directement dans son tiroir. Après le redémarrage :

```powershell
PS C:\Users\Administrator> (Get-CimInstance Win32_ComputerSystem).Domain
arpege.lan
PS C:\Users\Administrator> Test-ComputerSecureChannel
True
PS C:\Users\Administrator> nltest /dsgetdc:arpege.lan
           DC: \\SRV-DOMAINE.arpege.lan
      Address: \\192.168.20.30
     Dom Name: arpege.lan
 Dc Site Name: Default-First-Site-Name
The command completed successfully
```

`Test-ComputerSecureChannel` répond `True` : le poste et le contrôleur partagent un secret, un mot de passe que **la machine** a reçu en entrant et qu'elle change toute seule. Eh oui, dans un domaine, les ordinateurs aussi ont un compte. `nltest /dsgetdc` montre quel contrôleur le poste a trouvé.

Même chose pour le poste d'administration :

```powershell
PS C:\Users\Administrator> Set-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -ServerAddresses 192.168.20.30
PS C:\Users\Administrator> Add-Computer -DomainName arpege.lan -Credential ARPEGE\Administrator -OUPath "OU=Postes,OU=Cabinet,DC=arpege,DC=lan" -Restart
PowerShell credential request
Enter your credentials.
Password for user ARPEGE\Administrator:
```

Et pour notre serveur de fichiers, dans un autre tiroir :

```powershell
PS C:\Users\Administrator> Set-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -ServerAddresses 192.168.20.30
PS C:\Users\Administrator> Add-Computer -DomainName arpege.lan -Credential ARPEGE\Administrator -OUPath "OU=Serveurs,OU=Cabinet,DC=arpege,DC=lan" -Restart
PowerShell credential request
Enter your credentials.
Password for user ARPEGE\Administrator:
```

Faisons l'appel :

```powershell
PS C:\Users\Administrator> Get-ADComputer -Filter * | Format-Table Name,Enabled,DistinguishedName
Name        Enabled DistinguishedName
----        ------- -----------------
SRV-DOMAINE    True CN=SRV-DOMAINE,OU=Domain Controllers,DC=arpege,DC=lan
PC-COMPTA      True CN=PC-COMPTA,OU=Postes,OU=Cabinet,DC=arpege,DC=lan
PC-ADMIN       True CN=PC-ADMIN,OU=Postes,OU=Cabinet,DC=arpege,DC=lan
SRV-ARPEGE     True CN=SRV-ARPEGE,OU=Serveurs,OU=Cabinet,DC=arpege,DC=lan
```

Quatre machines, chacune à sa place. Le contrôleur s'est rangé tout seul dans `Domain Controllers`.

### Qui commande, maintenant ?

Entrer dans un domaine n'est pas anodin. Regardez les administrateurs du poste de Marie :

```powershell
PS C:\Users\Administrator> Get-LocalGroupMember Administrators
ObjectClass Name                    PrincipalSource SID
----------- ----                    --------------- ---
User        PC-COMPTA\Administrator Local           S-1-5-21-3623811015-3361044348-30300820-500
Group       ARPEGE\Domain Admins    ActiveDirectory S-1-5-21-1411912960-1429560419-4068575458-512
```

Un nouveau membre est apparu : `ARPEGE\Domain Admins`. Quiconque est dans ce groupe est administrateur de **toutes** les machines du domaine. C'est pratique : un seul compte pour tout administrer. C'est dangereux pour exactement la même raison.

::: warning
On n'ouvre **jamais** de session avec un compte de `Domain Admins` sur un poste de travail. Un poste lit des courriels et des clés USB ; s'il est piégé, le pirate ramasse ce qui traîne dans sa mémoire, y compris de quoi se faire passer pour vous. Un administrateur du domaine ne se connecte qu'au contrôleur.
:::

### Refermer la porte du contrôleur

Notre serveur sort du carton, et nous savons depuis le chapitre 15 ce que cela veut dire :

```powershell
PS C:\Users\Administrator> (Get-NetTCPConnection -State Listen | Select-Object -ExpandProperty LocalPort | Sort-Object -Unique) -join " "
22 53 88 135 139 389 445 464 593 636 3268 3269 5985 9389
PS C:\Users\Administrator> Get-NetFirewallProfile | Format-Table Name,DefaultInboundAction
Name    DefaultInboundAction
----    --------------------
Domain  Allow
Private Allow
Public  Allow
```

Quatorze ports, et un pare-feu qui laisse tout entrer. Une partie de ces ports est la raison d'être du serveur :

| Port | Service | Qui en a besoin |
|------|---------|-----------------|
| 53 | DNS | toutes les machines du domaine |
| 88 | Kerberos | toutes |
| 135, et de 49152 à 65535 | RPC : un programme demande à une autre machine d'exécuter une tâche pour lui | toutes |
| 389, 636 | LDAP, l'annuaire, en clair ou chiffré | toutes |
| 445 | SMB : les stratégies s'y téléchargent | toutes |
| 464 | changement de mot de passe | toutes |
| 3268, 3269 | catalogue global, l'annuaire de la forêt | toutes |
| 139 | SMB par NetBIOS, l'ancêtre du chapitre 15 | personne |
| 593 | RPC à travers HTTP, un héritage | personne au cabinet |
| 9389 | le service qui répond aux commandes `Get-ADUser`, `New-ADUser`… lancées à distance | personne : nous les tapons sur le contrôleur lui-même |
| 22, 5985 | SSH et WinRM | personne : on administre ce serveur devant sa console |

Appliquons la méthode du chapitre 16 : on autorise d'abord ce qui est nécessaire, depuis les deux réseaux du cabinet, et on bloque ensuite tout le reste.

Une précaution de plus. En devenant contrôleur, le serveur a reçu trois groupes de règles prédéfinies : `Active Directory Domain Services`, `Active Directory Web Services` et `Kerberos Key Distribution Center`. Elles ouvrent les ports du domaine à **n'importe quelle adresse**, donc aussi au pirate, et elles resteraient valables une fois le reste bloqué. Nous les désactivons, puisque nos deux règles les remplacent.

```powershell
PS C:\Users\Administrator> $cabinet = '192.168.10.0/24','192.168.20.0/24'
PS C:\Users\Administrator> New-NetFirewallRule -Name Arpege-Domaine-TCP -DisplayName 'Domaine pour le cabinet (TCP)' -Direction Inbound -Protocol TCP -LocalPort 53,88,135,389,445,464,636,3268,3269,'49152-65535' -RemoteAddress $cabinet -Action Allow | Out-Null
PS C:\Users\Administrator> New-NetFirewallRule -Name Arpege-Domaine-UDP -DisplayName 'Domaine pour le cabinet (UDP)' -Direction Inbound -Protocol UDP -LocalPort 53,88,123,389,464 -RemoteAddress $cabinet -Action Allow | Out-Null
PS C:\Users\Administrator> Disable-NetFirewallRule -DisplayGroup 'Active Directory Domain Services','Active Directory Web Services','Kerberos Key Distribution Center'
PS C:\Users\Administrator> Disable-NetFirewallRule -DisplayGroup 'Windows Remote Management'
PS C:\Users\Administrator> Disable-NetFirewallRule -Name OpenSSH-Server-In-TCP
PS C:\Users\Administrator> Set-NetFirewallProfile -Profile Domain,Private,Public -DefaultInboundAction Block -LogBlocked True
PS C:\Users\Administrator> Get-NetFirewallProfile | Format-Table Name,DefaultInboundAction,LogBlocked
Name    DefaultInboundAction LogBlocked
----    -------------------- ----------
Domain  Block                True
Private Block                True
Public  Block                True
```

Le poste de Marie est-il toujours membre du domaine ?

```powershell
PS C:\Users\Administrator> Test-ComputerSecureChannel
True
PS C:\Users\Administrator> Resolve-DnsName srv-arpege.arpege.lan
Name      : srv-arpege.arpege.lan
Type      : A
TTL       : 1200
Section   : Answer
IPAddress : 192.168.20.10
```

Oui, et il trouve `srv-arpege.arpege.lan` : en entrant dans le domaine, notre serveur a inscrit lui-même son nom dans le DNS. Et le pirate ?

```console
user@pc-pirate:~$ nmap -Pn 192.168.20.30
Starting Nmap 7.94 ( https://nmap.org ) at 2027-01-12 07:36 UTC
Nmap scan report for 192.168.20.30
Host is up.
All 1000 scanned ports on 192.168.20.30 are in ignored states.
Not shown: 1000 filtered tcp ports (no-response)

Nmap done: 1 IP address (1 host up) scanned in 201.00 seconds
```

Mille ports, mille silences. La clé de toutes les portes est bien gardée.

### À vous de jouer

**Le réseau marche, le domaine non.** Marie ne peut plus ouvrir ce qui dépend du domaine. Un cousin du patron a « réglé Internet » sur `PC-COMPTA`, puis il a tout redémarré « pour que ça prenne ». Vous rejouez ses gestes, et vous faites deux essais :

```powershell
PS C:\Users\Administrator> Set-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -ServerAddresses 192.168.10.1
PS C:\Users\Administrator> Clear-DnsClientCache
PS C:\Users\Administrator> Test-NetConnection 192.168.20.30 -Port 389 -WarningAction SilentlyContinue | Format-List RemotePort,TcpTestSucceeded
RemotePort       : 389
TcpTestSucceeded : True
PS C:\Users\Administrator> nltest /dsgetdc:arpege.lan /force
Getting DC name failed: Status = 1355 0x54b ERROR_NO_SUCH_DOMAIN
```

Le contrôleur répond bien sur le port 389, et pourtant le poste jure que le domaine n'existe pas. Comment est-ce possible ? Trouvez le réglage fautif et corrigez-le.

### Correction

**Le réseau marche, le domaine non.** `Test-NetConnection` vers une **adresse** ne demande rien à personne : le chemin est bon, c'est tout ce qu'il prouve. `nltest` part d'un **nom**, et pour cela il interroge le DNS. Avec `/force`, il ne se contente pas de ce que Windows a retenu, il redemande. Mais à quel serveur ?

```powershell
PS C:\Users\Administrator> (Get-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -AddressFamily IPv4).ServerAddresses
192.168.10.1
PS C:\Users\Administrator> Set-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -ServerAddresses 192.168.20.30
PS C:\Users\Administrator> nltest /dsgetdc:arpege.lan
           DC: \\SRV-DOMAINE.arpege.lan
      Address: \\192.168.20.30
     Dom Name: arpege.lan
 Dc Site Name: Default-First-Site-Name
The command completed successfully
```

`192.168.10.1`, c'est le routeur. Le cousin a mis « la box », comme à la maison. Elle ne sait rien d'`arpege.lan`, puisque ce nom n'existe que chez nous. Avec l'adresse de `SRV-DOMAINE`, le poste retrouve son contrôleur dans la seconde.

L'erreur classique, devant cet écran, est de sortir le poste du domaine pour l'y faire rentrer. C'est long, il faut deux redémarrages, et cela échoue de toute façon : sans le bon DNS, il ne trouvera pas la porte d'entrée. Une autre erreur, plus discrète, consiste à ajouter la box en **second** serveur DNS « au cas où ». Le jour où le premier tarde à répondre, le poste se tourne vers la box, et la panne devient intermittente. Ce sont les pires.

::: summary
- Hors domaine, chaque machine a **ses** comptes. Un domaine les remplace par un annuaire commun, **Active Directory**, tenu par un **contrôleur de domaine**.
- Un contrôleur de domaine ne rend **aucun autre service**, et son adresse est fixe.
- `Install-WindowsFeature` apporte le rôle, `Install-ADDSForest` crée le domaine. Le mot de passe de restauration va au coffre.
- Les machines trouvent le contrôleur par le **DNS**, avec des enregistrements **SRV** : chaque membre doit interroger le DNS du domaine.
- Les **unités d'organisation** rangent les objets selon les réglages qu'on voudra leur donner.
- `Add-Computer -DomainName` fait entrer une machine ; `Test-ComputerSecureChannel` vérifie le lien.
- `Domain Admins` est administrateur **partout** : on ne s'en sert que sur le contrôleur.
- Le pare-feu du contrôleur n'ouvre ses ports qu'aux réseaux du cabinet.
:::

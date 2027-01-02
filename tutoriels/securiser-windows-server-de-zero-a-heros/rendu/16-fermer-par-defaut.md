## Un pare-feu fermé par défaut

Depuis le chapitre 4, une ligne de notre tableau nous nargue : « pare-feu qui laisse tout entrer par défaut », défaut n°6, **critique**. À chaque chapitre, nous l'avons contourné en ajoutant une règle qui bloque ceci ou cela. C'est une course perdue d'avance : il faut penser à tout ce qu'on veut interdire, et un seul oubli suffit.

Nous allons renverser la logique. Au lieu de « tout est permis, sauf… », nous dirons : « **rien** n'est permis, sauf… ». La liste de ce qu'on autorise est courte, et on la connaît.

### Comment le pare-feu décide

Le pare-feu Windows a trois jeux de réglages, appelés **profils**. Lequel s'applique dépend du réseau auquel la carte est raccordée :

- **Domain** : la machine est dans un domaine et voit son contrôleur ;
- **Private** : un réseau de confiance, que l'administrateur a déclaré tel ;
- **Public** : tout le reste, par défaut.

```powershell
PS C:\Users\Administrator> Get-NetFirewallProfile | Format-Table Name,Enabled,DefaultInboundAction,DefaultOutboundAction
Name    Enabled DefaultInboundAction DefaultOutboundAction
----    ------- -------------------- ---------------------
Domain  True    Allow                Allow
Private True    Allow                Allow
Public  True    Allow                Allow
PS C:\Users\Administrator> Get-NetConnectionProfile | Format-List InterfaceAlias,NetworkCategory
InterfaceAlias  : Ethernet 0
NetworkCategory : Public
```

Notre carte est en `Public`, c'est donc ce profil qui travaille. Mais nous réglerons les **trois** : un serveur qui change de profil parce qu'on l'a changé de prise ne doit pas se retrouver nu.

Quand un paquet arrive, le pare-feu pose trois questions, dans cet ordre :

1. Une règle le **bloque**-t-elle ? Si oui, il est jeté.
2. Une règle l'**autorise**-t-elle ? Si oui, il entre.
3. Aucune règle ne parle de lui ? C'est l'**action par défaut** qui tranche.

L'ordre des règles dans la liste n'a aucune importance, contrairement à ce que vous verrez sur un routeur Cisco : ici, « bloquer » gagne toujours.

::: question
Et les réponses ? Si le serveur interroge un site web, la réponse vient de l'extérieur : sera-t-elle jetée ?
:::

Non. Le pare-feu Windows est un pare-feu **à états** : il se souvient des conversations que le serveur a commencées, et laisse passer les réponses. L'action par défaut ne concerne que les visiteurs qui frappent d'eux-mêmes à la porte.

### Savoir ce qui est déjà autorisé

Avant de fermer, regardons qui a déjà un laissez-passer :

```powershell
PS C:\Users\Administrator> (Get-NetFirewallRule -Direction Inbound -Enabled True -Action Allow | Measure-Object).Count
28
PS C:\Users\Administrator> Get-NetFirewallRule -Direction Inbound -Enabled True -Action Allow | Where-Object Name -notlike "CoreNet*" | Format-Table Name,DisplayName
Name                          DisplayName
----                          -----------
FPS-SMB-In-TCP                File and Printer Sharing (SMB-In)
FPS-NB_Session-In-TCP         File and Printer Sharing (NB-Session-In)
FPS-NB_Name-In-UDP            File and Printer Sharing (NB-Name-In)
FPS-NB_Datagram-In-UDP        File and Printer Sharing (NB-Datagram-In)
FPS-LLMNR-In-UDP              File and Printer Sharing (LLMNR-UDP-In)
FPS-ICMP4-ERQ-In              File and Printer Sharing (Echo Request - ICMPv4-In)
FPS-ICMP6-ERQ-In              File and Printer Sharing (Echo Request - ICMPv6-In)
RemoteDesktop-UserMode-In-TCP Remote Desktop - User Mode (TCP-In)
WINRM-HTTP-In-TCP             Windows Remote Management (HTTP-In)
WINRM-HTTP-In-TCP-PUBLIC      Windows Remote Management (HTTP-In)
OpenSSH-Server-In-TCP         OpenSSH Server (sshd)
```

Vingt-huit règles autorisent quelque chose à entrer. Nous avons écarté de la liste les règles `CoreNet`, « réseau de base » : elles laissent passer ce sans quoi une machine ne fonctionne pas, comme son adresse IP automatique ou les messages d'erreur du réseau. On n'y touche pas.

Les onze autres méritent un regard. Deux familles nous intéressent :

- `WINRM-HTTP…` ouvre le port 5985, dont l'écoute est fermée depuis le chapitre 14. Ce sont des règles sans objet ;
- `FPS…`, *File and Printer Sharing*, sept règles d'un coup. Nous ne les avons pourtant jamais activées !

Retenez cette deuxième famille, elle va nous réserver une surprise.

### D'abord les autorisations, ensuite le verrou

::: warning
Ne fermez **jamais** un pare-feu à distance sans avoir vérifié que votre propre accès est autorisé. L'ordre est toujours le même : on écrit les autorisations, on les relit, **puis** on ferme. Et on garde la console sous la main. Un serveur loué à l'autre bout du pays, dont on vient de fermer la seule porte, c'est une histoire que beaucoup d'administrateurs racontent en baissant la voix.
:::

Reprenons le tableau du chapitre 15 et traduisons chaque ligne « garder, limiter » en règle. Le Bureau à distance est déjà limité aux bureaux depuis le chapitre 12. Pour SSH, une règle existe : il suffit de réduire sa portée. Pour WinRM en HTTPS et pour SMB, on en crée une :

```powershell
PS C:\Users\Administrator> Set-NetFirewallRule -Name OpenSSH-Server-In-TCP -RemoteAddress 192.168.10.0/24
PS C:\Users\Administrator> New-NetFirewallRule -Name Arpege-WinRM -DisplayName "Administration depuis PC-ADMIN" -Direction Inbound -Protocol TCP -LocalPort 5986 -RemoteAddress 192.168.10.10 -Action Allow | Out-Null
PS C:\Users\Administrator> New-NetFirewallRule -Name Arpege-SMB -DisplayName "Partages pour le cabinet" -Direction Inbound -Protocol TCP -LocalPort 445 -RemoteAddress 192.168.10.0/24,192.168.20.20 -Action Allow | Out-Null
PS C:\Users\Administrator> Get-NetFirewallRule -Direction Inbound -Enabled True -Action Allow | Where-Object Name -notlike "CoreNet*" | Format-Table Name
Name
----
FPS-SMB-In-TCP
FPS-NB_Session-In-TCP
FPS-NB_Name-In-UDP
FPS-NB_Datagram-In-UDP
FPS-LLMNR-In-UDP
FPS-ICMP4-ERQ-In
FPS-ICMP6-ERQ-In
RemoteDesktop-UserMode-In-TCP
WINRM-HTTP-In-TCP
WINRM-HTTP-In-TCP-PUBLIC
OpenSSH-Server-In-TCP
Arpege-WinRM
Arpege-SMB
```

Chaque règle répond à trois questions : quel port, depuis où, et pourquoi. Le « pourquoi » est dans `DisplayName` : donnez toujours un nom qu'un collègue comprendra dans deux ans. Le `-Name` court, lui, sert à retrouver la règle ; un préfixe commun, `Arpege-`, permettra de distinguer d'un coup d'œil nos règles de celles de Windows.

### Fermer

Nous y sommes. Une seule commande :

```powershell
PS C:\Users\Administrator> Set-NetFirewallProfile -Profile Domain,Private,Public -DefaultInboundAction Block
PS C:\Users\Administrator> Get-NetFirewallProfile | Format-Table Name,Enabled,DefaultInboundAction,DefaultOutboundAction
Name    Enabled DefaultInboundAction DefaultOutboundAction
----    ------- -------------------- ---------------------
Domain  True    Block                Allow
Private True    Block                Allow
Public  True    Block                Allow
```

`DefaultInboundAction` est passé à **`Block`** sur les trois profils. Le défaut n°6 est fermé… Vraiment ? Demandons au pirate :

```console
user@pc-pirate:~$ nmap -Pn 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-21 10:08 UTC
Nmap scan report for 192.168.20.10
Host is up (0.000081s latency).
Not shown: 999 filtered tcp ports (no-response)
PORT    STATE SERVICE
445/tcp open  microsoft-ds

Nmap done: 1 IP address (1 host up) scanned in 90.80 seconds
```

Le 135 a disparu : aucune règle n'en parlait, l'action par défaut l'a jeté. Mais **le port 445 est toujours ouvert** ! Quelqu'un lui ouvre la porte.

### La règle que personne n'a écrite

Quand un port reste ouvert malgré un pare-feu fermé, il y a forcément une règle qui l'autorise. Cherchons toutes celles qui parlent du 445 :

```powershell
PS C:\Users\Administrator> Get-NetFirewallPortFilter | Where-Object LocalPort -eq 445 | Get-NetFirewallRule | Where-Object Direction -eq Inbound | Format-Table Name,DisplayGroup,Enabled
Name           DisplayGroup             Enabled
----           ------------             -------
FPS-SMB-In-TCP File and Printer Sharing    True
Arpege-SMB                                 True
```

Il y a la nôtre, `Arpege-SMB`, limitée aux bureaux et à la sauvegarde. Et il y a `FPS-SMB-In-TCP`, ouverte à tous. D'où vient-elle ? Du jour où quelqu'un a partagé `C:\Compta`. Quand on crée un partage, Windows veut rendre service : il active de lui-même tout le groupe « Partage de fichiers et d'imprimantes », sans restriction d'adresse, et sans prévenir.

C'est la leçon du chapitre. **Une règle d'autorisation trop large annule une règle d'autorisation étroite**, car il suffit d'une seule pour entrer. Nous désactivons le groupe entier ; notre règle, elle, suffit au cabinet :

```powershell
PS C:\Users\Administrator> Disable-NetFirewallRule -DisplayGroup "File and Printer Sharing"
PS C:\Users\Administrator> Get-NetFirewallRule -Direction Inbound -Enabled True -Action Allow | Where-Object Name -notlike "CoreNet*" | Format-Table Name
Name
----
RemoteDesktop-UserMode-In-TCP
WINRM-HTTP-In-TCP
WINRM-HTTP-In-TCP-PUBLIC
OpenSSH-Server-In-TCP
Arpege-WinRM
Arpege-SMB
```

Le pirate revient :

```console
user@pc-pirate:~$ nmap -Pn 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-21 10:08 UTC
Nmap scan report for 192.168.20.10
Host is up.
All 1000 scanned ports on 192.168.20.10 are in ignored states.
Not shown: 1000 filtered tcp ports (no-response)

Nmap done: 1 IP address (1 host up) scanned in 201.00 seconds
```

Mille ports, mille silences. Vu d'Internet, c'est comme si le serveur n'existait pas.

### Et ceux qui ont le droit ?

Fermer est facile. Le difficile est de n'avoir fermé qu'aux autres. Sur `PC-ADMIN`, essayons chaque port avec `Test-NetConnection` :

```powershell
PS C:\Users\User> 22,135,445,3389,5986 | ForEach-Object { Test-NetConnection 192.168.20.10 -Port $_ -WarningAction SilentlyContinue } | Format-Table RemotePort,TcpTestSucceeded
RemotePort TcpTestSucceeded
---------- ----------------
        22             True
       135            False
       445             True
      3389             True
      5986             True
```

Le 135 est fermé même pour l'administrateur : il n'en a pas besoin. Les quatre autres répondent. Sur le poste de la comptabilité :

```powershell
PS C:\Users\User> 445,3389,5986 | ForEach-Object { Test-NetConnection 192.168.20.10 -Port $_ -WarningAction SilentlyContinue } | Format-Table RemotePort,TcpTestSucceeded
RemotePort TcpTestSucceeded
---------- ----------------
       445             True
      3389             True
      5986            False
```

Les fichiers et le Bureau à distance, oui ; l'administration par WinRM, non. Chacun a ce qu'il lui faut, et rien de plus : c'est le **moindre privilège**, appliqué cette fois au réseau.

### Le ménage

Nos trois règles de blocage des chapitres 12 à 14 ne servent plus. L'action par défaut fait leur travail, et mieux. Il faut les retirer : une règle devenue inutile embrouille le prochain qui lira la liste, et une règle qui bloque l'emporte sur toutes les autres, y compris sur celles que vous écrirez plus tard. Les règles WinRM en HTTP partent avec elles. Puis relisons ce qui reste, port par port :

```powershell
PS C:\Users\Administrator> Remove-NetFirewallRule -Name RDP-Hors-Cabinet,SSH-Hors-Cabinet,WinRM-Sauf-Admin
PS C:\Users\Administrator> Get-NetFirewallRule -DisplayGroup "Windows Remote Management" | Disable-NetFirewallRule
PS C:\Users\Administrator> Get-NetFirewallRule -Direction Inbound -Enabled True | Where-Object Name -notlike "CoreNet*" | ForEach-Object { [pscustomobject]@{ Regle = $_.Name; Port = ($_ | Get-NetFirewallPortFilter).LocalPort; Pour = ($_ | Get-NetFirewallAddressFilter).RemoteAddress } }
Regle                         Port Pour
-----                         ---- ----
RemoteDesktop-UserMode-In-TCP 3389 192.168.10.0/24
OpenSSH-Server-In-TCP         22   192.168.10.0/24
Arpege-WinRM                  5986 192.168.10.10
Arpege-SMB                    445  {192.168.10.0/24, 192.168.20.20}
```

Quatre lignes. Voilà, en entier, qui peut entrer sur `SRV-ARPEGE`. Vous pourriez l'afficher au mur. Vérifions que le ménage n'a rien rouvert :

```console
user@pc-pirate:~$ nmap -Pn -p 22,135,445,3389,5985,5986 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-21 10:08 UTC
Nmap scan report for 192.168.20.10
Host is up.
PORT     STATE    SERVICE
22/tcp   filtered ssh
135/tcp  filtered msrpc
445/tcp  filtered microsoft-ds
3389/tcp filtered ms-wbt-server
5985/tcp filtered wsman
5986/tcp filtered wsmans

Nmap done: 1 IP address (1 host up) scanned in 3.00 seconds
```

### Le ping

Le lendemain, le technicien appelle : « Le serveur est en panne, il ne répond plus au ping ! »

```powershell
PS C:\Users\User> ping -n 2 192.168.20.10
Pinging 192.168.20.10 with 32 bytes of data:
Request timed out.
Request timed out.

Ping statistics for 192.168.20.10:
    Packets: Sent = 2, Received = 0, Lost = 2 (100% loss),
```

Le serveur va très bien. Le ping aussi était autorisé par le groupe que nous avons désactivé. Certains administrateurs laissent les choses ainsi, pour rester discrets. C'est un petit gain : un serveur qui répond sur le port 445 n'est pas vraiment caché. En échange, on perd l'outil le plus simple pour diagnostiquer une panne. Le bon compromis est de répondre **aux bureaux** :

```powershell
PS C:\Users\Administrator> Get-NetFirewallRule -Name FPS-ICMP4-ERQ-In | Set-NetFirewallRule -Enabled True -RemoteAddress 192.168.10.0/24
PS C:\Users\Administrator> Get-NetFirewallRule -Name FPS-ICMP4-ERQ-In | Format-List DisplayName,Enabled,Action
DisplayName : File and Printer Sharing (Echo Request - ICMPv4-In)
Enabled     : True
Action      : Allow
```

Nous n'avons réactivé qu'**une** règle du groupe, et en réduisant sa portée. Le technicien est rassuré :

```powershell
PS C:\Users\User> ping -n 2 192.168.20.10
Pinging 192.168.20.10 with 32 bytes of data:
Reply from 192.168.20.10: bytes=32 time<1ms TTL=127
Reply from 192.168.20.10: bytes=32 time<1ms TTL=127

Ping statistics for 192.168.20.10:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

Et pour le pirate, rien n'a changé :

```console
user@pc-pirate:~$ ping -c 2 -W 1 192.168.20.10
PING 192.168.20.10 (192.168.20.10) 56(84) bytes of data.

--- 192.168.20.10 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

### Le carnet du portier

Un portier qui refuse du monde sans rien noter ne vous apprend rien. Par défaut, le pare-feu Windows ne note rien. Demandons-lui d'écrire chaque paquet jeté, dans un fichier assez grand (16 Mo au lieu de 4) :

```powershell
PS C:\Users\Administrator> Set-NetFirewallProfile -Profile Domain,Private,Public -LogBlocked True -LogMaxSizeKilobytes 16384
PS C:\Users\Administrator> Get-NetFirewallProfile -Profile Public | Format-List LogFileName,LogAllowed,LogBlocked,LogMaxSizeKilobytes
LogFileName         : %windir%\system32\logfiles\firewall\pfirewall.log
LogAllowed          : False
LogBlocked          : True
LogMaxSizeKilobytes : 16384
```

Le pirate, qui s'obstine, frappe à quelques portes :

```console
user@pc-pirate:~$ nmap -Pn -p 21,22,23,80,445,3389 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-21 10:09 UTC
Nmap scan report for 192.168.20.10
Host is up.
PORT     STATE    SERVICE
21/tcp   filtered ftp
22/tcp   filtered ssh
23/tcp   filtered telnet
80/tcp   filtered http
445/tcp  filtered microsoft-ds
3389/tcp filtered ms-wbt-server

Nmap done: 1 IP address (1 host up) scanned in 3.00 seconds
user@pc-pirate:~$ ssh -o ConnectTimeout=5 adm-tech@192.168.20.10
ssh: connect to host 192.168.20.10 port 22: Connection timed out
```

Et nous, nous lisons :

```powershell
PS C:\Users\Administrator> Get-Content C:\Windows\System32\LogFiles\Firewall\pfirewall.log -TotalCount 8
#Version: 1.5
#Software: Microsoft Windows Firewall
#Time Format: Local
#Fields: date time action protocol src-ip dst-ip src-port dst-port size tcpflags tcpsyn tcpack tcpwin icmptype icmpcode info path

2026-12-21 10:09:02 DROP TCP 203.0.113.66 192.168.20.10 49710 21 60 S 3160117955 0 65535 - - - RECEIVE
2026-12-21 10:09:02 DROP TCP 203.0.113.66 192.168.20.10 55202 22 60 S 2941149694 0 65535 - - - RECEIVE
2026-12-21 10:09:02 DROP TCP 203.0.113.66 192.168.20.10 33990 23 60 S 935602571 0 65535 - - - RECEIVE
```

La ligne `#Fields` donne le sens des colonnes : la date, l'heure, l'action (`DROP`, « jeté »), le protocole, l'adresse source, l'adresse de destination, puis les ports source et destination. Tout à droite, `RECEIVE` dit que le paquet arrivait. Un fichier de plusieurs milliers de lignes ne se lit pas à l'œil : on le résume. On découpe chaque ligne en mots, on garde l'adresse source et le port visé, et on compte :

```powershell
PS C:\Users\Administrator> Select-String -Path C:\Windows\System32\LogFiles\Firewall\pfirewall.log -Pattern "DROP" | ForEach-Object { $champs = -split $_.Line; [pscustomobject]@{ Source = $champs[4]; Port = $champs[7] } } | Group-Object Source,Port -NoElement
Count Name
----- ----
    2 203.0.113.66, 21
    4 203.0.113.66, 22
    2 203.0.113.66, 23
    2 203.0.113.66, 80
    2 203.0.113.66, 445
    2 203.0.113.66, 3389
```

Une seule adresse, qui essaie tour à tour des ports sans rapport entre eux : c'est la signature d'un **balayage**. Un poste du cabinet qui reviendrait sans cesse sur un même port raconterait une tout autre histoire : celle d'un utilisateur à qui il manque une autorisation.

::: info
Et la sortie ? `DefaultOutboundAction` est resté à `Allow` : le serveur peut appeler qui il veut. Fermer aussi la sortie est une excellente protection, car un logiciel malveillant doit presque toujours appeler son maître. Mais il faut alors connaître chaque destination utile, à commencer par les mises à jour. C'est un chantier à part entière, à entreprendre quand l'entrée est bien tenue.
:::

### Garder une photographie

Nous connaissons aujourd'hui l'état exact du serveur, et nous savons qu'il est bon. Dans six mois, nous ne nous en souviendrons plus. Prenons donc une **photographie** : la liste des ports ouverts et celle des règles actives, rangées dans un dossier réservé aux administrateurs :

```powershell
PS C:\Users\Administrator> New-Item -ItemType Directory C:\Administration | Out-Null
PS C:\Users\Administrator> icacls C:\Administration /inheritance:r /grant "Administrators:(OI)(CI)F" /grant "SYSTEM:(OI)(CI)F"
processed file: C:\Administration
Successfully processed 1 files; Failed processing 0 files
PS C:\Users\Administrator> Set-Content C:\Administration\ports.ps1 'Get-NetTCPConnection -State Listen | ForEach-Object { if ($_.LocalPort -lt 49152) { $_.LocalPort } else { (Get-Process -Id $_.OwningProcess).ProcessName } } | Sort-Object -Unique'
PS C:\Users\Administrator> C:\Administration\ports.ps1 | Set-Content C:\Administration\ports.txt
PS C:\Users\Administrator> Get-NetFirewallRule -Direction Inbound -Enabled True | Select-Object -ExpandProperty Name | Sort-Object | Set-Content C:\Administration\regles.txt
PS C:\Users\Administrator> Get-Content C:\Administration\ports.txt
22
135
445
3389
5986
lsass
services
spoolsv
svchost
wininit
PS C:\Users\Administrator> (Get-Content C:\Administration\regles.txt).Count
22
```

La liste des ports sort d'un petit script d'une ligne, `ports.ps1`, que nous relancerons à chaque contrôle. Il écrit le **numéro** de chaque port ordinaire, celui qui est au-dessous de 49152. Pour les autres, les postes RPC du chapitre 15, il écrit le **nom du programme** : `lsass`, `spoolsv`, `wininit`…

::: warning
Pourquoi pas les numéros partout ? Parce que Windows peut redistribuer les postes RPC à chaque redémarrage. Dans notre laboratoire, `lsass` garde toujours le 49664. Sur votre serveur, il pourrait recevoir le 49670 demain : une liste de numéros crierait au loup, alors que rien n'a changé. Le programme, lui, garde son nom.
:::

Cela s'appelle un **état de référence** (*baseline*). Le jour où quelque chose vous semblera louche, il suffira de comparer. Gardez ce jour en tête : il arrive au prochain chapitre.

### À vous de jouer

**1. La règle de trop.** Hier soir, quelqu'un a créé une règle « juste pour dépanner » :

```powershell
PS C:\Users\Administrator> New-NetFirewallRule -Name Depannage -DisplayName "Depannage du soir" -Direction Inbound -Protocol TCP -LocalPort 3389 -Action Allow | Format-List DisplayName,Enabled
DisplayName : Depannage du soir
Enabled     : True
```

Ce matin, le pirate est tout content :

```console
user@pc-pirate:~$ nmap -Pn -p 22,445,3389 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-21 10:09 UTC
Nmap scan report for 192.168.20.10
Host is up (0.000081s latency).
PORT     STATE    SERVICE
22/tcp   filtered ssh
445/tcp  filtered microsoft-ds
3389/tcp open     ms-wbt-server

Nmap done: 1 IP address (1 host up) scanned in 1.20 seconds
```

Faites comme si vous ne connaissiez pas le nom de cette règle, car dans la vraie vie, vous ne le connaîtrez pas. En partant du **port**, retrouvez-la, dites ce qui cloche, et réglez le problème.

**2. Le balayage qui n'en est pas un.** Dans `pfirewall.log`, vous remarquez une autre adresse que celle du pirate, et elle insiste. Est-ce un second pirate ? Résumez le journal pour les adresses du cabinet, et donnez votre diagnostic. (Ces lignes, c'est la première commande de la correction qui les fabrique, tapée sur le bon poste. Lancez-la, puis revenez lire le journal comme si vous n'aviez rien vu.)

### Correction

**1. La règle de trop.** Nous connaissons le chemin inverse, du port vers la règle :

```powershell
PS C:\Users\Administrator> Get-NetFirewallPortFilter | Where-Object LocalPort -eq 3389 | Get-NetFirewallRule | Format-Table Name,Enabled,Action
Name                          Enabled Action
----                          ------- ------
RemoteDesktop-UserMode-In-TCP    True Allow
RemoteDesktop-UserMode-In-UDP   False Allow
Depannage                        True Allow
PS C:\Users\Administrator> Get-NetFirewallRule -Name Depannage | Get-NetFirewallAddressFilter | Format-List RemoteAddress
RemoteAddress : Any
PS C:\Users\Administrator> Remove-NetFirewallRule -Name Depannage
```

Deux autorisations pour le même port. La nôtre est réservée au cabinet, l'autre a `RemoteAddress : Any` : tout Internet. Et il suffit d'**une** règle qui dit oui. Notre belle règle étroite ne protégeait plus rien, tout en ayant l'air parfaite.

L'erreur classique est de lire la bonne règle, de la trouver correcte, et de chercher la panne ailleurs. On ne vérifie pas une règle, on vérifie **toutes** celles qui parlent du port. La règle de dépannage est partie, et le pirate retrouve son mur :

```console
user@pc-pirate:~$ nmap -Pn -p 22,445,3389 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-21 10:09 UTC
Nmap scan report for 192.168.20.10
Host is up.
PORT     STATE    SERVICE
22/tcp   filtered ssh
445/tcp  filtered microsoft-ds
3389/tcp filtered ms-wbt-server

Nmap done: 1 IP address (1 host up) scanned in 3.00 seconds
```

**2. Le balayage qui n'en est pas un.** Il venait de là :

```powershell
PS C:\Users\User> 1..3 | ForEach-Object { Test-NetConnection 192.168.20.10 -Port 5986 -WarningAction SilentlyContinue } | Format-Table RemotePort,TcpTestSucceeded
RemotePort TcpTestSucceeded
---------- ----------------
      5986            False
      5986            False
      5986            False
```

Et le résumé du journal :

```powershell
PS C:\Users\Administrator> Select-String -Path C:\Windows\System32\LogFiles\Firewall\pfirewall.log -Pattern "DROP" | ForEach-Object { $champs = -split $_.Line; [pscustomobject]@{ Source = $champs[4]; Port = $champs[7] } } | Where-Object Source -like "192.168.*" | Group-Object Source,Port -NoElement
Count Name
----- ----
    3 192.168.10.20, 5986
```

`PC-COMPTA`, trois fois le **même** port, le 5986. Un pirate essaie des portes au hasard ; celui-ci revient toujours devant la même. C'est un utilisateur, ou un programme, qui croit avoir le droit d'administrer le serveur à distance. On ne bloque pas le poste : on va voir Marie, et on lui demande gentiment qui a travaillé sur son ordinateur ce matin.

Et surtout, on n'ouvre pas le port pour faire cesser le bruit. Le 5986 est réservé à `PC-ADMIN`, et il l'est pour une bonne raison.

::: summary
- **Tout interdire, puis autoriser le nécessaire** : `Set-NetFirewallProfile -DefaultInboundAction Block`, sur les **trois** profils.
- L'ordre de décision : une règle qui bloque, puis une règle qui autorise, puis l'action par défaut. Les réponses aux conversations commencées par le serveur passent toujours.
- On écrit les autorisations **avant** de fermer, et on garde un accès à la console.
- Une autorisation large annule une autorisation étroite. Créer un partage active le groupe **File and Printer Sharing** pour tout le monde : désactivez-le et écrivez votre propre règle.
- `Get-NetFirewallPortFilter` et `Get-NetFirewallAddressFilter` donnent le port et la portée d'une règle ; le chemin inverse, du port vers la règle, retrouve qui ouvre une porte.
- On retire les règles temporaires dès qu'elles ne servent plus.
- `-LogBlocked True` note les paquets jetés dans `pfirewall.log` ; groupés par source et par port, ils révèlent un balayage.
- On garde un **état de référence** des ports et des règles.
:::

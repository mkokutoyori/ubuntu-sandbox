## TP : la porte dérobée

Voici le TP qui ferme la troisième partie. Vous savez dresser la liste des ports, retrouver un programme, lire une règle de pare-feu et suivre une trace dans un journal. Il est temps de le faire sans que je vous tienne la main. Même règle qu'aux chapitres 4 et 10 : l'énoncé, les indices, puis la correction. Essayez d'abord seul !

### Le cahier des charges

Jeudi après-midi. Un prestataire est passé au cabinet « mettre à jour les pilotes ». Le patron, pressé, lui a ouvert la session `Administrator` du serveur et l'a laissé travailler seul. Il est reparti au bout d'une demi-heure, très aimable.

Pour le TP, c'est vous qui jouez aussi le prestataire. Tapez ces deux commandes sur `SRV-ARPEGE`, puis oubliez que vous les avez vues :

```powershell
PS C:\Users\Administrator> netsh interface portproxy add v4tov4 listenport=8445 listenaddress=0.0.0.0 connectport=445 connectaddress=127.0.0.1
PS C:\Users\Administrator> New-NetFirewallRule -Name MajPilotes -DisplayName "Mise a jour des pilotes" -Direction Inbound -Protocol TCP -LocalPort 8445 -Action Allow | Format-List DisplayName,Enabled
DisplayName : Mise a jour des pilotes
Enabled     : True
```

Votre mission :

1. **Trouver ce qui a changé.** Comparez le serveur à l'état de référence du chapitre 16 : ports ouverts et règles de pare-feu.
2. **Comprendre.** Quel programme tient le nouveau port ? Où mène-t-il ?
3. **Mesurer.** Depuis `PC-PIRATE`, prouvez ce que cette porte permet. Que dit le journal de sécurité du visiteur ?
4. **Enquêter.** Qui a ouvert cette porte, et quand ?
5. **Refermer**, et prouver que le serveur est revenu à son état de référence.
6. **Un service pour la sauvegarde.** `SRV-SAUVEGARDE` voudrait vérifier par un ping que le serveur est en vie. Accordez-le-lui, et à lui seul en plus des bureaux.
7. **La contre-visite.** Depuis chaque machine du cabinet et depuis celle du pirate, vérifiez qui peut entrer par où.

### Indices

- `Compare-Object` compare deux listes ; `=>` marque ce qui n'est que dans la seconde ;
- les deux commandes qui ont fabriqué l'état de référence peuvent resservir telles quelles ;
- `tasklist /svc /fi "PID eq …"` ouvre un `svchost` ;
- `netsh interface portproxy show all` liste les **relais** de port ;
- `smbclient` accepte un port avec `-p` ;
- l'événement **4624** est une ouverture de session réussie ;
- le pare-feu a son propre journal : `Microsoft-Windows-Windows Firewall With Advanced Security/Firewall`. L'événement **2004** y signale une règle ajoutée ;
- `Set-NetFirewallRule -RemoteAddress` **remplace** la liste des adresses, il ne la complète pas.

### Correction

#### 1. Ce qui a changé

On refait la liste des ports, et on la compare à la photographie :

```powershell
PS C:\Users\Administrator> Compare-Object (Get-Content C:\Administration\ports.txt) (Get-NetTCPConnection -State Listen | Select-Object -ExpandProperty LocalPort | Sort-Object -Unique)
InputObject SideIndicator
----------- -------------
       8445 =>
```

Un port de plus : le **8445**. Une seule commande, une seule ligne de réponse. Imaginez la même recherche sans état de référence : il faudrait regarder chaque port en se demandant s'il était déjà là. Aux règles, maintenant :

```powershell
PS C:\Users\Administrator> Compare-Object (Get-Content C:\Administration\regles.txt) (Get-NetFirewallRule -Direction Inbound -Enabled True | Select-Object -ExpandProperty Name | Sort-Object)
InputObject SideIndicator
----------- -------------
MajPilotes  =>
PS C:\Users\Administrator> Get-NetFirewallRule -Name MajPilotes | Format-List Name,DisplayName,Enabled,Action
Name        : MajPilotes
DisplayName : Mise a jour des pilotes
Enabled     : True
Action      : Allow
PS C:\Users\Administrator> Get-NetFirewallRule -Name MajPilotes | Get-NetFirewallAddressFilter | Format-List RemoteAddress
RemoteAddress : Any
```

Une règle `MajPilotes`, « Mise a jour des pilotes », ouverte à **toutes** les adresses. Le nom est rassurant, et c'est voulu : un intrus donne à ses affaires le nom de quelque chose d'ennuyeux. Mais depuis quand des pilotes attendent-ils des visites ?

#### 2. Où mène cette porte ?

```powershell
PS C:\Users\Administrator> $ecoute = Get-NetTCPConnection -State Listen -LocalPort 8445
PS C:\Users\Administrator> tasklist /svc /fi "PID eq $($ecoute.OwningProcess)"
Image Name                     PID Services
========================= ======== ============================================
svchost.exe                    964 LSM, Schedule, Themes, Winmgmt, LanmanServer, iphlpsvc
```

Pas de programme inconnu, pas de fichier suspect à montrer à un antivirus : c'est un `svchost` de Windows, et parmi ses services se trouve `iphlpsvc`, l'assistant IP. L'une de ses fonctions est de **relayer** un port vers un autre. Demandons-lui ses relais :

```powershell
PS C:\Users\Administrator> netsh interface portproxy show all
Listen on ipv4:             Connect to ipv4:

Address         Port        Address         Port
--------------- ----------  --------------- ----------
0.0.0.0         8445        127.0.0.1       445
PS C:\Users\Administrator> Get-ItemProperty HKLM:\SYSTEM\CurrentControlSet\Services\PortProxy\v4tov4\tcp | Format-List 0.0.0.0*
0.0.0.0/8445 : 127.0.0.1/445
```

Tout ce qui arrive sur le port 8445 est renvoyé vers `127.0.0.1`, port 445 : le partage de fichiers, par l'entrée de service. Le réglage est inscrit dans le registre, il survivra donc au redémarrage.

::: info
Se servir des outils déjà présents plutôt que d'apporter les siens est une technique si répandue qu'elle a un nom : *living off the land*, « vivre sur le terrain ». C'est pourquoi l'antivirus ne suffit pas, et pourquoi un état de référence vaut de l'or.
:::

#### 3. Ce que voit le pirate

Sans option, `nmap` n'essaie que les mille ports les plus courants, et le 8445 n'en fait pas partie. Un pirate patient élargit :

```console
user@pc-pirate:~$ nmap -Pn -p 1-10000 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-21 11:46 UTC
Nmap scan report for 192.168.20.10
Host is up (0.000081s latency).
Not shown: 9999 filtered tcp ports (no-response)
PORT     STATE SERVICE
8445/tcp open  unknown

Nmap done: 1 IP address (1 host up) scanned in 0.05 seconds
```

Le 445 est toujours fermé pour lui, comme au chapitre 16. Mais il y a le 8445. Admettons que Sophie se soit fait voler son mot de passe :

```console
user@pc-pirate:~$ smbclient -p 8445 //192.168.20.10/Compta -U 'sophie%Un-bureau-pres-de-la-fenetre!' -c 'get clients.csv /tmp/butin.csv'
getting file \clients.csv of size 94 as /tmp/butin.csv (940000.0 KiloBytes/sec) (average inf KiloBytes/sec)
user@pc-pirate:~$ head -n 2 /tmp/butin.csv
id;client;solde
1;Boulangerie Dupain;1250.40
```

Le fichier des clients est parti sur Internet. Notre règle `Arpege-SMB`, limitée au cabinet, n'a servi à rien : le relais l'a contournée. Et que dit le journal de sécurité ?

```powershell
PS C:\Users\Administrator> (Get-WinEvent -FilterHashtable @{LogName='Security';Id=4624} -MaxEvents 1).Message -split "`n" | Select-String 'Account Name|Logon Type|Source Network Address'
	Account Name:		SRV-ARPEGE$
	Logon Type:		3
	Account Name:		sophie
	Network Account Name:	-
	Source Network Address:	127.0.0.1
```

`Source Network Address: 127.0.0.1`. Pour Windows, Sophie s'est connectée **depuis le serveur lui-même**, puisque c'est le relais qui a appelé le 445. L'adresse du pirate n'apparaît nulle part dans cet événement. Voilà un détail à retenir : une ouverture de session **réseau** (type 3) d'un simple utilisateur, venue de `127.0.0.1`, mérite toujours une explication.

#### 4. Qui, et quand ?

Le pare-feu tient un journal de ses propres réglages :

```powershell
PS C:\Users\Administrator> Get-WinEvent -FilterHashtable @{LogName="Microsoft-Windows-Windows Firewall With Advanced Security/Firewall";Id=2004} | Where-Object Message -like "*MajPilotes*" | Format-List TimeCreated,Id,Message
TimeCreated : 12/21/2026 11:44:33 AM
Id          : 2004
Message     : A rule has been added to the Windows Defender Firewall exception list.

Added Rule:
	Rule ID:	MajPilotes
	Rule Name:	Mise a jour des pilotes
	Origin:	Local
	Active:	Yes
	Direction:	Inbound
	Profiles:	Private,Domain, Public
	Action:	Allow
	Application Path:
	Service Name:
	Protocol:	TCP
	Security Options:	None
	Edge Traversal:	None
	Modifying User:	S-1-5-21-3623811015-3361044348-30300820-500
	Modifying Application:	C:\Windows\System32\wbem\WmiPrvSE.exe
```

Tout y est : l'heure, le nom de la règle, et surtout `Modifying User`, le SID de celui qui l'a créée. Il se termine par **500** : c'est le compte `Administrator` (chapitre 5). L'heure est celle de la visite du prestataire. Le journal ne dit pas **qui était au clavier**, et c'est bien la raison pour laquelle on ne prête jamais un compte partagé : avec un compte à son nom, limité dans le temps, la question ne se poserait pas.

#### 5. Refermer

Il y a deux choses à retirer, le relais **et** la règle. Oublier la seconde laisserait un trou prêt à resservir :

```powershell
PS C:\Users\Administrator> netsh interface portproxy delete v4tov4 listenport=8445 listenaddress=0.0.0.0
PS C:\Users\Administrator> Remove-NetFirewallRule -Name MajPilotes
PS C:\Users\Administrator> Compare-Object (Get-Content C:\Administration\ports.txt) (Get-NetTCPConnection -State Listen | Select-Object -ExpandProperty LocalPort | Sort-Object -Unique)
PS C:\Users\Administrator> Compare-Object (Get-Content C:\Administration\regles.txt) (Get-NetFirewallRule -Direction Inbound -Enabled True | Select-Object -ExpandProperty Name | Sort-Object)
PS C:\Users\Administrator> (Get-NetTCPConnection -State Listen | Select-Object -ExpandProperty LocalPort | Sort-Object -Unique) -join ' '
22 135 445 3389 5986
```

Les deux `Compare-Object` ne répondent rien : aucune différence. Le serveur est revenu à son état de référence, et ce n'est pas une impression, c'est une preuve.

::: warning
Dans la vraie vie, on ne s'arrête pas là. Celui qui a posé une porte dérobée a pu en poser d'autres : un compte, une tâche planifiée, un service. Le mot de passe de Sophie est connu, celui de l'administrateur aussi : on les change tous les deux. Et l'on conserve les journaux **avant** de nettoyer, car ils sont la seule preuve.
:::

#### 6. Le ping de la sauvegarde

```powershell
PS C:\Users\Administrator> Set-NetFirewallRule -Name FPS-ICMP4-ERQ-In -RemoteAddress 192.168.10.0/24,192.168.20.20
PS C:\Users\Administrator> Get-NetFirewallRule -Name FPS-ICMP4-ERQ-In | Get-NetFirewallAddressFilter | Format-List RemoteAddress
RemoteAddress : {192.168.10.0/24, 192.168.20.20}
```

Il fallait bien redonner les **deux** adresses : `-RemoteAddress` remplace la liste. En n'écrivant que `192.168.20.20`, on aurait rendu le serveur muet pour les bureaux.

#### 7. La contre-visite

Le serveur de sauvegarde :

```console
root@srv-sauvegarde:~# ping -c 1 192.168.20.10
PING 192.168.20.10 (192.168.20.10) 56(84) bytes of data.
64 bytes from 192.168.20.10: icmp_seq=1 ttl=128 time=0.035 ms

--- 192.168.20.10 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.035/0.035/0.035/0.000 ms
root@srv-sauvegarde:~# nmap -Pn -p 22,135,445,3389,5986 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-21 11:46 UTC
Nmap scan report for 192.168.20.10
Host is up (0.000024s latency).
PORT     STATE    SERVICE
22/tcp   filtered ssh
135/tcp  filtered msrpc
445/tcp  open     microsoft-ds
3389/tcp filtered ms-wbt-server
5986/tcp filtered wsmans
MAC Address: 02:00:00:00:00:40 (Unknown)

Nmap done: 1 IP address (1 host up) scanned in 0.05 seconds
```

Le ping et les fichiers, rien d'autre. Le poste d'administration :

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

Le poste de la comptabilité, à qui WinRM reste fermé :

```powershell
PS C:\Users\User> 22,135,445,3389,5986 | ForEach-Object { Test-NetConnection 192.168.20.10 -Port $_ -WarningAction SilentlyContinue } | Format-Table RemotePort,TcpTestSucceeded
RemotePort TcpTestSucceeded
---------- ----------------
        22             True
       135            False
       445             True
      3389             True
      5986            False
```

Et le pirate, qui balaie de nouveau dix mille ports :

```console
user@pc-pirate:~$ ping -c 1 -W 1 192.168.20.10
PING 192.168.20.10 (192.168.20.10) 56(84) bytes of data.

--- 192.168.20.10 ping statistics ---
1 packets transmitted, 0 received, 100% packet loss, time 0ms
user@pc-pirate:~$ nmap -Pn -p 1-10000 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-21 11:48 UTC
Nmap scan report for 192.168.20.10
Host is up.
All 10000 scanned ports on 192.168.20.10 are in ignored states.
Not shown: 10000 filtered tcp ports (no-response)

Nmap done: 1 IP address (1 host up) scanned in 0.05 seconds
```

Résumons dans un tableau, qui vaut toutes les explications du monde le jour où l'on vous demande « qui peut entrer sur ce serveur ? » :

| Depuis | ping | SSH 22 | SMB 445 | RDP 3389 | WinRM 5986 |
|--------|------|--------|---------|----------|------------|
| `PC-ADMIN` | oui | oui | oui | oui | oui |
| `PC-COMPTA` | oui | oui | oui | oui | non |
| `SRV-SAUVEGARDE` | oui | non | oui | non | non |
| Internet | non | non | non | non | non |

Et reprenons notre liste des défauts :

| N° | Défaut | Gravité | État |
|----|--------|---------|------|
| 1 | Un compte oublié (`stagiaire`) est encore actif | élevée | **fermé** (chapitre 5) |
| 2 | Trop de comptes administrateurs | critique | **fermé** (chapitres 5 et 9) |
| 3 | Aucune exigence sur les mots de passe, aucun verrouillage | critique | **fermé** (chapitre 6) |
| 4 | Le partage `Compta` est ouvert à tous en contrôle total | critique | **fermé** (chapitres 7 et 8) |
| 5 | Cinq ports ouverts à tout le réseau | élevée | **fermé** (chapitres 15 et 16) |
| 6 | Pare-feu qui laisse tout entrer par défaut | critique | **fermé** (chapitre 16) |
| 7 | Échanges SMB non signés | moyenne | **fermé** (chapitre 8) |
| 8 | Bureau à distance ouvert à tous | élevée | **fermé** (chapitres 11 et 12) |
| 9 | Audit incomplet | moyenne | ouvert : chapitre 24 |
| 10 | Journaux ni surveillés ni exportés | moyenne | ouvert : chapitre 25 |

Huit défauts sur dix sont fermés, dont **tous** les critiques. Nous tenons les comptes, les fichiers et les portes. Mais un serveur bien fermé le jour de Noël peut être troué à Pâques, sans que personne y ait touché : il suffit qu'on découvre une faille dans un programme que nous avons gardé. La prochaine partie parle de ce qui s'use avec le temps, à commencer par les mises à jour.

::: summary
- Un **état de référence** et `Compare-Object` trouvent en une ligne ce qui a changé sur un serveur.
- `netsh interface portproxy` relaie un port vers un autre avec un service de Windows : pas de programme étranger, et une règle étroite contournée. `show all` liste les relais.
- Une connexion relayée est journalisée avec l'adresse **`127.0.0.1`** : une session réseau d'un utilisateur venue du serveur lui-même est suspecte.
- L'événement **2004** du journal du pare-feu dit quelle règle a été ajoutée, quand, et sous quel compte.
- On retire le relais **et** la règle, puis on compare de nouveau à l'état de référence.
- On ne prête jamais `Administrator` : un prestataire reçoit un compte à son nom, pour la durée de son intervention.
- Un tableau « depuis où, vers quel port » est la meilleure documentation d'un pare-feu.
:::

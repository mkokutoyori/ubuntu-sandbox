## Verrouiller le Bureau à distance

Au chapitre précédent, le technicien et Marie ont appris à travailler sur le serveur à distance. Le problème, c'est que nous n'avons rien fait pour empêcher les autres d'essayer. Dans ce chapitre, nous allons nous asseoir un moment à la place du pirate, regarder ce qu'il voit et ce qu'il peut tenter, puis lui fermer la porte.

Nous poserons trois verrous : la vérification de l'identité **avant** l'ouverture de l'écran (NLA), le pare-feu et la fermeture automatique des sessions oubliées. Nous mettrons aussi à l'épreuve le verrouillage des comptes du chapitre 6, et nous démasquerons un faux verrou que l'on rencontre pourtant partout.

### Ce que voit le pirate

Nous sommes sur `PC-PIRATE`, de l'autre côté du routeur. Au chapitre 1, `nmap` nous avait dit quels ports étaient ouverts. Avec l'option `-sV` (*service version*), il va plus loin : il envoie à chaque port quelques octets choisis et reconnaît le programme à sa réponse.

```console
user@pc-pirate:~$ nmap -sV -p 3389 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-21 08:26 UTC
Note: Host seems down. If it is really up, but blocking our ping probes, try -Pn
Nmap done: 1 IP address (0 hosts up) scanned in 3.00 seconds
user@pc-pirate:~$ nmap -Pn -sV -p 3389 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-21 08:26 UTC
Nmap scan report for 192.168.20.10
Host is up (0.000081s latency).
PORT     STATE SERVICE       VERSION
3389/tcp open  ms-wbt-server Microsoft Terminal Services
Service Info: OS: Windows; CPE: cpe:/o:microsoft:windows

Service detection performed. Please report any incorrect results at https://nmap.org/submit/ .
Nmap done: 1 IP address (1 host up) scanned in 6.00 seconds
```

La première réponse est amusante : « l'hôte semble éteint ». Avant de frapper aux portes, `nmap` vérifie qu'il y a quelqu'un, en essayant les ports 80 et 443. Ici, personne ne lui répond, pas même pour dire non.

::: info
Une machine ordinaire répond « c'est fermé » quand on frappe à un port que rien n'écoute. Le pare-feu Windows, lui, garde le silence : c'est son **mode furtif** (*stealth mode*), actif d'origine. Il ne dit rien de plus que nécessaire. `nmap` ne peut donc pas distinguer un port sans programme d'un port bloqué, et il les range tous les deux sous le mot `filtered`.
:::

Le silence ne cache pourtant que ce qui est fermé. L'option `-Pn` dit à `nmap` : « ne vérifie pas qu'il y a quelqu'un, frappe quand même ». Et le port 3389, lui, est ouvert : il répond.

Le pirate sait maintenant qu'un Bureau à distance l'attend, sur une machine Windows. Il n'a pas eu besoin de mot de passe pour l'apprendre.

### Le faux verrou : changer de port

::: question
Et si on déplaçait le Bureau à distance sur un autre port ? Le pirate cherche sur 3389, il ne trouverait rien !
:::

C'est un conseil très répandu. Essayons-le. Le port se règle dans la valeur `PortNumber` que nous avons vue au chapitre précédent ; il faut aussi l'ouvrir dans la règle de pare-feu, puis relancer le service pour qu'il en tienne compte :

```powershell
PS C:\Users\Administrator> Set-ItemProperty "HKLM:\SYSTEM\CurrentControlSet\Control\Terminal Server\WinStations\RDP-Tcp" -Name PortNumber -Value 13389
PS C:\Users\Administrator> Get-NetFirewallRule -Name RemoteDesktop-UserMode-In-TCP | Get-NetFirewallPortFilter | Set-NetFirewallPortFilter -LocalPort 13389
PS C:\Users\Administrator> Restart-Service TermService -Force
PS C:\Users\Administrator> netstat -an | Select-String "3389.*LISTENING"
  TCP    0.0.0.0:13389          0.0.0.0:0              LISTENING
  TCP    [::]:13389             [::]:0                 LISTENING
```

`Get-NetFirewallPortFilter` lit la partie « ports » d'une règle, et `Set-NetFirewallPortFilter` la modifie. Le serveur écoute désormais sur le port 13389, et plus rien ne répond sur 3389. Retournons chez le pirate, qui balaie un peu plus large :

```console
user@pc-pirate:~$ nmap -Pn -sV -p 3389,13000-14000 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-21 08:26 UTC
Nmap scan report for 192.168.20.10
Host is up (0.000081s latency).
Not shown: 1001 filtered tcp ports (no-response)
PORT      STATE SERVICE       VERSION
13389/tcp open  ms-wbt-server Microsoft Terminal Services
Service Info: OS: Windows; CPE: cpe:/o:microsoft:windows

Service detection performed. Please report any incorrect results at https://nmap.org/submit/ .
Nmap done: 1 IP address (1 host up) scanned in 92.00 seconds
```

Trouvé, et reconnu : `nmap` identifie le service à sa **réponse**, pas à son numéro de port. Les 1001 autres ports se sont tus, et cela n'a rien changé : il suffit qu'un seul parle. Balayer les 65 535 ports d'une machine demande de la patience, pas du talent. Changer de port vous débarrasse des robots les plus paresseux, donc d'un peu de bruit dans les journaux, mais ce n'est **pas une protection**. Et cela a un prix : tous vos utilisateurs doivent maintenant taper `mstsc /v:192.168.20.10:13389`.

Remettons le port d'origine :

```powershell
PS C:\Users\Administrator> Set-ItemProperty "HKLM:\SYSTEM\CurrentControlSet\Control\Terminal Server\WinStations\RDP-Tcp" -Name PortNumber -Value 3389
PS C:\Users\Administrator> Get-NetFirewallRule -Name RemoteDesktop-UserMode-In-TCP | Get-NetFirewallPortFilter | Set-NetFirewallPortFilter -LocalPort 3389
PS C:\Users\Administrator> Restart-Service TermService -Force
PS C:\Users\Administrator> netstat -an | Select-String "3389.*LISTENING"
  TCP    0.0.0.0:3389           0.0.0.0:0              LISTENING
  TCP    [::]:3389              [::]:0                 LISTENING
```

::: warning
`Restart-Service TermService` coupe toutes les sessions du Bureau à distance. Si vous êtes vous-même connecté par ce moyen, vous sciez la branche sur laquelle vous êtes assis. Une erreur dans le port ou dans le pare-feu, et vous ne pourrez plus revenir. Ce réglage se fait depuis la console, ou avec un second accès ouvert.
:::

### Premier verrou : l'authentification au niveau du réseau

Aux débuts de RDP, le serveur ouvrait d'abord l'écran de connexion, puis demandait le mot de passe. N'importe qui, sans aucun compte, faisait donc travailler le serveur et disposait de tout un écran à attaquer. En 2019, la faille **BlueKeep** permettait ainsi de prendre le contrôle d'anciennes versions de Windows sans connaître un seul mot de passe.

La réponse s'appelle **NLA** (*Network Level Authentication*, « authentification au niveau du réseau »). Avec elle, le client doit prouver son identité **avant** que le serveur ne crée la moindre session. Pas d'identité valable, pas d'écran. Vérifions notre serveur :

```powershell
PS C:\Users\Administrator> Get-ItemProperty "HKLM:\SYSTEM\CurrentControlSet\Control\Terminal Server\WinStations\RDP-Tcp" | Format-List UserAuthentication,SecurityLayer
UserAuthentication : 1
SecurityLayer      : 1
```

`UserAuthentication` vaut **1** : NLA est exigée. C'est la valeur par défaut depuis Windows Server 2012, et il ne faut pas y toucher. `SecurityLayer` vaut 1 : le client et le serveur négocient la meilleure protection disponible, et NLA impose de toute façon le chiffrement TLS.

::: info
Vous croiserez sur Internet le conseil de désactiver NLA quand un vieux client refuse de se connecter. C'est retirer le verrou parce que la clé est usée. Mettez le client à jour.
:::

Que se passe-t-il pour un client qui refuse NLA ? Sous Linux, le client du Bureau à distance s'appelle `xfreerdp`. Il prend le serveur dans `/v:`, l'utilisateur dans `/u:` et le mot de passe dans `/p:` ; `/cert:ignore` lui dit de ne pas vérifier le certificat du serveur, et `/sec:tls` de se passer de NLA :

```console
user@pc-pirate:~$ xfreerdp /v:192.168.20.10 /u:adm-tech /p:Arpege2020 /cert:ignore /sec:tls
[08:26:42:008] [62:63] [WARN][com.freerdp.core.nego] - Error: HYBRID_REQUIRED_BY_SERVER
[08:26:42:008] [62:63] [ERROR][com.freerdp.core.nego] - Protocol Security Negotiation Failure
[08:26:42:008] [62:63] [ERROR][com.freerdp.core] - rdp_client_connect:freerdp_set_last_error_ex ERRCONNECT_SECURITY_NEGO_CONNECT_FAILED [0x0002000C]
[08:26:42:008] [62:63] [ERROR][com.freerdp.core.connection] - Error: protocol security negotiation or connection failure
```

`HYBRID_REQUIRED_BY_SERVER` : le serveur exige NLA (son nom technique est « sécurité hybride »), et raccroche. Aucun mot de passe n'a été échangé, aucune session n'a été créée.

### Deviner le mot de passe

Le pirate accepte donc NLA. Il connaît un nom de compte, `adm-tech`, et essaie le vieux mot de passe commun du cabinet. L'option `+auth-only` demande à `xfreerdp` de vérifier l'identité sans ouvrir l'écran, ce qui est exactement ce qu'il lui faut :

```console
user@pc-pirate:~$ xfreerdp /v:192.168.20.10 /u:adm-tech /p:Arpege2020 /cert:ignore +auth-only
[08:26:42:008] [62:63] [INFO][com.freerdp.client.x11] - Authentication only. Don't connect to X.
[08:26:42:009] [62:63] [WARN][com.freerdp.core.nla] - SPNEGO received NTSTATUS: STATUS_LOGON_FAILURE [0xC000006D] from server
[08:26:42:009] [62:63] [ERROR][com.freerdp.core] - nla_recv_pdu:freerdp_set_last_error_ex ERRCONNECT_LOGON_FAILURE [0x00020014]
[08:26:42:009] [62:63] [ERROR][com.freerdp.core.rdp] - rdp_recv_callback: CONNECTION_STATE_NLA - nla_recv_pdu() fail
[08:26:42:009] [62:63] [ERROR][com.freerdp.core.transport] - transport_check_fds: transport->ReceiveCallback() - -1
[08:26:42:009] [62:63] [ERROR][com.freerdp.core] - Authentication only, exit status 1
```

Refusé : `STATUS_LOGON_FAILURE`. Le chapitre 6 a servi à quelque chose. Et comme toujours, le serveur a noté :

```powershell
PS C:\Users\Administrator> (Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625} -MaxEvents 1).Message -split "`n" | Select-String 'Account Name|Logon Type|Failure Reason|Workstation Name|Source Network Address|Authentication Package'
	Account Name:		-
Logon Type:			3
	Account Name:		adm-tech
	Failure Reason:		Unknown user name or bad password.
	Workstation Name:	pc-pirate
	Source Network Address:	203.0.113.66
	Authentication Package:	NTLM
```

Comparez avec le 4625 de Marie, au chapitre précédent. Le type d'ouverture est **3** (réseau) et non 10 (Bureau à distance) : c'est l'effet de NLA. L'identité est vérifiée d'abord par le réseau, et la tentative est morte avant qu'il ne soit question d'un bureau.

::: warning
C'est un piège classique : si vous cherchez les attaques contre le Bureau à distance en ne regardant que les 4625 de type 10, vous ne verrez **aucune** des tentatives arrêtées par NLA. Il faut chercher aussi le type 3, et lire l'adresse source.
:::

`Workstation Name` est le nom que le client **déclare** : il peut mentir. `Source Network Address`, elle, est l'adresse de la connexion ; c'est à elle qu'il faut se fier.

Un pirate ne tape pas les mots de passe un par un. Il écrit une boucle qui les prend dans une liste ; `grep` et `head` ne gardent que le verdict de chaque essai. Supposons même que le **vrai** mot de passe soit dans sa liste, à la fin :

```console
user@pc-pirate:~$ for mdp in 123456 azerty soleil password Arpege2024 Cle-du-placard-a-balais-42; do xfreerdp /v:192.168.20.10 /u:adm-tech /p:$mdp /cert:ignore +auth-only 2>&1 | grep -o 'ERRCONNECT[A-Z_]*' | head -1; done
ERRCONNECT_LOGON_FAILURE
ERRCONNECT_LOGON_FAILURE
ERRCONNECT_LOGON_FAILURE
ERRCONNECT_LOGON_FAILURE
ERRCONNECT_ACCOUNT_LOCKED_OUT
ERRCONNECT_ACCOUNT_LOCKED_OUT
```

Quatre échecs, puis `ERRCONNECT_ACCOUNT_LOCKED_OUT` : le compte est verrouillé. Même la dernière ligne, qui était pourtant la bonne, est refusée. C'est la stratégie du chapitre 6 qui a joué, cinq échecs en comptant celui de tout à l'heure :

```powershell
PS C:\Users\Administrator> net user adm-tech | Select-String "Account active"
Account active               Locked
PS C:\Users\Administrator> (Get-WinEvent -FilterHashtable @{LogName='Security';Id=4740} -MaxEvents 1).Message -split "`n" | Select-String 'Account Name|Caller'
	Account Name:		SRV-ARPEGE$
	Account Name:		adm-tech
	Caller Computer Name:	pc-pirate
```

### Le revers du verrouillage

Pendant ce temps, le technicien arrive au bureau :

```powershell
PS C:\Users\User> mstsc /v:192.168.20.10
Windows Security
Enter your credentials
User name: adm-tech
Password:
Remote Desktop Connection
As a security precaution, the user account has been locked because there were too many logon attempts or password change attempts. Wait a while before trying again, or contact your system administrator or technical support.
```

Il n'a rien fait, et il ne peut plus travailler. Le pirate n'est pas entré, mais il a obtenu autre chose : il peut empêcher le technicien d'administrer le serveur, en recommençant tous les quarts d'heure. C'est un **déni de service**.

Débloquons le compte depuis la console :

```powershell
PS C:\Users\Administrator> net user adm-tech /active:yes
The command completed successfully.
PS C:\Users\Administrator> net user adm-tech | Select-String "Account active"
Account active               Yes
```

Le verrouillage est utile, mais il ne règle pas le vrai problème : quelqu'un, sur Internet, a pu frapper à cette porte. Pourquoi peut-il seulement l'atteindre ?

### Deuxième verrou : le pare-feu

Regardons la règle de pare-feu du Bureau à distance, et surtout **pour qui** elle est ouverte. `Get-NetFirewallAddressFilter` lit la partie « adresses » d'une règle :

```powershell
PS C:\Users\Administrator> Get-NetFirewallRule -DisplayGroup "Remote Desktop" | Format-Table Name,Enabled,Action
Name                          Enabled Action
----                          ------- ------
RemoteDesktop-UserMode-In-TCP    True Allow
RemoteDesktop-UserMode-In-UDP   False Allow
PS C:\Users\Administrator> Get-NetFirewallRule -Name RemoteDesktop-UserMode-In-TCP | Get-NetFirewallAddressFilter
LocalAddress  : Any
RemoteAddress : Any
```

`RemoteAddress : Any` : le monde entier. Or, au cabinet, seuls les postes du réseau `192.168.10.0/24` ont besoin du Bureau à distance. C'est ce qu'on appelle la **portée** (*scope*) d'une règle. Réduisons-la :

```powershell
PS C:\Users\Administrator> Get-NetFirewallRule -Name RemoteDesktop-UserMode-In-TCP | Get-NetFirewallAddressFilter | Set-NetFirewallAddressFilter -RemoteAddress 192.168.10.0/24
PS C:\Users\Administrator> Get-NetFirewallRule -Name RemoteDesktop-UserMode-In-TCP | Get-NetFirewallAddressFilter
LocalAddress  : Any
RemoteAddress : 192.168.10.0/24
```

Et vérifions, toujours, du point de vue de l'attaquant :

```console
user@pc-pirate:~$ nmap -Pn -p 3389 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-21 08:26 UTC
Nmap scan report for 192.168.20.10
Host is up (0.000081s latency).
PORT     STATE SERVICE
3389/tcp open  ms-wbt-server

Nmap done: 1 IP address (1 host up) scanned in 0.00 seconds
```

::: question
Toujours ouvert ? Pourtant la règle ne parle plus que de notre réseau !
:::

Rappelez-vous le chapitre 4 : notre pare-feu a pour politique entrante par défaut **`Allow`**. Notre règle dit « j'autorise les postes du cabinet ». Elle ne dit rien des autres, et pour ceux dont aucune règle ne parle, c'est la politique par défaut qui tranche : elle laisse passer. Une règle d'autorisation ne ferme rien ; elle ouvre.

La bonne solution est de passer la politique par défaut à `Block`. C'est un gros changement, qui touche tous les services du serveur ; le chapitre 16 lui est consacré. En attendant, ajoutons une règle qui **bloque** le Bureau à distance pour toutes les adresses situées avant et après notre réseau :

```powershell
PS C:\Users\Administrator> New-NetFirewallRule -Name RDP-Hors-Cabinet -DisplayName "Bureau a distance hors du cabinet" -Direction Inbound -Protocol TCP -LocalPort 3389 -RemoteAddress 0.0.0.0-192.168.9.255,192.168.11.0-255.255.255.255 -Action Block | Format-List Name,Enabled,Action
Name    : RDP-Hors-Cabinet
Enabled : True
Action  : Block
```

Dans le pare-feu Windows, une règle qui bloque l'emporte sur une règle qui autorise, quel que soit leur ordre. Il fallait donc bien laisser `192.168.10.0` à `192.168.10.255` en dehors des deux plages. Le pirate revient :

```console
user@pc-pirate:~$ nmap -Pn -p 3389 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-21 08:26 UTC
Nmap scan report for 192.168.20.10
Host is up.
PORT     STATE    SERVICE
3389/tcp filtered ms-wbt-server

Nmap done: 1 IP address (1 host up) scanned in 2.00 seconds
user@pc-pirate:~$ xfreerdp /v:192.168.20.10 /u:adm-tech /p:peu-importe /cert:ignore +auth-only
[08:26:44:412] [62:63] [INFO][com.freerdp.client.x11] - Authentication only. Don't connect to X.
[08:26:44:412] [62:63] [ERROR][com.freerdp.core] - freerdp_tcp_connect:freerdp_set_last_error_ex ERRCONNECT_CONNECT_FAILED [0x00020006]
[08:26:44:412] [62:63] [ERROR][com.freerdp.core] - failed to connect to 192.168.20.10
[08:26:44:412] [62:63] [ERROR][com.freerdp.core] - Authentication only, exit status 1
```

`filtered` : cette fois, le port 3389 se tait comme les autres. Le pirate n'atteint plus le service, donc il ne peut plus ni deviner un mot de passe, ni verrouiller un compte, ni exploiter une faille de RDP. Et le technicien, lui, entre toujours :

```powershell
PS C:\Users\User> mstsc /v:192.168.20.10
Windows Security
Enter your credentials
User name: adm-tech
Password:
PowerShell 7.6.0
PS C:\Users\adm-tech> hostname
SRV-ARPEGE
PS C:\Users\adm-tech> logoff
PS C:\Users\User> hostname
PC-ADMIN
```

::: info
Et le technicien en déplacement ? Il ne doit **pas** être une raison de rouvrir le port à Internet. La bonne réponse est un **VPN** : il se connecte d'abord au réseau du cabinet par un tunnel chiffré, puis utilise le Bureau à distance comme s'il était sur place.
:::

### Troisième verrou : les sessions oubliées

Il nous reste un problème du chapitre précédent : les sessions que personne ne ferme. Windows peut s'en charger, avec des limites de durée placées dans la clé des **stratégies** du Bureau à distance. Elles s'expriment en **millisecondes** :

```powershell
PS C:\Users\Administrator> New-Item "HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services" -Force | Out-Null
PS C:\Users\Administrator> Set-ItemProperty "HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services" -Name MaxIdleTime -Value 1800000
PS C:\Users\Administrator> Set-ItemProperty "HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services" -Name MaxDisconnectionTime -Value 3600000
PS C:\Users\Administrator> Get-ItemProperty "HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services" | Format-List Max*
MaxIdleTime          : 1800000
MaxDisconnectionTime : 3600000
```

| Valeur | Ce qu'elle limite | Notre réglage |
|--------|-------------------|---------------|
| `MaxIdleTime` | une session active où l'on ne tape plus rien ; elle est **déconnectée** | 30 minutes |
| `MaxDisconnectionTime` | une session déconnectée ; elle est **fermée** | 1 heure |

La session console n'est pas concernée, et la limite ne s'applique qu'aux sessions ouvertes **après** le réglage. Marie se connecte, puis part en réunion sans rien fermer :

```powershell
PS C:\Users\User> mstsc /v:192.168.20.10
Windows Security
Enter your credentials
User name: marie
Password:
PowerShell 7.6.0
PS C:\Users\marie> hostname
SRV-ARPEGE
```

Une demi-heure passe :

```powershell
PS C:\Users\Administrator> quser
 USERNAME              SESSIONNAME        ID  STATE   IDLE TIME  LOGON TIME
>administrator         console             1  Active      none   12/21/2026 8:10 AM
 marie                                     2  Disc          32   12/21/2026 8:26 AM
```

La session de Marie est `Disc` : le serveur l'a déconnectée. Son travail est encore là si elle revient. Elle ne revient pas ; une heure plus tard :

```powershell
PS C:\Users\Administrator> quser
 USERNAME              SESSIONNAME        ID  STATE   IDLE TIME  LOGON TIME
>administrator         console             1  Active      none   12/21/2026 8:10 AM
```

Plus de session, plus de jeton vivant. Quand Marie revient à son poste, son premier `hostname` part dans une fenêtre morte, qui se ferme ; le second répond depuis son propre poste :

```powershell
PS C:\Users\marie> hostname
PS C:\Users\User> hostname
PC-COMPTA
```

::: info
Sur un vrai Windows, un message prévient l'utilisateur deux minutes avant la déconnexion. Le simulateur, qui n'a pas de fenêtre graphique, ne l'affiche pas. Et attention : fermer une session **ferme ses programmes**, donc perd ce qui n'était pas enregistré. Choisissez des durées que vos utilisateurs peuvent accepter, et prévenez-les.
:::

### À vous de jouer

**Qui a le dernier mot ?** Notre règle autorise tout le réseau des bureaux à ouvrir le Bureau à distance. Ajoutons-en une seconde, qui bloque le 3389 pour `PC-COMPTA` seulement. Marie est donc concernée par **deux** règles qui se contredisent. Entre-t-elle ? Et le technicien, sur `PC-ADMIN` ? Écrivez vos deux réponses, puis essayez.

### Correction

**Qui a le dernier mot ?** La règle à ajouter :

```powershell
PS C:\Users\Administrator> New-NetFirewallRule -Name RDP-Sauf-Compta -DisplayName "Pas de Bureau a distance depuis PC-COMPTA" -Direction Inbound -Protocol TCP -LocalPort 3389 -RemoteAddress 192.168.10.20 -Action Block | Format-List Name,Enabled,Action
Name    : RDP-Sauf-Compta
Enabled : True
Action  : Block
```

Marie essaie :

```powershell
PS C:\Users\User> mstsc /v:192.168.20.10
Windows Security
Enter your credentials
User name: marie
Password:
Remote Desktop can't connect to the remote computer for one of these reasons:

1) Remote access to the server is not enabled
2) The remote computer is turned off
3) The remote computer is not available on the network

Make sure the remote computer is turned on and connected to the network, and that remote access is enabled.
```

Refusée. Quand deux règles se contredisent, `Block` l'emporte sur `Allow`, toujours. Peu importe laquelle a été écrite la première, ou laquelle est la plus précise. Le technicien, lui, n'est visé que par l'autorisation :

```powershell
PS C:\Users\User> mstsc /v:192.168.20.10
Windows Security
Enter your credentials
User name: adm-tech
Password:
PowerShell 7.6.0
PS C:\Users\adm-tech> hostname
SRV-ARPEGE
PS C:\Users\adm-tech> logoff
```

Si vous aviez parié sur « la première règle gagne », vous venez sans doute du monde des routeurs, où c'est vrai. Patience : nous les retrouverons au chapitre 23, et il faudra raisonner dans l'autre sens.

Marie a besoin de son Bureau à distance. Retirons donc la règle :

```powershell
PS C:\Users\Administrator> Remove-NetFirewallRule -Name RDP-Sauf-Compta
PS C:\Users\Administrator> Get-NetFirewallRule -DisplayName "*Bureau*distance*" | Format-Table Name,Action
Name             Action
----             ------
RDP-Hors-Cabinet Block
```

`Remove-NetFirewallRule`, et non `Disable` : une règle d'essai désactivée finit toujours par être réactivée, un soir, par quelqu'un qui ne sait pas ce qu'elle faisait là.

::: summary
- `nmap -sV` reconnaît un service à sa réponse : **changer de port** réduit le bruit, pas le risque.
- **NLA** (`UserAuthentication` à **1**) vérifie l'identité **avant** de créer une session ; on ne la désactive pas. Ses échecs sont des **4625 de type 3**, pas de type 10.
- Le **verrouillage** des comptes arrête la force brute, mais permet à un attaquant de bloquer un compte à distance : il faut aussi lui interdire l'accès au port.
- `Get-NetFirewallAddressFilter` et `Set-NetFirewallAddressFilter` lisent et règlent la **portée** d'une règle. Une règle `Allow` restreinte ne protège que si la politique par défaut est `Block` ; sinon, il faut une règle `Block`, qui l'emporte toujours.
- Le Bureau à distance ne s'ouvre **jamais** directement à Internet : on passe par un **VPN**.
- `MaxIdleTime` et `MaxDisconnectionTime`, en millisecondes, déconnectent puis ferment les sessions oubliées.
:::

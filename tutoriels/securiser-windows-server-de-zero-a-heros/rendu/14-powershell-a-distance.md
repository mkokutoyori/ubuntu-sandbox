## PowerShell à distance

Le Bureau à distance ouvre un écran, SSH ouvre une ligne de commande. Dans les deux cas, vous êtes assis devant **une** machine. C'est parfait pour réparer un serveur. Mais imaginez que l'on vous demande : « qui est administrateur sur nos trente machines ? » Trente connexions, trente mots de passe, trente fois la même commande… et une erreur vers la vingtième.

PowerShell sait faire autrement : vous écrivez l'ordre **une fois**, il l'envoie à toutes les machines, et les réponses reviennent chez vous. C'est le *remoting*, et c'est l'outil quotidien des administrateurs Windows. C'est aussi un outil quotidien des pirates, et ce chapitre parlera donc des deux.

### Une porte déjà ouverte

Le service qui reçoit ces ordres s'appelle **WinRM** (*Windows Remote Management*). Contrairement à SSH, nous n'avons rien à installer :

```powershell
PS C:\Users\Administrator> Get-Service WinRM | Format-List Name,DisplayName,Status,StartType
Name        : WinRM
DisplayName : Windows Remote Management (WS-Management)
Status      : Running
StartType   : Automatic
PS C:\Users\Administrator> netstat -an | Select-String ":5985 "
  TCP    0.0.0.0:5985           0.0.0.0:0              LISTENING
  TCP    [::]:5985              [::]:0                 LISTENING
```

Il tourne, il démarre tout seul et il écoute sur le port **5985**. Sur un serveur, Microsoft l'active d'origine ; sur un poste, il est arrêté. Voici donc la troisième porte d'administration du serveur, après le 3389 et le 22, et celle-là, personne au cabinet ne se souvient de l'avoir ouverte. Elle figurait pourtant dans notre état des lieux du chapitre 4.

::: remember
Une porte que l'on n'a pas ouverte soi-même est une porte que personne ne surveille. C'est pour cela que nous avons commencé par un état des lieux.
:::

`Test-WSMan` permet de vérifier, depuis un poste, que quelqu'un répond de l'autre côté :

```powershell
PS C:\Users\User> Test-WSMan 192.168.20.10 | Format-List ProductVendor,ProductVersion
ProductVendor  : Microsoft Corporation
ProductVersion : OS: 0.0.0 SP: 0.0 Stack: 3.0
```

### Premier refus : à qui parlons-nous ?

Entrons, avec `Enter-PSSession` et le compte `adm-tech` :

```powershell
PS C:\Users\User> Enter-PSSession -ComputerName 192.168.20.10 -Credential adm-tech
PowerShell credential request
Enter your credentials.
Password for user adm-tech:
Enter-PSSession: Connecting to remote server 192.168.20.10 failed with the following error message : The WinRM client cannot process the request. If the authentication scheme is different from Kerberos, or if the client computer is not joined to a domain, then HTTPS transport must be used or the destination machine must be added to the TrustedHosts configuration setting. Use winrm.cmd to configure TrustedHosts. Note that computers in the TrustedHosts list might not be authenticated. You can get more information about that by running the following command: winrm help config. For more information, see the about_Remote_Troubleshooting Help topic.
```

Le message est long, mais il dit une chose que vous connaissez déjà : *je ne peux pas vérifier à qui je parle*. Au chapitre 13, SSH nous montrait une empreinte. WinRM, lui, compte sur l'un de ces trois moyens :

- un **domaine** Active Directory, qui se porte garant des machines ; nous n'en avons pas encore ;
- le **HTTPS**, avec un certificat ; ce sera pour la fin du chapitre ;
- à défaut, une liste de machines auxquelles **vous** décidez de faire confiance : `TrustedHosts`.

::: info
On lit souvent que WinRM envoie tout en clair, puisqu'il parle HTTP. C'est faux : sans HTTPS, il chiffre lui-même le contenu des messages, grâce à un secret issu de l'authentification. Ce qui manque n'est pas le secret, c'est la preuve de l'identité du serveur.
:::

Prenons la troisième voie. C'est un réglage du **poste**, et il faut l'élévation, avec le compte `Administrator` de `PC-ADMIN` et son mot de passe `Arpege2020`. Nous y ajoutons tout de suite `192.168.10.20`, le poste de la comptabilité, dont nous aurons besoin plus loin :

```powershell
PS C:\Users\User> Start-Process pwsh -Verb RunAs
User Account Control
Do you want to allow this app to make changes to your device?

PowerShell 7
Verified publisher: Microsoft Corporation
File origin: Hard drive on this computer

To continue, enter an admin user name and password.
User name: Administrator
Password:
PS C:\Windows\System32> Start-Service WinRM
PS C:\Windows\System32> Set-Item WSMan:\localhost\Client\TrustedHosts -Value "192.168.20.10,192.168.10.20" -Force
PS C:\Windows\System32> Get-Item WSMan:\localhost\Client\TrustedHosts
   WSManConfig: Microsoft.WSMan.Management\WSMan::localhost\Client

Type            Name                           SourceOfValue   Value
----            ----                           -------------   -----
System.String   TrustedHosts                                   192.168.20.10,192.168.10.20
PS C:\Windows\System32> exit
```

::: warning
Beaucoup de guides proposent `-Value *`. L'étoile veut dire « fais confiance à n'importe qui » : au premier faux serveur venu, votre poste lui présentera poliment vos identifiants. Donnez des adresses, une par une.
:::

### Second refus : l'administrateur diminué

```powershell
PS C:\Users\User> Enter-PSSession -ComputerName 192.168.20.10 -Credential adm-tech
PowerShell credential request
Enter your credentials.
Password for user adm-tech:
Enter-PSSession: Connecting to remote server 192.168.20.10 failed with the following error message : Access is denied. For more information, see the about_Remote_Troubleshooting Help topic.
```

*Access is denied*. Le mot de passe est pourtant bon, et `adm-tech` est bien administrateur. Que s'est-il passé ? Le journal de WinRM le raconte, du plus récent au plus ancien :

```powershell
PS C:\Users\Administrator> Get-WinEvent -LogName Microsoft-Windows-WinRM/Operational -MaxEvents 2 | Format-Table Id,Message
 Id Message
 -- -------
192 The authorization of the user failed with error 5
169 User SRV-ARPEGE\adm-tech authenticated successfully using NTLM authentication
```

L'événement **169** dit que le compte est authentifié ; le **192**, qu'il n'est pas *autorisé*. C'est l'UAC du chapitre 9 : quand un administrateur **local** arrive par le réseau, Windows lui retire ses droits d'administrateur. Sans cela, un pirate qui connaît un seul mot de passe pourrait sauter d'une machine à l'autre, puisque les mots de passe locaux sont si souvent les mêmes partout.

::: question
Mais par SSH, le même compte recevait un jeton complet ?
:::

Oui, et c'est toute la différence. OpenSSH ouvre lui-même la session, comme si vous étiez au clavier. WinRM reçoit une connexion réseau ordinaire, et la règle s'applique.

Une valeur du registre lève cette protection : c'est `LocalAccountTokenFilterPolicy`, celle que le chapitre 9 vous disait de laisser tranquille. Pesons le pour et le contre avant d'y toucher :

| | Avec la protection | Sans la protection |
|---|---|---|
| Administrer par WinRM | seulement avec le compte `Administrator` d'origine, ou un compte du domaine | avec tout administrateur local |
| Un pirate avec le mot de passe d'un administrateur local | bloqué pour WinRM et les partages d'administration | administrateur aussitôt |

Au chapitre 9, nous avons interdit au compte `Administrator` d'ouvrir une session depuis le réseau, et nous n'allons pas revenir en arrière. `adm-tech` a, lui, un mot de passe long, propre à ce serveur. Nous levons donc la protection **ici**, en sachant qu'il faudra réduire le nombre de ceux qui peuvent frapper à la porte :

```powershell
PS C:\Users\Administrator> New-ItemProperty -Path HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System -Name LocalAccountTokenFilterPolicy -Value 1 -PropertyType DWord -Force | Format-List LocalAccountTokenFilterPolicy
LocalAccountTokenFilterPolicy : 1
```

```powershell
PS C:\Users\User> Enter-PSSession -ComputerName 192.168.20.10 -Credential adm-tech
PowerShell credential request
Enter your credentials.
Password for user adm-tech:
[192.168.20.10]: PS C:\Users\adm-tech\Documents> hostname
SRV-ARPEGE
[192.168.20.10]: PS C:\Users\adm-tech\Documents> whoami /groups | findstr /i "Label"
Mandatory Label\High Mandatory Level                          Label            S-1-16-12288
[192.168.20.10]: PS C:\Users\adm-tech\Documents> exit
PS C:\Users\User> hostname
PC-ADMIN
```

L'invite commence maintenant par le nom de la machine, entre crochets. C'est votre garde-fou : avant toute commande dangereuse, regardez à gauche. `exit` ramène chez soi.

### Un ordre, plusieurs machines

Il nous faut une seconde machine. Passons sur `PC-COMPTA`, où WinRM dort encore, et réveillons-le depuis une console élevée. `Enable-PSRemoting` démarre le service, crée l'écoute et ouvre le pare-feu :

```powershell
PS C:\Users\User> Start-Process pwsh -Verb RunAs
User Account Control
Do you want to allow this app to make changes to your device?

PowerShell 7
Verified publisher: Microsoft Corporation
File origin: Hard drive on this computer

To continue, enter an admin user name and password.
User name: Administrator
Password:
PS C:\Windows\System32> Enable-PSRemoting -Force
WARNING: PowerShell remoting has been enabled only for PowerShell Core configurations and does not affect Windows PowerShell remoting configurations. Run this cmdlet in Windows PowerShell to affect all PowerShell remoting configurations.
PS C:\Windows\System32> (Get-Service WinRM).Status
Running
PS C:\Windows\System32> exit
```

L'avertissement signale seulement que la commande a réglé PowerShell 7, et pas l'ancienne version livrée avec Windows.

De retour sur `PC-ADMIN`, ouvrons une session **permanente** vers chaque machine, et rangeons-les dans des variables. Le mot de passe d'`Administrator`, sur le poste, est toujours `Arpege2020` :

```powershell
PS C:\Users\User> $serveur = New-PSSession -ComputerName 192.168.20.10 -Credential adm-tech
PowerShell credential request
Enter your credentials.
Password for user adm-tech:
```

```powershell
PS C:\Users\User> $compta = New-PSSession -ComputerName 192.168.10.20 -Credential Administrator
PowerShell credential request
Enter your credentials.
Password for user Administrator:
PS C:\Users\User> Get-PSSession
 Id Name            Transport ComputerName    ComputerType    State         ConfigurationName     Availability
 -- ----            --------- ------------    ------------    -----         -----------------     ------------
  1 Runspace1       WSMan     192.168.20.10   RemoteMachine   Opened        Microsoft.PowerShell     Available
  2 Runspace2       WSMan     192.168.10.20   RemoteMachine   Opened        Microsoft.PowerShell     Available
```

`Invoke-Command` envoie un bloc de commandes, écrit entre accolades, à toutes les sessions qu'on lui donne :

```powershell
PS C:\Users\User> Invoke-Command -Session $serveur,$compta { hostname }
SRV-ARPEGE
PC-COMPTA
```

Une seule ligne tapée, deux machines qui répondent. Et la question du début ? La voici :

```powershell
PS C:\Users\User> Invoke-Command -Session $serveur,$compta { Get-LocalGroupMember Administrators } | Format-Table PSComputerName,Name
PSComputerName Name
-------------- ----
192.168.20.10  SRV-ARPEGE\Administrator
192.168.20.10  SRV-ARPEGE\adm-tech
192.168.10.20  PC-COMPTA\Administrator
```

La colonne `PSComputerName` est ajoutée par PowerShell : chaque réponse porte le nom de la machine d'où elle vient. Avec trente sessions, la commande serait la même.

::: info
Ce qui revient n'est pas du texte mais des **objets**, que l'on peut trier, filtrer ou compter comme au chapitre 3. Ce sont toutefois des photographies : on lit l'état d'un service, mais l'arrêter depuis la photographie est impossible. Pour agir, il faut envoyer l'ordre là-bas, dans les accolades.
:::

Une session garde aussi sa mémoire d'un ordre à l'autre. Et pour emporter dans le bloc une variable de **votre** poste, on la fait précéder de `$using:` :

```powershell
PS C:\Users\User> $nom = "Spooler"
PS C:\Users\User> Invoke-Command -Session $serveur { $etat = Get-Service $using:nom }
PS C:\Users\User> Invoke-Command -Session $serveur { $etat.Name; $etat.Status }
Spooler
Running
```

Enfin, `Copy-Item` sait passer par une session, dans les deux sens. Rapportons un fichier, puis fermons tout :

```powershell
PS C:\Users\User> Copy-Item -FromSession $serveur C:\Compta\clients.csv C:\Users\User\clients.csv
PS C:\Users\User> Get-Content C:\Users\User\clients.csv
id;client;solde
1;Boulangerie Dupain;1250.40
2;Garage Moteur;8790.00
3;Cabinet Lumiere;430.15
PS C:\Users\User> Remove-Item C:\Users\User\clients.csv
PS C:\Users\User> Remove-PSSession $serveur,$compta
PS C:\Users\User> (Get-PSSession | Measure-Object).Count
0
```

::: warning
Copier un fichier du serveur vers son poste, c'est aussi faire sortir une donnée du serveur. Le fichier des clients est protégé par les droits NTFS du chapitre 7 ; sa copie, sur votre bureau, ne l'est plus. Supprimez-la dès que vous avez fini.
:::

### Se passer de la confiance aveugle

`TrustedHosts` nous fait croire sur parole que `192.168.20.10` est bien notre serveur. Donnons-lui une vraie carte d'identité : un **certificat**. D'ordinaire, un certificat est signé par une **autorité de certification**, un organisme auquel les deux machines font confiance. Faute d'en avoir une, nous le signons nous-mêmes :

```powershell
PS C:\Users\Administrator> $cert = New-SelfSignedCertificate -DnsName SRV-ARPEGE -CertStoreLocation Cert:\LocalMachine\My
PS C:\Users\Administrator> $cert
   PSParentPath: Microsoft.PowerShell.Security\Certificate::LocalMachine\My

Thumbprint                                Subject              EnhancedKeyUsageList
----------                                -------              --------------------
2A1E8F79A875F34FBD634EC7389700098D179B8A  CN=SRV-ARPEGE        Server Authentication
PS C:\Users\Administrator> Export-Certificate -Cert $cert -FilePath C:\Users\adm-tech\winrm.cer
    Directory: C:\Users\adm-tech

Mode                 LastWriteTime         Length Name
----                 -------------         ------ ----
-a---          12/21/2026  9:59 AM            721 winrm.cer
```

Ajoutons à WinRM une seconde écoute, en HTTPS, qui présentera ce certificat. Son port est le **5986**. Et puisque nous touchons à cette porte, limitons-la tout de suite, comme au chapitre 12, avec une règle qui bloque tout le monde sauf `PC-ADMIN` (la plage d'adresses saute par-dessus `192.168.10.10`) :

```powershell
PS C:\Users\Administrator> New-Item -Path WSMan:\localhost\Listener -Transport HTTPS -Address * -CertificateThumbPrint $cert.Thumbprint -Force
   WSManConfig: Microsoft.WSMan.Management\WSMan::localhost\Listener

Type            Keys                                Name
----            ----                                ----
Container       {Transport=HTTPS, Address=*}        Listener_1305953032
PS C:\Users\Administrator> New-NetFirewallRule -Name WinRM-Sauf-Admin -DisplayName "WinRM sauf PC-ADMIN" -Direction Inbound -Protocol TCP -LocalPort 5985,5986 -RemoteAddress 0.0.0.0-192.168.10.9,192.168.10.11-255.255.255.255 -Action Block | Format-List Name,Enabled,Action
Name    : WinRM-Sauf-Admin
Enabled : True
Action  : Block
PS C:\Users\Administrator> netstat -an | Select-String ":598"
  TCP    0.0.0.0:5985           0.0.0.0:0              LISTENING
  TCP    0.0.0.0:5986           0.0.0.0:0              LISTENING
  TCP    [::]:5985              [::]:0                 LISTENING
  TCP    [::]:5986              [::]:0                 LISTENING
```

Un certificat signé par soi-même ne prouve rien à celui qui ne le connaît pas. Il faut le porter **à la main** sur le poste, comme on a comparé l'empreinte SSH à la main. Ouvrons une dernière fois la session ancienne pour le rapporter :

```powershell
PS C:\Users\User> $serveur = New-PSSession -ComputerName 192.168.20.10 -Credential adm-tech
PowerShell credential request
Enter your credentials.
Password for user adm-tech:
PS C:\Users\User> Copy-Item -FromSession $serveur C:\Users\adm-tech\winrm.cer C:\Users\User\winrm.cer
PS C:\Users\User> Remove-PSSession $serveur
PS C:\Users\User> (Get-Item C:\Users\User\winrm.cer).Name
winrm.cer
```

Puis, dans une console élevée, rangeons-le parmi les autorités reconnues par ce poste. Le certificat est au nom de `SRV-ARPEGE` et non d'une adresse : une ligne dans le fichier `hosts` apprend ce nom à `PC-ADMIN`. Et `TrustedHosts` ne sert plus à rien, on le vide :

```powershell
PS C:\Users\User> Start-Process pwsh -Verb RunAs
User Account Control
Do you want to allow this app to make changes to your device?

PowerShell 7
Verified publisher: Microsoft Corporation
File origin: Hard drive on this computer

To continue, enter an admin user name and password.
User name: Administrator
Password:
PS C:\Windows\System32> Import-Certificate -FilePath C:\Users\User\winrm.cer -CertStoreLocation Cert:\LocalMachine\Root
   PSParentPath: Microsoft.PowerShell.Security\Certificate::LocalMachine\Root

Thumbprint                                Subject              EnhancedKeyUsageList
----------                                -------              --------------------
2A1E8F79A875F34FBD634EC7389700098D179B8A  CN=SRV-ARPEGE        Server Authentication
PS C:\Windows\System32> Add-Content C:\Windows\System32\drivers\etc\hosts "192.168.20.10 SRV-ARPEGE"
PS C:\Windows\System32> Set-Item WSMan:\localhost\Client\TrustedHosts -Value "" -Force
PS C:\Windows\System32> exit
```

```powershell
PS C:\Users\User> Enter-PSSession -ComputerName SRV-ARPEGE -UseSSL -Credential adm-tech
PowerShell credential request
Enter your credentials.
Password for user adm-tech:
[SRV-ARPEGE]: PS C:\Users\adm-tech\Documents> hostname
SRV-ARPEGE
[SRV-ARPEGE]: PS C:\Users\adm-tech\Documents> exit
```

Plus de `TrustedHosts`, et le serveur a prouvé son identité. S'il s'agissait d'une copie, la connexion échouerait avant même l'envoi de vos identifiants.

Il reste à fermer l'ancienne écoute, le 5985, sur le serveur :

```powershell
PS C:\Users\Administrator> winrm delete winrm/config/Listener?Address=*+Transport=HTTP
PS C:\Users\Administrator> winrm enumerate winrm/config/listener
Listener
    Address = *
    Transport = HTTPS
    Port = 5986
    Hostname
    Enabled = true
    URLPrefix = wsman
    CertificateThumbprint = 2A1E8F79A875F34FBD634EC7389700098D179B8A
    ListeningOn = 127.0.0.1, 192.168.20.10, ::1
```

### Retour chez le pirate

```console
user@pc-pirate:~$ nmap -Pn -p 5985,5986 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-21 09:59 UTC
Nmap scan report for 192.168.20.10
Host is up.
PORT     STATE    SERVICE
5985/tcp filtered wsman
5986/tcp filtered wsmans

Nmap done: 1 IP address (1 host up) scanned in 3.00 seconds
```

`filtered` sur les deux lignes : le pare-feu ne répond même pas à qui n'est pas `PC-ADMIN`. Le pirate ne sait donc pas que le 5985 est fermé, ni que le 5986 attend quelqu'un. La porte que personne ne se souvenait d'avoir ouverte n'a plus qu'une clé, un seul visiteur admis, et un journal.

Ce journal, prenez l'habitude de le lire. L'événement **169** dit qui s'est présenté, le **91** qu'une session s'est ouverte juste après :

```powershell
PS C:\Users\Administrator> Get-WinEvent -LogName Microsoft-Windows-WinRM/Operational | Where-Object Id -in 91,169 | Select-Object -First 2 | Format-Table TimeCreated,Id,Message -Wrap
TimeCreated            Id Message
-----------            -- -------
12/21/2026 9:59:46 AM  91 Creating WSMan shell on server with ResourceUri: http://schemas.microsoft.com/powershell/Microsoft.PowerShell
12/21/2026 9:59:46 AM 169 User SRV-ARPEGE\adm-tech authenticated successfully using NTLM authentication
```

Une ouverture à trois heures du matin, ou depuis un compte qui n'administre rien : voilà ce qu'il faudra apprendre à repérer. Nous y consacrerons deux chapitres.

### À vous de jouer

**1. Le bon serveur, le mauvais nom.** Un collègue ne se souvient jamais des noms. Il tape l'adresse :

```powershell
PS C:\Users\User> Enter-PSSession -ComputerName 192.168.20.10 -UseSSL -Credential adm-tech
PowerShell credential request
Enter your credentials.
Password for user adm-tech:
Enter-PSSession: Connecting to remote server 192.168.20.10 failed with the following error message : The server certificate on the destination computer (192.168.20.10:5986) has the following errors:
The SSL certificate contains a common name (CN) that does not match the hostname. For more information, see the about_Remote_Troubleshooting Help topic.
```

L'adresse est juste, le mot de passe aussi, et le certificat est celui que nous avons installé nous-mêmes. Pourquoi est-ce refusé ? Et que lui conseillez-vous ?

**2. La valise oubliée.** Prédisez ce que le serveur va afficher entre les crochets, puis tapez ces trois lignes :

```powershell
$serveur = New-PSSession -ComputerName SRV-ARPEGE -UseSSL -Credential adm-tech
$service = "sshd"
Invoke-Command -Session $serveur { "Service demande : [$service]" }
```

### Correction

**1. Le bon serveur, le mauvais nom.** Le certificat est une carte d'identité au nom de `SRV-ARPEGE`. Le poste a demandé `192.168.20.10`. Ce sont deux noms différents, et le poste n'a pas à deviner qu'ils désignent la même machine : c'est justement ce que ferait croire un imposteur.

Le bon conseil est de taper le nom. Le mauvais, que l'on trouve partout sur Internet, est d'ajouter `-SkipCNCheck` dans les options de session. Cela revient à regarder la photo sur la carte et à se dire que tout le monde peut changer de tête.

**2. La valise oubliée.**

```powershell
PS C:\Users\User> $serveur = New-PSSession -ComputerName SRV-ARPEGE -UseSSL -Credential adm-tech
PowerShell credential request
Enter your credentials.
Password for user adm-tech:
PS C:\Users\User> $service = "sshd"
PS C:\Users\User> Invoke-Command -Session $serveur { "Service demande : [$service]" }
Service demande : []
```

Rien du tout. Le bloc entre accolades part sur le serveur, et là-bas, personne n'a jamais défini `$service`. PowerShell ne se plaint pas : une variable inconnue est simplement vide. C'est ce qui rend cette erreur si pénible, surtout avec une commande qui efface.

Il fallait la mettre dans la valise, avec `$using:` :

```powershell
PS C:\Users\User> Invoke-Command -Session $serveur { "Service demande : [$using:service]"; (Get-Service $using:service).Status }
Service demande : [sshd]
Running
PS C:\Users\User> Remove-PSSession $serveur
```

Cette fois, le nom a fait le voyage. Et nous avons refermé la session, pour ne pas laisser une porte entrouverte derrière un exercice.

::: summary
- **WinRM** est actif d'origine sur un serveur : port **5985** en HTTP, **5986** en HTTPS.
- Hors domaine, le poste doit pouvoir identifier le serveur : `TrustedHosts` (jamais `*`), ou mieux, un certificat.
- Un administrateur **local** qui arrive par le réseau perd ses droits ; `LocalAccountTokenFilterPolicy` lève cette protection, et ce n'est pas anodin.
- `Enter-PSSession` ouvre une session interactive ; `Invoke-Command` envoie un bloc à une ou plusieurs machines ; `New-PSSession` crée une session que l'on réutilise, et `Remove-PSSession` la ferme.
- Les réponses sont des **objets** étiquetés par `PSComputerName` ; `$using:` emporte une variable locale.
- `Copy-Item -ToSession` et `-FromSession` transportent des fichiers.
- Le journal `WinRM/Operational` garde les accès : 169 pour un compte authentifié, 91 pour une session ouverte, 192 pour un refus.
:::

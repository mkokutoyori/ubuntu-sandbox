# Partie 3 : Administrer {.part}

::: part-intro
Le réseau est construit, et il tourne. Mais personne ne sait qui l'a cassé hier, les horloges racontent chacune leur histoire, et pour changer une virgule il faut descendre au local technique. Bâtir demande de l'adresse ; administrer demande de la méthode.
:::

## Administrer sans descendre : SSH

Firmin vous a compté : hier, vous êtes descendu onze fois au local technique. « Vous allez user l'escalier », a-t-il conclu.

Il a raison. Chaque équipement a maintenant une adresse dans le VLAN 99. Il ne lui manque qu'une porte.

### La porte en verre

La porte la plus ancienne s'appelle **Telnet**. Elle s'ouvre en trois lignes, et des milliers d'équipements l'utilisent encore. Montons-la une dernière fois, pour voir. (On vient de rouvrir le laboratoire : `enable` d'abord, comme toujours.)

```ios
SW-ACCUEIL>enable
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#line vty 0 4
SW-ACCUEIL(config-line)#password orvalle
SW-ACCUEIL(config-line)#login
SW-ACCUEIL(config-line)#transport input telnet
SW-ACCUEIL(config-line)#end
*Jan  4 07:43:03.914: %SYS-5-CONFIG_I: Configured from console by console
```

`line vty 0 4` désigne les **lignes virtuelles**, cinq portes numérotées de 0 à 4 par lesquelles on entre par le réseau. Elles sont à la console ce que le téléphone est au guichet.

Avant de nous connecter, posons une oreille sur notre propre câble :

```console
root@pc-reseau:~# tcpdump -i eth0 -w telnet.pcap tcp port 23 &
[1] 57
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```console
root@pc-reseau:~# telnet 10.1.99.3
Trying 10.1.99.3...
Connected to 10.1.99.3.
Escape character is '^]'.

Musee des Automates - acces reserve au personnel autorise

User Access Verification

Password:
SW-ACCUEIL>enable
Password:
SW-ACCUEIL#show clock
*07:43:42.917 UTC Mon Jan 4 2027
SW-ACCUEIL#exit
Connection closed.
Connection closed by foreign host.
```

C'est magique : nous sommes sur `SW-ACCUEIL` sans avoir quitté notre chaise. Et maintenant, écoutons ce que l'oreille a entendu :

```console
root@pc-reseau:~# kill %1; sleep 1
62 packets captured
62 packets received by filter
0 packets dropped by kernel
[1]+  Done                    tcpdump -i eth0 -w telnet.pcap tcp port 23
root@pc-reseau:~# tcpdump -n -A -r telnet.pcap | grep -a -o -E "Verification|orvalle|enable|Automate-1874|show clock"
reading from file telnet.pcap, link-type EN10MB (Ethernet), snapshot length 262144
Verification
orvalle
enable
Automate-1874
show clock
```

::: question
Attendez. C'est… mon mot de passe ? Et celui d'`enable` ?
:::

Les deux, en toutes lettres, avec chaque commande tapée. Telnet ne chiffre **rien**. Quiconque se trouve sur le chemin lit tout, et nous verrons dans la partie 4 à quel point il est facile de se mettre sur le chemin.

::: remember
Telnet est une conversation à voix haute dans un hall de gare. Le seul bon réglage de Telnet, c'est *éteint*.
:::

### SSH : une identité, puis un coffre

**SSH** (*Secure Shell*) fait la même chose, chiffré. Demandons au commutateur où il en est :

```ios
SW-ACCUEIL#show ip ssh
SSH Enabled - version 1.99
Authentication timeout: 120 secs; Authentication retries: 3
[... 5 lignes omises ...]
```

Le système sait faire du SSH, mais il lui manque une **paire de clés** : c'est elle qui prouve l'identité de l'équipement et qui sert à fabriquer le coffre où voyagera la conversation. Créons-la.

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#crypto key generate rsa modulus 2048
% Please define a domain-name first.
SW-ACCUEIL(config)#end
*Jan  4 07:44:05.020: %SYS-5-CONFIG_I: Configured from console by console
```

::: error
`% Please define a domain-name first.` : le nom de la clé est fabriqué à partir du nom de la machine et de son domaine. Sans domaine, pas de clé. C'est le grand classique de la première fois. (Et sans `hostname`, il réclamerait le nom.)
:::

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#ip domain-name musee-orvalle.lan
SW-ACCUEIL(config)#crypto key generate rsa modulus 2048
The name for the keys will be: SW-ACCUEIL.musee-orvalle.lan
% The key modulus size is 2048 bits
% Generating 2048 bit RSA keys, keys will be non-exportable...
[OK] (elapsed time was 2 seconds)
SW-ACCUEIL(config)#ip ssh version 2
SW-ACCUEIL(config)#ip ssh time-out 60
SW-ACCUEIL(config)#ip ssh authentication-retries 3
SW-ACCUEIL(config)#username adminreseau privilege 15 secret Ressort-1902
SW-ACCUEIL(config)#end
*Jan  4 07:44:05.020: %SYS-5-CONFIG_I: Configured from console by console
```

- `modulus 2048` : la longueur de la clé. En dessous de 2048, on ne l'accepte plus nulle part ;
- `ip ssh version 2` : la version 1 est cassée depuis plus de vingt ans, on l'interdit ;
- `time-out` et `authentication-retries` : une minute pour se présenter, trois essais ;
- `username adminreseau …` : **votre** compte, à votre nom de fonction, avec `secret` et non `password`.

On raccorde enfin les lignes à tout cela :

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#line vty 0 15
SW-ACCUEIL(config-line)#login local
SW-ACCUEIL(config-line)#transport input ssh
SW-ACCUEIL(config-line)#exec-timeout 10 0
SW-ACCUEIL(config-line)#exit
SW-ACCUEIL(config)#line vty 0 4
SW-ACCUEIL(config-line)#no password
SW-ACCUEIL(config-line)#end
*Jan  4 07:44:05.020: %SYS-5-CONFIG_I: Configured from console by console
```

`transport input ssh` ferme Telnet ; `login local` demande un nom **et** un mot de passe, pris dans la liste locale des comptes. Et l'on a étendu le réglage aux seize lignes, de 0 à 15 : un commutateur en a plus que cinq, et une porte oubliée est une porte ouverte.

```ios
SW-ACCUEIL#show ip ssh
SSH Enabled - version 2.0
Authentication timeout: 60 secs; Authentication retries: 3
Minimum expected Diffie Hellman key size : 1024 bits
Hostkey RSA key size is 2048 bits
Hostkey Algorithms:x509v3-ssh-rsa,ssh-rsa
Encryption Algorithms:aes128-cbc,3des-cbc,aes192-cbc,aes256-cbc
MAC Algorithms:hmac-sha1,hmac-sha1-96
KEX Algorithms:diffie-hellman-group1-sha1
SW-ACCUEIL#show running-config | section line vty
line vty 0 4
 exec-timeout 10 0
 login local
 transport input ssh
!
line vty 5 15
 exec-timeout 10 0
 login local
 transport input ssh
!
```

```console
root@pc-reseau:~# nc -vz 10.1.99.3 23
nc: connect to 10.1.99.3 port 23 (tcp) failed: Connection refused
```

`Connection refused`. La porte en verre est murée.

### Deux générations qui se parlent

```console
root@pc-reseau:~# ssh adminreseau@10.1.99.3
Unable to negotiate with 10.1.99.3 port 22: no matching key exchange method found. Their offer: diffie-hellman-group1-sha1
```

::: question
Refusé ? Mais j'ai tout fait comme il faut !
:::

Oui. Lisez la fin du message : `Their offer: diffie-hellman-group1-sha1`. Votre poste est récent, le commutateur ne l'est pas : il ne propose que des méthodes que votre SSH juge trop vieilles pour être honnêtes. Il a raison de se méfier.

La bonne réponse est de mettre à jour le commutateur, ou de le remplacer. En attendant, on accepte ces vieilles méthodes **pour ces machines-là seulement**, dans le fichier de configuration de SSH :

```console
root@pc-reseau:~# mkdir -p ~/.ssh
root@pc-reseau:~# cat > ~/.ssh/config <<'FIN'
Host 10.1.99.* 10.1.100.* 10.2.0.*
    User adminreseau
    KexAlgorithms +diffie-hellman-group14-sha1,diffie-hellman-group1-sha1
    HostKeyAlgorithms +ssh-rsa
    Ciphers +aes256-cbc
    StrictHostKeyChecking accept-new
FIN
root@pc-reseau:~# chmod 600 ~/.ssh/config
root@pc-reseau:~# ls -l ~/.ssh/config
-rw------- 1 root root 222 Jan  4 07:44 /root/.ssh/config
```

::: warning
Ne mettez jamais ces lignes pour toutes les destinations (`Host *`). Vous affaibliriez toutes vos connexions pour en arranger cinq. Et notez l'équipement dans la liste de ceux à remplacer : c'est une dette, pas un réglage.
:::

```console
root@pc-reseau:~# ssh 10.1.99.3
Warning: Permanently added '10.1.99.3' (RSA) to the list of known hosts.
(adminreseau@10.1.99.3) Password:
Musee des Automates - acces reserve au personnel autorise
SW-ACCUEIL#show privilege
Current privilege level is 15
SW-ACCUEIL#show users
    Line       User       Host(s)              Idle       Location
 * 2 vty 0     adminreseau idle                 00:00:00 10.1.99.10

  Interface    User               Mode         Idle     Peer Address
SW-ACCUEIL#exit
Connection closed.
Connection to 10.1.99.3 closed.
```

Vous voilà dedans, directement en niveau 15, et `show users` vous montre, vous et votre provenance. À la première connexion, SSH a retenu l'empreinte de la clé de l'équipement. Si elle change un jour sans raison, il vous alertera : ce sera peut-être un remplacement, peut-être quelqu'un qui se fait passer pour lui.

Vérifions ce que l'oreille entend, cette fois. SSH sait aussi lancer une seule commande et revenir :

```console
root@pc-reseau:~# tcpdump -i eth0 -w ssh.pcap tcp port 22 &
[1] 58
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```console
root@pc-reseau:~# ssh 10.1.99.3 show clock
(adminreseau@10.1.99.3) Password:
*07:44:05.024 UTC Mon Jan 4 2027
```

```console
root@pc-reseau:~# kill %1; sleep 1
58 packets captured
58 packets received by filter
0 packets dropped by kernel
[1]+  Done                    tcpdump -i eth0 -w ssh.pcap tcp port 22
root@pc-reseau:~# tcpdump -n -A -r ssh.pcap | grep -a -c -E "Ressort-1902|show clock"
reading from file ssh.pcap, link-type EN10MB (Ethernet), snapshot length 262144
0
```

Cinquante-huit paquets, et **zéro** ligne lisible.

### Une porte qui ne s'ouvre pas à tout le monde

La serrure est bonne. Mais pourquoi la montrer à la galerie ? Une liste d'accès, attachée aux lignes virtuelles, ne laisse sonner que le VLAN d'administration :

```ios
SW-ACCUEIL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ACCUEIL(config)#ip access-list standard ADMINISTRATEURS
SW-ACCUEIL(config-std-nacl)#permit 10.1.99.0 0.0.0.255
SW-ACCUEIL(config-std-nacl)#deny any log
SW-ACCUEIL(config-std-nacl)#exit
SW-ACCUEIL(config)#line vty 0 15
SW-ACCUEIL(config-line)#login local
SW-ACCUEIL(config-line)#transport input ssh
SW-ACCUEIL(config-line)#exec-timeout 10 0
SW-ACCUEIL(config-line)#access-class ADMINISTRATEURS in
SW-ACCUEIL(config-line)#end
*Jan  4 07:44:06.025: %SYS-5-CONFIG_I: Configured from console by console
```

Notez le mot `in`, et `access-class` au lieu d'`access-group` : on filtre l'accès **à l'équipement**, pas ce qui le traverse. Essayons depuis le serveur :

```console
root@srv-musee:~# ssh adminreseau@10.1.99.3
ssh: connect to host 10.1.99.3 port 22: Connection refused
```

```console
root@pc-reseau:~# nc -vz -w 2 10.1.99.3 22
Connection to 10.1.99.3 22 port [tcp/ssh] succeeded!
```

```ios
SW-ACCUEIL#show access-lists
Standard IP access list ADMINISTRATEURS
    10 permit 10.1.99.0, wildcard bits 0.0.0.255 (1 match)
    20 deny   any log (2 matches)
SW-ACCUEIL#show logging | include IPACCESSLOG
*Jan  4 07:44:06.025: %SEC-6-IPACCESSLOGS: list ADMINISTRATEURS denied 10.1.50.20 1 packet
*Jan  4 07:44:06.025: %SEC-6-IPACCESSLOGS: list ADMINISTRATEURS denied 10.1.50.20 1 packet
```

`log`, à la fin de la seconde règle, a fait écrire le refus dans le journal, avec l'adresse du curieux. Une serrure qui prend des notes.

### Le routeur

La même recette, mot pour mot :

```ios
R-ORVALLE>enable
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#ip domain-name musee-orvalle.lan
R-ORVALLE(config)#crypto key generate rsa modulus 2048
The name for the keys will be: R-ORVALLE.musee-orvalle.lan
% The key modulus size is 2048 bits
% Generating 2048 bit RSA keys, keys will be non-exportable...
[OK] (elapsed time was 2 seconds)
R-ORVALLE(config)#ip ssh version 2
R-ORVALLE(config)#ip ssh time-out 60
R-ORVALLE(config)#ip ssh authentication-retries 3
R-ORVALLE(config)#username adminreseau privilege 15 secret Ressort-1902
R-ORVALLE(config)#ip access-list standard ADMINISTRATEURS
R-ORVALLE(config-std-nacl)#permit 10.1.99.0 0.0.0.255
R-ORVALLE(config-std-nacl)#deny any log
R-ORVALLE(config-std-nacl)#exit
R-ORVALLE(config)#line vty 0 4
R-ORVALLE(config-line)#login local
R-ORVALLE(config-line)#transport input ssh
R-ORVALLE(config-line)#exec-timeout 10 0
R-ORVALLE(config-line)#access-class ADMINISTRATEURS in
R-ORVALLE(config-line)#end
*Jan  4 07:44:06.025: %SYS-5-CONFIG_I: Configured from console by console
```

```console
root@pc-reseau:~# ssh 10.1.100.2
Warning: Permanently added '10.1.100.2' (RSA) to the list of known hosts.
(adminreseau@10.1.100.2) Password:
Musee des Automates - acces reserve au personnel autorise
R-ORVALLE#show ip ssh
SSH Enabled - version 2.0
Authentication timeout: 60 secs; Authentication retries: 3
Minimum expected Diffie Hellman key size : 1024 bits
Hostkey RSA key size is 2048 bits
Hostkey Algorithms:x509v3-ssh-rsa,ssh-rsa
Encryption Algorithms:aes128-ctr,aes192-ctr,aes256-ctr,aes128-cbc,3des-cbc,aes192-cbc,aes256-cbc
MAC Algorithms:hmac-sha1,hmac-sha1-96
KEX Algorithms:diffie-hellman-group-exchange-sha1,diffie-hellman-group14-sha1
R-ORVALLE#exit
Connection closed.
Connection to 10.1.100.2 closed.
```

Comparez la liste des algorithmes avec celle du commutateur : ce système plus récent sait faire mieux.

### Exercice

Ouvrez SSH et fermez Telnet sur `SW-COEUR`, `SW-ATELIER` et `R-SECOURS`. Puis prouvez, d'une seule commande depuis `PC-RESEAU`, que les cinq équipements répondent sur le port 22 et refusent le port 23.

::: info
**Correction.**

```ios
SW-COEUR>enable
SW-COEUR#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-COEUR(config)#ip domain-name musee-orvalle.lan
SW-COEUR(config)#crypto key generate rsa modulus 2048
The name for the keys will be: SW-COEUR.musee-orvalle.lan
% The key modulus size is 2048 bits
% Generating 2048 bit RSA keys, keys will be non-exportable...
[OK] (elapsed time was 2 seconds)
SW-COEUR(config)#ip ssh version 2
SW-COEUR(config)#ip ssh time-out 60
SW-COEUR(config)#ip ssh authentication-retries 3
SW-COEUR(config)#username adminreseau privilege 15 secret Ressort-1902
SW-COEUR(config)#ip access-list standard ADMINISTRATEURS
SW-COEUR(config-std-nacl)#permit 10.1.99.0 0.0.0.255
SW-COEUR(config-std-nacl)#deny any log
SW-COEUR(config-std-nacl)#exit
SW-COEUR(config)#line vty 0 15
SW-COEUR(config-line)#login local
SW-COEUR(config-line)#transport input ssh
SW-COEUR(config-line)#exec-timeout 10 0
SW-COEUR(config-line)#access-class ADMINISTRATEURS in
SW-COEUR(config-line)#end
*Jan  4 07:44:06.027: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
SW-ATELIER>enable
SW-ATELIER#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
SW-ATELIER(config)#ip domain-name musee-orvalle.lan
SW-ATELIER(config)#crypto key generate rsa modulus 2048
The name for the keys will be: SW-ATELIER.musee-orvalle.lan
% The key modulus size is 2048 bits
% Generating 2048 bit RSA keys, keys will be non-exportable...
[OK] (elapsed time was 2 seconds)
SW-ATELIER(config)#ip ssh version 2
SW-ATELIER(config)#ip ssh time-out 60
SW-ATELIER(config)#ip ssh authentication-retries 3
SW-ATELIER(config)#username adminreseau privilege 15 secret Ressort-1902
SW-ATELIER(config)#ip access-list standard ADMINISTRATEURS
SW-ATELIER(config-std-nacl)#permit 10.1.99.0 0.0.0.255
SW-ATELIER(config-std-nacl)#deny any log
SW-ATELIER(config-std-nacl)#exit
SW-ATELIER(config)#line vty 0 15
SW-ATELIER(config-line)#login local
SW-ATELIER(config-line)#transport input ssh
SW-ATELIER(config-line)#exec-timeout 10 0
SW-ATELIER(config-line)#access-class ADMINISTRATEURS in
SW-ATELIER(config-line)#end
*Jan  4 07:44:06.027: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
R-SECOURS>enable
R-SECOURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-SECOURS(config)#ip domain-name musee-orvalle.lan
R-SECOURS(config)#crypto key generate rsa modulus 2048
The name for the keys will be: R-SECOURS.musee-orvalle.lan
% The key modulus size is 2048 bits
% Generating 2048 bit RSA keys, keys will be non-exportable...
[OK] (elapsed time was 2 seconds)
R-SECOURS(config)#ip ssh version 2
R-SECOURS(config)#ip ssh time-out 60
R-SECOURS(config)#ip ssh authentication-retries 3
R-SECOURS(config)#username adminreseau privilege 15 secret Ressort-1902
R-SECOURS(config)#ip access-list standard ADMINISTRATEURS
R-SECOURS(config-std-nacl)#permit 10.1.99.0 0.0.0.255
R-SECOURS(config-std-nacl)#deny any log
R-SECOURS(config-std-nacl)#exit
R-SECOURS(config)#line vty 0 4
R-SECOURS(config-line)#login local
R-SECOURS(config-line)#transport input ssh
R-SECOURS(config-line)#exec-timeout 10 0
R-SECOURS(config-line)#access-class ADMINISTRATEURS in
R-SECOURS(config-line)#end
*Jan  4 07:44:06.027: %SYS-5-CONFIG_I: Configured from console by console
```

```console
root@pc-reseau:~# for ip in 10.1.99.1 10.1.99.3 10.1.99.4 10.1.100.2 10.1.100.3; do nc -vz -w 2 $ip 22; nc -vz -w 2 $ip 23; done
Connection to 10.1.99.1 22 port [tcp/ssh] succeeded!
nc: connect to 10.1.99.1 port 23 (tcp) failed: Connection refused
Connection to 10.1.99.3 22 port [tcp/ssh] succeeded!
nc: connect to 10.1.99.3 port 23 (tcp) failed: Connection refused
Connection to 10.1.99.4 22 port [tcp/ssh] succeeded!
nc: connect to 10.1.99.4 port 23 (tcp) failed: Connection refused
Connection to 10.1.100.2 22 port [tcp/ssh] succeeded!
nc: connect to 10.1.100.2 port 23 (tcp) failed: Connection refused
Connection to 10.1.100.3 22 port [tcp/ssh] succeeded!
nc: connect to 10.1.100.3 port 23 (tcp) failed: Connection refused
```

Cinq `succeeded`, cinq `refused`. Gardez cette boucle : c'est un contrôle que l'on relance après chaque installation, et la preuve que demandera un auditeur.
:::

### En résumé

- Telnet montre tout, mots de passe compris. On le ferme avec `transport input ssh`.
- SSH a besoin d'un nom, d'un domaine, d'une paire de clés, d'un compte, puis de `login local` sur **toutes** les lignes.
- Un équipement trop vieux pour un SSH moderne se note sur la liste des remplacements ; l'exception reste limitée à lui.
- `access-class … in` choisit qui a le droit de sonner à la porte.
- On vérifie les deux faces : ce qui doit s'ouvrir, et ce qui doit rester fermé.

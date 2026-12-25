## Un tunnel par certificats

Vous vous souvenez de `Froment-Dore-2406` ? C'est la clé pré-partagée du tunnel entre Tréval et Kermaric. Elle a bien servi, au chapitre 8, au chapitre 12, un peu partout. Elle est écrite en clair dans la configuration d'un routeur, dans votre cahier, dans deux fichiers de sauvegarde, et je crois l'avoir aperçue sur un pense-bête, au moulin, à côté du numéro du boulanger.

Aujourd'hui, elle prend sa retraite.

Le programme de ce chapitre tient en trois verbes : **remplacer** la clé par des certificats, **annuler** un certificat, et **renouveler** celui que l'on vient d'annuler. Le premier se fait une fois. Les deux autres sont ceux que l'on découvre, d'habitude, un mauvais jour.

### Avant tout, une liste noire

Au chapitre précédent, notre règlement a écrit une adresse dans chaque certificat : `http://203.0.113.22/moulins.crl`. À cette adresse, pour l'instant, il n'y a rien du tout.

Une **CRL** (*Certificate Revocation List*) est la liste des cartes annulées. L'autorité la rédige, la signe, la date, et la publie à un endroit accessible à tous. Avant de faire confiance à un certificat, on va lire la liste ; si le numéro de série s'y trouve, on claque la porte.

::: question
Pourquoi ne pas simplement effacer le mauvais certificat ?
:::

Parce qu'il n'est plus chez vous ! Une copie se promène sur une clé USB, et elle restera mathématiquement valable jusqu'en 2029. Vous ne pouvez pas la détruire. Vous pouvez seulement prévenir tout le monde qu'il ne faut plus la croire. C'est exactement comme une carte bancaire volée : la banque ne récupère pas la carte, elle fait opposition.

Il faut un serveur Web pour l'afficher. `SRV-EXTRANET` en a un, endormi depuis toujours :

```console
root@srv-extranet:~# systemctl enable --now nginx
Created symlink /etc/systemd/system/multi-user.target.wants/nginx.service → /lib/systemd/system/nginx.service.
root@srv-extranet:~# chown yannick /var/www/html
```

L'autorité rédige sa première liste, qui est vide, et c'est une bonne nouvelle :

```console
root@srv-erp:~/pki# openssl ca -config ca.cnf -gencrl -out moulins.crl
Using configuration from ca.cnf
root@srv-erp:~/pki# openssl crl -in moulins.crl -noout -issuer -lastupdate -nextupdate
issuer=C = FR, O = Les Moulins de Treval, CN = Moulins Root CA
lastUpdate=Dec 28 10:57:03 2026 GMT
nextUpdate=Jan  4 10:57:03 2027 GMT
root@srv-erp:~/pki# openssl crl -in moulins.crl -outform DER -out moulins.der
```

Deux détails importants dans ces quelques lignes.

- `nextUpdate` : la liste est valable **sept jours**. Au-delà, un correspondant strict la considère comme périmée, et refuse **tout le monde**. Une liste noire qui n'est plus tenue à jour ne prouve plus rien.
- La conversion en **DER**, la forme binaire. Les équipements réseau attendent ce format-là quand ils téléchargent une CRL par HTTP ; c'est ce que demande la norme.

Sept jours, cela veut dire qu'il faut recommencer chaque semaine, toute la vie de l'entreprise. Vous êtes en train de vous dire que vous y penserez. Non. Personne n'y pense. Donnons ce travail à quelqu'un qui n'oublie jamais. D'abord, une clé SSH pour que le script puisse entrer sans mot de passe :

```console
root@srv-erp:~/pki# ssh-keygen -q -t ed25519 -N '' -f /root/.ssh/id_ed25519
root@srv-erp:~/pki# ssh-copy-id -o StrictHostKeyChecking=accept-new yannick@203.0.113.22
/usr/bin/ssh-copy-id: INFO: Source of key(s) to be installed: "/root/.ssh/id_ed25519.pub"
/usr/bin/ssh-copy-id: INFO: attempting to log in with the new key(s), to filter out any that are already installed
/usr/bin/ssh-copy-id: INFO: 1 key(s) remain to be installed -- if you are prompted now it is to install the new keys

Number of key(s) added: 1

Now try logging into the machine, with:   "ssh -o 'StrictHostKeyChecking=accept-new' 'yannick@203.0.113.22'"
and check to make sure that only the key(s) you wanted were added.
```

Le script, ensuite, qui rédige, convertit, et publie :

```console
root@srv-erp:~/pki# cat > /root/pki/publier-crl.sh <<'EOF'
#!/bin/bash
cd /root/pki || exit 1
openssl ca -config ca.cnf -gencrl -out moulins.crl
openssl crl -in moulins.crl -outform DER -out moulins.der
scp -q moulins.der yannick@203.0.113.22:/var/www/html/moulins.crl
EOF
root@srv-erp:~/pki# chmod 700 publier-crl.sh
root@srv-erp:~/pki# ./publier-crl.sh
Using configuration from ca.cnf
root@srv-erp:~/pki# curl -sI http://203.0.113.22/moulins.crl | head -n 1
HTTP/1.1 200 OK
```

Et le rendez-vous, chaque nuit à trois heures :

```console
root@srv-erp:~/pki# echo '0 3 * * * root /root/pki/publier-crl.sh' > /etc/cron.d/publier-crl
root@srv-erp:~/pki# cat /etc/cron.d/publier-crl
0 3 * * * root /root/pki/publier-crl.sh
```

Une nouvelle liste **chaque nuit**, valable **sept jours**. Il faudrait donc sept pannes d'affilée pour que la liste se périme. Cette marge n'est pas un luxe, c'est le temps de revenir de vacances.

::: warning
C'est la première chose qui cassera. Dans six mois, quelqu'un éteindra le serveur Web « parce qu'il ne sert à rien », et une semaine plus tard, tous les tunnels stricts tomberont en même temps, sans que personne n'ait touché à un VPN. Écrivez-le quelque part, en rouge.
:::

### Tréval change de papiers

Commençons par le FortiGate. Il nous faut deux choses : dire quel certificat il présente, et dire **qui** il accepte en face.

```fortios
FGT-TREVAL # config user peer
FGT-TREVAL (peer) # edit "PAIR-KERMARIC"
new entry 'PAIR-KERMARIC' added
FGT-TREVAL (PAIR-KERMARIC) # set ca "CA_Cert_1"
FGT-TREVAL (PAIR-KERMARIC) # set cn "203.0.113.10"
FGT-TREVAL (PAIR-KERMARIC) # next
FGT-TREVAL (peer) # end
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-KERMARIC"
FGT-TREVAL (VPN-KERMARIC) # set authmethod signature
FGT-TREVAL (VPN-KERMARIC) # set certificate "FGT-VPN"
FGT-TREVAL (VPN-KERMARIC) # set peertype peer
FGT-TREVAL (VPN-KERMARIC) # set peer "PAIR-KERMARIC"
FGT-TREVAL (VPN-KERMARIC) # next
FGT-TREVAL (phase1-interface) # end
```

Le premier objet, le `user peer`, est celui que l'on oublie. Il dit : « le correspondant de ce tunnel doit présenter un certificat signé par `CA_Cert_1`, **et** au nom de `203.0.113.10` ».

::: question
Signé par notre autorité, ce n'est pas suffisant ?
:::

Avec `peertype any`, si, cela suffirait. Et c'est là le piège ! La passerelle de Brézac possède un certificat signé par la même autorité. Demain, le portable d'un commercial en aura peut-être un aussi. Tous seraient acceptés à la porte de Kermaric. Rappelez-vous la fin du chapitre précédent : l'identité d'abord, l'autorisation ensuite. Le `user peer` est notre autorisation.

```fortios
FGT-TREVAL # show vpn ipsec phase1-interface VPN-KERMARIC
config vpn ipsec phase1-interface
    edit "VPN-KERMARIC"
        set interface "wan1"
        set ike-version 2
        set remote-gw 203.0.113.10
        set peertype peer
        set peer "PAIR-KERMARIC"
        set authmethod signature
        set psksecret ENC AB0dGQwhJwA3Bh8QQVNAVVItc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11bGF0ZWQtc2VjcmV0Rm9ydGlPUy1zaW11
        set certificate "FGT-VPN"
        set proposal aes256-sha384
        set dhgrp 19
    next
end
```

La vieille clé est encore là, mais elle ne sert plus à rien : `authmethod signature` a pris sa place. Nous ferons le ménage quand tout marchera, pas avant.

Que se passe-t-il si l'on s'arrête en chemin ?

```ios
R-KERMARIC#clear crypto session
```

```powershell
PS C:\Users\User> ping -n 2 10.10.0.10
Pinging 10.10.0.10 with 32 bytes of data:
Request timed out.
Request timed out.

Ping statistics for 10.10.0.10:
    Packets: Sent = 2, Received = 0, Lost = 2 (100% loss),
```

Un côté montre une carte d'identité, l'autre attend un mot de passe. Aucune des deux méthodes n'est mauvaise, mais elles ne parlent pas de la même chose. Un changement de méthode d'authentification **coupe** le tunnel tant que les deux côtés n'ont pas basculé : prévoyez une fenêtre, prévenez les gens, et gardez un autre chemin pour administrer la machine d'en face.

### Kermaric change aussi

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto ikev2 profile PROFIL-TREVAL
R-KERMARIC(config-ikev2-profile)#no authentication local pre-share
R-KERMARIC(config-ikev2-profile)#no authentication remote pre-share
R-KERMARIC(config-ikev2-profile)#authentication local rsa-sig
R-KERMARIC(config-ikev2-profile)#authentication remote rsa-sig
R-KERMARIC(config-ikev2-profile)#no keyring local CLES
R-KERMARIC(config-ikev2-profile)#pki trustpoint MOULINS
R-KERMARIC(config-ikev2-profile)#end
*Dec 28 10:59:51.600: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#write memory
Building configuration...
[OK]
R-KERMARIC#show running-config | section ikev2 profile
crypto ikev2 profile PROFIL-TREVAL
 match identity remote address 203.0.113.2
 authentication local rsa-sig
 authentication remote rsa-sig
 pki trustpoint MOULINS
!
```

Quatre lignes disparaissent ou changent dans le profil du chapitre 8 :

- `authentication local rsa-sig` : je me présente avec une signature ;
- `authentication remote rsa-sig` : j'exige la même chose en face ;
- plus de `keyring` : il n'y a plus de clé partagée à chercher ;
- `pki trustpoint MOULINS` : pour signer et pour vérifier, sers-toi de **ce** point de confiance. Si vous ne le précisez pas, le routeur accepte tous ceux qu'il connaît, y compris ceux que le fabricant a installés pour ses propres besoins.

Et la ligne `match identity remote address 203.0.113.2` ? Elle n'a pas bougé, et elle joue ici le rôle du `user peer` : ce profil ne vaut que pour le correspondant qui se présente sous cette adresse.

Notez ce que nous n'avons **pas** touché : ni les propositions, ni la PFS, ni les sélecteurs, ni les routes, ni les politiques. L'authentification est une pièce à part du moteur. On la change sans démonter le reste.

On écoute, et on essaie :

```console
root@ecoute:~# tcpdump -i eth0 -n -w certificats.pcap host 203.0.113.2 and host 203.0.113.10 &
[1] 67
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```powershell
PS C:\Users\User> ping -n 2 10.10.0.10
Pinging 10.10.0.10 with 32 bytes of data:
Reply from 10.10.0.10: bytes=32 time<1ms TTL=126
Reply from 10.10.0.10: bytes=32 time<1ms TTL=126

Ping statistics for 10.10.0.10:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

Il ne se passe rien de spectaculaire, et c'est bien le but. Le routeur confirme :

```ios
R-KERMARIC#show crypto ikev2 sa
 IPv4 Crypto IKEv2  SA

Tunnel-id Local                 Remote                fvrf/ivrf            Status
1         203.0.113.10/500      203.0.113.2/500       none/none            READY
      Encr: AES-CBC, keysize: 256, PRF: SHA384, Hash: SHA384, DH Grp:19, Auth sign: RSA, Auth verify: RSA
      Life/Active Time: 86400/40 sec

 IPv6 Crypto IKEv2  SA
```

`Auth sign: RSA, Auth verify: RSA`. Au chapitre 8, au même endroit, il y avait `PSK` deux fois.

### Ce qui a changé sur le fil

```console
root@ecoute:~# kill %1
root@ecoute:~# 8 packets captured
8 packets received by filter
0 packets dropped by kernel
tcpdump -n -v -r certificats.pcap udp | grep -E 'proto|isakmp|v2e'
reading from file certificats.pcap, link-type EN10MB (Ethernet), snapshot length 262144
11:00:31.600620 IP (tos 0x0, ttl 63, id 43083, offset 0, flags [DF], proto UDP (17), length 269)
    203.0.113.10.500 > 203.0.113.2.500: isakmp 2.0 msgid 00000000: parent_sa ikev2_init[I]:
        (p: #1 protoid=isakmp transform=4 len=44
11:00:31.600630 IP (tos 0x0, ttl 63, id 30950, offset 0, flags [DF], proto UDP (17), length 269)
    203.0.113.2.500 > 203.0.113.10.500: isakmp 2.0 msgid 00000000: parent_sa ikev2_init[R]:
        (p: #1 protoid=isakmp transform=4 len=44
11:00:31.600662 IP (tos 0x0, ttl 63, id 43084, offset 0, flags [DF], proto UDP (17), length 1228)
    203.0.113.10.500 > 203.0.113.2.500: isakmp 2.0 msgid 00000001: child_sa  ikev2_auth[I]:
    (v2e: len=1168)
11:00:31.600704 IP (tos 0x0, ttl 63, id 30951, offset 0, flags [DF], proto UDP (17), length 1276)
    203.0.113.2.500 > 203.0.113.10.500: isakmp 2.0 msgid 00000001: child_sa  ikev2_auth[R]:
    (v2e: len=1216)
[1]+  Done                    tcpdump -i eth0 -n -w certificats.pcap host 203.0.113.2 and host 203.0.113.10
```

Toujours quatre messages : IKEv2 n'en demande pas un de plus. Mais regardez les tailles. Au chapitre 8, les deux `ikev2_auth` faisaient environ 250 octets. Les voici à plus de **1 200**, parce que chacun transporte maintenant un certificat complet et une signature.

::: info
Avec une clé de 4 096 bits et une autorité intermédiaire, ce message dépasse allègrement 1 500 octets, et il faut le couper en morceaux. Or certaines box jettent les fragments UDP. Résultat : `ikev2_init` passe, `ikev2_auth` disparaît, et cela ressemble à s'y méprendre au port 4500 bloqué du chapitre 16. IKEv2 a appris à découper **lui-même** ses messages pour éviter cela (RFC 7383, la « fragmentation IKE »). Si un tunnel marchait avec une clé et ne marche plus avec un certificat, pensez-y en premier.
:::

Et le certificat de Tréval, l'espion peut-il le lire au passage ? Non : en IKEv2, il voyage dans la partie chiffrée. `v2e`, rien d'autre.

### Le routeur a tenu sa promesse

Nous avions écrit `revocation-check crl`. A-t-il vraiment vérifié ?

```ios
R-KERMARIC#show crypto pki crls
CRL Issuer Name:
    C=FR,O=Les Moulins de Treval,CN=Moulins Root CA
LastUpdate: 10:57:43 GMT Dec 28 2026
NextUpdate: 10:57:43 GMT Jan 4 2027
Retrieved from CRL Distribution Point:
    http://203.0.113.22/moulins.crl
```

```console
root@srv-extranet:~# cat /var/log/nginx/access.log
203.0.113.2 - - [28/Dec/2026:10:57:43 +0000] "HEAD /moulins.crl HTTP/1.1" 200 0 "-" "curl/8.5.0"
203.0.113.10 - - [28/Dec/2026:11:00:31 +0000] "GET /moulins.crl HTTP/1.1" 200 677 "-" "-"
```

Les deux bouts de l'histoire. Pendant la négociation, au moment où il a reçu le certificat du FortiGate, le routeur a lu l'adresse écrite dedans, a téléchargé la liste, a vérifié sa signature, et n'y a pas trouvé le numéro `1000`. Tout cela entre deux messages, et le journal du serveur Web en garde la trace.

::: info
Vous voyez le cercle vicieux qui guette ? Si la liste était publiée sur un serveur **derrière** le tunnel, il faudrait le tunnel pour lire la liste, et la liste pour monter le tunnel. Une CRL se publie toujours dehors.
:::

Une vérification par acquit de conscience, car nous avons modifié un routeur qui sert à deux tunnels :

```powershell
PS C:\Users\User> ping -n 2 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Reply from 10.30.0.10: bytes=32 time<1ms TTL=62
Reply from 10.30.0.10: bytes=32 time<1ms TTL=62

Ping statistics for 10.30.0.10:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

Le tunnel avec Ancelin est toujours en clé pré-partagée, et il vit sa vie. Chaque correspondant a sa méthode.

Maintenant seulement, le ménage. Au revoir, `Froment-Dore-2406` :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#no crypto ikev2 keyring CLES
R-KERMARIC(config)#end
*Dec 28 11:02:31.700: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#write memory
Building configuration...
[OK]
R-KERMARIC#show running-config | include Froment
```

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-KERMARIC"
FGT-TREVAL (VPN-KERMARIC) # unset psksecret
FGT-TREVAL (VPN-KERMARIC) # next
FGT-TREVAL (phase1-interface) # end
FGT-TREVAL # show vpn ipsec phase1-interface VPN-KERMARIC
config vpn ipsec phase1-interface
    edit "VPN-KERMARIC"
        set interface "wan1"
        set ike-version 2
        set remote-gw 203.0.113.10
        set peertype peer
        set peer "PAIR-KERMARIC"
        set authmethod signature
        set certificate "FGT-VPN"
        set proposal aes256-sha384
        set dhgrp 19
    next
end
```

### Et le FortiGate, il vérifie ?

Non.

Je préfère le dire franchement, parce que l'interface ne le crie pas : un FortiGate n'ira pas lire la liste de lui-même. Il faut la lui déclarer.

```fortios
FGT-TREVAL # config vpn certificate crl
FGT-TREVAL (crl) # edit "MOULINS-CRL"
new entry 'MOULINS-CRL' added
FGT-TREVAL (MOULINS-CRL) # set http-url "http://203.0.113.22/moulins.crl"
FGT-TREVAL (MOULINS-CRL) # set update-interval 86400
FGT-TREVAL (MOULINS-CRL) # next
FGT-TREVAL (crl) # end
FGT-TREVAL # config vpn certificate setting
FGT-TREVAL (setting) # config crl-verification
FGT-TREVAL (crl-verification) # set leaf-crl-absence revoke
FGT-TREVAL (crl-verification) # set expiry revoke
FGT-TREVAL (crl-verification) # end
FGT-TREVAL (setting) # end
FGT-TREVAL # execute vpn certificate crl import auto MOULINS-CRL
```

La première partie donne l'adresse, la deuxième décide de ce que l'on fait quand la liste manque ou se périme. Le réglage d'usine est `ignore` : pas de liste, pas de question. Nous choisissons `revoke`, plus sévère, celui que le routeur de Kermaric applique déjà avec son `revocation-check crl`.

C'est un vrai choix, et il n'a pas de bonne réponse universelle :

| Si la liste est introuvable | Avantage | Inconvénient |
|---|---|---|
| on **laisse passer** | un serveur Web en panne ne coupe pas l'entreprise | un voleur n'a qu'à empêcher la lecture de la liste |
| on **refuse** | la révocation est réelle | le serveur Web devient aussi vital que la passerelle |

Nous avons choisi le refus, avec sept jours de marge. C'est un compromis raisonnable, à condition d'avoir pris au sérieux l'avertissement en rouge.

### La clé USB du marché

Samedi, dix heures. Gaspard vous appelle, et sa voix est un peu trop enjouée.

« Tu te souviens de la sauvegarde complète du FortiGate ? Celle avec la configuration et tout ? Je l'avais mise sur une clé USB, par prudence. Eh bien, je l'ai toujours. Enfin, quelqu'un l'a. Je l'ai perdue au marché. »

Une sauvegarde complète contient la clé privée. Peu importe qui l'a ramassée : cette clé est **compromise**, un point c'est tout. On fait opposition.

```console
root@srv-erp:~/pki# openssl ca -config ca.cnf -revoke emis/1000.pem -crl_reason keyCompromise
Using configuration from ca.cnf
Revoking Certificate 1000.
Database updated
root@srv-erp:~/pki# head -n 1 index.txt
R	290401104743Z	261228110331Z,keyCompromise	1000	unknown	/C=FR/ST=Bretagne/L=Treval/O=Les Moulins de Treval/OU=Informatique/CN=203.0.113.2
root@srv-erp:~/pki# ./publier-crl.sh
Using configuration from ca.cnf
root@srv-erp:~/pki# openssl crl -in moulins.crl -noout -text | sed -n "/Revoked Certificates/,/Signature/p"
Revoked Certificates:
    Serial Number: 1000
        Revocation Date: Dec 28 11:03:31 2026 GMT
        CRL entry extensions:
            X509v3 CRL Reason Code:
                Key Compromise
    Signature Algorithm: sha256WithRSAEncryption
```

Dans le registre, `V` est devenu `R`, avec la date et le motif. Et la nouvelle liste, publiée dans la foulée, contient le numéro `1000`. À Kermaric, on relance le tunnel pour voir la porte claquer :

```ios
R-KERMARIC#clear crypto session
R-KERMARIC#show crypto pki crls
CRL Issuer Name:
    C=FR,O=Les Moulins de Treval,CN=Moulins Root CA
LastUpdate: 10:57:43 GMT Dec 28 2026
NextUpdate: 10:57:43 GMT Jan 4 2027
Retrieved from CRL Distribution Point:
    http://203.0.113.22/moulins.crl
```

```powershell
PS C:\Users\User> ping -n 2 10.10.0.10
Pinging 10.10.0.10 with 32 bytes of data:
Reply from 10.10.0.10: bytes=32 time<1ms TTL=126
Reply from 10.10.0.10: bytes=32 time<1ms TTL=126

Ping statistics for 10.10.0.10:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

La porte n'a pas claqué du tout.

::: question
Mais… il est révoqué ! Le routeur vérifie la liste !
:::

Il vérifie **sa copie** de la liste. Regardez `LastUpdate` : c'est celle d'avant, et `NextUpdate` lui promet qu'elle reste bonne jusqu'à la semaine prochaine. Pourquoi irait-il en chercher une autre ?

Voilà le point faible de toutes les CRL, et il faut le connaître **avant** le jour du marché : entre l'annulation et le moment où tout le monde est au courant, il peut s'écouler toute la durée de vie de la liste. Sept jours de marge contre les pannes, ce sont aussi sept jours de sursis pour le voleur. Il existe un protocole, **OCSP**, où l'on demande « et celui-ci, là, maintenant ? » à chaque connexion. Il est plus réactif, et exige un serveur qui réponde toujours.

En situation d'urgence, on passe donc soi-même sur chaque équipement, et on jette l'ancienne copie :

```ios
R-KERMARIC#clear crypto pki crls
R-KERMARIC#clear crypto session
```

```powershell
PS C:\Users\User> ping -n 2 10.10.0.10
Pinging 10.10.0.10 with 32 bytes of data:
Request timed out.
Request timed out.

Ping statistics for 10.10.0.10:
    Packets: Sent = 2, Received = 0, Lost = 2 (100% loss),
```

```ios
R-KERMARIC#show logging | include PKI|CRYPTO
*Dec 28 08:16:02.613: %CRYPTO-6-IKMP_MODE_FAILURE: Processing of Informational mode failed with peer at 203.0.113.14
*Dec 28 08:19:06.613: %CRYPTO-6-IKMP_MODE_FAILURE: Processing of Aggressive mode failed with peer at 203.0.113.14
*Dec 28 08:19:07.613: %CRYPTO-6-IKMP_MODE_FAILURE: Processing of Aggressive mode failed with peer at 203.0.113.14
*Dec 28 08:21:09.113: %CRYPTO-6-IKMP_MODE_FAILURE: Processing of Informational mode failed with peer at 203.0.113.14
*Dec 28 08:21:13.113: %CRYPTO-6-IKMP_MODE_FAILURE: Processing of Informational mode failed with peer at 203.0.113.14
*Dec 28 08:34:55.314: %CRYPTO-6-IKMP_MODE_FAILURE: Processing of Quick mode failed with peer at 203.0.113.14
*Dec 28 08:34:56.314: %CRYPTO-6-IKMP_MODE_FAILURE: Processing of Quick mode failed with peer at 203.0.113.14
*Dec 28 08:57:04.615: %CRYPTO-4-IKE_DPD_TIMEOUT: DPD: peer 203.0.113.14 declared dead
*Dec 28 11:04:51.901: %PKI-3-CERTIFICATE_REVOKED: Certificate chain validation has failed. The certificate (SN: 1000) is revoked
*Dec 28 11:04:51.901: %CRYPTO-5-IKMP_INVAL_CERT: Certificate received from 203.0.113.2 is bad: certificate invalid
*Dec 28 11:04:55.901: %PKI-3-CERTIFICATE_REVOKED: Certificate chain validation has failed. The certificate (SN: 1000) is revoked
*Dec 28 11:04:55.901: %CRYPTO-5-IKMP_INVAL_CERT: Certificate received from 203.0.113.2 is bad: certificate invalid
```

`Certificate chain validation has failed. The certificate (SN: 1000) is revoked`. Un message rare et précieux : complet, exact, avec le numéro de série. Savourez, ils ne sont pas tous comme cela.

::: warning
Remarquez aussi la première commande de cette séquence. Un tunnel **déjà monté** n'est pas coupé par une révocation : on ne redemande pas les papiers de quelqu'un qui est déjà à table. Annuler un certificat empêche la **prochaine** authentification. Pour mettre quelqu'un dehors tout de suite, il faut annuler **et** couper.
:::

### Refaire les papiers

Un certificat révoqué ne se répare pas, et sa clé ne doit plus jamais servir. On en fabrique une **nouvelle** :

```fortios
FGT-TREVAL # execute vpn certificate local generate rsa FGT-VPN-2 2048 203.0.113.2 FR Bretagne Treval "Les Moulins de Treval" Informatique
FGT-TREVAL # execute vpn certificate local export tftp FGT-VPN-2 csr FGT-VPN-2.csr 10.10.0.20
```

```console
root@srv-erp:~/pki# openssl ca -config ca.cnf -batch -notext -in /srv/tftp/FGT-VPN-2.csr -out /srv/tftp/FGT-VPN-2.crt 2> /dev/null
root@srv-erp:~/pki# cut -c 1-60 index.txt
R	290401104743Z	261228110331Z,keyCompromise	1000	unknown	/C=
V	290401105143Z		1001	unknown	/C=FR/O=Les Moulins de Treval/
V	290401105603Z		1002	unknown	/C=FR/O=Les Moulins de Treval/
V	290401110559Z		1003	unknown	/C=FR/ST=Bretagne/L=Treval/O=L
```

```fortios
FGT-TREVAL # execute vpn certificate local import tftp FGT-VPN-2.crt 10.10.0.20
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-KERMARIC"
FGT-TREVAL (VPN-KERMARIC) # set certificate "FGT-VPN-2"
FGT-TREVAL (VPN-KERMARIC) # next
FGT-TREVAL (phase1-interface) # end
FGT-TREVAL # config vpn certificate local
FGT-TREVAL (local) # delete "FGT-VPN"
FGT-TREVAL (local) # end
```

```powershell
PS C:\Users\User> ping -n 2 10.10.0.10
Pinging 10.10.0.10 with 32 bytes of data:
Reply from 10.10.0.10: bytes=32 time<1ms TTL=126
Reply from 10.10.0.10: bytes=32 time<1ms TTL=126

Ping statistics for 10.10.0.10:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

Kermaric n'a rien eu à faire. Rien. Pas une ligne de configuration, pas un coup de fil : le nouveau certificat porte le même nom, il est signé par la même autorité, il est accepté. Refaites la même scène avec une clé pré-partagée perdue au marché : il aurait fallu choisir une nouvelle clé, la transmettre par un chemin sûr, et modifier les deux côtés en même temps.

C'est pour ce moment précis que l'on se donne la peine d'installer une autorité.

::: info
Le renouvellement **normal**, celui de 2029, est encore plus doux : on installe le nouveau certificat à côté de l'ancien, quelques semaines avant l'échéance, on change `set certificate`, et l'on supprime l'ancien quand tout va bien. Aucune coupure, aucune urgence, à la seule condition d'y avoir pensé.
:::

### Exercez-vous

Brézac a ses papiers depuis le chapitre précédent, rangés dans `/etc/ipsec.d`. À vous de les lui faire porter.

### Exercice : Brézac, et le doigt de Gaspard

1. Passez le tunnel entre Tréval et Brézac en certificats : le FortiGate d'abord, strongSwan ensuite. Pour ce dernier, trois mots suffisent : `authby=pubkey`, `leftcert` et `rightid`. Et une ligne `: RSA` dans `/etc/ipsec.secrets`.
2. Quand tout marche, Gaspard, plein de remords, tient à vous aider. Il veut « finir de révoquer l'ancien ». Tapez sa contribution sans la commenter :

```console
root@srv-erp:~/pki# openssl ca -config ca.cnf -revoke emis/1002.pem
Using configuration from ca.cnf
Revoking Certificate 1002.
Database updated
root@srv-erp:~/pki# ./publier-crl.sh
Using configuration from ca.cnf
```

```fortios
FGT-TREVAL # execute vpn certificate crl import auto MOULINS-CRL
```

Au moulin de Brézac, on relance la machine :

```console
root@gw-brezac:/etc/ipsec.d# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
root@gw-brezac:/etc/ipsec.d# ipsec up treval | tail -n 4
authentication of 'C=FR, O=Les Moulins de Treval, CN=203.0.113.18' (myself) with RSA signature successful
establishing CHILD_SA treval{2} reqid 1
received AUTHENTICATION_FAILED notify error
establishing connection 'treval' failed
```

3. De quel côté vient le refus ? Pour quelle raison ? Prouvez-le.
4. Peut-on « dé-révoquer » ? Réparez, sans fabriquer de nouvelle clé. Avez-vous le droit ?

#### Correction

**1.** Côté Tréval, la même recette que pour Kermaric, avec un second `user peer` et le **nouveau** certificat :

```fortios
FGT-TREVAL # config user peer
FGT-TREVAL (peer) # edit "PAIR-BREZAC"
new entry 'PAIR-BREZAC' added
FGT-TREVAL (PAIR-BREZAC) # set ca "CA_Cert_1"
FGT-TREVAL (PAIR-BREZAC) # set cn "203.0.113.18"
FGT-TREVAL (PAIR-BREZAC) # next
FGT-TREVAL (peer) # end
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-BREZAC"
FGT-TREVAL (VPN-BREZAC) # set authmethod signature
FGT-TREVAL (VPN-BREZAC) # set certificate "FGT-VPN-2"
FGT-TREVAL (VPN-BREZAC) # set peertype peer
FGT-TREVAL (VPN-BREZAC) # set peer "PAIR-BREZAC"
FGT-TREVAL (VPN-BREZAC) # unset psksecret
FGT-TREVAL (VPN-BREZAC) # next
FGT-TREVAL (phase1-interface) # end
```

Côté Brézac :

```console
root@gw-brezac:/etc/ipsec.d# sed -i 's/authby=secret/authby=pubkey/' /etc/ipsec.conf
root@gw-brezac:/etc/ipsec.d# cat >> /etc/ipsec.conf <<'EOF'
    leftcert=brezac.crt
    rightid="C=FR, ST=*, L=*, O=Les Moulins de Treval, OU=*, CN=203.0.113.2"
EOF
root@gw-brezac:/etc/ipsec.d# echo ': RSA brezac.key' > /etc/ipsec.secrets
root@gw-brezac:/etc/ipsec.d# cat /etc/ipsec.conf
conn treval
    keyexchange=ikev2
    authby=pubkey
    left=203.0.113.18
    leftsubnet=10.40.0.0/24
    right=203.0.113.2
    rightsubnet=10.10.0.0/24
    ike=aes256-sha256-modp2048!
    esp=aes256-sha256-modp2048!
    auto=route
    dpdaction=restart
    dpddelay=10s
    leftcert=brezac.crt
    rightid="C=FR, ST=*, L=*, O=Les Moulins de Treval, OU=*, CN=203.0.113.2"
```

`leftcert` désigne le fichier dans `certs/`, et `: RSA` sa clé privée dans `private/`. `rightid` est le pendant du `user peer` : c'est le nom complet que le certificat d'en face doit porter. Les étoiles acceptent n'importe quelle valeur, mais l'organisation et l'adresse sont exigées.

```console
root@gw-brezac:/etc/ipsec.d# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
root@gw-brezac:/etc/ipsec.d# ipsec up treval
initiating IKE_SA treval[1] to 203.0.113.2
selected proposal: IKE:AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_2048
authentication of 'C=FR, O=Les Moulins de Treval, CN=203.0.113.18' (myself) with RSA signature successful
establishing CHILD_SA treval{2} reqid 1
received end entity cert "C=FR, ST=Bretagne, L=Treval, O=Les Moulins de Treval, OU=Informatique, CN=203.0.113.2"
  using certificate "C=FR, ST=Bretagne, L=Treval, O=Les Moulins de Treval, OU=Informatique, CN=203.0.113.2"
  using trusted ca certificate "C=FR, O=Les Moulins de Treval, CN=Moulins Root CA"
checking certificate status of "C=FR, ST=Bretagne, L=Treval, O=Les Moulins de Treval, OU=Informatique, CN=203.0.113.2"
certificate status is not available
  reached self-signed root ca with a path length of 0
authentication of 'C=FR, ST=Bretagne, L=Treval, O=Les Moulins de Treval, OU=Informatique, CN=203.0.113.2' with RSA signature successful
IKE_SA treval[1] established between 203.0.113.18[C=FR, O=Les Moulins de Treval, CN=203.0.113.18]...203.0.113.2[C=FR, ST=Bretagne, L=Treval, O=Les Moulins de Treval, OU=Informatique, CN=203.0.113.2]
scheduling reauthentication in 9836s
maximum IKE_SA lifetime 10376s
selected proposal: ESP:AES_CBC_256/HMAC_SHA2_256_128/NO_EXT_SEQ
CHILD_SA treval{2} established with SPIs 618e4f6d_i 0be7b204_o and TS 10.40.0.0/24 === 10.10.0.0/24
connection 'treval' established successfully
```

`authentication of … with RSA signature successful`, dans les deux sens.

**3.** Le message `received AUTHENTICATION_FAILED` dit que c'est **l'autre côté** qui a refusé : Brézac a présenté ses papiers, Tréval les a rejetés. Par politesse, ou par prudence, on ne donne jamais la raison à celui que l'on refuse. Il faut donc aller la lire à la source, dans le journal du FortiGate :

```fortios
FGT-TREVAL # execute log filter reset
FGT-TREVAL # execute log filter category event
FGT-TREVAL # execute log filter field subtype vpn
FGT-TREVAL # execute log filter field action negotiate
FGT-TREVAL # execute log filter view-lines 200
FGT-TREVAL # execute log display | grep revoked
67: date=2026-12-28 time=12:08:40 eventtime=1798456120052616200 logid="0101037124" type="event" subtype="vpn" level="error" vd="root" devname="FGT-TREVAL" devid="FGVMEV0000278553" logdesc="IPsec phase 1 error" msg="IPsec phase 1 error" action="negotiate" remip=203.0.113.18 locip=203.0.113.2 remport=500 locport=500 outintf="wan1" cookies="16eb71a020111ff3/7cc9e09cd8d6df1b" user="N/A" group="N/A" xauthuser="N/A" xauthgroup="N/A" assignip=N/A vpntunnel="VPN-BREZAC" status="negotiate_error" reason="Certificate revoked"
```

`vpntunnel="VPN-BREZAC"`, et tout à la fin de la ligne, `Certificate revoked`. Reste à savoir lequel, et le registre de l'autorité répond :

```console
root@srv-erp:~/pki# cut -c 1-60 index.txt
R	290401104743Z	261228110331Z,keyCompromise	1000	unknown	/C=
V	290401105143Z		1001	unknown	/C=FR/O=Les Moulins de Treval/
R	290401105603Z	261228110800Z	1002	unknown	/C=FR/O=Les Mouli
V	290401110559Z		1003	unknown	/C=FR/ST=Bretagne/L=Treval/O=L
root@srv-erp:~/pki# openssl crl -in moulins.crl -noout -text | grep Serial
    Serial Number: 1000
    Serial Number: 1002
```

`1002`, révoqué : le certificat de Brézac. Gaspard voulait annuler celui du FortiGate, il s'est trompé de numéro. Et comme le FortiGate a relu la liste, il applique la consigne à la lettre.

**4.** Non, on ne ressuscite pas un certificat. Les correspondants qui ont lu la liste ont peut-être déjà pris leurs dispositions, et une annulation que l'on peut annuler ne vaudrait plus rien. On en délivre un **nouveau**.

En revanche, la **clé** de Brézac n'a jamais fui : seul son numéro a été annulé, par erreur. Nous avons donc le droit de signer une deuxième fois la même demande, `demande-2.csr`, que nous avions gardée :

```console
root@srv-erp:~/pki# openssl ca -config ca.cnf -batch -notext -in demande-2.csr -out brezac.crt 2> /dev/null
root@srv-erp:~/pki# openssl x509 -in brezac.crt -noout -serial -subject
serial=1004
subject=C = FR, O = Les Moulins de Treval, CN = 203.0.113.18
root@srv-erp:~/pki# curl -s -T brezac.crt $CASIER/
```

```console
root@gw-brezac:/etc/ipsec.d# curl -s $CASIER/brezac.crt -o certs/brezac.crt
root@gw-brezac:/etc/ipsec.d# openssl verify -CAfile cacerts/moulins-ca.crt certs/brezac.crt
certs/brezac.crt: OK
root@gw-brezac:/etc/ipsec.d# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
root@gw-brezac:/etc/ipsec.d# ipsec up treval | tail -n 1
connection 'treval' established successfully
```

```console
root@srv-labo:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.
64 bytes from 10.10.0.20: icmp_seq=1 ttl=62 time=0.018 ms
64 bytes from 10.10.0.20: icmp_seq=2 ttl=62 time=0.017 ms

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.017/0.017/0.018/0.000 ms
```

Un registre de cinq lignes, deux annulées, trois valides. Si la clé avait fui, il aurait fallu tout reprendre depuis `openssl req`. Retenez la différence : on renouvelle un **certificat** quand on a perdu confiance dans le papier, on change la **clé** quand on a perdu confiance dans le secret.

::: summary
- Passer aux certificats ne change **que** l'authentification : `authmethod signature` chez Fortinet, `rsa-sig` et `pki trustpoint` chez Cisco, `authby=pubkey` chez strongSwan.
- « Signé par mon autorité » ne suffit pas : exigez aussi le **nom** (`user peer`, `match identity`, `rightid`).
- Les messages `ikev2_auth` grossissent beaucoup : gare aux fragments.
- Une **CRL** est une liste signée et datée des certificats annulés. Elle se publie dehors, en DER, automatiquement, avec de la marge.
- Cisco la télécharge à l'adresse écrite dans le certificat ; le FortiGate attend qu'on la lui déclare.
- Une révocation n'est vue qu'à la lecture de la **prochaine** liste, et ne coupe pas un tunnel déjà monté.
- `AUTHENTICATION_FAILED` reçu : la raison est dans le journal de l'**autre** côté.
- Clé compromise : nouvelle clé. Certificat annulé par erreur : nouvelle signature.
:::

Deux tunnels sur quatre n'ont plus aucun secret partagé. Et surtout, le FortiGate possède désormais un certificat que n'importe quel client, même un portable sous Windows au fond d'un hôtel, peut vérifier. Solène attend depuis deux chapitres. Allons la chercher.

# Partie 8 : Faire vivre une PKI {.part}

::: part-intro
Tout marche. C'est le moment le plus dangereux. Une PKI ne meurt presque jamais d'une attaque : elle meurt un dimanche matin, d'une date que tout le monde avait oubliée. Dans cette dernière partie, nous comptons ce que nous avons, nous confions le renouvellement à un robot, nous mettons les clés à l'abri, et nous regardons comment de vraies autorités sont tombées. Puis Blanche vous appellera une dernière fois.
:::

## Les dates qui tuent

Dimanche, sept heures. Une cliente écrit à Inès : « votre site est piraté, mon navigateur m'interdit d'entrer ». Le site n'est pas piraté. Son certificat a expiré à minuit.

Rien n'est tombé en panne. Aucun disque n'a lâché, personne n'a rien touché. **C'est justement parce que personne n'a rien touché.**

### Une panne écrite d'avance

L'expiration est une panne curieuse : on en connaît la date et l'heure à la seconde près, des mois à l'avance, et elle surprend tout le monde quand même. Trois raisons :

- celui qui a installé le certificat est parti, ou l'a oublié ;
- le rappel arrive par courriel, dans une boîte que personne n'ouvre ;
- **on ne savait même pas que ce certificat existait.**

La troisième est la pire. On ne renouvelle que ce que l'on connaît.

::: info
En 2017, l'entreprise américaine Equifax s'est fait voler les données de plus de cent quarante millions de personnes. Elle possédait pourtant un appareil chargé d'inspecter le trafic chiffré. Le certificat de cet appareil avait expiré depuis longtemps : il laissait tout passer sans regarder. Dix-neuf mois, selon l'enquête du Congrès américain. Le 29 juillet, quelqu'un l'a enfin remplacé, et un trafic suspect est apparu à l'écran aussitôt. Plus de trois cents autres certificats de la maison étaient périmés, eux aussi.
:::

### Le premier inventaire : le registre

Commençons par ce que nous avons signé nous-mêmes. Tout est dans `index.txt`, mais ses dates sont écrites pour les machines. Un petit script les remet d'aplomb, et ne garde que les certificats valides (`V`) :

```console
root@srv-ac:~/releve# cat > /usr/local/sbin/echeances <<'FIN'
#!/bin/bash
awk -F'\t' '$1 == "V" { d = $2; if (length(d) == 13) d = "20" d
  print substr(d,1,4) "-" substr(d,5,2) "-" substr(d,7,2), $6 }' "$1" | sort
FIN
root@srv-ac:~/releve# chmod 755 /usr/local/sbin/echeances
root@srv-ac:~/releve# cd /root/emettrice
root@srv-ac:~/emettrice# echeances index.txt
2027-02-04 /C=FR/O=Fruitiere de Combelune/CN=Combelune OCSP E1
2027-04-05 /C=FR/O=Fruitiere de Combelune/CN=Anselme Vuillet
2027-04-05 /C=FR/O=Fruitiere de Combelune/CN=artisans.combelune.example
2027-04-05 /C=FR/O=Fruitiere de Combelune/CN=boutique.combelune.example
2028-01-05 /C=FR/O=Fruitiere de Combelune/CN=Blanche Perrodin
2028-01-05 /C=FR/O=Fruitiere de Combelune/CN=Combelune Horodatage
2028-01-05 /C=FR/O=Fruitiere de Combelune/CN=Ines
2028-01-05 /C=FR/O=Fruitiere de Combelune/CN=r-combelune.combelune.example
```

Regardez la première ligne. Le certificat du **répondeur OCSP**, celui du chapitre 24, meurt avant tous les autres. Nous lui avions donné trente jours. L'auriez-vous deviné ?

Le jour de sa mort, la boutique marchera toujours. Mais plus personne ne croira nos réponses « ce certificat est bon ». Notez la date, nous la réglerons au chapitre 37.

E1 n'est pas seule. La racine tient ses propres registres, à la cave :

```console
root@ac-racine:~/racine2# for d in racine racine2; do echo "== $d"; cut -f 1,2,6 /root/$d/index.txt; done
== racine
V	320104080003Z	/C=FR/O=Fruitiere de Combelune/CN=Combelune Emettrice E1
V	290104080206Z	/C=FR/O=Fruitiere de Combelune/CN=Combelune Alpage A1
V	320104080207Z	/C=FR/O=Fruitiere de Combelune/CN=Combelune Racine R2
== racine2
V	320104080207Z	/C=FR/O=Fruitiere de Combelune/CN=Combelune Emettrice E1
V	320104170314Z	/C=FR/O=Fruitiere de Combelune/CN=Combelune Windows W1
```

### Le deuxième inventaire : le réseau

Le registre dit ce que nous avons **signé**. Il ne dit ni où c'est installé, ni ce que les autres ont apporté : l'imprimante avec son certificat d'usine, le boîtier du prestataire, le serveur monté « juste pour un test ».

Pour ceux-là, on ouvre les yeux. Qui, dans la maison, répond sur un port où l'on parle d'ordinaire TLS ?

```console
root@pc-admin:~/atelier# nmap -p 443,636,8443 --open 192.168.60.0/24
Starting Nmap 7.94 ( https://nmap.org ) at 2027-01-05 17:03 UTC
Nmap scan report for 192.168.60.1
Host is up (0.000030s latency).
All 3 scanned ports on 192.168.60.1 are in ignored states.
Not shown: 3 closed tcp ports (reset)

Nmap scan report for 192.168.60.2
Host is up (0.000053s latency).
All 3 scanned ports on 192.168.60.2 are in ignored states.
Not shown: 3 closed tcp ports (reset)

Nmap scan report for 192.168.60.10
Host is up (0.000061s latency).
All 3 scanned ports on 192.168.60.10 are in ignored states.
Not shown: 3 closed tcp ports (reset)

Nmap scan report for 192.168.60.20
Host is up (0.000063s latency).
Not shown: 2 closed tcp ports (reset)
PORT    STATE SERVICE
443/tcp open  https

Nmap scan report for 192.168.60.30
Host is up (0.000069s latency).
Not shown: 2 filtered tcp ports (no-response)
PORT    STATE SERVICE
636/tcp open  ldapssl

Nmap done: 256 IP addresses (5 hosts up) scanned in 8.10 seconds
```

Puis on demande à chaque porte de montrer sa carte. Peu importe qui l'a posée là :

```console
root@pc-admin:~/atelier# for nom in boutique artisans; do
  openssl s_client -connect $nom.combelune.example:443 -servername $nom.combelune.example < /dev/null 2> /dev/null |
    openssl x509 -noout -subject -enddate
done
subject=C = FR, O = Fruitiere de Combelune, CN = boutique.combelune.example
notAfter=Apr  5 08:00:03 2027 GMT
subject=C = FR, O = Fruitiere de Combelune, CN = artisans.combelune.example
notAfter=Apr  5 08:00:03 2027 GMT
```

::: warning
On ne balaie que **son** réseau, avec l'accord de celui qui en répond. Le même geste chez le voisin s'appelle une intrusion.
:::

### Une question à laquelle on répond par oui ou non

Lire des dates, un humain le fait bien une fois. Pas tous les matins. OpenSSL possède une option faite pour les scripts :

```console
root@srv-ac:~/emettrice# openssl x509 -in ocsp.crt -noout -checkend $((7 * 86400)); echo "code $?"
Certificate will not expire
code 0
root@srv-ac:~/emettrice# openssl x509 -in ocsp.crt -noout -checkend $((45 * 86400)); echo "code $?"
Certificate will expire
code 1
```

`-checkend` compte en secondes : « ce certificat sera-t-il mort dans sept jours ? ». Non : code 0. « Et dans quarante-cinq ? » Oui : code 1. Le script n'a rien à lire, il regarde le code.

### Le veilleur

```console
root@srv-ac:~/emettrice# cat > /usr/local/sbin/veilleur <<'FIN'
#!/bin/bash
LIMITE=$(( $1 * 86400 ))
cd /root/emettrice
for nom in boutique artisans; do
  hote=$nom.combelune.example
  openssl s_client -connect $hote:443 -servername $hote < /dev/null 2> /dev/null |
    openssl x509 -out /tmp/vu.crt 2> /dev/null || { echo "ALERTE $hote ne repond pas"; continue; }
  openssl x509 -in /tmp/vu.crt -noout -checkend $LIMITE > /dev/null ||
    echo "ALERTE $hote : $(openssl x509 -in /tmp/vu.crt -noout -enddate)"
done
for c in emettrice.crt ocsp.crt; do
  openssl x509 -in $c -noout -checkend $LIMITE > /dev/null ||
    echo "ALERTE $c : $(openssl x509 -in $c -noout -enddate)"
done
liste=$(curl -sf http://pki.combelune.example/emettrice-e1.crl | openssl crl -inform DER -noout -nextupdate)
[ "$(date -d "${liste#*=}" +%s)" -gt $(( $(date +%s) + 2 * 86400 )) ] || echo "ALERTE liste de revocation"
echo "$liste"
FIN
root@srv-ac:~/emettrice# chmod 755 /usr/local/sbin/veilleur
root@srv-ac:~/emettrice# veilleur 45
ALERTE ocsp.crt : notAfter=Feb  4 08:02:06 2027 GMT
nextUpdate=Jan 12 17:02:10 2027 GMT
```

Trois choses méritent qu'on s'y arrête.

**Il interroge le serveur, pas le fichier.** C'est l'erreur classique : le fichier a été remplacé, personne n'a rechargé Nginx, et le serveur montre encore l'ancien. Le seul certificat qui compte est celui que reçoit le client.

**Un serveur muet est une alerte.** Un veilleur qui ne dit rien quand il ne peut pas vérifier est pire que pas de veilleur du tout.

**Il surveille aussi la liste de révocation**, et de la même façon : il va la chercher à son adresse publique, comme un client. Une liste toute fraîche dans `/root/emettrice` ne sert à rien si la vitrine montre encore celle de la semaine dernière. À moins de deux jours de sa fin, il crie. Souvenez-vous du chapitre 26 : une liste périmée chez un portier sévère, et plus personne n'entre.

Il ne reste qu'à le réveiller tous les matins :

```console
root@srv-ac:~/emettrice# echo "0 7 * * * root /usr/local/sbin/veilleur 45 | logger -t certificats" > /etc/cron.d/veilleur
root@srv-ac:~/emettrice# chmod 644 /etc/cron.d/veilleur
root@srv-ac:~/emettrice# cat /etc/cron.d/veilleur
0 7 * * * root /usr/local/sbin/veilleur 45 | logger -t certificats
```

::: info
Dans une vraie maison, l'alerte partirait vers l'outil de supervision, qui sait réveiller quelqu'un. L'important n'est pas l'outil : c'est qu'un **humain nommé** reçoive le message, et qu'un second le reçoive quand le premier est en congé.
:::

### Deux seuils, pas un

Avec un seul seuil, on s'habitue. « Oui, il dit ça depuis trois semaines. » Prenez-en deux :

| Reste | Ce que cela veut dire | Qui agit |
|---|---|---|
| un tiers de la vie | c'est l'heure de renouveler | le robot (chapitre 37) |
| un sixième de la vie | le robot aurait déjà dû le faire | **un humain, aujourd'hui** |

On compte en fraction de vie, pas en jours. « Trente jours » a du sens pour un certificat d'un an. Pour un certificat de trente jours, c'est une alarme qui sonne sans arrêt.

Notre `45` est généreux, et c'est voulu : aujourd'hui, nos certificats de quatre-vingt-dix jours sont renouvelés à la main, et un humain a besoin de temps. Dès que le robot s'en chargera, avec des certificats plus courts, il faudra le baisser. Nous le ferons au chapitre 37, et je vous conseille de l'écrire quelque part : c'est typiquement ce que l'on oublie.

::: audit
- Existe-t-il **une** liste de tous les certificats, avec pour chacun : où il est, qui en répond, qui l'a signé, quand il meurt ?
- Comment découvre-t-on ceux que personne n'a déclarés ?
- La surveillance interroge-t-elle les **serveurs** ou seulement les fichiers ?
- Surveille-t-on aussi l'autorité, les répondeurs, les listes de révocation, et les ancres ?
- Quand l'alerte a-t-elle sonné pour la dernière fois ? Qui a répondu ?
:::

::: question
À vous de jouer. Le veilleur est installé sur `SRV-AC`. Un vendredi, `SRV-AC` tombe en panne. Que se passe-t-il pour l'alerte du lundi ?
:::

Il n'y en a pas. Et le silence ressemble exactement à une bonne nouvelle. On surveille donc aussi le surveillant : il envoie un « tout va bien » chaque matin, et c'est **l'absence** de ce message qui alarme.

::: summary
- L'expiration est une panne dont on connaît la date. On la rate parce qu'on ne sait pas que le certificat existe.
- Deux inventaires se complètent : le **registre** (ce que l'on a signé) et le **réseau** (ce qui répond).
- `-checkend SECONDES` répond par un code de retour.
- On surveille ce que le serveur **montre**, pas ce que contient le fichier.
- Listes de révocation, répondeur OCSP et autorités expirent aussi.
:::

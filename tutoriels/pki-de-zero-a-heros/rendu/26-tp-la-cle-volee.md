## TP : la clé volée

Mardi, 9 h 40. Le téléphone sonne. C'est Anselme, sur un quai de gare.

« On m'a pris mon sac. Dans le train. Il y avait le portable. »

Un silence.

« Et sur le portable, il y avait ton fichier, là, le `.p12`. Je sais que tu avais dit de l'effacer. »

Un autre silence.

« Le mot de passe est sur une étiquette. Collée dessus. »

### L'énoncé

Vous êtes devant votre écran. Avant de lire la suite, prenez une feuille et écrivez :

1. Que peut faire le voleur, **maintenant**, avec ce qu'il a ?
2. Dans quel **ordre** agissez-vous ? Il y a au moins cinq gestes.
3. Comment **prouvez**-vous, à la fin, que la porte est fermée ?
4. Comment Anselme travaille-t-il cet après-midi ?

Puis essayez dans le laboratoire. Pour jouer honnêtement, il faut un voleur : on sort le `.p12` du poste, et on le confie au Faussaire.

```console
root@pc-admin:~/atelier# base64 -w 64 anselme.p12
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
```

::: warning
C'est le seul moment de ce cours où nous copions un secret d'une machine à l'autre, exprès, chez l'ennemi. Il fallait bien un méchant.
:::

### Il est entré

```console
root@pc-faussaire:/var/www/html# base64 -d > /root/butin.p12 <<'FIN'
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
FIN
root@pc-faussaire:/var/www/html# curl -s -k --cert-type P12 --cert /root/butin.p12:Cuivre-et-epicea-1904 https://artisans.combelune.example/
Bonjour CN=Anselme Vuillet,O=Fruitiere de Combelune,C=FR
```

`Bonjour Anselme`. Le portier a fait son travail : la carte est vraie, et le visiteur prouve qu'il en a la clé. Rien ne permet de voir que ce n'est pas lui. Voilà la réponse à la première question : **le voleur est Anselme**, partout où cette carte ouvre.

### Premier geste : révoquer

Pas « demander à Anselme s'il est sûr ». Pas « attendre qu'il ait fouillé la consigne ». On révoque. Si le sac réapparaît, on aura perdu dix minutes.

Mais quel certificat ? Celui du voleur, dont nous n'avons pas de copie sous la main ? Le registre a tout gardé :

```console
root@srv-ac:~/emettrice# grep "^V.*Anselme" index.txt
V	270405080004Z		4A4B0976758FBB4FA116E88FBB90666CCE1E7C61	unknown	/C=FR/O=Fruitiere de Combelune/CN=Anselme Vuillet
root@srv-ac:~/emettrice# ls emis | head -n 3
01C84132AE3B098D7E030A09A461D7F0864BCDF4.pem
096DB768B20FD24E77438F60C093FC926D48A27B.pem
108817D09D71E09D1080EDB28D2ADF759DCA8CB8.pem
```

Le numéro de série est dans `index.txt`, et le certificat lui-même dans `emis/`, sous ce numéro. C'est exactement pour ce mardi que `openssl ca` les conserve.

```console
root@srv-ac:~/emettrice# serie=$(awk -F'\t' '/^V.*Anselme/ { print $4 }' index.txt)
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -passin file:private/phrase -revoke emis/$serie.pem -crl_reason keyCompromise
Using configuration from emettrice.cnf
Revoking Certificate 4A4B0976758FBB4FA116E88FBB90666CCE1E7C61.
Database updated
root@srv-ac:~/emettrice# publier-crl
crlNumber=0x05
nextUpdate=Jan 12 08:02:06 2027 GMT
```

Raison : `keyCompromise`. Et, dans la foulée, la publication. Le script du chapitre 23 nous fait gagner de précieuses minutes. Le répondeur OCSP, lui, est déjà au courant.

### Deuxième geste : vérifier

Fini ? Un bon réflexe : essayer à la place du voleur.

```console
root@pc-faussaire:/var/www/html# curl -s -k --cert-type P12 --cert /root/butin.p12:Cuivre-et-epicea-1904 https://artisans.combelune.example/
Bonjour CN=Anselme Vuillet,O=Fruitiere de Combelune,C=FR
```

`Bonjour`.

::: question
Mais… nous avons révoqué ! Nous avons publié !
:::

Oui. Et le portier n'a **rien demandé à personne**. Relisez la configuration du chapitre 21 : les autorités acceptées, la profondeur, et c'est tout. Nginx ne télécharge pas les CRL et ne vous prévient pas qu'il ne vérifie pas. Notre serveur était dans cet état depuis le premier jour. Sans l'étiquette d'Anselme, nous ne l'aurions jamais su.

::: remember
Une révocation que personne ne vérifie n'existe pas. Testez-la **avant** d'en avoir besoin : émettez une carte pour rien, révoquez-la, et essayez d'entrer.
:::

### Troisième geste : que le portier lise la liste

Il faut un script qui va chercher les deux listes, les vérifie, les met bout à bout, et recharge Nginx. Et une ligne dans la configuration :

```console
root@srv-web:~/tls# cat > /usr/local/sbin/rafraichir-crl <<'FIN'
#!/bin/bash
set -e
cd /etc/nginx/tls
for nom in emettrice-e1 racine-r1; do
  curl -sf http://pki.combelune.example/$nom.crl | openssl crl -inform DER -out $nom.crl
  openssl crl -in $nom.crl -noout -CAfile chaine-clients.pem 2> /dev/null
done
cat emettrice-e1.crl racine-r1.crl > revoques.pem
nginx -t 2> /dev/null
systemctl reload nginx
FIN
root@srv-web:~/tls# chmod 700 /usr/local/sbin/rafraichir-crl
root@srv-web:~/tls# sed -i '/ssl_verify_depth/a\    ssl_crl                /etc/nginx/tls/revoques.pem;\
    error_log              /var/log/nginx/artisans.log info;' /etc/nginx/sites-available/artisans.conf
root@srv-web:~/tls# rafraichir-crl
root@srv-web:~/tls# echo "*/10 * * * * root /usr/local/sbin/rafraichir-crl" > /etc/cron.d/crl
root@srv-web:~/tls# grep -E "ssl_|error_log" /etc/nginx/sites-available/artisans.conf
    ssl_certificate        /etc/nginx/tls/artisans-complet.crt;
    ssl_certificate_key    /etc/nginx/tls/artisans.key;
    ssl_client_certificate /etc/nginx/tls/chaine-clients.pem;
    ssl_verify_client      on;
    ssl_verify_depth       2;
    ssl_crl                /etc/nginx/tls/revoques.pem;
    error_log              /var/log/nginx/artisans.log info;
        return 200 "Bonjour $ssl_client_s_dn\n";
root@srv-web:~/tls# ls -l /etc/nginx/tls/revoques.pem
-rw------- 1 root root 1255 Jan  5 08:02 /etc/nginx/tls/revoques.pem
```

`ssl_crl` attend du PEM, et une liste **par maillon** : celle de l'émettrice et celle de la racine. S'il en manque une, ou si l'une est périmée, plus personne n'entre. C'est du *hard-fail*, et c'est ce que l'on veut ici.

Nginx ne lit ce fichier qu'à son chargement : d'où le `reload` dans le script, et le script toutes les dix minutes. Dix minutes, c'est donc le délai maximal de votre prochaine révocation. C'est un chiffre à connaître par cœur, on vous le demandera.

### Quatrième geste : prouver

```console
root@pc-faussaire:/var/www/html# curl -s -k --cert-type P12 --cert /root/butin.p12:Cuivre-et-epicea-1904 https://artisans.combelune.example/ | grep title
<head><title>400 The SSL certificate error</title></head>
```

Dehors. Et le journal garde la preuve :

```console
root@srv-web:~/tls# cat /var/log/nginx/artisans.log
2027/01/05 08:02:06 [info] 697#697: *30 client SSL certificate verify error: (23:certificate revoked), client: 203.0.113.66, server: artisans.combelune.example, request: "GET / HTTP/1.1", host: "artisans.combelune.example"
root@srv-web:~/tls# grep 203.0.113.66 /var/log/nginx/access.log
203.0.113.66 - - [05/Jan/2027:08:00:04 +0000] "GET / HTTP/1.1" 400 215 "-" "curl/8.5.0"
203.0.113.66 - - [05/Jan/2027:08:02:06 +0000] "GET / HTTP/1.1" 200 57 "-" "curl/8.5.0"
203.0.113.66 - - [05/Jan/2027:08:02:06 +0000] "GET / HTTP/1.1" 200 57 "-" "curl/8.5.0"
203.0.113.66 - - [05/Jan/2027:08:02:06 +0000] "GET / HTTP/1.1" 400 215 "-" "curl/8.5.0"
```

`23:certificate revoked`, avec l'adresse du visiteur. La seconde commande répond à la question la plus désagréable, celle que la présidente posera : **est-il entré avant ?** Les lignes `200` disent oui, et à quelle heure. À partir de là, il faut regarder ce qu'il a fait. Ce n'est plus de la PKI, mais c'est votre après-midi.

::: info
Par défaut, Nginx ne note ces refus qu'au niveau `info`, c'est-à-dire nulle part. C'est pourquoi nous avons ajouté une ligne `error_log … info` à ce site.
:::

### Cinquième geste : remettre Anselme au travail

Avec une **nouvelle clé**. Jamais l'ancienne : un nouveau certificat sur une clé volée ne sert qu'au voleur.

```console
root@pc-admin:~/atelier# rm anselme.p12 anselme-tls.*
root@pc-admin:~/atelier# openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout anselme-tls.key -out anselme-tls.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=Anselme Vuillet' -addext 'subjectAltName=email:anselme@combelune.example'
-----
root@pc-admin:~/atelier# scp anselme-tls.csr root@srv-ac:/root/emettrice/
anselme-tls.csr                              100%  501     0.5KB/s   00:00
```

```console
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -extensions personne -in anselme-tls.csr -out anselme-tls.crt -notext -batch -passin file:private/phrase 2> /dev/null
root@srv-ac:~/emettrice# grep Anselme index.txt
R	270405080004Z	270105080206Z,keyCompromise	4A4B0976758FBB4FA116E88FBB90666CCE1E7C61	unknown	/C=FR/O=Fruitiere de Combelune/CN=Anselme Vuillet
V	270405080206Z		37114469263F33B2584A3BB06C87A6CC3D613A01	unknown	/C=FR/O=Fruitiere de Combelune/CN=Anselme Vuillet
```

Deux Anselme au registre, un rayé et un valide. Le nom ne compte pas, seul le numéro compte.

```console
root@pc-admin:~/atelier# scp root@srv-ac:/root/emettrice/anselme-tls.crt . > /dev/null
root@pc-admin:~/atelier# curl -s --cert anselme-tls.crt --key anselme-tls.key https://artisans.combelune.example/
Bonjour CN=Anselme Vuillet,O=Fruitiere de Combelune,C=FR
```

### Le bilan

| Heure | Geste |
| --- | --- |
| 9 h 40 | l'appel |
| 9 h 42 | révocation, publication, OCSP au courant |
| 9 h 44 | on essaie : le voleur entre toujours |
| 9 h 55 | le portier lit la liste, le voleur est dehors, preuve à l'appui |
| 10 h 10 | Anselme a une nouvelle carte |

Sans avoir rien préparé, nous avons mis un quart d'heure. La prochaine fois, ce sera dix minutes, tout seul.

Blanche demande ce qu'il faut changer. La liste est courte :

- la carte aurait dû naître dans un objet dont on ne peut pas l'extraire (chapitre 38) ;
- chaque serveur qui accepte des cartes doit vérifier les révocations, et **on le teste** ;
- Anselme doit savoir qui appeler, et ne pas avoir peur de le faire. Il a téléphoné en dix minutes. C'est lui qui a le mieux travaillé ce matin.

::: summary
- L'ordre : révoquer, publier, **essayer à la place du voleur**, prouver, remplacer.
- `index.txt` et `emis/` permettent de révoquer un certificat que l'on n'a plus.
- Nginx ne vérifie aucune révocation sans `ssl_crl`, et il lui faut une liste fraîche par maillon.
- On remplace toujours la **clé**, pas seulement le certificat.
- La révocation se répète comme un exercice d'incendie.
:::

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
V	270405080004Z		4B86A4BCE6B9E93059E8FD96BD30E0D5975713FD	unknown	/C=FR/O=Fruitiere de Combelune/CN=Anselme Vuillet
root@srv-ac:~/emettrice# ls emis | head -n 3
0B7A9A6F604AFDEDA09A919C676798A1FC87957C.pem
1E617B46E62091EB07D8B020B5DC00B0F4795615.pem
2A650208714FFAB3D71493F4A0CAF385D16D869A.pem
```

Le numéro de série est dans `index.txt`, et le certificat lui-même dans `emis/`, sous ce numéro. C'est exactement pour ce mardi que `openssl ca` les conserve.

```console
root@srv-ac:~/emettrice# serie=$(awk -F'\t' '/^V.*Anselme/ { print $4 }' index.txt)
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -passin file:private/phrase -revoke emis/$serie.pem -crl_reason keyCompromise
Using configuration from emettrice.cnf
Revoking Certificate 4B86A4BCE6B9E93059E8FD96BD30E0D5975713FD.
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

Il faut un script qui va chercher les deux listes, les vérifie (en lisant `verify OK`, comme au chapitre 23), les met bout à bout, et recharge Nginx. Et une ligne dans la configuration :

```console
root@srv-web:~/tls# cat > /usr/local/sbin/rafraichir-crl <<'FIN'
#!/bin/bash
set -e
cd /etc/nginx/tls
for nom in emettrice-e1 racine-r1; do
  curl -sf http://pki.combelune.example/$nom.crl | openssl crl -inform DER -out $nom.crl
  openssl crl -in $nom.crl -noout -CAfile chaine-clients.pem 2>&1 | grep -q "verify OK"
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
-rw------- 1 root root 1259 Jan  5 08:02 /etc/nginx/tls/revoques.pem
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
2027/01/05 08:02:06 [info] 673#673: *30 client SSL certificate verify error: (23:certificate revoked), client: 203.0.113.66, server: artisans.combelune.example, request: "GET / HTTP/1.1", host: "artisans.combelune.example"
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
R	270405080004Z	270105080206Z,keyCompromise	4B86A4BCE6B9E93059E8FD96BD30E0D5975713FD	unknown	/C=FR/O=Fruitiere de Combelune/CN=Anselme Vuillet
V	270405080206Z		6DA3D582C3ADA5755EDA4EF2C2C0874FB3917BCC	unknown	/C=FR/O=Fruitiere de Combelune/CN=Anselme Vuillet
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

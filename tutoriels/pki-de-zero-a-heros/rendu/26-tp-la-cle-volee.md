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
V	270405080003Z		2131034BBBBE915C5C913B69B0272954388C4560	unknown	/C=FR/O=Fruitiere de Combelune/CN=Anselme Vuillet
root@srv-ac:~/emettrice# ls emis | head -n 3
0A77A4D53C3C92399AF7FE342380ED7D2280B595.pem
103CF599B06FECAFA23E5A7444BA7020284CAC45.pem
1A1CD88497B4101FDD763FB5FCD5928B28CC41F7.pem
```

Le numéro de série est dans `index.txt`, et le certificat lui-même dans `emis/`, sous ce numéro. C'est exactement pour ce mardi que `openssl ca` les conserve.

```console
root@srv-ac:~/emettrice# serie=$(awk -F'\t' '/^V.*Anselme/ { print $4 }' index.txt)
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -passin file:private/phrase -revoke emis/$serie.pem -crl_reason keyCompromise
Using configuration from emettrice.cnf
Revoking Certificate 2131034BBBBE915C5C913B69B0272954388C4560.
Database updated
root@srv-ac:~/emettrice# publier-crl
crlNumber=0x05
nextUpdate=Jan 12 08:02:05 2027 GMT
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
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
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
2027/01/05 08:02:05 [info] 697#697: *30 client SSL certificate verify error: (23:certificate revoked), client: 203.0.113.66, server: artisans.combelune.example, request: "GET / HTTP/1.1", host: "artisans.combelune.example"
root@srv-web:~/tls# grep 203.0.113.66 /var/log/nginx/access.log
203.0.113.66 - - [05/Jan/2027:08:00:03 +0000] "GET / HTTP/1.1" 400 215 "-" "curl/8.5.0"
203.0.113.66 - - [05/Jan/2027:08:02:05 +0000] "GET / HTTP/1.1" 200 57 "-" "curl/8.5.0"
203.0.113.66 - - [05/Jan/2027:08:02:05 +0000] "GET / HTTP/1.1" 200 57 "-" "curl/8.5.0"
203.0.113.66 - - [05/Jan/2027:08:02:05 +0000] "GET / HTTP/1.1" 400 215 "-" "curl/8.5.0"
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
R	270405080003Z	270105080205Z,keyCompromise	2131034BBBBE915C5C913B69B0272954388C4560	unknown	/C=FR/O=Fruitiere de Combelune/CN=Anselme Vuillet
V	270405080205Z		3F423C7B0D9953485959AAF40BC97CA76FCC88C4	unknown	/C=FR/O=Fruitiere de Combelune/CN=Anselme Vuillet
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

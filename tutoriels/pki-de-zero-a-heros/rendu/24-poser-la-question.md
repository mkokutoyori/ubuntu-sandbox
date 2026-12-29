## Poser la question

Anselme lit la liste par-dessus votre épaule. « Tu télécharges tout le registre des punis pour savoir si *un* fromage est bon ? »

Chez nous, elle fait cinq cents octets. Chez une grande autorité, elle peut peser des mégaoctets. Et entre deux listes, on est sourd. D'où une seconde méthode : au lieu de télécharger la liste, on **pose la question**. C'est **OCSP**, *Online Certificate Status Protocol*.

- « Le numéro 2A4A…, il est bon ? »
- « Oui. Signé : le répondeur. Valable une heure. »

Trois réponses existent, et leur nom est trompeur, alors prenons le temps :

| Réponse | Veut dire |
| --- | --- |
| `good` | ce numéro n'est **pas révoqué** |
| `revoked` | il l'est, depuis telle date |
| `unknown` | je ne connais pas ce numéro |

::: warning
`good` ne veut pas dire « ce certificat est valide ». Le répondeur ne regarde ni les dates, ni le nom, ni la signature. Il répond à une seule question : « l'avez-vous rayé ? »
:::

### Qui répond ?

La réponse doit être signée, sinon n'importe qui répondrait `good`. Par la clé de l'émettrice ? Elle servirait alors à chaque question, sur une machine exposée à tout Internet. Mauvaise idée. L'émettrice **délègue** : elle signe un petit certificat dont le seul métier est de répondre.

```console
root@srv-ac:~/emettrice# cat >> emettrice.cnf <<'FIN'

[ repondeur ]
basicConstraints       = critical, CA:FALSE
keyUsage               = critical, digitalSignature
extendedKeyUsage       = OCSPSigning
noCheck                = ignored
subjectKeyIdentifier   = hash
authorityKeyIdentifier = keyid:always
FIN
root@srv-ac:~/emettrice# openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout private/ocsp.key -out ocsp.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=Combelune OCSP E1' 2> /dev/null
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -extensions repondeur -in ocsp.csr -out ocsp.crt -notext -batch -days 30 -passin file:private/phrase 2> /dev/null
root@srv-ac:~/emettrice# openssl x509 -in ocsp.crt -noout -subject -enddate -ext extendedKeyUsage,noCheck
subject=C = FR, O = Fruitiere de Combelune, CN = Combelune OCSP E1
notAfter=Feb  4 08:02:06 2027 GMT
X509v3 Extended Key Usage:
    OCSP Signing
OCSP No Check:
```

Deux choses nouvelles dans ce profil :

- `OCSPSigning`, le métier. Sans lui, un client refuse la réponse, même signée par une bonne clé ;
- `noCheck`. Il règle une question qui rend fou : pour croire le répondeur, il faut vérifier qu'il n'est pas révoqué, donc interroger le répondeur… *No Check* dit au client : « ne cherche pas, fais-lui confiance pendant la durée de son certificat ».

En échange, cette durée doit être **courte**. Trente jours ici. Si la clé du répondeur est volée, il n'y aura aucun moyen de l'annoncer.

::: remember
Notez cette date. Le jour où ce certificat expire, toutes les réponses OCSP deviennent invalides. Il rejoint la CRL dans la liste des choses qui tombent en panne sans que personne n'ait rien touché.
:::

### Mettre le répondeur au travail

`openssl` sait tenir ce rôle. On en fait un service, pour qu'il redémarre avec la machine :

```console
root@srv-ac:~/emettrice# cat > /etc/systemd/system/ocsp-e1.service <<'FIN'
[Unit]
Description=Repondeur OCSP de Combelune Emettrice E1
After=network.target

[Service]
WorkingDirectory=/root/emettrice
ExecStart=/usr/bin/openssl ocsp -port 2560 -index index.txt -CA emettrice.crt -rsigner ocsp.crt -rkey private/ocsp.key -nmin 60
Restart=always

[Install]
WantedBy=multi-user.target
FIN
root@srv-ac:~/emettrice# systemctl daemon-reload
root@srv-ac:~/emettrice# systemctl enable --now ocsp-e1
Created symlink /etc/systemd/system/multi-user.target.wants/ocsp-e1.service → /etc/systemd/system/ocsp-e1.service.
root@srv-ac:~/emettrice# systemctl status ocsp-e1 --no-pager | head -n 5
● ocsp-e1.service - Repondeur OCSP de Combelune Emettrice E1
     Loaded: loaded (/etc/systemd/system/ocsp-e1.service; enabled; vendor preset: enabled)
     Active: active (running) since Tue 2027-01-05 08:02:06 UTC; now
   Main PID: 566 (openssl)
      Tasks: 1 (limit: 4665)
root@srv-ac:~/emettrice# ss -tlnp | grep 2560
LISTEN 0      4096         0.0.0.0:2560      0.0.0.0:*    users:(("openssl",pid=566,fd=3))
```

Il lit le même `index.txt` que le guichet. Une révocation y est donc visible **tout de suite**, sans attendre de fabriquer une liste.

Nos certificats annoncent l'adresse `http://ocsp.combelune.example/`, sur le port 80. Nginx y est déjà, il fera passer les questions :

```console
root@srv-ac:~/emettrice# cat > /etc/nginx/sites-available/ocsp.conf <<'FIN'
server {
    listen 80;
    server_name ocsp.combelune.example;
    location / {
        proxy_pass http://127.0.0.1:2560;
    }
}
FIN
root@srv-ac:~/emettrice# ln -s /etc/nginx/sites-available/ocsp.conf /etc/nginx/sites-enabled/
root@srv-ac:~/emettrice# nginx -t && systemctl reload nginx
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
```

::: info
La documentation d'`openssl ocsp` le dit elle-même : ce répondeur est fait pour les essais et les démonstrations. Il traite une question à la fois et ne sait pas grand-chose de HTTP. En production, on prend un logiciel prévu pour cela. Les réponses, elles, sont exactement les mêmes.
:::

### Trois questions

```console
root@pc-admin:~/atelier# openssl x509 -in boutique.crt -noout -ocsp_uri
http://ocsp.combelune.example/
root@pc-admin:~/atelier# openssl ocsp -issuer emettrice.crt -cert boutique.crt -url http://ocsp.combelune.example/
Response verify OK
boutique.crt: good
	This Update: Jan  5 08:02:06 2027 GMT
	Next Update: Jan  5 09:02:06 2027 GMT
```

L'adresse vient du certificat lui-même. Remarquez `Response verify OK` : `openssl` a vérifié la signature du répondeur, son métier, et sa chaîne jusqu'à la racine.

```console
root@pc-admin:~/atelier# openssl ocsp -issuer emettrice.crt -cert chef.crt -url http://ocsp.combelune.example/
Response verify OK
chef.crt: revoked
	This Update: Jan  5 08:02:06 2027 GMT
	Next Update: Jan  5 09:02:06 2027 GMT
	Reason: cessationOfOperation
	Revocation Time: Jan  5 08:00:05 2027 GMT
```

La date et la raison. Et un numéro que personne n'a jamais émis :

```console
root@pc-admin:~/atelier# openssl ocsp -issuer emettrice.crt -serial 0xC0FFEE -url http://ocsp.combelune.example/
Response verify OK
0xC0FFEE: unknown
	This Update: Jan  5 08:02:06 2027 GMT
	Next Update: Jan  5 09:02:06 2027 GMT
```

`unknown`. Un client doit s'en méfier : un certificat dont l'autorité n'a pas le souvenir est peut-être un faux très réussi. Avec une CRL, on ne l'aurait **pas** vu : le numéro n'est pas dans la liste des punis, donc tout va bien.

Une réponse complète :

```console
root@pc-admin:~/atelier# openssl ocsp -issuer emettrice.crt -cert boutique.crt -resp_text -url http://ocsp.combelune.example/ 2> /dev/null | sed -n '/OCSP Response Data/,/Nonce/p'
OCSP Response Data:
    OCSP Response Status: successful (0x0)
    Response Type: Basic OCSP Response
    Version: 1 (0x0)
    Responder Id: C = FR, O = Fruitiere de Combelune, CN = Combelune OCSP E1
    Produced At: Jan  5 08:02:06 2027 GMT
    Responses:
    Certificate ID:
      Hash Algorithm: sha1
      Issuer Name Hash: F05EFA1FDCD193CD26D5401F257DEFF9C9DA11D0
      Issuer Key Hash: CF6A8B2ACDD3C12D6435FC0DC7F76E629C34B4D2
      Serial Number: 482674344FB83DBE299C1334DAAC9B852424BB69
    Cert Status: good
    This Update: Jan  5 08:02:06 2027 GMT
    Next Update: Jan  5 09:02:06 2027 GMT

    Response Extensions:
        OCSP Nonce:
```

Elle ne porte pas le certificat, mais son numéro et deux empreintes, celle du **nom** et celle de la **clé** de l'émetteur : de quoi désigner un certificat sans ambiguïté. Le *nonce* est un nombre au hasard choisi par le client et recopié dans la réponse. Il prouve que la réponse a été faite pour lui, maintenant, et pas enregistrée hier.

### Et si personne ne répond ?

La question que tout le monde oublie. Arrêtons le répondeur :

```console
root@srv-ac:~/emettrice# systemctl stop ocsp-e1
```

```console
root@pc-admin:~/atelier# openssl ocsp -issuer emettrice.crt -cert boutique.crt -url http://ocsp.combelune.example/
Error querying OCSP responder
root@pc-admin:~/atelier# curl -s https://boutique.combelune.example/
<html><body><h1>Fruitiere de Combelune - la boutique</h1></body></html>
```

`curl` s'en moque : il n'avait rien demandé. Et un logiciel qui demande ? Il doit choisir :

- refuser (**hard-fail**) : la panne du répondeur devient la panne de tous vos sites ;
- continuer (**soft-fail**) : l'attaquant qui contrôle le réseau n'a qu'à bloquer la question pour que le certificat volé passe.

Les navigateurs qui interrogeaient OCSP ont choisi de continuer. Un ingénieur de Google, Adam Langley, a comparé cette vérification à une ceinture de sécurité qui casse dans les accidents : elle tient très bien, sauf le jour où l'on en a besoin.

```console
root@srv-ac:~/emettrice# systemctl start ocsp-e1
root@srv-ac:~/emettrice# systemctl is-active ocsp-e1
active
```

### Le défaut dont on parle moins

Quand votre navigateur demande à l'autorité « le certificat de *medecin-des-dents.example* est-il bon ? », il lui apprend que **vous** êtes en train de visiter ce site. En clair, sur HTTP. Multipliez par des millions de visiteurs : une autorité voit passer l'histoire de navigation du monde.

C'est la raison principale donnée par **Let's Encrypt**, l'une des plus grandes autorités du Web, pour arrêter son service OCSP, le 6 août 2025. Elle ne publie plus que des CRL. Les règles des autorités publiques ont suivi le même chemin : OCSP y est devenu facultatif, et un certificat qui n'indique pas de répondeur doit indiquer une CRL, sauf s'il est de très courte durée.

::: question
Alors pourquoi l'avoir appris ?
:::

Parce que le Web n'est pas tout. Dans une entreprise, la confidentialité se pose autrement, les clients sont les vôtres, et vous avez le droit de choisir *hard-fail*. Les VPN, le Wi-Fi d'entreprise et Windows s'en servent. Et vous rencontrerez ce sigle dans tous les certificats de la décennie passée.

::: summary
- OCSP : une question sur un numéro, une réponse signée. `good` veut dire « pas révoqué », rien de plus.
- Le répondeur a son propre certificat, délégué, avec le métier `OCSPSigning`, une vie courte et `noCheck`.
- Il lit le registre en direct : plus rapide qu'une CRL à annoncer la nouvelle.
- Répondeur muet : *hard-fail* ou *soft-fail*. Décidez-le vous-même, avant la panne.
- Sur le Web public, OCSP s'efface, surtout pour des raisons de vie privée.
:::

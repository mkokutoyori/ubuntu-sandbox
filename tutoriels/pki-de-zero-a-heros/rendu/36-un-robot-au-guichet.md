## Un robot au guichet

Au chapitre 14, un certificat demandait deux humains : Inès, qui prépare la demande, et vous, qui la relisez, décrochez le téléphone pour vérifier, puis signez. Une demi-heure, six fois par an pour un certificat de quatre-vingt-dix jours renouvelé à temps. Supportable.

Maintenant, comptez avec des certificats de trente jours, sur vingt serveurs. Au moins deux cent quarante fois par an. Vous allez bâcler la vérification au bout de la troisième semaine, et c'est humain.

Il faut donc un robot. Fabriquer une clé, envoyer une demande, installer le résultat : facile. Mais une question résiste.

::: question
Comment une machine vérifie-t-elle, **toute seule**, que celui qui demande un certificat pour `boutique.combelune.example` a le droit de l'avoir ?
:::

Elle ne peut pas téléphoner. Elle peut faire autre chose : **lui demander de prouver qu'il tient la boutique**.

### Le mot dans la vitrine

Imaginez que vous vouliez vérifier, par courrier, que quelqu'un est bien le propriétaire d'un magasin. Vous lui écrivez : « demain à midi, posez dans votre vitrine un carton avec le nombre 4 817 ». À midi, vous passez devant. Le carton est là ? Il a les clés du magasin.

C'est exactement l'idée d'**ACME**, un protocole normalisé en 2019 (RFC 8555), et c'est ainsi que Let's Encrypt délivre des millions de certificats sans employer un seul guichetier.

<figure><img src="figures/acme.svg" alt="Le robot demande un certificat, l'autorité tire un nombre au hasard, le robot le pose sur le site, l'autorité vient le lire, puis signe."/><figcaption>L'autorité ne croit pas le robot sur parole. Elle va voir elle-même.</figcaption></figure>

| ACME dit | En français |
|---|---|
| *account* | le compte : une paire de clés, rien d'autre |
| *order* | la commande : « je veux un certificat pour ce nom » |
| *challenge* | le défi : le carton à mettre en vitrine |
| *token* | le jeton : le nombre au hasard |
| *finalize* | l'envoi de la CSR, une fois le défi relevé |

Il existe deux grands défis. Dans **HTTP-01**, on pose le carton sur le site web, à une adresse convenue, port 80. Dans **DNS-01**, on le pose dans le DNS, dans un enregistrement `_acme-challenge`. Le second est plus pénible à automatiser, mais il est seul à permettre les jokers comme `*.combelune.example` : tenir un site ne prouve pas que l'on tient tout le domaine.

### Pourquoi construire le nôtre ?

Un client ACME tout fait, comme `certbot`, tient en une commande. Vous n'apprendriez rien. Nous allons donc bâtir un petit guichet automatique avec les outils que vous connaissez : OpenSSL, `curl`, et SSH.

::: warning
Soyons honnêtes : ce guichet reprend **l'idée** d'ACME, pas le protocole. Le vrai voyage en HTTPS, et chaque message y est signé avec la clé du compte. Le nôtre voyage en SSH, qui fait ce travail à sa place. Dans une vraie entreprise, on installe un serveur ACME du commerce ou du libre. Mais après ce chapitre, vous saurez lire ses journaux.
:::

### Le compte

Un compte ACME n'a ni mot de passe ni formulaire. C'est une paire de clés. On l'identifie par son **empreinte**, calculée d'une manière très précise (RFC 7638) : la clé publique est écrite en JSON, les champs rangés par ordre alphabétique, sans un seul espace, puis passée au hachage.

```console
root@srv-web:~/tls# mkdir -m 700 /root/robot && cd /root/robot
root@srv-web:~/robot# openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out compte.key
root@srv-web:~/robot# url64() { basenc --base64url -w 0 | tr -d =; }
root@srv-web:~/robot# X=$(openssl pkey -in compte.key -pubout -outform DER | tail -c 64 | head -c 32 | url64)
root@srv-web:~/robot# Y=$(openssl pkey -in compte.key -pubout -outform DER | tail -c 32 | url64)
root@srv-web:~/robot# echo "{\"crv\":\"P-256\",\"kty\":\"EC\",\"x\":\"$X\",\"y\":\"$Y\"}" | tr -d '\n' | tee jwk
{"crv":"P-256","kty":"EC","x":"xiU_HXOpM3lZCXM8o8ZFYcWsO0GA5vQasV09NBY_MFQ","y":"jKd6DE85R_rGWepnRFmTwwKlpgoTkIQB3e-xPM5jgcs"}
root@srv-web:~/robot# echo
root@srv-web:~/robot# openssl dgst -sha256 -binary jwk | url64 > empreinte
root@srv-web:~/robot# cat empreinte
gUONtBJb41eHKkdRLUOWEYXsRVgwFlgBEC0L9Nb-38Y
```

Pourquoi tant de manies ? Parce que deux programmes doivent obtenir **la même** empreinte. Un espace de trop, et tout change : vous vous souvenez du chapitre 3.

Le robot aura aussi une clé SSH, à lui seul :

```console
root@srv-web:~/robot# ssh-keygen -q -t ed25519 -N '' -C robot -f /root/.ssh/robot
root@srv-web:~/robot# cat /root/.ssh/robot.pub
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEed9OAS0dqzn3vXksPceQgJ+cuJfyzFEdTwnzmZl5+Z robot
```

### Le guichet automatique

Voici le guichetier. Prenez le temps, il tient en trente lignes et chacune ferme une porte :

```console
root@srv-ac:~/emettrice# cat > /usr/local/sbin/guichet <<'FIN'
#!/bin/bash
PERMIS=' boutique.combelune.example artisans.combelune.example '
compte=$1
cd /root/emettrice; umask 077; mkdir -p defis
read -r ordre nom <<< "$SSH_ORIGINAL_COMMAND"
refuser() { echo "refus : $1" >&2; exit 1; }
[[ "$PERMIS" == *" $nom "* ]] || refuser "je ne connais pas ce nom"
case $ordre in
  defi)
    openssl rand -hex 16 | tee defis/$nom ;;
  signer)
    jeton=$(cat defis/$nom 2> /dev/null) || refuser "aucun defi en cours"
    rm defis/$nom
    lu=$(curl -s --max-time 5 http://$nom/.well-known/acme-challenge/$jeton)
    [ "$lu" = "$jeton.$compte" ] || refuser "defi non releve"
    cat > defis/$nom.csr
    noms=$(openssl req -in defis/$nom.csr -noout -text | grep -o 'DNS:.*')
    [ "$noms" = "DNS:$nom" ] || refuser "la demande porte un autre nom"
    openssl ca -config emettrice.cnf -extensions serveur -days 30 -batch -notext \
      -passin file:private/phrase -in defis/$nom.csr -out defis/$nom.crt 2> /dev/null ||
      refuser "signature impossible"
    cat defis/$nom.crt emettrice.crt ;;
  *) refuser "ordre inconnu" ;;
esac
FIN
root@srv-ac:~/emettrice# chmod 755 /usr/local/sbin/guichet
```

- `PERMIS` : la liste des noms qu'il accepte de signer. Tout le reste est refusé avant même de réfléchir.
- `defi` tire le jeton au hasard, et le note.
- `signer` exige un défi en cours, puis le **détruit** : il ne servira qu'une fois.
- `curl` : le guichet va lire la vitrine **lui-même**.
- Il compare avec `jeton.empreinte`. Sans l'empreinte du compte, n'importe qui pourrait relever le défi d'un autre en recopiant son jeton.
- Il relit les noms de la demande. Pas les noms annoncés : ceux qui sont **écrits dedans**.

Ce script appartient à `root`, sur le serveur le plus précieux de la maison. Il serait fou d'y ouvrir une session au robot. SSH sait enchaîner une clé à **un seul** programme :

```console
root@srv-ac:~/emettrice# echo 'restrict,command="/usr/local/sbin/guichet gUONtBJb41eHKkdRLUOWEYXsRVgwFlgBEC0L9Nb-38Y" ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEed9OAS0dqzn3vXksPceQgJ+cuJfyzFEdTwnzmZl5+Z robot' >> /root/.ssh/authorized_keys
root@srv-ac:~/emettrice# tail -n 1 /root/.ssh/authorized_keys | cut -c 1-90
restrict,command="/usr/local/sbin/guichet gUONtBJb41eHKkdRLUOWEYXsRVgwFlgBEC0L9Nb-38Y" ssh
```

`restrict` retire tout (terminal, tunnels, transferts), et `command=` impose le programme : quoi que le robot demande, c'est le guichet qui démarre, et il lit la demande dans `SSH_ORIGINAL_COMMAND`. Essayons d'abuser :

```console
root@srv-web:~/robot# ssh-keyscan -t ed25519 srv-ac.combelune.example 2> /dev/null >> /root/.ssh/known_hosts
root@srv-web:~/robot# ssh -i /root/.ssh/robot root@srv-ac.combelune.example cat /root/emettrice/private/emettrice.key
refus : je ne connais pas ce nom
root@srv-web:~/robot# ssh -i /root/.ssh/robot root@srv-ac.combelune.example defi banque.example
refus : je ne connais pas ce nom
```

Nous voulions la clé privée de l'émettrice. Le guichet a lu `cat`, a cherché un nom permis, et n'en a pas trouvé. La seconde ligne demande poliment un nom qui n'est pas à nous : même réponse.

### La vitrine

Le défi se lit en HTTP, sur le port 80. En clair ? Oui, et ce n'est pas une négligence : le jour du tout premier certificat, il n'y a pas encore de HTTPS. Le jeton n'est d'ailleurs pas un secret, il est fait pour être affiché.

```console
root@srv-web:~/robot# mkdir -p /var/www/defis/.well-known/acme-challenge
root@srv-web:~/robot# chmod -R 755 /var/www/defis
root@srv-web:~/robot# cat > /etc/nginx/sites-available/site.conf <<'FIN'
server {
    listen 80 default_server;
    server_name _;
    location /.well-known/acme-challenge/ {
        default_type text/plain;
        root /var/www/defis;
    }
    location / {
        return 301 https://boutique.combelune.example$request_uri;
    }
}
FIN
root@srv-web:~/robot# nginx -t && systemctl reload nginx
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
```

Tout autre visiteur du port 80 est renvoyé vers la vraie boutique.

### Un essai pour rien

Demandons un défi, et sautons l'étape de la vitrine :

```console
root@srv-web:~/robot# guichet() { ssh -i /root/.ssh/robot root@srv-ac.combelune.example "$@"; }
root@srv-web:~/robot# JETON=$(guichet defi boutique.combelune.example)
root@srv-web:~/robot# echo $JETON
c84241da99b7f007cea9216c0048dca3
root@srv-web:~/robot# openssl req -new -key /etc/nginx/tls/boutique.key -subj '/C=FR/O=Fruitiere de Combelune/CN=boutique.combelune.example' -addext subjectAltName=DNS:boutique.combelune.example -out demande.csr
root@srv-web:~/robot# guichet signer boutique.combelune.example < demande.csr
refus : defi non releve
```

Refusé. Le guichet est passé devant le magasin, il n'y avait pas de carton.

### Le défi relevé

```console
root@srv-web:~/robot# umask 022
root@srv-web:~/robot# JETON=$(guichet defi boutique.combelune.example)
root@srv-web:~/robot# printf %s "$JETON.$(cat empreinte)" > /var/www/defis/.well-known/acme-challenge/$JETON
root@srv-web:~/robot# curl -s http://boutique.combelune.example/.well-known/acme-challenge/$JETON; echo
b06b4e63d934368a9c87c3eb57aeaea1.gUONtBJb41eHKkdRLUOWEYXsRVgwFlgBEC0L9Nb-38Y
root@srv-web:~/robot# guichet signer boutique.combelune.example < demande.csr > essai.crt
root@srv-web:~/robot# rm /var/www/defis/.well-known/acme-challenge/$JETON
root@srv-web:~/robot# openssl x509 -in essai.crt -noout -subject -startdate -enddate
subject=C = FR, O = Fruitiere de Combelune, CN = boutique.combelune.example
notBefore=Jan  5 17:07:26 2027 GMT
notAfter=Feb  4 17:07:26 2027 GMT
root@srv-web:~/robot# umask 077
```

Le jeton, un point, l'empreinte du compte : voilà le carton. Le guichet l'a lu, l'a trouvé juste, et a signé. **Aucun humain n'est intervenu, et pourtant quelque chose a été vérifié.**

Et si le robot, qui a bien prouvé tenir la boutique, glissait un second nom dans sa demande ?

```console
root@srv-web:~/robot# umask 022
root@srv-web:~/robot# openssl req -new -key /etc/nginx/tls/boutique.key -subj '/C=FR/O=Fruitiere de Combelune/CN=x' -addext subjectAltName=DNS:boutique.combelune.example,DNS:pki.combelune.example -out gourmande.csr
root@srv-web:~/robot# JETON=$(guichet defi boutique.combelune.example)
root@srv-web:~/robot# printf %s "$JETON.$(cat empreinte)" > /var/www/defis/.well-known/acme-challenge/$JETON
root@srv-web:~/robot# guichet signer boutique.combelune.example < gourmande.csr
refus : la demande porte un autre nom
root@srv-web:~/robot# rm /var/www/defis/.well-known/acme-challenge/$JETON gourmande.csr
root@srv-web:~/robot# umask 077
```

### Ce que ce robot ne vérifie pas

Le défi prouve une chose et une seule : *celui qui demande contrôle, en ce moment, le serveur qui porte ce nom*. Il ne prouve pas que la boutique appartient à la Fruitière, ni qu'elle vend du vrai fromage.

C'est ce qu'on appelle un certificat **DV** (*domain validated*). Le cadenas dit « vous parlez bien à ce site ». Il n'a jamais dit « ce site est honnête ». Le Faussaire peut tout à fait obtenir un certificat, valide et gratuit, pour `combelune-promo.example`, s'il achète ce nom.

::: question
À vous de jouer. Le Faussaire a pris la main sur le serveur **DNS** de la maison. Peut-il obtenir un certificat pour la boutique ?
:::

Oui, et c'est le point faible du système. Il fait pointer `boutique` vers sa propre machine, y pose le carton, et le guichet le lit chez lui. Il lui manque l'empreinte et la clé SSH d'un compte connu ? Chez nous, oui, cela l'arrête. Chez une autorité publique, chacun se crée un compte en une seconde : cela ne l'arrête pas. **Celui qui tient le DNS tient les certificats.** C'est pourquoi les autorités publiques vérifient désormais depuis plusieurs endroits du monde à la fois : tromper un chemin est facile, les tromper tous l'est moins.

::: audit
- Quels noms le robot a-t-il le droit de demander ? La liste est-elle sur le **guichet**, et non chez le robot ?
- Qui peut modifier le DNS ? Ces personnes peuvent, en pratique, obtenir des certificats.
- La clé du compte ACME est-elle protégée comme une clé d'autorité d'enregistrement ? C'en est une.
- Les défis servent-ils une seule fois ?
:::

::: summary
- **ACME** (RFC 8555) remplace le coup de téléphone par un **défi** : prouver que l'on tient le serveur.
- HTTP-01 pose le jeton sur le site, DNS-01 dans le DNS. Seul DNS-01 permet les jokers.
- Un compte est une paire de clés, reconnue par son empreinte.
- `command=` et `restrict` enchaînent une clé SSH à un seul programme.
- Un certificat DV prouve le **contrôle du nom**, jamais l'honnêteté du site.
:::

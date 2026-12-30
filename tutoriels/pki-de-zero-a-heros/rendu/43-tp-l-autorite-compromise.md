## TP final : l'autorité est compromise

::: info
Lab de départ : `labs/37-renouvellement.json`, si vous n'avez pas suivi les chapitres précédents d'une traite.
:::

Lundi, 7 h 10. Un message d'une cliente fidèle : « La boutique me demande de payer *ici*, avec un lien bizarre. C'est normal ? Le cadenas est là. »

Vous regardez la boutique. Rien d'anormal.

Vous connaissez la suite de la phrase, n'est-ce pas ? **Ce n'est pas la boutique qu'elle a vue.** Et le cadenas est là.

::: question
À vous de jouer. Avant de lire plus loin, prenez une feuille. Vous avez une autorité, un faussaire et un cadenas valide. Que vérifiez-vous d'abord ? Dans quel ordre agissez-vous ? Qui appelez-vous ? Accordez-vous dix minutes, ce sont les plus utiles du livre.
:::

### Comment on en est arrivé là

Remontons d'une nuit. Comme tous les dimanches, `SRV-AC` a préparé sa sauvegarde :

```console
root@srv-ac:~/emettrice# cd /root
root@srv-ac:~# tar czf - emettrice/emettrice.crt emettrice/private | base64 -w 64
H4sIAAAAAAAAA1O0Kc7MLUkssuOqVipTsjLUUcpNzU1KLSpWsoquVsrNT0lVsjK2
MNFRKs1MUbIy0FFKh9K5JZm5QDlDc0tLQ2MzAwNjIyNjHaWCxJIMJSul1NzUkpKi
zORUfThLL7moRElHqaSyAKhLKS0zJxXIS87PK0nNKwEK6IKAk6u7p5+Cs2tQiKeb
p7NjiCtYNCbP19PTucLF2dkxOzfdsdzTyTHdM9DRwNvXpbTIINXbPbE0MjnCwiCi
PCjL0dspPb0wIzvLPyAw0MWxysnXN7C4PCbPOTDSJSww0N213Ms9NMs1zdfJwN3R
MNTVOb08PCjPyzAxIqggKsIrx9M9KMfT1a8sKdwrJ8kjrDQqxDXZ1ynfPSYPpNqx
vDwk0MiyJDI3rDgl3DTH080rI9IopzQq2CnYN8Qx1a3coNKvyrHC1yW03N/FsdzX
xS8RKFblm+VYAfSFSyBc1NfVosK5ytHLKd0vzMkxMsQxOyrYN8ii3APiTm8Xpyj3
5LywghT3nJzk3ND0KPfQ9Jg8ZLuRVLsAVbskGRlmRoVXGCYBVQeFG+akeARVJob7
AX0TWuHrEVnu6hjpEZPnnR/lWZVl4OwYGOnmbeLq6ujs6RKZ7uga6usdru2VamoS
WmCWYZGc5OsRkWjmZ5Tjnmpe6OWfr+2XXmSUmZLhDQzJiJyqMpeMDB83I6/kQMu0
4uSS8sqKAr/UykDLVFMzy5TC1Ihyv0y3sJTwMLPc4HAfryr/zGLtsMRyxxCjAOPA
mDyfqtIgM/NQQ6PsIGcXU33vVEOLwLLiiJR8E49iX0+PAl8nT1DcpLiWuzrplwd6
+jpGOjmmWQDd7Fjukh7pEpMXFmQQ4Bjooe/kCIzjdHd3aGymuKQHhjs5BbpaZrgn
lVSEhBjlOuWaFmU6+QQl6vsVG3pUhjimgUI8Js8j2NfV3cUxPN0p2DXNpMQgLaQ0
wMnSLN3TvyjH2CfMwC07OzTZxckdmJqKnNJd3ZwCk4GWBZr5uqSX+6VHegJDsjwS
aFWoh6+jt7t3boZBioejmU+lZXmiUXZpJFI8+eSGmUSGG5YnuYeWJee6ZSWCxCI8
genBJ9evMsXF0RzkIo8gC1c/F8dKXxfndJ9Cx+KMzIJ8YAyW+2dalCW7lxQA1SLS
ZLBpTqq7W0lMXrJ7RY6PMSwNGlb6BptmJeeWlzsDXQiNaWCa9XVJBIZcVLpnhaNv
cWplSlF4RVams7tJlFFMnrZ3VHqYV1Jufq5/SIBxSnmAU75PuGeZSWFevnOgW45j
QKmBu0FosX5gZGRKaGlYmQXIFH/XDLOAQAO/guCQmLzU0owir3CfkuCAkhLPyohk
v8QiN/+iknRD/YxQt5BKs6q07Con91SvUE/XpAiLghDPnMpM13Rb25g8cOYG+hpL
hleq1YEVPiYmFoQKH0MjMwNDUyyFT0FRZlliSao+otxJySxCMpu4gs0Qa8EGMxtR
wGWnVhJXwLn6OQdFBoS4uigEBHmGAX2t4O0aiSjqnDxcnCKc0rOBxVimu2W5ATCZ
GZQHZzkWoIqVl3s4Bnp6+qVF5vqXuPqEBTo7pqc7Ak1wLHd3di50D/ZMMnYJ9PRy
AkY+sKDwivSM8nQMD3VxcnQtdAKCYvPcquCyjPKI1NyMNJ/izDDzPEMnTw+gCUnB
xpHe+u4GJsluxgaRHgba3gX6kWk5rs5hJgbabrl++c7+vhE5Rl6WKckVuZWZFfn+
LsFhyVGRhqWhRuGOScExeaFeFSaFISmJoYVuxvrZTt6hocB04O1qWRRh5lvp4ebq
7OeR5hISnBiR4lMYkZbm5BMVXpps7m1ikuJWqh/sAkzajsa5Jr5OwZY+Kdk52rmJ
2SZJAcBiJ9jN1bXI0knbLaggudigNLAirTzDpCrS39ckU1s7ybzC3cQo0tvIP9gX
VORXehhEhZuHpHqGAzOfd0qIj4lrapqLd2RlTpWvp1NklX+qd3Ked4Fvprd2YFBS
eHGAdo6Pmam+obZhhLO3hz9SAsUXYaQlJ0MjU0szfEm1IKMosRiUcnClo9A8heLU
HIX0osxihYL80iKF5IzEwtJUhdzU0pxUhZRShZzSvJRM0t1FIAvlJxcXEJ/CsaVr
dw/HdFdHXydfd6dKYOr0NbEE8iEpFcQud/VwcjcoTwRV74GB6aXFmdnm3mGegen6
ZYaJkcBU6ZRZHJDikWxaYOhsoW/iYxDoGFIQlZziE5YSnBHk6Ofs6BicHlxcFR5k
4BIWlVLgVR6ca5hlWhEeYFZmUO6TlBSTV+Zd4eTiVZwWGegc5Bwc5pgRme+f7Bvq
ph9ZlWdgUeockOHr6RIV5JFkGhSsre9fWOns5JFeZAzUCU8J2OI/thYAwXmUv0UJ
AAA=
```

Elle est partie sur un disque partagé, que tout le monde pouvait lire. Que contient-elle ? La clé de l'émettrice E1, chiffrée. Et `phrase`, le fichier d'à côté.

Le Faussaire n'a rien eu à casser :

```console
root@pc-faussaire:/var/www/html# mkdir -p /root/butin && cd /root/butin
root@pc-faussaire:~/butin# base64 -d <<'FIN' | tar xzf -
H4sIAAAAAAAAA1O0Kc7MLUkssuOqVipTsjLUUcpNzU1KLSpWsoquVsrNT0lVsjK2
MNFRKs1MUbIy0FFKh9K5JZm5QDlDc0tLQ2MzAwNjIyNjHaWCxJIMJSul1NzUkpKi
zORUfThLL7moRElHqaSyAKhLKS0zJxXIS87PK0nNKwEK6IKAk6u7p5+Cs2tQiKeb
p7NjiCtYNCbP19PTucLF2dkxOzfdsdzTyTHdM9DRwNvXpbTIINXbPbE0MjnCwiCi
PCjL0dspPb0wIzvLPyAw0MWxysnXN7C4PCbPOTDSJSww0N213Ms9NMs1zdfJwN3R
MNTVOb08PCjPyzAxIqggKsIrx9M9KMfT1a8sKdwrJ8kjrDQqxDXZ1ynfPSYPpNqx
vDwk0MiyJDI3rDgl3DTH080rI9IopzQq2CnYN8Qx1a3coNKvyrHC1yW03N/FsdzX
xS8RKFblm+VYAfSFSyBc1NfVosK5ytHLKd0vzMkxMsQxOyrYN8ii3APiTm8Xpyj3
5LywghT3nJzk3ND0KPfQ9Jg8ZLuRVLsAVbskGRlmRoVXGCYBVQeFG+akeARVJob7
AX0TWuHrEVnu6hjpEZPnnR/lWZVl4OwYGOnmbeLq6ujs6RKZ7uga6usdru2VamoS
WmCWYZGc5OsRkWjmZ5Tjnmpe6OWfr+2XXmSUmZLhDQzJiJyqMpeMDB83I6/kQMu0
4uSS8sqKAr/UykDLVFMzy5TC1Ihyv0y3sJTwMLPc4HAfryr/zGLtsMRyxxCjAOPA
mDyfqtIgM/NQQ6PsIGcXU33vVEOLwLLiiJR8E49iX0+PAl8nT1DcpLiWuzrplwd6
+jpGOjmmWQDd7Fjukh7pEpMXFmQQ4Bjooe/kCIzjdHd3aGymuKQHhjs5BbpaZrgn
lVSEhBjlOuWaFmU6+QQl6vsVG3pUhjimgUI8Js8j2NfV3cUxPN0p2DXNpMQgLaQ0
wMnSLN3TvyjH2CfMwC07OzTZxckdmJqKnNJd3ZwCk4GWBZr5uqSX+6VHegJDsjwS
aFWoh6+jt7t3boZBioejmU+lZXmiUXZpJFI8+eSGmUSGG5YnuYeWJee6ZSWCxCI8
genBJ9evMsXF0RzkIo8gC1c/F8dKXxfndJ9Cx+KMzIJ8YAyW+2dalCW7lxQA1SLS
ZLBpTqq7W0lMXrJ7RY6PMSwNGlb6BptmJeeWlzsDXQiNaWCa9XVJBIZcVLpnhaNv
cWplSlF4RVams7tJlFFMnrZ3VHqYV1Jufq5/SIBxSnmAU75PuGeZSWFevnOgW45j
QKmBu0FosX5gZGRKaGlYmQXIFH/XDLOAQAO/guCQmLzU0owir3CfkuCAkhLPyohk
v8QiN/+iknRD/YxQt5BKs6q07Con91SvUE/XpAiLghDPnMpM13Rb25g8cOYG+hpL
hleq1YEVPiYmFoQKH0MjMwNDUyyFT0FRZlliSao+otxJySxCMpu4gs0Qa8EGMxtR
wGWnVhJXwLn6OQdFBoS4uigEBHmGAX2t4O0aiSjqnDxcnCKc0rOBxVimu2W5ATCZ
GZQHZzkWoIqVl3s4Bnp6+qVF5vqXuPqEBTo7pqc7Ak1wLHd3di50D/ZMMnYJ9PRy
AkY+sKDwivSM8nQMD3VxcnQtdAKCYvPcquCyjPKI1NyMNJ/izDDzPEMnTw+gCUnB
xpHe+u4GJsluxgaRHgba3gX6kWk5rs5hJgbabrl++c7+vhE5Rl6WKckVuZWZFfn+
LsFhyVGRhqWhRuGOScExeaFeFSaFISmJoYVuxvrZTt6hocB04O1qWRRh5lvp4ebq
7OeR5hISnBiR4lMYkZbm5BMVXpps7m1ikuJWqh/sAkzajsa5Jr5OwZY+Kdk52rmJ
2SZJAcBiJ9jN1bXI0knbLaggudigNLAirTzDpCrS39ckU1s7ybzC3cQo0tvIP9gX
VORXehhEhZuHpHqGAzOfd0qIj4lrapqLd2RlTpWvp1NklX+qd3Ked4Fvprd2YFBS
eHGAdo6Pmam+obZhhLO3hz9SAsUXYaQlJ0MjU0szfEm1IKMosRiUcnClo9A8heLU
HIX0osxihYL80iKF5IzEwtJUhdzU0pxUhZRShZzSvJRM0t1FIAvlJxcXEJ/CsaVr
dw/HdFdHXydfd6dKYOr0NbEE8iEpFcQud/VwcjcoTwRV74GB6aXFmdnm3mGegen6
ZYaJkcBU6ZRZHJDikWxaYOhsoW/iYxDoGFIQlZziE5YSnBHk6Ofs6BicHlxcFR5k
4BIWlVLgVR6ca5hlWhEeYFZmUO6TlBSTV+Zd4eTiVZwWGegc5Bwc5pgRme+f7Bvq
ph9ZlWdgUeockOHr6RIV5JFkGhSsre9fWOns5JFeZAzUCU8J2OI/thYAwXmUv0UJ
AAA=
FIN
root@pc-faussaire:~/butin# ls emettrice/private
emettrice.key  ocsp.key  phrase
root@pc-faussaire:~/butin# openssl req -new -key /etc/nginx/tls/boutique.key -subj '/C=FR/O=Fruitiere de Combelune/CN=boutique.combelune.example' -out faux.csr
root@pc-faussaire:~/butin# printf 'subjectAltName=DNS:boutique.combelune.example\nextendedKeyUsage=serverAuth\n' > nom.ext
root@pc-faussaire:~/butin# openssl x509 -req -in faux.csr -CA emettrice/emettrice.crt -CAkey emettrice/private/emettrice.key -passin file:emettrice/private/phrase -days 365 -extfile nom.ext -out faux.crt
Certificate request self-signature ok
subject=C = FR, O = Fruitiere de Combelune, CN = boutique.combelune.example
root@pc-faussaire:~/butin# cat faux.crt emettrice/emettrice.crt > /etc/nginx/tls/boutique.crt
root@pc-faussaire:~/butin# echo '<h1>Fruitiere de Combelune - la boutique</h1> <p>Payez ici.</p>' > /var/www/html/index.html
root@pc-faussaire:~/butin# systemctl reload nginx
```

Relisez ses commandes. Vous les connaissez **toutes** : ce sont les vôtres, celles du chapitre 14. Il n'est pas entré chez vous. Il est *devenu* vous.

Et voici ce que voit la cliente, une fois que son DNS a été trompé (l'option `--resolve` joue ce rôle) :

```console
root@pc-client:~/achats# curl -s --resolve boutique.combelune.example:443:203.0.113.66 https://boutique.combelune.example/
<h1>Fruitiere de Combelune - la boutique</h1> <p>Payez ici.</p>
```

Aucun avertissement. Le client a bien fait son travail : la chaîne est parfaite.

### 7 h 20 : comprendre

Demandez à la cliente le certificat qu'elle a reçu :

```console
root@pc-client:~/achats# openssl s_client -connect 203.0.113.66:443 -servername boutique.combelune.example < /dev/null 2> /dev/null | openssl x509 -noout -serial -issuer -startdate | tee /root/suspect.txt
serial=1F8DE8FC46F7F436B150B4F24F25C4580319BF52
issuer=C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1
notBefore=Jan  5 17:07:29 2027 GMT
```

Émis par **notre** E1. Regardons si nous l'avons signé :

```console
root@srv-ac:~# cd /root/emettrice
root@srv-ac:~/emettrice# grep -c 1F8DE8FC46F7F436B150B4F24F25C4580319BF52 index.txt
0
root@srv-ac:~/emettrice# openssl ocsp -issuer emettrice.crt -CAfile chaine.pem -serial 0x1F8DE8FC46F7F436B150B4F24F25C4580319BF52 -url http://ocsp.combelune.example/ 2> /dev/null | head -n 1
0x1F8DE8FC46F7F436B150B4F24F25C4580319BF52: unknown
```

Zéro ligne dans le registre. Et le répondeur OCSP dit `unknown` : il ne connaît pas ce numéro.

::: remember
Un certificat signé par votre clé et **absent de votre registre** : deux explications seulement. Ou bien l'un de vous a signé en contournant le registre, avec `openssl x509 -req`, comme nous l'avons fait au chapitre 28 : une question posée à voix haute suffit à le savoir. Ou bien quelqu'un d'autre a la clé. Ici, le site vend du faux fromage, et personne n'a rien signé. Ce n'est plus un incident sur un certificat. C'est la fin d'une autorité.
:::

::: question
Et si je révoquais juste ce numéro-là ?
:::

Il en a peut-être fait dix autres. Vous ne les connaissez pas, et vous ne les connaîtrez jamais tous. C'est exactement la situation de DigiNotar. Tant que E1 vit, il signe.

### 7 h 30 : le plan

La racine, elle, est à la cave, sans câble. **C'est pour ce matin que nous l'y avons mise.** Rien n'est perdu :

1. fabriquer une nouvelle émettrice, **E2**, avec une nouvelle clé ;
2. à la cave : signer E2, révoquer E1 ;
3. publier la mauvaise nouvelle ;
4. tout réémettre sous E2 ;
5. s'occuper des clients qui n'écoutent pas les listes.

Et, en même temps, prévenir. Blanche appelle la gendarmerie et la banque. Inès met un message sur la page d'accueil et sur les réseaux de la Fruitière, avec l'heure et ce que les clients doivent faire. Pas demain. Maintenant.

Qui est touché ? Tout ce que E1 a signé et qui est encore valide :

```console
root@srv-ac:~/emettrice# echeances index.txt
2027-02-04 /C=FR/O=Fruitiere de Combelune/CN=Combelune OCSP E1
2027-02-04 /C=FR/O=Fruitiere de Combelune/CN=artisans.combelune.example
2027-02-04 /C=FR/O=Fruitiere de Combelune/CN=boutique.combelune.example
2027-02-04 /C=FR/O=Fruitiere de Combelune/CN=boutique.combelune.example
2027-04-05 /C=FR/O=Fruitiere de Combelune/CN=Anselme Vuillet
2027-04-05 /C=FR/O=Fruitiere de Combelune/CN=Combelune OCSP E1
2027-04-05 /C=FR/O=Fruitiere de Combelune/CN=artisans.combelune.example
2027-04-05 /C=FR/O=Fruitiere de Combelune/CN=boutique.combelune.example
2028-01-05 /C=FR/O=Fruitiere de Combelune/CN=Blanche Perrodin
2028-01-05 /C=FR/O=Fruitiere de Combelune/CN=Combelune Horodatage
2028-01-05 /C=FR/O=Fruitiere de Combelune/CN=Ines
2028-01-05 /C=FR/O=Fruitiere de Combelune/CN=r-combelune.combelune.example
```

Voilà pourquoi on tient un registre.

::: warning
Révoquer d'abord et remplacer ensuite coupe le service pendant tout l'intervalle. Remplacer d'abord laisse le Faussaire travailler un peu plus. Il n'y a pas de bonne réponse, seulement une décision, prise par Blanche et notée avec l'heure. Ici, nous descendons **une seule fois** à la cave et nous faisons les deux.
:::

### 7 h 45 : une nouvelle émettrice

```console
root@srv-ac:~/emettrice# umask 077
root@srv-ac:~/emettrice# mkdir -p /root/emettrice2/private /root/emettrice2/emis /root/emettrice2/defis && cd /root/emettrice2
root@srv-ac:~/emettrice2# touch index.txt; echo 01 > crlnumber
root@srv-ac:~/emettrice2# openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-384 -sha384 -keyout private/emettrice.key -out emettrice.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=Combelune Emettrice E2'
Enter PEM pass phrase:
Verifying - Enter PEM pass phrase:
-----
```

```console
root@srv-ac:~/emettrice2# cat emettrice.csr
-----BEGIN CERTIFICATE REQUEST-----
MIIBRjCBzgIBADBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMjB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABP9QLDywTvY7Rw7Ihcz1e63xMcA+L2t8pdnk7BSb
5M4TpD5D4qFMrDjfIbiOLiIP3gNgidFEOmgfrCEuMfQuAZ7TlV5R1VYJHoOZaXDO
oWp9CL0rzk0GgOshWBu4nJHY76AAMAoGCCqGSM49BAMDA2cAMGQCMGVrBCKe/U/t
fbUKeUPUhnIkJlbDO2ieI7tdPmkF57VBH0g4EKp6pEmwWv5L1ePlLAIwZDDtgGPm
IUm7KagLuSIFqyEXWkV8qt9+UaS6/BdyGGISTFthVrByyMpmb3WtyuIJ
-----END CERTIFICATE REQUEST-----
```

La phrase est neuve, elle aussi. L'ancienne est dans la poche du Faussaire.

### 8 h : à la cave

Les témoins sont là, le procès-verbal aussi. On recopie la demande, on compare l'empreinte lue à voix haute, on signe :

```console
root@ac-racine:~/racine2# cd /root/racine
root@ac-racine:~/racine# cat > e2.csr <<'FIN'
-----BEGIN CERTIFICATE REQUEST-----
MIIBRjCBzgIBADBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMjB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABP9QLDywTvY7Rw7Ihcz1e63xMcA+L2t8pdnk7BSb
5M4TpD5D4qFMrDjfIbiOLiIP3gNgidFEOmgfrCEuMfQuAZ7TlV5R1VYJHoOZaXDO
oWp9CL0rzk0GgOshWBu4nJHY76AAMAoGCCqGSM49BAMDA2cAMGQCMGVrBCKe/U/t
fbUKeUPUhnIkJlbDO2ieI7tdPmkF57VBH0g4EKp6pEmwWv5L1ePlLAIwZDDtgGPm
IUm7KagLuSIFqyEXWkV8qt9+UaS6/BdyGGISTFthVrByyMpmb3WtyuIJ
-----END CERTIFICATE REQUEST-----
FIN
root@ac-racine:~/racine# openssl req -in e2.csr -noout -pubkey | openssl dgst -sha256
SHA2-256(stdin)= 6478c8ca528640f0c2292d38985451495920b76ec16d2b5e2460e8c7f4df2c47
root@ac-racine:~/racine# openssl ca -config racine.cnf -extensions v3_emettrice -days 1825 -in e2.csr -out e2.crt -notext -batch
Using configuration from racine.cnf
Enter pass phrase for /root/racine/private/racine.key:
Check that the request matches the signature
Signature ok
The Subject's Distinguished Name is as follows
countryName           :PRINTABLE:'FR'
organizationName      :ASN.1 12:'Fruitiere de Combelune'
commonName            :ASN.1 12:'Combelune Emettrice E2'
Certificate is to be certified until Jan  4 17:07:29 2032 GMT (1825 days)

Write out database with 1 new entries
Database updated
```

Et maintenant le geste que l'on espère ne jamais faire :

```console
root@ac-racine:~/racine# openssl ca -config racine.cnf -revoke emettrice.crt -crl_reason CACompromise
Using configuration from racine.cnf
Enter pass phrase for /root/racine/private/racine.key:
Revoking Certificate 03428C0EEAF478A19AB98717F345F046.
Database updated
```

```console
root@ac-racine:~/racine# openssl ca -config racine.cnf -gencrl -out racine.crl
Using configuration from racine.cnf
Enter pass phrase for /root/racine/private/racine.key:
root@ac-racine:~/racine# openssl crl -in racine.crl -noout -text | grep -A 5 "Revoked Certificates"
Revoked Certificates:
    Serial Number: 03428C0EEAF478A19AB98717F345F046
        Revocation Date: Jan  5 17:07:29 2027 GMT
        CRL entry extensions:
            X509v3 CRL Reason Code:
                CA Compromise
```

La raison est `CACompromise`. Elle dit au monde : ne croyez plus **rien** de ce que cette autorité a signé, pas même ce qui date d'avant.

::: question
C'est fini ?
:::

Non, et c'est le piège de ce TP. Au chapitre 29, pendant la relève, E1 a reçu un **second** certificat, signé par la racine R2. Même clé, même nom, autre signature. Qui fait confiance à R2 accepte toujours E1. Il faut la rayer deux fois :

```console
root@ac-racine:~/racine# cd /root/racine2
root@ac-racine:~/racine2# openssl ca -config racine.cnf -revoke e1-par-r2.crt -crl_reason CACompromise
Using configuration from racine.cnf
Enter pass phrase for /root/racine2/private/racine.key:
Revoking Certificate B0CA344BDE3D85DCA52FC07692614415.
Database updated
```

```console
root@ac-racine:~/racine2# openssl ca -config racine.cnf -gencrl -out racine.crl
Using configuration from racine.cnf
Enter pass phrase for /root/racine2/private/racine.key:
```

::: remember
On ne révoque pas une clé, on révoque **un certificat**. Si la même clé en a plusieurs, il faut les trouver tous.
:::

On remonte de la cave avec trois fichiers, tous publics :

```console
root@ac-racine:~/racine2# cat /root/racine/e2.crt /root/racine/racine.crl racine.crl
-----BEGIN CERTIFICATE-----
MIICwjCCAkmgAwIBAgIQA0KMDur0eKGauYcX80XwSTAKBggqhkjOPQQDAzBMMQsw
CQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEcMBoG
A1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMTAeFw0yNzAxMDUxNzA3MjlaFw0zMjAx
MDQxNzA3MjlaME8xCzAJBgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUg
Q29tYmVsdW5lMR8wHQYDVQQDDBZDb21iZWx1bmUgRW1ldHRyaWNlIEUyMHYwEAYH
KoZIzj0CAQYFK4EEACIDYgAE/1AsPLBO9jtHDsiFzPV7rfExwD4va3yl2eTsFJvk
zhOkPkPioUysON8huI4uIg/eA2CJ0UQ6aB+sIS4x9C4BntOVXlHVVgkeg5lpcM6h
an0IvSvOTQaA6yFYG7ickdjvo4HsMIHpMBIGA1UdEwEB/wQIMAYBAf8CAQAwDgYD
VR0PAQH/BAQDAgGGMB0GA1UdDgQWBBQC70qGdGiwWbm8jb+DrAqsnWXFODAfBgNV
HSMEGDAWgBSEf4t0fTuPB96gIOrl3LV0FkkUcDBGBggrBgEFBQcBAQQ6MDgwNgYI
KwYBBQUHMAKGKmh0dHA6Ly9wa2kuY29tYmVsdW5lLmV4YW1wbGUvcmFjaW5lLXIx
LmNydDA7BgNVHR8ENDAyMDCgLqAshipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFt
cGxlL3JhY2luZS1yMS5jcmwwCgYIKoZIzj0EAwMDZwAwZAIwRfsdmTrmeDvo1HOj
qvMoBJT5JafvyHRpNHvQl5hjyDIc80QD31AHg+1PkYJh1iTyAjAk6XHYUAGtXLqn
/nb/LWRBsYA/uikL5ulazDLUS8IzokjRjW1cFFHgsa3Ri6E9BdE=
-----END CERTIFICATE-----
-----BEGIN X509 CRL-----
MIIBNzCBvgIBATAKBggqhkjOPQQDAzBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwW
RnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2lu
ZSBSMRcNMjcwMTA1MTcwNzI5WhcNMjcwNzA0MTcwNzI5WjAxMC8CEANCjA7q9Hih
mrmHF/NF8EYXDTI3MDEwNTE3MDcyOVowDDAKBgNVHRUEAwoBAqAOMAwwCgYDVR0U
BAMCAQIwCgYIKoZIzj0EAwMDaAAwZQIxAOwYJmvxZxeAGw1Vk+mqzhyeh47beDev
EoOq6U4tx35cBcBSJgPLTFgXWAZ4XOoorwIwUWBK86XJNIw1nBjAmHu5GwFmqRa8
FNSCXbNDg6W8Ipe/ktI6R7wawOkH9tvgxkgA
-----END X509 CRL-----
-----BEGIN X509 CRL-----
MIIBOTCBvwIBATAKBggqhkjOPQQDAzBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwW
RnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2lu
ZSBSMhcNMjcwMTA1MTcwNzI5WhcNMjcwNzA0MTcwNzI5WjAyMDACEQCwyjRL3j2F
3KUvwHaSYUQVFw0yNzAxMDUxNzA3MjlaMAwwCgYDVR0VBAMKAQKgDjAMMAoGA1Ud
FAQDAgEBMAoGCCqGSM49BAMDA2kAMGYCMQD+IpSwPrMeGritLsPM6dKBC0U/d9uM
aFm8wfRr2Fa3WAMrghRl65yVVyief06jdb4CMQDIghlgMtcueeMr1eN3ykqDJI09
Zl5zZQZt413nzQiHZU+B0RWAdhFSe1wJ6D4sWCI=
-----END X509 CRL-----
```

```console
root@srv-ac:~/emettrice2# cd /root/emettrice2
root@srv-ac:~/emettrice2# cat > emettrice.crt <<'FIN'
-----BEGIN CERTIFICATE-----
MIICwjCCAkmgAwIBAgIQA0KMDur0eKGauYcX80XwSTAKBggqhkjOPQQDAzBMMQsw
CQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEcMBoG
A1UEAwwTQ29tYmVsdW5lIFJhY2luZSBSMTAeFw0yNzAxMDUxNzA3MjlaFw0zMjAx
MDQxNzA3MjlaME8xCzAJBgNVBAYTAkZSMR8wHQYDVQQKDBZGcnVpdGllcmUgZGUg
Q29tYmVsdW5lMR8wHQYDVQQDDBZDb21iZWx1bmUgRW1ldHRyaWNlIEUyMHYwEAYH
KoZIzj0CAQYFK4EEACIDYgAE/1AsPLBO9jtHDsiFzPV7rfExwD4va3yl2eTsFJvk
zhOkPkPioUysON8huI4uIg/eA2CJ0UQ6aB+sIS4x9C4BntOVXlHVVgkeg5lpcM6h
an0IvSvOTQaA6yFYG7ickdjvo4HsMIHpMBIGA1UdEwEB/wQIMAYBAf8CAQAwDgYD
VR0PAQH/BAQDAgGGMB0GA1UdDgQWBBQC70qGdGiwWbm8jb+DrAqsnWXFODAfBgNV
HSMEGDAWgBSEf4t0fTuPB96gIOrl3LV0FkkUcDBGBggrBgEFBQcBAQQ6MDgwNgYI
KwYBBQUHMAKGKmh0dHA6Ly9wa2kuY29tYmVsdW5lLmV4YW1wbGUvcmFjaW5lLXIx
LmNydDA7BgNVHR8ENDAyMDCgLqAshipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFt
cGxlL3JhY2luZS1yMS5jcmwwCgYIKoZIzj0EAwMDZwAwZAIwRfsdmTrmeDvo1HOj
qvMoBJT5JafvyHRpNHvQl5hjyDIc80QD31AHg+1PkYJh1iTyAjAk6XHYUAGtXLqn
/nb/LWRBsYA/uikL5ulazDLUS8IzokjRjW1cFFHgsa3Ri6E9BdE=
-----END CERTIFICATE-----
FIN
root@srv-ac:~/emettrice2# cat > racine.crl <<'FIN'
-----BEGIN X509 CRL-----
MIIBNzCBvgIBATAKBggqhkjOPQQDAzBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwW
RnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2lu
ZSBSMRcNMjcwMTA1MTcwNzI5WhcNMjcwNzA0MTcwNzI5WjAxMC8CEANCjA7q9Hih
mrmHF/NF8EYXDTI3MDEwNTE3MDcyOVowDDAKBgNVHRUEAwoBAqAOMAwwCgYDVR0U
BAMCAQIwCgYIKoZIzj0EAwMDaAAwZQIxAOwYJmvxZxeAGw1Vk+mqzhyeh47beDev
EoOq6U4tx35cBcBSJgPLTFgXWAZ4XOoorwIwUWBK86XJNIw1nBjAmHu5GwFmqRa8
FNSCXbNDg6W8Ipe/ktI6R7wawOkH9tvgxkgA
-----END X509 CRL-----
FIN
root@srv-ac:~/emettrice2# cat > racine-r2.crl <<'FIN'
-----BEGIN X509 CRL-----
MIIBOTCBvwIBATAKBggqhkjOPQQDAzBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwW
RnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2lu
ZSBSMhcNMjcwMTA1MTcwNzI5WhcNMjcwNzA0MTcwNzI5WjAyMDACEQCwyjRL3j2F
3KUvwHaSYUQVFw0yNzAxMDUxNzA3MjlaMAwwCgYDVR0VBAMKAQKgDjAMMAoGA1Ud
FAQDAgEBMAoGCCqGSM49BAMDA2kAMGYCMQD+IpSwPrMeGritLsPM6dKBC0U/d9uM
aFm8wfRr2Fa3WAMrghRl65yVVyief06jdb4CMQDIghlgMtcueeMr1eN3ykqDJI09
Zl5zZQZt413nzQiHZU+B0RWAdhFSe1wJ6D4sWCI=
-----END X509 CRL-----
FIN
root@srv-ac:~/emettrice2# cp ../emettrice/racine.crt .
root@srv-ac:~/emettrice2# cat emettrice.crt racine.crt > chaine.pem
root@srv-ac:~/emettrice2# openssl verify -CAfile racine.crt -crl_check -CRLfile racine.crl emettrice.crt
emettrice.crt: OK
root@srv-ac:~/emettrice2# openssl verify -CAfile racine.crt -crl_check -CRLfile racine.crl ../emettrice/emettrice.crt
C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1
error 23 at 0 depth lookup: certificate revoked
error ../emettrice/emettrice.crt: verification failed
```

Le verdict tient en deux lignes : E2 est acceptée, E1 est refusée.

### 8 h 30 : publier

```console
root@srv-ac:~/emettrice2# for n in 1:racine 2:racine-r2; do openssl crl -in ${n#*:}.crl -outform DER -out /var/www/pki/racine-r${n%%:*}.crl; done
root@srv-ac:~/emettrice2# openssl x509 -in emettrice.crt -outform DER -out /var/www/pki/emettrice-e2.crt
root@srv-ac:~/emettrice2# chmod 644 /var/www/pki/*
root@srv-ac:~/emettrice2# ls /var/www/pki
e1-par-r2.crt	  emettrice-e1.crt  r2-par-r1.crt  racine-r1.crt  racine-r2.crt
emettrice-e1.crl  emettrice-e2.crt  racine-r1.crl  racine-r2.crl
```

En regardant bien, une surprise : `racine-r2.crl` n'avait **jamais été publiée**. Son adresse est écrite dans des certificats depuis le chapitre 29, et le fichier n'existait pas. Personne ne s'en était aperçu, parce que personne n'avait eu besoin de lire cette liste. On découvre ses oublis le jour où ils comptent. Notez-le pour la suite.

::: info
Dans la vraie vie, quelqu'un aurait crié bien plus tôt : l'autorité Windows du chapitre 34. Au démarrage, AD CS vérifie si son propre certificat a été révoqué. Il cherche donc la liste de R2, ne la trouve pas, et le service refuse de démarrer, avec l'erreur `0x80092013`, « le serveur de révocation est hors connexion ». Notre simulateur ne fait pas ce contrôle. Si vous montez cette hiérarchie pour de bon, publiez la liste de la racine **avant** d'installer l'autorité Windows.
:::

### 8 h 40 : remettre l'émettrice au travail

Le règlement ne change pas, seuls les noms changent :

```console
root@srv-ac:~/emettrice2# sed -e 's|/root/emettrice|/root/emettrice2|' -e 's|emettrice-e1|emettrice-e2|g' ../emettrice/emettrice.cnf > emettrice.cnf
root@srv-ac:~/emettrice2# grep -c emettrice-e2 emettrice.cnf
7
root@srv-ac:~/emettrice2# sed -i -e 's|/root/emettrice$|/root/emettrice2|' -e 's|/root/emettrice;|/root/emettrice2;|' -e 's|emettrice-e1|emettrice-e2|' /usr/local/sbin/publier-crl /usr/local/sbin/guichet /usr/local/sbin/veilleur
root@srv-ac:~/emettrice2# grep -n emettrice2 /usr/local/sbin/*
/usr/local/sbin/guichet:4:cd /root/emettrice2; umask 077; mkdir -p defis
/usr/local/sbin/publier-crl:3:cd /root/emettrice2
/usr/local/sbin/veilleur:3:cd /root/emettrice2
```

```console
root@srv-ac:~/emettrice2# read -rsp "Phrase de E2 : " PHRASE
Phrase de E2 :
```

```console
root@srv-ac:~/emettrice2# echo "$PHRASE" > private/phrase; unset PHRASE
root@srv-ac:~/emettrice2# publier-crl
crlNumber=0x01
nextUpdate=Jan 12 17:07:29 2027 GMT
```

```console
root@srv-ac:~/emettrice2# openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout private/ocsp.key -out ocsp.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=Combelune OCSP E2' 2> /dev/null
root@srv-ac:~/emettrice2# openssl ca -config emettrice.cnf -extensions repondeur -days 90 -batch -notext -passin file:private/phrase -in ocsp.csr -out ocsp.crt 2>&1 | tail -n 1
Database updated
root@srv-ac:~/emettrice2# sed -e 's|/root/emettrice|/root/emettrice2|' -e 's|E1|E2|' /etc/systemd/system/ocsp-e1.service > /etc/systemd/system/ocsp-e2.service
root@srv-ac:~/emettrice2# systemctl daemon-reload
root@srv-ac:~/emettrice2# systemctl disable --now ocsp-e1 2> /dev/null
root@srv-ac:~/emettrice2# systemctl enable --now ocsp-e2 2> /dev/null
root@srv-ac:~/emettrice2# systemctl is-active ocsp-e2
active
```

::: warning
La phrase est de nouveau dans un fichier, à côté de la clé. Nous n'avons pas mieux ce matin, et la boutique doit rouvrir. Mais on l'écrit noir sur blanc dans le registre des écarts, avec une date de fin. Et, cette fois, la sauvegarde l'exclut.
:::

### 9 h : tout réémettre

Le robot du chapitre 36 va nous sauver la matinée. Il suffit de donner la nouvelle chaîne aux serveurs, et de lui demander de renouveler :

```console
root@pc-admin:~/atelier# cd /root/atelier
root@pc-admin:~/atelier# scp root@srv-ac:/root/emettrice2/chaine.pem chaine.pem
chaine.pem                                   100% 1803     1.8KB/s   00:00
root@pc-admin:~/atelier# scp chaine.pem root@srv-web:/etc/nginx/tls/chaine-clients.pem
chaine.pem                                   100% 1803     1.8KB/s   00:00
```

```console
root@srv-web:~/robot# cat > /usr/local/sbin/rafraichir-crl <<'FIN'
#!/bin/bash
set -e
cd /etc/nginx/tls
for nom in emettrice-e2 racine-r1; do
  curl -sf http://pki.combelune.example/$nom.crl | openssl crl -inform DER -out $nom.crl
  openssl crl -in $nom.crl -noout -CAfile chaine-clients.pem 2>&1 | grep -q "verify OK"
done
cat emettrice-e2.crl racine-r1.crl > revoques.pem
nginx -t 2> /dev/null
systemctl reload nginx
FIN
root@srv-web:~/robot# rafraichir-crl && renouveler boutique && renouveler artisans
boutique : notAfter=Feb  4 17:07:29 2027 GMT
artisans : notAfter=Feb  4 17:07:30 2027 GMT
```

Deux sites, deux nouvelles clés, zéro coupure. Sans lui, il aurait fallu refaire à la main, sous pression, tout le chapitre 18.

Pour les personnes, leurs demandes sont encore dans l'atelier. **Leurs** clés n'ont pas fui, on peut donc les garder :

```console
root@pc-admin:~/atelier# ssh root@srv-ac mkdir -m 700 -p /root/emettrice2/reprise
root@pc-admin:~/atelier# scp anselme-tls.csr ines-mail.csr blanche-mail.csr root@srv-ac:/root/emettrice2/reprise/ > /dev/null
root@pc-admin:~/atelier# ssh root@srv-ac 'cd /root/emettrice2; cp /root/horodatage/tsa.csr reprise/
signer() { openssl ca -config emettrice.cnf -batch -notext -passin file:private/phrase -extensions $1 -days $2 -in reprise/$3.csr -out reprise/$3.crt 2> /dev/null; }
signer personne 90 anselme-tls; signer v3_courrier 365 ines-mail; signer v3_courrier 365 blanche-mail; signer v3_horodatage 365 tsa
cp reprise/tsa.crt /root/horodatage/tsa.crt; ls reprise/*.crt'
reprise/anselme-tls.crt   reprise/ines-mail.crt
reprise/blanche-mail.crt  reprise/tsa.crt
root@pc-admin:~/atelier# scp root@srv-ac:/root/emettrice2/reprise/anselme-tls.crt root@srv-ac:/root/emettrice2/reprise/ines-mail.crt root@srv-ac:/root/emettrice2/reprise/blanche-mail.crt . > /dev/null
root@pc-admin:~/atelier# curl -s --cert anselme-tls.crt --key anselme-tls.key https://artisans.combelune.example/
Bonjour CN=Anselme Vuillet,O=Fruitiere de Combelune,C=FR
```

Anselme peut de nouveau entrer.

::: info
Il reste deux clients. `R-COMBELUNE` garde un certificat signé par E1, et le tunnel du chalet tombera quand son voisin lira la nouvelle liste : refaites l'inscription du chapitre 33 avec E2, c'est votre exercice. Quant à l'autorité Windows W1, elle n'a rien : elle est signée par R2, non par E1. Une bonne hiérarchie, c'est une cloison étanche.
:::

### 10 h : est-ce que ça marche ?

La vraie boutique d'abord :

```console
root@pc-client:~/achats# curl -s https://boutique.combelune.example/
<html><body><h1>Fruitiere de Combelune - la boutique</h1></body></html>
root@pc-client:~/achats# openssl s_client -connect boutique.combelune.example:443 -servername boutique.combelune.example < /dev/null 2> /dev/null | openssl x509 -noout -issuer
issuer=C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E2
```

Signée par E2. Et la fausse ? E1 est révoquée, le monde entier est prévenu :

```console
root@pc-client:~/achats# curl -s --resolve boutique.combelune.example:443:203.0.113.66 https://boutique.combelune.example/
<h1>Fruitiere de Combelune - la boutique</h1> <p>Payez ici.</p>
```

Aïe.

La cliente tombe **toujours** dans le piège. Vous savez pourquoi depuis le chapitre 24 : son programme ne lit pas les listes. Donnez-les-lui, et tout change :

```console
root@pc-client:~/achats# curl -s http://pki.combelune.example/racine-r1.crl | openssl crl -inform DER -out r1.crl
root@pc-client:~/achats# curl -s http://pki.combelune.example/emettrice-e1.crl | openssl crl -inform DER -out e1.crl
root@pc-client:~/achats# cat r1.crl e1.crl > listes.pem
root@pc-client:~/achats# curl -sS --resolve boutique.combelune.example:443:203.0.113.66 --crlfile listes.pem https://boutique.combelune.example/ 2>&1 | head -n 1
curl: (60) SSL certificate problem: certificate revoked
```

La révocation est correcte, publiée, signée, et n'atteint que ceux qui la lisent. Que faire des autres ?

### 11 h : aller jusqu'aux clients

Sur le poste de Blanche, sous Windows, même déception :

```powershell
PS C:\Users\Administrator> curl.exe -s --resolve boutique.combelune.example:443:203.0.113.66 https://boutique.combelune.example/
<h1>Fruitiere de Combelune - la boutique</h1> <p>Payez ici.</p>
```

Mais Windows possède un magasin que nous n'avons pas encore ouvert : `Disallowed`, les **certificats non autorisés**. Tout ce que l'on y range est refusé, sans lire aucune liste. Et l'on y met les **deux** certificats de E1 :

```powershell
PS C:\Users\Administrator> Invoke-WebRequest http://pki.combelune.example/emettrice-e1.crt -OutFile C:\e1.crt
PS C:\Users\Administrator> Invoke-WebRequest http://pki.combelune.example/e1-par-r2.crt -OutFile C:\e1-r2.crt
PS C:\Users\Administrator> certutil -addstore Disallowed C:\e1.crt
Disallowed "Untrusted Certificates"
Certificate "Combelune Emettrice E1" added to store.
CertUtil: -addstore command completed successfully.
PS C:\Users\Administrator> certutil -addstore Disallowed C:\e1-r2.crt
Disallowed "Untrusted Certificates"
Certificate "Combelune Emettrice E1" added to store.
CertUtil: -addstore command completed successfully.
PS C:\Users\Administrator> Get-ChildItem Cert:\LocalMachine\Disallowed | Format-List Subject, Issuer
Subject : CN=Combelune Emettrice E1, O=Fruitiere de Combelune, C=FR
Issuer  : CN=Combelune Racine R1, O=Fruitiere de Combelune, C=FR

Subject : CN=Combelune Emettrice E1, O=Fruitiere de Combelune, C=FR
Issuer  : CN=Combelune Racine R2, O=Fruitiere de Combelune, C=FR
```

```powershell
PS C:\Users\Administrator> curl.exe -sS --resolve boutique.combelune.example:443:203.0.113.66 https://boutique.combelune.example/
curl: (60) SSL certificate problem: certificate rejected
More details here: https://curl.se/docs/sslcerts.html

curl failed to verify the legitimacy of the server and therefore could not
establish a secure connection to it. To learn more about this situation and
how to fix it, please visit the web page mentioned above.
PS C:\Users\Administrator> curl.exe -s https://boutique.combelune.example/
<html><body><h1>Fruitiere de Combelune - la boutique</h1></body></html>
```

La fausse boutique est refusée, la vraie fonctionne. Dans un domaine, une stratégie de groupe pousse ce réglage sur tous les postes en une matinée.

::: info
C'est ainsi que les autorités tombées ont été bannies pour de vrai. Microsoft a mis à jour ce magasin sur toute la planète pour DigiNotar. Les navigateurs, eux, livrent leur propre liste, avec leurs mises à jour. Pour un site public, on prévient donc aussi les éditeurs des navigateurs : ils sont les seuls à pouvoir atteindre tout le monde.
:::

Pour les machines Linux, pas de magasin des interdits dans `/etc/ssl/certs`. Il reste deux armes : donner les listes à chaque programme qui sait les lire, comme notre `nginx` du chapitre 26, ou changer de racine. C'est radical, et c'est ce qu'il aurait fallu faire si la fuite avait touché la cave.

### Le soir : ce que l'on retient

On se réunit, on ne cherche pas un coupable, et l'on remplit ce tableau :

| Ce qui s'est passé | Ce que l'on change | Avant le |
|---|---|---|
| La sauvegarde contenait la clé et sa phrase | exclure `private/` ; sauvegarde de la clé séparée, chiffrée, au coffre | ce soir |
| Le partage était lisible par tous | droits revus ; une revue par trimestre | vendredi |
| Personne n'a vu les faux certificats | comparer au registre les certificats rencontrés sur le réseau | fin du mois |
| La liste de R2 n'était pas publiée | le veilleur surveille aussi les listes des racines | demain |
| La phrase de E2 est encore sur le disque | un coffre matériel, chapitre 38 | à fixer par Blanche |

La colonne de droite est la seule qui compte.

### Le bilan

De 7 h 10 à 11 h. DigiNotar a mis plus d'un mois à parler, et en est morte. Vous avez perdu une émettrice et gardé une racine, un registre et la confiance de vos clients.

::: audit
- La procédure « autorité compromise » existe-t-elle ? A-t-elle été **jouée** une fois, avec un chronomètre ?
- Connaît-on **tous** les certificats qui portent la clé de chaque autorité, y compris les certificats croisés ?
- Qui a le droit de décider de révoquer une émettrice ? Un dimanche ? Et si cette personne ne répond pas ?
- Chaque adresse de liste écrite dans un certificat répond-elle, aujourd'hui, avec une liste à jour ?
- Quels clients ignorent les listes, et comment les atteint-on ?
:::

::: summary
- Un certificat valide absent du registre, que personne chez vous n'a signé, signifie que **la clé de l'autorité a fui**.
- On remplace l'émettrice, on la révoque avec `CACompromise`, on réémet. La racine hors ligne rend cela possible en une matinée.
- On révoque **chaque** certificat qui porte la clé, y compris les croisés.
- Beaucoup de clients ignorent les listes : il faut aller les chercher, avec `Disallowed` sous Windows, avec les éditeurs pour les navigateurs.
- Prévenir vite n'est pas une option.
:::

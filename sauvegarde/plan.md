# Livre IPsec : ou j'en suis (worktree /home/user/wt-livre, branche ipsec-livre, rien de pousse)

## Fait et commite
- Avant-propos, chapitres 1 a 6 (6 = premier tunnel + TP partie 1), point de controle 01-fin-partie-1.json, controles labHealth. Tests du livre verts (4 + 3).
- Commit WIP simulateur : MSS ceiling + formes no/undo, sonde 8/8 (7 tombent sans).

## A verifier
- Echecs dans 3 fichiers de la regression MSS, NON attribues : comparer avec la base (journaux livre-mesures/reg3.log et reg4.log) :
  new_firewall/fortigate-battery-03-security-pbr-ipsec-qos (cas 141), le fichier du cas OCSP, probe-ike-crosses-the-wire-message-by-message ("two lines of the crypto list are two pairs of SAs").

## Chapitres 6-10, 12-15 faits et commites ; reste : regression fw.log, PDF, e2e, typecheck
Ordre : 07 lire IKEv1, 08 IKEv2, 09 algorithmes, 10 vie d'un tunnel, (11 strongSwan, plus tard), 12 Huawei-FortiGate, 13 politiques ou routes, 14 MTU, 15 TP. Point de controle 02-fin-partie-2.json.
La premiere source de la partie 2 porte `# Partie 2 : Construire comme un pro {.part}` et part-intro.

## Scripts mesures (copie dans /tmp/ip/livre-mesures, sorties en .out)
Lanceur : r.sh LAB SCRIPT OUT [SAVE], avec _scratch_livre.test.ts (copie dans /tmp/ip ; ne jamais commiter).
10 = ch6 ; 11 = ch7 ; 12, 13 = ch8 ; 14, 15 = ch9 ; 16 = ch10 ; 17 = ch12 ; 18 = ch13 ; 19, 20, 21 = ch14.
Labs : l10 (K-A), l12 (+T-K IKEv2), l15 (+GCM/PFS/sha384/g19), l17 (+T-A), l18 (+silo, NAT, politiques).

## Cles (src/labs/ipsecZeroToHero/keys.ts)
K-A Meule-Bise-1187 ; T-K Froment-Dore-2406 ; T-A Epeautre-Gris-3315.

## Defauts mesures, non corriges
IPSecEngine.ts :
- fragments avant chiffrement : le second n'est jamais emis (PC-ANCELIN `ping -c 2 -s 1472 10.20.0.10` par K-A : un ESP par ping, 100 % de perte).
- mode agressif : l'identite du repondeur s'affiche 0.0.0.0.
- DPD : les relances partent a chaque intervalle, pas a l'intervalle de relance.
- IKE en AES-GCM (FortiGate aes256gcm-prfsha384, IOS aes-gcm-256 / prf sha384 / group 19) : NO_PROPOSAL.
- IKEv2 : duree de vie affichee 3600 au lieu de 86400 (defaut IOS).
- `%CRYPTO-5-IKMP_SA_NOT_AUTH ... (manual)` affiche sur VRP apres `reset ike sa`, et sur IOS apres clear.
Vues et CLI :
- show crypto isakmp sa sans colonne src en MM_NO_STATE / MM_KEY_EXCH.
- IOS : `prf` accepte puis perdu de la running-config ; `debug crypto ikev2` absent.
- FortiGate : diagnose vpn tunnel list montre les selecteurs configures, pas ceux negocies, et dh=14,5 avec pfs disable ; aucun evenement VPN au journal ; debug ike imprime des lignes de flux.
- VRP : dpd retransmit-interval, prf, `display ike sa v2` refuses.
- tcpdump : CDP imprime en hexadecimal sans -v.
- ip xfrm (vues), genpkey X25519/DH, `kill %1; wait`, vsftpd.log, comptes par defaut Huawei, routing-table VRP sans /32.
- IOS `crypto isakmp aggressive-mode disable` accepte mais jamais evalue : apres la commande sur R-KERMARIC, R-ANCELIN en `exchange-mode aggressive` monte encore son tunnel (IPSecEngine.aggressiveMode n'est qu'un drapeau d'emission).
## Runner partie 2 : src/__tests__/unit/labs/_scratch_p2.test.ts (non commite), sortie /tmp/lv/p2.out et p2.fail, FROM=ch08 pour filtrer
- FortiOS : plusieurs phase2-interface (IpsecProgramming.ts) corrige, regression en cours /tmp/lv/fw.log ; etapes ch12-ch15 ecrites dans partTwo.ts, prose a ecrire
- Partie 2 terminee : regression, typecheck, PDF, e2e faits. Reste le chapitre 11 (agent wt-swan).

# PARTIE 3 (chapitres 16 a 21) : etat
Fait et commite : fusion mandeng (avant le chapitre 11), ch07 aggressive-mode disable, NAT-T (tcpdump UDP-encap, keep alive charon et Windows), NAT expire pour le paquet, openssl ca -config (WIP, regression dans /tmp/lv/o.log, liste /tmp/lv/o.txt).
A faire, dans l'ordre :
1. Lire /tmp/lv/o.log ; puis `git merge --no-edit mandeng` (chapitre 11, journal VPN FortiGate), rejouer le livre (/tmp/lv/book.sh).
2. Chapitre 16 : etapes dans src/labs/ipsecZeroToHero/steps/partThree.ts (CROSSING_A_NAT). Exercice a finir : la box refuse udp 4500 (ACL HOTEL sur Gi0/1), l'etape ch16-exo-ecouter est provisoire ; ajouter reparation, vue finale, suppression de VPN-ESSAI (politiques 30 et 31). Brancher BOOK_PARTS partie-3, labHealth 03, ecrire sources/16-*.md (2500-3500 mots), figures.
3. Chapitres 17-18, script mesure : /tmp/lv/41.txt (AC sur SRV-ERP, ca.cnf, FGT) + /tmp/lv/43.txt (Kermaric : trustpoint terminal, enroll, import, profil rsa-sig). Lanceur /tmp/lv/r.sh avec /tmp/ip/_scratch_livre.test.ts (options capture=NOM et typed=$NOM).
4. Defauts Cisco PKI a corriger AVANT le chapitre 18 :
   a. profil IKEv2 : `pki trustpoint <nom> [sign|verify]`, `no keyring`, `no authentication` refuses (CiscoIPSecIKEv2Commands.ts) ;
   b. certAuthOf (IPSecEngine) : le certificat est global au routeur au lieu de suivre le profil (rsa-sig / pre-share) ; verifier que Kermaric-Ancelin en PSK tient dans la meme session ;
   c. certificats, cle privee et cryptoKeys d'un trustpoint perdus a l'export/import de topologie (topologySerializer.ts) ;
   d. la CRL n'est pas telechargee depuis le CDP du certificat recu (seulement par SCEP) ; modele synchrone : http/ocsp/OcspHttpClient.ts ; RFC 5280 : DER ;
   e. texte du message IKMP_INVAL_CERT (IOS : « Certificate received from A.B.C.D is bad: ... »).
   Treval n'a pas de politique de sortie : en ajouter une avec NAT pour publier la CRL sur SRV-EXTRANET (nginx installe mais desactive : systemctl enable --now nginx).
5. Chapitres 19 (Solene, Windows + journal VPN FortiGate), 20 (Yannick), 21 TP : script = sonde probe-two-roamers-behind-one-nat-reach-the-fortigate. Puis 03-fin-partie-3.json, labHealth, e2e, PDF, typecheck. Allonger les chapitres 7 a 15.
- Chapitre 16 commite. En cours : defauts Cisco PKI (a a e) avant les chapitres 17-18.
# Partie 4 (worktree /home/user/wt-partie4, branche ipsec-partie4)
Chapitres 22 a 28 + annexes. Numeros : 16-21 = partie 3 (agent livre). 22 methode, 23 phase 1, 24 monte mais rien ne passe, 25 durcir, 26 auditer, 27 TP une journee aux Moulins, 28 Et maintenant ?, annexes A B C (29, 30, 31).
Mesures : /tmp/ip/p4/*.txt (scripts) *.out, lanceur /tmp/ip/p4/run.sh LAB SCRIPT OUT [SAVE].
## Defauts mesures
- FGT `get vpn ipsec stats tunnel` : selectors up = total meme si un selecteur est tombe.
- IOS `show crypto session` : aucune ligne pour un pair de crypto map sans SA (vrai IOS : Session status: DOWN).
- VRP display ike sa verbose IKEv1 : pas de cookie initiateur, cookie repondeur a moitie nul.
- IOS `show crypto session` : IKE inactive sans SA IPsec -> doit dire DOWN-NEGOTIATING (table 74 de la ref. S-Z), et lister les pairs sans SA en DOWN avec IPSEC FLOW / Active SAs: 0.
- VRP : IKEv1 propose TOUTES les ike proposal, pas celle de l'ike peer (vu en mode agressif : transform=2) ; echec IKEv2 note v1 dans display ike sa / error-info.
- FGT journal : echecs avec cookies perimes ou a zero, evenement delete_phase1_sa pour une SA qui n'a jamais existe.
- VRP `nat outbound ACL` sur le WAN ne traduit rien tant qu'on n'a pas tape un `nat inside` qui n'existe pas en VRP.
- tcpreplay d'un pcap ESP : les paquets rejoues n'atteignent pas le compteur Replay Failure (charge ESP opaque).
- iptables : cible TCPMSS absente (--clamp-mss-to-pmtu, --set-mss).
- FGT journal : in_spi sans guillemets quand il n'a que des chiffres.
- charon : rightid jamais verifie cote initiateur ; identite FQDN affichee avec son '@' (vrai charon : sans). A voir avec la branche livre.
- FGT : refus d'identite (peertype one / peerid) comme repondeur : rien au journal VPN.
## Ou j'en suis
- Moteur commite en WIP : E1 show crypto session DOWN / DOWN-NEGOTIATING ; E2 VRP ike-proposal du pair + version v2 dans les echecs ; E3 journal FGT (cookies, spi entre guillemets, selecteurs up) ; E4 nat outbound VRP sans `nat inside` ; E5 ESP d'un pcap rejoue par tcpreplay. Sondes a ecrire, regression a faire.
- NON fait : iptables TCPMSS, rightid de charon, @ des identites.
- Mesures faites : a (visite), b (phase 1), c (phase 2/data), d (rejeu, identite), e (IKEv2 Kermaric-Ancelin).
- Ensuite : chapitres 22 a 28 et annexes (aucun ecrit). Audit : `display local-user` d'Ancelin montre alice, bob, carl, dave : constat a relever.
- 22 et 23 ecrits et commites (sources + etapes ; rendu a generer a la fin). Suite : 24. Regression moteur a relancer : /tmp/ip/p4/reg.lst (78 fichiers), un seul echec vu (8.08, corrige).
- 24 commite. Suite : 25 (labs intermediaires /tmp/ip/p4/l23.json, l24.json).
- 25 commite (moteur : TCP du routeur par la crypto map, propositions IKEv2 du pair VRP, iptables -p esp, hmac-sha1-96). Lab /tmp/ip/p4/l25.json. Suite : 26 audit.
- Defauts laisses : cle RSA (crypto key generate / rsa local-key-pair) non exportee -> SSH refuse apres import ; ESP ne passe pas par iptables INPUT ; no ip access-list retire aussi l'access-group ; UDP emis par un routeur (syslog) ne passe pas par la crypto map ; nat inside accepte en VRP ; charon rightid non verifie.
- 26 commite (moteur : MTU du tunnel pour les reponses TCP du routeur). Lab /tmp/ip/p4/l26.json. Suite : 27 TP (tunnel neuf Ancelin-Brezac, 3 pannes en chaine Treval-Ancelin, fausse alerte page web, panne FORWARD Brezac).
# ipsec-swan : reste a faire (worktree /home/user/wt-swan, sans push)
FAIT et commite : fusion du nouveau mandeng, Charon.ts adapte, ESP dans UDP 4500 (NOMADE-LNX ping 2/2),
plusieurs CHILD_SA par IKE_SA, renouvellements sur place ; sondes 18/18 et 15/15.
1. Grand ensemble : /tmp/ip-swan/t5.txt, journal /tmp/ip-swan/t5.log.
2. Typecheck (tsc tue faute de memoire) : comparer a mandeng.
3. Rejouer /tmp/ip-swan/c.txt et d.txt. 4. Rapport.
# Chantier du livre « IPsec, de zero a heros » (modele : tutoriels/rman-de-zero-a-heros)
Trois agents : vues (ecrans Huawei VRP + Cisco), strongswan (passerelle, repondeur, ip xfrm, cles publiques), livre (partie 1 et infrastructure). Moteur IKE par etapes : session principale.
## Table des matieres
00 Avant-propos
P1 Les fondations : 1 Pourquoi chiffrer ; 2 Le laboratoire ; 3 Boite a outils du cryptographe ; 4 Se mettre d'accord en public ; 5 Sous le capot d'IPsec ; 6 Notre premier tunnel (Cisco-Huawei IKEv1) + TP
P2 Construire : 7 Lire une negociation IKEv1 ; 8 IKEv2 (FortiGate-Cisco) ; 9 Choisir ses algorithmes (PFS, durees) ; 10 La vie d'un tunnel (renouvellement, DPD, clear) ; 11 strongSwan passerelle (Linux-FortiGate) ; 12 Huawei-FortiGate et dictionnaire ; 13 Politiques ou routes, filtrage, exemption NAT ; 14 MTU/MSS ; TP
P3 Les nomades : 15 NAT-T ; 16 Autorite de certification ; 17 Certificats site a site ; 18 Solene a l'hotel (Windows IKEv2 EAP) ; 19 Yannick (Linux) ; 20 TP
P4 Depanner, durcir, auditer : 21 Methode ; 22 La phase 1 ne monte pas ; 23 Le tunnel est monte mais rien ne passe ; 24 Durcir ; 25 Auditer ; 26 TP une journee aux Moulins ; 27 Et maintenant
Annexes A quelle commande pour quelle question (5 marques) ; B dictionnaire d'une marque a l'autre ; C messages d'erreur
## Etat au 24/12 10 h UTC
Pousse sur mandeng : partie 1 du livre (ch. 0-5), moteur IKE par etapes, vues VRP/IOS, NAT-T a plusieurs clients.
Branches locales en cours : ipsec-swan (strongSwan), ipsec-livre (ch. 6 et partie 2).
Script mesure pour la partie 3 (CA sur SRV-ERP, tftp, FortiGate dial-up EAP, Windows et Linux a l'hotel) : voir la sonde probe-two-roamers-behind-one-nat-reach-the-fortigate.test.ts.
A faire ensuite : verifier le livre FortiGate (test + labs) apres le nouveau moteur, partie 3, partie 4, annexes, PDF, e2e.

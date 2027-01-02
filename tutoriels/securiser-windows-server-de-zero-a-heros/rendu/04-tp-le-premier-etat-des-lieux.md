## TP : le premier état des lieux

Un médecin n'écrit pas d'ordonnance avant d'avoir examiné son patient. Avant de corriger quoi que ce soit, nous allons **ausculter** `SRV-ARPEGE`. C'est un travail pratique : l'énoncé d'abord, les indices ensuite, la correction à la fin. Essayez d'abord seul !

### Le cahier des charges

Vous venez d'être chargé de l'informatique du Cabinet Arpège. Vous ne connaissez pas la machine. Votre mission : **dresser, depuis la console PowerShell de `SRV-ARPEGE` connecté en `Administrator`, la liste de ses dix premiers défauts**, sans rien modifier. Pour chacun, notez la **commande** utilisée pour le constater et la **gravité** (critique, élevée, moyenne).

Voici les questions à se poser, une par thème :

1. **Comptes.** Quels comptes existent ? Lesquels sont actifs ? Y en a-t-il d'inutiles ?
2. **Administrateurs.** Qui fait partie du groupe `Administrators` ? Est-ce justifié ?
3. **Mots de passe.** Quelle est la politique de mots de passe ? Impose-t-elle une longueur minimale ? Bloque-t-elle un compte après des essais ratés ?
4. **Partages.** Quels dossiers sont partagés sur le réseau, et avec quels droits ?
5. **Portes ouvertes.** Quels ports TCP écoutent sur le réseau ?
6. **Pare-feu.** Est-il actif ? Que fait-il par défaut des connexions entrantes ?
7. **SMB.** Quelle version du protocole de partage est active ? Les échanges sont-ils signés ?
8. **Bureau à distance.** Est-il activé ?
9. **Audit.** Quels événements de sécurité le serveur surveille-t-il ?
10. **Journaux.** Que raconte le journal de sécurité ?

::: info
Ne touchez à rien : un état des lieux **ne modifie jamais** ce qu'il observe. Si vous constatez un défaut, notez-le ; nous le corrigerons dans les chapitres suivants.
:::

### Indices

- `Get-LocalUser` et `Get-LocalGroupMember` répondent aux questions 1 et 2 ;
- `net accounts` affiche la politique de mots de passe ;
- `Get-SmbShare` et `Get-SmbShareAccess` listent les partages et leurs droits ;
- `Get-NetTCPConnection -State Listen` liste les ports en écoute ;
- `Get-NetFirewallProfile` interroge le pare-feu ;
- `Get-SmbServerConfiguration` donne les réglages du serveur de fichiers ;
- le réglage du Bureau à distance est rangé dans le **registre**, la grande armoire où Windows garde ses réglages (nous l'ouvrirons au chapitre 22). En attendant, recopiez : `reg query "HKLM\SYSTEM\CurrentControlSet\Control\Terminal Server" /v fDenyTSConnections`. Le nom veut dire « refuser les connexions » ;
- `auditpol /get '/category:Logon/Logoff,Object Access'` affiche deux chapitres de la stratégie d'audit : les ouvertures de session et l'accès aux objets ;
- `Get-WinEvent -LogName Security -MaxEvents 3` lit les trois derniers événements du journal de sécurité.

### Correction

**1. Les comptes.**

```powershell
PS C:\> Get-LocalUser | Format-Table Name,Enabled,Description
Name           Enabled Description
----           ------- -----------
Administrator     True Built-in account for administering the computer/domain
DefaultAccount   False A user account managed by the system.
Guest            False Built-in account for guest access to the computer/domain
marie             True Comptable
paul              True Collaborateur
stagiaire         True Compte oublie
```

Six comptes en tout, dont quatre actifs ordinaires : `Administrator`, `marie`, `paul`, et un `stagiaire` dont la description (« Compte oublié ») en dit long. `Guest` et `DefaultAccount` sont désactivés : c'est normal, Windows les crée ainsi. **Défaut n°1 (élevé)** : un compte oublié, qui peut encore servir à entrer. *Commande : `Get-LocalUser`.*

**2. Les administrateurs.**

```powershell
PS C:\> Get-LocalGroupMember Administrators | Format-Table Name,PrincipalSource
Name                     PrincipalSource
----                     ---------------
SRV-ARPEGE\Administrator Local
SRV-ARPEGE\marie         Local
SRV-ARPEGE\stagiaire     Local
```

Trois comptes ont les pleins pouvoirs sur la machine : `Administrator`, `marie` et `stagiaire`. Marie est comptable : elle n'a pas besoin de gérer le serveur. Quant au stagiaire… **Défaut n°2 (critique)** : des droits d'administration distribués sans raison. *Commande : `Get-LocalGroupMember Administrators`.*

**3. Les mots de passe.**

```powershell
PS C:\> net accounts
Force user logoff how long after time expires?:       Never
Minimum password age (days):                          0
Maximum password age (days):                          42
Minimum password length:                              0
Length of password history maintained:                None
Lockout threshold:                                    Never
Lockout duration (minutes):                           30
Lockout observation window (minutes):                 30
Computer role:                                        SERVER
The command completed successfully.
```

Deux lignes sautent aux yeux : `Minimum password length: 0`, donc un mot de passe **vide** est autorisé, et `Lockout threshold: Never`, donc un compte n'est **jamais verrouillé** quel que soit le nombre d'essais. Un robot peut essayer des millions de mots de passe sans jamais être arrêté. **Défaut n°3 (critique)**. *Commande : `net accounts`.*

**4. Les partages.**

```powershell
PS C:\> Get-SmbShare | Format-Table Name,Path
Name   Path
----   ----
ADMIN$ C:\Windows
C$     C:\
Compta C:\Compta
IPC$
PS C:\> Get-SmbShareAccess -Name Compta | Format-Table AccountName,AccessControlType,AccessRight
AccountName AccessControlType AccessRight
----------- ----------------- -----------
Everyone    Allow             Full
```

Le dossier `C:\Compta` est partagé sous le nom `Compta`, et l'accès est accordé à **`Everyone`** (tout le monde) en contrôle **`Full`** (lire, modifier, supprimer, changer les droits). **Défaut n°4 (critique)**. Les partages `ADMIN$`, `C$` et `IPC$` sont créés par Windows : nous les expliquerons au chapitre 8. *Commandes : `Get-SmbShare`, `Get-SmbShareAccess`.*

**5. Les portes ouvertes.**

```powershell
PS C:\> Get-NetTCPConnection -State Listen | Where-Object LocalAddress -notlike "*:*" | Sort-Object LocalPort | Format-Table LocalPort,LocalAddress
LocalPort LocalAddress
--------- ------------
      135 0.0.0.0
      139 192.168.20.10
      445 0.0.0.0
     3389 0.0.0.0
     5985 0.0.0.0
    49664 0.0.0.0
    49665 0.0.0.0
    49666 0.0.0.0
    49667 0.0.0.0
    49668 0.0.0.0
    49669 0.0.0.0
```

Le serveur écoute sur les ports `135` (RPC), `139` et `445` (partage de fichiers), `3389` (Bureau à distance) et `5985` (administration à distance, WinRM). L'adresse **`0.0.0.0`** veut dire *toutes* ses adresses, et `192.168.20.10` est justement celle par laquelle on lui parle : ces ports sont donc ouverts à tout le réseau, Internet compris. Les six derniers, de `49664` à `49669`, appartiennent à des services internes de Windows ; nous les démasquerons au chapitre 15. (Le filtre `-notlike "*:*"` écarte les lignes IPv6, qui répètent les mêmes ports.) **Défaut n°5 (élevé)**. *Commande : `Get-NetTCPConnection -State Listen`.*

**6. Le pare-feu.**

```powershell
PS C:\> Get-NetFirewallProfile | Format-Table Name,Enabled,DefaultInboundAction,DefaultOutboundAction
Name    Enabled DefaultInboundAction DefaultOutboundAction
----    ------- -------------------- ---------------------
Domain  True    Allow                Allow
Private True    Allow                Allow
Public  True    Allow                Allow
```

Le pare-feu est activé (`Enabled True`) sur ses trois profils, mais sa politique entrante par défaut est **`Allow`** : il laisse tout passer, sauf ce qu'une règle bloque explicitement. Un pare-feu qui autorise tout par défaut est un pare-feu qui ne protège rien. **Défaut n°6 (critique)**. *Commande : `Get-NetFirewallProfile`.*

**7. SMB.**

```powershell
PS C:\> Get-SmbServerConfiguration | Select-Object EnableSMB1Protocol,EnableSMB2Protocol,RequireSecuritySignature
EnableSMB1Protocol EnableSMB2Protocol RequireSecuritySignature
------------------ ------------------ ------------------------
             False               True                    False
```

Bonne nouvelle : SMB version 1 (`EnableSMB1Protocol False`), le vieux protocole à l'origine de bien des ravages, est désactivé. Mauvaise nouvelle : `RequireSecuritySignature False` : les échanges SMB ne sont pas signés, ce qui permet à un intermédiaire de les modifier au passage. **Défaut n°7 (moyen)**. *Commande : `Get-SmbServerConfiguration`.*

**8. Le Bureau à distance.**

```powershell
PS C:\> reg query "HKLM\SYSTEM\CurrentControlSet\Control\Terminal Server" /v fDenyTSConnections
HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Control\Terminal Server
    fDenyTSConnections    REG_DWORD    0x0
```

La valeur `fDenyTSConnections` vaut `0` : le serveur **accepte** les connexions du Bureau à distance. C'est parfois nécessaire, mais jamais sans précaution. Ici, rien ne limite qui peut s'y connecter. **Défaut n°8 (élevé)**. *Commande : `reg query`.*

**9. L'audit.**

```powershell
PS C:\> auditpol /get '/category:Logon/Logoff,Object Access'
System audit policy
Category/Subcategory                      Setting
Logon/Logoff
  Logon                                   Success and Failure
  Logoff                                  Success
  Account Lockout                         Success
  IPsec Main Mode                         No Auditing
  IPsec Quick Mode                        No Auditing
  IPsec Extended Mode                     No Auditing
  Special Logon                           Success
  Other Logon/Logoff Events               No Auditing
  Network Policy Server                   Success and Failure
  User / Device Claims                    No Auditing
  Group Membership                        No Auditing
Object Access
  File System                             No Auditing
  Registry                                No Auditing
  Kernel Object                           No Auditing
  SAM                                     No Auditing
  Certification Services                  No Auditing
  Application Generated                   No Auditing
  Handle Manipulation                     No Auditing
  File Share                              No Auditing
  Filtering Platform Packet Drop          No Auditing
  Filtering Platform Connection           No Auditing
  Other Object Access Events              No Auditing
  Detailed File Share                     No Auditing
  Removable Storage                       No Auditing
  Central Policy Staging                  No Auditing
```

Le serveur enregistre bien les ouvertures de session (`Logon`) en succès **et** en échec, mais rien sur l'accès aux fichiers ni aux partages. Si quelqu'un lit le dossier de la compta cette nuit, personne ne le saura. **Défaut n°9 (moyen)**. *Commande : `auditpol /get`.* Notez les apostrophes autour de l'argument entier : sans elles, PowerShell couperait la liste à l'espace d'`Object Access`.

**10. Le journal de sécurité.**

```powershell
PS C:\> Get-WinEvent -LogName Security -MaxEvents 3 | Format-Table Id,Message
  Id Message
  -- -------
4799 A security-enabled local group membership was enumerated.
4624 An account was successfully logged on.
4634 An account was logged off.
```

Le journal de sécurité contient des événements, chacun avec son numéro : `4624` (une session s'est ouverte), `4799` (quelqu'un a lu la liste des membres d'un groupe : c'est nous, à la question 2). Selon le moment, vous croiserez aussi `4634` (une session s'est fermée) ou `4672` (une session a reçu des privilèges d'administrateur). Il est tenu, mais **personne ne le lit** et il n'est envoyé nulle part : si le serveur était compromis, l'attaquant effacerait la seule copie. **Défaut n°10 (moyen)**. *Commande : `Get-WinEvent`.*

### Le bilan

| N° | Défaut | Gravité | Corrigé au chapitre |
|----|--------|---------|---------------------|
| 1 | Un compte oublié (`stagiaire`) est encore actif | élevée | 5 |
| 2 | Trop de comptes administrateurs | critique | 5 et 9 |
| 3 | Aucune exigence sur les mots de passe, aucun verrouillage | critique | 6 |
| 4 | Le partage `Compta` est ouvert à tous en contrôle total | critique | 7 et 8 |
| 5 | Onze ports ouverts à tout le réseau | élevée | 15 et 16 |
| 6 | Pare-feu qui laisse tout entrer par défaut | critique | 16 |
| 7 | Échanges SMB non signés | moyenne | 8 |
| 8 | Bureau à distance ouvert à tous | élevée | 11 et 12 |
| 9 | Audit incomplet | moyenne | 24 |
| 10 | Journaux ni surveillés ni exportés | moyenne | 25 |

Nous n'avons examiné ni les **correctifs** installés, ni l'**antivirus**, ni les **services** inutiles : les chapitres 18 à 21 y reviennent.

::: warning
Un attaquant n'a besoin que d'**un seul** de ces défauts. Vous, vous devez tous les corriger. C'est pour cela que la défense est plus difficile que l'attaque, et que la méthode compte plus que le talent.
:::

::: summary
- Avant de corriger, on **observe** : un état des lieux ne modifie rien.
- On examine, dans l'ordre : **comptes**, **administrateurs**, **mots de passe**, **partages**, **ports ouverts**, **pare-feu**, **SMB**, **Bureau à distance**, **audit**, **journaux**.
- Notre serveur cumule dix défauts, dont plusieurs critiques : des droits trop larges, des mots de passe sans exigence, un pare-feu sans règle de blocage et un partage ouvert à tous.
- Chaque défaut a une **commande de constat** et une **gravité** : c'est l'ossature de tout audit.
- Dans la suite, chaque chapitre ferme une ou plusieurs de ces portes.
:::

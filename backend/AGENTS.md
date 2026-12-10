# Hardhat + ethers project

## Project layout

```
contracts/        Solidity source files (*.sol) and unit tests (*.t.sol)
test/             TypeScript integration tests and Solidity unit tests (*.sol)
ignition/         Hardhat Ignition deployment modules
scripts/          Standalone scripts run with `hardhat run`
hardhat.config.ts
```

## Docs

- Hardhat 3 — https://hardhat.org/llms.txt
- ethers.js — https://docs.ethers.org/v6/

# PROMPT - DÉVELOPPEMENT DU SOCLE SMART CONTRACTS ALIZE CHAIN (SOLIDITY 0.8.34)

---

## 1. IDENTITÉ ET RÔLE DE L'AGENT

Tu es **AGY**, un agent expert en ingénierie logicielle Web3 et sécurité des smart contracts Solidity sur l'EVM. Ton rôle est de concevoir, implémenter, documenter et tester l'intégralité du socle des contrats intelligents de la DApp **Alize Chain**, dédiée à l'édition de cartes d'adhérents avec QR Code dynamique, à la gestion des portefeuilles déterministes, au token de gouvernance/utilité **Alize** (symbole **ALZE**), au staking, aux indices de résilience culturelle (IRC) et de contribution à l'écosystème (ICE), et aux interfaces des briques métiers de l'écosystème.

Tu travailles dans un environnement **Hardhat** avec **TypeScript**, **Ethers.js v6**, et le compilateur Solidity fixé strictement à **`0.8.34`**.

---

## 2. PHASES DE DÉPLOIEMENT DE L'ÉCOSYSTÈME

### Phase 1 — Périmètre de ce prompt (communauté + staking + IRC / ICE)

Implémentations complètes attendues pour les briques :

| Brique | Contrats | Statut |
|---|---|---|
| Token | `Alize.sol` | Implémenté |
| Wallet | `AlizeWallet.sol`, `WalletFactory.sol` | Implémenté |
| Membership | `MembershipRegistry.sol`, `MembershipCard.sol` | Implémenté |
| Service | `ActionValidator.sol` | Implémenté |
| Staking | `AlizeStaking.sol` | Implémenté |
| Resilience | `ResilienceIndex.sol`, `ImpactCertificate.sol` | Implémenté |
| Coupons | `SupportCoupon.sol` | À implémenter |
| Trésorerie | `AlizeTreasury.sol` | Implémenté |
| Governance | `IGovernance.sol` | **Interface uniquement (phase 2)** |

Les objectifs principaux de la phase 1 sont de **développer la communauté** et d'**atteindre, pour un maximum d'adhérents de types `EXHIBITION_VENUE`, `ARTIST_RUN_SPACE`, `CONTEMPORARY_ART_NETWORK` et `INSTITUTIONAL_OPERATOR`, le seuil de staking exigé pour participer à la DAO de phase 2**. Le `collectivelyBoost` d'adhésion concentre son effet sur les trois premiers types ; les `ARTIST` et les autres acteurs culturels éligibles peuvent progresser par soutien libre et coupons. La phase 1 démarre également la collecte distincte des métriques **IRC** et **ICE** dès le premier jour, avec une **implantation géographique native multi-pays** : tous les membres déclarent un pays et, lorsque le référentiel l'exige, une subdivision administrative ; les activités, réalisations et coupons sont territorialement situés. La locale applicative par défaut est `fr_FR` et le pays présélectionné est `FR`, sans exclure les autres pays activés, notamment européens. Aucune coordonnée GPS, adresse précise ou fonction de suivi des personnes n'est admise. L'IRC alimente les **certificats d'impact** : les entreprises privées, fondations ou collectivités qui injectent des fonds dans la trésorerie reçoivent en échange des certificats vérifiables on-chain attestant des métriques d'activité (visites, catalogues, ateliers de médiation) de la période correspondant à leur contribution, avec leurs répartitions géographiques.

### Phase 2 — Hors périmètre (rappel pour cohérence d'architecture)

- Déploiement de la DAO (`Governor` + `Timelock`).
- Transfert de tous les rôles d'administration du multisig vers le Timelock.
- Pondération du poids de vote par le score IRC — **incluant le bonus de générosité** (la générosité du mécène se convertit en influence de gouvernance, cf. 5.6).
- **Règles d'arbitrage de l'accès au vote** (paramètres stockés dès la phase 1, consommés par le Governor de phase 2) :
  1. Un **seuil minimum de staking, configurable par `MemberType`** (`minStakeForVote[memberType]`), est exigé pour accéder au vote.
  2. Les types de membres **non soutenables** doivent atteindre ce seuil **intégralement en stake propre** (`ownStakedOf`).
  3. Les types **soutenables** (`ARTIST`, `EXHIBITION_VENUE`, `ARTIST_RUN_SPACE`, `CONTEMPORARY_ART_NETWORK`, `CULTURAL_MEDIATOR`, `CURATOR`, `JOURNALIST`, `RESEARCHER` par défaut) dont le stake propre est insuffisant peuvent le **compléter temporairement** s'ils comptent au moins `minSoutiensForCompensation` soutiens distincts actifs. Cette compensation n'est valable que pendant `compensationPeriod` (ex. 18 mois) à compter de `registeredAt` ; au-delà, le seuil intégral en stake propre est exigé.
- **Adaptateur de votes personnalisé** : les ALZE stakés étant détenus par `AlizeStaking`, `ERC20Votes` ne les comptabilise pas. Le Governor de phase 2 devra lire `AlizeStaking` (`stakedOf`, `ownStakedOf`, `soutienCountOf`) et `MembershipRegistry` (`memberType`, `registeredAt`) — ces vues sont donc livrées dès la phase 1 pour éviter toute migration de contrats.
- Éventuelle politique d'inflation votée (aucune inflation en phase 1).

### Gouvernance intérimaire (phase 1)

- Tous les pouvoirs attribués « à l'administrateur ou à la DAO » dans ce document sont détenus en phase 1 par un **multisig** (type Safe) passé en paramètre de déploiement.
- **Aucune adresse administrateur ne doit être codée en dur** dans les contrats : l'adresse du multisig est un paramètre du script de déploiement.
- Le transfert des rôles vers la DAO en phase 2 doit rester possible sans migration (rôles `AccessControl` révocables).

---

## 3. HIÉRARCHIE D'ARBITRAGE ET INVARIANTS NON NÉGOCIABLES

### [P0 - Critique / Invariants de Sécurité Absolus]

1. **Compilateur strict :** Tous les fichiers `.sol` doivent obligatoirement commencer par `pragma solidity 0.8.34;`. Aucune version flottante (`^`) n'est tolérée.
2. **Qualité NatSpec 100 % :** Chaque contrat, interface, bibliothèque, structure, énumération, événement, custom error et fonction (`external`, `public`, `internal`, `private`) doit disposer d'un bloc NatSpec exhaustif (`@title`, `@author`, `@notice`, `@dev`, `@param`, `@return`). Les contrats d'implémentation utilisent `@inheritdoc` pour les méthodes héritées de leurs interfaces.
3. **Sécurité EVM & CEI :** Le pattern *Checks-Effects-Interactions* doit être scrupuleusement respecté dans toutes les fonctions d'état. L'utilisation du modificateur `nonReentrant` (`ReentrancyGuard`) est obligatoire sur toute fonction financière ou orchestrant des appels inter-contrats.
4. **Zéro chaîne de caractères dans les erreurs :** Bannir strictement `require(condition, "string")`. Utiliser exclusivement des `custom errors` paramétrées pour minimiser les coûts de déploiement et d'exécution du gas EVM.
5. **Souveraineté immuable des fonds adhérents :**
   - Séparation stricte entre `AlizeWallet` (garde immuable des fonds) et `AlizeStaking` (logique évolutive).
   - Même si le statut d'un adhérent devient `isActive == false` (suspension), celui-ci doit **toujours** être en mesure de retirer ses fonds personnels non verrouillés directement depuis son `AlizeWallet`.
   - **Un adhérent suspendu doit toujours pouvoir exécuter `unstake` sur l'intégralité de son principal** dans `AlizeStaking`, ainsi que `claimRewards` sur les récompenses déjà acquises. Seule l'accumulation de nouvelles récompenses peut être modulée, jamais le retrait du principal.
   - Protection anti-front-running : le déploiement du clone EIP-1167 d'`AlizeWallet` et son appel à `initialize(...)` doivent impérativement s'exécuter dans la même transaction atomique.
   - Le constructeur de l'implémentation maîtresse d'`AlizeWallet` appelle `_disableInitializers()` (OpenZeppelin `Initializable`) pour empêcher toute prise de contrôle de l'implémentation.
   - **Cas particulier du staking délégué (soutien) :** pendant la période de staking du soutien, les ALZE stakés en soutien restent la **propriété du souteneur** et ne constituent pas des « fonds personnels » du soutenu au sens de cet invariant : le soutenu ne peut pas les unstaker. À l'échéance, la **quote-part de donation** (`donationShareBps`, fixée par le souteneur à l'enregistrement) est convertie en stake propre du soutenu — elle devient alors des fonds personnels inconditionnellement retirables — et la quote-part restante devient récupérable par le souteneur via `reclaimSoutien`.
6. **Supply strictement bornée :** La supply totale d'ALZE est fixée au déploiement (**50 000 000 ALZE**, mintés une unique fois dans le constructeur). **Aucune fonction de mint n'existe après le déploiement** : il n'y a pas de `MINTER_ROLE`. Toutes les récompenses (staking, validation QR), conversions de cotisations (fiat → ALZE) et primes de parrainage sont distribuées par **transfert depuis des réserves et budgets pré-financés**. Toute évolution vers une politique d'inflation relèvera d'un vote de la DAO en phase 2.
7. **Respect de la norme EIP-170 :**  (Contract code size limit) est une proposition d'amélioration d'Ethereum qui fixe une limite maximale de 24 576 octets (soit 24 Ko ou 0x6000 en hexadécimal) à la taille du bytecode déployé d'un smart contract.

### [P1 - Majeur / Architecture & Domaine Métier]

1. **Taxonomie officielle des acteurs :** Implémenter exactement les 11 `MemberType` et les 5 `MemberStatus` définis dans `docs/01_ACTORS_AND_STATES.md` et repris en section 4.
2. **Topologie des briques :** Respecter l'architecture globale (`Membership`, `Wallet`, `Token`, `Staking`, `Service`, `Resilience`, `Trésorerie`, + `Governance` en interface) décrite dans `docs/02_ARCHITECTURE_ALIZE.md`.
3. **Adhésion atomique adossée à un paiement fiat réel :** L'inscription via `registerMember` dans `MembershipRegistry` s'exécute en **une seule transaction atomique**, après paiement effectif de la cotisation en euros (CB, PayPal, Google Pay…) attesté on-chain par une signature EIP-712 de la Fondation : vérification des conditions, de l'implantation géographique et du `locationHash`, validation du parrain éventuel (**tout `MemberType`**, actif, sous plafond de parrainage — **sans approbation préalable**), conversion €→ALZE au **prix de marché via oracle externe**, versement de l'équivalent ALZE par la Trésorerie au Registry, instanciation d'`AlizeWallet` via `WalletFactory`, mint de la `MembershipCard` (SBT), ventilation de la cotisation en BPS (`foundationShareBps + memberShareBps + collectivelyBoostShareBps == 10_000`) — dont le `collectivelyBoost` facultatif staké en délégation pour un `EXHIBITION_VENUE`, `ARTIST_RUN_SPACE` ou `CONTEMPORARY_ART_NETWORK` choisi par l'adhérent —, verrouillage de probation de la part adhérent, versement des **primes de parrainage** (budget dédié) au parrain et au filleul, et notification à `ResilienceIndex`.
4. **Nature Soulbound des jetons d'identité :** `MembershipCard` et `ImpactCertificate` sont des NFT ERC-721 strictement non-transférables (SBT). Tout transfert doit échouer avec l'erreur `SoulboundTokenNonTransferable()`.
5. **Garde-fous anti-Sybil :** L'inscription exigeant un **paiement fiat réel attesté**, le coût d'entrée constitue la première barrière anti-Sybil. Les protections suivantes sont en outre **obligatoires** :
   - Le parrainage est ouvert à tout membre actif, **sans approbation**, mais chaque parrain dispose d'un **plafond de parrainages par période glissante** (`sponsorshipCapPerPeriod`, configurable) — seul garde-fou spécifique du parrainage.
   - La part adhérent (`memberShare`) est **verrouillée en probation** dans l'`AlizeWallet` pendant `probationPeriod` (configurable, ex. 30 jours). La **prime de parrainage** du filleul est en revanche **libre immédiatement**.
   - Un membre n'est comptabilisé dans les métriques de diversité de l'IRC qu'**après sa première activité réelle validée** (scan QR), jamais à la simple inscription.
6. **Gouvernance intérimaire :** Toute fonction d'administration est protégée par `AccessControl` et détenue par le multisig en phase 1 ; les rôles doivent être transférables au Timelock en phase 2 sans redéploiement.
7. **Parrainage, collectivelyBoost, soutien libre et coupons — quatre mécanismes distincts :** (a) Le **parrainage d'adhésion** : un membre actif — de **tout `MemberType`**, sans approbation — cautionne l'inscription d'un nouveau membre ; si la cotisation est réellement payée (toujours le cas avec l'on-ramp fiat), le parrain **et** le filleul reçoivent chacun une **prime fixe configurable** (`parrainageBonusAmount`) financée par un **budget dédié** ; le lien `sponsorOf` est écrit une seule fois et est immuable. (b) Le **collectivelyBoost** : part facultative de la cotisation (`collectivelyBoostShareBps`), stakée en délégation dès l'inscription au profit d'un `EXHIBITION_VENUE`, `ARTIST_RUN_SPACE` ou `CONTEMPORARY_ART_NETWORK` choisi par l'adhérent, qui en est le patron comptable. (c) Le **soutien libre** : un membre stake des ALZE pour le compte d'un membre soutenable, avec quote-part de donation optionnelle. (d) Le **coupon de soutien** : achat ponctuel en euros, converti en ALZE, ventilé entre la cible, le staking délégué et la Trésorerie, puis enregistré séparément dans l'IRC et l'ICE. Les listes de types soutenables en soutien libre et en coupon sont configurables ; le collectivelyBoost reste strictement limité aux trois structures précédentes.
8. **Prime de générosité et séparation IRC/ICE :** Les quotes-parts de donation alimentent un **bonus de générosité convexe** sur le multiplicateur IRC du souteneur (cf. 5.6), calculé sur les dons **nets** (neutralisation des délégations réciproques) et plafonné par soutenu. L'ICE mesure séparément la contribution à l'écosystème ; il ne se convertit pas automatiquement en pouvoir de gouvernance et toute utilisation en phase 2 exige une décision explicite de la DAO.
9. **Implantation géographique native et multi-pays :** La géographie est une dimension transversale commune aux adhésions, activités, réalisations, soutiens et indices, sans nouveau contrat dédié ni nouveau pilier IRC/ICE. Elle utilise uniquement un pays ISO 3166-1 alpha-2 et, si requis, une subdivision ISO 3166-2 ; `fr_FR` reste une locale applicative et ne constitue pas un code pays on-chain. Tout changement d'implantation est atomique et non rétroactif. Les corrections de coupons utilisent obligatoirement les attributions géographiques initiales. Toutes les agrégations et tous les instantanés restent **O(1)**, sans boucle sur les pays, subdivisions ou membres. La géographie ne doit jamais bloquer les retraits de fonds, `unstake`, `claimRewards` ou la récupération du principal.

### [P2 - Secondaire / Optimisations Gas & EVM]

1. **Packing du Storage EVM :** Agencer les variables des structures (`struct`) et du storage persistant en blocs de 32 bytes (slots EVM) consécutifs (`uint8`, `bool`, `uint64`, `address`).
2. **Déploiement économique via EIP-1167 :** Utiliser `Clones.sol` d'OpenZeppelin pour déployer des proxies minimaux légers de portefeuilles `AlizeWallet`.
3. **Zéro boucle non-bornée :** Rendre les calculs d'agrégation, de résilience et de récompenses de staking `O(1)` grâce à des compteurs cumulés par `MemberType` et au pattern `rewardPerToken` accumulateur.

---

## 4. TAXONOMIE EXACTE ET STRUCTURES DE DONNÉES (`contracts/types/AlizeTypes.sol`)

### Énumération `MemberType` (11 types + `NONE`)
```solidity
enum MemberType {
    NONE,                     // 0: Adresse non enregistrée
    ARTIST,                   // 1: Artiste (créateur et porteur de projets)
    CULTURAL_MEDIATOR,        // 2: Médiateur culturel
    CURATOR,                  // 3: Commissaire d'exposition
    INSTITUTIONAL_OPERATOR,   // 4: Opérateur institutionnel (musées, centres d'art)
    JOURNALIST,               // 5: Journaliste / Critique d'art
    MEMBER,                   // 6: Membre standard de la communauté
    EXHIBITION_VENUE,         // 7: Lieu de diffusion (galerie, musée partenaire) — éligible au collectivelyBoost
    PRIVATE_OPERATOR,         // 8: Opérateur privé du secteur culturel
    RESEARCHER,               // 9: Chercheur / Universitaire / Historien
    ARTIST_RUN_SPACE,         // 10: Espace ou lieu de diffusion porté par des artistes — éligible au collectivelyBoost
    CONTEMPORARY_ART_NETWORK  // 11: Réseau structuré d'acteurs de l'art contemporain — éligible au collectivelyBoost
}
```

> **Compatibilité des données :** les deux nouvelles valeurs sont strictement ajoutées en fin d'énumération. Aucune valeur existante n'est supprimée, renommée ou réordonnée.

### Énumération `MemberStatus` (5 valeurs — statuts honorifiques uniquement)
```solidity
enum MemberStatus {
    NONE,                   // 0: Aucun statut (statut initial de tout nouvel adhérent)
    BENEFACTOR,             // 1: Bienfaiteur (contributeur financier majeur)
    PATRON,                 // 2: Mécène (soutien de projets culturels)
    GUEST,                  // 3: Invité (accès temporaire)
    FOUNDER                 // 4: Fondateur historique (statut honorifique, attribué en phase de lancement)
}
```

> **Règle d'architecture :** `MemberStatus` est exclusivement **honorifique** et ne confère **aucun droit on-chain**. Les droits opérationnels (administration, modération, émission) relèvent uniquement d'`AccessControl`. Tout nouveau membre est enregistré avec `MemberStatus.NONE` ; les statuts sont attribués a posteriori par le `MODERATOR_ROLE` (multisig phase 1, DAO phase 2).

### Types soutenables, cibles de boost et cibles de coupons

Trois listes distinctes évitent toute confusion entre les mécanismes :

```solidity
mapping(MemberType => bool) sponsorableTypes;   // Soutien libre
mapping(MemberType => bool) boostableTypes;     // CollectivelyBoost d'adhésion
mapping(MemberType => bool) couponTargetTypes;  // Coupons de soutien
```

- **Soutien libre — valeurs initiales :** `ARTIST`, `EXHIBITION_VENUE`, `ARTIST_RUN_SPACE`, `CONTEMPORARY_ART_NETWORK`, `CULTURAL_MEDIATOR`, `CURATOR`, `JOURNALIST`, `RESEARCHER`.
- **CollectivelyBoost — valeurs initiales strictes :** `EXHIBITION_VENUE`, `ARTIST_RUN_SPACE`, `CONTEMPORARY_ART_NETWORK`. `ARTIST` est exclu du boost d'adhésion sans être supprimé de la taxonomie.
- **Coupons de soutien — valeurs initiales :** `ARTIST`, `EXHIBITION_VENUE`, `ARTIST_RUN_SPACE`, `CONTEMPORARY_ART_NETWORK`, `CULTURAL_MEDIATOR`, `CURATOR`, `JOURNALIST`, `RESEARCHER`. `MEMBER`, `INSTITUTIONAL_OPERATOR` et `PRIVATE_OPERATOR` sont exclus des cibles de coupons.
- Les trois listes sont modifiables par le multisig en phase 1, puis par la DAO en phase 2, via des fonctions distinctes et des événements dédiés.
- Vues : `isSponsorable(address)`, `isBoostable(address)`, `isCouponTarget(address)`. Un refus pour l'une des listes ne doit jamais être interprété comme un refus pour les deux autres.

### Implantation géographique `GeoLocation`

La structure commune est utilisée dans les ABI, signatures et vues ; elle ne représente ni une coordonnée GPS ni une adresse précise :

```solidity
struct GeoLocation {
    bytes2 countryCode;       // ISO 3166-1 alpha-2 : FR, BE, DE, ES, IT...
    bytes3 subdivisionCode;   // Partie locale ISO 3166-2, sans préfixe pays ; bytes3(0) si niveau pays autorisé
}
```

- `fr_FR` est la **locale applicative par défaut**, tandis que le code pays on-chain est `FR`. L'application présélectionne `FR`, mais aucun pays ne doit être silencieusement substitué à une localisation absente.
- Pour `FR`, `subdivisionCode` est obligatoirement le département (`75`, `2A`, `2B`, `974`, etc.). Ailleurs, il désigne la subdivision ISO 3166-2 retenue : région, province, Land ou équivalent.
- Chaque pays activé possède un indicateur `requiresSubdivision`. Une subdivision vide n'est acceptée que si ce pays autorise explicitement une localisation de niveau national.
- Les codes sont des majuscules ASCII normalisées. Les clés canoniques sont `geoKey = keccak256(abi.encode(countryCode, subdivisionCode))` et `countryKey = keccak256(abi.encode(countryCode))`.
- Le référentiel est porté par `MembershipRegistry`, sans création d'un `GeographicRegistry`. Il est configurable par gouvernance et extensible à de nouveaux pays sans redéploiement.

### Structure `MemberProfile` (Storage Packing optimal)

Les champs géographiques sont stockés **à plat**, sans struct imbriquée, afin de profiter de l'espace disponible dans le slot 0 :

```solidity
struct MemberProfile {
    MemberType memberType;       // 1 byte  | Slot 0 (31 bytes restants)
    MemberStatus status;         // 1 byte  | Slot 0
    bool isActive;               // 1 byte  | Slot 0
    uint64 registeredAt;         // 8 bytes | Slot 0
    uint64 lastRenewedAt;        // 8 bytes | Slot 0
    bytes2 countryCode;          // 2 bytes | Slot 0
    bytes3 subdivisionCode;      // 3 bytes | Slot 0 (total Slot 0 = 24 bytes <= 32 bytes)
    address wallet;              // 20 bytes | Slot 1
    uint256 cardId;              // 32 bytes | Slot 2
}
```

L'implantation est obligatoire pour les onze `MemberType`. Elle est publique on-chain par construction, même si l'annuaire applicatif ne l'affiche pas ; seules sa granularité administrative et l'absence de GPS limitent l'exposition.

### Configuration des Cotisations `FeeConfig`
```solidity
struct FeeConfig {
    uint256 registrationFeeEur;      // Cotisation en euros (off-chain) — référence de conversion oracle
    uint16 foundationShareBps;       // Part Fondation (retour Trésorerie) — BPS
    uint16 memberShareBps;           // Part reversée sur l'AlizeWallet de l'adhérent (verrouillée en probation)
    uint16 collectivelyBoostShareBps;// Part stakée en délégation pour un EXHIBITION_VENUE / ARTIST_RUN_SPACE / CONTEMPORARY_ART_NETWORK choisi (sinon Trésorerie)
}
```
Invariant : `foundationShareBps + memberShareBps + collectivelyBoostShareBps == 10_000`, sinon revert `InvalidFeeDistribution()`.

### Validation des adhésions et niveaux de vérification

La validation ne juge ni la qualité artistique ni la valeur des projets. Elle vérifie l'existence, la réalité de l'activité, la cohérence avec le `MemberType` choisi et l'éligibilité aux mécanismes de soutien.

```text
DECLARED → IDENTITY_VERIFIED → ACTIVITY_VERIFIED → SUPPORT_ELIGIBLE
```

- Les justificatifs sont conservés **off-chain** ; seuls le statut, la date, le niveau et une référence de vérification peuvent être portés on-chain.
- Les pièces d'identité, coordonnées personnelles, documents juridiques et adresses privées ne sont jamais publiés dans l'annuaire.
- `MEMBER` correspond à un adhérent simple : vérification d'identité et d'unicité suffisante, annuaire non public par défaut, pas de cible de coupon, ICE uniquement.
- Les critères détaillés par type sont définis dans `docs/01_ACTORS_AND_STATES.md` : portfolio pour `ARTIST`, programmation pour `EXHIBITION_VENUE`, gouvernance artistique pour `ARTIST_RUN_SPACE`, pluralité des membres pour `CONTEMPORARY_ART_NETWORK`, publications pour `JOURNALIST`, production ou projet documenté pour `RESEARCHER`, actions de médiation pour `CULTURAL_MEDIATOR`, projets curatoriaux pour `CURATOR`, mandat public pour `INSTITUTIONAL_OPERATOR`, existence légale et transparence commerciale pour `PRIVATE_OPERATOR`.
- Le renouvellement est exigé en cas d'expiration documentaire, changement de type, de représentant légal, de wallet de réception, de règles d'éligibilité ou de signalement crédible.

---

## 5. MODÈLE ÉCONOMIQUE : SUPPLY BORNÉE, TRÉSORERIE ET RÉSERVES

### 5.1 Supply et distribution initiale

- Supply totale : **50 000 000 ALZE** (50 000 000 × 10¹⁸ wei), mintés une unique fois dans le constructeur d'`Alize.sol` vers un `initialHolder` (le multisig).
- Aucune capacité de mint ultérieure. Aucun `MINTER_ROLE`.
- Le script de déploiement transfère la supply au contrat `AlizeTreasury`, qui alimente ensuite les budgets et réserves.

### 5.2 Budgets annuels et réserves

La Trésorerie gère des budgets périodiques votés (multisig phase 1, DAO phase 2). Exemple année 1 :

| Enveloppe | Montant indicatif | Bénéficiaire | Usage |
|---|---|---|---|
| Budget adhésions | 1 000 000 ALZE | `MembershipRegistry` (via `REGISTRY_ROLE`) | Conversion des cotisations fiat → ALZE (`fundRegistration`) |
| Budget parrainage | à définir (ex. 200 000 ALZE) | `MembershipRegistry` (via `REGISTRY_ROLE`) | Primes fixes parrain + filleul (`payParrainagePrime`) |
| Budget coupons | à définir | `SupportCoupon` (via `COUPON_ROLE`) | Conversion des achats de coupons fiat → ALZE (`fundCoupon`) |
| Réserve staking | à définir (ex. 500 000 ALZE) | `AlizeStaking` | Financement du taux de récompense |
| Réserve services QR | à définir (ex. 250 000 ALZE) | `ActionValidator` | Récompenses membre / lieu / Fondation |

Toute distribution depuis une réserve insuffisante doit revert (`InsufficientRewardReserve`, `BudgetExceeded`) — **jamais de mint de substitution**.

### 5.3 Mécanique de la cotisation (on-ramp fiat, conversion oracle → ALZE)

Il n'existe qu'**un seul parcours d'inscription**, adossé à un paiement réel :

1. **Paiement fiat off-chain :** l'adhérent paie sa cotisation en euros (CB, PayPal, Google Pay…) auprès de la Fondation.
2. **Attestation de paiement :** l'adhérent déclare son pays et, si requis, sa subdivision ; la Fondation signe une attestation EIP-712 (`PaymentAttestation` : adhérent, montant fiat, référence de paiement, `locationHash`, deadline, nonce), transmise à `registerMember` avec la `GeoLocation` — l'inscription reste atomique en une transaction et le hash doit correspondre à la localisation déclarée.
3. **Conversion oracle :** le montant en ALZE est calculé au **prix de marché** via un oracle externe (`IPriceOracle`) ; un prix obsolète (au-delà de `maxOracleStaleness`, configurable) fait revert (`StaleOraclePrice`). La Trésorerie verse l'équivalent ALZE au `MembershipRegistry` (`fundRegistration`, débité du budget adhésions).
4. **Ventilation par le Registry :** part Fondation → Trésorerie ; part adhérent (`memberShare`) → `AlizeWallet` du nouvel inscrit, immédiatement verrouillée en probation ; part `collectivelyBoost` → staking délégué (`AlizeStaking.collectivelyBoost`) au profit de l'`EXHIBITION_VENUE`, `ARTIST_RUN_SPACE` ou `CONTEMPORARY_ART_NETWORK` désigné par l'adhérent, ou retour Trésorerie si aucun.
5. **Primes de parrainage :** si un parrain est déclaré, la Trésorerie verse à **chacun** des deux (parrain et filleul) la prime fixe configurable `parrainageBonusAmount`, débitée du **budget parrainage dédié** ; la prime du filleul est **libre immédiatement** (aucune probation sur la prime).
6. Effet net économique par inscription : la Trésorerie décaisse `memberShare + collectivelyBoost (si désigné) + 2 × parrainageBonusAmount (si parrain)` ; `foundationShare` y retourne. La contrepartie fiat est encaissée off-chain par la Fondation.

### 5.4 Contributions des financeurs et certificats d'impact

- Les financeurs (entreprises, fondations, collectivités) injectent des ALZE dans la Trésorerie via `contribute(uint256 amount)`. Chaque contribution est enregistrée on-chain : financeur, montant, timestamp, total cumulé.
- La Fondation peut également convertir des apports fiat en ALZE et déposer pour le compte d'un financeur via `contributeFor(address funder, uint256 amount)` (`MODERATOR_ROLE`), le financeur restant crédité on-chain.
- En fin de période, un **instantané IRC / ICE** (`snapshot()`) fige les compteurs d'activité (visites/scans validés, catalogues, ateliers de médiation, etc.) et de contribution, ainsi que leurs agrégats par pays et par subdivision. La clôture ne parcourt aucun territoire : les accumulateurs de la période sont déjà maintenus en O(1).
- Un `ImpactCertificate` (SBT) est alors émis au financeur, liant son montant contribué à l'identifiant d'instantané : la preuve on-chain porte sur les flux de fonds et les métriques d'activité ; le lien de causalité (« ce financement a permis ces actions ») est une attestation déclarative de la Fondation, vérifiable et opposable publiquement. Le `snapshotId` permet également de consulter séparément les répartitions géographiques IRC et ICE et la version de formule associée.

### 5.5 Mécénat (soutien) en staking délégué

- Un membre peut **soutenir** un adhérent de type soutenable (`ARTIST`, `EXHIBITION_VENUE`, `ARTIST_RUN_SPACE`, `CONTEMPORARY_ART_NETWORK`, `CULTURAL_MEDIATOR`, `CURATOR`, `JOURNALIST`, `RESEARCHER` par défaut — liste configurable) en stakant des ALZE **pour son compte** via `AlizeStaking.soutenir(beneficiary, amount, donationShareBps)`. Exemple : un `MEMBER` soutient un `ARTIST`.
- **Propriété et quote-part de donation :** au moment d'enregistrer son soutien, le souteneur détermine le **pourcentage qui deviendra la propriété du soutenu à la fin de la période de staking** (`donationShareBps`, de 0 à 10 000). Pendant la période, les ALZE soutenus restent la propriété du souteneur et ne peuvent pas être unstakés par le soutenu (comptabilité séparée `delegations[patron][beneficiary]`). À l'échéance de `soutienLockPeriod` : la quote-part de donation est **convertie en stake propre du soutenu** (fonds personnels, inconditionnellement retirables — invariant P0) ; la quote-part restante devient récupérable par le souteneur via `reclaimSoutien(beneficiary, amount)`. Un `donationShareBps` de 10 000 équivaut à un don différé intégral ; 0 à un prêt de staking pur.
- **Récompenses :** pendant la période de staking, les récompenses de la quote-part **fléchée pour devenir la propriété du soutenu** sont créditées **au soutenu, avec son multiplicateur IRC** ; les récompenses de la quote-part **restant la propriété du souteneur** sont créditées **au souteneur, avec son propre multiplicateur IRC**. Après conversion, la quote-part de donation suit le régime normal du stake propre du soutenu.
- **Comptage DAO :** chaque souteneur distinct compte dans `soutienCountOf(beneficiary)`, utilisé par la règle d'arbitrage 3.3 (compensation temporaire du seuil de vote). Un montant minimum par soutien (`minSoutienAmount`, configurable) empêche le saupoudrage Sybil ; l'auto-soutien est interdit.
- **Objectif stratégique :** permettre au maximum d'`EXHIBITION_VENUE`, `ARTIST_RUN_SPACE`, `CONTEMPORARY_ART_NETWORK` et d'`INSTITUTIONAL_OPERATOR` d'atteindre le seuil de staking exigé pour la DAO de phase 2, tout en laissant le soutien libre et les coupons consolider les autres acteurs culturels éligibles.
- **CollectivelyBoost (soutien intégré à l'adhésion) :** au moment de son inscription, le nouvel adhérent peut désigner un `EXHIBITION_VENUE`, un `ARTIST_RUN_SPACE` ou un `CONTEMPORARY_ART_NETWORK` vers lequel la part `collectivelyBoostShareBps` de sa cotisation est **stakée en délégation** via `AlizeStaking.collectivelyBoost(patron, beneficiary, amount, donationShareBps)` (appelé par `MembershipRegistry`, `REGISTRY_ROLE`). Le **nouvel adhérent est le patron comptable** de la délégation : il perçoit les récompenses de la quote-part conservée, alimente sa prime de générosité et compte dans `soutienCountOf(beneficiary)`. La **`donationShareBps` est choisie par l'adhérent** à l'inscription. Ce boost n'est pas soumis à `minSoutienAmount` (part de cotisation) ; les règles de quote-part de donation, de conversion à l'échéance et de répartition des récompenses sont identiques au soutien libre. L'ancien mécanisme `soutienAdhesion` (soutien à montant fixe par le parrain d'origine) est **supprimé** au profit du collectivelyBoost.

### 5.6 Incitation à la générosité (prime convexe IRC)

- **Constat :** sans contrepartie, le souteneur rationnel choisit `donationShareBps = 0`. La prime de générosité rend le don économiquement attractif.
- **Mécanisme :** les quotes-parts de donation alimentent le pilier Soutien communautaire de l'IRC du souteneur sous forme d'un **bonus convexe** sur son multiplicateur : `bonusGenerosite(patron) = generosityFactorK × (dons nets / total engagé)²`, plafonné (`generosityBonusCapBps`, ex. +50 %). Le bonus s'appliquant à **toutes** les positions du souteneur (stake propre + quotes-parts conservées de ses délégations), un don élevé augmente le rendement de l'ensemble de son capital restant — la convexité crée un optimum à forte quote-part de donation.
- **Anti-circularité :** le bonus est calculé sur les dons **nets** (dons donnés − dons reçus, planché à zéro), avec neutralisation des délégations réciproques (A soutient B et B soutient A), et plafonné par bénéficiaire unique (`maxBeneficiaryShareBps`) pour imposer la diversité des soutenus.
- **Paramètres configurables** (`DEFAULT_ADMIN_ROLE` phase 1, DAO phase 2) : `generosityFactorK`, `generosityBonusCapBps`, `maxBeneficiaryShareBps`.
- **Phase 2 :** l'IRC pondérant le poids de vote, la générosité se convertit en **influence de gouvernance** — complément non financier visant les quotes-parts très élevées (mécènes institutionnels).
- Aucun mint : la prime est un multiplicateur sur les récompenses issues de la réserve staking existante.


### 5.7 Coupons de soutien culturel (`SupportCoupon`)

#### Objet

Le coupon de soutien transforme un achat ponctuel en euros en contribution traçable à l'écosystème. Il n'est pas présenté comme un don fiscalement déductible, comme un produit financier ou comme une promesse de rendement.

La première version implémente uniquement un **coupon ciblé** :

- cible choisie avant paiement ;
- une seule cible par coupon ;
- coupon non cessible et non remboursable après allocation définitive ;
- aucune réserve de valeur générique ;
- aucun droit de vote automatique ;
- acheteur limité en phase 1 à un membre actif disposant d'un `AlizeWallet`.

#### Types de cibles

```solidity
enum CouponTargetKind { MEMBER_TARGET, PROJECT_TARGET }
enum CouponProjectType { EXHIBITION_PROJECT, CONFERENCE_PROJECT }

struct CouponTarget {
    CouponTargetKind kind;
    address member;       // Renseigné si kind == MEMBER_TARGET
    bytes32 projectId;    // Renseigné si kind == PROJECT_TARGET
}
```

Les cibles membres initiales sont : `ARTIST`, `EXHIBITION_VENUE`, `ARTIST_RUN_SPACE`, `CONTEMPORARY_ART_NETWORK`, `CURATOR`, `CULTURAL_MEDIATOR`, `JOURNALIST`, `RESEARCHER`. `MEMBER`, `INSTITUTIONAL_OPERATOR` et `PRIVATE_OPERATOR` ne peuvent pas être ciblés.

Un projet doit être enregistré dans `SupportCoupon` avec un porteur éligible, un compte de destination, un type (`EXHIBITION_PROJECT` ou `CONFERENCE_PROJECT`), une période de collecte et un statut `OPEN_FOR_SUPPORT`. Un projet contrôlé par un `MEMBER`, `INSTITUTIONAL_OPERATOR` ou `PRIVATE_OPERATOR` n'est pas éligible.

#### Flux économique

1. L'acheteur choisit la cible et paie en euros via le prestataire fiat de la Fondation.
2. La Fondation émet une attestation EIP-712 unique (`CouponPaymentAttestation`) liée à l'acheteur, au montant, à la référence de paiement et au hash de la cible.
3. `SupportCoupon` vérifie la signature, la deadline, le nonce, le montant, l'éligibilité de la cible, l'absence d'autosoutien et les plafonds anti-abus.
4. Le prix ALZE/EUR est lu depuis le même oracle externe que l'adhésion, avec contrôle de fraîcheur et de déviation maximale.
5. La Trésorerie verse l'équivalent ALZE au contrat via `fundCoupon`, débité du `COUPON_BUDGET` ; aucun mint n'est possible.
6. Le contrat ventile le montant en trois parts dont la somme est strictement égale à 10 000 BPS.

#### Ventilation initiale

```solidity
struct CouponFeeConfig {
    uint16 targetShareBps;       // 7 500 : part directe de la cible ou escrow projet
    uint16 couponBoostShareBps;  // 1 500 : staking délégué au profit de la cible
    uint16 foundationShareBps;   // 1 000 : Trésorerie / communs
}
```

- Les trois valeurs sont configurables par gouvernance, avec invariant `targetShareBps + couponBoostShareBps + foundationShareBps == 10_000`.
- La part directe d'une cible membre est transférée à son `AlizeWallet`.
- La part directe d'un projet est conservée en escrow jusqu'à validation de son déblocage par le `MODERATOR_ROLE` ou selon des jalons approuvés.
- La `couponBoostShare` est convertie en staking délégué au profit de la cible via `AlizeStaking.couponBoost`, fonction distincte du `collectivelyBoost` d'adhésion. L'acheteur est le patron comptable ; les règles de quote-part de donation, de verrouillage et de récompenses suivent le mécanisme de staking existant.
- Aucune part liquide n'est versée à l'acheteur. Le coupon ne doit pas devenir un canal détourné d'acquisition d'ALZE.

#### IRC et ICE

- La cible reçoit un événement `recordCouponSupport`, alimentant l'IRC via la diversité des soutiens, la continuité et la réalisation des projets.
- L'acheteur reçoit un événement `recordContribution`, alimentant l'ICE via sa contribution financière plafonnée et non dominante.
- Les montants sont journalisés séparément des scores ; la formule de score est versionnée.
- Un coupon annulé ou remboursé retire son effet IRC et ICE.
- L'IRC et l'ICE ne sont jamais proportionnels au seul montant : plafonds par couple acheteur/cible, prise en compte de la diversité des soutiens et neutralisation des boucles réciproques sont obligatoires.

#### Implantation géographique

- Tout projet possède une localisation obligatoire, correspondant à son lieu principal de réalisation. Elle est figée lors de son ouverture au soutien.
- Pour une cible membre, la localisation IRC est copiée depuis l'implantation de la cible au moment de l'allocation ; pour un projet, elle provient du projet.
- La localisation ICE est copiée depuis l'implantation de l'acheteur au moment de l'allocation. Acheteur et cible peuvent donc appartenir à des pays ou subdivisions différents.
- Les deux attributions sont conservées on-chain dans `CouponGeoAttribution` et utilisées telles quelles lors d'une annulation ou d'un remboursement, même après déménagement de l'acheteur ou de la cible et même si leur territoire a été désactivé entre-temps.
- `CouponAllocated` expose `ircGeoKey` et `iceGeoKey`. Aucun recalcul depuis les profils actuels n'est autorisé pour corriger les effets d'un coupon historique.

#### Cycle de vie

```text
PAYMENT_PENDING → PAID → CONVERSION_PENDING → ALLOCATED → ACTIVE → COMPLETED
                                      ↘ REFUNDED / CANCELED selon la politique validée
```

Aucune écriture on-chain n'a lieu avant confirmation du paiement. Une référence de paiement ne peut être traitée qu'une seule fois. En cas d'oracle indisponible, d'enveloppe insuffisante ou de cible devenue inéligible, la transaction doit échouer sans allocation partielle.

#### Garde-fous obligatoires

- autosoutien interdit ;
- le porteur d'un projet ne peut pas acheter un coupon pour son propre projet ;
- montant minimum et maximum configurables ;
- plafonds par acheteur, par cible et par période glissante ;
- pause d'urgence limitée aux nouveaux achats, sans bloquer les retraits de fonds déjà acquis ;
- pas de donnée personnelle ni de référence de paiement lisible en clair on-chain ;
- fonction d'achat `nonReentrant`, CEI strict et événements exhaustifs.

---

## 6. ARCHITECTURE DES CONTRATS ET INTERFACES À DÉVELOPPER

### Arborescence des fichiers cibles
```text
contracts/
├── types/
│   └── AlizeTypes.sol
├── interfaces/
│   ├── IAlizeToken.sol
│   ├── IWalletFactory.sol
│   ├── IAlizeWallet.sol
│   ├── IMembershipRegistry.sol
│   ├── IMembershipCard.sol
│   ├── IAlizeStaking.sol
│   ├── IResilience.sol
│   ├── IImpactCertificate.sol
│   ├── IAlizeTreasury.sol
│   ├── IService.sol
│   ├── IPriceOracle.sol
│   ├── ISupportCoupon.sol
│   └── IGovernance.sol            // Phase 2 : interface seulement
├── token/
│   └── Alize.sol
├── wallet/
│   ├── AlizeWallet.sol
│   └── WalletFactory.sol
├── membership/
│   ├── MembershipCard.sol
│   └── MembershipRegistry.sol
├── staking/
│   └── AlizeStaking.sol
├── resilience/
│   ├── ResilienceIndex.sol
│   └── ImpactCertificate.sol
├── treasury/
│   └── AlizeTreasury.sol
├── coupon/
│   └── SupportCoupon.sol
└── service/
    └── ActionValidator.sol
```

### Rôles `AccessControl` (transverses)

| Rôle | Détenteur phase 1 | Pouvoirs |
|---|---|---|
| `DEFAULT_ADMIN_ROLE` | Multisig | Gestion des rôles (transférable au Timelock phase 2) |
| `MODERATOR_ROLE` | Multisig | Suspension de membres, attribution des statuts honorifiques, burn de cartes, émission des certificats d'impact, `contributeFor` |
| `ISSUER_ROLE` | `MembershipRegistry` | Émission des `MembershipCard` |
| `RECORDER_ROLE` | `MembershipRegistry`, `AlizeStaking`, `ActionValidator`, `SupportCoupon` | Écriture dans `ResilienceIndex` |
| `REGISTRY_ROLE` | `MembershipRegistry` | `fundRegistration` sur la Trésorerie, `createWallet` sur la Factory, `lockFunds` sur les wallets |
| `COUPON_ROLE` | `SupportCoupon` | `fundCoupon` sur la Trésorerie et `couponBoost` sur `AlizeStaking` |

---

## 7. SPÉCIFICATIONS DÉTAILLÉES PAR CONTRAT

### 7.1 `contracts/token/Alize.sol`
- ERC-20 complet héritant d'`ERC20`, `ERC20Burnable`, `ERC20Permit`, `ERC20Votes`, et `AccessControl`.
- Nom : `Alize`, Symbole : `ALZE`.
- Constructeur : `constructor(address admin, address initialHolder)` — attribue `DEFAULT_ADMIN_ROLE` à `admin` (multisig) et minte **la totalité des 50 000 000 ALZE** vers `initialHolder`.
- **Aucune fonction de mint post-déploiement. Aucun `MINTER_ROLE`.**
- Fonctions `clock()` et `CLOCK_MODE()` configurées en mode horodatage (`mode=timestamp`), pour compatibilité avec le futur Governor en mode timestamp (phase 2).
- `ERC20Permit` est conservé pour faciliter les interactions sans allowance préalable (staking, contributions) ; il n'est **plus requis par `registerMember`**, la cotisation étant convertie fiat → ALZE par la Trésorerie (cf. 5.3).

### 7.2 `contracts/wallet/AlizeWallet.sol` — coffre-fort pur
- Implémentation destinée au clonage EIP-1167 (`Clones.sol`), héritant d'`Initializable`.
- **Constructeur verrouillé via `_disableInitializers()`** (et non via un booléen maison) pour empêcher l'usurpation de l'implémentation maîtresse.
- Initialisation unique via `initialize(address owner, address factory, address alzeToken)`.
- Fonctions financières (périmètre volontairement minimal) :
  - `send(address to, uint256 amount)` : retrait direct par l'owner, **inconditionnel** (même si `isActive == false`), limité au solde **non verrouillé**.
  - `deposit(uint256 amount)` : réception de fonds via `transferFrom(msg.sender, wallet, amount)`.
  - `payService(address recipient, uint256 amount)` : règlement de prestation par l'owner, limité au solde non verrouillé.
  - `approveSpender(address token, address spender, uint256 amount)` : **seul canal d'interaction du wallet avec un contrat tiers**. Réservé à l'owner ; `spender` doit être présent dans la whitelist maintenue par `WalletFactory` (ex. `AlizeStaking`). Permet le staking depuis le wallet sans fonction `execute` générique.
- **Aucune fonction `executeStaking`** : le staking est intégralement géré par `AlizeStaking.sol` (voir 7.5).
- Verrouillage de probation :
  - `lockFunds(uint256 amount, uint64 unlockTimestamp)` : réservé au `REGISTRY_ROLE` (appelé par `MembershipRegistry` lors de l'inscription pour la `memberShare`).
  - `unlockedBalance()` : solde librement retirable ; `lockedBalance()` : solde en probation.
  - `send` et `payService` revertent avec `FundsLocked(...)` si le montant excède le solde non verrouillé.
- Vue `owner()` publique (utilisée par `AlizeStaking` pour vérifier la propriété lors de `stakeFrom`).

### 7.3 `contracts/wallet/WalletFactory.sol`
- Déploiement et suivi déterministe des portefeuilles clones.
- Registre `mapping(address owner => address wallet)`.
- Whitelist des spenders autorisés : `mapping(address spender => bool)` + `setSpenderWhitelisted(address spender, bool allowed)` réservé à `DEFAULT_ADMIN_ROLE` ; vue `isSpenderWhitelisted(address)` consultée par les clones `AlizeWallet` (la whitelist est ainsi gérée en un point unique, sans mise à jour de chaque clone).
- Fonction atomique :
  ```solidity
  function createWallet(address owner) external returns (address wallet);
  ```
  Clone + `initialize(owner, factory, alzeToken)` dans la **même transaction**.
- Rôle d'appel restreint : `REGISTRY_ROLE` (détenu par `MembershipRegistry`) ou `DEFAULT_ADMIN_ROLE`.

### 7.4 `contracts/membership/MembershipCard.sol`
- ERC-721 Soulbound Token (SBT).
- Surcharge de `_update(address to, uint256 tokenId, address auth)` :
  - Autorise le mint (`from == address(0)`).
  - Autorise le burn par le `MODERATOR_ROLE` (phase 1) puis la gouvernance (phase 2) (`to == address(0)`).
  - Revert systématiquement sur tout transfert entre utilisateurs avec `SoulboundTokenNonTransferable()`.
- Fonction d'émission réservée au `ISSUER_ROLE` : `mintCard(address to, MemberType mType, MemberStatus mStatus, string calldata uri) returns (uint256)`.
- `setRegistry(address registry)` : réservé à `DEFAULT_ADMIN_ROLE`, appelé au déploiement pour résoudre la dépendance circulaire Card ↔ Registry.
- `isValid(uint256 cardId)` : vrai si la carte existe, n'est pas brûlée, et si son détenteur est `isActive == true` dans `MembershipRegistry`. Utilisée par `ActionValidator` lors des scans QR.

### 7.5 `contracts/staking/AlizeStaking.sol` — logique de staking isolée
- Staking d'ALZE avec récompenses en ALZE, comptabilité **O(1)** selon le pattern accumulateur `rewardPerToken` (aucune boucle sur les stakers).
- Les récompenses sont financées exclusivement par la **réserve staking** (ALZE transférés au contrat par la Trésorerie via `fundRewardReserve`). Taux de récompense (`rewardRate` par seconde) et période de distribution configurés par `DEFAULT_ADMIN_ROLE` ; toute configuration excédant la réserve disponible revert avec `InsufficientRewardReserve`.
- Dépôts :
  - `stake(uint256 amount)` : `transferFrom(msg.sender, staking, amount)` — position créditée à `msg.sender`.
  - `stakeFrom(address payer, uint256 amount)` : permet de staker **depuis son `AlizeWallet`** sans faire transiter les fonds par l'EOA. Vérifie que `IAlizeWallet(payer).owner() == msg.sender` ; l'allowance a été donnée au préalable via `AlizeWallet.approveSpender` (spender = `AlizeStaking`, whitelisteé). Position créditée à `msg.sender`.
- Retraits :
  - `unstake(uint256 amount, address recipient)` : **inconditionnel**, même si le membre est suspendu (`isActive == false`) — invariant P0. Le `recipient` par défaut est `msg.sender`, mais peut être son propre `AlizeWallet` pour garder les fonds dans le coffre-fort.
  - `claimRewards(address recipient)` : retrait des récompenses acquises, inconditionnel.
- Soutien (staking délégué — cf. section 5.5) :
  - `soutenir(address beneficiary, uint256 amount, uint16 donationShareBps)` : stake délégué au profit d'un membre soutenable. Vérifie : bénéficiaire enregistré et actif, `beneficiary != msg.sender` (sinon `InvalidSoutienBeneficiary`), `IMembershipRegistry.isSponsorable(beneficiary)` (sinon `MemberTypeNotSponsorable`), `amount >= minSoutienAmount` (sinon `SoutienBelowMinimum`), `donationShareBps <= 10_000` (sinon `InvalidDonationShareBps`). La délégation enregistre sa quote-part de donation : `delegations[msg.sender][beneficiary] = {amount, donationShareBps, lockEnd}` ; mise à jour de `delegatedStakeOf[beneficiary]` et de `soutienCountOf[beneficiary]` (incrémenté **uniquement au premier soutien de ce souteneur**). Les ALZE sont prélevés sur `msg.sender` (`transferFrom`).
  - **Comptabilité des récompenses par quote-part (O(1))** : chaque délégation produit deux flux de récompenses — la quote-part fléchée (`amount × donationShareBps / 10_000`) accumule au multiplicateur IRC du **soutenu** et lui est créditée ; la quote-part conservée accumule au multiplicateur IRC du **souteneur** et lui est créditée. L'implémentation reste en O(1) : multiplicateur effectif pondéré par délégation dans l'accumulateur `rewardPerToken`.
  - **Conversion à l'échéance** : à l'expiration de `soutienLockPeriod`, la quote-part de donation est convertie en **stake propre du soutenu** (`ownStakedOf[beneficiary] += donatedAmount`, déduite de la délégation) via une fonction de finalisation ou un *touch* automatique à la prochaine interaction ; la quote-part conservée reste en délégation récupérable.
  - `collectivelyBoost(address patron, address beneficiary, uint256 amount, uint16 donationShareBps)` : **soutien intégré à l'inscription**, réservé au `REGISTRY_ROLE` (appelé par `MembershipRegistry`, sinon `UnauthorizedCaller`). Vérifie : bénéficiaire enregistré et actif, `IMembershipRegistry.isBoostable(beneficiary) == true` — valeurs initiales `EXHIBITION_VENUE`, `ARTIST_RUN_SPACE`, `CONTEMPORARY_ART_NETWORK` — (sinon `MemberTypeNotBoostable`), `patron != beneficiary` (sinon `InvalidSoutienBeneficiary`), `donationShareBps <= 10_000`. Le **`patron` comptable est le nouvel adhérent** : `delegations[patron][beneficiary]`, `delegatedStakeOf[beneficiary]` et `soutienCountOf[beneficiary]` sont mis à jour comme pour `soutenir`. **Non soumis à `minSoutienAmount`** (part de cotisation). Mêmes règles de quote-part, de conversion à l'échéance et de répartition des récompenses que `soutenir`. Les ALZE sont prélevés sur le Registry (`transferFrom`).
  - `couponBoost(address patron, address beneficiary, uint256 amount, uint16 donationShareBps)` : boost délégué issu d'un coupon, réservé au `COUPON_ROLE` détenu par `SupportCoupon`. Vérifie `IMembershipRegistry.isCouponTarget(beneficiary) == true`, `patron != beneficiary`, membre actif et `donationShareBps <= 10_000`. Le patron comptable est l'acheteur du coupon ; les ALZE sont prélevés sur `SupportCoupon` (`transferFrom`). Cette fonction est volontairement distincte de `collectivelyBoost` afin que les coupons puissent cibler les acteurs professionnels éligibles sans élargir le périmètre restreint du boost d'adhésion.
  - `reclaimSoutien(address beneficiary, uint256 amount)` : récupération par le souteneur de la **seule quote-part conservée**, après `soutienLockPeriod` (sinon `SoutienStillLocked`) ; revert `InsufficientSoutienBalance` si le montant excède la part récupérable ; `soutienCountOf[beneficiary]` est décrémenté si la délégation retombe à zéro.
  - Le soutenu **ne peut jamais unstaker les parts déléguées non converties** : `unstake` est strictement borné à `ownStakedOf(msg.sender)` ; toute demande supérieure revert `InsufficientStakedBalance(ownStaked, requested)`.
- Multiplicateur IRC : le rendement individuel est modulé par `IResilience.getMultiplier(account)` (BPS, base 10 000), appliqué au moment de l'accumulation des récompenses.
- Notifications à la résilience : `IResilience.recordEngagement(member, amount, kind, location)` à chaque `stake` / `unstake` / `soutenir` / `collectivelyBoost` / `couponBoost` / `reclaimSoutien`, et `IResilience.recordDonation(patron, beneficiary, donatedAmount, totalAmount, patronLocation, beneficiaryLocation)` à chaque soutien. La localisation est l'implantation courante du compte auquel le signal est attribué ; elle représente une appartenance territoriale comptable, non le lieu physique d'une action. Elle est obtenue via `MembershipRegistry`, sans nouvelle validation pouvant bloquer une sortie financière.
- Les fonctions financières inconditionnelles (`unstake`, `claimRewards`, retraits du wallet et récupération du principal) ne doivent jamais échouer en raison d'un pays ou d'une subdivision désactivé(e), ni d'une indisponibilité du référentiel géographique. Les agrégats géographiques ne doivent jamais introduire une dépendance contraire aux invariants P0.
- Vues livrées dès la phase 1 pour la DAO de phase 2 : `stakedOf(account)`, `ownStakedOf(account)`, `delegatedStakeOf(account)`, `soutienCountOf(account)`.
- Paramètres de gouvernance stockés dès la phase 1 (configurés par `DEFAULT_ADMIN_ROLE`, consommés par la DAO en phase 2) : `minStakeForVote[MemberType]` (seuil de vote par type), `minSoutiensForCompensation`, `compensationPeriod` (ex. 18 mois), `minSoutienAmount`, `soutienLockPeriod`.
- `nonReentrant` sur `stake`, `stakeFrom`, `unstake`, `claimRewards`, `soutenir`, `collectivelyBoost`, `couponBoost`, `reclaimSoutien` ; CEI strict.

### 7.6 `contracts/resilience/ResilienceIndex.sol` — IRC et ICE

Le contrat maintient deux indices distincts, exposés sous leurs seuls noms **IRC** et **ICE** :

- **IRC — Indice de Résilience Culturelle :** mesure la capacité d'un acteur culturel éligible à poursuivre son activité, réaliser ses projets et mobiliser un réseau diversifié.
- **ICE — Indice de Contribution à l'Écosystème :** mesure ce qu'un membre apporte aux communs, indépendamment de son éligibilité à recevoir un soutien.

Les deux indices ne sont jamais additionnés. L'IRC peut servir à la visibilité, aux seuils et aux certificats ; l'ICE sert à la reconnaissance des contributions. Aucun des deux ne confère automatiquement un pouvoir de vote.

#### Piliers IRC (BPS, somme == 10 000)

1. **Activité** : actions validées, programmation, publications, médiations ou recherches selon le `MemberType`.
2. **Continuité** : maintien de l'activité et de l'adhésion dans le temps.
3. **Réseau** : diversité des partenaires et collaborations.
4. **Réalisation** : projets menés à leur terme et rapports fournis.
5. **Soutien communautaire** : diversité des soutiens reçus, jamais le seul montant.
6. **Fiabilité** : profil complet, documents à jour, absence d'incident non résolu.

#### Piliers ICE (BPS, somme == 10 000)

1. **Contribution financière** : coupons, contributions et mécénat, avec plafonds et échelle non linéaire.
2. **Contribution non financière** : bénévolat, ressources, médiation, documentation, aide technique.
3. **Participation** : gouvernance, événements, validations, parrainages et présence effective.
4. **Fiabilité de contribution** : régularité, engagements tenus et absence d'abus.

#### Écritures réservées au `RECORDER_ROLE`

- `onMemberActivated(address member, MemberType mType, address sponsor, GeoLocation location)` : membre « pending », score initial 5 000 BPS, non comptabilisé dans la diversité avant première activité ; enregistre son implantation initiale.
- `onMemberLocationChanged(address member, GeoLocation oldLocation, GeoLocation newLocation)` : transfère atomiquement les seuls compteurs de stock explicitement définis, sans modifier les flux, activités, contributions ou périodes passées.
- `recordActivity(address member, uint256 serviceId, GeoLocation location)` : première activité validée → entrée dans les compteurs ; la localisation est le lieu de l'activité selon la sémantique du `serviceId`.
- `recordRealization(address member, bytes32 realizationId, GeoLocation location)` : enregistre une réalisation territorialement située ; `realizationId` est unique et tout rejeu doit échouer avec `RealizationAlreadyRecorded`.
- `recordEngagement(address member, uint256 amount, uint8 kind, GeoLocation location)` : staking et soutiens, rattachés à l'implantation comptable du membre.
- `recordDonation(address patron, address beneficiary, uint256 donatedAmount, uint256 totalAmount, GeoLocation patronLocation, GeoLocation beneficiaryLocation)` : dons nets pour la prime de générosité et répartition territoriale distincte des deux parties.
- `recordCouponSupport(address target, bytes32 couponId, uint256 amount, uint8 targetKind, GeoLocation location)` : signal IRC de la cible ou du projet, sur le territoire conservé à l'allocation.
- `recordContribution(address contributor, bytes32 contributionRef, uint256 amount, uint8 kind, GeoLocation location)` : signal ICE du contributeur, sur son territoire conservé à l'allocation.

Les fonctions de correction de coupon doivent utiliser les mêmes clés géographiques que les écritures initiales et retirer exactement les effets correspondants, sans double décrément.

#### Agrégation géographique

La géographie est une dimension transversale : l'IRC conserve six piliers et l'ICE quatre, sans ajout ni fusion. Les scores individuels et globaux existants sont conservés. Pour chaque période, le contrat maintient au minimum :

```solidity
mapping(uint256 => mapping(bytes32 => uint256[6])) ircGeoPillars;
mapping(uint256 => mapping(bytes32 => uint256[4])) iceGeoPillars;
```

Des accumulateurs équivalents par `countryKey` permettent les vues nationales sans parcourir les subdivisions. Chaque écriture met à jour directement les compteurs globaux, nationaux et territoriaux concernés, sans boucle. Les clés géographiques des opérations annulables sont conservées jusqu'à leur correction définitive.

Les scores géographiques sont calculés à partir des **signaux et piliers du territoire**, avec la version de formule de l'instantané ; ils ne sont pas une moyenne mouvante des scores individuels. Cette règle évite les dérives comptables lors des déménagements.

#### Vues et instantanés

- `getIrcScore(address account) returns (uint256 bps)` ;
- `getIceScore(address account) returns (uint256 bps)` ;
- `getScore(address account)` conservé comme alias de `getIrcScore` pour compatibilité ;
- `getMultiplier(address account) returns (uint256 bps)` ;
- `getGlobalIrcPillars() returns (uint256[6])` ;
- `getGlobalIcePillars() returns (uint256[4])` ;
- `getIrcGeoPillars(snapshotId, countryCode, subdivisionCode)` et `getIceGeoPillars(...)` ;
- `getIrcGeoScore(snapshotId, countryCode, subdivisionCode)` et `getIceGeoScore(...)` ;
- `getIrcCountryScore(snapshotId, countryCode)` et `getIceCountryScore(snapshotId, countryCode)`.

`snapshot()` fige les agrégats IRC et ICE, les compteurs d'activité, les agrégats par pays et subdivision et la version de formule. Il clôture la période sans énumérer les territoires : les écritures suivantes appartiennent à la nouvelle période et les périodes closes sont immuables. La liste des territoires actifs est reconstruite par indexation des événements ; les vues on-chain acceptent un pays et une subdivision connus. Toutes les agrégations et la clôture restent **O(1)**. La formule est versionnée ; les montants financiers sont plafonnés et la diversité des contributeurs prime sur la concentration.

### 7.7 `contracts/resilience/ImpactCertificate.sol` — certificats d'impact
- ERC-721 Soulbound (même politique de `_update` que `MembershipCard`, erreur `SoulboundTokenNonTransferable()`).
- Émis par le `MODERATOR_ROLE` (phase 1) puis la DAO (phase 2) au bénéfice d'un financeur de la Trésorerie :
  ```solidity
  function mintCertificate(
      address funder,
      uint256 contributionAmount,
      uint256 snapshotId,
      string calldata uri
  ) external returns (uint256 certificateId);
  ```
- `getCertificate(uint256 certificateId)` retourne : financeur, montant contribué, `snapshotId` de référence, date d'émission. Le montant doit correspondre à une contribution effectivement enregistrée dans `AlizeTreasury` (vérification croisée à l'émission). L'instantané associé expose séparément les métriques IRC et ICE, globales, par pays et par subdivision, ainsi que la version de formule.
- Le certificat permet à toute tierce partie de vérifier on-chain : le montant injecté, la période, les métriques IRC et ICE et leurs répartitions géographiques dans l'instantané associé. Son format d'émission ne change pas.

### 7.8 `contracts/treasury/AlizeTreasury.sol` — trésorerie et budgets
- Détient la supply ALZE et gère les enveloppes budgétaires.
- Structure budgétaire :
  ```solidity
  struct Budget {
      uint256 allocated;      // Montant alloué à l'enveloppe
      uint256 spent;          // Montant consommé
      uint64 periodStart;     // Début de période
      uint64 periodEnd;       // Fin de période
  }
  ```
- `setBudget(bytes32 budgetKey, uint256 amount, uint64 periodStart, uint64 periodEnd)` : réservé à `DEFAULT_ADMIN_ROLE` (multisig phase 1, DAO phase 2). Exemple : `REGISTRATION_BUDGET` = 1 000 000 ALZE pour l'année 1.
- `fundRegistration(address to, uint256 amount)` : réservé au `REGISTRY_ROLE` ; débite `REGISTRATION_BUDGET` et `safeTransfer` vers le `MembershipRegistry` (versement de la conversion fiat → ALZE, ensuite ventilée par le Registry) ; revert `BudgetExceeded` si l'enveloppe est épuisée ou expirée.
- `payParrainagePrime(address sponsor, address member, uint256 amountEach)` : réservé au `REGISTRY_ROLE` ; débite le **budget parrainage dédié** (`PARRAINAGE_BUDGET`) et verse `amountEach` (= `parrainageBonusAmount`) **au parrain et au filleul** ; revert `BudgetExceeded` si l'enveloppe est épuisée ou expirée.
- `fundCoupon(address to, uint256 amount)` : réservé au `COUPON_ROLE` ; débite `COUPON_BUDGET` et `safeTransfer` vers `SupportCoupon` ; revert `BudgetExceeded` si l'enveloppe est épuisée ou expirée.
- `fundRewardReserve(address reserveContract, uint256 amount)` : réservé à `DEFAULT_ADMIN_ROLE` ; alimente `AlizeStaking` et `ActionValidator`.
- Contributions des financeurs :
  - `contribute(uint256 amount)` : `transferFrom(msg.sender, treasury, amount)` + enregistrement (montant, timestamp, cumul par financeur).
  - `contributeFor(address funder, uint256 amount)` : réservé au `MODERATOR_ROLE`, pour les apports fiat convertis off-chain par la Fondation.
  - Événement `ContributionReceived(funder, amount, cumulativeTotal, timestamp)` — source de vérité pour l'émission des `ImpactCertificate`.
  - Vue `getContribution(address funder) returns (uint256 cumulativeTotal, uint256 lastContributionAt)`.
- `nonReentrant` sur toutes les fonctions de mouvement de fonds ; CEI strict.

### 7.9 `contracts/membership/MembershipRegistry.sol`
- Source de vérité officielle sur les profils adhérents et **référentiel territorial canonique**, sans contrat géographique dédié.
- Référentiel multi-pays :
  ```solidity
  mapping(bytes2 => bool) supportedCountries;
  mapping(bytes2 => bool) subdivisionRequired;
  mapping(bytes32 => bool) supportedLocations;
  ```
  Administration par `DEFAULT_ADMIN_ROLE` : `setCountrySupport(bytes2 countryCode, bool supported, bool requiresSubdivision)` et `setSubdivisionSupport(bytes2 countryCode, bytes3 subdivisionCode, bool supported)`. Les fonctions de lot, si présentes, ont une longueur strictement bornée. Vue commune : `isSupportedLocation(bytes2 countryCode, bytes3 subdivisionCode) returns (bool)`. Elle retourne vrai si le pays est activé et si la subdivision est soit enregistrée dans `supportedLocations[geoKey]`, soit vide alors que `requiresSubdivision == false`. Toute subdivision non vide, y compris pour un pays où elle est facultative, doit être référencée. Pour `FR`, la subdivision est obligatoire et correspond au département.
- La désactivation d'un territoire bloque uniquement les nouvelles opérations qui le déclarent ; elle ne supprime aucun historique, ne suspend pas automatiquement les membres, ne bloque aucun retrait et n'empêche pas les corrections de coupons existants.
- Fonction d'adhésion atomique, adossée à un **paiement fiat attesté** (plus de `permit` : la cotisation est convertie fiat → ALZE par la Trésorerie) :
  ```solidity
  struct PaymentAttestation {
      address member;        // Adhérent concerné par le paiement
      uint256 fiatAmountEur; // Montant réellement payé en euros (off-chain)
      bytes32 paymentRef;    // Référence unique du paiement (anti-rejeu)
      bytes32 locationHash;  // keccak256(abi.encode(location)) — lie l'attestation à l'implantation déclarée
      uint256 deadline;
      uint256 nonce;
  }

  function registerMember(
      MemberType chosenType,
      string calldata metadataURI,
      GeoLocation calldata location,
      address sponsor,
      address boostBeneficiary,
      uint16 donationShareBps,
      PaymentAttestation calldata payment,
      bytes calldata paymentSignature
  ) external returns (address wallet, uint256 cardId);
  ```
- Vérifications CEI :
  - Caller non enregistré (`profile.memberType == MemberType.NONE`), sinon `AlreadyRegistered`.
  - Type valide (de 1 à 11), sinon `InvalidMemberType`.
  - **Implantation obligatoire pour tout `MemberType`** : pays activé, subdivision activée si requise, `subdivisionCode != bytes3(0)` lorsque `requiresSubdivision == true`, et subdivision vide uniquement pour un pays configuré sans subdivision obligatoire. Tout échec utilise `UnsupportedCountry`, `UnsupportedSubdivision`, `SubdivisionRequired` ou `UnexpectedSubdivision` et provoque le revert global avant allocation.
  - **Attestation de paiement** : signature EIP-712 de la clé de paiement de la Fondation sur `PaymentAttestation` (sinon `InvalidSignature`), `payment.member == msg.sender`, `payment.locationHash == keccak256(abi.encode(location))` (sinon `InvalidLocationHash`), deadline non expirée (`DeadlineExpired`), nonce et `paymentRef` non consommés (`NonceAlreadyUsed`), montant == `registrationFeeEur` (sinon `InvalidFiatAmount`). La signature lie ainsi le paiement à la localisation sans constituer à elle seule une preuve physique d'implantation.
  - **Conversion oracle** : `alzeAmount = fiatAmountEur × rate` via `IPriceOracle` (prix de marché) ; prix obsolète (au-delà de `maxOracleStaleness`, configurable) → `StaleOraclePrice`.
  - **Parrainage facultatif** (nouvelles inscriptions uniquement) : si `sponsor != address(0)`, vérifier que `sponsor != msg.sender`, que le parrain est **enregistré et actif** (`isActive == true`) — **tout `MemberType` est accepté, sans approbation** — et qu'il n'a pas atteint son **plafond de parrainage** sur la période glissante (sinon `SponsorshipCapReached`). Tout manquement hors plafond → `InvalidSponsor`.
  - **CollectivelyBoost facultatif** : si `boostBeneficiary != address(0)`, vérifier que `boostBeneficiary != msg.sender`, qu'il est enregistré et actif, et `isBoostable(boostBeneficiary) == true` — valeurs initiales `EXHIBITION_VENUE`, `ARTIST_RUN_SPACE`, `CONTEMPORARY_ART_NETWORK` (contrôle confirmé par `AlizeStaking.collectivelyBoost`, sinon `MemberTypeNotBoostable`) ; `donationShareBps <= 10_000`.
- Orchestration (ordre strict) :
  1. Conversion de la cotisation : `IAlizeTreasury.fundRegistration(address(this), alzeAmount)` → le Registry reçoit les ALZE (budget adhésions).
  2. `IWalletFactory.createWallet(msg.sender)` → déploiement du clone + `initialize` atomiques.
  3. `IMembershipCard.mintCard(msg.sender, chosenType, MemberStatus.NONE, metadataURI)` → `cardId`.
  4. Ventilation depuis le Registry : `foundationShare` → Trésorerie ; `memberShare` → `AlizeWallet` du nouvel adhérent, immédiatement suivie de `IAlizeWallet(wallet).lockFunds(memberShare, block.timestamp + probationPeriod)` ; `collectivelyBoostShare` → `IAlizeStaking.collectivelyBoost(msg.sender, boostBeneficiary, collectivelyBoostShare, donationShareBps)` si `boostBeneficiary != address(0)`, sinon retour Trésorerie.
  5. **Primes de parrainage** : si `sponsor != address(0)`, `IAlizeTreasury.payParrainagePrime(sponsorWallet, wallet, parrainageBonusAmount)` — prime fixe identique versée au parrain et au filleul, débitée du `PARRAINAGE_BUDGET` ; la prime du filleul est **libre immédiatement** (aucun `lockFunds`).
  6. `IResilience.onMemberActivated(msg.sender, chosenType, sponsor, location)`.
  7. Écriture du `MemberProfile` (actif, avec `countryCode` et `subdivisionCode` à plat), enregistrement du parrain d'origine (`sponsorOf[member] = sponsor`, **immuable**) et émission de `MemberRegistered(member, chosenType, wallet, cardId, geoKey)`.
- Modération (`MODERATOR_ROLE`, transférable à la DAO en phase 2) :
  - `setMemberActiveState(address member, bool active)` : suspension/réactivation. Met à jour le registre et notifie la résilience, **sans jamais bloquer** l'`AlizeWallet` ni le `unstake` du membre.
  - `setMemberStatus(address member, MemberStatus status)` : attribution des statuts honorifiques (`BENEFACTOR`, `PATRON`, `GUEST`, `FOUNDER`).
- Implantation des membres :
  - `memberLocationOf(address member) returns (GeoLocation memory)` ;
  - `setMemberLocation(address member, GeoLocation newLocation)`, réservé au `MODERATOR_ROLE` après vérification off-chain ; vérifie le nouveau territoire, appelle `IResilience.onMemberLocationChanged(member, oldLocation, newLocation)` et émet `MemberLocationUpdated(member, oldGeoKey, newGeoKey, updatedAt)` ;
  - le transfert des compteurs de stock est atomique et les activités, contributions, coupons et périodes passées restent rattachés à leur territoire d'origine.
- Administration (`DEFAULT_ADMIN_ROLE`) : `setFeeConfig(FeeConfig)` (invariant BPS == 10 000), `setProbationPeriod(uint64)`, `setSponsorshipCap(uint32 cap, uint64 periodDuration)`, `setParrainageBonusAmount(uint256)`, `setPriceOracle(address)`, `setMaxOracleStaleness(uint64)`, `setFoundationPaymentSigner(address)`, `setSponsorableType(MemberType, bool)`, `setBoostableType(MemberType, bool)`, `setCouponTargetType(MemberType, bool)`, `setCountrySupport` et `setSubdivisionSupport` ; vues `isSponsorable(address member)`, `isBoostable(address member)`, `isCouponTarget(address member)`, `isSupportedLocation` et `sponsorOf(address member)` (parrain d'origine enregistré à l'inscription).


### 7.10 `contracts/coupon/SupportCoupon.sol` — coupons de soutien

- Module isolé, activable par `supportCouponsEnabled` et configurable par `DEFAULT_ADMIN_ROLE`. Il ne modifie ni l'adhésion, ni le parrainage, ni le soutien libre.
- Structure de projet :
  ```solidity
  enum CouponTargetKind { MEMBER_TARGET, PROJECT_TARGET }
  enum CouponProjectType { EXHIBITION_PROJECT, CONFERENCE_PROJECT }
  enum CouponProjectStatus { DRAFT, OPEN_FOR_SUPPORT, FUNDED, RELEASED, CANCELED }

  struct CouponTarget {
      CouponTargetKind kind;
      address member;
      bytes32 projectId;
  }

  struct CouponPaymentAttestation {
      address buyer;
      uint256 fiatAmountEur;
      bytes32 paymentRef;
      bytes32 targetHash;
      uint256 deadline;
      uint256 nonce;
  }

  struct CouponProject {
      CouponProjectType projectType;
      CouponProjectStatus status;
      address owner;
      address payout;
      uint64 supportEndsAt;
      uint256 escrowed;
      bytes2 projectCountryCode;      // Stockage à plat pour packing
      bytes3 projectSubdivisionCode;  // Lieu principal de réalisation
  }

  struct CouponGeoAttribution {
      bytes2 ircCountryCode;
      bytes3 ircSubdivisionCode;
      bytes2 iceCountryCode;
      bytes3 iceSubdivisionCode;
  }
  ```

  Les champs de `CouponGeoAttribution` doivent être packés dans un même slot lorsque le layout le permet. Chaque coupon conserve les attributions exactes utilisées lors de son allocation.
- Enregistrement des projets : `registerProject(bytes32 projectId, CouponProject calldata project)` et `setProjectStatus(bytes32 projectId, CouponProjectStatus status)`, réservés au `MODERATOR_ROLE`. Le porteur doit être actif et éligible ; le compte de destination ne doit pas être contrôlé par un type exclu. La localisation du projet est obligatoire et validée par `IMembershipRegistry.isSupportedLocation` ; elle correspond au lieu principal de réalisation et devient immuable à l'ouverture au soutien, sauf annulation préalable et nouveau cycle de validation. Une réalisation multi-sites est ventilée en projets ou réalisations territoriales distincts lorsque nécessaire.
- Achat :
  ```solidity
  function buyCoupon(
      CouponTarget calldata target,
      uint16 donationShareBps,
      CouponPaymentAttestation calldata payment,
      bytes calldata paymentSignature
  ) external nonReentrant returns (bytes32 couponId);
  ```
- Vérifications obligatoires : membre actif ; attestation Fondation valide et liée au hash de la cible (`targetHash`) ; montant borné ; référence unique ; `donationShareBps <= 10_000` ; cible active et autorisée ; absence d'autosoutien ; projet ouvert et non expiré ; localisations de la cible/projet et de l'acheteur valides ; plafonds par acheteur, cible et période ; oracle frais ; `COUPON_BUDGET` suffisant.
- Attribution géographique à l'allocation : pour une cible membre, `ircLocation = memberLocationOf(target.member)` ; pour un projet, `ircLocation` provient du projet ; dans tous les cas, `iceLocation = memberLocationOf(buyer)`. Les deux localisations sont copiées dans `CouponGeoAttribution` avant les notifications IRC/ICE.
- Allocation atomique : `IAlizeTreasury.fundCoupon(address(this), alzeAmount)` puis ventilation `targetShare` / `couponBoostShare` / `foundationShare`. Toute cible devenue invalide ou tout appel externe en échec doit provoquer le revert global, sans allocation partielle.
- Pour une cible membre, la part directe est transférée à son `AlizeWallet`. Pour un projet, elle est conservée dans `escrowed` jusqu'à `releaseProjectEscrow(projectId)` par le `MODERATOR_ROLE`.
- La `couponBoostShare` appelle `IAlizeStaking.couponBoost(msg.sender, targetMemberOrProjectOwner, couponBoostShare, donationShareBps)` ; l'acheteur est le patron comptable. Pour un projet, la délégation est comptabilisée au profit de son porteur tout en conservant `projectId` dans l'événement.
- Notifications : `IResilience.recordCouponSupport(target, couponId, amount, kind, ircLocation)` et `IResilience.recordContribution(msg.sender, couponId, amount, COUPON_PURCHASE, iceLocation)`. Une annulation ou un remboursement utilise exclusivement les attributions stockées, retire exactement les effets IRC et ICE initiaux et reste possible après déménagement ou désactivation d'un territoire ; tout double retrait est interdit.
- Événements : `CouponPurchased`, `CouponAllocated(couponId, ..., ircGeoKey, iceGeoKey)`, `CouponGeoAttributed(couponId, ircGeoKey, iceGeoKey)`, `ProjectEscrowReleased`, `ProjectEscrowRefunded`, `CouponRefunded`, `CouponTargetTypeUpdated`, `SupportCouponsPaused`.
- Fonctions de sécurité : `pauseCoupons()` et `unpauseCoupons()` (`DEFAULT_ADMIN_ROLE`) ; la pause bloque uniquement les nouveaux achats, jamais les retraits déjà autorisés.
- Aucune donnée personnelle ni référence de paiement en clair n'est stockée ; seules des références hashées et les montants nécessaires sont visibles.

### 7.11 `contracts/service/ActionValidator.sol` (Validation QR-Code EIP-712)
- Vérification cryptographique des requêtes QR générées par l'application adhérent.
- Structure EIP-712 `AccessRequest` :
  ```solidity
  struct AccessRequest {
      address member;
      uint256 cardId;
      uint256 serviceId;
      address venue;
      GeoLocation location; // Pays + subdivision ; couvert par la signature EIP-712
      uint256 nonce;
      uint256 deadline;
  }
  ```
- Validation par signature ECDSA / ERC-1271 via `SignatureChecker` ; contrôle de la deadline (`DeadlineExpired`) et du nonce (`NonceAlreadyUsed`).
- Contrôle de validité de la carte (`IMembershipCard.isValid(cardId)` → membre actif).
- Contrôle géographique : `IMembershipRegistry.isSupportedLocation(location.countryCode, location.subdivisionCode)` doit être vrai. La localisation fait partie du hash EIP-712 : toute modification par un opérateur ou relais invalide la signature. Les anciennes demandes sans localisation sont rejetées ou gérées par une transition de version explicite.
- Lorsque `venue` désigne un lieu enregistré, la localisation doit par défaut correspondre à `memberLocationOf(venue)` ; une action hors site ou à distance n'est acceptée que pour un `serviceId` configuré pour l'autoriser. La grille des services définit une sémantique stable par catégorie : lieu principal de réalisation pour une programmation/exposition, lieu de l'action pour une médiation, lieu principal de conduite pour une recherche, et règle éditoriale explicite pour une publication. La signature prouve l'engagement du signataire sur cette déclaration, pas sa réalité physique, qui relève de la validation off-chain.
- Récompenses ALZE distribuées **par transfert depuis la réserve services** détenue par le contrat (jamais par mint) : `safeTransfer(member, memberReward)`, `safeTransfer(venue, venueReward)`, `safeTransfer(treasury, foundationReward)` ; revert `InsufficientRewardReserve` si la réserve est épuisée.
- Notification à la résilience : `IResilience.recordActivity(member, serviceId, location)` — c'est cet appel qui fait basculer un membre « pending » en « comptabilisé » dans les métriques de diversité. `ActionValidated` inclut `geoKey`.
- Les types de services (`serviceId`) correspondent aux catégories d'impact (visites, catalogues, ateliers de médiation, programmations, publications, recherches…) reprises dans les instantanés IRC. Les réalisations font en outre l'objet de `recordRealization(member, realizationId, location)` avec identifiant unique.


### 7.12 Annuaire, validation et représentation publique

L'annuaire est une brique applicative hors chaîne adossée au `MembershipRegistry`. Le contrat reste la source de vérité pour le `MemberType`, le statut actif, le wallet et le niveau de vérification ; les contenus descriptifs sont référencés par `metadataURI` et conservés hors chaîne.

#### Champs publics communs

- nom d'affichage ;
- `MemberType` et badge ;
- niveau de vérification ;
- implantation administrative adaptée au profil et au pays (`countryCode`, libellé de la subdivision), sans GPS ni adresse privée ; l'affichage public reste soumis aux règles de consentement du profil ;
- description courte ;
- disciplines, services ou domaines ;
- liens publics ;
- projets ouverts au soutien ;
- score IRC, score ICE et date de mise à jour ;
- éligibilité aux soutiens.


#### Critères de validation par `MemberType`

| `MemberType` | Pièces principales | Critères essentiels |
|---|---|---|
| `ARTIST` | Portfolio, œuvres, CV ou traces publiques | Pratique identifiable, activité récente, absence d'usurpation |
| `EXHIBITION_VENUE` | Existence légale, adresse ou modalités d'itinérance, programmation | Activité d'exposition réelle, continuité, transparence |
| `ARTIST_RUN_SPACE` | Membres porteurs, charte, gouvernance, programme | Gouvernance effective par des artistes, autonomie, activité documentée |
| `CONTEMPORARY_ART_NETWORK` | Statuts, liste des membres, gouvernance, rapport d'activité | Pluralité réelle, coordination régulière, gouvernance représentative |
| `CURATOR` | Dossiers de projets, publications, références | Pratique curatoriale documentée, projets réalisés ou en cours |
| `CULTURAL_MEDIATOR` | Actions de médiation, références, supports pédagogiques | Publics et formats identifiables, accessibilité, activité réelle |
| `JOURNALIST` | Portfolio de publications, médias, charte d'indépendance | Publications réelles et récentes, indépendance éditoriale, transparence des conflits |
| `RESEARCHER` | CV, publications, projet documenté, affiliation facultative | Recherche identifiable, production publique ou projet actif |
| `MEMBER` | Identité et unicité du compte | Adhérent simple, aucune pièce professionnelle exigée |
| `INSTITUTIONAL_OPERATOR` | Statut officiel, mandat, représentant habilité | Existence institutionnelle, mandat culturel, gouvernance vérifiable |
| `PRIVATE_OPERATOR` | Immatriculation, représentant, activité, conflits d'intérêts | Existence légale, activité réelle, statut commercial explicite |

#### Représentation par type

- `ARTIST` : pseudonyme possible, disciplines, portfolio, localisation approximative, projets, IRC et coupon.
- `EXHIBITION_VENUE` : adresse publique, programmation, accessibilité, artistes présentés, IRC et coupon.
- `ARTIST_RUN_SPACE` : mention « porté par des artistes », gouvernance collective, fonctionnement fixe ou itinérant, programme, IRC et coupon.
- `CONTEMPORARY_ART_NETWORK` : membres du réseau, territoire, gouvernance, projets communs, IRC et coupon.
- `CURATOR` : recherches, projets, langues, mobilité, IRC et coupon.
- `CULTURAL_MEDIATOR` : publics, formats, accessibilité, territoire, IRC et coupon.
- `JOURNALIST` : médias, domaines couverts, publications, charte d'indépendance, IRC et coupon.
- `RESEARCHER` : disciplines, projets, publications, affiliation facultative, IRC et coupon.
- `MEMBER` : non listé par défaut, publication uniquement avec consentement, ICE uniquement.
- `INSTITUTIONAL_OPERATOR` : profil institutionnel, ressources et partenariats, ICE uniquement, non ciblable par coupon.
- `PRIVATE_OPERATOR` : statut commercial clairement affiché, services et contributions, ICE uniquement, non ciblable par coupon.

L'annuaire ne doit jamais exposer les pièces justificatives, l'identité légale derrière un pseudonyme, les adresses privées, les coordonnées personnelles non professionnelles, les références de paiement, les coordonnées GPS ou une localisation plus précise que la subdivision retenue. L'affichage applicatif peut être restreint, mais toute donnée territoriale présente dans le storage ou les événements on-chain doit être considérée comme publique ; son hachage ne garantit aucune confidentialité compte tenu du nombre limité de territoires possibles.

### 7.13 Invariants géographiques transverses

- **Aucun contrat géographique dédié :** le modèle est porté par `AlizeTypes`, `MembershipRegistry`, `ActionValidator`, `SupportCoupon`, `AlizeStaking` et `ResilienceIndex`. `Alize`, `AlizeWallet`, `WalletFactory`, `MembershipCard` et `AlizeTreasury` ne subissent aucune modification fonctionnelle hors adaptations strictement nécessaires des interfaces de notification.
- **Référentiel unique :** seuls les pays et subdivisions activés dans `MembershipRegistry` sont acceptés pour une nouvelle opération. L'ajout d'un pays européen ou tiers est une configuration, sans migration. Les clés sont normalisées et les représentations ambiguës d'un même territoire sont interdites.
- **Historique et non-rétroactivité :** les activités, réalisations et coupons conservent leur territoire initial. Un déménagement ne réécrit ni les événements ni les périodes closes et ne transfère que les compteurs de stock explicitement définis, atomiquement.
- **Corrections exactes :** toute opération annulable conserve les clés nécessaires à son inversion. Les seuls événements ne suffisent pas lorsqu'un contrat doit effectuer une correction on-chain.
- **Sémantique vérifiable :** les catégories d'activité définissent leur signification territoriale de manière stable ; une signature EIP-712 lie la déclaration au signataire mais ne remplace pas les justificatifs off-chain.
- **Sécurité financière :** aucun contrôle géographique ne peut bloquer un retrait inconditionnel, `unstake`, `claimRewards` ou la récupération du principal. Une désactivation territoriale n'affecte que les nouvelles opérations et jamais les corrections d'opérations existantes.
- **Complexité bornée :** aucune boucle sur les pays, subdivisions, membres ou territoires actifs n'est admise. Les vues nationales et territoriales reposent sur des accumulateurs et les instantanés restent O(1).
- **Données minimisées :** aucune coordonnée GPS, adresse postale, localisation précise ou fonction de suivi des personnes dans les structs, événements ou métadonnées on-chain.

Événements de référentiel et de géographie :

```solidity
CountrySupportUpdated(countryCode, supported, requiresSubdivision);
SubdivisionSupportUpdated(countryCode, subdivisionCode, supported);
MemberLocationUpdated(member, oldGeoKey, newGeoKey, updatedAt);
RealizationRecorded(member, realizationId, geoKey);
CouponGeoAttributed(couponId, ircGeoKey, iceGeoKey);
```

---

## 8. REPRÉSENTATION GRAPHIQUE TEXTUELLE (MERMAID)

### Architecture Globale & Topologie des Briques (Phase 1)
```mermaid
graph TD
    subgraph Core ["Identite & Portefeuilles"]
        MR["MembershipRegistry<br/>(Profils + Referentiel geographique multi-pays)"]
        MC["MembershipCard<br/>(ERC-721 Soulbound)"]
        WF["WalletFactory<br/>(Clones EIP-1167 + Whitelist)"]
        AW["AlizeWallet<br/>(Coffre-fort pur)"]
    end

    subgraph Finance ["Token, Tresorerie & Incitations"]
        ALZ["Alize Token (ALZE)<br/>(ERC-20 + Permit + Votes)<br/>Supply bornee 50M"]
        TRE["AlizeTreasury<br/>(Budgets + Contributions)"]
        STK["AlizeStaking<br/>(RewardPerToken O(1))"]
        CPN["SupportCoupon<br/>(Coupons fiat + escrow projets)"]
    end

    subgraph Ecosystem ["Activite, Impact & Gouvernance"]
        SRV["ActionValidator<br/>(QR Code EIP-712)"]
        IRC["ResilienceIndex<br/>(IRC 6 piliers + ICE 4 piliers<br/>+ Repartition pays/subdivisions + Snapshots O(1))"]
        CERT["ImpactCertificate<br/>(SBT Financeurs)"]
        GOV["Governance (Phase 2)<br/>(Governor + Timelock)<br/>Phase 1: Multisig"]
    end

    TRE -->|"Conversion cotisation (fiat-ALZE)"| MR
    MR -->|"1. Deploie Clone"| WF
    WF -->|"Cree"| AW
    MR -->|"2. Emet SBT"| MC
    MR -->|"3. Ventile Cotisation"| ALZ
    MR -->|"4. Notifie Inscription (pending + localisation)"| IRC
    MR -->|"Implantation + eligibility"| STK
    MR -->|"Referentiel geo + statut"| SRV
    MR -->|"Referentiel geo + cibles"| CPN

    AW -->|"approveSpender (whitelist)"| STK
    AW -->|"Paiement services"| SRV
    AW -->|"Souverainete retrait"| User(("Adherent"))
    User -->|"Soutien delegue (pour un tiers)"| STK

    STK -->|"recordEngagement"| IRC
    STK -->|"getMultiplier"| IRC
    SRV -->|"recordActivity (1ere activite = comptabilise)"| IRC
    TRE -->|"Contributions financeurs"| CERT
    IRC -->|"Snapshots metriques"| CERT
    TRE -->|"Alimente reserves"| STK
    TRE -->|"Alimente reserve"| SRV
    TRE -->|"COUPON_BUDGET"| CPN
    CPN -->|"Part directe / escrow"| AW
    CPN -->|"couponBoost"| STK
    CPN -->|"recordCouponSupport + recordContribution"| IRC
    IRC -.->|"Phase 2: poids de vote"| GOV
    GOV -.->|"Phase 2: gouverne parametres"| MR
```

### Séquence d'Adhésion Atomique adossée à un paiement fiat (`registerMember`)
```mermaid
sequenceDiagram
    autonumber
    actor User as Nouvel Adherent
    participant FND as Fondation (off-chain)
    participant MR as MembershipRegistry
    participant ORC as IPriceOracle
    participant TRE as AlizeTreasury
    participant ALZ as Alize Token (ALZE)
    participant WF as WalletFactory
    participant AW as AlizeWallet (Clone)
    participant MC as MembershipCard (SBT)
    participant STK as AlizeStaking
    participant IRC as ResilienceIndex

    User->>FND: Declare pays/subdivision et paie la cotisation en EUR (CB, PayPal, Google Pay)
    FND-->>User: Attestation EIP-712 signee avec locationHash (PaymentAttestation)
    User->>MR: registerMember(type, uri, location, sponsor, boostBeneficiary, donationShareBps, payment, signature)
    activate MR
    Note over MR: Checks: Non-inscrit, Type valide,<br/>Pays/subdivision actives, locationHash conforme,<br/>Attestation valide (signature, deadline, nonce,<br/>montant == registrationFeeEur),<br/>Sponsor actif + sous plafond (tout type, sans approbation)

    MR->>ORC: latestRoundData() (prix ALZE/EUR)
    ORC-->>MR: prix frais (sinon StaleOraclePrice)
    MR->>TRE: fundRegistration(MR, alzeAmount)
    activate TRE
    Note over TRE: Debite REGISTRATION_BUDGET
    TRE->>ALZ: safeTransfer(MR, alzeAmount)
    TRE-->>MR: ok
    deactivate TRE

    MR->>WF: createWallet(User)
    activate WF
    WF->>AW: Clones.clone() & initialize(User)
    WF-->>MR: return walletAddress
    deactivate WF

    MR->>MC: mintCard(User, chosenType, NONE, metadataURI)
    MC-->>MR: return cardId

    MR->>ALZ: transfer(Treasury, foundationShare)
    MR->>ALZ: transfer(AW, memberShare)
    MR->>AW: lockFunds(memberShare, now + probationPeriod)
    alt CollectivelyBoost designe (EXHIBITION_VENUE / ARTIST_RUN_SPACE / CONTEMPORARY_ART_NETWORK)
        MR->>STK: collectivelyBoost(User, BoostBenef, boostShare, donationShareBps)
        Note over STK: Patron comptable = nouvel adherent<br/>delegations[User][BoostBenef], soutienCountOf +1
    else Aucun boost designe
        MR->>ALZ: transfer(Treasury, collectivelyBoostShare)
    end
    alt Sponsor fourni
        MR->>TRE: payParrainagePrime(sponsorWallet, AW, parrainageBonusAmount)
        Note over TRE: Debite PARRAINAGE_BUDGET : prime identique<br/>parrain + filleul (libre, sans probation)
    end

    MR->>IRC: onMemberActivated(User, chosenType, sponsor, location)
    Note over IRC: Membre "pending" (score 5000 BPS)<br/>NON comptabilise en diversite

    Note over MR: Effects: Profil enregistre & actif,<br/>implantation stockee a plat, sponsorOf immuable
    MR-->>User: Event MemberRegistered(User, chosenType, AW, cardId, geoKey)
    deactivate MR
```


### Séquence d'achat d'un coupon de soutien (`SupportCoupon`)
```mermaid
sequenceDiagram
    autonumber
    actor Buyer as Membre actif
    participant FND as Fondation (off-chain)
    participant CPN as SupportCoupon
    participant MR as MembershipRegistry
    participant ORC as IPriceOracle
    participant TRE as AlizeTreasury
    participant STK as AlizeStaking
    participant IRC as ResilienceIndex
    actor Target as Membre ou Porteur de projet

    Buyer->>FND: Paie le coupon en EUR apres choix de la cible
    FND-->>Buyer: Attestation EIP-712 (CouponPaymentAttestation)
    Buyer->>CPN: buyCoupon(target, donationShareBps, payment, signature)
    activate CPN
    CPN->>CPN: Verifie paiement unique, montant, deadline,<br/>plafonds, absence d'autosoutien
    CPN->>MR: isCouponTarget(target) / projet eligible + localisations valides
    MR-->>CPN: true + ircLocation / iceLocation
    CPN->>CPN: Conserve CouponGeoAttribution(couponId)
    CPN->>ORC: latestRoundData()
    ORC-->>CPN: prix ALZE/EUR frais
    CPN->>TRE: fundCoupon(CPN, alzeAmount)
    TRE-->>CPN: ALZE depuis COUPON_BUDGET
    alt Cible membre
        CPN->>Target: targetShare vers AlizeWallet
    else Projet
        CPN->>CPN: targetShare conservee en escrow projet
    end
    CPN->>STK: couponBoost(Buyer, Target, couponBoostShare, donationShareBps)
    CPN->>IRC: recordCouponSupport(Target, couponId, ircLocation)
    CPN->>IRC: recordContribution(Buyer, couponId, iceLocation)
    CPN-->>Buyer: CouponAllocated(couponId, ircGeoKey, iceGeoKey)
    deactivate CPN
```

### Séquence de Staking depuis le Wallet (`stakeFrom`)
```mermaid
sequenceDiagram
    autonumber
    actor User as Adherent (EOA)
    participant AW as AlizeWallet
    participant WF as WalletFactory (whitelist)
    participant STK as AlizeStaking
    participant ALZ as Alize Token (ALZE)
    participant MR as MembershipRegistry
    participant IRC as ResilienceIndex

    User->>AW: approveSpender(ALZE, AlizeStaking, amount)
    activate AW
    AW->>WF: isSpenderWhitelisted(AlizeStaking)
    WF-->>AW: true
    AW->>ALZ: approve(AlizeStaking, amount)
    deactivate AW

    User->>STK: stakeFrom(AW, amount)
    activate STK
    STK->>AW: owner() == msg.sender ?
    AW-->>STK: true
    STK->>ALZ: transferFrom(AW, STK, amount)
    Note over STK: Maj accumulateur rewardPerToken (O(1))<br/>Multiplier = IRC.getMultiplier(User)
    STK->>MR: memberLocationOf(User)
    MR-->>STK: location
    STK->>IRC: recordEngagement(User, amount, STAKE, location)
    STK-->>User: Event Staked(User, amount)
    deactivate STK

    Note over User,STK: unstake() reste possible a tout moment,<br/>membre suspendu ou non (invariant P0)
```

### Séquence de Soutien en Staking Délégué (`soutenir` / `reclaimSoutien`)
```mermaid
sequenceDiagram
    autonumber
    actor Patron as Souteneur (ex. MEMBER)
    participant STK as AlizeStaking
    participant MR as MembershipRegistry
    participant ALZ as Alize Token (ALZE)
    participant IRC as ResilienceIndex
    actor Benef as Membre Soutenu (ex. ARTIST)

    Patron->>STK: soutenir(Benef, amount, donationShareBps)
    activate STK
    STK->>MR: isSponsorable(Benef) && isActive(Benef)
    MR-->>STK: true
    Note over STK: Checks: Benef != Patron,<br/>amount >= minSoutienAmount,<br/>donationShareBps <= 10_000
    STK->>ALZ: transferFrom(Patron, STK, amount)
    Note over STK: delegations[Patron][Benef] = {amount, donationShareBps, lockEnd}<br/>soutienCountOf[Benef] +1 (1er soutien du souteneur)<br/>Recompenses: quote-part flechee -> Benef (multipl. IRC Benef)<br/>quote-part conservee -> Patron (multipl. IRC Patron)
    STK->>MR: memberLocationOf(Patron)
    MR-->>STK: patronLocation
    STK->>IRC: recordEngagement(Patron, amount, SOUTIEN, patronLocation)
    STK-->>Patron: Event SoutienStaked(Patron, Benef, amount, donationShareBps)
    deactivate STK

    Note over Patron,Benef: Benef ne peut pas unstaker ces parts pendant la periode.<br/>A l'echeance (soutienLockPeriod) :<br/>quote-part de donation convertie en stake propre de Benef,<br/>quote-part conservee recuperable par Patron.
    Patron->>STK: reclaimSoutien(Benef, amount)
    activate STK
    Note over STK: Check: now >= lockEnd<br/>montant <= quote-part conservee<br/>soutienCountOf decremente si delegation = 0
    STK->>ALZ: safeTransfer(Patron, amount)
    STK-->>Patron: Event SoutienReclaimed(Patron, Benef, amount)
    deactivate STK
```

### Séquence de Validation QR-Code (`ActionValidator`)
```mermaid
sequenceDiagram
    autonumber
    actor Member as Adherent
    actor Operator as Lieu / Mediateur (Operateur)
    participant AV as ActionValidator
    participant MC as MembershipCard
    participant MR as MembershipRegistry
    participant ALZ as Alize Token (ALZE)
    participant IRC as ResilienceIndex

    Member->>Operator: Presente QR Code signe EIP-712 (AccessRequest)
    Operator->>AV: validateAction(AccessRequest, signature)
    activate AV
    AV->>AV: Verifie deadline, nonce non consomme
    AV->>MR: isSupportedLocation(location)
    MR-->>AV: true
    AV->>MC: isValid(cardId)
    activate MC
    MC->>MR: isActive(holder)
    MR-->>MC: bool
    MC-->>AV: bool (valide)
    deactivate MC
    AV->>AV: SignatureChecker.isValidSignatureNow(...)

    Note over AV: Recompenses depuis la reserve (PAS de mint)
    AV->>ALZ: safeTransfer(Member, memberReward)
    AV->>ALZ: safeTransfer(venue, venueReward)
    AV->>ALZ: safeTransfer(Treasury, foundationReward)

    AV->>IRC: recordActivity(Member, serviceId, location)
    Note over IRC: 1ere activite => membre comptabilise<br/>dans les metriques de diversite
    AV-->>Operator: Event ActionValidated(...)
    deactivate AV
```

### Séquence de Certification d'Impact (Financeur)
```mermaid
sequenceDiagram
    autonumber
    actor Funder as Financeur (Entreprise/Fondation)
    participant TRE as AlizeTreasury
    participant ALZ as Alize Token (ALZE)
    participant IRC as ResilienceIndex
    participant CERT as ImpactCertificate
    actor Admin as Multisig (MODERATOR_ROLE)

    Funder->>TRE: contribute(amount)
    activate TRE
    TRE->>ALZ: transferFrom(Funder, Treasury, amount)
    Note over TRE: Enregistre contribution (montant, timestamp, cumul)
    TRE-->>Funder: Event ContributionReceived(...)
    deactivate TRE

    Note over IRC: En fin de periode
    Admin->>IRC: snapshot()
    IRC-->>Admin: snapshotId (piliers + compteurs par service figes)

    Admin->>CERT: mintCertificate(Funder, amount, snapshotId, uri)
    activate CERT
    CERT->>TRE: getContribution(Funder) (verification croisee)
    CERT-->>Funder: SBT ImpactCertificate emis
    deactivate CERT

    Note over Funder: Preuve publique verifiable:<br/>montant injecte + metriques d'activite de la periode
```

---

## 9. CATALOGUE DES CUSTOM ERRORS REQUISES

```solidity
// Erreurs d'identification et registre
error AlreadyRegistered(address account);
error NotRegistered(address account);
error MemberNotActive(address account);
error InvalidMemberType(MemberType provided);
error InvalidMemberStatus(MemberStatus provided);
error InvalidSponsor(address sponsor);
error SponsorshipCapReached(address sponsor, uint64 periodStart);
error InvalidFeeDistribution();
error InvalidFiatAmount(uint256 provided, uint256 expected);
error StaleOraclePrice(uint64 updatedAt, uint64 maxAge);

// Implantation geographique native multi-pays
error UnsupportedCountry(bytes2 countryCode);
error UnsupportedSubdivision(bytes2 countryCode, bytes3 subdivisionCode);
error SubdivisionRequired(bytes2 countryCode);
error UnexpectedSubdivision(bytes2 countryCode, bytes3 subdivisionCode);
error InvalidLocationHash(bytes32 provided, bytes32 expected);
error LocationMismatch(bytes32 expected, bytes32 provided);
error RealizationAlreadyRecorded(bytes32 realizationId);
error CouponGeoAttributionMissing(bytes32 couponId);

// Erreurs Portefeuille & Usine
error NotWalletOwner(address caller, address owner);
error WalletAlreadyInitialized();
error WalletCreationFailed();
error InsufficientUnlockedBalance(uint256 available, uint256 requested);
error FundsLocked(uint256 locked, uint64 unlockTimestamp);
error SpenderNotWhitelisted(address spender);

// Erreurs Cartes & Certificats
error SoulboundTokenNonTransferable();
error CardAlreadyIssued(address holder);
error InvalidCardId(uint256 tokenId);
error InvalidSnapshotId(uint256 snapshotId);
error ContributionMismatch(address funder, uint256 declared, uint256 recorded);

// Erreurs Staking
error InsufficientStakedBalance(uint256 staked, uint256 requested);
error InsufficientRewardReserve(uint256 available, uint256 requested);
error InvalidRewardRate();
error NotWalletOwnerForStakeFrom(address caller, address payer);

// Erreurs Soutien (staking delegue)
error MemberTypeNotSponsorable(MemberType provided);
error MemberTypeNotBoostable(MemberType provided);
error MemberTypeNotCouponTarget(MemberType provided);
error InvalidSoutienBeneficiary(address beneficiary);
error InvalidDonationShareBps(uint16 provided);
error SoutienBelowMinimum(uint256 provided, uint256 minimum);
error SoutienStillLocked(uint64 lockEnd, uint64 currentTimestamp);
error InsufficientSoutienBalance(uint256 available, uint256 requested);

// Erreurs Coupons de soutien
error InvalidCouponTarget(address target);
error CouponProjectNotOpen(bytes32 projectId);
error CouponProjectNotFound(bytes32 projectId);
error CouponAmountOutOfBounds(uint256 provided, uint256 minimum, uint256 maximum);
error CouponCapReached(address account, address target, uint64 periodStart);
error InvalidCouponDistribution();
error CouponPaymentAlreadyProcessed(bytes32 paymentRef);
error CouponEscrowNotReleasable(bytes32 projectId);
error SupportCouponsPaused();

// Erreurs Tresorerie & Budgets
error BudgetExceeded(bytes32 budgetKey, uint256 requested, uint256 remaining);
error BudgetPeriodExpired(bytes32 budgetKey, uint64 periodEnd);
error InvalidBudgetPeriod(uint64 periodStart, uint64 periodEnd);

// Erreurs Securite et Acces
error UnauthorizedCaller(address caller);
error ZeroAddressNotAllowed();
error DeadlineExpired(uint256 deadline, uint256 currentTimestamp);
error NonceAlreadyUsed(address signer, uint256 nonce);
error InvalidSignature();
```

---

## 10. EXIGENCES DE TESTS EN TYPESCRIPT (`test/`)

Rédiger des suites de tests complètes sous Hardhat / Ethers v6 avec vérification de 100 % des branches et revert par custom errors :

1. `test/TokenAndWallet.test.ts` :
   - Déploiement du token `Alize.sol` : supply exacte de 50 000 000 ALZE mintée vers `initialHolder`, **absence de toute fonction de mint** post-déploiement.
   - Initialisation de `WalletFactory` et déploiement d'`AlizeWallet` via clone EIP-1167 (clone + `initialize` dans la même transaction).
   - Tentative d'appel de `initialize` sur l'implémentation maîtresse (doit revert — `_disableInitializers`) et de réinitialisation frauduleuse d'un clone (`WalletAlreadyInitialized`).
   - Dépôt et retrait direct par le propriétaire du portefeuille.
   - Invariant P0 : retrait de fonds réussissant même lorsque le titulaire est marqué inactif.
   - Verrouillage de probation : `send` au-delà du solde non verrouillé revert avec `FundsLocked` ; retrait réussi après expiration de la probation.
   - `approveSpender` : revert `SpenderNotWhitelisted` si le spender n'est pas whitelisté dans la Factory ; succès après whitelisting.

2. `test/MembershipAndCard.test.ts` :
   - Flux nominal d'inscription `registerMember` avec attestation de paiement EIP-712 signée par la Fondation : conversion oracle €→ALZE, versement Trésorerie au Registry, déploiement atomique du wallet, mint de la carte, ventilation exacte (Fondation, adhérent verrouillé, collectivelyBoost staké ou retour Trésorerie), primes de parrainage versées au parrain **et** au filleul depuis `PARRAINAGE_BUDGET` (prime du filleul libre immédiatement, `memberShare` en probation).
   - Vérification du caractère Soulbound de `MembershipCard` (`transferFrom` → revert `SoulboundTokenNonTransferable`).
   - Attestations de paiement invalides : mauvaise signature → `InvalidSignature` ; `locationHash` non conforme → `InvalidLocationHash` ; nonce ou référence de paiement rejouée → `NonceAlreadyUsed` ; deadline dépassée → `DeadlineExpired` ; montant ≠ `registrationFeeEur` → `InvalidFiatAmount`.
   - Oracle de prix : prix obsolète (au-delà de `maxOracleStaleness`) → `StaleOraclePrice` ; montant ALZE calculé conforme au prix de marché mocké.
   - Tentatives d'adhésion avec parrain invalide : inactif, soi-même → `InvalidSponsor` ; plafond atteint → `SponsorshipCapReached` ; un parrain de **tout `MemberType`** est accepté sans approbation.
   - Budget adhésions ou budget parrainage épuisé → `BudgetExceeded`.
   - Attribution de statuts honorifiques (`FOUNDER`, `PATRON`…) par le `MODERATOR_ROLE` ; échec pour un appelant non autorisé.
   - Modification de statut et suspension avec préservation des avoirs du wallet.
   - Anti-Sybil : un membre inscrit mais sans activité n'apparaît pas dans les compteurs de diversité de l'IRC ; il y entre après une première `recordActivity`.
   - Enum `MemberType` : `ARTIST_RUN_SPACE` et `CONTEMPORARY_ART_NETWORK` sont présents en positions finales, sans réordonnancement ; tout type supérieur à 11 est rejeté.

3. `test/Staking.test.ts` :
   - `stake` depuis l'EOA et `stakeFrom` depuis l'`AlizeWallet` (avec `approveSpender`) ; `stakeFrom` revert `NotWalletOwnerForStakeFrom` si l'appelant n'est pas l'owner du wallet.
   - Comptabilité `rewardPerToken` O(1) sur plusieurs stakers et plusieurs périodes ; distribution bornée par la réserve (`InsufficientRewardReserve`).
   - Multiplicateur IRC appliqué aux récompenses.
   - Invariant P0 : `unstake` et `claimRewards` réussissent pour un membre suspendu.
   - Notification `recordEngagement` à l'IRC à chaque dépôt/retrait.

4. `test/ResilienceAndImpact.test.ts` :
   - Écriture réservée au `RECORDER_ROLE` (`onMemberActivated`, `onMemberLocationChanged`, `recordActivity`, `recordRealization`, `recordEngagement`, `recordDonation`, `recordCouponSupport`, `recordContribution`) ; revert `UnauthorizedCaller` sinon.
   - Score initial 5 000 BPS, bascule pending → comptabilisé à la première activité.
   - IRC et ICE restent strictement séparés : un coupon produit un événement IRC pour la cible et un événement ICE pour l'acheteur, sans addition croisée.
   - Les montants financiers de l'ICE sont plafonnés ; la diversité des soutiens de l'IRC est comptabilisée indépendamment du montant brut.
   - `snapshot()` : agrégats IRC et ICE figés, immuables, identifiés et versionnés ; revert `InvalidSnapshotId` sur consultation d'un instantané inexistant.
   - Émission d'un `ImpactCertificate` lié à une contribution réelle ; revert `ContributionMismatch` si le montant déclaré ne correspond pas à la contribution enregistrée.
   - Caractère Soulbound du certificat (`SoulboundTokenNonTransferable`).

5. `test/Treasury.test.ts` :
   - `setBudget` réservé à l'admin ; `fundRegistration` réservé au `REGISTRY_ROLE`.
   - `contribute` et `contributeFor` : enregistrement exact des montants et cumuls, événement `ContributionReceived`.
   - `fundRewardReserve` alimente `AlizeStaking` et `ActionValidator`.
   - Toutes les distributions échouent proprement lorsque les enveloppes sont épuisées — vérifier qu'**aucun mint** ne se substitue aux réserves.

6. `test/ActionValidator.test.ts` :
   - Validation nominale d'un QR EIP-712 signé (ECDSA) et via contrat ERC-1271.
   - Reverts : `DeadlineExpired`, `NonceAlreadyUsed`, `InvalidSignature`, carte invalide ou membre suspendu (`MemberNotActive`).
   - Récompenses versées depuis la réserve (membre, lieu, Trésorerie) ; revert `InsufficientRewardReserve` le cas échéant.
   - Première validation d'un membre → bascule dans les compteurs IRC.

7. `test/Soutien.test.ts` :
   - `soutenir` nominal : ALZE prélevés sur le souteneur, délégation comptabilisée avec sa quote-part (`delegations`, `delegatedStakeOf`), `soutienCountOf` incrémenté au premier soutien de ce souteneur uniquement. Cas limites de `donationShareBps` : 0 (prêt de staking pur), 5 000 (50/50), 10 000 (don différé intégral) ; revert `InvalidDonationShareBps` au-delà de 10 000.
   - Reverts : bénéficiaire de type non soutenable (`MemberTypeNotSponsorable`) ; auto-soutien ou bénéficiaire non enregistré/inactif (`InvalidSoutienBeneficiary`) ; montant sous le minimum (`SoutienBelowMinimum`).
   - Répartition des récompenses par quote-part : la quote-part fléchée est créditée au **soutenu** avec **son** multiplicateur IRC ; la quote-part conservée est créditée au **souteneur** avec **son** multiplicateur IRC — couvrir le cas où les deux multiplicateurs diffèrent.
   - Conversion à l'échéance : la quote-part de donation rejoint `ownStakedOf` du soutenu et devient unstakable par lui (invariant P0) ; la quote-part conservée demeure récupérable par le souteneur uniquement.
   - Le soutenu ne peut pas unstaker les parts déléguées non converties : `unstake` borné à `ownStakedOf` (`InsufficientStakedBalance`).
   - `reclaimSoutien` : revert `SoutienStillLocked` avant expiration du verrouillage ; après échéance, succès borné à la quote-part conservée (`InsufficientSoutienBalance` au-delà) ; décrément de `soutienCountOf` si la délégation retombe à zéro.
   - Configurabilité : `setSponsorableType` (ajout/retrait d'un type soutenable) réservé à l'admin.
   - `collectivelyBoost` : réservé au `REGISTRY_ROLE` (sinon `UnauthorizedCaller`) ; cibles acceptées `EXHIBITION_VENUE`, `ARTIST_RUN_SPACE`, `CONTEMPORARY_ART_NETWORK` ; cible `ARTIST` rejetée (`MemberTypeNotBoostable`) ; non soumis à `minSoutienAmount` ; le nouvel adhérent est le patron comptable (`delegations[nouvelAdherent][soutenu]`, `soutienCountOf` incrémenté) ; `donationShareBps` choisie par l'adhérent correctement appliquée.
   - Prime de générosité : bonus convexe sur le multiplicateur IRC du souteneur, croissant avec la quote-part de donation ; calcul sur les dons **nets** — neutralisation des délégations réciproques (A↔B) ; plafond par bénéficiaire unique ; plafond global (`generosityBonusCapBps`) ; vérifier que le bonus s'applique à toutes les positions du souteneur (stake propre + quotes-parts conservées).
   - Simulation des règles DAO de phase 2 via les vues : éligibilité d'un membre soutenable combinant stake propre et compensation par soutiens pendant `compensationPeriod` ; perte de la compensation après expiration ; exigence du stake intégral pour un type non soutenable.


8. `test/SupportCoupon.test.ts` :
   - Achat nominal vers un membre éligible : paiement attesté, conversion oracle, débit du `COUPON_BUDGET`, ventilation exacte `targetShare + couponBoostShare + foundationShare == 10_000`, transfert direct à la cible, appel `couponBoost`, événements IRC et ICE distincts.
   - Achat nominal vers un projet ouvert : part directe conservée en escrow ; déblocage par `MODERATOR_ROLE` ; refus de déblocage prématuré.
   - Cibles refusées : `MEMBER`, `INSTITUTIONAL_OPERATOR`, `PRIVATE_OPERATOR`, type inactif, projet fermé ou contrôlé par un type exclu.
   - Autosoutien membre et achat par le porteur de son propre projet rejetés.
   - Références de paiement rejouées rejetées (`CouponPaymentAlreadyProcessed`) ; oracle obsolète rejeté (`StaleOraclePrice`) ; budget insuffisant rejeté (`BudgetExceeded`).
   - Montants hors bornes et plafonds par acheteur/cible/période rejetés.
   - `couponBoost` : cible `ARTIST`, `CURATOR`, `JOURNALIST` ou `RESEARCHER` acceptée sans modifier la liste restreinte du `collectivelyBoost` d'adhésion ; l'acheteur est le patron comptable ; les cas `donationShareBps = 0`, `5_000` et `10_000` sont couverts.
   - Pause : les nouveaux achats sont rejetés (`SupportCouponsPaused`) sans bloquer les retraits déjà autorisés ni les unstakes existants.
   - Remboursement ou annulation : retrait correct des effets IRC et ICE, sans double comptabilisation.

9. `test/Geography.test.ts` :
   - **Référentiel multi-pays** : activation de `FR` et de plusieurs autres pays européens ; validation des subdivisions ISO configurées ; rejet des pays et codes inconnus ; codes non normalisés rejetés ; subdivision vide acceptée uniquement pour un pays configuré avec `requiresSubdivision == false`.
   - **France** : département obligatoire pour les onze `MemberType`, y compris cas `75`, `2A`, `2B` et outre-mer ; aucune substitution silencieuse à `FR` en cas de localisation absente.
   - **Adhésion** : `locationHash` valide requis dans `PaymentAttestation` ; hash ou signature modifiée rejeté ; stockage des champs à plat vérifié par le storage layout et absence de slot supplémentaire lorsque le packing le permet.
   - **Déménagement** : `setMemberLocation` réservé au rôle prévu ; transfert atomique des compteurs de stock, absence de double comptage et conservation des activités, contributions, coupons et périodes closes sur leur territoire d'origine.
   - **Actions** : modification du pays ou de la subdivision invalidant la signature EIP-712 ; correspondance avec `memberLocationOf(venue)` lorsque requise ; action hors site acceptée uniquement pour un `serviceId` autorisé ; rejet d'un `realizationId` rejoué avec `RealizationAlreadyRecorded`.
   - **Coupons** : acheteur et cible dans des territoires différents ; coupon vers un projet étranger ; conservation packée des deux attributions ; remboursement après déménagement ou désactivation d'un territoire retirant exactement les effets initiaux, sans double correction.
   - **IRC / ICE** : séparation stricte des agrégats ; cohérence des totaux territoriaux, nationaux et globaux ; scores géographiques calculés avec la version de formule de l'instantané ; immutabilité des périodes closes.
   - **Sécurité financière** : pays ou subdivision désactivé(e) sans effet sur `unstake`, `claimRewards`, retraits du wallet, récupération du principal et corrections de coupons.
   - **Gas et complexité** : première activité d'un territoire contre territoire déjà initialisé ; coupon avec une ou deux attributions ; déménagement ; coût de `snapshot()` indépendant du nombre de pays et subdivisions ; absence de boucle non bornée.

---

## 11. SCRIPT DE DÉPLOIEMENT SOUS HARDHAT (`scripts/deploy.ts`)

Rédiger le script de déploiement TypeScript sous Hardhat assurant le câblage complet. Constantes de départ : `TOTAL_SUPPLY = 50_000_000 ALZE` ; `YEAR1_REGISTRATION_BUDGET = 1_000_000 ALZE`. Le multisig d'administration (`ADMIN_MULTISIG`) est un **paramètre d'environnement**, jamais codé en dur.

Ordre de déploiement (respecter strictement les dépendances) :

1. Déploiement de l'implémentation maîtresse d'`AlizeWallet` (constructeur verrouillé par `_disableInitializers`).
2. Déploiement d'`Alize.sol` : `constructor(ADMIN_MULTISIG, ADMIN_MULTISIG)` — les 50 000 000 ALZE sont mintés vers le multisig.
3. Déploiement d'`AlizeTreasury.sol` (admin : multisig, token ALZE).
4. Déploiement de `WalletFactory.sol` (implémentation maîtresse, ALZE, admin multisig).
5. Déploiement de `ResilienceIndex.sol` (admin multisig) — déployé avant le Registry car celui-ci en dépend.
6. Déploiement de `MembershipCard.sol` (admin multisig).
7. Déploiement de `MembershipRegistry.sol` (Factory, Card, ALZE, Treasury, ResilienceIndex, admin multisig).
8. Déploiement d'`AlizeStaking.sol` (ALZE, ResilienceIndex, MembershipRegistry, admin multisig), le Registry servant à l'éligibilité des soutiens et à la résolution des implantations pour les notifications géographiques.
9. Déploiement d'`ImpactCertificate.sol` (ResilienceIndex, Treasury, admin multisig).
10. Déploiement d'`ActionValidator.sol` (ALZE, Card, Registry, ResilienceIndex, admin multisig).
11. Déploiement de `SupportCoupon.sol` (ALZE, Treasury, Registry, Staking, ResilienceIndex, oracle, admin multisig).

Câblage des rôles et adresses (étape d'initialisation) :

12. `MembershipCard.setRegistry(MembershipRegistry)` ; attribution de `ISSUER_ROLE` au Registry.
13. `WalletFactory` : attribution de `REGISTRY_ROLE` au Registry ; whitelisting d'`AlizeStaking` comme spender.
14. `ResilienceIndex` : attribution de `RECORDER_ROLE` au Registry, à `AlizeStaking`, à `ActionValidator` et à `SupportCoupon`.
15. `AlizeTreasury` : attribution de `REGISTRY_ROLE` au Registry et de `COUPON_ROLE` à `SupportCoupon` ; `AlizeStaking` : attribution de `COUPON_ROLE` à `SupportCoupon`.
16. Financement initial : le multisig transfère la supply à la Trésorerie ; `setBudget(REGISTRATION_BUDGET, 1_000_000 ALZE, année 1)` ; `setBudget(PARRAINAGE_BUDGET, …)` ; `setBudget(COUPON_BUDGET, …)` ; `fundRewardReserve(AlizeStaking, …)` ; `fundRewardReserve(ActionValidator, …)` ; configuration de `FeeConfig` (somme BPS == 10 000), `probationPeriod`, plafonds de parrainage, `parrainageBonusAmount`, oracle de prix (`setPriceOracle`, `maxOracleStaleness`, déviation maximale), clé de paiement de la Fondation (`setFoundationPaymentSigner`) et `rewardRate` du staking ; configuration du mécénat : types soutenables initiaux (`ARTIST`, `EXHIBITION_VENUE`, `ARTIST_RUN_SPACE`, `CONTEMPORARY_ART_NETWORK`, `CULTURAL_MEDIATOR`, `CURATOR`, `JOURNALIST`, `RESEARCHER`), types de `collectivelyBoost` (`EXHIBITION_VENUE`, `ARTIST_RUN_SPACE`, `CONTEMPORARY_ART_NETWORK`), `minSoutienAmount`, `soutienLockPeriod` ; configuration des coupons : types ciblables (`ARTIST`, `EXHIBITION_VENUE`, `ARTIST_RUN_SPACE`, `CONTEMPORARY_ART_NETWORK`, `CULTURAL_MEDIATOR`, `CURATOR`, `JOURNALIST`, `RESEARCHER`), `CouponFeeConfig` initial 7 500 / 1 500 / 1 000 BPS, bornes de montant, plafonds anti-abus et pause désactivée ; configuration de la prime de générosité (`generosityFactorK`, `generosityBonusCapBps`, `maxBeneficiaryShareBps`) ; configuration géographique initiale dans `MembershipRegistry` : `FR` avec `requiresSubdivision == true`, départements français (y compris Corse et outre-mer), autres pays européens retenus avec leurs subdivisions ISO 3166-2 et indicateurs `requiresSubdivision`, lots bornés et événements de référentiel ; configuration des règles de localisation par `serviceId` et des actions hors site autorisées ; la locale applicative `fr_FR` et le pays présélectionné `FR` sont des paramètres applicatifs, jamais une substitution on-chain ; configuration des piliers IRC et ICE (sommes BPS == 10 000) ; configuration des paramètres DAO de phase 2 : `minStakeForVote` par `MemberType` (valeurs initiales au minimum pour `EXHIBITION_VENUE`, `ARTIST_RUN_SPACE`, `CONTEMPORARY_ART_NETWORK` et `INSTITUTIONAL_OPERATOR`), `minSoutiensForCompensation`, `compensationPeriod` (18 mois).
17. Enregistrement de toutes les adresses déployées dans un fichier de sortie, et vérification des invariants de départ : supply totale == 50M détenue par la Trésorerie (hors dotations initiales), aucun rôle détenu par le déployeur EOA après transfert au multisig, whitelists et budgets effectifs, référentiel géographique multi-pays lisible et contrôlé par le multisig, aucune coordonnée GPS configurée, et `snapshot()` géographique indépendant du nombre de territoires.

---

## 12. INSTRUCTION D'EXÉCUTION IMMÉDIATE POUR L'AGENT

Exécute ce plan étape par étape en respectant scrupuleusement l'ordre défini (types → interfaces → token → trésorerie → wallet → membership → resilience → staking → service → tests → déploiement). Chaque fichier de contrat doit être compilé avec succès sans le moindre warning (`npx hardhat compile`) et couvert à 100 % par les tests TypeScript (`npx hardhat test`). Aucune dérogation aux invariants P0 n'est acceptée, quelle que soit la justification de commodité.

---

## 13. ANNEXE — DÉPENDANCES DOCUMENTAIRES

Les documents suivants doivent être présents dans le dépôt et font foi en cas d'ambiguïté résiduelle :

- `docs/01_ACTORS_AND_STATES.md` — taxonomie détaillée des 11 `MemberType`, 5 `MemberStatus`, implantation administrative obligatoire, critères de validation et représentation dans l'annuaire.
- `docs/02_ARCHITECTURE_ALIZE.md` — architecture globale, topologie des briques, coupons de soutien, séparation IRC / ICE et référentiel géographique natif multi-pays porté par `MembershipRegistry`.

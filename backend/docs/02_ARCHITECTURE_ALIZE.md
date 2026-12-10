# Architecture Alize Chain — géographie native, IRC et ICE

## 1. Choix d’architecture

Le projet retient la localisation native dans les contrats existants. Il n’existe aucun `GeographicRegistry` ni contrat géographique dédié.

| Contrat | Responsabilité géographique |
| --- | --- |
| `AlizeTypes` | `GeoLocation`, champs à plat du profil, attributions IRC/ICE des coupons et erreurs |
| `MembershipRegistry` | Référentiel pays/subdivisions, validation des adhésions et déménagements |
| `ActionValidator` | Localisation signée des actions et règles de correspondance avec le lieu |
| `AlizeStaking` | Résolution des implantations du souteneur et du bénéficiaire via le Registry |
| `SupportCoupon` | Capture des territoires IRC et ICE à l’allocation et corrections historiques |
| `ResilienceIndex` | Stocks, accumulateurs territoriaux/nationaux, scores et instantanés |

`Alize`, `AlizeWallet`, `WalletFactory`, `MembershipCard` et `AlizeTreasury` ne portent aucune logique de référentiel territorial.

## 2. Référentiel et canonicalité

Le Registry expose :

```solidity
mapping(bytes2 => bool) supportedCountries;
mapping(bytes2 => bool) subdivisionRequired;
mapping(bytes32 => bool) supportedLocations;
```

Une nouvelle opération exige un pays actif et une subdivision conforme. La désactivation concerne uniquement les nouvelles opérations. Elle ne réécrit pas les profils existants et ne bloque ni les corrections ni les flux financiers inconditionnels.

Le référentiel initial partagé par `scripts/deploy.ts` et `test/helpers.ts` couvre `FR`, `BE`, `DE`, `ES`, `IT`, `NL` et `PT`. `GEOGRAPHY_BATCH_SIZE` borne les lots de configuration entre 1 et 100. Cette borne concerne le script de déploiement ; les écritures on-chain restent unitaires et O(1).

`APP_LOCALE=fr_FR` et `APP_DEFAULT_COUNTRY=FR` sont exportés dans `deployments/<network>.json` pour l’application. Ils ne sont jamais utilisés comme localisation de substitution.

## 3. Adhésion et déménagement

`PaymentAttestation` inclut `locationHash`. L’inscription vérifie ce hash avant l’orchestration économique, puis enregistre les cinq octets géographiques à plat dans `MemberProfile`.

Lors d’un déménagement, `MembershipRegistry` appelle `ResilienceIndex.onMemberLocationChanged`. Seuls les stocks sont transférés : le stock total dans tous les cas et le stock comptabilisé lorsque le membre a déjà une activité. Les signaux historiques ne sont pas migrés.

## 4. Actions et réalisations

`AccessRequest` contient une `GeoLocation` EIP-712 imbriquée. Le type principal est encodé en premier, suivi du type référencé :

```text
AccessRequest(address member,uint256 cardId,uint256 serviceId,address venue,GeoLocation location,uint256 nonce,uint256 deadline)GeoLocation(bytes2 countryCode,bytes3 subdivisionCode)
```

La modification du pays ou de la subdivision après signature invalide donc le QR. Lorsque `request.venue` est un membre enregistré, le validateur compare la localisation signée à `memberLocationOf(venue)` selon `serviceLocationRules[serviceId]` :

- `venueMatchRequired=true` et `offSiteAllowed=false` : toute différence est rejetée ;
- `offSiteAllowed=true` : une action hors site est acceptée pour ce service ;
- `venueMatchRequired=false` : la correspondance est facultative.

Le service 1 est configuré avec correspondance obligatoire et hors-site interdit. `OFFSITE_SERVICE_IDS` et `VENUE_MATCH_OPTIONAL_IDS` configurent les exceptions au déploiement.

Une réalisation est identifiée par `realizationId`. Son territoire est enregistré à la première écriture ; tout rejeu est rejeté, même avec une autre localisation.

## 5. Coupons : séparation IRC et ICE

À chaque allocation, `SupportCoupon` fige deux implantations :

- IRC : profil du membre cible, ou lieu principal du projet pour une cible projet ;
- ICE : profil de l’acheteur.

`CouponGeoAttribution` conserve ces quatre champs dans un slot. Le contrat conserve également les montants plafonnés et les comptes nécessaires à une correction unitaire. `recordCouponSupport` alimente l’IRC sur le territoire de la cible ; `recordContribution` alimente l’ICE sur celui de l’acheteur. Le `couponBoost` produit en outre son engagement sur le territoire du souteneur, sans fusionner IRC et ICE.

`correctCouponImpact` utilise exclusivement les attributions capturées à l’allocation. Il ne relit pas le profil actuel et ne revalide pas le référentiel. La correction reste donc possible après déménagement ou désactivation. Une double correction est rejetée.

Pour un projet annulé, chaque coupon doit être corrigé unitairement avant `refundProjectEscrow`. Le remboursement ne parcourt jamais une liste d’acheteurs.

## 6. Agrégation et instantanés

`ResilienceIndex` maintient en écriture directe :

- des accumulateurs par période et `geoKey` ;
- des accumulateurs par période et `countryKey` ;
- les stocks territoriaux et nationaux des membres inscrits et comptabilisés ;
- les agrégats globaux et individuels historiques.

`snapshot()` clôt la période courante, copie les piliers globaux, les poids IRC/ICE et la version de formule, puis ouvre la période suivante. Les vues territoriales utilisent les poids copiés dans l’instantané demandé. Une modification ultérieure des poids ne change donc pas les scores des périodes closes.

Les corrections de coupons sont des contrepasses dans la période courante, sur les clés géographiques d’origine. Elles ne modifient jamais une période close. Les normalisations bornent les valeurs à zéro lorsqu’une contrepasse excède les signaux positifs d’une même période.

Aucune boucle ne porte sur les pays, subdivisions ou membres. Les seules itérations de calcul portent sur les tableaux fixes de six piliers IRC et quatre piliers ICE ; la validation d’une subdivision itère sur trois octets. La suite géographique mesure aussi la stabilité du gas de `snapshot()` lorsque les stocks augmentent.

## 7. Invariants financiers et de sécurité

- La supply ALZE est mintée une seule fois à 50 000 000 et aucune récompense n’est créée par mint ultérieur.
- Les fonctions financières concernées appliquent checks-effects-interactions et `nonReentrant`.
- Les fonds et récompenses proviennent de budgets et réserves préfinancés.
- La géographie ne bloque jamais `unstake`, `claimRewards`, `AlizeWallet.send`, `reclaimSoutien`, les retraits d’escrow autorisés ou les corrections de coupons.
- `ADMIN_MULTISIG`, `PRICE_ORACLE` et `FOUNDATION_PAYMENT_SIGNER` sont obligatoires au déploiement ; aucune adresse administrative n’est codée en dur.
- Le Registry du staking est une référence immuable fournie au constructeur.

## 8. Construction, tests et déploiement

Le compilateur est figé à Solidity `0.8.34`, avec l’EVM Cancun, l’optimiseur et `viaIR=false`. Le storage layout solc est inclus dans les artefacts `build-info`.

```bash
npm install
npx hardhat compile
npx hardhat test
```

Node.js 22 est recommandé pour la chaîne Hardhat/EDR. Les tests comprennent les suites historiques et `test/Geography.test.ts`, qui couvre le référentiel, les onze types de membres, le packing, les déménagements, les QR, les réalisations, les coupons transfrontaliers, les contrepasses, les instantanés, les retraits et la complexité.

Pour déployer, renseigner `.env` à partir de `.env.example`, puis exécuter :

```bash
npx hardhat run scripts/deploy.ts --network <network>
```

Le signataire doit être le multisig ou exécuter la configuration via un batch Safe. Le script vérifie la supply, les rôles, les réserves, le Registry immuable du staking et le référentiel géographique avant d’écrire le fichier de déploiement.


## Mise à jour v17.8.3 — mentions légales et factures émises

Cette version ne nécessite **aucune migration SQL**. Remplacez les fichiers de l'application par ceux de l'archive, puis dans l'application utilisez « Rechercher une mise à jour » ou rechargez après vidage du cache si nécessaire.

Dans **Entreprises**, complétez les champs RC et TP/Patente. Les champs ICE et adresse du client sont déjà présents dans **Clients**. Les nouvelles factures commerciales impriment ces informations.

À partir de cette version, les factures et avoirs émis sont conservés : leur suppression et leur modification directe sont désactivées. Pour corriger une facture, émettez un avoir lié, puis une nouvelle facture. L'historique des opérations est visible dans le détail du document. Les documents antérieurs à la mise à jour ne disposent pas rétroactivement d'un historique détaillé ; leurs données d'origine restent inchangées.

# Guide de lancement — Facturation v17.8.2

À suivre **dans l'ordre**, avant d'encaisser des clients. Chaque étape a un moyen de vérification.

## 1. Hébergement du site
1. Publier **le contenu de ce dossier** sur un hébergement statique en **HTTPS** (GitHub Pages, Netlify, Cloudflare Pages…). HTTPS est obligatoire (installation PWA, Web Crypto, service worker).
2. **En-têtes de sécurité** : sur Netlify / Cloudflare Pages, le fichier `_headers` est pris en compte automatiquement. Sur GitHub Pages (pas d'en-têtes personnalisés), la balise `<meta http-equiv="Content-Security-Policy">` de `index.html` applique la même politique.
3. Si vous changez de projet Supabase : modifier `SB_URL` et `SB_KEY` dans **`js/sb-auth.js`** uniquement (la CSP autorise tous les `*.supabase.co`) et `project_id` dans `supabase/config.toml`.
4. À chaque nouvelle version : changer `VERSION` dans `service-worker.js` et `APP_VERSION` dans `js/version.js` (sinon les clients gardent l'ancienne version en cache).

## 2. Base de données (Supabase > SQL Editor)
Exécuter **dans cet ordre**, chaque script affiche un contrôle en dernière ligne (le lire) :

| # | Fichier | Rôle |
|---|---------|------|
| 1 | `supabase-facturation.sql` | table de synchronisation |
| 2 | `subscriptions-facturation.sql` | abonnements, essai, demandes de paiement |
| 3 | `v17-1-securite-facturation.sql` | règles d'accès (RLS) strictes, justificatifs privés |
| 4 | `v17-2-limites-serveur-facturation.sql` | quotas et taille maximale côté serveur, coordonnées du support |
| 5 | `v17-3-trial-readonly.sql` | essai à quotas, lecture seule après l'essai, prix 99 / 999 DH |
| 6 | `v17-4-parametres-et-suppression-compte.sql` | paramètres administrables, durées, suppression de compte |
| 7 | `v17-5-gestion-suspension-abonnements.sql` | suspension / réactivation d'un abonnement |
| 8 | `v17-8-2-admin-clients-support.sql` | liste de tous les comptes (essai inclus) + accès sécurisé à leurs e-mails et états |

Puis, **une seule fois**, vous déclarer administrateur :
`insert into public.app_admins(user_id) select id from auth.users where email = 'VOTRE_EMAIL';`

Les coordonnées bancaires et les coordonnées du support (WhatsApp au format `2126XXXXXXXX`, e-mail et horaires) se règlent désormais directement depuis **Administration > Coordonnées de paiement et support**. Enregistrer le formulaire. Il n'est plus nécessaire de modifier `app_payment_settings` manuellement.

## 3. Fonction de suppression de compte
```bash
supabase login
supabase link --project-ref VOTRE_REF
supabase functions deploy delete-account
```
Elle utilise les variables serveur fournies par Supabase (`SUPABASE_SERVICE_ROLE_KEY` ne doit jamais apparaître dans un fichier du site). **Tester avec un compte de test**, jamais avec le compte administrateur.
Avant de la proposer à vos clients, vérifier dans Supabase que les tables `payment_requests`, `user_subscriptions`, `user_trials` se suppriment bien avec le compte (clé étrangère `on delete cascade`). Attention : si `payment_requests` est supprimée avec le compte, vos justificatifs d'encaissement disparaissent aussi : exportez-les régulièrement (Table Editor > Export CSV) pour votre comptabilité.

## 4. Réglages Supabase (Authentication)
- **Providers > Email** : activer **Confirm email** (sinon comptes et essais gratuits illimités).
- **URL Configuration** : *Site URL* = adresse publique de l'application, et la même dans *Redirect URLs* (lien « Mot de passe oublié »).
- **SMTP** : configurer un vrai service d'envoi (Brevo, Resend, Mailgun…). L'envoi par défaut de Supabase est très limité.
- **Email Templates** : traduire en français et mettre votre nom.
- **Plan** : Pro dès les premiers clients payants (sauvegardes quotidiennes, pas de mise en pause).

## 5. Tests de sécurité (compte de test NON administrateur)
Pour un compte hors essai : en tant qu'administrateur, mettre temporairement la durée d'essai à 0 heure (menu Abonnement).

```bash
URL="https://VOTRE-PROJET.supabase.co"
KEY="sb_publishable_..."          # SB_KEY de js/sb-auth.js
TOKEN=$(curl -s "$URL/auth/v1/token?grant_type=password" -H "apikey: $KEY" -H "Content-Type: application/json" \
  -d '{"email":"test@exemple.ma","password":"MOT_DE_PASSE"}' | python3 -c "import sys,json;print(json.load(sys.stdin)['access_token'])")
UID_TEST="UUID-DU-COMPTE-DE-TEST"
H=(-H "apikey: $KEY" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json")
```

| # | Test | Commande | Résultat attendu |
|---|------|----------|------------------|
| 1 | S'attribuer un abonnement | `curl -i -X POST "$URL/rest/v1/user_subscriptions" "${H[@]}" -d "{\"user_id\":\"$UID_TEST\",\"plan\":\"annual\",\"status\":\"active\",\"starts_at\":\"2026-01-01\",\"ends_at\":\"2099-01-01\"}"` | **401/403** |
| 2 | Prolonger son essai | `curl -i -X PATCH "$URL/rest/v1/user_trials?user_id=eq.$UID_TEST" "${H[@]}" -d '{"starts_at":"2099-01-01"}'` | **401/403** |
| 3 | Se déclarer administrateur | `curl -i -X POST "$URL/rest/v1/app_admins" "${H[@]}" -d "{\"user_id\":\"$UID_TEST\"}"` | **401/403** |
| 4 | Valider son propre paiement | `curl -i -X POST "$URL/rest/v1/rpc/approve_payment_request" "${H[@]}" -d '{"p_request_id":"00000000-0000-0000-0000-000000000000"}'` | « Accès administrateur requis » |
| 5 | Suspendre / réactiver un abonnement | `curl -i -X POST "$URL/rest/v1/rpc/set_user_subscription_status" "${H[@]}" -d "{\"p_user_id\":\"$UID_TEST\",\"p_status\":\"suspended\"}"` | « Accès administrateur requis » |
| 6 | Demande avec un faux montant | `curl -i -X POST "$URL/rest/v1/payment_requests" "${H[@]}" -d "{\"user_id\":\"$UID_TEST\",\"plan\":\"annual\",\"amount_dh\":1,\"payment_method\":\"bank_transfer\",\"proof_path\":\"$UID_TEST/x.png\",\"status\":\"pending\"}"` | **403** |
| 7 | Demande déjà « approved » | même commande, bon montant, `"status":"approved"` | **403** |
| 8 | Modifier le statut de sa demande | `curl -i -X PATCH "$URL/rest/v1/payment_requests?user_id=eq.$UID_TEST" "${H[@]}" -d '{"status":"approved"}'` | `[]` (0 ligne) ou **403** |
| 9 | Lire les demandes des autres | `curl -s "$URL/rest/v1/payment_requests?select=*" "${H[@]}"` | uniquement VOS demandes |
| 10 | Accès sans connexion | `curl -i "$URL/rest/v1/sync_facturation?select=*" -H "apikey: $KEY"` | **401/403** ou `[]` |
| 11 | Justificatif dans le dossier d'un autre | `curl -i -X POST "$URL/storage/v1/object/payment-proofs/AUTRE-UUID/x.png" -H "apikey: $KEY" -H "Authorization: Bearer $TOKEN" -H "Content-Type: image/png" --data-binary @x.png` | **403** |
| 12 | Supprimer sa ligne de synchronisation | `curl -i -X DELETE "$URL/rest/v1/sync_facturation?user_id=eq.$UID_TEST" "${H[@]}"` | **403** (droit retiré par v17-3) |
| 13 | Écrire dans le cloud après l'essai | POST/PATCH `sync_facturation` avec un `data` quelconque | « **Période d'essai terminée. Accès en lecture seule** » |
| 14 | Dépasser les quotas pendant l'essai | remettre l'essai en cours, envoyer un `data` dont `data.data.invoices` dépasse le quota | « **Limite de la période d'essai atteinte pour la synchronisation** » |
| 15 | Écrire avec un abonnement suspendu | suspendre l'abonnement (administrateur) puis écrire | « **Votre abonnement a été suspendu** » |

## 6. Tests fonctionnels (2 appareils réels : Android + iPhone, plus un PC)
- Création de compte, confirmation par e-mail, connexion, déconnexion, **mot de passe oublié** (le lien ouvre l'application et propose un nouveau mot de passe).
- **Hors ligne** : couper le réseau, créer une facture (autorisé jusqu'à 72 h après la dernière vérification), rétablir le réseau : la synchronisation reprend.
- Modification sur l'appareil A visible sur l'appareil B en quelques secondes ; suppression propagée.
- Génération en masse, PDF/ZIP, **aperçu sur Android**, partage WhatsApp, export comptable, relances d'impayés, les 4 modèles de facture.
- Abonnement : demande de paiement + reçu → validation par l'administrateur → « Abonné » ; suspension ; expiration → lecture seule + export JSON toujours possible.
- Suppression de compte (compte de test).
- Installation sur l'écran d'accueil (iPhone : Safari ; Android : Chrome) et mise à jour depuis la version précédente (les données locales sont conservées).

## 7. Avant de vendre (non technique)
- **Factures** : faire valider les modèles par un comptable (ICE, IF, RC / auto-entrepreneur, numérotation, TVA) et suivre l'évolution de la facturation électronique au Maroc.
- **Juridique** : CGV / conditions d'utilisation, politique de confidentialité, mentions légales, déclaration CNDP (loi 09-08). Faire relire par un juriste ; mettre les liens dans votre site de présentation.
- **Encaissement** : le virement est validé à la main — annoncer un délai de validation, émettre vos propres factures d'abonnement, tenir un registre des paiements.
- **Support** : renseigner WhatsApp / e-mail dans `app_payment_settings`, répondre dans le délai annoncé. Vous n'êtes plus averti par e-mail d'une nouvelle demande de paiement : consultez régulièrement l'écran d'administration (menu Abonnement).
- **Exploitation** : surveiller l'espace disque et les erreurs dans Supabase ; sauvegarder la base ; en cas de fuite de mot de passe administrateur, changer le mot de passe et vérifier la table `app_admins`.
- **Limites connues** : le contrôle des quotas dans le navigateur peut être contourné par un utilisateur technique (l'application fonctionne localement) ; ce qui est protégé côté serveur, c'est la copie cloud, la synchronisation multi-appareils et la sauvegarde.


## v17.8.4 — Numérotation centrale Supabase

1. Avant de publier les nouveaux fichiers, ouvrir Supabase > SQL Editor > New query.
2. Exécuter une seule fois `v17-8-4-numerotation-centralisee.sql`. Le script reprend les compteurs déjà présents dans les instantanés synchronisés `sync_facturation`.
3. Attendre le message Success.
4. Publier ensuite tous les fichiers du ZIP sur GitHub Pages.
5. Les créations de factures F, FC, avoirs AV et bons BL nécessitent désormais une connexion Supabase active et Internet au moment de réserver le numéro. En cas d'indisponibilité, le document n'est pas créé ; le numéro déjà réservé peut rester consommé, jamais réattribué.
6. Avant la mise en production, connecter et synchroniser tous les appareils existants afin que leurs compteurs historiques soient remontés. Ne pas créer de documents hors ligne pendant le basculement.

La fonction SQL réserve le numéro dans une transaction atomique, isolée par compte utilisateur, entreprise, série et mois. La clé publique de l'application ne peut pas lire ni modifier directement la table des séquences ; seul l'appel RPC authentifié est autorisé.


## Mise à jour v17.8.5 — Devis et acomptes

1. Dans Supabase > SQL Editor, exécuter une seule fois `v17-8-5-devis-acomptes.sql` après la migration de numérotation centrale v17.8.4. Cette migration étend les séries autorisées aux préfixes `DV` et `AC` sans supprimer les compteurs existants.
2. Publier le contenu du ZIP v17.8.5 sur GitHub Pages en remplaçant les fichiers de l'application. Ne pas supprimer ni réinitialiser les données IndexedDB ou les tables Supabase.
3. Recharger l'application et vérifier dans Aide que la section « Devis et acomptes » apparaît.
4. Effectuer un test avec une entreprise et un client de test : créer un devis, émettre un acompte, convertir le devis en facture et vérifier le PDF ainsi que le solde.

Les séries DV et AC sont réservées auprès de Supabase : une connexion Internet est donc requise pour créer ces documents. Les devis et factures d'acompte sont stockés dans le même espace synchronisé que les factures. Les devis et pièces d'acompte ne sont pas ajoutés une seconde fois au chiffre d'affaires des rapports ; la facture finale porte le montant de vente complet et les acomptes sont repris comme paiements. Faire valider le traitement comptable et fiscal final par votre comptable avant utilisation réelle.

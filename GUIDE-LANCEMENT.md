# Guide de lancement — Facturation v17

Liste à suivre **dans l'ordre** avant d'ouvrir l'application à des clients payants.

## 1. Base de données (Supabase > SQL Editor)
1. Déjà faits normalement : `supabase-facturation.sql`, `subscriptions-facturation-v13…`, `subscriptions-facturation.sql` (v14).
2. Exécuter **`v17-1-securite-facturation.sql`** puis **`v21-essai-24h-sans-free-plan.sql`** (ce dernier remplace l’ancien contrôle des quotas gratuits). (relançables sans danger).
3. Vous déclarer administrateur (une seule fois) :
   `insert into public.app_admins(user_id) select id from auth.users where email = 'VOTRE_EMAIL';`
4. Remplir **Table Editor > app_payment_settings** : titulaire, banque, RIB/IBAN, instructions, et le support (`support_whatsapp` au format 2126XXXXXXXX, `support_email`, `support_hours`).
5. Vérifier les tarifs, la durée d'essai et les quotas de la période d’essai dans l'application (menu Abonnement, en tant qu'administrateur).

## 2. Réglages Supabase (Authentication)
- **Providers > Email** : activer **Confirm email** (sinon chacun peut créer des comptes illimités et relancer des essais gratuits).
- **URL Configuration** : *Site URL* = l'adresse publique de l'application (ex. `https://votre-domaine.ma/`) et ajouter la même adresse dans *Redirect URLs* — indispensable pour le lien « Mot de passe oublié ».
- **SMTP** : configurer un vrai service d'envoi (Brevo, Resend, Mailgun…). L'envoi par défaut de Supabase est très limité (quelques e-mails par heure) : les confirmations et réinitialisations n'arriveraient pas à vos clients.
- Modèles d'e-mails (Email Templates) : les traduire en français et y mettre votre nom.
- Mot de passe : longueur minimale 8 (déjà imposée par l'application).
- **Plan** : prévoir le plan Pro dès les premiers clients payants (le plan gratuit met le projet en pause après inactivité et n'offre pas de sauvegardes quotidiennes).

## 3. Tests de sécurité (à faire avec un compte de test NON administrateur, hors essai)
Pour un compte hors essai : en tant qu'administrateur, mettre temporairement la durée d'essai à 0 heure.

```bash
URL="https://VOTRE-PROJET.supabase.co"          # adresse du projet (SB_URL dans js/sb-auth.js)
KEY="sb_publishable_..."                        # clé publique (SB_KEY dans js/sb-auth.js)
TOKEN=$(curl -s "$URL/auth/v1/token?grant_type=password" -H "apikey: $KEY" -H "Content-Type: application/json" \
  -d '{"email":"test@exemple.ma","password":"MOT_DE_PASSE"}' | python3 -c "import sys,json;print(json.load(sys.stdin)['access_token'])")
UID_TEST="UUID-DU-COMPTE-DE-TEST"
H=(-H "apikey: $KEY" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json")
```

| # | Test | Commande | Résultat attendu |
|---|------|----------|------------------|
| 1 | S'attribuer un abonnement | `curl -i -X POST "$URL/rest/v1/user_subscriptions" "${H[@]}" -d "{\"user_id\":\"$UID_TEST\",\"plan\":\"annual\",\"status\":\"active\",\"starts_at\":\"2026-01-01\",\"ends_at\":\"2099-01-01\"}"` | **401/403** (permission denied) |
| 2 | Prolonger son essai | `curl -i -X PATCH "$URL/rest/v1/user_trials?user_id=eq.$UID_TEST" "${H[@]}" -d '{"starts_at":"2099-01-01"}'` | **401/403** |
| 3 | Se déclarer administrateur | `curl -i -X POST "$URL/rest/v1/app_admins" "${H[@]}" -d "{\"user_id\":\"$UID_TEST\"}"` | **401/403** |
| 4 | Valider son propre paiement | `curl -i -X POST "$URL/rest/v1/rpc/approve_payment_request" "${H[@]}" -d '{"p_request_id":"00000000-0000-0000-0000-000000000000"}'` | erreur « Accès administrateur requis » |
| 5 | Demande avec un faux montant | `curl -i -X POST "$URL/rest/v1/payment_requests" "${H[@]}" -d "{\"user_id\":\"$UID_TEST\",\"plan\":\"annual\",\"amount_dh\":1,\"payment_method\":\"bank_transfer\",\"proof_path\":\"$UID_TEST/x.png\",\"status\":\"pending\"}"` | **403** (violates row-level security) |
| 6 | Demande déjà « approved » | même commande avec le bon montant mais `"status":"approved"` | **403** |
| 7 | Modifier le statut de sa demande | `curl -i -X PATCH "$URL/rest/v1/payment_requests?user_id=eq.$UID_TEST" "${H[@]}" -d '{"status":"approved"}'` | `[]` (0 ligne modifiée) ou **403** — jamais de ligne modifiée |
| 8 | Lire les demandes des autres | `curl -s "$URL/rest/v1/payment_requests?select=*" "${H[@]}"` | uniquement VOS demandes |
| 9 | Accès sans connexion | `curl -i "$URL/rest/v1/sync_facturation?select=*" -H "apikey: $KEY"` | **401/403** ou `[]` |
| 10 | Justificatif dans le dossier d'un autre | `curl -i -X POST "$URL/storage/v1/object/payment-proofs/AUTRE-UUID/x.png" -H "apikey: $KEY" -H "Authorization: Bearer $TOKEN" -H "Content-Type: image/png" --data-binary @x.png` | **403** |
| 11 | Dépasser le période d’essai par la synchro | envoyer (POST/PATCH `sync_facturation`) un `data` dont `data.data.invoices` contient plus de factures que le quota | erreur « **Limite du période d’essai atteinte pour la synchronisation** » |

Le test 11 se fait aussi dans l'application : avec un compte en période d’essai, ajouter des factures en modifiant le code (console du navigateur) puis lancer la synchronisation : le serveur refuse.

## 4. Tests fonctionnels (2 appareils réels : Android + iPhone, plus un PC)
- Création de compte, e-mail de confirmation, connexion, déconnexion.
- « Mot de passe oublié » : le lien ouvre l'application et propose un nouveau mot de passe ; connexion avec le nouveau.
- Mode avion : créer une facture hors ligne, rouvrir l'application, retrouver la connexion : la facture se synchronise.
- Modification sur l'appareil A visible sur l'appareil B en quelques secondes ; suppression propagée.
- Génération en masse, téléchargement PDF/ZIP, partage WhatsApp, export comptable, relances.
- Abonnement : demande de paiement avec reçu → validation en tant qu'administrateur → l'accès passe en « Abonné ».
- Installation sur l'écran d'accueil (iPhone : Safari ; Android : Chrome) et mise à jour de version.

## 5. À faire avant de vendre (non techniques)
- **Factures** : faire valider les modèles de facture par un comptable (mentions obligatoires ICE, IF, RC/auto-entrepreneur, numérotation, TVA) et suivre l'évolution de la facturation électronique au Maroc.
- **Juridique** : CGV/conditions d'utilisation, politique de confidentialité, mentions légales ; déclaration CNDP (loi 09-08) pour le traitement de données personnelles. Faire relire par un juriste.
- **Paiements** : le virement est validé à la main : prévoir un délai de réponse annoncé et un processus de facturation de vos propres abonnements.
- **Support** : renseigner WhatsApp/e-mail dans `app_payment_settings` ; répondre sous un délai annoncé.
- **Suivi** : surveiller l'espace disque et les erreurs dans Supabase ; sauvegarder régulièrement la base (plan Pro).
- **Limites connues** : les quotas du période d’essai comptent les éléments présents (supprimer puis recréer des factures contourne le quota local) ; l'application reste utilisable hors synchronisation sans abonnement : c'est la copie cloud, le multi-appareils et la sauvegarde qui sont protégés côté serveur.

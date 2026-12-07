// Page « Aide » : démarrage guidé, questions fréquentes (avec recherche), diagnostic et contact du support.
import * as db from './database.js';
import { esc, toast } from './ui.js';
import { APP_VERSION } from './version.js';
import { getAccess } from './plan-limits.js';
import { readCfg, accessToken, SB_URL, SB_KEY } from './sb-auth.js';
import { getSbStatus, sbConnected, sbEmail } from './supabase-sync.js';
import { waNumber } from './invoice-logic.js';

const SUPPORT_CACHE = 'facturationSupport';
// Coordonnées du support : saisies par l'administrateur dans Supabase (table app_payment_settings : support_whatsapp, support_email, support_hours).
async function loadSupport() {
  try {
    if (readCfg().refresh) {
      const r = await fetch(`${SB_URL}/rest/v1/app_payment_settings?select=support_whatsapp,support_email,support_hours&id=eq.true&limit=1`, { headers: { apikey: SB_KEY, Authorization: 'Bearer ' + await accessToken() }, cache: 'no-store' });
      if (r.ok) { const s = (await r.json())[0] || {}; localStorage.setItem(SUPPORT_CACHE, JSON.stringify(s)); return s; }
    }
  } catch {}
  try { return JSON.parse(localStorage.getItem(SUPPORT_CACHE)) || {}; } catch { return {}; }
}

const L = (n, one, many) => `${n} ${n > 1 ? many : one}`;
function sections(cfg) {
  const lim = cfg.limits || {}, trial = Number(cfg.trial_hours ?? 24);
  const trialTxt = trial % 24 === 0 && trial >= 24 ? L(trial / 24, 'jour', 'jours') : L(trial, 'heure', 'heures');
  return [
    ['Premiers pas', `<ol><li><b>Entreprises</b> : ajoutez l'entreprise qui émet les factures (nom, ICE, identifiant fiscal, adresse…). Choisissez son statut : Entreprise ou Auto-entrepreneur. Pour un auto-entrepreneur relevant du régime, la TVA est automatiquement désactivée sur les devis et factures ; aucune TVA n'est collectée ni récupérée.</li>
      <li><b>Clients</b> : ajoutez vos clients (nom, ICE, adresse, téléphone pour WhatsApp, e-mail).</li>
      <li><b>Groupes</b> : un groupe relie une entreprise et un client à une prestation récurrente (description, montant). Il sert à générer les factures du mois en quelques clics.</li>
      <li><b>Génération</b> : créez une facture (individuelle) ou toutes celles d'un mois (en masse), ou une <b>facture commerciale</b> avec des articles.</li></ol>
      <p>Astuce : commencez par le menu <b>Paramètres</b> pour choisir la ville, le délai de paiement et ajouter votre logo.</p>`],
    ['Créer des factures', `<p><b>Génération individuelle</b> : choisissez l'entreprise, le groupe, le mois et la date de facture, puis validez.</p>
      <p><b>Génération en masse</b> : cochez les entreprises et les groupes, choisissez le mois de départ et le nombre de mois, puis <b>Calculer le récapitulatif</b>. Vérifiez le tableau (à créer, doublons ignorés, total par entreprise), puis validez. Rien n'est créé avant votre validation, et une facture déjà créée pour la même période n'est jamais créée deux fois.</p>
      <p>Ensuite, <b>Tout télécharger</b> donne un seul PDF classé par entreprise, ou un ZIP avec un PDF par entreprise.</p>
      <p><b>Facture commerciale</b> : lignes d'articles (quantité, prix, TVA), logo, échéance. Elle met à jour le stock des articles utilisés. Le statut Auto-entrepreneur force automatiquement la TVA à non applicable ; pour une entreprise, choisissez la TVA selon le régime de l'opération.</p>`],
    ['Devis et acomptes', `<p>À la création d’un devis, choisissez <b>Réel</b> pour une pièce officielle ou <b>Test</b> pour un essai. Les acomptes et la facture finale héritent automatiquement du mode du devis. Les documents de test portent la mention TEST sur le PDF, ne peuvent pas être marqués comme envoyés ni partagés directement, et une conversion de test ne modifie pas le stock. Depuis la liste des devis, « Nettoyer (test) » supprime le devis et toute sa chaîne (acomptes et facture finale) après confirmation renforcée. Cette action est réservée aux documents d’essai non transmis à un client ; les numéros restent définitivement réservés. Pour une facture commerciale créée directement, choisissez également Réel ou Test. Les documents réels ne sont jamais supprimables par cette fonction.</p><p>Le bouton <b>Supprimer</b> est disponible uniquement pour un devis non converti et sans facture d'acompte liée. Confirmez l'action ; le numéro supprimé n'est jamais réutilisé.</p><p>Ouvrez le menu <b>Devis & acomptes</b> puis « Nouveau devis ». Choisissez l’entreprise, le client, la date, la validité et la TVA. Dans chaque ligne, sélectionnez un article du catalogue pour remplir automatiquement la désignation, le prix HT et la TVA ; le stock disponible est affiché. Vous pouvez aussi choisir « Article libre » pour une prestation hors catalogue. Le devis reçoit un numéro centralisé de série <b>DV</b> et peut être consulté ou partagé en PDF.</p><ul><li><b>Facture d’acompte</b> : depuis un devis non converti, choisissez « Acompte », indiquez le pourcentage du montant total, la date et le mode d’encaissement. Une pièce distincte de série <b>AC</b> est émise. Le cumul des acomptes ne peut pas dépasser 100 % du devis.</li><li><b>Convertir en facture</b> : reprend automatiquement le client, les articles, les prix et la TVA. Les factures d’acompte sont reprises comme paiements sur la facture finale et déduites du net à encaisser. La sélection d’un article dans un devis ne modifie jamais le stock : la sortie est effectuée uniquement à la conversion en facture, si l’option de sortie de stock est cochée.</li><li>Le devis reste conservé avec le numéro de la facture issue de sa conversion. Les devis et factures d’acompte ne sont pas comptabilisés une seconde fois dans le chiffre d’affaires des rapports.</li><li><b>Nettoyer une chaîne de test :</b> depuis la liste des devis, utilisez « Supprimer le test » ou « Classer test + supprimer » sur un ancien devis sans type. La confirmation renforcée supprime le devis, ses acomptes et la facture finale liée. Toute pièce marquée Réel est protégée. Les sorties de stock historiques éventuelles sont compensées avant suppression ; les numéros ne sont jamais réutilisés.</li></ul><p><b>Important :</b> la réservation des numéros nécessite Internet et la migration SQL de numérotation des séries DV et AC. Un numéro réservé n’est jamais réutilisé. Vérifiez les taux de TVA et les mentions avec votre comptable avant émission.</p>`],
    ['Historique, paiements et avoirs', `<p>L'<b>Historique</b> liste toutes vos factures : filtres (entreprise, client, mois, statut, envoi), pages, sélection multiple.</p>
      <ul><li><b>Consulter / Partager</b> : ouvre le PDF ou l'envoie directement par WhatsApp, e-mail… (sur téléphone).</li>
      <li><b>Paiements</b> : bouton <i>Paiements</i> puis « Ajouter le paiement » (montant, date, mode, référence) ; <i>Solder</i> règle le reste en un clic. Les paiements partiels sont gérés.</li>
      <li><b>Avoir</b> : « Plus… » sur la facture puis « Créer un avoir » (le motif est obligatoire). L'avoir vient en déduction du chiffre d'affaires.</li>
      <li><b>Modifier la facture</b> et <b>Télécharger le PDF</b> sont aussi dans « Plus… ».</li>
      <li><b>Envoyée</b> : une facture partagée est marquée « envoyée ». Vous pouvez aussi la marquer à la main ou en groupe.</li>
      <li><b>Assembler en un PDF</b> : regroupe la sélection (ou tout le filtre) en un seul fichier classé par entreprise, date et numéro.</li><li><b>Sur téléphone :</b> les boutons Consulter, Partager, Paiements et Plus sont regroupés dans la dernière colonne fixe et disposés sur plusieurs lignes. Si nécessaire, faites défiler le tableau horizontalement ; la colonne des actions reste accessible à droite.</li></ul>`],
    ['Relances d\'impayés', `<p>Bouton <b>Relancer les clients</b> (tableau de bord) ou « Relances impayés » (historique, rapports) : un message par client avec toutes ses factures en retard, prêt à envoyer par WhatsApp, e-mail, ou à copier. Le modèle du message est modifiable, et la date de la dernière relance est mémorisée.</p>`],
    ['Bons de livraison et stock', `<p><b>Bons de livraison</b> : créez un bon pour un client, puis « Facturer » pour le transformer en facture.</p>
      <p><b>Stock</b> : articles, mouvements <i>Entrée</i> / <i>Sortie</i>, <i>Inventaire</i> (comptage et correction), <i>Historique</i> des mouvements. Vous pouvez importer vos articles depuis Excel/CSV (téléchargez d'abord le <i>Modèle d'import</i>) et exporter en CSV.</p>`],
    ['Comptabilité — Journaux et écritures', `<p>Le menu <b>Comptabilité</b> affiche le journal des ventes réelles et la synthèse de TVA collectée. Les documents <b>Test</b>, devis, bons de livraison et factures d'acompte sont exclus.</p><p><b>Journal des écritures :</b> les factures réelles et les avoirs admissibles génèrent automatiquement un brouillon en partie double. Le brouillon débite le compte client (3421), crédite le compte de ventes sélectionné et, si nécessaire, le compte de TVA facturée (4455). Un avoir inverse le sens des écritures. Les brouillons sont recalculés si la facture source change. Vérifiez d'abord les comptes proposés selon votre activité (marchandises ou prestations), puis cliquez sur <b>Valider</b> après contrôle de l'équilibre Débit = Crédit. Une écriture validée n'est plus modifiée automatiquement. L'export CSV détaille chaque ligne comptable.</p><p><b>Limites de cette étape :</b> le plan affiché est un extrait de comptes PCGE/CGNC, pas une nomenclature exhaustive. Les paiements ajoutés dans Historique > Paiements génèrent automatiquement un brouillon de règlement : débit caisse (espèces) ou banque (virement), crédit clients (3421). Chaque paiement partiel produit sa propre écriture ; le paiement du solde produit une écriture complémentaire. Les comptes de caisse, banque, chèques et effets sont configurables dans le module. La suppression d'un paiement retire son brouillon non validé ; une écriture déjà validée reste conservée pour préserver la piste d'audit. <b>Règlements clients :</b> dans Comptabilité, la liste des factures non soldées permet d’ouvrir directement Paiements pour ajouter un règlement partiel ou solder le reste. Chaque paiement crée son brouillon comptable. <b>Achats & fournisseurs :</b> ajoutez d’abord vos fournisseurs, puis enregistrez chaque facture d’achat avec l’entreprise, la date, le numéro, la catégorie, le HT et le taux de TVA. Le module calcule la TVA et le TTC. Le bouton Règlements permet d’enregistrer plusieurs paiements et de suivre le reste dû. Les achats créent une écriture au journal AC : débit charge/immobilisation et TVA récupérable, crédit fournisseurs (4411). Les règlements débitent fournisseurs et créditent caisse/banque selon le mode. Exportez le journal des achats en CSV. Une facture d’achat ayant des règlements ne peut pas être supprimée depuis ce module afin de préserver la piste d’audit. <b>Attention :</b> ces comptes sont des propositions de démarrage à faire confirmer par votre comptable selon l’activité et le régime TVA. Le rapprochement bancaire, la clôture, le grand livre complet et la balance ne sont pas encore automatisés. Les écritures générées doivent être contrôlées par votre comptable avant usage officiel.</p>`],
    ['Rapports et export comptable', `<p><b>Rapports</b> : chiffre d'affaires par mois, TVA collectée, impayés, avec export CSV. L'<b>Export comptable mensuel</b> produit un ZIP prêt pour votre comptable (journal, TVA, impayés et PDF par entreprise). Un rappel apparaît au début du mois sur le tableau de bord.</p>`],
    ['Sauvegarde et synchronisation', `<p><b>Important :</b> vos données sont enregistrées <b>sur votre appareil</b>. Pour ne rien perdre (téléphone perdu, cache effacé), activez au moins une protection :</p>
      <ul><li><b>Synchronisation temps réel</b> (Sauvegarde > Synchronisation) : connectez-vous avec votre compte ; vos données sont copiées sur le serveur et se mettent à jour sur tous vos appareils en quelques secondes. Fonctionne aussi hors ligne : l'envoi se fait au retour d'Internet.</li>
      <li><b>Sauvegarde GitHub</b> (optionnelle) : copie automatique dans votre dépôt privé.</li>
      <li><b>Export JSON</b> : « Exporter tout en JSON » pour garder un fichier ; « Importer un fichier JSON » pour restaurer. Après une restauration, « Annuler la dernière restauration » est possible.</li></ul>
      <p>Changement de téléphone : installez l'application, connectez-vous avec le même compte, vos données reviennent automatiquement.</p>`],
    ['Compte et mot de passe', `<p><b>Créer un compte</b> : Sauvegarde > Synchronisation > « Créer mon compte ». Si un e-mail de confirmation est demandé, cliquez sur le lien puis connectez-vous.</p>
      <p><b>Mot de passe oublié</b> : sur l'écran de connexion, saisissez votre e-mail puis « Mot de passe oublié ? ». Ouvrez le lien reçu (pensez aux courriers indésirables) et choisissez un nouveau mot de passe.</p>
      <p><b>Supprimer mon compte et mes données</b> : menu Abonnement > « Zone dangereuse — Supprimer mon compte ». Le compte, l'abonnement et la copie cloud sont effacés ; vos données restent sur cet appareil.</p>`],
    ['Abonnement et paiement', `<p><b>Essai</b> de ${trialTxt} à la création du compte, avec des quotas limités : ${L(Number(lim.invoices ?? 0), 'facture', 'factures')}, ${L(Number(lim.delivery ?? 0), 'bon de livraison', 'bons de livraison')}, ${L(Number(lim.credit_notes ?? 0), 'avoir', 'avoirs')}, ${L(Number(lim.stock ?? 0), 'article en stock', 'articles en stock')}, ${L(Number(lim.clients ?? 0), 'client', 'clients')} et ${L(Number(lim.companies ?? 0), 'entreprise', 'entreprises')}.</p>
      <p><b>Après l’essai</b> : accès en lecture seule. Vous pouvez consulter et exporter vos données, mais la création, la modification, la suppression et la restauration sont bloquées jusqu’à l’activation d’un abonnement.</p>
      <p><b>S'abonner</b> : menu <i>Abonnement</i> : formule mensuelle (${Number(cfg.monthly_price)} DH) ou annuelle (${Number(cfg.annual_price)} DH), virement sur le compte indiqué, puis envoi de la photo du reçu. L'accès est activé après vérification (en général sous 24 h ouvrées). Vos données restent toujours accessibles.</p>`],
    ['Installer l\'application', `<ul><li><b>iPhone / iPad</b> : ouvrez le site dans <b>Safari</b> > bouton Partager > « Sur l'écran d'accueil ».</li>
      <li><b>Android</b> : dans <b>Chrome</b> > menu ⋮ > « Installer l'application » (ou « Ajouter à l'écran d'accueil »).</li>
      <li><b>Ordinateur</b> : dans Chrome ou Edge, cliquez sur l'icône d'installation à droite de la barre d'adresse.</li></ul>
      <p><b>Mise à jour</b> : quand une nouvelle version existe, une bannière « Mettre à jour » apparaît ; sinon Paramètres > « Rechercher une mise à jour ». En dernier recours : « Réinitialiser le cache de l'application » (vos données ne sont pas effacées).</p>`],
    ['Verrouillage par code PIN', `<p>Paramètres > « Verrouillage par code PIN » : code de 4 à 6 chiffres propre à l'appareil, demandé quand vous revenez dans l'application. Il protège l'écran mais ne chiffre pas les données. Code oublié : saisissez le mot de passe de votre compte pour le réinitialiser.</p>`],
    ['Dépannage', `<ul><li><b>« Limite du forfait gratuit atteinte »</b> : vous avez atteint le quota. Supprimez des éléments inutiles ou passez à un abonnement.</li>
      <li><b>La synchronisation affiche une erreur</b> : vérifiez Internet et que vous êtes bien connecté (Sauvegarde > Synchronisation), puis « Synchroniser maintenant ». Si le message parle d'une limite, voir ci-dessus.</li>
      <li><b>Pas d'e-mail de réinitialisation</b> : regardez les courriers indésirables, attendez quelques minutes, vérifiez l'adresse saisie.</li>
      <li><b>Hors ligne</b> : vous pouvez continuer à travailler jusqu'à 72 h après votre dernière connexion ; la synchronisation reprend toute seule au retour d'Internet. Au-delà, reconnectez-vous une fois à Internet.</li>
      <li><b>Le PDF ne s'ouvre pas sur iPhone</b> : utilisez le bouton Partager et choisissez « Enregistrer dans Fichiers ».</li>
      <li><b>Un écran semble figé ou à moitié chargé</b> : fermez puis rouvrez l'application, ou Paramètres > « Rechercher une mise à jour ».</li></ul>`],
    ['Confidentialité de vos données', `<p>Vos factures, clients et stocks sont stockés sur votre appareil. Si vous activez la synchronisation, une copie est conservée sur le serveur, accessible uniquement avec votre compte. Vous pouvez tout supprimer à tout moment en supprimant votre compte (menu Abonnement).</p>`],
  ];
}

export async function renderHelp(root) {
  root.innerHTML = '<div class="card"><h3>Aide</h3><p>Chargement…</p></div>';
  const [access, ent, cli, grp, inv, support] = await Promise.all([getAccess(), db.getAll('entrepreneurs'), db.getAll('clients'), db.getAll('groups'), db.getAll('invoices'), loadSupport()]);
  if (!root.isConnected) return;
  const plan = access.admin ? 'Administrateur' : access.paid ? `Abonné jusqu'au ${new Date(access.subscription.ends_at).toLocaleDateString('fr-FR')}` : access.trial ? `Essai limité jusqu'au ${new Date(access.trial.ends_at).toLocaleString('fr-FR')}` : access.logged ? 'Lecture seule — essai terminé ou non disponible' : 'Non connecté';
  const sb = getSbStatus();
  const diag = () => [`Facturation ${APP_VERSION}`, `Compte : ${sbEmail() || 'non connecté'}`, `Forfait : ${plan}`, `Réseau : ${navigator.onLine ? 'en ligne' : 'hors ligne'}`, `Synchronisation : ${sbConnected() ? sb.state + (sb.msg ? ' (' + sb.msg + ')' : '') : 'désactivée'}`, `Données : ${ent.length} entreprise(s), ${cli.length} client(s), ${grp.length} groupe(s), ${inv.length} document(s)`, `Appareil : ${navigator.userAgent}`, `Date : ${new Date().toLocaleString('fr-FR')}`].join('\n');

  const step = (ok, label, href) => `<li style="list-style:none;margin:6px 0"><a href="${href}" style="text-decoration:none;color:inherit"><span aria-hidden="true" style="display:inline-block;width:22px">${ok ? '✅' : '⬜'}</span>${label}</a></li>`;
  const done = [ent.length, cli.length, grp.length, inv.length].filter(Boolean).length;
  const sec = sections(access.config);
  const wa = waNumber(support.support_whatsapp || ''), mail = support.support_email || '';

  root.innerHTML = `<div class="card"><h3>Pour bien démarrer <small style="font-weight:400;color:var(--muted)">(${done}/4)</small></h3>
      <ul style="padding:0;margin:0">${step(ent.length, 'Ajouter une entreprise', '#entrepreneurs')}${step(cli.length, 'Ajouter un client', '#clients')}${step(grp.length, 'Créer un groupe (prestation récurrente)', '#groupes')}${step(inv.length, 'Générer votre première facture', '#generer')}</ul></div>
    <div class="card faq"><h3>Questions fréquentes</h3>
      <input id="hq" type="search" placeholder="Rechercher dans l'aide (ex. paiement, avoir, sauvegarde)…" aria-label="Rechercher dans l'aide" autocomplete="off">
      <div id="hl" style="margin-top:10px">${sec.map(([t, b], i) => `<details data-i="${i}"><summary>${esc(t)}</summary><div class="faq-b">${b}</div></details>`).join('')}</div>
      <p class="empty" id="hnone" hidden>Aucun résultat. Essayez un autre mot, ou contactez le support ci-dessous.</p></div>
    <div class="card"><h3>Besoin d'aide ?</h3>
      <p style="margin-top:0">${support.support_hours ? esc(support.support_hours) : 'Décrivez votre problème : le message contient automatiquement les informations utiles (version, forfait, état de la synchronisation).'}</p>
      <div class="bar">${wa ? '<button class="btn p" id="hwa">Écrire sur WhatsApp</button>' : ''}${mail ? '<button class="btn p" id="hml">Écrire par e-mail</button>' : ''}<button class="btn" id="hcp">Copier les informations de diagnostic</button></div>
      ${wa || mail ? '' : '<p class="warn" style="margin-bottom:0">Les coordonnées du support ne sont pas encore renseignées.</p>'}
      <details style="margin-top:10px"><summary>Voir les informations de diagnostic</summary><pre id="hdg" style="white-space:pre-wrap;font-size:12px;background:var(--bg);padding:10px;border-radius:8px;margin:8px 0 0"></pre></details>
      <p style="color:var(--muted);font-size:12px;margin:10px 0 0">Version ${esc(APP_VERSION)} · ${esc(plan)}</p></div>`;

  const $ = id => root.querySelector('#' + id); $('hdg').textContent = diag();
  const text = () => `Bonjour, j'ai besoin d'aide avec l'application Facturation.\n\nMon problème : \n\n--- Informations ---\n${diag()}`;
  if ($('hwa')) $('hwa').onclick = () => window.open(`https://wa.me/${wa}?text=${encodeURIComponent(text())}`, '_blank', 'noopener');
  if ($('hml')) $('hml').onclick = () => { location.href = `mailto:${mail}?subject=${encodeURIComponent('Aide Facturation ' + APP_VERSION)}&body=${encodeURIComponent(text())}`; };
  $('hcp').onclick = async () => { try { await navigator.clipboard.writeText(diag()); toast('Informations copiées.'); } catch { toast('Copie impossible : sélectionnez le texte dans « Voir les informations ».', true); } };

  // Recherche : n'affiche que les sections qui contiennent tous les mots saisis
  const plain = sec.map(([t, b]) => (t + ' ' + b.replace(/<[^>]+>/g, ' ')).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
  $('hq').oninput = () => {
    const q = $('hq').value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/\s+/).filter(Boolean); let n = 0;
    root.querySelectorAll('#hl details').forEach(d => { const ok = q.every(w => plain[+d.dataset.i].includes(w)); d.hidden = !ok; d.open = !!q.length && ok; if (ok) n++; });
    $('hnone').hidden = n > 0;
  };
}

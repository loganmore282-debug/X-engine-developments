const { T, FR, M, ic, fic, doc, inner, seg, kv, tile, cc, phoneNo } = require('./lib');

const countrySheet = (open) => `<div class="backdrop ${open ? 'show' : ''}"></div>
<section class="sheet ${open ? 'show' : ''}" id="country" role="dialog" aria-modal="true"><div class="grab"></div><h3>${T('Select country', 'Choisir le pays')}</h3>
<label class="input" style="margin-top:12px">${ic('search')}<input type="search" placeholder="${T('Search country or code', 'Rechercher un pays ou un indicatif')}"></label>
<div class="sheet-list">
 <button class="it ${FR() ? '' : 'on'}" data-pickcountry data-flag="../art/flag-ug.svg" data-dial="+256"><img src="../art/flag-ug.svg" alt=""><b>Uganda</b><span>+256</span></button>
 <button class="it ${FR() ? 'on' : ''}" data-pickcountry data-flag="../art/flag-ci.svg" data-dial="+225"><img src="../art/flag-ci.svg" alt=""><b>${T('Ivory Coast', "Côte d'Ivoire")}</b><span>+225</span></button>
</div></section>`;

const phoneField = (label = T('Phone number', 'Numéro de téléphone')) => `<div class="field"><label>${label}</label><div class="input"><button type="button" class="cc-btn" data-open="country" aria-label="${T('Country', 'Pays')}"><img data-cc-flag src="../art/${cc().flag}" alt=""><span data-cc-dial>${cc().dial}</span>${ic('chevron-down')}</button><input type="tel" inputmode="tel" placeholder="${FR() ? '07 48 31 92 56' : '771 234 567'}" value="${FR() ? '07 48 31 92 56' : '771 234 567'}" autocomplete="tel-national"></div></div>`;
const pwField = (label, ph = '••••••••', val = '') => `<div class="field"><label>${label}</label><div class="input">${ic('lock')}<input type="password" placeholder="${ph}" value="${val}"><button type="button" class="eye" data-pw aria-label="${T('Show password', 'Afficher le mot de passe')}">${ic('eye')}</button></div></div>`;

function authShell(name, title, h1, sub, inside, { country = false, nav = false } = {}) {
  return doc({
    name, title, noSwirl: true, theme: '#3d2113', overlays: country ? countrySheet(country === 'open') : '',
    body: `<div class="auth"><div class="top"><img src="../art/logo-lockup-light.svg" alt="Choco"><h1>${h1}</h1><p>${sub}</p></div><div class="sheet-card"><span class="grab"></span>${inside}</div></div>`,
  });
}

function bootPage() {
  return doc({ name: 'boot', title: T('Loading', 'Chargement'), noSwirl: true, theme: '#22110a', body: `<div class="boot"><div class="logo"><img src="../art/logo-mark.svg" alt="Choco"></div><h1>CHOCO</h1><p>${T('Sweet returns, every day', 'Des gains aussi doux que le chocolat')}</p><div class="bar"><i></i></div></div>` });
}
function loginPage() {
  return authShell('login', T('Log in', 'Connexion'), T('Welcome back', 'Bon retour'), T('Log in to keep earning', 'Connectez-vous pour continuer à gagner'), `
<form onsubmit="return false">
${phoneField()}${pwField(T('Password', 'Mot de passe'), '••••••••', 'secret123')}
<div class="flex between items-c mt12"><span></span><a class="link" style="font-size:11px" href="forgot.html">${T('Forgot password?', 'Mot de passe oublié ?')}</a></div>
<a class="btn btn-red btn-lg btn-block mt16" href="home.html">${T('Log in', 'Se connecter')}</a>
<div class="divider-or">${T('New to Choco?', 'Nouveau sur Choco ?')}</div>
<a class="btn btn-line btn-lg btn-block" href="signup.html">${T('Create account', 'Créer un compte')}</a>
<p class="legal">${T('By continuing you accept our', 'En continuant, vous acceptez nos')} <a class="link" href="terms.html">${T('Terms', 'Conditions')}</a> ${T('and', 'et notre')} <a class="link" href="privacy.html">${T('Privacy Policy', 'Politique de confidentialité')}</a>.</p></form>`, { country: true });
}
function signupPage(open = false) {
  const name = open ? 'signup-country' : 'signup';
  return authShell(name, T('Sign up', 'Inscription'), T('Create your account', 'Créez votre compte'), T('Join Choco and get a welcome bonus', 'Rejoignez Choco et recevez un bonus de bienvenue'), `
<form onsubmit="return false">
${phoneField()}${pwField(T('Password', 'Mot de passe'), T('At least 6 characters', 'Au moins 6 caractères'), 'secret123')}${pwField(T('Confirm password', 'Confirmer le mot de passe'), '••••••••', 'secret123')}
<div class="field"><label>${T('Invite code', "Code d'invitation")} <span class="muted" style="font-weight:500">(${T('optional', 'facultatif')})</span></label><div class="input">${ic('gift')}<input type="text" value="CHOC4K9" placeholder="${T('Enter invite code', "Saisir le code d'invitation")}" style="text-transform:uppercase;letter-spacing:1px"></div></div>
<div class="field"><label>${T('Security code', 'Code de sécurité')}</label><div class="captcha"><div class="input">${ic('shield-check')}<input type="text" inputmode="numeric" placeholder="${T('Type the code', 'Saisir le code')}" maxlength="4"></div><button type="button" class="captcha-img" data-toast="${T('New code generated', 'Nouveau code généré')}" data-kind="info" aria-label="${T('Refresh code', 'Actualiser le code')}">4&#8202;7&#8202;2&#8202;9</button></div><p class="help-txt">${T('Tap the code to get a new one.', 'Touchez le code pour en obtenir un nouveau.')}</p></div>
<label class="checkrow"><span class="cb">${ic('check')}</span><span>${T('I am 18 or older and I agree to the', "J'ai 18 ans ou plus et j'accepte les")} <a href="terms.html">${T('Terms', 'Conditions')}</a> ${T('and', 'et la')} <a href="privacy.html">${T('Privacy Policy', 'Politique de confidentialité')}</a>.</span></label>
<a class="btn btn-red btn-lg btn-block mt16" href="home.html">${T('Create account', 'Créer mon compte')}</a>
<p class="legal" style="margin-top:14px">${T('Already have an account?', 'Vous avez déjà un compte ?')} <a class="link" href="login.html">${T('Log in', 'Se connecter')}</a></p></form>`, { country: open ? 'open' : true });
}
function forgotPage() {
  return authShell('forgot', T('Forgot password', 'Mot de passe oublié'), T('Reset password', 'Réinitialiser le mot de passe'), T('We will text you a 6-digit code', 'Nous vous enverrons un code à 6 chiffres par SMS'), `
<form onsubmit="return false"><div class="step-dots"><i class="on"></i><i></i></div>
${phoneField()}
<div class="banner-note mt16">${ic('info')}<span>${T('Use the phone number you registered with. The code is valid for 10 minutes.', "Utilisez le numéro avec lequel vous vous êtes inscrit. Le code est valable 10 minutes.")}</span></div>
<a class="btn btn-red btn-lg btn-block mt16" href="forgot-code.html">${T('Send code', 'Envoyer le code')}</a>
<p class="legal" style="margin-top:14px"><a class="link" href="login.html">${T('Back to log in', 'Retour à la connexion')}</a></p></form>`, { country: true });
}
function forgotCodePage() {
  return authShell('forgot-code', T('Enter code', 'Saisir le code'), T('Enter the code', 'Saisissez le code'), `${T('Sent to', 'Envoyé au')} ${cc().dial} ${FR() ? '07 ** ** 92 56' : '771 *** 567'}`, `
<form onsubmit="return false"><div class="step-dots"><i></i><i class="on"></i></div>
<div class="field"><label>${T('6-digit code', 'Code à 6 chiffres')}</label><div class="pin" style="gap:7px">${['5', '8', '3', '', '', ''].map((d, i) => `<i style="width:42px;height:50px;font-weight:800;font-size:18px" class="${i === 3 ? 'cur' : ''}">${d}</i>`).join('')}</div>
<p class="help-txt center">${T('Resend code in', 'Renvoyer le code dans')} <b class="red num" data-countdown="23:59">00:45</b></p></div>
${pwField(T('New password', 'Nouveau mot de passe'), T('At least 6 characters', 'Au moins 6 caractères'))}${pwField(T('Confirm new password', 'Confirmer le nouveau mot de passe'), '••••••••')}
<a class="btn btn-red btn-lg btn-block mt16" href="login.html" data-toast="${T('Password updated. Please log in.', 'Mot de passe mis à jour. Connectez-vous.')}">${T('Reset password', 'Réinitialiser')}</a></form>`);
}
module.exports = { bootPage, loginPage, signupPage, forgotPage, forgotCodePage, countrySheet };

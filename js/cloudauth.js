// Sign-in for the cloud version: Google finds your Multiflow account in your Drive, your password unlocks it.
import { h, clear, icon, btn, busy } from './dom.js';
import { deriveKeys } from './crypto.js';
import { openCloud, cloudDevice, forgetCloud } from './session.js';
import { googleToken, googleEmail, googleForget, prepareGoogle, readAccount, openAccount } from './cloud.js';

export async function renderCloudAuth(root, onDone) {
  const dev = await cloudDevice();
  const panel = h('section.auth-panel');
  clear(root, h('div.auth',
    h('section.auth-hero',
      h('div.orb.o1'), h('div.orb.o2'), h('div.orb.o3'),
      h('a.brand', { href: '#' }, h('span.logo', icon('flow')), h('span.word', h('b', 'Multi'), h('span', 'flow'))),
      h('div.copy',
        h('p.t-overline', 'Anywhere'),
        h('h1.t-display', 'Your PC, ', h('b', 'in your pocket.')),
        h('p.t-lead', 'Your projects, files and apps, copied to your own Google Drive by Multiflow on your PC and encrypted with your password.')),
      h('p.t-hint', { style: { position: 'relative' } }, 'Cloud version · reads from your Google Drive')),
    panel));
  prepareGoogle().catch(() => {});
  googleStep(panel, dev, onDone);
}

function card(...kids) { return h('div.auth-card.glass.enter', ...kids); }
const errorBox = () => h('p.t-caption.t-danger', { role: 'alert', hidden: true });
const showError = (el, msg) => { el.textContent = msg; el.hidden = !msg; };

function googleStep(panel, dev, onDone) {
  const err = errorBox();
  const go = btn(dev?.email ? 'Continue as ' + dev.email : 'Sign in with Google', { variant: 'primary', size: 'lg', block: true, icon: 'link', onClick: () => busy(go, async () => {
    showError(err, '');
    try {
      await googleToken({ interactive: true, hint: dev?.email });
      const acct = await readAccount();
      if (!acct) return showError(err, `No Multiflow account in the Google Drive of ${googleEmail()}. On your PC, open Multiflow › Settings › Cloud sync and turn it on with this Google account.`);
      if (dev?.key && dev.username === acct.username) {
        try { const vault = await openAccount(acct, dev.key); await openCloud({ username: acct.username, key: dev.key, vault, remember: true, email: googleEmail() }); return onDone(); }
        catch { /* the password changed on the PC: ask for it again */ }
      }
      passwordStep(panel, acct, onDone);
    } catch (e) { showError(err, e.message); }
  }) });
  clear(panel, card(
    h('div.stack', { style: { gap: '6px' } }, h('h2.t-h1', h('span.thin', 'Welcome '), 'back'),
      h('p.t-caption', dev?.username ? `Signed in before as @${dev.username}. One tap and you are in.` : 'Sign in with the Google account you chose for Cloud sync on your PC.')),
    err, go,
    dev ? h('p.auth-switch.t-caption', h('button', { type: 'button', onclick: async () => { await forgetCloud(); googleForget(); googleStep(panel, null, onDone); } }, 'Use another account')) : null));
}

function passwordStep(panel, acct, onDone) {
  const pw = h('input.input', { id: 'cl-pass', type: 'password', autocomplete: 'current-password', required: true });
  const remember = h('input', { type: 'checkbox', checked: true });
  const err = errorBox();
  const submit = btn('Unlock', { variant: 'primary', size: 'lg', block: true, type: 'submit', icon: 'lock' });
  clear(panel, card(
    h('div.stack', { style: { gap: '6px' } }, h('h2.t-h1', h('span.thin', 'Hi, '), '@' + acct.username),
      h('p.t-caption', `Found your account in the Drive of ${googleEmail()}. Enter your Multiflow password to unlock it.`)),
    h('form', { novalidate: true, onsubmit: async e => {
      e.preventDefault(); showError(err, '');
      if (!pw.value) return showError(err, 'Enter your password.');
      await busy(submit, async () => {
        try {
          const { vaultKey } = await deriveKeys(pw.value, acct.salt);
          let vault; try { vault = await openAccount(acct, vaultKey); } catch { pw.select(); return showError(err, 'That password is not right.'); }
          await openCloud({ username: acct.username, key: vaultKey, vault, remember: remember.checked, email: googleEmail() });
          onDone();
        } catch (x) { showError(err, x.message); }
      });
    } },
      h('div.field', h('label', { for: 'cl-pass' }, 'Multiflow password'), pw),
      h('label.check', remember, 'Remember this device (only Google is asked next time)'),
      err, submit)));
  setTimeout(() => pw.focus(), 50);
}

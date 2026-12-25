// Sign in and the three-step account setup (account -> profile -> ready).
import { h, clear, icon, btn, busy, avatarEl, toast } from './dom.js';
import { signIn, signUp, lastUser } from './session.js';
import { strength } from './crypto.js';
import { pickAvatar } from './avatar.js';

export const ACCENTS = ['#8b5cf6', '#6366f1', '#06b6d4', '#10b981', '#f59e0b', '#ec4899', '#ef4444'];

export async function renderAuth(root, onDone, mode = 'signin') {
  const last = await lastUser();
  const hero = h('section.auth-hero',
    h('div.orb.o1'), h('div.orb.o2'), h('div.orb.o3'),
    h('a.brand', { href: '#' }, h('span.logo', icon('flow')), h('span.word', h('b', 'Multi'), h('span', 'flow'))),
    h('div.copy',
      h('p.t-overline', 'Your workspace'),
      h('h1.t-display', 'Every project, ', h('b', 'one flow.')),
      h('p.t-lead', 'Your Claude Code projects, Gmail and GitHub in one place, encrypted with a key only you hold.'),
      h('div.features',
        feature('folder', 'Claude projects', 'Files, git, sessions and Ask Claude for each project'),
        feature('mail', 'Gmail', 'Read and clean up your inbox'),
        feature('shield', 'End-to-end encrypted', 'Your password never leaves this device')
      )
    ),
    h('p.t-hint', { style: { position: 'relative' } }, 'Runs on your PC · works offline as an app')
  );
  const panel = h('section.auth-panel');
  clear(root, h('div.auth', hero, panel));
  const show = m => clear(panel, m === 'signup' ? signupCard(show, onDone) : signinCard(show, onDone, last));
  show(mode);
}
const feature = (ic, title, text) => h('div.feature', h('span.ic', icon(ic)), h('div', h('p.t-h3', title), h('p.t-caption', text)));

function pwField(id, label, opts = {}) {
  const input = h('input.input', { id, type: 'password', autocomplete: opts.autocomplete || 'current-password', required: true, placeholder: opts.placeholder || '' });
  const eye = btn('Show password', { variant: 'ghost', size: 'sm', icon: 'eye', iconOnly: true, onClick: () => {
    const on = input.type === 'password'; input.type = on ? 'text' : 'password'; eye.replaceChildren(icon(on ? 'eye-off' : 'eye'));
    eye.setAttribute('aria-label', on ? 'Hide password' : 'Show password');
  } });
  return { input, el: h('div.field', h('label', { for: id }, label), h('div.input-wrap', input, eye)) };
}
const errorBox = () => h('p.t-caption.t-danger', { role: 'alert', hidden: true });
const showError = (el, msg) => { el.textContent = msg; el.hidden = !msg; };

function signinCard(show, onDone, last) {
  const user = h('input.input.has-icon', { id: 'si-user', autocomplete: 'username', required: true, placeholder: 'your_username', value: last || '', autocapitalize: 'off', spellcheck: false });
  const pw = pwField('si-pass', 'Password');
  const remember = h('input', { type: 'checkbox', checked: true });
  const err = errorBox();
  const submit = btn('Sign in', { variant: 'primary', size: 'lg', block: true, type: 'submit', icon: 'lock' });
  const form = h('form', { novalidate: true, onsubmit: async e => {
    e.preventDefault(); showError(err, '');
    if (!user.value.trim() || !pw.input.value) return showError(err, 'Enter your username and password.');
    await busy(submit, () => signIn({ username: user.value, password: pw.input.value, remember: remember.checked }).then(onDone, x => { showError(err, x.message); pw.input.select(); }));
  } },
    h('div.field', h('label', { for: 'si-user' }, 'Username'), h('div.input-wrap', icon('user', 'lead-icon'), user)),
    pw.el,
    h('label.check', remember, 'Keep me signed in on this device'),
    err, submit
  );
  setTimeout(() => (last ? pw.input : user).focus(), 50);
  return h('div.auth-card.glass.enter',
    h('div.stack', { style: { gap: '6px' } }, h('h2.t-h1', h('span.thin', 'Welcome '), 'back'), h('p.t-caption', 'Sign in to unlock your workspace.')),
    form,
    h('p.auth-switch.t-caption', 'New here? ', h('button', { type: 'button', onclick: () => show('signup') }, 'Create an account'))
  );
}

function signupCard(show, onDone) {
  const data = { username: '', password: '', displayName: '', bio: '', pronouns: '', avatar: '', accent: ACCENTS[0], remember: true };
  const card = h('div.auth-card.glass.enter');
  const steps = n => h('div.steps', [1, 2, 3].map(i => h('span', { class: i <= n ? 'on' : '' })));

  function step1() {
    const user = h('input.input.has-icon', { id: 'su-user', autocomplete: 'username', required: true, placeholder: 'e.g. alex_c', value: data.username, autocapitalize: 'off', spellcheck: false, maxlength: 24 });
    const userErr = h('span.error', { hidden: true });
    const pw = pwField('su-pass', 'Password', { autocomplete: 'new-password', placeholder: 'At least 10 characters' });
    const pw2 = pwField('su-pass2', 'Repeat password', { autocomplete: 'new-password' });
    const meter = h('div.strength', h('i'), h('i'), h('i'), h('i'));
    const meterText = h('span.t-hint', 'Use 10+ characters with a mix of letters, numbers and symbols.');
    pw.input.oninput = () => { const s = strength(pw.input.value); meter.dataset.s = s; meterText.textContent = pw.input.value ? ['', 'Weak', 'Okay', 'Good', 'Strong'][s] + ' password' : 'Use 10+ characters with a mix of letters, numbers and symbols.'; };
    user.oninput = () => { user.value = user.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''); userErr.hidden = true; user.closest('.field').classList.remove('has-error'); };
    const err = errorBox();
    const next = btn('Continue', { variant: 'primary', size: 'lg', block: true, type: 'submit', icon: 'chevron' });
    const userField = h('div.field', h('label', { for: 'su-user' }, 'Username'), h('div.input-wrap', icon('user', 'lead-icon'), user), userErr, h('span.t-hint', '3–24 characters: letters, numbers, _ and . — you sign in with this.'));
    const form = h('form', { novalidate: true, onsubmit: e => {
      e.preventDefault(); showError(err, '');
      if (!/^[a-z0-9_.]{3,24}$/.test(user.value)) { userErr.textContent = 'Pick 3–24 characters: a–z, 0–9, _ or .'; userErr.hidden = false; userField.classList.add('has-error'); return user.focus(); }
      if (pw.input.value.length < 10) return showError(err, 'Your password needs at least 10 characters.');
      if (strength(pw.input.value) < 2) return showError(err, 'That password is too easy to guess. Make it longer or mix in numbers and symbols.');
      if (pw.input.value !== pw2.input.value) return showError(err, 'The two passwords are different.');
      Object.assign(data, { username: user.value, password: pw.input.value });
      step2();
    } }, userField, h('div.field', pw.el, meter, meterText), pw2.el,
      h('div.lock-note', icon('shield'), h('span', h('b', 'There is no password reset. '), 'Your data is encrypted with this password, so nobody — not even the server — can recover it. Keep it somewhere safe.')),
      err, next);
    clear(card,
      steps(1),
      h('div.stack', { style: { gap: '6px' } }, h('h2.t-h1', h('span.thin', 'Create your '), 'account'), h('p.t-caption', 'Step 1 of 3 · Username and password')),
      form,
      h('p.auth-switch.t-caption', 'Already have one? ', h('button', { type: 'button', onclick: () => show('signin') }, 'Sign in'))
    );
    setTimeout(() => user.focus(), 50);
  }

  function step2() {
    const pfp = h('div.pfp-pick');
    const drawPfp = () => {
      const a = avatarEl({ ...data, displayName: data.displayName || data.username });
      a.tabIndex = 0; a.setAttribute('role', 'button'); a.setAttribute('aria-label', 'Choose profile picture');
      a.onclick = choose; a.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } };
      clear(pfp, a, h('div.stack', { style: { gap: '8px' } },
        h('p.t-h3', 'Profile picture'), h('p.t-hint', 'PNG or JPG. You can crop it.'),
        h('div.row', btn(data.avatar ? 'Change' : 'Upload', { size: 'sm', icon: 'camera', onClick: choose }),
          data.avatar && btn('Remove', { size: 'sm', variant: 'ghost', onClick: () => { data.avatar = ''; drawPfp(); } }))));
    };
    const choose = async () => { const url = await pickAvatar(); if (url) { data.avatar = url; drawPfp(); } };
    drawPfp();
    const name = h('input.input', { id: 'su-name', placeholder: 'How should we greet you?', value: data.displayName, maxlength: 40, oninput: () => { data.displayName = name.value; if (!data.avatar) drawPfp(); } });
    const pron = h('input.input', { id: 'su-pron', placeholder: 'optional, e.g. he/him', value: data.pronouns, maxlength: 24 });
    const bio = h('textarea.textarea', { id: 'su-bio', placeholder: 'A line about you (optional)', maxlength: 190, rows: 3, value: data.bio });
    const accents = h('div.accent-row', { role: 'group', 'aria-label': 'Accent colour' });
    const drawAccents = () => clear(accents, ACCENTS.map(c => h('button', { type: 'button', style: { '--c': c }, 'aria-label': 'Accent ' + c, 'aria-pressed': String(c === data.accent), onclick: () => { data.accent = c; drawAccents(); if (!data.avatar) drawPfp(); } })));
    drawAccents();
    const remember = h('input', { type: 'checkbox', checked: data.remember });
    const err = errorBox();
    const create = btn('Create account', { variant: 'primary', size: 'lg', type: 'submit', icon: 'sparkle', class: 'grow' });
    const form = h('form', { novalidate: true, onsubmit: async e => {
      e.preventDefault(); showError(err, '');
      Object.assign(data, { displayName: name.value.trim() || data.username, pronouns: pron.value.trim(), bio: bio.value.trim(), remember: remember.checked });
      await busy(create, () => signUp({ username: data.username, password: data.password, remember: data.remember,
        profile: { displayName: data.displayName, bio: data.bio, pronouns: data.pronouns, avatar: data.avatar, accent: data.accent } })
        .then(() => step3(), x => { showError(err, x.message); if (x.status === 409) setTimeout(step1, 1500); }));
    } }, pfp,
      h('div.field', h('label', { for: 'su-name' }, 'Display name'), name),
      h('div.field', h('label', { for: 'su-pron' }, 'Pronouns'), pron),
      h('div.field', h('label', { for: 'su-bio' }, 'About you'), bio),
      h('div.field', h('span.label', 'Accent colour'), accents),
      h('label.check', remember, 'Keep me signed in on this device'),
      err,
      h('div.row', btn('Back', { variant: 'ghost', size: 'lg', icon: 'back', onClick: step1 }), create)
    );
    clear(card, steps(2), h('div.stack', { style: { gap: '6px' } }, h('h2.t-h1', h('span.thin', 'Make it '), 'yours'), h('p.t-caption', 'Step 2 of 3 · Profile — you can change all of this later')), form);
    setTimeout(() => name.focus(), 50);
  }

  function step3() {
    data.password = '';
    clear(card, steps(3),
      h('div.stack', { style: { justifyItems: 'center', textAlign: 'center', gap: '14px', padding: '12px 0' } },
        avatarEl({ ...data }, 96),
        h('h2.t-h1', h('span.thin', 'You\u2019re in, '), data.displayName),
        h('p.t-caption', 'Your account is ready and encrypted. Next: your projects are waiting.')),
      btn('Open my workspace', { variant: 'primary', size: 'lg', block: true, icon: 'chevron', onClick: () => onDone(), autofocus: true }));
    toast('Account created', { type: 'success' });
  }
  step1();
  return card;
}

// One question per browser, before the first registration of the visitor's own data. Off until page, or url and contact, are given.
export const FORM = {
  page: 'https://framaforms.org/polymobius-users-1798118794#webform-client-form-1623392',   // form of another site shown in the window, opened at its questions
                 // or the form of this site, sent to an address:
  url: '',       // address that receives the answers; Google Forms: https://docs.google.com/forms/d/e/ID/formResponse
  contact: '',   // email address for questions and deletion
  fields: { country: 'country', institution: 'institution', email: 'email', use: 'use' },   // Google Forms: entry.NUMBER
};
const CODES = 'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW';
const KEY = 'polymobius-user'; let answered = false; try { answered = localStorage[KEY] === '1'; } catch {}

export function ask(then) {   // then() is called at once if there is nothing to ask, otherwise when the form is sent
  if (answered || !(FORM.page || (FORM.url && FORM.contact))) return then();
  if (FORM.page) return external(then);
  const d = document.querySelector('#user'), f = d.querySelector('form'), list = f.elements.country;
  if (list.length < 2) { const names = new Intl.DisplayNames(['en'], { type: 'region' }); for (const n of CODES.split(' ').map(c => c === 'PS' ? 'Palestine' : names.of(c)).sort((a, b) => a.localeCompare(b, 'en'))) list.add(new Option(n)); const a = d.querySelector('#contact'); a.textContent = FORM.contact; a.href = `mailto:${FORM.contact}`; }
  f.onsubmit = async e => {
    e.preventDefault(); const data = new URLSearchParams(); for (const [k, name] of Object.entries(FORM.fields)) { const v = f.elements[k].value.trim(); if (v) data.set(name, v); }
    d.close(); answered = true; then();
    try { await fetch(FORM.url, { method: 'POST', mode: 'no-cors', body: data }); try { localStorage[KEY] = '1'; } catch {} } catch {}   // not received: asked again at the next visit
  };
  d.querySelector('#user-cancel').onclick = () => d.close(); d.showModal();
}

function external(then) {   // the frame loads a second page once the form is sent
  const d = document.querySelector('#user-page'), frame = d.querySelector('iframe'), go = d.querySelector('#page-go'), a = d.querySelector('a'); let pages = 0;
  const label = () => { go.textContent = pages > 1 ? 'Register' : 'Register without answering'; go.className = pages > 1 ? 'primary' : ''; };
  frame.onload = () => { pages++; label(); }; frame.src = a.href = FORM.page; label();
  go.onclick = () => { answered = true; close(); then(); };   // without an answer: asked again at the next visit
  const close = () => { if (pages > 1) { answered = true; try { localStorage[KEY] = '1'; } catch {} } frame.onload = null; frame.removeAttribute('src'); d.close(); }; d.querySelector('#page-cancel').onclick = close; d.oncancel = e => { e.preventDefault(); close(); }; d.showModal();
}

// Four questions, asked once per browser before the first registration of the visitor's own data; the first two must be answered.
// They are sent to a form of Framaforms: if its questions change, change them here too. Without url, nothing is asked.
export const FORM = {
  url: 'https://framaforms.org/polymobius-users-1798118794', fixed: { form_id: 'webform_client_form_1623392', op: 'Send your answers' },
  fields: { country: 'submitted[new_1798119118391]', institution: 'submitted[new_1798119364782]', email: 'submitted[new_1798119462470]', use: 'submitted[new_1798119411354]' },
};
const CODES = 'AF AX AL DZ AS AD AO AI AQ AG AR AM AW AU AT AZ BS BH BD BB BY BE BZ BJ BM BT BO BA BW BV BR IO VG BN BG BF BI KH CM CA CV BQ KY CF TD CL CN CX CC CO KM CG CD CK CR CI HR CU CW CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FK FO FJ FI FR GF PF TF GA GM GE DE GH GI GR GL GD GP GU GT GG GN GW GY HT HM HN HK HU IS IN ID IR IQ IE IM IL IT JM JP JE JO KZ KE KI XK KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MQ MR MU YT MX FM MD MC MN ME MS MA MZ MM NA NR NP NL NC NZ NI NE NG NU NF KP MK MP NO OM PK PW PS PA PG PY PE PH PN PL PT PR QA RE RO RU RW WS SM ST SA SN RS SC SL SG SX SK SI SB SO ZA GS KR SS ES LK BL SH KN LC MF PM VC SD SR SJ SE CH SY TW TJ TZ TH TL TG TK TO TT TN TR TM TC TV UM VI UG UA AE GB US UY UZ VU VA VE VN WF EH YE ZM ZW';   // in the order of the form, which knows them by their number
const KEY = 'polymobius-user'; let answered = false; try { answered = localStorage[KEY] === '1'; } catch {}

export function ask(then) {   // then() is called at once if there is nothing to ask, otherwise when the form is sent
  if (answered || !FORM.url) return then();
  const d = document.querySelector('#user'), f = d.querySelector('form'), list = f.elements.country, text = f.elements.institution;
  if (list.length < 2) { const names = new Intl.DisplayNames(['en'], { type: 'region' }); CODES.split(' ').map((c, i) => [c === 'PS' ? 'Palestine' : names.of(c), i + 1]).sort((a, b) => a[0].localeCompare(b[0], 'en')).forEach(x => list.add(new Option(...x))); }
  text.oninput = () => text.setCustomValidity(text.value && !text.value.trim() ? 'Please fill in this field' : '');
  f.onsubmit = async e => {
    e.preventDefault(); const data = new URLSearchParams(FORM.fixed); for (const [k, name] of Object.entries(FORM.fields)) { const v = f.elements[k].value.trim(); if (v) data.set(name, v); }
    d.close(); answered = true; then();
    try { await fetch(FORM.url, { method: 'POST', mode: 'no-cors', credentials: 'omit', body: data }); try { localStorage[KEY] = '1'; } catch {} } catch {}   // not received: asked again at the next visit
  };
  d.querySelector('#user-cancel').onclick = () => d.close(); d.showModal();
}

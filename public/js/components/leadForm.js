// Formulário de dados do lead (usado no cadastro e na aba "Visão geral").
import { esc, h, fmtPhone, moneyInput, parseMoney, nowLocalIso, phoneDigits, phoneError, emailError } from '../util.js';
import { state, domain } from '../state.js';
import { options, statusOptions } from './status.js';
import { attachPhoneMask, checkField, setFieldError } from './inputs.js';

const NEW_NICHE = '__novo__';

export function leadFormFields(lead = {}, { isNew = false, cities = [] } = {}) {
  const d = domain();
  const niches = state.niches.filter((n) => n.active || n.id === lead.niche_id);
  const source = lead.source || 'prospeccao';
  const hasSite = lead.has_site || 'nao';

  const el = h(`
    <div class="form-grid">
      <div class="field span-2">
        <label class="req" for="f-name">Nome do negócio</label>
        <input class="input" id="f-name" name="business_name" required maxlength="200" value="${esc(lead.business_name)}">
      </div>
      <div class="field">
        <label for="f-niche">Categoria / nicho</label>
        <select class="select" id="f-niche" name="niche_id">
          ${options(niches, lead.niche_id, { empty: 'Selecione…' })}
          <option value="${NEW_NICHE}">Outro (cadastrar novo)…</option>
        </select>
        <input class="input hidden" name="new_niche" maxlength="80" placeholder="Nome do novo nicho (ex.: Barbearia)" aria-label="Nome do novo nicho">
      </div>
      <div class="field">
        <label for="f-city">Cidade</label>
        <input class="input" id="f-city" name="city" list="f-city-list" maxlength="120" value="${esc(lead.city)}" autocomplete="off">
        <datalist id="f-city-list">${cities.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
      </div>
      <div class="field">
        <label for="f-wa">WhatsApp (com DDD)</label>
        <input class="input num" id="f-wa" name="whatsapp" inputmode="tel" autocomplete="off" placeholder="(19) 99999-0000" value="${esc(fmtPhone(lead.whatsapp))}">
      </div>
      <div class="field">
        <label for="f-ig">Instagram</label>
        <div class="input-group">
          <span class="addon">@</span>
          <input class="input" id="f-ig" name="instagram" placeholder="perfil" value="${esc(lead.instagram)}">
        </div>
      </div>
      <div class="field">
        <label for="f-email">E-mail</label>
        <input class="input" id="f-email" name="email" type="email" maxlength="200" placeholder="contato@negocio.com.br" value="${esc(lead.email)}">
      </div>
      <div class="field">
        <label for="f-address">Endereço</label>
        <input class="input" id="f-address" name="address" maxlength="300" placeholder="Rua, número - bairro" value="${esc(lead.address)}">
      </div>
      <div class="field">
        <label for="f-source">Origem</label>
        <select class="select" id="f-source" name="source">${options(d.sources, source)}</select>
      </div>
      <div class="field" data-source-detail>
        <label for="f-source-detail"></label>
        <input class="input" id="f-source-detail" name="source_detail" maxlength="200" value="${esc(lead.source_detail)}">
      </div>
      <div class="field">
        <label for="f-has-site">Tem site?</label>
        <select class="select" id="f-has-site" name="has_site">${options(d.hasSiteOptions, hasSite)}</select>
      </div>
      <div class="field" data-site-url>
        <label for="f-site">Link do site atual</label>
        <input class="input" id="f-site" name="site_url" placeholder="www.exemplo.com.br" value="${esc(lead.site_url)}">
      </div>
      <div class="field">
        <label for="f-site-type">Tipo de site</label>
        <input class="input" id="f-site-type" name="site_type" maxlength="120" list="f-site-types" placeholder="Definido ao gerar o prompt" value="${esc(lead.site_type)}">
        <datalist id="f-site-types">${(state.siteTypes || []).map((s) => `<option value="${esc(s)}">`).join('')}</datalist>
      </div>
      <div class="field">
        <label for="f-value">Valor proposto</label>
        <div class="input-group">
          <span class="addon">R$</span>
          <input class="input num" id="f-value" name="proposed_value" inputmode="decimal" placeholder="0,00" value="${esc(moneyInput(lead.proposed_value_cents))}">
        </div>
      </div>
      ${isNew ? `
      <div class="field">
        <label for="f-status">Status inicial</label>
        <select class="select" id="f-status" name="status">${statusOptions('nao_contatado', d.openStatuses)}</select>
      </div>
      <div class="field">
        <label for="f-created">Entrou no funil em</label>
        <input class="input" type="datetime-local" id="f-created" name="created_at" value="${nowLocalIso()}">
      </div>` : ''}
      <div class="field span-2">
        <label for="f-notes">Observações</label>
        <textarea class="textarea" id="f-notes" name="notes" rows="4">${esc(lead.notes)}</textarea>
      </div>
    </div>`);

  // Campos condicionais
  const sourceSel = el.querySelector('[name=source]');
  const sourceDetail = el.querySelector('[data-source-detail]');
  const hasSiteSel = el.querySelector('[name=has_site]');
  const siteUrl = el.querySelector('[data-site-url]');
  const sync = () => {
    const src = d.sources.find((s) => s.key === sourceSel.value);
    sourceDetail.classList.toggle('hidden', !src?.detailLabel);
    sourceDetail.querySelector('label').textContent = src?.detailLabel || '';
    siteUrl.classList.toggle('hidden', hasSiteSel.value === 'nao');
  };
  // "Outro" nicho: mostra o campo para digitar o nome
  const nicheSel = el.querySelector('[name=niche_id]');
  const newNiche = el.querySelector('[name=new_niche]');
  nicheSel.addEventListener('change', () => {
    const isNew = nicheSel.value === NEW_NICHE;
    newNiche.classList.toggle('hidden', !isNew);
    if (isNew) newNiche.focus();
    else setFieldError(newNiche, null);
  });

  sourceSel.addEventListener('change', sync);
  hasSiteSel.addEventListener('change', sync);
  sync();

  // Máscara do WhatsApp e validação inline do e-mail
  attachPhoneMask(el.querySelector('[name=whatsapp]'));
  const email = el.querySelector('[name=email]');
  email.addEventListener('blur', () => checkField(email, emailError));
  email.addEventListener('input', () => {
    if (email.closest('.field').classList.contains('invalid')) checkField(email, emailError);
  });

  return el;
}

// Lê o formulário e devolve o payload da API (lança erro amigável se inválido)
export function readLeadForm(form, { isNew = false } = {}) {
  const v = (name) => form.elements[name]?.value?.trim() ?? '';
  const cents = parseMoney(v('proposed_value'));
  if (Number.isNaN(cents)) throw new Error('Valor proposto inválido');
  if (!v('business_name')) throw new Error('Informe o nome do negócio');

  const waOk = checkField(form.elements.whatsapp, phoneError);
  const emailOk = checkField(form.elements.email, emailError);
  if (!waOk || !emailOk) {
    (waOk ? form.elements.email : form.elements.whatsapp).focus();
    throw new Error('Corrija os campos destacados');
  }

  const isNewNiche = v('niche_id') === NEW_NICHE;
  if (isNewNiche && !v('new_niche')) {
    setFieldError(form.elements.new_niche, 'Digite o nome do novo nicho');
    form.elements.new_niche.focus();
    throw new Error('Digite o nome do novo nicho');
  }

  const payload = {
    business_name: v('business_name'),
    niche_id: v('niche_id') && !isNewNiche ? Number(v('niche_id')) : null,
    ...(isNewNiche ? { new_niche: v('new_niche') } : {}),
    city: v('city'),
    address: v('address'),
    whatsapp: phoneDigits(v('whatsapp')),
    instagram: v('instagram'),
    email: v('email'),
    source: v('source'),
    source_detail: v('source_detail'),
    has_site: v('has_site'),
    site_url: v('site_url'),
    site_type: v('site_type'),
    proposed_value_cents: cents,
    notes: v('notes'),
  };
  if (isNew) {
    payload.status = v('status');
    if (v('created_at')) payload.created_at = v('created_at');
  }
  return payload;
}

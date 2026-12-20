// Integração opcional com a API Gemini (chave gratuita do Google AI Studio).
import { store } from './store.js';
import { categories } from './finance.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';
export const aiEnabled = () => !!store.config.geminiKey;

async function generate(body) {
  const { geminiKey, geminiModel } = store.config;
  const model = (geminiModel || 'gemini-flash-latest').trim().replace(/^models\//, '');
  let res;
  try {
    res = await fetch(`${BASE}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey.trim())}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Sem ligação à internet.');
  }
  if (!res.ok) {
    let msg = '';
    try { msg = (await res.json()).error?.message || ''; } catch {}
    if (res.status === 429) throw new Error('Limite gratuito do Gemini atingido. Tenta daqui a um minuto.');
    if (/api key/i.test(msg)) throw new Error('Chave Gemini inválida.');
    if (res.status === 404) throw new Error(`Modelo "${model}" não disponível. Escolhe outro nas Definições.`);
    throw new Error(msg || `Erro do Gemini (${res.status}).`);
  }
  const j = await res.json();
  const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  if (!text) throw new Error('O Gemini não devolveu resposta. Tenta outra vez.');
  return text;
}

function extractJson(text) {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  let s = fence ? fence[1] : text;
  const i = s.search(/[[{]/);
  const j = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'));
  if (i < 0 || j < i) throw new Error('Resposta do Gemini não reconhecida.');
  return JSON.parse(s.slice(i, j + 1));
}

// items: [{ desc, amount }] -> array de ids de categoria (ou '' quando não sabe)
export async function categorize(items) {
  const cats = categories().map((c) => `${c.id}: ${c.name} (${{ out: 'despesa', in: 'receita', transfer: 'transferência entre contas próprias', save: 'poupança/investimento' }[c.kind]})`);
  const ids = new Set(categories().map((c) => c.id));
  const out = [];
  for (let start = 0; start < items.length; start += 80) {
    const chunk = items.slice(start, start + 80);
    const prompt = `Classifica movimentos bancários de uma família em Portugal.
Categorias disponíveis (id: nome):
${cats.join('\n')}

Para cada movimento escolhe o id da categoria mais provável. Valores negativos são saídas, positivos entradas.
Se não tiveres confiança razoável, usa "".
Responde APENAS com um array JSON de strings, pela mesma ordem e com o mesmo número de elementos (${chunk.length}).

Movimentos:
${chunk.map((x, i) => `${i + 1}. ${String(x.desc).slice(0, 90)} | ${x.amount}`).join('\n')}`;
    const text = await generate({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0 },
    });
    const arr = extractJson(text);
    chunk.forEach((_, i) => out.push(Array.isArray(arr) && ids.has(arr[i]) ? arr[i] : ''));
  }
  return out;
}

// Lê um extrato em PDF ou imagem e devolve { rows: [{date, desc, amount, balance}], closingBalance, closingDate }
export async function extractStatement(base64, mime) {
  const prompt = `Este ficheiro é um extrato bancário (ou uma captura de ecrã de uma app de banco) de uma conta em Portugal.
Extrai TODOS os movimentos de dinheiro da conta, sem saltar nenhum.
- "date": data do movimento no formato YYYY-MM-DD (se o ano não aparecer, deduz pelo contexto).
- "description": descritivo tal como aparece.
- "amount": número; NEGATIVO para saídas/débitos/pagamentos, POSITIVO para entradas/créditos.
- "balance": saldo após o movimento, se aparecer; senão null.
Em extratos de corretoras (ex.: Trade Republic) inclui só movimentos de dinheiro (depósitos, levantamentos, compras e vendas de títulos, juros, cartão).
"closingBalance": saldo final do extrato (ou o saldo mais recente visível) e "closingDate" a data a que se refere; null se não aparecer.
Responde APENAS com JSON: {"transactions":[{"date":string,"description":string,"amount":number,"balance":number|null}],"closingBalance":number|null,"closingDate":string|null}`;
  const text = await generate({
    contents: [{ parts: [{ inline_data: { mime_type: mime, data: base64 } }, { text: prompt }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0 },
  });
  const o = extractJson(text);
  const list = Array.isArray(o) ? o : o.transactions || [];
  return {
    rows: list
      .filter((t) => t && /^\d{4}-\d{2}-\d{2}$/.test(t.date) && Number(t.amount))
      .map((t) => ({ date: t.date, desc: String(t.description || '').trim(), amount: Number(t.amount), balance: t.balance == null || t.balance === '' ? null : Number(t.balance) })),
    closingBalance: o.closingBalance == null ? null : Number(o.closingBalance),
    closingDate: /^\d{4}-\d{2}-\d{2}$/.test(o.closingDate || '') ? o.closingDate : null,
  };
}

export async function listModels() {
  const res = await fetch(`${BASE}/models?pageSize=200&key=${encodeURIComponent(store.config.geminiKey.trim())}`);
  if (!res.ok) {
    let msg = '';
    try { msg = (await res.json()).error?.message || ''; } catch {}
    throw new Error(/api key/i.test(msg) ? 'Chave Gemini inválida.' : msg || `Erro ${res.status}`);
  }
  const j = await res.json();
  return (j.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent') && /gemini/.test(m.name) && !/embedding|image|tts|audio|live/.test(m.name))
    .map((m) => m.name.replace(/^models\//, ''));
}

export class ErroApi extends Error {
  status: number;
  constructor(msg: string, status: number) {
    super(msg);
    this.status = status;
  }
}

/** Chamada à API do OLIVIA. Mutação sempre leva X-Requested-With (proteção contra CSRF no servidor). */
export async function api<T = any>(metodo: string, url: string, corpo?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, {
      method: metodo,
      credentials: 'same-origin',
      headers: {'X-Requested-With': 'fetch', 'Content-Type': 'application/json'},
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
  } catch {
    throw new ErroApi('Sem conexão com o servidor. Seus dados continuam na tela; tente de novo.', 0);
  }
  let j: any = {};
  try {
    j = await r.json();
  } catch {
    /* resposta sem corpo */
  }
  if (r.status === 401 && !url.endsWith('/api/login')) {
    window.dispatchEvent(new Event('olivia:sessao-expirada'));
  }
  if (!r.ok) throw new ErroApi(j.erro || `Erro inesperado (${r.status}).`, r.status);
  return j as T;
}

export type Usuario = {id: string; nome: string; email: string; perfil: 'admin' | 'operador'; foto_url?: string | null};

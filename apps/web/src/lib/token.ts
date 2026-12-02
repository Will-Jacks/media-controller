import { TOKEN_QUERY_PARAM } from '@ytm-remote/shared';

const STORAGE_KEY = 'ytm-remote:token';

/**
 * Lê o token da URL (vindo do QR code) e o guarda no localStorage.
 *
 * O token continua na URL de propósito: no iOS, o app instalado na Tela de
 * Início tem um localStorage separado do Safari, e abre na URL em que estava
 * quando foi adicionado. Assim, o app instalado já nasce pareado.
 */
export function loadToken(): string | null {
  const fromUrl = new URL(window.location.href).searchParams.get(TOKEN_QUERY_PARAM);
  if (fromUrl) {
    saveToken(fromUrl);
    return fromUrl;
  }
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveToken(token: string) {
  // Mantém o token na URL também, para o "Adicionar à Tela de Início" levar junto.
  const url = new URL(window.location.href);
  if (url.searchParams.get(TOKEN_QUERY_PARAM) !== token) {
    url.searchParams.set(TOKEN_QUERY_PARAM, token);
    window.history.replaceState(null, '', url);
  }
  try {
    localStorage.setItem(STORAGE_KEY, token);
  } catch {
    // modo privado sem storage: segue só com o token da URL
  }
}

export function clearToken() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignora
  }
  const url = new URL(window.location.href);
  url.searchParams.delete(TOKEN_QUERY_PARAM);
  window.history.replaceState(null, '', url);
}

/** Aceita a URL completa do QR code ou só o token. */
export function extractToken(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  try {
    const fromUrl = new URL(text).searchParams.get(TOKEN_QUERY_PARAM);
    if (fromUrl) return fromUrl;
  } catch {
    // não é URL
  }
  return /^[\w-]{16,}$/.test(text) ? text : null;
}

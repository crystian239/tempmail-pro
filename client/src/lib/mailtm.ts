// Cliente para mail.tm — API pública e gratuita para e-mails descartáveis.
const API = "https://api.mail.tm";

export interface MailAccount {
  address: string;
  password: string;
  token: string;
  id: string;
}

export interface MessageSummary {
  id: string;
  from: { address: string; name?: string };
  subject: string;
  intro: string;
  seen: boolean;
  createdAt: string;
}

export interface MessageFull extends MessageSummary {
  text?: string;
  html?: string[];
}

async function jfetch<T>(path: string, init?: RequestInit & { token?: string }): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (init?.token) headers["Authorization"] = `Bearer ${init.token}`;
  const res = await fetch(API + path, { ...init, headers: { ...headers, ...(init?.headers as any) } });
  if (!res.ok) throw new Error(`mail.tm ${res.status}`);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

function randomString(len = 12) {
  const chars = "abcdefghijkmnpqrstuvwxyz23456789";
  let out = "";
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  for (let i = 0; i < len; i++) out += chars[arr[i] % chars.length];
  return out;
}

export async function createAccount(): Promise<MailAccount> {
  const domainsRes = await jfetch<any>("/domains?page=1");
  // Aceita ambos os formatos: array direto ou objeto com hydra:member
  const domains = Array.isArray(domainsRes) ? domainsRes : domainsRes["hydra:member"] || [];
  const domain = domains[0]?.domain;
  if (!domain) throw new Error("Sem domínios disponíveis");

  const address = `${randomString(10)}@${domain}`;
  const password = randomString(16);

  const account = await jfetch<{ id: string }>("/accounts", {
    method: "POST",
    body: JSON.stringify({ address, password }),
  });

  const tokenRes = await jfetch<{ token: string }>("/token", {
    method: "POST",
    body: JSON.stringify({ address, password }),
  });

  return { address, password, token: tokenRes.token, id: account.id };
}

export async function login(address: string, password: string): Promise<MailAccount> {
  const tokenRes = await jfetch<{ token: string; id: string }>("/token", {
    method: "POST",
    body: JSON.stringify({ address, password }),
  });
  return { address, password, token: tokenRes.token, id: tokenRes.id };
}

export async function listMessages(token: string): Promise<MessageSummary[]> {
  const res = await jfetch<any>("/messages?page=1", { token });
  // Aceita ambos os formatos: array direto ou objeto com hydra:member
  return Array.isArray(res) ? res : res["hydra:member"] || [];
}

export async function getMessage(token: string, id: string): Promise<MessageFull> {
  return jfetch<MessageFull>(`/messages/${id}`, { token });
}

export async function deleteMessage(token: string, id: string): Promise<void> {
  await jfetch<void>(`/messages/${id}`, { method: "DELETE", token });
}

// Heurística para extrair códigos OTP (4-8 dígitos) do texto.
export function extractOtp(text?: string): string | null {
  if (!text) return null;
  const cleaned = text.replace(/\s+/g, " ");
  // Procura padrões com palavra chave próxima
  const keyword = /(?:c[oó]digo|code|otp|verifica[cç][aã]o|verification|pin)[^0-9]{0,30}(\d{4,8})/i;
  const m = cleaned.match(keyword);
  if (m) return m[1];
  // fallback: primeiro grupo isolado de 5-7 dígitos
  const fallback = cleaned.match(/\b(\d{5,7})\b/);
  return fallback ? fallback[1] : null;
}

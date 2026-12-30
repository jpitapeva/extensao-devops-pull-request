import fetch from 'node-fetch';

const FOUNDRY_SCOPE = 'https://ai.azure.com/.default';
const LOGIN_URL = 'https://login.microsoftonline.com';
const RENEW_BEFORE_MS = 5 * 60 * 1000;

export type AuthHeaders = () => Promise<Record<string, string>>;

export function createAuthHeaders(
  apiKey: string | undefined,
  useBearer: boolean,
  tenantId: string | undefined,
  clientId: string | undefined,
  clientSecret: string | undefined,
  loginUrl: string = LOGIN_URL
): AuthHeaders {
  if (tenantId && clientId && clientSecret) {
    let token = '';
    let expiresAt = 0;

    // Chamado antes de cada requisição: reaproveita o token e renova 5 minutos antes de expirar
    return async () => {
      if (Date.now() >= expiresAt - RENEW_BEFORE_MS) {
        const response = await fetch(`${loginUrl}/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`, {
          method: 'POST',
          body: new URLSearchParams({
            grant_type: 'client_credentials',
            client_id: clientId,
            client_secret: clientSecret,
            scope: FOUNDRY_SCOPE
          })
        });
        const result: any = await response.json().catch(() => ({}));
        if (!response.ok || !result.access_token) {
          throw new Error(`Falha ao obter token do Entra ID. HTTP ${response.status}: ${result.error_description ?? result.error ?? 'sem detalhes'}`);
        }
        token = result.access_token;
        expiresAt = Date.now() + Number(result.expires_in) * 1000;
        console.log(`Token do Entra ID obtido, valido por ${Math.floor(Number(result.expires_in) / 60)} minutos.`);
      }
      return { Authorization: `Bearer ${token}` };
    };
  }

  if (tenantId || clientId || clientSecret) {
    throw new Error('Informe entra_tenant_id, entra_client_id e entra_client_secret juntos.');
  }
  if (!apiKey) {
    throw new Error('Informe api_key ou as credenciais entra_tenant_id, entra_client_id e entra_client_secret.');
  }

  const headers: Record<string, string> = useBearer
    ? { Authorization: `Bearer ${apiKey}` }
    : { 'api-key': apiKey };
  return async () => headers;
}

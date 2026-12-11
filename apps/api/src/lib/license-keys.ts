// Chaves públicas que conferem as licenças (INS-03). A privada de produção
// fica com o fornecedor, fora do repositório (A:\Ferramentas\sprezza-license).
export const PRODUCTION_LICENSE_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAkJ3YUY/WdQ3zFQceZhOtZ4ZXcPV61tPx1Vd9mIDnYL4=
-----END PUBLIC KEY-----
`;

/**
 * Chave de desenvolvimento e testes. A privada correspondente está em
 * apps/api/dev-license/ (pública de propósito): por isso só vale fora de produção.
 */
export const DEV_LICENSE_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAuJfj5n/kZcGuSzjU7wfANyYIRdq6qo8STAa0DmyGJGk=
-----END PUBLIC KEY-----
`;

/**
 * Chaves aceitas pelo servidor. No pacote de instalação (`build.mjs` troca
 * `process.env.SPREZZA_BUILD` por "production" na compilação) só vale a do
 * fornecedor, mesmo que alguém mude o NODE_ENV do serviço.
 */
export function serverLicenseKeys(env: NodeJS.ProcessEnv = process.env): string[] {
  const production = process.env.SPREZZA_BUILD === "production" || env.NODE_ENV === "production";
  return production ? [PRODUCTION_LICENSE_KEY] : [PRODUCTION_LICENSE_KEY, DEV_LICENSE_KEY];
}

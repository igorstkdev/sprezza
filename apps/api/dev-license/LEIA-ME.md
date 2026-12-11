# Chave de licença de desenvolvimento

Par Ed25519 **só para desenvolvimento e testes** (seed, Vitest, Playwright).
A privada está no repositório de propósito: o servidor só aceita esta chave
quando `NODE_ENV` não é `production` (`src/lib/license-keys.ts`).

A chave de produção é outra e fica fora do repositório.

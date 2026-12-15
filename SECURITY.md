# Segurança

## Relatar uma vulnerabilidade

Não abra issue pública. Use **Security › Report a vulnerability** neste repositório (relato privado do GitHub).

## O que está neste repositório de propósito

- `apps/api/dev-license/` traz a chave **de desenvolvimento** da licença, inclusive a privada. Ela serve só para rodar e testar localmente: o pacote de produção é compilado para aceitar apenas a chave do fornecedor (`apps/api/src/lib/license-keys.ts`), que não fica no repositório.
- Senhas de banco em `docker-compose.yml`, `.env.example` e nos testes são de ambiente de desenvolvimento, sem uso fora dele.
- Os dados de demonstração (pessoas, empresas e projetos) são fictícios.

## O que nunca vai para o repositório

Arquivos `.env`, a chave privada de licença de produção, certificados (`.pfx`, `.cer`), backups (`.dump`), licenças de clientes (`.lic`) e a pasta de saída do instalador. Todos estão no `.gitignore`.

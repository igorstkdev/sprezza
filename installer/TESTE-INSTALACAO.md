# Sprezza — roteiro de teste da instalação limpa

Critério da fatia 12 (§12.1): **instalação limpa numa máquina Windows nova**.
Use uma máquina ou VM com Windows 10/11 ou Server 2019+ (x64) sem Node.js nem PostgreSQL.

## Antes

1. Gere a licença da organização de teste (na máquina do fornecedor):
   ```powershell
   pnpm exec tsx scripts/license/sign.ts --key A:\Ferramentas\sprezza-license\sprezza-license-private.pem --org-name "Empresa Teste" --max-users 5 --valid-until 2027-12-31 --out empresa-teste.lic
   ```
2. Copie `Sprezza-Setup-<versão>.exe` e `empresa-teste.lic` para a máquina nova.

## Instalação

3. Execute o instalador como administrador. O Windows SmartScreen avisa (o `.exe` não tem assinatura de código): "Mais informações" → "Executar assim mesmo".
4. No assistente: pasta de dados (padrão `C:\ProgramData\Sprezza`), portas (8443 e 5442), a licença e o Administrador inicial.
5. Ao terminar, confira:
   - [ ] Serviços `SprezzaPostgreSQL` e `SprezzaAPI` em execução, com inicialização automática (`services.msc`).
   - [ ] `https://localhost:8443` abre a tela de login. O aviso de certificado é esperado: o certificado é autoassinado. Para confiar nele, importe `<pasta de dados>\sprezza-certificado.cer` em "Autoridades de Certificação Raiz Confiáveis".
   - [ ] De outra máquina da rede: `https://<nome do servidor>:8443`.
   - [ ] O login do Administrador pede a troca da senha provisória antes de qualquer outra tela.
   - [ ] **Administração → Licença** mostra a organização, o limite de 5 usuários e a validade.
   - [ ] Criar usuários até o limite. O 6º é recusado com INS-01.
   - [ ] **Administração → Backups → Fazer backup agora** grava um arquivo em `<pasta de dados>\backups`.
   - [ ] Reiniciar a máquina: os dois serviços voltam sozinhos. No dia seguinte, depois das 02:00, existe um backup `auto`.
   - [ ] `<pasta de dados>\config` só abre para Administradores.

## Restauração

6. Crie um projeto, faça um backup, crie outro projeto e restaure o backup. Ao confirmar, digite o nome do arquivo.
   - [ ] A tela mostra a manutenção e volta para o login.
   - [ ] Só o primeiro projeto existe, e há um backup `pre-restore`.

## Atualização

7. Gere um instalador com versão maior (`apps/api/package.json`) e execute-o sobre a instalação.
   - [ ] O assistente não pede dados de novo.
   - [ ] Aparece um backup `pre-update` em `<pasta de dados>\backups`.
   - [ ] Os dados continuam lá e os serviços voltam.

## Desinstalação

8. Painel de Controle → Desinstalar o Sprezza.
   - [ ] Os serviços e a regra de firewall somem.
   - [ ] A pasta de dados continua lá (banco, backups, anexos).

Registre o resultado e a versão testada em `docs/progresso.md`.

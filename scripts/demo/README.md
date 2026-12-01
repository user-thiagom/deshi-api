# Demonstração acadêmica do DESHI

O conjunto usa somente contas fictícias no domínio reservado `deshi.test`. A senha vem de `DEMO_PASSWORD`; é armazenada com bcrypt de custo 10, como no cadastro normal. Os programas e modelos indicam que são de demonstração. Biografia e objetivos não têm campos próprios no schema atual.

## Preparação

Use Node e o Prisma Client do projeto. Configure `DATABASE_URL` e `DIRECT_URL` privadamente. Para o backup, `DIRECT_URL` precisa ser direta e apontar para o mesmo endpoint Neon, database e schema da conexão do runtime. Em um PostgreSQL local, ambas podem apontar para o mesmo serviço. As migrations existentes de modelos e perfis só são necessárias para suas respectivas partes opcionais. O catálogo incremental usa as tabelas de catálogo existentes.

```bash
npm run build
node --test tests/demo-f.test.mjs tests/hotfix-e1.test.mjs
base=2026-11-30
node scripts/demo/cli.mjs catalog --dry-run
node scripts/demo/cli.mjs demo --base-date "$base" --dry-run
```

O dry-run abre uma transação somente leitura. A saída mostra o destino sanitizado, as contagens esperadas, as partes opcionais ausentes, os programas e os IDs das sessões de referência. Os IDs usam uma semente fixa e a data-base. Reutilize a mesma data para repetir, conferir ou remover. Uma data-base diferente gera outros IDs e é bloqueada se os e-mails já existirem.

## Confirmação do destino público

Confira o deployment ativo e compare o endpoint, a branch, o database e o schema usados pelo runtime da API com o resultado do dry-run. A origem do frontend deve estar no CORS, e o bundle deve apontar para a API HTTPS. Com acesso administrativo indisponível, a alternativa é uma conta-canário única e explicitamente autorizada. Compare o ID retornado pelo login público ao ID lido por consulta somente leitura na Neon. Faça o login em contexto novo e confirme uma leitura autenticada posterior do mesmo perfil. O teste não deve usar tokens antigos, contas pessoais ou permissões administrativas. Até essa confirmação, mantenha a população no PostgreSQL descartável.

## Backup e aplicação autorizada

Somente após confirmar o destino e receber autorização explícita para escrita, copie a confirmação produzida no dry-run. O arquivo de backup é criado com modo 0600 e precisa permanecer em armazenamento privado. Use `pg_dump` compatível com a versão do servidor. As duas operações são separadas e uma repetição insere zero linhas.

```bash
umask 077
pasta=$(mktemp -d "${TMPDIR:-/tmp}/deshi-demo-backup.XXXXXXXX")
backup="$pasta/public.dump"
node scripts/demo/backup.mjs "$backup"
pg_restore --list "$backup" | head -20

read -r -p 'Confirmação exata do dry-run: ' destino
read -rs -p 'Senha inicial de demonstração: ' DEMO_PASSWORD
printf '\n'
export DEMO_PASSWORD

node scripts/demo/cli.mjs catalog --apply --confirm-target "$destino" --backup "$backup"
node scripts/demo/cli.mjs demo --base-date "$base" --apply --confirm-target "$destino" --backup "$backup"
unset DEMO_PASSWORD
node scripts/demo/cli.mjs demo --base-date "$base" --dry-run
```

Intencionalmente sem modelos particulares ou perfis, use `--core-only`. Quando as tabelas não existem, a CLI indica cada grupo indisponível e prepara a parte principal. Os seis modelos oficiais de musculação já existentes permanecem disponíveis. A API inclui um modelo novo somente quando cada atividade referenciada existir no catálogo padrão efetivo e sua prescrição for válida na definição persistida.

## Roteiro

| Conta | Demonstração |
| --- | --- |
| `rafael@deshi.test` | Quatro alunos, modelos de Musculação e CrossFit, resultados profissionais e prescrição |
| `andre@deshi.test` | Quatro alunos, cinco modalidades, modelos particulares e comparações |
| `lucas@deshi.test` | Superiores C para os gestos com mídia. Superiores A para tempos, repetições, volume e progressão da carga no Supino reto |
| `mariana@deshi.test` | Evolução corporal de 84,6 para 78,2 kg e sessão incompleta em `scenarios.mariana.partial` |
| `pedro@deshi.test` | Força A. Comparação das versões em `scenarios.pedro.series`, com redução de carga seguida de retomada |
| `beatriz@deshi.test` | CrossFit. Compare os registros de 3, 4, 4 e 5 rounds com a meta de 5 |
| `gabriel@deshi.test` | Resistência em rounds. Descansos médios de 125, 110, 97 e 92 s frente a 90 s |
| `camila@deshi.test` | Resistência. Distância, duração e ritmo de crawl quando há medidas da mesma unidade |
| `bruno@deshi.test` | Saque. Quantidades de 45, 62, 58 e 80 |
| `juliana@deshi.test` | Mobilidade. Duração de 18, 25, 23 e 35 min e estabilidade corporal |

Salve o JSON final do dry-run em armazenamento privado. Use `scenarios.<aluno>.highlight` nas rotas `/professional/sessions/<id>` e `/sessions/<id>`. Para execução use `/sessions/preview/<liveProgram>`. Depois de publicar, valide com novos contextos Chromium e Firefox, em desktop e mobile. Faça os dois logins, abra sessões antigas, confira os gráficos e execute o treino autorizado. Recarregue e consulte o resultado persistido. A verificação complementar em aparelho físico, de preferência em rede móvel, é separada.

## Remoção exclusiva

Com autorização de remoção e um novo backup do mesmo destino, execute:

```bash
node scripts/demo/cli.mjs demo --base-date "$base" --remove --confirm-target "$destino" --backup "$backup"
```

A remoção verifica identidades, bloqueia as chaves pai e interrompe a transação se houver dependências externas ou dados adicionados fora do conjunto. Uma sessão iniciada ao vivo só é incluída quando pertence ao mesmo trio de programa, aluno e profissional de demonstração. Atividades do catálogo ficam preservadas porque podem ser utilizadas por outros usuários.

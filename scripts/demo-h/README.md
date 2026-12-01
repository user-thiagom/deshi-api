# Etapa H · Atualização dos dados acadêmicos

As fichas em `fichas.mjs` são exemplos fictícios para revisão profissional. A atualização usa os IDs da Etapa F com data-base UTC fixa em 2026-11-30, confere identidade, vínculos ativos, modalidade e propriedade. Os valores das metas, os históricos e as pesagens continuam associados a contas fictícias.

Os programas e modelos particulares só passam da configuração esperada em F para H. Uma edição divergente interrompe a operação. A atualização preserva os IDs dos pais, incrementa a versão dos programas e mantém ícones e valores dos perfis. As mídias são associadas apenas quando o registro padrão exato tem URL vazia. Os snapshots já gravados ficam intactos. Modelos oficiais continuam em JSON versionado.

## Preparação e leitura

Configure `DATABASE_URL` e `DIRECT_URL` de forma privada para o mesmo endpoint, branch, database e schema. Use o endereço do frontend que servirá a mídia. A execução sem modo explícito é somente leitura, assim como o dry-run.

```bash
npm run build
node --test tests/demo-h.test.mjs tests/demo-f.test.mjs tests/hotfix-e1.test.mjs
frontend=https://deshi-web-two.vercel.app
node scripts/demo-h/cli.mjs --dry-run --asset-origin "$frontend"
```

Revise o destino, as contagens e a lista de mídias. O dry-run verifica o banco e calcula a projeção a partir das associações armazenadas. A verificação HTTP dos arquivos ocorre em `--apply`. O DTO de relatórios e o schema Prisma permanecem no contrato atual.

## Aplicação autorizada

Publique antes os arquivos WebM/JPEG no frontend. A API precisa do novo build para expor os modelos oficiais revisados. Use `pg_dump` e `pg_restore` compatíveis com a versão do servidor. Mantenha o diretório privado, fora do Git e em lugar que possa ser recuperado durante a janela de homologação.

```bash
umask 077
pasta=$(mktemp -d "$HOME/deshi-etapa-h.XXXXXXXX")
backup="$pasta/antes-h.dump"
journal="$pasta/alteracoes-h.json"
read -r -p 'Confirmação exata do dry-run: ' destino

node scripts/demo-h/cli.mjs --make-backup --confirm-target "$destino" --backup "$backup"
node scripts/demo-h/cli.mjs --apply --asset-origin "$frontend" \
  --confirm-target "$destino" --backup "$backup" --journal "$journal"
node scripts/demo-h/cli.mjs --dry-run --asset-origin "$frontend"
```

O backup tem recibo com confirmação de destino e SHA-256. A aplicação valida MIME e SHA-256 dos arquivos publicados. A transação registra as alterações em um journal privado antes da primeira escrita. Uma segunda aplicação bem-sucedida informa zero alterações. Em caso de P2028, falha de transporte ou saída incerta, consulte o dry-run antes de qualquer nova tentativa. Use os mesmos argumentos e o mesmo journal. O script não repete automaticamente escritas.

## Reversão autorizada

Use a confirmação, origem e journal da aplicação. O comando confere o conteúdo atual e interrompe a reversão se encontrar uma edição que não corresponde ao journal. A reversão das fichas mantém o versionamento monotônico, inclusive se sessões já tiverem sido abertas depois de H. Uma aplicação posterior à reversão requer revisão da versão de partida. O rollback de implantação dos modelos oficiais é separado e pode publicar novamente o build anterior da API.

```bash
node scripts/demo-h/cli.mjs --rollback --asset-origin "$frontend" \
  --confirm-target "$destino" --backup "$backup" --journal "$journal"
```

Consulte um programa atualizado do Lucas, abra uma versão histórica de Força A do Pedro e confira o crawl da Camila. O relatório antigo pode mostrar uma mídia equivalente verificada quando o snapshot não a contém. Esse fallback é de apresentação e não altera o snapshot.

## Complemento exclusivo de mídias

Use `--media-only` para restringir a execução aos registros do lote `h-complemento` no manifesto. Esse modo só valida as atividades padrão e modifica `Activity.mediaUrl` nas linhas selecionadas com URL vazia. Valores já presentes são preservados. Utilize um journal exclusivo do complemento. O backend publicado pode continuar no build atual, pois a alteração de catálogo é executada pelo CLI local. Publique primeiro os novos arquivos e créditos do frontend.

```bash
frontend=https://deshi-web-two.vercel.app
node scripts/demo-h/cli.mjs --media-only --dry-run --asset-origin "$frontend"
umask 077
pasta=$(mktemp -d "$HOME/deshi-h-midias.XXXXXXXX")
backup="$pasta/antes-midias.dump"
journal="$pasta/complemento.json"
read -r -p 'Confirmação exata do dry-run: ' destino
node scripts/demo-h/cli.mjs --make-backup --confirm-target "$destino" --backup "$backup"
node scripts/demo-h/cli.mjs --media-only --apply --asset-origin "$frontend" \
  --confirm-target "$destino" --backup "$backup" --journal "$journal"
node scripts/demo-h/cli.mjs --media-only --dry-run --asset-origin "$frontend"
```

Para reverter exclusivamente o complemento autorizado, use o mesmo backup e journal.

```bash
node scripts/demo-h/cli.mjs --media-only --rollback --asset-origin "$frontend" \
  --confirm-target "$destino" --backup "$backup" --journal "$journal"
```

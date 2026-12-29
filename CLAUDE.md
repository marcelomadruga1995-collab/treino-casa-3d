# CasaFit 3D — Treino em Casa (2×5kg)

Aplicação web/PWA em PT-BR com 227 exercícios em 3D (modelo masculino) filtrados para peso corporal, dois halteres de 5kg e apoios de casa. Publicada no GitHub Pages (`.github/workflows/pages.yml`).

## Arquitetura e stack
- **Stack:** Vite 6, TypeScript 5.8, Three.js (`src/player/`), Vitest (`test/catalog.test.ts`), Node 22+.
- **Dados e assets 3D:** `public/data/catalog.json`, `public/data/clips/` (227 `.bin`), `public/data/rigs/` e `public/data/equipment/`.
- **App e estado:** `index.html`, `src/main.ts`, `src/style.css`, `src/data/workouts.ts`, `src/lib/storage.ts` (`localStorage` + backup JSON) e `src/lib/audio.ts` (Web Audio API).

## Regras de trabalho
- **Idioma e tom:** responder em português informal e direto ao ponto; interface 100% em PT-BR (mantendo busca por termos em inglês nos exercícios).
- **Fidelidade de dados e assets:** não inventar exercícios, clipes ou métricas. Toda ficha em `src/data/workouts.ts` precisa referenciar exclusivamente `exerciseId` existentes em `public/data/catalog.json`. Não remover nem renomear binários em `public/data/` sem pedido explícito.
- **Mudança mínima:** ao mexer em `src/main.ts`, `src/player/` ou `src/style.css`, faça a menor alteração necessária para resolver o problema sem reescrever o motor 3D nem criar abstrações desnecessárias.
- **Segurança/limites:** nunca apagar conteúdo irreversivelmente (as regras `deny` em `.claude/settings.json` bloqueiam comandos destrutivos) e nunca usar o nome ou marca `TalktoFit` na interface (ver `README.md`).
- **Trabalho conjunto (Claude Code × Antigravity):** dê `git pull --rebase` antes de iniciar; um foco por commit convencional; consulte `madOS/docs/SKILLS.md` antes de instalar skills externas (ex.: `Impeccable` na Onda 3 ou `Ponytail` na Onda 4).

## Verificação obrigatória
- Antes de declarar pronta qualquer mudança de código, rode `/verify` (`.claude/skills/verify/SKILL.md`), que executa `npm run check` (`vitest run` + `tsc --noEmit` + `vite build`) e confere invariantes de catálogo e PWA.

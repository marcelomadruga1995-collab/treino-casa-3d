---
name: verify
description: "Verifica mudanças no CasaFit 3D (treino-casa-3d) rodando a suíte de integridade dos 227 clipes 3D (vitest), typecheck TypeScript (tsc --noEmit) e build de produção (vite build), além de checagens de UX/PWA. Use antes de declarar pronta qualquer mudança de código, catálogo, ficha ou CSS; não use para alterações só de documentação."
user-invocable: true
---

Rode tudo a partir da raiz de `treino-casa-3d/`.

1. **Testes, typecheck e build:**
   - `npm run check` (executa `vitest run` sobre `test/catalog.test.ts` — validando todos os 227 clipes 3D, rigs, poses, pintura de músculos e fichas — seguido de `tsc --noEmit` e `vite build`).
   - Se `node_modules` não existir no ambiente atual, informe claramente antes de instalar dependências ou validar.

2. **Invariantes e casos de borda:**
   - Confirmar que nenhum clipe/rig em `public/data/` ficou órfão ou com referência quebrada em `src/data/workouts.ts`.
   - Confirmar que `dist/` não entrou para commit (já ignorado pelo `.gitignore`) e que nenhuma menção à marca `TalktoFit` apareceu na UI.
   - Se mexeu em `src/lib/storage.ts`: validar compatibilidade com backup/importação JSON e `localStorage` vazio ou legado.
   - Se mexeu em `index.html`, `src/main.ts` ou `src/style.css`: conferir no navegador (`npm run preview` ou `npm run dev` encerrado ao final) em `1440px` (desktop) e `390px` (mobile PWA) que há `0` erros no console JS, `0` scroll horizontal, player 3D carregando e controles de toque acessíveis.

3. **Relato obrigatório:**
   Informe exatamente quais comandos rodaram, contagem real de testes passou/falhou e, se algo falhou, cole o erro literal. Nunca declare validado sem executar.

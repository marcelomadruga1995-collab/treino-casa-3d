# CasaFit 3D — Treino em Casa (2×5kg)

Aplicação web de exercícios em 3D feita sob medida para treinar em casa usando apenas **peso corporal**, **dois halteres de 5kg** e **apoios comuns de casa** (cadeira/sofá, parede, degrau, toalha).

## O que tem aqui

- **227 exercícios em 3D (modelo masculino)** filtrados diretamente dos metadados reais dos clipes — zero aparelhos de academia, barra olímpica, polia ou smith.
- **100% em português (PT-BR)**, com busca que também reconhece nomes em inglês (`goblet`, `rdl`, `push up`, `arnold`, etc.).
- **Player 3D interativo**: gire o corpo em 360°, dê zoom, diminua a velocidade (`0.25×` a `2×`), navegue frame a frame, isole músculos clicando nos chips ou direto no corpo 3D e compare **erro comum vs. forma correta** com zoom automático na articulação.
- **Dicas práticas para 2×5kg** em cada exercício (cadência 3-1-1, variações unilaterais, pausas isométricas e substituições em casa).
- **7 fichas prontas** (Full Body A/B, Push, Pull, Legs Unilateral, Express 20 min e Mobilidade Pós-Escritório) + **montador de fichas próprias**.
- **Modo treino guiado** com o player 3D ao vivo, checklist de séries, cronômetro automático de descanso com aviso sonoro (Web Audio API) e timer para isometrias.
- **Histórico e backup local**: progresso salvo no navegador (`localStorage`) com exportação e importação em arquivo JSON.
- **Pronto para celular (PWA)** e publicação automática no **GitHub Pages**.

## Rodar localmente

Requer Node.js 22+.

```bash
npm install
npm run dev
```

Para validar todos os 227 clipes 3D e gerar o build de produção:

```bash
npm run check
```

## Créditos e Licença

O motor 3D, os modelos corporais e os arquivos de movimento são derivados do projeto open-source [talktofit-3d-exercises](https://github.com/cihataykas/talktofit-3d-exercises) criado por Cihat Aykas, distribuído sob a [Licença MIT](LICENSE). Este projeto não usa o nome nem a marca TalktoFit.

# ChesSken
App para jogar e treinar xadrez tanto para PC quanto para Celular, usando trieinos de tatico do chessTempo e biblioteca de aberturas e alguns engines

## Estado atual

App de xadrez offline para PC e iPhone. Um só código (TypeScript + Vite), sem servidor.

- `npm run dev` — desenvolvimento
- `npm run build` — app instalável (PWA, funciona offline) em `dist/`
- `npm run build:single` — um único arquivo, `dist-single/ChesSken.html`, que abre com duplo clique
- `npm test` — testes no navegador (requer Playwright)

| Arquivo | Papel |
|---|---|
| `src/board.ts` | Tabuleiro: arrastar, tocar, animações, setas, promoção. Não conhece as regras. |
| `src/game.ts` | Partida: lances, navegação, resultado, PGN (regras: chess.js) |
| `src/main.ts` | Tela, ajustes e atalhos |
| `src/sound.ts` | Sons: gravações de madeira e estilo digital |
| `src/openings.ts` | Treino de aberturas: repertório, repetição espaçada, linhas próprias |
| `src/data/courses.txt` | Repertórios prontos. Confira com `node tools/conferir-aberturas.cjs` depois de editar |
| `src/games.ts` | Aba Partidas: buscar do chess.com, relatório, rever e treinar os próprios erros |
| `src/play.ts`, `src/bot.ts` | Aba Jogar: revisão com treinador e desafio por rating |
| `src/tactics.ts` | Aba Táticas: meta de 20, escolha dos problemas, revisão dos erros |
| `src/puzzles.ts` | Base de problemas, temas, rating e tempo de referência |
| `src/review.ts` | Leitura das partidas e análise de cada erro (gravidade, tipo, se o adversário aproveitou) |
| `src/insights.ts` | Agrupa os erros e ordena pelo custo real |
| `src/db.ts`, `src/engine.ts` | Base no aparelho (IndexedDB) e Stockfish em segundo plano |
| `src/studio.ts` | Escolher sons lance a lance (só no PC) |
| `src/sounds/` | Gravações: `estilo-N.wav`; o estilo principal é `meu-evento-N.wav`, gravado num tabuleiro real |
| `src/pieces/` | Conjuntos de peças em SVG |

Créditos das peças: `chessken` adaptado de RhosGFX (CC0), com dama própria; `papercut` de Nikolay Anzarov (CC BY 4.0, filtro removido);
`cburnett` de Colin M.L. Burnett (BSD); `chessnut` de Alexis Luengas (Apache 2.0).
Sons de madeira: Impact Sounds, de Kenney (CC0).

`tools/gravador.html`: gravador guiado (PC) para criar sons a partir de um tabuleiro real. Abra com duplo clique. Depois, `python3 -I tools/preparar-sons.py sons-chessken.zip` corta e nivela; os tempos de cada batida estão no script e valem para o pacote atual.

Nomes das aberturas: lichess-org/chess-openings (CC0). Frequências dos lances: 50.799 partidas públicas do Lichess (CC0) entre jogadores abaixo de 1600; refaça com `tools/frequencias.py` depois de mudar `courses.txt`.

Em `courses.txt`, `##` abre uma seção, `@` marca o lance do adversário que dá nome à linha, `?` um erro dele e `?!` uma imprecisão. O planejamento está em `PLANO.md`.

## Custo de um erro

`custo = chance de vitória perdida × parte que restou depois da resposta do adversário`. A chance vem da avaliação do Stockfish (fórmula aberta do Lichess) e conta como erro a partir de 10 pontos. Um erro grave que ninguém castiga fica embaixo na lista; um menor, sempre castigado, sobe.

Cada posição recebe 3 mil nós, e os trechos suspeitos, 40 mil; ao mudar isso, suba `VERSION` em `src/review.ts` para as partidas guardadas serem refeitas.

O motor em `src/engine/` é o Stockfish.js 19 lite (GPL v3), sem modificações: veja `src/engine/LEIA-ME.md`.

## Problemas táticos

`src/data/puzzles.txt` vem da base aberta do Lichess (CC0), pela cópia em github.com/mcognetta/lichess-combined-puzzle-game-db. `node tools/preparar-taticas.cjs <arquivo.ndjson>` filtra os bem votados e confere cada solução. Os textos dos temas ficam em `src/data/themes.json`.

## Linhas de abertura

Em `src/data/courses.txt`, o que vem depois de ` | ` completa a linha até o 10º lance e foi gerado por `tools/estender-linhas.cjs` (motor mais comentários tirados da posição). O progresso e as frequências usam só a parte antes do ` | `. Depois de editar, rode `tools/conferir-aberturas.cjs` e `tools/frequencias.py`.

## Contra o computador

`src/bot.ts` escolhe os lances: o Stockfish dá nota a todos e o nível sorteia quanto "perder", com o perfil de erros medido em 220 partidas reais. A tabela `LEVELS` converte rating aproximado do chess.com em tamanho dos erros; veio de 360 partidas entre os próprios níveis. `src/play.ts` tem os modos Revisão e Desafio.

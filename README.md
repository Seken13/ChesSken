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
| `src/studio.ts` | Escolher sons lance a lance (só no PC) |
| `src/sounds/` | Gravações: `estilo-N.wav`; o estilo principal é `meu-evento-N.wav`, gravado num tabuleiro real |
| `src/pieces/` | Conjuntos de peças em SVG |

Créditos das peças: `chessken` adaptado de RhosGFX (CC0), com dama própria; `papercut` de Nikolay Anzarov (CC BY 4.0, filtro removido);
`cburnett` de Colin M.L. Burnett (BSD); `chessnut` de Alexis Luengas (Apache 2.0).
Sons de madeira: Impact Sounds, de Kenney (CC0).

`tools/gravador.html`: gravador guiado (PC) para criar sons a partir de um tabuleiro real. Abra com duplo clique. Depois, `python3 -I tools/preparar-sons.py sons-chessken.zip` corta e nivela; os tempos de cada batida estão no script e valem para o pacote atual.

Nomes das aberturas: lichess-org/chess-openings (CC0). Frequências dos lances: 50.799 partidas públicas do Lichess (CC0) entre jogadores abaixo de 1600; refaça com `tools/frequencias.py` depois de mudar `courses.txt`.

Em `courses.txt`, `##` abre uma seção, `@` marca o lance do adversário que dá nome à linha, `?` um erro dele e `?!` uma imprecisão. O planejamento está em `PLANO.md`.

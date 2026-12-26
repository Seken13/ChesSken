/** Stockfish em segundo plano. Tudo vai embutido: funciona sem rede e abrindo o arquivo com duplo clique. */
export interface Eval { cp: number; mate: number; pv: string[] }

let url: Promise<string> | undefined;
const source = () => (url ??= (async () => {
  const [{ default: js }, { default: b64 }] = await Promise.all([import('./engine/stockfish.js?raw'), import('./engine/stockfish.wasm?b64')]);
  // O motor buscaria o .wasm pela rede; aqui ele recebe os bytes embutidos.
  const feed = `{const s=atob("${b64}"),b=new Uint8Array(s.length);for(let i=0;i<s.length;i++)b[i]=s.charCodeAt(i);self.fetch=async()=>new Response(b,{headers:{'content-type':'application/wasm'}});}\n`;
  return URL.createObjectURL(new Blob([feed, js], { type: 'text/javascript' }));
})());
/** Baixa o motor antes da hora, para o app instalado já tê-lo sem rede. */
export const preload = () => { void source().catch(() => {}); };

export class Engine {
  private worker?: Worker;
  private last: Eval = { cp: 0, mate: 0, pv: [] };
  private many: Eval[] = [];
  private pvs = 1;
  private done?: (e: Eval) => void;
  private fail?: (e: Error) => void;
  private queue: Promise<unknown> = Promise.resolve();

  private async start() {
    const w = this.worker = new Worker(await source());
    await new Promise<void>((ok, no) => {
      const late = setTimeout(() => no(new Error('o motor não respondeu')), 30000);
      w.onerror = (e) => { clearTimeout(late); no(new Error(e.message || 'o motor não abriu')); };
      w.onmessage = ({ data }) => { if (data === 'uciok') { clearTimeout(late); ok(); } };
      w.postMessage('uci');
    });
    w.onerror = (e) => this.fail?.(new Error(e.message));
    w.onmessage = ({ data }) => this.read(String(data));
    w.postMessage('setoption name Hash value 16');
  }

  private read(l: string) {
    const s = l.match(/ score (cp|mate) (-?\d+)\b( \w*bound)?.*? pv (.+)/), k = +(l.match(/ multipv (\d+)/)?.[1] ?? 1) - 1;
    // "lowerbound"/"upperbound" é nota provisória (busca cortada no meio): só serve se não houver outra.
    if (s) { if (!s[3] || !this.many[k]) this.many[k] = { cp: s[1] === 'cp' ? +s[2] : Math.sign(+s[2]) * 10000, mate: s[1] === 'mate' ? +s[2] : 0, pv: s[4].trim().split(' ') }; }
    else if (l.startsWith('bestmove')) { this.last = this.many[0] ?? this.last; this.done?.(this.last); }
  }

  /** Avaliação do ponto de vista de quem joga. */
  analyse(fen: string, nodes: number, lines = 1): Promise<Eval> {
    const job = this.queue.then(async () => {
      if (!this.worker) await this.start();
      return new Promise<Eval>((ok, no) => {
        this.last = { cp: 0, mate: 0, pv: [] };
        this.many = [];
        if (lines !== this.pvs) this.worker!.postMessage(`setoption name MultiPV value ${this.pvs = lines}`);
        this.done = ok; this.fail = no;
        this.worker!.postMessage(`position fen ${fen}`);
        this.worker!.postMessage(`go nodes ${nodes}`);
      });
    });
    this.queue = job.catch(() => {});
    return job;
  }

  /** As `n` melhores continuações, da melhor para a pior. */
  lines(fen: string, nodes: number, n: number): Promise<Eval[]> { return this.analyse(fen, nodes, n).then(() => this.many.filter(Boolean)); }

  close() { this.worker?.terminate(); this.worker = undefined; }
}

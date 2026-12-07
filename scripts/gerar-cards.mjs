// Gera os cards de estatísticas do perfil (stats, linguagens e sequência) como SVG.
// Roda no GitHub Actions com GITHUB_TOKEN. Uso local de teste: MOCK=1 node scripts/gerar-cards.mjs
import { writeFileSync, mkdirSync } from "node:fs";

const USER = process.env.GH_USER || "heloisaFogaca";
const TOKEN = process.env.GITHUB_TOKEN;
const OUT = process.env.OUT_DIR || "cards";

const C = {
  bg: "#0d0a1f",
  border: "#6d28d9",
  title: "#f9a8d4",
  text: "#e9d5ff",
  muted: "#a5a3c2",
  icon: "#c084fc",
  ring: "#a855f7",
  accent: "#f9a8d4",
  track: "#2a2350",
};
const FONT = "'Segoe UI', Ubuntu, 'Helvetica Neue', Arial, sans-serif";
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const num = (n) => n.toLocaleString("pt-BR");
const fmtData = (iso, comAno = true) => {
  const [y, m, d] = iso.split("-").map(Number);
  return comAno ? `${d} ${MESES[m - 1]} ${y}` : `${d} ${MESES[m - 1]}`;
};

async function gql(query, variables = {}) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${TOKEN}`, "Content-Type": "application/json", "User-Agent": "cards-perfil" },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (json.errors) throw new Error(JSON.stringify(json.errors));
  return json.data;
}

async function coletar() {
  const agora = new Date();
  const anoAtual = agora.getUTCFullYear();
  const base = await gql(
    `query($login:String!, $from:DateTime!) {
      user(login:$login) {
        name createdAt
        followers { totalCount }
        pullRequests { totalCount }
        issues { totalCount }
        repositoriesContributedTo(contributionTypes:[COMMIT, ISSUE, PULL_REQUEST, REPOSITORY]) { totalCount }
        contributionsCollection(from:$from) { totalCommitContributions restrictedContributionsCount totalPullRequestReviewContributions }
        repositories(first:100, ownerAffiliations:OWNER, isFork:false) {
          nodes {
            stargazerCount
            languages(first:10, orderBy:{field:SIZE, direction:DESC}) { edges { size node { name color } } }
          }
        }
      }
    }`,
    { login: USER, from: `${anoAtual}-01-01T00:00:00Z` }
  );
  const u = base.user;

  // Calendário de contribuições ano a ano, desde a criação da conta
  const dias = new Map();
  const anoInicio = new Date(u.createdAt).getUTCFullYear();
  for (let ano = anoInicio; ano <= anoAtual; ano++) {
    const d = await gql(
      `query($login:String!, $from:DateTime!, $to:DateTime!) {
        user(login:$login) { contributionsCollection(from:$from, to:$to) {
          contributionCalendar { weeks { contributionDays { date contributionCount } } }
        } }
      }`,
      { login: USER, from: `${ano}-01-01T00:00:00Z`, to: `${ano}-12-31T23:59:59Z` }
    );
    for (const w of d.user.contributionsCollection.contributionCalendar.weeks)
      for (const day of w.contributionDays) dias.set(day.date, day.contributionCount);
  }

  const linguagens = {};
  let estrelas = 0;
  for (const r of u.repositories.nodes) {
    estrelas += r.stargazerCount;
    for (const e of r.languages.edges) {
      const l = (linguagens[e.node.name] ||= { size: 0, color: e.node.color || C.icon });
      l.size += e.size;
    }
  }

  return {
    nome: u.name || USER,
    estrelas,
    commits: u.contributionsCollection.totalCommitContributions + u.contributionsCollection.restrictedContributionsCount,
    reviews: u.contributionsCollection.totalPullRequestReviewContributions,
    prs: u.pullRequests.totalCount,
    issues: u.issues.totalCount,
    contribuiu: u.repositoriesContributedTo.totalCount,
    seguidores: u.followers.totalCount,
    ano: anoAtual,
    linguagens,
    dias: [...dias.entries()].sort(([a], [b]) => (a < b ? -1 : 1)),
    hoje: agora.toISOString().slice(0, 10),
  };
}

function mock() {
  const dias = [];
  const d = new Date("2023-03-01");
  const hoje = "2026-12-07";
  while (d.toISOString().slice(0, 10) <= hoje) {
    const iso = d.toISOString().slice(0, 10);
    dias.push([iso, Math.random() < 0.45 ? Math.ceil(Math.random() * 6) : 0]);
    d.setUTCDate(d.getUTCDate() + 1);
  }
  for (let i = 1; i <= 5; i++) dias[dias.length - i][1] = 2;
  return {
    nome: "Heloísa Fogaça", estrelas: 7, commits: 312, reviews: 4, prs: 41, issues: 12, contribuiu: 15, seguidores: 13, ano: 2026,
    linguagens: { Java: { size: 500000, color: "#b07219" }, TypeScript: { size: 260000, color: "#3178c6" }, Dart: { size: 120000, color: "#00B4AB" }, JavaScript: { size: 90000, color: "#f1e05a" }, CSS: { size: 40000, color: "#563d7c" }, HTML: { size: 20000, color: "#e34c26" } },
    dias, hoje,
  };
}

// Mesma fórmula de ranking do github-readme-stats
function rank(s) {
  const exp = (x) => 1 - 2 ** -x;
  const logn = (x) => x / (1 + x);
  const W = { c: 2, p: 3, i: 1, r: 1, s: 4, f: 1 };
  const total = Object.values(W).reduce((a, b) => a + b, 0);
  const r =
    1 -
    (W.c * exp(s.commits / 250) + W.p * exp(s.prs / 50) + W.i * exp(s.issues / 25) + W.r * exp(s.reviews / 2) +
      W.s * logn(s.estrelas / 50) + W.f * logn(s.seguidores / 10)) / total;
  const pct = r * 100;
  const th = [1, 12.5, 25, 37.5, 50, 62.5, 75, 87.5, 100];
  const lv = ["S", "A+", "A", "A-", "B+", "B", "B-", "C+", "C"];
  return { nivel: lv[th.findIndex((t) => pct <= t)], pct };
}

const card = (w, h, corpo, titulo) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(titulo)}">
  <style>
    .t{font:600 18px ${FONT};fill:${C.title}}
    .l{font:600 14px ${FONT};fill:${C.text}}
    .v{font:700 14px ${FONT};fill:${C.text}}
    .s{font:400 12px ${FONT};fill:${C.muted}}
    .in{animation:in .6s ease-out both}
    @keyframes in{from{opacity:0}to{opacity:1}}
  </style>
  <rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="10" fill="${C.bg}" stroke="${C.border}"/>
  ${corpo}
</svg>`;

const ICONES = {
  estrela: `<path d="M8 1.5l1.9 4 4.4.5-3.3 3 .9 4.3L8 11.1 4.1 13.3 5 9 1.7 6l4.4-.5z" fill="none" stroke="${C.icon}" stroke-width="1.4" stroke-linejoin="round"/>`,
  commit: `<circle cx="8" cy="8" r="6.2" fill="none" stroke="${C.icon}" stroke-width="1.4"/><path d="M8 4.5V8l2.5 1.6" fill="none" stroke="${C.icon}" stroke-width="1.4" stroke-linecap="round"/>`,
  pr: `<circle cx="4" cy="3.5" r="1.8" fill="none" stroke="${C.icon}" stroke-width="1.4"/><circle cx="4" cy="12.5" r="1.8" fill="none" stroke="${C.icon}" stroke-width="1.4"/><circle cx="12" cy="12.5" r="1.8" fill="none" stroke="${C.icon}" stroke-width="1.4"/><path d="M4 5.3v5.4M12 10.7V6a2 2 0 0 0-2-2H7.5M9 2.5L7.5 4 9 5.5" fill="none" stroke="${C.icon}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  issue: `<circle cx="8" cy="8" r="6.2" fill="none" stroke="${C.icon}" stroke-width="1.4"/><circle cx="8" cy="8" r="1.6" fill="${C.icon}"/>`,
  repo: `<path d="M3 2.5h8.5a1 1 0 0 1 1 1v10H4.5A1.5 1.5 0 0 1 3 12V2.5zM3 12a1.5 1.5 0 0 1 1.5-1.5h8" fill="none" stroke="${C.icon}" stroke-width="1.4" stroke-linejoin="round"/>`,
};

function cardStats(s) {
  const { nivel, pct } = rank(s);
  const linhas = [
    ["estrela", "Total de estrelas", s.estrelas],
    ["commit", `Commits em ${s.ano}`, s.commits],
    ["pr", "Pull requests", s.prs],
    ["issue", "Issues", s.issues],
    ["repo", "Contribuiu em", s.contribuiu],
  ];
  const R = 40, circ = 2 * Math.PI * R;
  const prog = Math.max(0.05, (100 - pct) / 100);
  const corpo = `
  <text x="25" y="36" class="t in">Estatísticas da Heloísa no GitHub</text>
  ${linhas.map(([ic, label, v], i) => `
  <g class="in" style="animation-delay:${150 + i * 120}ms" transform="translate(25, ${62 + i * 25})">
    <g transform="translate(0,-12)">${ICONES[ic]}</g>
    <text x="25" y="0" class="l">${esc(label)}:</text>
    <text x="205" y="0" class="v">${num(v)}</text>
  </g>`).join("")}
  <g transform="translate(385, 112)">
    <circle r="${R}" fill="none" stroke="${C.ring}" stroke-opacity=".2" stroke-width="6"/>
    <circle r="${R}" fill="none" stroke="${C.ring}" stroke-width="6" stroke-linecap="round"
      stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="${(circ * (1 - prog)).toFixed(2)}" transform="rotate(-90)">
      <animate attributeName="stroke-dashoffset" from="${circ.toFixed(2)}" to="${(circ * (1 - prog)).toFixed(2)}" dur="1.2s" fill="freeze"/>
    </circle>
    <text y="8" text-anchor="middle" style="font:800 24px ${FONT};fill:${C.text}">${nivel}</text>
  </g>`;
  return card(467, 195, corpo, "Estatísticas do GitHub");
}

function cardLinguagens(s) {
  const lista = Object.entries(s.linguagens).sort((a, b) => b[1].size - a[1].size).slice(0, 5);
  const total = lista.reduce((a, [, l]) => a + l.size, 0) || 1;
  const larg = 250;
  const corpo = `
  <text x="25" y="36" class="t in">Linguagens mais usadas</text>
  ${lista.map(([nome, l], i) => {
    const p = (l.size / total) * 100;
    return `
  <g class="in" style="animation-delay:${150 + i * 120}ms" transform="translate(25, ${62 + i * 26})">
    <text x="0" y="0" class="s" style="fill:${C.text}">${esc(nome)}</text>
    <text x="${larg}" y="0" text-anchor="end" class="s">${p.toFixed(2).replace(".", ",")}%</text>
    <rect x="0" y="6" width="${larg}" height="7" rx="3.5" fill="${C.track}"/>
    <rect x="0" y="6" width="${Math.max(4, (larg * p) / 100).toFixed(1)}" height="7" rx="3.5" fill="${l.color}"/>
  </g>`;
  }).join("")}`;
  return card(300, 195, corpo, "Linguagens mais usadas");
}

function sequencias(dias, hoje) {
  let total = 0, primeira = null;
  let maior = { n: 0, ini: null, fim: null }, run = { n: 0, ini: null };
  for (const [d, c] of dias) {
    if (d > hoje) break;
    total += c;
    if (c > 0) {
      if (!primeira) primeira = d;
      if (run.n === 0) run.ini = d;
      run.n++;
      if (run.n > maior.n) maior = { n: run.n, ini: run.ini, fim: d };
    } else run = { n: 0, ini: null };
  }
  // sequência atual: se hoje ainda não tem contribuição, conta até ontem
  const ate = dias.filter(([d]) => d <= hoje);
  let i = ate.length - 1;
  if (i >= 0 && ate[i][1] === 0) i--;
  let atual = { n: 0, ini: null, fim: null };
  if (i >= 0 && ate[i][1] > 0) {
    atual.fim = ate[i][0];
    while (i >= 0 && ate[i][1] > 0) { atual.n++; atual.ini = ate[i][0]; i--; }
  }
  return { total, primeira, maior, atual };
}

function cardSequencia(s) {
  const q = sequencias(s.dias, s.hoje);
  const periodo = (a, b) => (!a ? "Sem contribuições" : a === b ? fmtData(a) : `${fmtData(a, a.slice(0, 4) !== b.slice(0, 4))} - ${fmtData(b)}`);
  const W = 495, H = 195, col = W / 3;
  const coluna = (x, valor, label, sub, cor, delay) => `
  <g class="in" style="animation-delay:${delay}ms" transform="translate(${x}, 0)">
    <text y="88" text-anchor="middle" style="font:700 28px ${FONT};fill:${cor}">${num(valor)}</text>
    <text y="122" text-anchor="middle" class="s" style="fill:${cor}">${esc(label)}</text>
    <text y="145" text-anchor="middle" class="s">${esc(sub)}</text>
  </g>`;
  const cx = col * 1.5;
  const corpo = `
  <line x1="${col}" y1="28" x2="${col}" y2="168" stroke="${C.border}" stroke-opacity=".7"/>
  <line x1="${col * 2}" y1="28" x2="${col * 2}" y2="168" stroke="${C.border}" stroke-opacity=".7"/>
  ${coluna(col / 2, q.total, "Total de contribuições", q.primeira ? `${fmtData(q.primeira)} - Presente` : "", C.accent, 100)}
  ${coluna(col * 2.5, q.maior.n, "Maior sequência", periodo(q.maior.ini, q.maior.fim), C.accent, 300)}
  <g class="in" style="animation-delay:200ms">
    <circle cx="${cx}" cy="72" r="40" fill="none" stroke="${C.ring}" stroke-width="5"/>
    <rect x="${cx - 13}" y="20" width="26" height="26" fill="${C.bg}"/>
    <path transform="translate(${cx}, 35)" d="M0 -12 C5 -6 8 -2 8 3 A8 8 0 0 1 -8 3 C-8 -1 -5 -3 -4 -7 C-2 -4 -1 -3 0 -2 C1 -5 1 -9 0 -12Z" fill="${C.accent}"/>
    <text x="${cx}" y="83" text-anchor="middle" style="font:700 28px ${FONT};fill:${C.text}">${num(q.atual.n)}</text>
    <text x="${cx}" y="140" text-anchor="middle" style="font:700 14px ${FONT};fill:${C.title}">Sequência atual</text>
    <text x="${cx}" y="162" text-anchor="middle" class="s">${esc(q.atual.n ? periodo(q.atual.ini, q.atual.fim) : "Bora codar hoje?")}</text>
  </g>`;
  return card(W, H, corpo, "Sequência de contribuições");
}

const dados = process.env.MOCK ? mock() : await coletar();
mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/stats.svg`, cardStats(dados));
writeFileSync(`${OUT}/linguagens.svg`, cardLinguagens(dados));
writeFileSync(`${OUT}/sequencia.svg`, cardSequencia(dados));
console.log("Cards gerados em", OUT);

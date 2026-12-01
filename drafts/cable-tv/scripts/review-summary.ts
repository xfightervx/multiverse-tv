/**
 * Aggregates director/reviews/<id>/review.json files: leaderboard by overall score, per-criterion
 * averages, and every issue/improvement grouped by where it belongs.   npx tsx scripts/review-summary.ts
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

interface Review {
  scene: string;
  scores: Record<string, number>;
  issues: { t?: string; category?: string; severity?: string; cause?: string; detail?: string; evidence?: string }[];
  improvements: { where?: string; change?: string; why?: string }[];
  verdict?: string;
}

const dir = join(process.cwd(), 'director/reviews');
const prefix = process.argv[2] ?? 'lab-';
const all: Review[] = readdirSync(dir)
  .map((d) => join(dir, d, 'review.json'))
  .filter(existsSync)
  .map((f) => JSON.parse(readFileSync(f, 'utf8')) as Review);
const reviews = all.filter((r) => r.scene.startsWith(prefix));

// round comparison: same method id across lab- / lab2- / … prefixes
if (process.argv[2] === '--compare') {
  const method = (s: string) => s.replace(/^lab\d*-/, '');
  const rounds = [...new Set(all.map((r) => r.scene.match(/^lab\d*/)![0]))].sort();
  console.log(['method'.padEnd(22), ...rounds.map((r) => r.padStart(7))].join(' '));
  for (const m of [...new Set(all.map((r) => method(r.scene)))].sort()) {
    console.log([m.padEnd(22), ...rounds.map((r) => String(all.find((x) => x.scene === `${r}-${m}`)?.scores.overall ?? '-').padStart(7))].join(' '));
  }
  for (const r of rounds) {
    const rs = all.filter((x) => x.scene.startsWith(`${r}-`));
    const crit = [...new Set(rs.flatMap((x) => Object.keys(x.scores)))];
    console.log(`${r} averages: ` + crit.map((c) => `${c} ${(rs.reduce((s, x) => s + (x.scores[c] ?? 0), 0) / rs.length).toFixed(1)}`).join(', ') + `; high issues: ${rs.flatMap((x) => x.issues.filter((i) => i.severity === 'high')).length} (engine ${rs.flatMap((x) => x.issues.filter((i) => i.severity === 'high' && i.cause === 'engine')).length})`);
  }
  process.exit(0);
}

const criteria = [...new Set(reviews.flatMap((r) => Object.keys(r.scores)))];
console.log(`${reviews.length} reviews\n`);
console.log(['scene'.padEnd(26), ...criteria.map((c) => c.slice(0, 8).padStart(8))].join(' '));
for (const r of [...reviews].sort((a, b) => (b.scores.overall ?? 0) - (a.scores.overall ?? 0))) {
  console.log([r.scene.padEnd(26), ...criteria.map((c) => String(r.scores[c] ?? '-').padStart(8))].join(' '));
}
console.log(['AVERAGE'.padEnd(26), ...criteria.map((c) => (reviews.reduce((s, r) => s + (r.scores[c] ?? 0), 0) / reviews.length).toFixed(1).padStart(8))].join(' '));

const sev = { high: 0, med: 1, low: 2 } as Record<string, number>;
console.log('\nHIGH-SEVERITY ISSUES BY CAUSE:');
for (const cause of ['engine', 'generation', 'assets']) {
  const list = reviews.flatMap((r) => r.issues.filter((i) => i.severity === 'high' && i.cause === cause).map((i) => ({ ...i, scene: r.scene })));
  console.log(`\n[${cause}] ${list.length}`);
  for (const i of list.sort((a, b) => (sev[a.severity ?? 'low'] ?? 3) - (sev[b.severity ?? 'low'] ?? 3))) console.log(`  ${i.scene.replace('lab-', '')} @${i.t}: (${i.category}) ${i.detail}`);
}
console.log('\nIMPROVEMENTS BY WHERE:');
const byWhere = new Map<string, string[]>();
for (const r of reviews) for (const m of r.improvements) byWhere.set(m.where ?? '?', [...(byWhere.get(m.where ?? '?') ?? []), `${r.scene.replace('lab-', '')}: ${m.change}`]);
for (const [w, list] of byWhere) {
  console.log(`\n[${w}] ${list.length}`);
  for (const l of list) console.log(`  - ${l}`);
}

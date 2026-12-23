// Fixed coaching rules for a right-handed golfer. No network, no AI.
import { stats, shotCount } from './trackman.js';

export const DEFAULT_TARGETS = { ftp: 4, pathMin: -2, pathMax: 3, sdWood: 20, sdIron: 15, sdWedge: 10 };

export function kind(club) {
  const c = club.toLowerCase();
  if (/^d(r|river)?$/.test(c)) return 'driver';
  if (/^\d{1,2}(w|h)$/.test(c) && +c.match(/\d+/)[0] < 12) return 'wood';
  if (/w(edge)?$/.test(c) || /^(p|a|s|g|l)$/.test(c)) return 'wedge';
  return 'iron';
}
const ATTACK = { driver: [0, 4], wood: [-3, 1], iron: [-6, -2], wedge: [-7, -3] };

export function targetFor(club, metric, t) {
  const k = kind(club);
  if (metric === 'ftp') return [-t.ftp, t.ftp];
  if (metric === 'path') return [t.pathMin, t.pathMax];
  if (metric === 'attack') return ATTACK[k];
  if (metric === 'sd') return [0, k === 'wedge' ? t.sdWedge : k === 'iron' ? t.sdIron : t.sdWood];
  return null;
}

export const FIXES = {
  pathOut: {
    title: 'Swing path runs too far right', short: 'Path less to the right',
    why: 'The club travels well right of the target through the ball. It often makes the ball start right and curve left, because the face points left of the path.',
    thought: 'Chest turns through to the target',
    drills: [
      { name: 'Aim check', how: 'Lay a club on the ground pointing at the target. Set feet, hips and shoulders parallel to it before every ball. Aiming right makes the path go right too.' },
      { name: 'Block the inside', how: 'Put a headcover about 30 cm behind the ball and just inside the target line, on your side. Make half swings that miss it. If you hit it, the club came too far from the inside.' }],
    test: 'Club path' },
  pathIn: {
    title: 'Swing path cuts across to the left', short: 'Path less to the left',
    why: 'The club travels left of the target through the ball, which adds slice curve and costs distance.',
    thought: 'Start down with the lower body',
    drills: [
      { name: 'Aim check', how: 'Lay a club pointing at the target. Set feet, hips and shoulders parallel to it.' },
      { name: 'Block the outside', how: 'Put a headcover just outside the ball, on the far side. Make half swings that miss it.' }],
    test: 'Club path' },
  ftpClosed: {
    title: 'Club face closed to the path', short: 'Face less closed',
    why: 'The face points left of the direction the club is moving, so the ball curves left.',
    thought: 'Same grip, hold the finish',
    drills: [
      { name: 'Grip check', how: 'Look down at address. If you see three or more knuckles on your left hand, turn it slightly towards the target. Re-grip for every ball.' },
      { name: 'Hold the finish', how: 'Hit half swings and stop with the club at hip height. The toe should point up, not at the ground on the left.' }],
    test: 'Face to path' },
  ftpOpen: {
    title: 'Club face open to the path', short: 'Face less open',
    why: 'The face points right of the direction the club is moving, so the ball curves right.',
    thought: 'Toe up after impact',
    drills: [
      { name: 'Grip check', how: 'Look down at address. You should see two to three knuckles on your left hand.' },
      { name: 'Toe-up halves', how: 'Hit half swings and stop with the club at hip height. The toe should point to the sky.' }],
    test: 'Face to path' },
  attackShallow: {
    title: 'Not hitting down enough', short: 'Ball first, then ground',
    why: 'Irons and wedges work best when the club reaches the ball while still going down.',
    thought: 'Weight on the front foot',
    drills: [
      { name: 'Front-foot halves', how: 'Set about 60% of your weight on the front foot and keep it there. Hit half swings and brush the ground just after the ball.' },
      { name: 'Towel behind the ball', how: 'Lay a folded towel about 10 cm behind the ball. Miss the towel and strike the ball.' }],
    test: 'Attack angle' },
  attackSteep: {
    title: 'Hitting down too much', short: 'Shallower strike',
    why: 'A very steep strike adds spin and loses distance.',
    thought: 'Wide and smooth',
    drills: [
      { name: 'Brush the grass', how: 'Make practice swings that brush the ground without digging. Copy that feel with a ball.' },
      { name: 'Ball position', how: 'Move the ball one ball-width forward. With a driver, play it opposite your left heel and tee it higher.' }],
    test: 'Attack angle' },
  spread: {
    title: 'Distances vary too much', short: 'Same strike every time',
    why: 'A wide spread in carry usually comes from missing the centre of the face.',
    thought: 'Smooth 80% and balanced',
    drills: [
      { name: 'Find the centre', how: 'Mark the club face with foot spray or a dry-wipe pen. Hit 10 balls and count the centre strikes.' },
      { name: 'Smooth 80%', how: 'Hit 10 balls at 80% effort and hold the finish for three seconds. Only count shots you can hold.' }],
    test: 'Carry spread' },
};

export function clubIssues(c, t) {
  const s = stats(c), out = [];
  const add = (fix, metric, value, lim, scale, weight) => out.push({ fix, metric, value, score: Math.abs(value - lim) / scale * weight, club: c.club, name: c.name, n: s[metric === 'sd' ? 'carry' : metric].n });
  const range = (metric, lowFix, highFix, scale, w) => {
    if (!s[metric]) return;
    const [lo, hi] = targetFor(c.club, metric, t), v = s[metric].avg;
    if (v > hi) add(highFix, metric, v, hi, scale, w); else if (v < lo) add(lowFix, metric, v, lo, scale, w);
  };
  range('path', 'pathIn', 'pathOut', 5, 1);
  range('ftp', 'ftpClosed', 'ftpOpen', 4, 1);
  range('attack', 'attackSteep', 'attackShallow', 3, 0.7);
  const sd = s.carry?.sd, lim = targetFor(c.club, 'sd', t)[1];
  if (sd > lim) add('spread', 'sd', sd, lim, 15, 0.8);
  return out.sort((a, b) => b.score - a.score);
}

/** Ranks problems across a session, weighted by how many shots show them. */
export function analyse(session, targets) {
  if (!session) return [];
  const total = session.clubs.reduce((a, c) => a + shotCount(c), 0) || 1;
  const by = {};
  for (const c of session.clubs) for (const i of clubIssues(c, targets)) {
    const g = by[i.fix] ??= { fix: i.fix, score: 0, clubs: [] };
    g.score += i.score * shotCount(c) / total;
    g.clubs.push(i);
  }
  return Object.values(by).map(g => ({ ...g, clubs: g.clubs.sort((a, b) => b.score - a.score) })).sort((a, b) => b.score - a.score);
}

export function buildPlan({ type, issues, focusClub, focusName, hasDriver }) {
  const top = issues[0], f = FIXES[top?.fix] || FIXES.spread, club = focusName || '7 Iron';
  const sim = type === 'sim';
  if (type === 'course') return {
    title: 'Round on the course', fix: f,
    blocks: [
      { m: 5, t: 'Loosen up', d: 'Body turns, then slow practice swings with two clubs.' },
      { m: 10, t: 'Warm-up balls', d: 'Six wedges at half swing, six 7 irons, four with the club you will use on the first tee. No swing changes today.' },
      { m: 5, t: 'Putting green', d: 'Three balls from about 10 m to learn the speed, then five short putts.' }],
    notes: [
      { t: 'One swing thought', d: `${f.thought}. Use only this one for all 18 holes.` },
      { t: 'Tee shots', d: hasDriver ? 'Pick a small target and aim away from the worst trouble. If the driver misses twice in a row, use a shorter club for a few holes.' : 'There is no driver data yet. Use the driver only on wide holes. On tight holes, tee off with the club you trust most.' },
      { t: 'Approach shots', d: 'Take one more club than you think and aim at the middle of the green. Simulator distances may be longer than real ones.' },
      { t: 'Film', d: 'On the range or when nobody is waiting: three 7 irons and three drivers, from behind and from the front.' },
      { t: 'Write down after the round', d: 'Score, fairways, greens, putts and penalties, in Rounds below.' }] };
  const [a, b] = f.drills, driver = !hasDriver && sim;
  return {
    title: sim ? 'Simulator, 45 minutes' : 'Driving range, 45 minutes', fix: f,
    blocks: [
      { m: 5, t: 'Warm up', d: 'Body turns, then eight easy wedge half swings.' },
      { m: 8, t: `First test: 10 balls, ${club}`, d: sim ? `Normal swing, no drill. Note the average ${f.test.toLowerCase()}.` : 'Normal swing, no drill. Count how many start on line and finish in balance.' },
      { m: 9, t: a.name, d: a.how },
      { m: 8, t: b.name, d: b.how },
      { m: 10, t: driver ? 'Driver baseline: 10 balls' : `Second test: 10 balls, ${club}`, d: driver ? 'There is no driver data yet. Hit 10 at a smooth 80% so the next plan can include it.' : 'Same routine as the first test. Compare the two.' },
      { m: 5, t: 'Finish', d: sim ? 'Save the Trackman report as a PDF and import it in Shots.' : 'Film two swings and add them in Swings.' }],
    notes: [] };
}

// Questions you answer while watching your own swing.
export const CHECKS = {
  'Down the line': [
    { id: 'aim', at: 'address', w: 5, links: ['pathOut', 'pathIn'], q: 'Feet, hips and shoulders point parallel to the target line', fix: 'Square up your aim', how: 'Lay a club on the ground pointing at the target and stand parallel to it.' },
    { id: 'inside', at: 'address', w: 4, links: ['pathOut'], q: 'Going back, the clubhead stays in line with the hands when the shaft is level', fix: 'Stop pulling the club inside', how: 'For the first metre back, keep the clubhead outside your hands.' },
    { id: 'across', at: 'top', w: 3, links: ['pathOut'], q: 'At the top, the club points at the target or a little left of it', fix: 'Shorten the backswing', how: 'Stop when your left arm is level with your shoulders, so the club does not point right of the target.' },
    { id: 'hips', at: 'impact', w: 5, links: ['pathOut', 'spread'], q: 'At impact, the hips are as far from the ball as at address', fix: 'Keep your hips back', how: 'Practise with your backside touching a wall or bag. Keep contact until after impact.' },
    { id: 'finishd', at: 'finish', w: 2, links: ['spread'], q: 'The finish is balanced and can be held for three seconds', fix: 'Finish in balance', how: 'Swing at 80% and hold every finish for three seconds.' }],
  'Face-on': [
    { id: 'grip', at: 'address', w: 4, links: ['ftpClosed', 'ftpOpen'], q: 'Two to three knuckles show on the left hand', fix: 'Reset your grip', how: 'Hold the club in the fingers of the left hand and check that you see two to three knuckles.' },
    { id: 'head', at: 'top', w: 4, links: ['spread'], q: 'The head stays within about its own width up to impact', fix: 'Keep your head steadier', how: 'Swing with your shadow or a mirror in front of you and keep your head inside one spot.' },
    { id: 'arm', at: 'top', w: 2, links: [], q: 'The left arm is fairly straight at the top', fix: 'Turn more, lift less', how: 'Make a shorter backswing and turn your chest, rather than bending the left arm.' },
    { id: 'weight', at: 'impact', w: 5, links: ['attackShallow', 'spread'], q: 'At impact, most weight is on the front foot', fix: 'Move onto the front foot', how: 'Hit half swings with 60% of your weight already on the front foot.' },
    { id: 'hands', at: 'impact', w: 4, links: ['attackShallow'], q: 'With an iron, the hands are ahead of the ball at impact', fix: 'Lead with the hands', how: 'Hit small chip shots, finishing with the shaft and left arm in one line.' },
    { id: 'finishf', at: 'finish', w: 2, links: ['spread'], q: 'The finish is balanced, with the chest facing the target', fix: 'Finish in balance', how: 'Swing at 80% and hold every finish for three seconds.' }],
};

export function fixFirst(angle, answers, issues) {
  const bad = (CHECKS[angle] || []).filter(c => answers?.[c.id] === 'work');
  return bad.map(c => ({ ...c, rank: c.w + (issues.slice(0, 2).some(i => c.links.includes(i.fix)) ? 2 : 0) })).sort((a, b) => b.rank - a.rank)[0] || null;
}

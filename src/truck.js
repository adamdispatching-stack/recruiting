// Truck school: the lessons (content/truck/*.json), read once when the server starts.
// A unit has lessons; a lesson has a simple text, what a driver says on the phone, more detail, a diagram, a place
// in the 3D model, the parts it is about, and five questions. In the files the first option of a question is the
// right one; what a learner sees is shuffled here, the same way for the same seed.
const fs = require('fs');
const path = require('path');
const { rng } = require('./train');

const DIR = path.join(__dirname, '..', 'content', 'truck');
const PASS = 4;                       // right answers out of five to pass a lesson
const XP = { lesson: 10, unit: 20, review: 2, photo: 5 };
const STEPS = [1, 3, 7, 14, 30];      // days until a question comes back, by how many times in a row it was right
const SIMPLE_IMG = new Set(['01-diesel', '02-turbo', '03-fuel', '04-oil', '05-coolant', '06-aftertreatment', '07-electrical', '08-drivetrain', '09-trucks-body', '10-air-brakes']);

function load(dir = DIR) {
  const units = []; const lessons = new Map(); const questions = new Map();
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^\d+-[a-z0-9-]+\.json$/.test(f)).sort() : [];
  for (const f of files) {
    const u = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    if (!u.id || !Array.isArray(u.lessons) || units.some((x) => x.id === u.id)) throw new Error('Truck school: bad unit file ' + f);
    u.lessons.forEach((l, i) => {
      if (lessons.has(l.id) || !Array.isArray(l.questions) || !l.questions.length) throw new Error('Truck school: bad lesson ' + l.id);
      lessons.set(l.id, { unit: u, index: i, lesson: l });
      l.questions.forEach((x, j) => questions.set(`${l.id}:${j}`, { lesson: l, unit: u, q: x }));
    });
    units.push(u);
  }
  return { units, lessons, questions };
}
let C = load();
const reload = (dir) => { C = load(dir); return C; };

// the options in the order one learner sees them, and where the right one went
function shuffled(seed, q) {
  const r = rng('truck:' + seed); const order = q.options.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  return { options: order.map((i) => q.options[i]), right: order.indexOf(0) };
}
const imgOf = (name) => (name ? { full: `/truck/img/${name}.webp`, simple: SIMPLE_IMG.has(name) ? `/truck/img/${name}-simple.webp` : null } : null);

module.exports = { get units() { return C.units; }, get lessons() { return C.lessons; }, get questions() { return C.questions; }, reload, shuffled, imgOf, PASS, XP, STEPS };

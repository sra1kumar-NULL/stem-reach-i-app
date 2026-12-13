import { newPage, login, BASE, closeBrowser, check, summary, dbq, mockPassword, tokenFor, api } from './lib.mjs';
const p = await newPage(); p.setDefaultTimeout(8000);
const step = (t) => console.log('\n## ' + t);
const vis = (loc) => loc.first().isVisible().catch(() => false);
const calls = (since) => p.reqs.slice(since);

step('Forgot password (teacher-first)');
await p.goto(BASE + '/login', { waitUntil: 'networkidle' });
await p.waitForTimeout(2500);
const link = p.getByRole('link', { name: /Forgot password/ });
check('login shows a "Forgot password?" link', await vis(link));
const deco = await link.first().evaluate((el) => getComputedStyle(el.querySelector('div,span') ?? el).textDecorationLine).catch(() => '');
check('link is underlined (looks like a link)', /underline/.test(deco), deco);
await link.first().click(); await p.waitForTimeout(1500);
check('opens /forgot-password', new URL(p.url()).pathname === '/forgot-password');
check('explains the teacher route', await vis(p.getByText('Your teacher gives you a temporary password.')));
check('no email form while email reset is off', !(await vis(p.getByText('Send reset link'))) && !(await vis(p.locator('input[placeholder="email"]:visible'))));
await p.getByRole('button', { name: /Back to sign in/ }).first().click(); await p.waitForTimeout(1200);
check('Back to sign in returns to login', new URL(p.url()).pathname === '/login');

step('Sign in as student s1 (Ananya), first-run tour');
await login(p, 's1@stemri.local');
check('feed loaded from API', p.reqs.some((r) => r.startsWith('GET /api/feed/today -> 200')));
check('first-run coach overlay shows', await vis(p.getByText('Swipe up for the next question')));
await p.getByRole('button', { name: /^Skip/ }).last().click().catch(() => {}); await p.waitForTimeout(800);
check('overlay can be skipped', !(await vis(p.getByText('Swipe up for the next question'))));

step('Free navigation and grading');
const q1 = await vis(p.getByText(/Card 1 of \d+/));
check('shows Card 1 of N', q1);
const listTop = () => p.evaluate(() => { const e = [...document.querySelectorAll('*')].find((x) => x.scrollHeight > x.clientHeight + 40 && x.clientHeight > 300); return e ? Math.round(e.scrollTop) : -1; });
await p.keyboard.press('ArrowDown'); await p.waitForTimeout(1500);
check('ArrowDown moves past an unanswered card (no lock)', (await listTop()) > 0, String(await listTop()));
await p.getByRole('button', { name: 'Card 1', exact: true }).first().click(); await p.waitForTimeout(1500);
check('tapping the Card 1 dot jumps back', (await listTop()) === 0, String(await listTop()));
let n = p.reqs.length;
await p.getByText('Show answer').first().click(); await p.waitForTimeout(1200);
const labels = await p.getByRole('button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')).filter((l) => /^(Again|Average|Easy)$/.test(l || '')));
check('shows Again / Average / Easy', ['Again', 'Average', 'Easy'].every((l) => labels.includes(l)), JSON.stringify(labels));
await p.getByRole('button', { name: 'Average', exact: true }).first().click(); await p.waitForTimeout(2500);
check('answer submitted (200)', calls(n).some((r) => r.startsWith('POST /api/submissions -> 200')), calls(n).join(' | '));
check('strip marks card 1 answered', await vis(p.getByRole('button', { name: 'Card 1, answered', exact: true })));
await p.getByRole('button', { name: 'Next card', exact: true }).first().click(); await p.waitForTimeout(1500);
check('Next card moves to the next card', (await listTop()) > 0, String(await listTop()));
await p.getByRole('button', { name: 'Card 1, answered', exact: true }).first().click(); await p.waitForTimeout(1500);
check('coming back, card 1 is still answered', await vis(p.getByText('Great recall!')));
check('submission row in DB', (await dbq("select count(*) from submissions where student_id='2881f8ca-3197-4a65-be6b-8bf1cdd953d0'")) === '1');

step('Finish for today');
await p.getByRole('button', { name: 'Finish for today', exact: true }).first().click(); await p.waitForTimeout(1000);
check('confirm sheet says the rest stay open in the Calendar', await vis(p.getByText(/The rest stay open in your Calendar/)));
await p.getByRole('button', { name: 'Finish for today', exact: true }).last().click(); await p.waitForTimeout(3500);
check('summary: Finished for today', await vis(p.getByText('Finished for today', { exact: true })));
check('summary keeps the Calendar copy', await vis(p.getByText(/The rest stay open in your Calendar/)));
const scoreLabel = await p.getByLabel(/out of \d+ correct this session/).first().getAttribute('aria-label').catch(() => null);
check('summary score card: "N out of M correct this session"', /^1 out of 1 correct this session, 100 percent$/.test(scoreLabel || ''), scoreLabel || 'none');
check('summary shows the "This week" strip', await vis(p.getByText('This week', { exact: true })));
check('summary offers "See my calendar"', await vis(p.getByRole('button', { name: 'See my calendar', exact: true })));

// Fixture dates (e2e/stack.sh seed_fixtures, school timezone): -10 missed, -2 pending.
const ANANYA = '2881f8ca-3197-4a65-be6b-8bf1cdd953d0';
const [dMissed, dPending, dToday] = (await dbq("select to_char(d - 10, 'YYYY-MM-DD') || ',' || to_char(d - 2, 'YYYY-MM-DD') || ',' || to_char(d, 'YYYY-MM-DD') from (select (now() at time zone 'Asia/Kolkata')::date d) t")).split(',');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dayName = (iso) => `${Number(iso.slice(8))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
/** The grid cell of a date, paging back from today's month (cells outside the shown month carry no label). */
async function cellFor(iso) {
  const loc = p.locator(`[aria-label^="${dayName(iso)},"]`).first();
  const goToday = p.getByRole('button', { name: 'Go to today', exact: true }).first();
  if ((await goToday.getAttribute('aria-disabled').catch(() => 'true')) !== 'true') { await goToday.click(); await p.waitForTimeout(800); }
  for (let i = 0; i < 2 && !(await vis(loc)); i++) { await p.getByRole('button', { name: /^Previous month/ }).first().click(); await p.waitForTimeout(2500); }
  return loc;
}
const openCalendar = async () => { await p.goto(BASE + '/my-calendar', { waitUntil: 'networkidle' }).catch(() => {}); await p.waitForTimeout(3000); };

step('Calendar: today, a pending day and a missed day');
await p.goto(BASE + '/profile', { waitUntil: 'networkidle' }).catch(() => {}); await p.waitForTimeout(2500);
await p.getByRole('button', { name: /^Calendar/ }).first().click(); await p.waitForTimeout(3000);
check('Profile row opens the Calendar', new URL(p.url()).pathname === '/my-calendar', p.url());
check('legend shows done, pending and missed', (await vis(p.getByText('Done', { exact: true }))) && (await vis(p.getByText('Pending', { exact: true }))) && (await vis(p.getByText('Missed', { exact: true }))));
const todayLabel = await (await cellFor(dToday)).getAttribute('aria-label').catch(() => null);
check('today cell is today and opens the feed', /today/.test(todayLabel || '') && /open today's questions/.test(todayLabel || ''), todayLabel || 'none');
const pendingLabel = await (await cellFor(dPending)).getAttribute('aria-label').catch(() => null);
check('-2 shows the pending state (3 still count)', /, Pending, 0 of 3 answered, 3 still count$/.test(pendingLabel || ''), pendingLabel || 'none');
const missedLabel = await (await cellFor(dMissed)).getAttribute('aria-label').catch(() => null);
check('-10 shows the missed state (outside the window)', /, Missed, 0 of 5 answered$/.test(missedLabel || ''), missedLabel || 'none');

step('A missed day (-10) still opens for practice');
await (await cellFor(dMissed)).click(); await p.waitForTimeout(3000);
check('day view: nothing answered, nothing still counts', (await vis(p.getByText('No answers on this day'))) && !(await vis(p.getByText(/still count/))));
await p.getByRole('button', { name: /Practise this day/ }).first().click(); await p.waitForTimeout(3000);
check('practice header + no-score note', await vis(p.getByText(/Practice doesn.t change your streak or scores$/)));
check('day opens with a missed card', await vis(p.getByText(/Missed · Card 1 of 5/)));
const subsBefore = await dbq(`select count(*) from submissions where student_id='${ANANYA}'`);
let pn = p.reqs.length;
await p.getByText('Show answer').first().click(); await p.waitForTimeout(1200);
await p.getByRole('button', { name: 'Average', exact: true }).first().click(); await p.waitForTimeout(2500);
check('practice attempt posted (200)', calls(pn).some((r) => r.startsWith('POST /api/practice/attempts -> 200')), calls(pn).join(' | '));
check('practice attempt stored apart from submissions',
  (await dbq(`select count(*) from practice_attempts where student_id='${ANANYA}'`)) === '1' &&
  (await dbq(`select count(*) from submissions where student_id='${ANANYA}'`)) === subsBefore);

step('A pending day (-2): answer what still counts, then review it');
await openCalendar();
await (await cellFor(dPending)).click(); await p.waitForTimeout(3000);
check('day view: 3 questions still count', await vis(p.getByText('3 questions still count', { exact: true })));
check('copy: counts for that day, marked late, open until the server date', await vis(p.getByText(/^Counts for \w{3} \d{1,2} \w{3}, marked late\. Open until \w{3} \d{1,2} \w{3}\.$/)));
await p.getByRole('button', { name: 'Answer 3 pending', exact: true }).first().click(); await p.waitForTimeout(2500);
check('pager opens on a pending card', await vis(p.getByText(/Counts late · Card 1 of 3/)));
// Card 1 stops counting before it is answered: a practice attempt on another day makes it seen
// (ADR-0004), so the day no longer lists it and the open card is refused.
const staleText = await p.getByText(/^Pending question \d$/).first().innerText();
const staleId = await dbq(`select q.id from questions q join sections s on s.id = q.section_id where s.section_no = '98.1' and q.question_text = '${staleText}'`);
const pendingSet = await dbq(`select id from daily_sets where set_date = '${dPending}'`);
const missedSet = await dbq(`select id from daily_sets where set_date = '${dMissed}'`);
await dbq(`insert into practice_attempts (student_id, question_id, daily_set_id, selected_option, is_correct) values ('${ANANYA}', '${staleId}', '${missedSet}', 0, false)`);
pn = p.reqs.length;
await p.getByRole('radio', { name: /^C\. Blue/ }).first().click(); await p.waitForTimeout(3500);
check('a card that stopped counting is refused (409)', calls(pn).some((r) => r.startsWith('POST /api/submissions -> 409')), calls(pn).join(' | '));
check('toast: no longer counts, the day was refreshed', await vis(p.getByText('That question no longer counts for this day. The day has been refreshed.')));
check('no error screen: the pager reloads with the 2 that still count', !(await vis(p.getByText(/Could not load/))) && (await vis(p.getByText(/Counts late · Card 1 of 2/))));
check('nothing stored for the refused late answer', (await dbq(`select count(*) from submissions where student_id='${ANANYA}' and daily_set_id='${pendingSet}'`)) === '0');
pn = p.reqs.length;
await p.getByRole('radio', { name: /^C\. Blue/ }).first().click(); await p.waitForTimeout(2500);
check('late answer posted to the existing submissions API (200)', calls(pn).some((r) => r.startsWith('POST /api/submissions -> 200')), calls(pn).join(' | '));
check('submission row for the past set', (await dbq(`select count(*) from submissions where student_id='${ANANYA}' and daily_set_id='${pendingSet}'`)) === '1');
await p.getByRole('button', { name: 'Back to the day', exact: true }).first().click(); await p.waitForTimeout(3000);
check('review lists the answer, marked late', (await vis(p.getByText('Your answers', { exact: true }))) && (await vis(p.getByText('Late', { exact: true }))) && (await vis(p.getByText('Your answer: C. Blue', { exact: true }))));
check('one question still counts', await vis(p.getByText('1 question still counts', { exact: true })));

step('Practice refuses a question that still counts on another day');
await openCalendar();
await (await cellFor(dMissed)).click(); await p.waitForTimeout(3000);
await p.getByRole('button', { name: /Practise this day/ }).first().click(); await p.waitForTimeout(3000);
// The -10 list puts questions pending on any day last (lib/practice.ts dayMissed), so card 5 is one still open on -2.
await p.getByRole('button', { name: 'Card 5', exact: true }).first().click(); await p.waitForTimeout(1800);
const attemptsBefore = await dbq(`select count(*) from practice_attempts where student_id='${ANANYA}'`);
pn = p.reqs.length;
// Inactive cards stay in the DOM: pick the option inside the card that shows "Card 5 of 5".
const card5 = p.locator('div').filter({ has: p.getByText(/Card 5 of 5/) }).filter({ has: p.getByRole('radio') }).last();
check('card 5 is from the -2 topic (questions pending anywhere are listed last)', await vis(card5.getByText(/^Pending question/)));
await card5.getByRole('radio', { name: /^A\. Red/ }).first().click(); await p.waitForTimeout(3000);
check('practice attempt refused (409)', calls(pn).some((r) => r.startsWith('POST /api/practice/attempts -> 409')), calls(pn).join(' | '));
check('toast: answer it from the Calendar first', await vis(p.getByText('That question still counts on another day. Answer it from your Calendar first.')));
check('no error screen: the day reloads at card 1', !(await vis(p.getByText(/Could not load/))) && (await vis(p.getByText(/Missed · Card 1 of 5/))));
check('nothing stored for the refused attempt', (await dbq(`select count(*) from practice_attempts where student_id='${ANANYA}'`)) === attemptsBefore);

step('Profile');
await p.goto(BASE + '/profile', { waitUntil: 'networkidle' }); await p.waitForTimeout(3000);
check('shows name "Ananya"', await vis(p.getByText('Ananya', { exact: true })));
check('avatar initial is A', await vis(p.getByText('A', { exact: true })));
await p.getByRole('button', { name: /How it works/ }).first().click(); await p.waitForTimeout(1200);
check('How it works opens the tour inside Profile', await vis(p.getByText('Swipe up for the next question')));
await p.getByRole('button', { name: /^Next/ }).first().click(); await p.waitForTimeout(500);
check('tour step 2', await vis(p.getByText('Tap Show Answer, then rate yourself')));
await p.getByRole('button', { name: /^Next/ }).first().click(); await p.waitForTimeout(500);
check('tour step 3', await vis(p.getByText('Your streak and progress are up here')));
await p.getByRole('button', { name: /Got it|Done/ }).first().click(); await p.waitForTimeout(800);
check('tour closes', !(await vis(p.getByText('Your streak and progress are up here'))));

step('Edit name');
n = p.reqs.length;
await p.getByRole('button', { name: 'Edit name' }).first().click(); await p.waitForTimeout(600);
const nameInput = p.locator('input:visible').first();
await nameInput.fill('Ananya Rao');
await p.getByRole('button', { name: /^Save/ }).first().click(); await p.waitForTimeout(2000);
check('PATCH /api/me 200', calls(n).some((r) => r.startsWith('PATCH /api/me -> 200')), calls(n).join(' | '));
check('new name shown', await vis(p.getByText('Ananya Rao', { exact: true })));
check('name saved in DB', (await dbq("select full_name from profiles where id='2881f8ca-3197-4a65-be6b-8bf1cdd953d0'")) === 'Ananya Rao');

step('Question language');
n = p.reqs.length;
await p.getByRole('radio', { name: /ಕನ್ನಡ/ }).first().click(); await p.waitForTimeout(2000);
check('PATCH /api/me 200 for Kannada', calls(n).some((r) => r.startsWith('PATCH /api/me -> 200')), calls(n).join(' | '));
check('preference saved in DB = kn', (await dbq("select question_language from profiles where id='2881f8ca-3197-4a65-be6b-8bf1cdd953d0'")) === 'kn');
await p.goto(BASE + '/', { waitUntil: 'networkidle' }); await p.waitForTimeout(4000);
check('Kannada-only student sees no English questions', !(await vis(p.getByText(/Q\d+\/\d+/))));
await p.goto(BASE + '/profile', { waitUntil: 'networkidle' }); await p.waitForTimeout(2500);
await p.getByRole('radio', { name: /^English/ }).first().click(); await p.waitForTimeout(2000);
check('back to English in DB', (await dbq("select question_language from profiles where id='2881f8ca-3197-4a65-be6b-8bf1cdd953d0'")) === 'en');

step('Change password, then sign in with it');
await p.goto(BASE + '/profile', { waitUntil: 'networkidle' }); await p.waitForTimeout(2000);
await p.getByRole('button', { name: 'Change password' }).first().click(); await p.waitForTimeout(600);
const pwFields = p.locator('input[type=password]:visible');
check('two password fields appear', (await pwFields.count()) === 2);
await pwFields.nth(0).fill('short'); await pwFields.nth(1).fill('short');
await p.getByRole('button', { name: 'Update password' }).first().click(); await p.waitForTimeout(800);
check('short password rejected', await vis(p.getByText(/at least 8/)));
await pwFields.nth(0).fill('Brand#New2026'); await pwFields.nth(1).fill('Brand#New2026');
await p.getByRole('button', { name: 'Update password' }).first().click(); await p.waitForTimeout(2500);
check('password changed in auth store', (await mockPassword('s1@stemri.local')).password === 'Brand#New2026');

step('Per-account self-study decks');
await p.goto(BASE + '/(self-study)', { waitUntil: 'networkidle' }).catch(() => {}); await p.waitForTimeout(2500);
await p.getByText('New Deck').first().click(); await p.waitForTimeout(800);
await p.locator('input[placeholder="Deck title"]:visible').fill('Ananya private deck');
await p.getByText('Save', { exact: true }).first().click(); await p.waitForTimeout(2500);
check('deck created for s1', await vis(p.getByText('Ananya private deck')));
await p.goto(BASE + '/profile', { waitUntil: 'networkidle' }); await p.waitForTimeout(2000);
await p.getByRole('button', { name: 'Sign out' }).first().click(); await p.waitForTimeout(800);
await p.getByRole('button', { name: 'Sign out' }).last().click(); await p.waitForTimeout(3500);
check('signed out to login', new URL(p.url()).pathname === '/login');
await login(p, 's1@stemri.local', 'Stemri@2026');
check('old password no longer works', new URL(p.url()).pathname === '/login');
await login(p, 's2@stemri.local');
await p.goto(BASE + '/(self-study)', { waitUntil: 'networkidle' }).catch(() => {}); await p.waitForTimeout(2500);
check("s2 does not see s1's deck", !(await vis(p.getByText('Ananya private deck'))));

step('Summary under reduced motion');
// Chetan (s3) finishes today's whole feed through the API, so the summary is a real win ('ok' gate),
// the one place confetti fires. Normal motion is the control: the confetti layer must exist there.
const tok3 = await tokenFor('s3@stemri.local');
const feed3 = (await api(tok3, 'GET', '/api/feed/today')).json;
let c3 = 0, a3 = 0;
for (const [i, q] of feed3.questions.entries()) {
  const body = q.type === 'mcq' ? { selected_option: i % 3 === 0 ? 0 : 1 } : { self_eval: i % 4 === 0 ? 'again' : 'good' };
  const r = await api(tok3, 'POST', '/api/submissions', { question_id: q.id, daily_set_id: feed3.set.id, ...body });
  if (r.status === 200) { a3 += 1; if (r.json.is_correct) c3 += 1; }
}
check("s3's feed is complete", (await api(tok3, 'GET', '/api/feed/today')).json.progress.completed === true && a3 > 0, `${c3}/${a3}`);
/** Confetti layers on screen: a pointer-events:none overlay at z-index 50 holding the particles. */
const confettiLayers = (pg) => pg.evaluate(() => [...document.querySelectorAll('div')].filter((d) => { const s = getComputedStyle(d); return s.zIndex === '50' && s.pointerEvents === 'none' && d.childElementCount >= 10; }).length);
const openSummary = async (pg) => {
  await login(pg, 's3@stemri.local');
  await pg.goto(`${BASE}/summary?correct=${c3}&attempted=${a3}`, { waitUntil: 'domcontentloaded' });
  const label = pg.getByLabel(new RegExp(`^${c3} out of ${a3} correct this session`));
  await label.waitFor({ timeout: 30000 });
  return label;
};
const normal = await newPage();
await openSummary(normal); await normal.waitForTimeout(400);
check('normal motion: the win shows confetti (control)', (await confettiLayers(normal)) > 0, String(await confettiLayers(normal)));
const rm = await newPage(undefined, { reducedMotion: 'reduce' });
const rmLabel = await openSummary(rm);
const reads = [];
for (let i = 0; i < 6; i++) { reads.push((await rmLabel.innerText()).trim().split(/\s+/)[0]); await rm.waitForTimeout(100); }
check('reduced motion: the score is final at once (no count-up)', reads.every((r) => r === String(c3)), `${JSON.stringify(reads)} expected ${c3}`);
check("reduced motion: You're done heading", await vis(rm.getByText("You're done for today!", { exact: true })));
check('reduced motion: no confetti', (await confettiLayers(rm)) === 0, String(await confettiLayers(rm)));

console.log('\nconsole/page errors:', p.logs.filter((l) => !/useNativeDriver|pointerEvents/.test(l)).slice(0, 6).join(' | ') || 'none');
const failed = summary();
await closeBrowser();
process.exit(failed ? 1 : 0);

// Teacher "Today's revision" home screen: topic cards, select-all, activation, status line.
// Run after `e2e/stack.sh reset`. E2E_BASE (lib.mjs) overrides the web URL (default: the shared stack).
import { newPage, BASE, closeBrowser, check, summary, dbq } from './lib.mjs';
const p = await newPage({ width: 420, height: 1300 }); p.setDefaultTimeout(9000);
const step = (t) => console.log('\n## ' + t);
const vis = (loc) => loc.first().isVisible().catch(() => false);
const since = (n) => p.reqs.slice(n);
const attempt = async (name, fn) => { try { await fn(); } catch (e) { check(name + ' (step ran)', false, e.message.split('\n')[0]); } };
const TODAY = "(now() at time zone 'Asia/Kolkata')::date";
const todayRows = () => dbq(`select count(*) from daily_set_sections dss join daily_sets d on d.id=dss.daily_set_id where d.set_date=${TODAY}`);
const topic = (no) => p.getByRole('checkbox', { name: new RegExp('^' + no.replace('.', '\\.') + ' ') });
const checked = async (no) => (await topic(no).first().getAttribute('aria-checked')) === 'true';
const summaryText = () => p.locator('[aria-live="polite"]').allInnerTexts().then((a) => a.join(' | '));
// Chapter 12 only: the stack also seeds chapter 99 (past-practice fixture), and the
// "Target 10A/10B" class chips are checkboxes too.
const CH = 'Magnetic Effects of Electric Current';
const ch12Topics = () => p.getByRole('checkbox', { name: /^12\.\d / });
const selectAll = () => p.getByRole('button', { name: `Select all topics in ${CH}`, exact: true });
const clearAll = () => p.getByRole('button', { name: `Clear topics in ${CH}`, exact: true });
const action = () => p.getByRole('button', { name: /^(Activate|Update)/ }).last();

await p.goto(BASE + '/login', { waitUntil: 'networkidle', timeout: 120000 });
await p.locator('input[placeholder="email"]:visible').fill('teacher@stemri.local');
await p.locator('input[placeholder="password"]:visible').fill('Stemri@2026');
await p.keyboard.press('Enter'); await p.waitForTimeout(6000);

step('Layout');
await attempt('layout', async () => {
  await p.goto(BASE + '/', { waitUntil: 'networkidle' }); await p.waitForTimeout(3000);
  check('header says Today\'s revision', await vis(p.getByText("Today's revision", { exact: true })));
  check('three topic checkboxes', (await ch12Topics().count()) === 3, String(await ch12Topics().count()));
  check('cards are titled with the topic name', await vis(p.getByText('Magnetic Field and Field Lines', { exact: true })));
  check('cards show the topic number as a label', await vis(p.getByText('12.1', { exact: true })));
  const body = await p.locator('body').innerText();
  check('no "chapter — 12.1" style titles', !/Current\s*—\s*12\.\d/.test(body));
  check('chapter shows "x of y selected"', /\d of 3 selected/.test(body), body.slice(0, 200));
  check('sign out is not in the header', (await p.getByRole('button', { name: 'Sign out' }).count()) === 0);
  check('class overview section has 3 links', (await p.getByRole('link', { name: /Participation today|Students\.|Performance\./ }).count()) === 3);
  check('no horizontal scroll at 420', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
});

step('Select, deselect, select all');
await attempt('selection', async () => {
  await clearAll().click().catch(async () => selectAll().click());
  await p.waitForTimeout(400);
  if (await checked('12.1')) await clearAll().click();
  await p.waitForTimeout(400);
  check('Clear unchecks every topic', !(await checked('12.1')) && !(await checked('12.2')) && !(await checked('12.3')));
  check('summary says no topics selected', /No topics selected/.test(await p.locator('body').innerText()));
  check('action button is disabled with nothing selected', await action().isDisabled());
  await topic('12.1').click(); await p.waitForTimeout(300);
  check('tap selects one topic', (await checked('12.1')) && !(await checked('12.2')));
  check('action button enabled when the selection differs from today', !(await action().isDisabled()));
  check('summary shows 1 topic · 15 questions', /1 topic selected/.test(await p.locator('body').innerText()) && /15 live questions/.test(await p.locator('body').innerText()));
  check('chapter shows 1 of 3 topics selected', await vis(p.getByText(/1 of 3 selected/)));
  await topic('12.1').click(); await p.waitForTimeout(300);
  check('tap again deselects', !(await checked('12.1')));
  await selectAll().click(); await p.waitForTimeout(400);
  check('Select all checks all three', (await checked('12.1')) && (await checked('12.2')) && (await checked('12.3')));
  check('summary shows 3 topics · 49 questions', /3 topics selected/.test(await p.locator('body').innerText()) && /49 live questions/.test(await p.locator('body').innerText()));
  // `stack.sh reset` seeds today's set with all three topics, so selecting all three again is no change.
  check('fixture: today already has all three topics (run after stack.sh reset)', (await todayRows()) === '3');
  check('same selection as today: nothing to update (disabled)', await action().isDisabled());
});

step('Activate');
await attempt('activate', async () => {
  // Start from a clean day so the first activation is an "Activate" (not "Update").
  await dbq(`delete from daily_set_sections where daily_set_id in (select id from daily_sets where set_date=${TODAY})`);
  await p.goto(BASE + '/', { waitUntil: 'networkidle' }); await p.waitForTimeout(3000);
  check('nothing activated yet is shown', await vis(p.getByText('Nothing activated yet')));
  check('button says Activate', await vis(p.getByRole('button', { name: /^Activate for students$/ })));
  await selectAll().click(); await p.waitForTimeout(300);
  await topic('12.3').click(); await p.waitForTimeout(300);
  let n = p.reqs.length;
  await action().click(); await p.waitForTimeout(600);
  await p.getByRole('button', { name: /^Yes, activate/ }).click(); await p.waitForTimeout(2500);
  check('POST /api/activations -> 200', since(n).some((r) => r.startsWith('POST /api/activations -> 200')), since(n).join(' | '));
  check('DB has 2 daily_set_sections rows today', (await todayRows()) === '2', await todayRows());
  check('status line updates', await vis(p.getByText('2 topics activated today · 32 live questions')), (await p.locator('body').innerText()).slice(0, 160));
  check('button now says Update', await vis(p.getByRole('button', { name: /^Update today's topics$/ })));
  check('deselected earlier topic hints "active today" only when it was active', !(await vis(p.getByText(/active today/))));

  // Update to all three.
  await topic('12.3').click(); await p.waitForTimeout(300);
  n = p.reqs.length;
  await action().click(); await p.waitForTimeout(600);
  await p.getByRole('button', { name: /^Yes, update/ }).click(); await p.waitForTimeout(2500);
  check('update POST -> 200', since(n).some((r) => r.startsWith('POST /api/activations -> 200')), since(n).join(' | '));
  check('DB has 3 rows today', (await todayRows()) === '3', await todayRows());
  check('status line shows 3 topics · 49 questions', await vis(p.getByText('3 topics activated today · 49 live questions')));

  // Cancel in the confirm dialog does not write.
  await topic('12.2').click(); await p.waitForTimeout(300);
  check('deselected active topic is hinted', await vis(p.getByText(/active today/)));
  n = p.reqs.length;
  await action().click(); await p.waitForTimeout(600);
  await p.getByRole('button', { name: 'Cancel' }).click(); await p.waitForTimeout(800);
  check('Cancel sends no request', !since(n).some((r) => r.startsWith('POST /api/activations')), since(n).join(' | '));
  check('DB unchanged after Cancel', (await todayRows()) === '3');

  await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(3000);
  check('reload restores the active selection', (await checked('12.1')) && (await checked('12.2')) && (await checked('12.3')));
});

// Calendar plan Task 12/13: the read-only day question list, from home after activating and from Calendar today.
const listShowsDay = async (how) => {
  check(`${how}: topic heading`, await vis(p.getByRole('heading', { name: '12.1 Magnetic Field and Field Lines', exact: true })));
  check(`${how}: a correct answer is marked`, await vis(p.getByLabel('B. Magnetic field, correct answer', { exact: true })));
  check(`${how}: an explanation is shown`, await vis(p.getByText('The space around a magnet where its influence can be detected is its magnetic field.', { exact: true })));
  check(`${how}: served per student by language`, await vis(p.getByLabel(/^Each student is served 5 questions in English/)));
};
step('Day question list');
await attempt('day list', async () => {
  await p.goto(BASE + '/', { waitUntil: 'networkidle' }); await p.waitForTimeout(3000);
  let n = p.reqs.length;
  await p.getByRole('link', { name: "See today's questions", exact: true }).click(); await p.waitForTimeout(3000);
  check('home link opens /day-questions with the school date', /\/day-questions\?date=\d{4}-\d{2}-\d{2}$/.test(p.url()), p.url());
  check('GET /api/calendar/day/questions -> 200', since(n).some((r) => /^GET \/api\/calendar\/day\/questions\?date=.* -> 200$/.test(r)), since(n).join(' | '));
  check("title says Today's questions", await vis(p.getByRole('heading', { name: "Today's questions", exact: true })));
  await listShowsDay('from home');

  await p.goto(BASE + '/calendar', { waitUntil: 'networkidle' }); await p.waitForTimeout(3000);
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  await p.locator(`[aria-label^="${now.getDate()} ${now.toLocaleString('en-GB', { month: 'long' })}"]`).first().click(); await p.waitForTimeout(2500);
  await p.getByRole('link', { name: 'See the questions students get', exact: true }).first().click(); await p.waitForTimeout(3000);
  check('Calendar today opens the same list', /\/day-questions\?date=\d{4}-\d{2}-\d{2}$/.test(p.url()), p.url());
  await listShowsDay('from Calendar today');

  await p.route('**/api/calendar/day/questions*', (r) => r.abort());
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(3000);
  check('list error state has Retry', await vis(p.getByRole('button', { name: 'Retry' })));
  await p.unroute('**/api/calendar/day/questions*');
  await p.getByRole('button', { name: 'Retry' }).click(); await p.waitForTimeout(3000);
  check('Retry loads the list', await vis(p.getByRole('heading', { name: '12.1 Magnetic Field and Field Lines', exact: true })));
  await p.goto(BASE + '/', { waitUntil: 'networkidle' }); await p.waitForTimeout(2500);
});

// The day list is a hidden tab screen: it stays mounted, so it must reload on every focus.
step('Day question list follows an activation change');
await attempt('day list refocus', async () => {
  const h121 = () => p.getByRole('heading', { name: '12.1 Magnetic Field and Field Lines', exact: true });
  const h122 = () => p.getByRole('heading', { name: '12.2 Magnetic Field Due to a Current-Carrying Conductor', exact: true });
  const openList = async () => { await p.getByRole('link', { name: "See today's questions", exact: true }).click(); await p.waitForTimeout(3000); };
  const goBack = async () => { await p.getByRole('button', { name: 'Back', exact: true }).first().click(); await p.waitForTimeout(2500); };
  const update = async () => {
    await action().click(); await p.waitForTimeout(600);
    await p.getByRole('button', { name: /^Yes, update/ }).click(); await p.waitForTimeout(2500);
  };
  await openList();
  check('before: the list starts with 12.1', await vis(h121()));
  await goBack();
  check('Back returns to the home screen', new URL(p.url()).pathname === '/', p.url());
  await topic('12.1').click(); await p.waitForTimeout(300);
  await update();
  check('12.1 removed from today (DB has 2 rows)', (await todayRows()) === '2', await todayRows());
  let n = p.reqs.length;
  await openList();
  check('reopening refetches the list', since(n).some((r) => /^GET \/api\/calendar\/day\/questions\?date=.* -> 200$/.test(r)), since(n).join(' | '));
  check('after removing 12.1: the list no longer shows it', !(await vis(h121())) && (await vis(h122())));
  await goBack();
  await topic('12.1').click(); await p.waitForTimeout(300);
  await update();
  check('12.1 back on today (DB has 3 rows)', (await todayRows()) === '3', await todayRows());
  await openList();
  check('after adding 12.1 back: the list shows it again', await vis(h121()));
  await p.goto(BASE + '/', { waitUntil: 'networkidle' }); await p.waitForTimeout(2500);
});

step('Class overview and collapse');
await attempt('overview', async () => {
  await p.getByRole('link', { name: /^Students\./ }).click(); await p.waitForTimeout(1500);
  check('Students link navigates', /\/students/.test(p.url()), p.url());
  await p.goto(BASE + '/', { waitUntil: 'networkidle' }); await p.waitForTimeout(2500);
  await p.getByRole('button', { name: /^Magnetic Effects of Electric Current, .*topics selected/ }).click(); await p.waitForTimeout(400);
  check('chapter collapses', (await ch12Topics().count()) === 0);
  await p.getByRole('button', { name: /^Magnetic Effects of Electric Current, .*topics selected/ }).click(); await p.waitForTimeout(400);
  check('chapter expands again', (await ch12Topics().count()) === 3);
});

step('Error and retry');
await attempt('error', async () => {
  await p.route('**/api/syllabus*', (r) => r.abort());
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(3000);
  check('error state with Retry', await vis(p.getByRole('button', { name: 'Retry' })));
  await p.unroute('**/api/syllabus*');
  await p.getByRole('button', { name: 'Retry' }).click(); await p.waitForTimeout(2500);
  check('Retry recovers', (await ch12Topics().count()) === 3);
});

check('no console errors', p.logs.filter((l) => !/Failed to load resource|ERR_FAILED|net::/.test(l)).length === 0, p.logs.join(' | '));
const failed = summary();
await closeBrowser();
process.exit(failed ? 1 : 0);

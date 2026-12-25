// Plays one round with three different phones against the real server,
// and checks every message each phone receives for anything it should not know.
// Usage: node e2e/round.mjs [folder for screenshots]
// With SITE=https://... it tests a deployed site, at full speed, instead of starting a server.
// With SAFARI=1 the iPhone uses WebKit, Safari's engine (first: npx playwright-core install webkit).
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, devices, webkit } from 'playwright-core';

const PORT = Number(process.env.PORT ?? 8799), URL_ = process.env.SITE ?? `http://127.0.0.1:${PORT}`, shots = process.argv[2];
const NAMES = ['Tom', 'Bea', 'Ben'];
// Galaxy S25 Ultra, then an iPhone 14 in Safari and a Galaxy S23 in Chrome with their toolbars showing.
const SCREENS = [{ width: 412, height: 915 }, { width: 390, height: 664 }, { width: 360, height: 647 }];
const data = mkdtempSync(join(tmpdir(), 'mole-e2e-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const server = process.env.SITE ? null : spawn(process.execPath, [join(import.meta.dirname, '../../../node_modules/wrangler/bin/wrangler.js'),
  'dev', '--port', String(PORT), '--var', 'PACE:0.1', '--persist-to', data], { cwd: join(import.meta.dirname, '../../server'), stdio: 'pipe' });
let serverLog = '';
server?.stdout.on('data', (d) => (serverLog += d));
server?.stderr.on('data', (d) => (serverLog += d));

let browser, safari;
const problems = [];
try {
  for (let i = 0; ; i++) {
    if (await fetch(URL_).then((r) => r.ok, () => false)) break;
    assert(i < 120, `The server did not start:\n${serverLog}`);
    await wait(250);
  }
  browser = await chromium.launch({ channel: 'chrome' });
  if (process.env.SAFARI) safari = await webkit.launch();
  const phones = await Promise.all(NAMES.map(async (name, i) => {
    const ctx = safari && i === 1
      ? await safari.newContext(devices['iPhone 14'])
      : await browser.newContext({ viewport: SCREENS[i], reducedMotion: i === 2 ? 'reduce' : null, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const phone = { name, ctx, page: await ctx.newPage(), frames: [], tokens: new Set(), ids: new Set(), state: null };
    phone.watch = (page) => {
      page.on('pageerror', (e) => problems.push(`${name}: ${e}`));
      page.on('console', (m) => m.type() === 'error' && problems.push(`${name}: ${m.text()}`));
      page.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => {
        const text = String(payload);
        phone.frames.push(text);
        if (!text.startsWith('{')) return;
        const msg = JSON.parse(text);
        if (msg.type === 'token') phone.tokens.add(msg.token);
        if (msg.type === 'state') phone.state = msg;
        if (msg.type === 'error') problems.push(`${name} was refused: ${msg.message}`);
      }));
    };
    phone.watch(phone.page);
    return phone;
  }));
  const [tom, bea] = phones;
  const shot = (phone, label) => shots && phone.page.screenshot({ path: join(shots, `${label}.png`) });
  const button = (phone, name) => phone.page.getByRole('button', { name });

  // Lobby: Tom creates, the others follow the link.
  await tom.page.goto(URL_);
  await shot(tom, '1-home');
  await button(tom, 'Create a game').click();
  await tom.page.waitForURL(/\/[A-Z]{4}$/);
  for (const phone of phones) {
    if (phone !== tom) await phone.page.goto(tom.page.url());
    await phone.page.getByLabel('Your name').fill(phone.name);
    if (phone === bea) {
      assert(await button(bea, 'Colour taken by Tom').isDisabled());
      await shot(bea, '2-join');
    }
    await button(phone, 'Join game').click();
    await phone.page.getByText('Game code').waitFor();
  }
  await button(tom, 'Start game').waitFor();
  await shot(tom, '3-lobby');
  await button(tom, 'Start game').click();

  for (const phone of phones) await button(phone, 'Reveal my role').click();
  await wait(700);
  await shot(phones[2], '4-role');
  await shot(bea, '4-iphone-role');
  for (const phone of phones) await button(phone, 'Hide and start').click();
  await tom.page.locator('.scene canvas').waitFor();

  // Play until the round ends.
  const took = [];
  const tried = new Set();
  const settle = async (test) => {
    for (let i = 0; !test(); i++) {
      assert(i < 1000, `Stuck. Problems so far: ${problems.join('; ') || 'none'}`);
      await wait(10);
    }
  };
  const same = () => new Set(phones.map((p) => JSON.stringify([p.state.game.cur, p.state.game.acted, p.state.game.phase, p.state.game.log.length]))).size === 1;
  const phase = () => tom.state.game.phase;
  await settle(() => phones.every((p) => p.state?.game?.phase === 'turn') && same());

  for (let turn = 0; phase() === 'turn'; turn++) {
    const player = phones[tom.state.game.cur], hand = player.state.game.hand;
    const before = tom.state.game.log.length;
    if (turn === 2) {
      // A laugh reaches everyone, whoever's turn it is.
      await button(bea, 'React').tap();
      await bea.page.locator('[data-react=laugh]').tap();
      await Promise.all(phones.map((p) => p.page.locator('.pt[data-p="1"] .said').waitFor()));
      await wait(500);
      await shot(tom, '5-laugh');
    }
    if (turn === 4) {
      // A refresh and a dropped connection both lead back to the same seat and hand.
      await bea.page.close();
      await tom.page.locator('.pt.away').waitFor();
      await wait(900);
      await shot(tom, '6-away');
      const held = bea.state.game.hand;
      bea.page = await bea.ctx.newPage();
      bea.watch(bea.page);
      bea.state = null;
      await bea.page.goto(tom.page.url());
      await bea.page.locator('.scene canvas').waitFor();
      assert.deepEqual(bea.state.game.hand, held);
      assert.equal(bea.state.room.you, 1);
      await settle(same);
      await wait(900);
      await shot(bea, '6-iphone-table');
    }
    const active = player.page;
    await active.getByText('Your turn', { exact: true }).waitFor();
    // Look at what the page offers for every card in one go. The move itself is made with real taps.
    const offers = await active.evaluate(async () => {
      // React redraws just after a click, not during it.
      const click = (el) => { el.click(); return new Promise((done) => setTimeout(done)); };
      const found = [], options = () => [
        ...[...document.querySelectorAll('.spot')].map((x) => ['cell', x.dataset.cell]),
        ...[...document.querySelectorAll('.pt.tg')].map((x) => ['p', x.dataset.p])];
      for (const id of [...document.querySelectorAll('[data-card]')].map((x) => x.dataset.card)) {
        await click(document.querySelector(`[data-card="${id}"]`));
        found.push({ id, rotated: false, options: options() });
        const rotate = document.querySelector('[data-act=rot]');
        if (rotate.disabled) continue;
        await click(rotate);
        found.push({ id, rotated: true, options: options() });
      }
      return found;
    });
    let best = null;
    for (const { id: cardId, rotated, options } of offers) {
      const card = hand.find((c) => c.id === cardId);
      for (const [kind, id] of options) {
        const row = card.t === 'path' ? Number(id.split(',')[1]) + (card.dead ? 20 : 0) : card.t === 'rock' ? 30 : tried.has(card.t) ? 12 : -1;
        if (!best || row < best.row) best = { card, rotated, kind, id, row };
      }
    }
    if (best && best.row < 20) {
      const other = active.locator(`[data-card]:not([data-card="${best.card.id}"])`).first();
      if (await other.count()) await other.tap();
      await active.locator(`[data-card="${best.card.id}"]`).tap();
      if (best.rotated) await active.locator('[data-act=rot]').tap();
      if (turn > 5 && !tried.has('shot') && best.card.t === 'path') {
        tried.add('shot');
        await wait(1200);
        await shot(player, '5-turn');
        await shot(phones.find((p) => p !== player), '5-watching');
      }
      if (player === bea && best.card.t === 'path' && !tried.has('bea')) {
        tried.add('bea');
        await wait(500);
        await shot(bea, '5-iphone-turn');
      }
      if (best.kind === 'p') await active.locator(`[data-p="${best.id}"]`).tap();
      else {
        // Tap the 3D board itself, once the camera has settled over the square.
        const spot = active.locator(`.spot[data-cell="${best.id}"]`);
        // It sits in the corner until the scene has drawn it, and moves while the camera does.
        let at = null;
        for (let still = 0; still < 4; ) {
          const last = at;
          at = await spot.boundingBox();
          still = last && at.y > 100 && Math.hypot(at.x - last.x, at.y - last.y) < 0.5 ? still + 1 : 0;
          await wait(40);
        }
        await active.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
      }
      took.push(best.card.t);
    } else {
      await active.locator('[data-act=discard]').tap();
      took.push('discard');
    }
    await settle(() => tom.state.game.log.length > before && same());
    if (phase() !== 'turn') break;
    if (best?.card.t === 'map' && best.row < 20) {
      await active.locator('[data-claim=gold]').waitFor();
      if (!tried.has('map')) {
        await shot(player, '7-peek');
        // The question is still there after a refresh.
        await active.reload();
        await active.locator('[data-claim=gold]').waitFor();
      }
      // Later ones are answered as soon as they appear, to check that a tap made while a card is landing is kept.
      if (tried.has('claim')) await button(player, 'Don’t claim').tap();
      else if (tried.has('map')) {
        tried.add('claim');
        await active.locator('[data-claim=gold]').tap();
        await settle(() => tom.state.game.log.some((e) => e.type === 'claim') && same());
      } else await active.locator('[data-claim=gold]').tap();
    }
    if (best) tried.add(best.card.t);
    // Turns end by themselves.
    await settle(() => phase() !== 'turn' || (!tom.state.game.acted && same()));
  }

  await Promise.all(phones.map((p) => p.page.getByText('End of round 1').waitFor()));
  await wait(450);
  await shot(phones[2], '8-round-end');
  await shot(bea, '8-iphone-round-end');
  assert(await bea.page.getByRole('button', { name: 'Waiting for Tom' }).isDisabled());
  const { result } = tom.state.game.reveal;

  assert(took.filter((t) => t === 'path').length >= 5 && took.some((t) => t !== 'path' && t !== 'discard'), `Too few real moves: ${took}`);

  // Every message, checked for secrets.
  let checked = 0;
  for (const phone of phones) {
    const others = phones.filter((p) => p !== phone);
    for (const text of phone.frames) {
      for (const other of others) for (const token of other.tokens) assert(!text.includes(token), 'Another seat’s token was sent');
      if (!text.startsWith('{')) continue;
      const { type, game, events } = JSON.parse(text);
      if (type !== 'state' || !game) continue;
      checked++;
      assert.deepEqual([...text.matchAll(/"(\d+-\d+)"/g)].map((m) => m[1]).sort(), game.hand.map((c) => c.id).sort(), 'A card from another hand or the deck was sent');
      game.hand.forEach((c) => phone.ids.add(c.id));
      if (game.phase === 'roundEnd') continue;
      assert.equal(game.reveal, null);
      const { role, ...rest } = game;
      assert(!JSON.stringify([rest, events]).includes('"mole"'), 'The Mole was given away');
      for (const x of Object.values(game.board)) if (x.kind === 'goal') assert.deepEqual(x, { kind: 'goal', e: [true, true, true, true], dead: false, revealed: false });
      const maps = game.log.filter((e) => e.type === 'map' && e.p === game.me).length;
      assert(Object.keys(game.known).length <= maps, 'A peek was given away');
    }
    for (const other of others) for (const id of phone.ids) assert(!other.ids.has(id), 'Two players saw the same hidden card');
  }

  await button(tom, 'Start round 2').click();
  await Promise.all(phones.map((p) => p.page.getByText('Round 2 of 3').waitFor()));
  assert.deepEqual(problems, []);
  const count = took.reduce((m, t) => ({ ...m, [t]: (m[t] ?? 0) + 1 }), {});
  console.log(`Passed: ${took.length} moves`, count, `ended by ${result.why}, won by the ${result.winner}. ${checked} messages checked, no leaks.`);
} catch (e) {
  if (shots && browser) for (const [i, c] of [...browser.contexts(), ...(safari?.contexts() ?? [])].entries()) await c.pages()[0]?.screenshot({ path: join(shots, `failed-${i}.png`) }).catch(() => {});
  console.error(e, problems, serverLog.slice(-1500));
  process.exitCode = 1;
} finally {
  await browser?.close();
  await safari?.close();
  // Stops only the server started above, along with its own child processes.
  if (!server) { /* nothing was started */ }
  else if (process.platform === 'win32') try { execFileSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* already gone */ }
  else server.kill();
  await wait(500);
  try { rmSync(data, { recursive: true, force: true }); } catch { /* Windows may hold the files a little longer */ }
}

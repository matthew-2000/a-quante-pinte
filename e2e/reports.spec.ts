import type { Page } from '@playwright/test';
import { expect, mockReporting, row, serve, test } from './fixtures';

const ROME = '#41.9000,12.4900';
const form = (page: Page) => page.locator('#report');
const failed = (message: string) => ({ status: 400, json: { code: 'P0001', message, details: null, hint: null } });
async function fromCentre(page: Page) {
  await page.getByRole('button', { name: 'Segnala una Guinness' }).click();
  await form(page).getByRole('button', { name: 'Usa il centro della mappa' }).click();
}

test('segnala un bar vicino trovato su OSM', async ({ page }) => {
  const log = await mockReporting(page, (a) => ({ json: { place: row({ id: 7, osm: 'node/901', name: 'Bar <b>Sport</b>', lng: 12.49, lat: 41.9001, draft: a.p_draft ? 1 : 0 }) } }));
  await page.goto('./' + ROME);
  await expect(page.locator('.big')).toHaveText('10 pinte');
  await fromCentre(page);
  await expect(form(page).locator('.found button').first()).toContainText('Bar <b>Sport</b>');
  await form(page).getByRole('button', { name: /Bar <b>Sport/ }).click();
  await expect(form(page)).toContainText('ODbL');
  await form(page).getByRole('button', { name: 'Invia la segnalazione' }).click();
  await expect(form(page).getByRole('alert')).toHaveText('Scegli almeno una risposta.');
  expect(log.signups).toHaveLength(0); // nessun accesso prima dell'invio
  await form(page).getByLabel('Lattina').check();
  await form(page).getByRole('button', { name: 'Invia la segnalazione' }).click();
  await expect(form(page)).toContainText('Grazie, è sulla mappa');
  await expect(form(page)).toContainText('Non verificata: 1 segnalazione');
  await expect(form(page)).toContainText('Servizio: lattina (1)');
  await expect(form(page).getByRole('link', { name: 'Apri su OpenStreetMap' })).toHaveAttribute('href', 'https://www.openstreetmap.org/edit?node=901');
  await expect(page.locator('#data-reports')).toHaveText('1 locale con segnalazioni dei visitatori.');
  expect(log.sent).toEqual([{ p_osm: 'node/901', p_name: 'Bar <b>Sport</b>', p_lng: 12.49, p_lat: 41.9001, p_distinct: false, p_gone: false, p_draft: false, p_can: true, p_bottle: false }]);
  expect(log.signups[0].gotrue_meta_security).toEqual({ captcha_token: 'gettone' });

  // Il nuovo locale è il più vicino al punto già scelto: la risposta si aggiorna.
  await form(page).getByRole('button', { name: 'Chiudi' }).click();
  await expect(page.locator('#answer strong')).toHaveText('Bar <b>Sport</b>');
  await page.getByRole('button', { name: 'Modifica la tua segnalazione' }).click();
  await expect(form(page).getByLabel('Lattina')).toBeChecked();
  await form(page).getByLabel('Spina').check();
  await form(page).getByRole('button', { name: 'Invia la segnalazione' }).click();
  await expect(form(page)).toContainText('Grazie, è sulla mappa');
  expect(log.sent[1]).toEqual({ p_place: 7, p_gone: false, p_draft: true, p_can: true, p_bottle: false });
  expect(log.signups).toHaveLength(1); // stesso dispositivo, stessa identità
});

test('un locale nuovo passa dal controllo dei doppioni', async ({ page }) => {
  let calls = 0;
  const log = await mockReporting(page, (a) => (calls++ === 0
    ? { json: { twins: [row({ id: 3, name: 'Birreria Appena Aggiunta' })] } }
    : { json: { place: row({ id: 8, name: a.p_name, lng: a.p_lng, lat: a.p_lat, bottle: 1, can: 0 }) } }));
  await page.goto('./');
  await expect(page.locator('#loader')).toBeHidden();
  await page.goto('./' + ROME);
  await expect(page.locator('.big')).toBeVisible();
  await fromCentre(page);
  await form(page).getByRole('button', { name: 'Il locale non è in elenco' }).click();
  const name = form(page).getByLabel('Nome del locale');
  await name.fill('vinci su casino.com');
  await name.press('Enter');
  await expect(form(page).getByRole('alert')).toContainText('senza link');
  await name.fill('Birreria Nuova');
  await name.press('Enter');
  await expect(form(page).getByRole('heading')).toHaveText('È uno di questi?');
  await form(page).getByRole('button', { name: 'No, è un altro locale' }).click();
  await form(page).getByLabel('Bottiglia').check();
  await form(page).getByRole('button', { name: 'Invia la segnalazione' }).click();
  // Il database conosce un locale che il sito non aveva ancora.
  await expect(form(page).getByRole('button', { name: /Appena Aggiunta/ })).toBeVisible();
  await form(page).getByRole('button', { name: 'No, è un altro locale' }).click();
  await form(page).getByLabel('Bottiglia').check();
  await form(page).getByRole('button', { name: 'Invia la segnalazione' }).click();
  await expect(form(page).getByRole('link', { name: 'Aggiungi su OpenStreetMap' })).toHaveAttribute('href', /edit#map=19\/41\.9/);
  expect(log.sent.at(-1)).toMatchObject({ p_name: 'Birreria Nuova', p_distinct: true });
});

test('dalla scheda: “non c’è più” toglie il locale dai calcoli', async ({ page }) => {
  await mockReporting(page, () => ({ json: { place: row({ id: 4, osm: 'node/1', name: 'x', n: 0, can: 0, gone: 2, status: 'gone', last: null }) } }));
  await page.goto('./' + ROME);
  const first = await page.locator('#answer strong').textContent();
  await expect(page.locator('#answer')).toContainText('Servizio: non indicato');
  await page.getByRole('button', { name: 'Non c’è più' }).click();
  await expect(form(page).getByRole('heading')).toContainText(first!);
  await form(page).getByRole('button', { name: 'Invia la segnalazione' }).click();
  await expect(form(page)).toContainText('Forse non c’è più: lo dicono 2 segnalazioni');
  await form(page).getByRole('button', { name: 'Chiudi' }).click();
  await expect(page.locator('#answer strong')).not.toHaveText(first!);
});

test('mostra conferme, data e “da riverificare”', async ({ page }) => {
  await serve(page, [row({ id: 2, osm: 'node/1', n: 3, draft: 2, can: 2, status: 'confirmed', last: '2025-11-03', stale: true, gone: 1 })]);
  await page.goto('./' + ROME);
  const answer = page.locator('#answer');
  await expect(answer).toContainText('Guinness indicata su OpenStreetMap');
  await expect(answer).toContainText('Confermata da 3 segnalazioni');
  await expect(answer).toContainText('Servizio: spina (2), lattina (2)');
  await expect(answer).toContainText('Ultima conferma: 3 novembre 2025. Da riverificare.');
  await expect(answer).toContainText('Per 1 segnalazione non c’è più.');
});

test('il filtro toglie solo i locali senza spina', async ({ page }) => {
  await serve(page, [row({ id: 2, osm: 'node/50', name: 'Solo Lattina', n: 2, can: 2, status: 'confirmed' })]);
  await page.goto('./' + ROME);
  await expect(page.locator('#answer strong')).toHaveText('Solo Lattina');
  const filter = page.getByLabel('Escludi lattina e bottiglia');
  await expect(filter).not.toBeChecked();
  await filter.check();
  await expect(page.locator('#answer strong')).toHaveText(/^Pub/);
  await page.getByRole('button', { name: 'Il deserto', exact: true }).click();
  await expect(filter).toBeChecked();
  await expect(page.locator('.big')).toBeVisible();
});

test('se Supabase non risponde resta la copia notturna', async ({ page }) => {
  await page.route('https://supabase.test/**', (r) => r.abort());
  await page.route('**/data/reports.json', (r) => r.fulfill({ json: { updated: '2026-12-01T03:00:00Z', places: [row({ id: 2, osm: 'node/50', name: 'Dalla Copia' })] } }));
  await page.goto('./' + ROME);
  await expect(page.locator('#answer strong')).toHaveText('Dalla Copia');
  await expect(page.locator('#data-reports')).toHaveText('Le segnalazioni più recenti non sono disponibili: vedi quelle del 1 dicembre 2026.');
});

test('gli errori si capiscono e si può riprovare', async ({ page }) => {
  let n = 0;
  await mockReporting(page, () => (n++ ? { json: { place: row({ id: 4, osm: 'node/901' }) } } : failed('daily_limit')));
  await page.goto('./' + ROME);
  await page.getByRole('button', { name: 'C’è anche per me' }).click();
  await form(page).getByLabel('Spina').check();
  await form(page).getByRole('button', { name: 'Invia la segnalazione' }).click();
  await expect(form(page).getByRole('alert')).toContainText('10 segnalazioni');
  await expect(form(page).getByLabel('Spina')).toBeChecked();
  await form(page).getByRole('button', { name: 'Invia la segnalazione' }).click();
  await expect(form(page)).toContainText('Grazie');
});

test('se il controllo antibot è bloccato lo dice', async ({ page }) => {
  const log = await mockReporting(page, () => ({ json: {} }));
  await page.route('https://challenges.cloudflare.com/**', (r) => r.abort());
  await page.goto('./' + ROME);
  await page.getByRole('button', { name: 'C’è anche per me' }).click();
  await form(page).getByLabel('Spina').check();
  await form(page).getByRole('button', { name: 'Invia la segnalazione' }).click();
  await expect(form(page).getByRole('alert')).toContainText('bot');
  expect(log.sent).toHaveLength(0);
});

test('se Overpass è occupato risponde Photon', async ({ page }) => {
  await page.route('https://photon.komoot.io/**', (r) => r.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: { features: [
    { properties: { osm_type: 'N', osm_id: 77, name: 'Bar di Riserva', countrycode: 'IT' }, geometry: { coordinates: [12.49, 41.9] } }] } }));
  await page.goto('./' + ROME);
  await expect(page.locator('.big')).toBeVisible();
  await fromCentre(page);
  await expect(form(page).getByRole('button', { name: /Bar di Riserva/ })).toBeVisible();
  await expect(form(page).getByRole('button', { name: 'Il locale non è in elenco' })).toBeVisible();
});

test('senza Overpass né Photon niente nome libero, solo riprova', async ({ page }) => {
  await page.goto('./' + ROME);
  await expect(page.locator('.big')).toBeVisible();
  await fromCentre(page);
  await expect(form(page)).toContainText('OpenStreetMap non risponde');
  await expect(form(page).getByRole('button', { name: 'Riprova' })).toBeVisible();
  await expect(form(page).getByRole('button', { name: 'Il locale non è in elenco' })).toHaveCount(0);
});

test('tutto da tastiera, in inglese', async ({ page, isMobile }) => {
  test.skip(isMobile, 'solo computer');
  await mockReporting(page, (a) => ({ json: { place: row({ id: 7, osm: a.p_osm, name: a.p_name, lng: a.p_lng, lat: a.p_lat, n: 2, can: 2, status: 'confirmed' }) } }));
  await page.goto('./?lang=en' + ROME);
  await expect(page.locator('.big')).toBeVisible();
  const start = page.getByRole('button', { name: 'Report a Guinness' });
  await start.focus();
  await page.keyboard.press('Enter');
  await expect(form(page).getByRole('heading')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(start).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
  await expect(form(page).getByRole('button', { name: 'Use the map centre' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(form(page).getByRole('button', { name: /Sport/ })).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(form(page).getByRole('heading')).toContainText('Guinness at Bar');
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await expect(form(page).getByLabel('Can')).toBeChecked();
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(form(page)).toContainText('Confirmed by 2 reports');
  await expect(form(page).getByRole('heading')).toBeFocused();
});

test('sul telefono il modulo sta nello schermo', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'solo telefono');
  await mockReporting(page, () => ({ json: {} }));
  await page.goto('./' + ROME);
  await fromCentre(page);
  await expect(form(page).locator('.found button').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  for (const b of await form(page).getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // Un tocco sulla mappa sposta il punto, senza chiudere il modulo né cambiare la partenza.
  const url = page.url();
  await page.locator('#map').tap({ position: { x: 100, y: 120 } });
  await expect(form(page).getByRole('heading')).toHaveText('Quale locale?');
  expect(page.url()).toBe(url);
});

test('la scheda sulla mappa si vede tutta, con i suoi pulsanti', async ({ page }) => {
  await serve(page, [row({ id: 2, osm: 'node/50', name: 'Bar Sotto Il Punto', n: 2, can: 2, status: 'confirmed', lng: 12.4903 })]);
  await page.goto('./' + ROME);
  await expect(page.locator('#answer strong')).toHaveText('Bar Sotto Il Punto');
  await page.getByRole('button', { name: 'Il deserto', exact: true }).click(); // qui un tocco apre sempre la scheda
  await page.waitForTimeout(500);
  const map = (await page.locator('#map').boundingBox())!;
  const card = page.locator('.card');
  await expect(async () => {
    // Cerca un locale toccando la mappa intorno a Roma, quasi al centro dell'Italia.
    for (let y = 0.35; y < 0.75 && !(await card.isVisible()); y += 0.02) for (let x = 0.35; x < 0.65 && !(await card.isVisible()); x += 0.03) await page.mouse.click(map.x + map.width * x, map.y + map.height * y);
    await expect(card).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 25_000 });
  await expect(async () => {
    const box = (await page.locator('.maplibregl-popup-content').boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(map.y);
    expect(box.y + box.height).toBeLessThanOrEqual(map.y + map.height);
  }).toPass();
  await card.getByRole('button', { name: 'Non c’è più' }).click();
  await expect(form(page).getByRole('heading')).toContainText('non c’è più?');
});

for (const file of ['privacy.html', 'privacy-policy.html']) {
  test(`pagina privacy: ${file}`, async ({ page }) => {
    await page.goto('./' + file);
    await expect(page.locator('h1')).toHaveText('Privacy');
    await expect(page.locator('main')).toContainText('Turnstile');
  });
}

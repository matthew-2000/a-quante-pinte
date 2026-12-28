import { expect, test } from './fixtures';

const ROME = '#41.9000,12.4900';

test('cerca un comune e mostra distanza, orari e link', async ({ page }) => {
  await page.goto('./');
  await page.getByLabel('Da dove parti?').fill('reggio calabria');
  await expect(page.locator('#found button').first()).toContainText('Reggio di Calabria');
  await page.getByLabel('Da dove parti?').fill('roma');
  await page.getByLabel('Da dove parti?').press('Enter');
  await expect(page.locator('.big')).toHaveText('10 pinte');
  await expect(page.locator('.row .pint')).toHaveCount(10);
  await expect(page.locator('#answer')).toContainText('Partenza: Roma');
  await expect(page.locator('#answer')).toContainText('Aperto ora');
  await expect(page).toHaveURL(/#41\.\d{4},12\.\d{4}$/);
});

test('i nomi presi da OpenStreetMap restano testo', async ({ page }) => {
  await page.goto('./' + ROME);
  await expect(page.locator('#answer strong')).toHaveText(/^Pub <i>0-\d<\/i>$/);
  await expect(page.locator('#answer i')).toHaveCount(0);
});

test('un indirizzo ambiguo chiede quale', async ({ page }) => {
  let calls = 0;
  await page.route('https://nominatim.openstreetmap.org/**', (r) => { calls++; return r.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: [
    { name: '', display_name: 'x', lat: '40.85', lon: '14.26', address: { road: 'Via Roma', house_number: '12', city: 'Napoli', state: 'Campania' } },
    { name: '', display_name: 'y', lat: '40.68', lon: '14.77', address: { road: 'Via Roma', house_number: '12', city: 'Salerno', state: 'Campania' } },
  ] }); });
  await page.goto('./');
  await page.getByLabel('Da dove parti?').pressSequentially('via roma 12');
  expect(calls).toBe(0); // mai mentre si scrive
  await page.getByLabel('Da dove parti?').press('Enter');
  await page.getByRole('button', { name: /Via Roma 12.*Napoli/ }).click();
  await expect(page.locator('.big')).toHaveText('10 pinte');
  expect(calls).toBe(1);
});

test('senza servizio di percorsi dichiara la stima', async ({ page }) => {
  await page.route('https://valhalla1.openstreetmap.de/**', (r) => r.abort());
  await page.goto('./?lang=en' + ROME);
  await expect(page.locator('#answer')).toContainText('Estimated from the straight line');
  await expect(page.locator('#answer')).toContainText('the areas are estimated circles');
});

test('i due deserti sono diversi e hanno un link proprio', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Il deserto', exact: true }).click();
  const [ok, all] = [page.locator('.choices button').nth(0), page.locator('.choices button').nth(1)];
  await expect(ok).toHaveAttribute('aria-pressed', 'true');
  await expect(ok.locator('small')).not.toBeEmpty();
  const far = await page.locator('.big').textContent();
  await expect(page).toHaveURL(/#deserto$/);
  await all.click();
  await expect(page).toHaveURL(/#deserto-tutti$/);
  await expect(page.locator('.big')).not.toHaveText(far!);
  await page.reload();
  await expect(page.locator('.choices button').nth(1)).toHaveAttribute('aria-pressed', 'true');
});

test('un link rovinato apre comunque la mappa', async ({ page }) => {
  await page.goto('./#%E0%A4%A');
  await expect(page.locator('#loader')).toBeHidden();
  await expect(page.locator('#answer')).toContainText('119,5 secondi');
});

test('se i dati non arrivano si può riprovare', async ({ page }) => {
  await page.route('**/data/pubs.json', (r) => r.fulfill({ status: 404 }), { times: 1 });
  await page.goto('./');
  await page.getByRole('button', { name: 'Riprova' }).click();
  await expect(page.locator('#loader')).toBeHidden();
});

test('cambia lingua', async ({ page }) => {
  await page.goto('./' + ROME);
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.locator('h1')).toHaveText('How many pints?');
  await expect(page.locator('.big')).toHaveText('10 pints');
  await expect(page.locator('#how')).toHaveAttribute('href', './how-it-works.html');
});

test('sul telefono il pannello si riduce', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'solo telefono');
  await page.goto('./' + ROME);
  await expect(page.locator('.big')).toBeVisible();
  await page.getByRole('button', { name: 'Riduci' }).click();
  await expect(page.locator('#answer')).toBeHidden();
  await expect(page.locator('#peek')).toContainText('10 pinte di cammino');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});

for (const [file, last] of [['come-funziona.html', 'Trovato con'], ['how-it-works.html', 'Found with']]) {
  test(`la dimostrazione arriva in fondo: ${file}`, async ({ page }) => {
    await page.goto('./' + file);
    const next = page.locator('#next');
    await expect(next).toBeVisible();
    while (await next.isEnabled()) await next.click();
    await expect(page.locator('#state')).toContainText(last);
  });
}

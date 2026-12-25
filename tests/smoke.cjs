const { chromium } = require('playwright');

const BASE = 'https://calculateurauto.ca';
const failures = [];
const checks = [];

function check(name, condition, detail = '') {
  checks.push({ name, passed: !!condition, detail });
  if (!condition) failures.push(name + (detail ? ': ' + detail : ''));
}

function normalized(text) {
  return (text || '').replace(/[\s\u00a0\u202f]/g, '').replace(/[^0-9,.-]/g, '');
}

async function waitForSite(request) {
  let lastError;
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      const response = await request.get(BASE, { timeout: 15000 });
      if (response.ok()) return;
      lastError = new Error('HTTP ' + response.status());
    } catch (error) {
      lastError = error;
    }
    await new Promise(resolve => setTimeout(resolve, 15000));
  }
  throw lastError || new Error('Site unavailable');
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1365, height: 900 } });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  try {
    await waitForSite(page.request);
    const response = await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    check('Accueil HTTP 200', response && response.status() === 200);
    check('Titre présent', (await page.title()).includes('Calculateur Auto Québec'));

    const requiredSections = ['accueil','calculateur','express','budget','scenarios','faq','methodologie','glossaire','checklist','sources','comment-ca-marche','apropos','confidentialite','contact','conditions'];
    for (const id of requiredSections) {
      check('Section #' + id, await page.locator('#' + id).count() === 1);
    }

    const pages = [
      '/guides/','/cout-voiture-par-mois-quebec/','/cout-par-kilometre/',
      '/cout-voiture-electrique-vs-essence/','/cout-entretien-voiture/',
      '/methodologie-calculateur/','/faq-automobile/','/a-propos/',
      '/confidentialite/','/conditions-utilisation/','/ads.txt','/robots.txt','/sitemap.xml'
    ];
    for (const path of pages) {
      const res = await page.request.get(BASE + path, { timeout: 20000 });
      check('Page ' + path, res.status() === 200, 'HTTP ' + res.status());
    }

    // Express: known input set must total $6,290 per year.
    await page.getByRole('button', { name: 'Express', exact: true }).first().click();
    await page.locator('#expressKm').fill('20000');
    await page.locator('#expressConso').fill('8.5');
    await page.locator('#expressPrixEssence').fill('1.70');
    await page.locator('#expressPaiement').fill('0');
    await page.locator('#expressAssurance').fill('1200');
    await page.locator('#expressEntretien').fill('1500');
    await page.locator('#expressPneus').fill('400');
    await page.locator('#expressRegistre').fill('300');
    await page.locator('#expressStationnement').fill('0');
    await page.locator('#expressAutres').fill('0');
    await page.getByRole('button', { name: /CALCULER MON COÛT EXPRESS/i }).click();
    const expressAnnual = normalized(await page.locator('#expressAnnuel').innerText());
    check('Calcul express annuel = 6 290 $', expressAnnual.includes('6290'), expressAnnual);

    // Detailed calculator: example documented in the methodology.
    await page.getByRole('button', { name: 'Calculateur', exact: true }).first().click();
    await page.locator('#anneeVehicule').fill('2021');
    await page.locator('#marqueVehicule').fill('Toyota');
    await page.locator('#modeleVehicule').fill('RAV4');
    await page.locator('#versionVehicule').fill('XLE AWD');
    await page.locator('#prixAchat').fill('30000');
    await page.locator('#valeurActuelle').fill('18000');
    await page.locator('#anneesPossession').fill('4');
    await page.locator('#kmActuel').fill('80000');
    await page.locator('#step1 button.next').click();
    await page.locator('#kmAnnuel').fill('20000');
    await page.locator('#consommation').fill('8.5');
    await page.locator('#prixEssence').fill('1.70');
    await page.locator('#miseFonds').fill('5000');
    await page.locator('#taux').fill('7.5');
    await page.locator('#duree').fill('5');
    await page.locator('#step2 button.next').click();
    await page.locator('#assurance').fill('1200');
    await page.locator('#permis').selectOption('50.23');
    await page.locator('#immatriculation').fill('217.41');
    await page.locator('#transport').fill('0');
    await page.locator('#entretien').fill('900');
    await page.locator('#pneus').fill('450');
    await page.locator('#reparations').fill('600');
    await page.locator('#stationnement').fill('0');
    await page.locator('#lavage').fill('120');
    await page.locator('#autres').fill('150');
    await page.locator('#step3 button.calculate').click();
    const detailedAnnual = normalized(await page.locator('#rAnnuel').innerText());
    check('Calcul détaillé proche de 10 589,02 $', detailedAnnual.includes('10589'), detailedAnnual);
    check('Résultat final visible', await page.locator('#step4.active').count() === 1);

    // Energy mode switching must preserve working input/result fields.
    await page.getByRole('button', { name: 'Calculateur', exact: true }).first().click();
    await page.locator('#typeVehicule').selectOption({ label: 'Électrique' });
    check('Mode électrique sélectionnable', await page.locator('#energyElectricFields').evaluate(el => el.classList.contains('active')));
    await page.locator('#typeVehicule').selectOption({ label: 'Hybride' });
    check('Mode hybride sélectionnable', await page.locator('#energyHybridFields').evaluate(el => el.classList.contains('active')));

    check('Aucune erreur JavaScript navigateur', pageErrors.length === 0, pageErrors.join(' | '));
  } finally {
    await browser.close();
  }

  for (const item of checks) {
    console.log((item.passed ? 'PASS ' : 'FAIL ') + item.name + (item.detail ? ' — ' + item.detail : ''));
  }
  console.log('RÉSULTAT: ' + checks.filter(x => x.passed).length + '/' + checks.length + ' vérifications réussies.');
  if (failures.length) {
    console.error(failures.join('\n'));
    process.exit(1);
  }
})().catch(error => {
  console.error(error);
  process.exit(1);
});
